package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"

	"timetracker/internal/auth"
	"timetracker/internal/httpx"
)

var avatarColors = []string{"#C029C2", "#2563EB", "#16A34A", "#D97706", "#DC2626", "#7C3AED", "#0891B2"}

func normalizeEmail(e string) (string, error) {
	e = strings.ToLower(strings.TrimSpace(e))
	if len(e) > 255 {
		return "", httpx.BadRequest("Email is too long")
	}
	addr, err := mail.ParseAddress(e)
	if err != nil || addr.Address != e {
		return "", httpx.BadRequest("Please enter a valid email address")
	}
	return e, nil
}

func isDuplicate(err error) bool {
	var me *mysql.MySQLError
	return errors.As(err, &me) && me.Number == 1062
}

func (s *Server) register(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
		Company  string `json:"company"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Name = httpx.Trim(in.Name)
	if in.Name == "" || len(in.Name) > 120 {
		return httpx.BadRequest("Please enter your name (max 120 characters)")
	}
	email, err := normalizeEmail(in.Email)
	if err != nil {
		return err
	}
	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	wsName := httpx.Trim(in.Company)
	if wsName == "" {
		wsName = strings.Fields(in.Name)[0] + "'s workspace"
	}
	if len(wsName) > 120 {
		return httpx.BadRequest("Workspace name is too long")
	}

	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	color := avatarColors[int(s.Now().UnixNano()/1000)%len(avatarColors)]
	// is_platform_admin is set explicitly to 0: sign-up can never create an admin.
	res, err := tx.ExecContext(r.Context(), `INSERT INTO users (email, name, password_hash, avatar_color, is_platform_admin) VALUES (?, ?, ?, ?, 0)`,
		email, in.Name, hash, color)
	if isDuplicate(err) {
		return httpx.E(http.StatusConflict, "email_taken", "An account with this email already exists")
	} else if err != nil {
		return err
	}
	uid, _ := res.LastInsertId()
	if _, err := createWorkspaceTx(r.Context(), tx, uid, wsName); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.audit(r, uid, nil, "user.register", email, "")
	if err := s.startSession(w, r, uid); err != nil {
		return err
	}
	return s.me(w, r.WithContext(context.WithValue(r.Context(), userKey, &User{ID: uid})))
}

func createWorkspaceTx(ctx context.Context, tx *sql.Tx, ownerID int64, name string) (int64, error) {
	res, err := tx.ExecContext(ctx, `INSERT INTO workspaces (name, owner_id) VALUES (?, ?)`, name, ownerID)
	if err != nil {
		return 0, err
	}
	wsID, _ := res.LastInsertId()
	if _, err := tx.ExecContext(ctx, `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'owner')`, wsID, ownerID); err != nil {
		return 0, err
	}
	return wsID, nil
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	var id int64
	var hash string
	err := s.DB.QueryRowContext(r.Context(), `SELECT id, password_hash FROM users WHERE email = ?`, email).Scan(&id, &hash)
	if errors.Is(err, sql.ErrNoRows) {
		auth.BurnPasswordCheck(in.Password)
		return httpx.E(http.StatusUnauthorized, "invalid_credentials", "Email or password is incorrect")
	} else if err != nil {
		return err
	}
	if !auth.CheckPassword(hash, in.Password) {
		s.audit(r, id, nil, "user.login_failed", email, "")
		return httpx.E(http.StatusUnauthorized, "invalid_credentials", "Email or password is incorrect")
	}
	if err := s.startSession(w, r, id); err != nil {
		return err
	}
	return s.me(w, r.WithContext(context.WithValue(r.Context(), userKey, &User{ID: id})))
}

func (s *Server) startSession(w http.ResponseWriter, r *http.Request, uid int64) error {
	return s.startSessionFrom(w, r, uid, s.Now())
}

// startSessionFrom issues tokens; startedAt is kept across refresh rotations so the
// sessions list shows when the device first signed in.
func (s *Server) startSessionFrom(w http.ResponseWriter, r *http.Request, uid int64, startedAt time.Time) error {
	access, err := auth.IssueAccessToken(s.Cfg.JWTSecret, uid, s.Now())
	if err != nil {
		return err
	}
	raw, hash := auth.RandomToken()
	if _, err := s.DB.ExecContext(r.Context(), `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent, ip, session_started_at) VALUES (?, ?, ?, ?, ?, ?)`,
		uid, hash, s.Now().Add(auth.RefreshTTL), truncate(r.UserAgent(), 255), httpx.ClientIP(r), startedAt); err != nil {
		return err
	}
	s.setSessionCookies(w, access, raw)
	return nil
}

// refreshGrace is how long a just-rotated refresh token is answered with "retry"
// instead of being treated as a stolen token.
const refreshGrace = 10 * time.Second

// refresh rotates the refresh token. Presenting an already-revoked token is treated as
// theft: every session of that user is revoked.
func (s *Server) refresh(w http.ResponseWriter, r *http.Request) error {
	c, err := r.Cookie(refreshCookie)
	if err != nil {
		return httpx.ErrUnauthorized
	}
	hash := auth.HashToken(c.Value)
	var id, uid int64
	var revoked, started sql.NullTime
	var expires = s.Now()
	err = s.DB.QueryRowContext(r.Context(), `SELECT id, user_id, revoked_at, expires_at, session_started_at FROM refresh_tokens WHERE token_hash = ?`, hash).
		Scan(&id, &uid, &revoked, &expires, &started)
	if err != nil {
		s.clearSessionCookies(w)
		return httpx.ErrUnauthorized
	}
	// Two tabs refreshing at the same moment both present the same token. If it was
	// rotated only seconds ago, the other tab already holds fresh cookies: just retry.
	if revoked.Valid && s.Now().Sub(revoked.Time) < refreshGrace {
		return httpx.E(http.StatusConflict, "refresh_race", "Session was just refreshed, retry")
	}
	if revoked.Valid {
		_, _ = s.DB.ExecContext(r.Context(), `UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`, s.Now(), uid)
		s.audit(r, uid, nil, "session.refresh_reuse", "", "")
		s.clearSessionCookies(w)
		return httpx.ErrUnauthorized
	}
	if expires.Before(s.Now()) {
		s.clearSessionCookies(w)
		return httpx.ErrUnauthorized
	}
	res, err := s.DB.ExecContext(r.Context(), `UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`, s.Now(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		// Another request rotated this token a moment ago; let the client retry with the new cookie.
		return httpx.E(http.StatusConflict, "refresh_race", "Session was just refreshed, retry")
	}
	startedAt := s.Now()
	if started.Valid {
		startedAt = started.Time
	}
	if err := s.startSessionFrom(w, r, uid, startedAt); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) error {
	if c, err := r.Cookie(refreshCookie); err == nil {
		_, _ = s.DB.ExecContext(r.Context(), `UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`,
			s.Now(), auth.HashToken(c.Value))
	}
	s.clearSessionCookies(w)
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

type workspaceSummary struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Role     string `json:"role"`
	OwnerID  int64  `json:"ownerId"`
	PlanID   string `json:"planId"`
	PlanName string `json:"planName"`
}

func (s *Server) userWorkspaces(ctx context.Context, uid int64) ([]workspaceSummary, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT w.id, w.name, m.role, w.owner_id FROM workspaces w
		JOIN workspace_members m ON m.workspace_id = w.id WHERE m.user_id = ? ORDER BY w.id`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []workspaceSummary{}
	for rows.Next() {
		var ws workspaceSummary
		if err := rows.Scan(&ws.ID, &ws.Name, &ws.Role, &ws.OwnerID); err != nil {
			return nil, err
		}
		out = append(out, ws)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		p, _, _, _, err := s.effectivePlan(ctx, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].PlanID, out[i].PlanName = string(p.ID), p.Name
	}
	return out, nil
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) error {
	u, err := s.loadUser(r.Context(), userFrom(r).ID)
	if err != nil {
		return err
	}
	wss, err := s.userWorkspaces(r.Context(), u.ID)
	if err != nil {
		return err
	}
	httpx.OK(w, map[string]any{"user": u, "workspaces": wss})
	return nil
}

