package api

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"timetracker/internal/auth"
	"timetracker/internal/httpx"
)

// preferences are per-user settings. Unknown keys are rejected and every value is
// validated, so the stored JSON is always well-formed.
type preferences struct {
	TimeFormat       string `json:"timeFormat,omitempty"`
	WeekStart        string `json:"weekStart,omitempty"`
	DateFormat       string `json:"dateFormat,omitempty"`
	DefaultProjectID *int64 `json:"defaultProjectId,omitempty"`
	DefaultBillable  *bool  `json:"defaultBillable,omitempty"`
	IdleMinutes      *int   `json:"idleMinutes,omitempty"`
	PomodoroFocus    *int   `json:"pomodoroFocus,omitempty"`
	PomodoroBreak    *int   `json:"pomodoroBreak,omitempty"`
	Accent           string `json:"accent,omitempty"`
	Density          string `json:"density,omitempty"`
	ReduceMotion     *bool  `json:"reduceMotion,omitempty"`
	Notifications    *bool  `json:"notifications,omitempty"`
	Shortcuts        *bool  `json:"shortcuts,omitempty"`
	TimerInTitle     *bool  `json:"timerInTitle,omitempty"`
	ConfirmDiscard   *bool  `json:"confirmDiscard,omitempty"`
	Confetti         *bool  `json:"confetti,omitempty"`
}

func oneOf(v string, allowed ...string) bool {
	if v == "" {
		return true
	}
	for _, a := range allowed {
		if v == a {
			return true
		}
	}
	return false
}

func inRange(p *int, lo, hi int) bool { return p == nil || (*p >= lo && *p <= hi) }

func (p preferences) validate() error {
	switch {
	case !oneOf(p.TimeFormat, "12h", "24h"):
		return httpx.BadRequest("Invalid time format")
	case !oneOf(p.WeekStart, "mon", "sun"):
		return httpx.BadRequest("Invalid week start")
	case !oneOf(p.DateFormat, "auto", "dmy", "mdy", "ymd"):
		return httpx.BadRequest("Invalid date format")
	case !oneOf(p.Accent, "aurora", "ocean", "sunset", "lime", "candy", "ember"):
		return httpx.BadRequest("Invalid accent")
	case !oneOf(p.Density, "comfortable", "compact"):
		return httpx.BadRequest("Invalid density")
	case !inRange(p.IdleMinutes, 0, 240):
		return httpx.BadRequest("Idle detection must be 0-240 minutes")
	case !inRange(p.PomodoroFocus, 5, 120), !inRange(p.PomodoroBreak, 1, 60):
		return httpx.BadRequest("Pomodoro lengths are out of range")
	}
	return nil
}

// updatePreferences merges the provided keys into the stored preferences.
func (s *Server) updatePreferences(w http.ResponseWriter, r *http.Request) error {
	u := userFrom(r)
	var p preferences
	if len(u.Preferences) > 0 {
		_ = json.Unmarshal(u.Preferences, &p)
	}
	if err := httpx.Decode(r, &p); err != nil {
		return err
	}
	if err := p.validate(); err != nil {
		return err
	}
	if p.DefaultProjectID != nil {
		var n int
		_ = s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM projects p JOIN workspace_members m ON m.workspace_id = p.workspace_id
			WHERE p.id = ? AND m.user_id = ?`, *p.DefaultProjectID, u.ID).Scan(&n)
		if n == 0 {
			p.DefaultProjectID = nil
		}
	}
	b, _ := json.Marshal(p)
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE users SET preferences = ? WHERE id = ?`, string(b), u.ID); err != nil {
		return err
	}
	return s.me(w, r)
}

// ---- Sessions ----

func (s *Server) currentRefreshHash(r *http.Request) string {
	if c, err := r.Cookie(refreshCookie); err == nil {
		return auth.HashToken(c.Value)
	}
	return ""
}

func (s *Server) listSessions(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.DB.QueryContext(r.Context(), `SELECT id, token_hash, user_agent, ip, COALESCE(session_started_at, created_at), created_at
		FROM refresh_tokens WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 50`, userFrom(r).ID, s.Now())
	if err != nil {
		return err
	}
	defer rows.Close()
	cur := s.currentRefreshHash(r)
	type session struct {
		ID         int64     `json:"id"`
		UserAgent  string    `json:"userAgent"`
		IP         string    `json:"ip"`
		StartedAt  time.Time `json:"startedAt"`
		LastActive time.Time `json:"lastActive"`
		Current    bool      `json:"current"`
	}
	out := []session{}
	for rows.Next() {
		var x session
		var hash string
		if err := rows.Scan(&x.ID, &hash, &x.UserAgent, &x.IP, &x.StartedAt, &x.LastActive); err != nil {
			return err
		}
		x.Current = hash == cur
		out = append(out, x)
	}
	httpx.OK(w, map[string]any{"sessions": out})
	return rows.Err()
}