func (s *Server) updateMe(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name              *string `json:"name"`
		Theme             *string `json:"theme"`
		AvatarColor       *string `json:"avatarColor"`
		WeeklyGoalMinutes *int    `json:"weeklyGoalMinutes"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	u := userFrom(r)
	if in.Name != nil {
		n := httpx.Trim(*in.Name)
		if n == "" || len(n) > 120 {
			return httpx.BadRequest("Name must be 1-120 characters")
		}
		u.Name = n
	}
	if in.Theme != nil {
		if *in.Theme != "light" && *in.Theme != "dark" && *in.Theme != "system" {
			return httpx.BadRequest("Invalid theme")
		}
		u.Theme = *in.Theme
	}
	if in.AvatarColor != nil {
		if !validColor(*in.AvatarColor) {
			return httpx.BadRequest("Invalid color")
		}
		u.AvatarColor = *in.AvatarColor
	}
	if in.WeeklyGoalMinutes != nil {
		if *in.WeeklyGoalMinutes < 0 || *in.WeeklyGoalMinutes > 168*60 {
			return httpx.BadRequest("Weekly goal must be between 0 and 168 hours")
		}
		u.WeeklyGoalMinutes = *in.WeeklyGoalMinutes
	}
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE users SET name = ?, theme = ?, avatar_color = ?, weekly_goal_minutes = ? WHERE id = ?`,
		u.Name, u.Theme, u.AvatarColor, u.WeeklyGoalMinutes, u.ID); err != nil {
		return err
	}
	return s.me(w, r)
}

func (s *Server) changePassword(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Current string `json:"currentPassword"`
		New     string `json:"newPassword"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	u := userFrom(r)
	var hash string
	if err := s.DB.QueryRowContext(r.Context(), `SELECT password_hash FROM users WHERE id = ?`, u.ID).Scan(&hash); err != nil {
		return err
	}
	if !auth.CheckPassword(hash, in.Current) {
		return httpx.BadRequest("Current password is incorrect")
	}
	nh, err := auth.HashPassword(in.New)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE users SET password_hash = ? WHERE id = ?`, nh, u.ID); err != nil {
		return err
	}
	// Sign out every other session.
	_, _ = s.DB.ExecContext(r.Context(), `UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`, s.Now(), u.ID)
	s.audit(r, u.ID, nil, "user.password_changed", u.Email, "")
	if err := s.startSession(w, r, u.ID); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func validColor(c string) bool {
	if len(c) != 7 || c[0] != '#' {
		return false
	}
	for _, ch := range strings.ToLower(c[1:]) {
		if !strings.ContainsRune("0123456789abcdef", ch) {
			return false
		}
	}
	return true
}