func (s *Server) revokeSession(w http.ResponseWriter, r *http.Request) error {
	id, err := idParam(r, "sessionID")
	if err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`, s.Now(), id, userFrom(r).ID); err != nil {
		return err
	}
	s.audit(r, userFrom(r).ID, nil, "session.revoked", itoa64(id), "")
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func (s *Server) revokeOtherSessions(w http.ResponseWriter, r *http.Request) error {
	u := userFrom(r)
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND token_hash <> ?`,
		s.Now(), u.ID, s.currentRefreshHash(r)); err != nil {
		return err
	}
	s.audit(r, u.ID, nil, "session.revoked_others", "", "")
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

// ---- Data export & account deletion ----

func (s *Server) exportData(w http.ResponseWriter, r *http.Request) error {
	u, err := s.loadUser(r.Context(), userFrom(r).ID)
	if err != nil {
		return err
	}
	wss, err := s.userWorkspaces(r.Context(), u.ID)
	if err != nil {
		return err
	}
	entries, err := s.queryEntries(r.Context(), `WHERE e.user_id = ? ORDER BY e.start_at`, u.ID)
	if err != nil {
		return err
	}
	type tsk struct {
		ID        int64      `json:"id"`
		Workspace int64      `json:"workspaceId"`
		Title     string     `json:"title"`
		Due       *time.Time `json:"dueDate"`
		Done      *time.Time `json:"completedAt"`
	}
	rows, err := s.DB.QueryContext(r.Context(), `SELECT id, workspace_id, title, due_date, completed_at FROM tasks WHERE assignee_id = ? OR created_by = ?`, u.ID, u.ID)
	if err != nil {
		return err
	}
	tasks := []tsk{}
	for rows.Next() {
		var t tsk
		var due, done sql.NullTime
		if err := rows.Scan(&t.ID, &t.Workspace, &t.Title, &due, &done); err != nil {
			rows.Close()
			return err
		}
		t.Due, t.Done = nullTimePtr(due), nullTimePtr(done)
		tasks = append(tasks, t)
	}
	rows.Close()
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetIndent("", "  ")
	if err := enc.Encode(map[string]any{"exportedAt": s.Now(), "profile": u, "workspaces": wss, "timeEntries": entries, "tasks": tasks}); err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="timetracker-export.json"`)
	_, err = w.Write(buf.Bytes())
	s.audit(r, u.ID, nil, "user.exported_data", u.Email, "")
	return err
}

func (s *Server) deleteAccount(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Password string `json:"password"`
		Confirm  string `json:"confirm"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	u := userFrom(r)
	if strings.TrimSpace(in.Confirm) != "DELETE" {
		return httpx.BadRequest(`Type DELETE to confirm`)
	}
	var hash string
	if err := s.DB.QueryRowContext(r.Context(), `SELECT password_hash FROM users WHERE id = ?`, u.ID).Scan(&hash); err != nil {
		return err
	}
	if !auth.CheckPassword(hash, in.Password) {
		return httpx.BadRequest("Password is incorrect")
	}
	if u.IsPlatformAdmin {
		return httpx.BadRequest("Platform admins must be demoted from the server CLI before deleting their account")
	}
	var shared int
	if err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM workspaces w WHERE w.owner_id = ?
		AND (SELECT COUNT(*) FROM workspace_members m WHERE m.workspace_id = w.id) > 1`, u.ID).Scan(&shared); err != nil {
		return err
	}
	if shared > 0 {
		return httpx.BadRequest(fmt.Sprintf("You own %d workspace(s) with other members. Remove the members first so nobody loses access to shared work.", shared))
	}
	// Collect files to remove after the rows are gone: everything in workspaces the user
	// owns, plus anything they uploaded elsewhere.
	var files []string
	rows, _ := s.DB.QueryContext(r.Context(), `SELECT a.stored_name FROM task_attachments a JOIN workspaces w ON w.id = a.workspace_id
		WHERE w.owner_id = ? OR a.user_id = ?`, u.ID, u.ID)
	if rows != nil {
		for rows.Next() {
			var n string
			if rows.Scan(&n) == nil {
				files = append(files, n)
			}
		}
		rows.Close()
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var avatar sql.NullString
	_ = s.DB.QueryRowContext(r.Context(), `SELECT avatar_file FROM users WHERE id = ?`, u.ID).Scan(&avatar)
	steps := []string{
		`DELETE FROM workspaces WHERE owner_id = ?`,
		`UPDATE tasks t JOIN task_attachments a ON a.id = t.cover_attachment_id SET t.cover_attachment_id = NULL WHERE a.user_id = ?`,
		`DELETE FROM task_attachments WHERE user_id = ?`,
		`UPDATE task_activity SET user_id = NULL WHERE user_id = ?`,
		`DELETE FROM users WHERE id = ?`,
	}
	for _, q := range steps {
		if _, err := tx.ExecContext(r.Context(), q, u.ID); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	for _, f := range files {
		os.Remove(s.uploadPath("attachments", f))
	}
	if avatar.Valid && avatar.String != "" {
		os.Remove(s.uploadPath("avatars", strings.SplitN(avatar.String, "|", 2)[0]))
	}
	s.audit(r, 0, nil, "user.deleted", u.Email, "")
	s.clearSessionCookies(w)
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}
