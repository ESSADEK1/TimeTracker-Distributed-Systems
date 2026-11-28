package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"timetracker/internal/auth"
	"timetracker/internal/httpx"
	"timetracker/internal/plans"
)

// All handlers in this file are mounted behind requireAuth + requirePlatformAdmin.

func (s *Server) adminStats(w http.ResponseWriter, r *http.Request) error {
	var st struct {
		Users          int     `json:"users"`
		Workspaces     int     `json:"workspaces"`
		ActiveGrants   int     `json:"activeGrants"`
		PaidWorkspaces int     `json:"paidWorkspaces"`
		TrackedHours   float64 `json:"trackedHours"`
		RunningTimers  int     `json:"runningTimers"`
	}
	now := s.Now()
	err := s.DB.QueryRowContext(r.Context(), `SELECT
		(SELECT COUNT(*) FROM users),
		(SELECT COUNT(*) FROM workspaces),
		(SELECT COUNT(*) FROM plan_grants WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)),
		(SELECT COUNT(*) FROM subscriptions WHERE status = 'active' AND period_end > ?)`, now, now).
		Scan(&st.Users, &st.Workspaces, &st.ActiveGrants, &st.PaidWorkspaces)
	if err != nil {
		return err
	}
	entries, err := s.timeEntries(r.Context(), timeEntryQuery{})
	if err != nil {
		return err
	}
	for _, item := range entries {
		if item.EndAt == nil {
			st.RunningTimers++
		} else {
			st.TrackedHours += float64(item.DurationSeconds) / 3600
		}
	}
	httpx.OK(w, st)
	return nil
}

func likePattern(q string) string {
	q = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(strings.TrimSpace(q))
	return "%" + q + "%"
}

func (s *Server) adminUsers(w http.ResponseWriter, r *http.Request) error {
	q := likePattern(r.URL.Query().Get("q"))
	rows, err := s.DB.QueryContext(r.Context(), `SELECT id, email, name, is_platform_admin, created_at FROM users
		WHERE email LIKE ? OR name LIKE ? ORDER BY created_at DESC LIMIT 50`, q, q)
	if err != nil {
		return err
	}
	type row struct {
		ID              int64              `json:"id"`
		Email           string             `json:"email"`
		Name            string             `json:"name"`
		IsPlatformAdmin bool               `json:"isPlatformAdmin"`
		CreatedAt       time.Time          `json:"createdAt"`
		Workspaces      []workspaceSummary `json:"workspaces"`
	}
	out := []row{}
	for rows.Next() {
		var u row
		if err := rows.Scan(&u.ID, &u.Email, &u.Name, &u.IsPlatformAdmin, &u.CreatedAt); err != nil {
			rows.Close()
			return err
		}
		out = append(out, u)
	}
	rows.Close()
	for i := range out {
		wss, err := s.userWorkspaces(r.Context(), out[i].ID)
		if err != nil {
			return err
		}
		out[i].Workspaces = wss
	}
	httpx.OK(w, map[string]any{"users": out})
	return nil
}

func (s *Server) adminWorkspaces(w http.ResponseWriter, r *http.Request) error {
	q := likePattern(r.URL.Query().Get("q"))
	rows, err := s.DB.QueryContext(r.Context(), `SELECT w.id, w.name, u.email, u.name, w.created_at,
		(SELECT COUNT(*) FROM workspace_members m WHERE m.workspace_id = w.id)
		FROM workspaces w JOIN users u ON u.id = w.owner_id
		WHERE w.name LIKE ? OR u.email LIKE ? ORDER BY w.created_at DESC LIMIT 50`, q, q)
	if err != nil {
		return err
	}
	type row struct {
		ID         int64     `json:"id"`
		Name       string    `json:"name"`
		OwnerEmail string    `json:"ownerEmail"`
		OwnerName  string    `json:"ownerName"`
		CreatedAt  time.Time `json:"createdAt"`
		Members    int       `json:"members"`
		PlanID     string    `json:"planId"`
		PlanSource string    `json:"planSource"`
	}
	out := []row{}
	for rows.Next() {
		var x row
		if err := rows.Scan(&x.ID, &x.Name, &x.OwnerEmail, &x.OwnerName, &x.CreatedAt, &x.Members); err != nil {
			rows.Close()
			return err
		}
		out = append(out, x)
	}
	rows.Close()
	for i := range out {
		p, src, _, _, err := s.effectivePlan(r.Context(), out[i].ID)
		if err != nil {
			return err
		}
		out[i].PlanID, out[i].PlanSource = string(p.ID), string(src)
	}
	httpx.OK(w, map[string]any{"workspaces": out})
	return nil
}

// confirmAdminPassword is a step-up check: granting or revoking plans requires the
// admin to re-enter their password, so a hijacked session alone is not enough.
func (s *Server) confirmAdminPassword(r *http.Request, pw string) error {
	var hash string
	if err := s.DB.QueryRowContext(r.Context(), `SELECT password_hash FROM users WHERE id = ? AND is_platform_admin = 1`, userFrom(r).ID).Scan(&hash); err != nil {
		return httpx.ErrNotFound
	}
	if !auth.CheckPassword(hash, pw) {
		s.audit(r, userFrom(r).ID, nil, "admin.step_up_failed", "", "")
		return httpx.E(http.StatusForbidden, "bad_password", "Password confirmation failed")
	}
	return nil
}

func (s *Server) adminCreateGrant(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		WorkspaceID int64   `json:"workspaceId"`
		Plan        string  `json:"plan"`
		ExpiresAt   *string `json:"expiresAt"` // YYYY-MM-DD or RFC3339; null = no expiry
		Reason      string  `json:"reason"`
		Password    string  `json:"password"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := s.confirmAdminPassword(r, in.Password); err != nil {
		return err
	}
	if !plans.Valid(in.Plan) || in.Plan == string(plans.Free) {
		return httpx.BadRequest("Choose a paid plan to grant")
	}
	in.Reason = httpx.Trim(in.Reason)
	if len(in.Reason) < 3 || len(in.Reason) > 500 {
		return httpx.BadRequest("A reason (3-500 characters) is required for the audit trail")
	}
	var expires *time.Time
	if in.ExpiresAt != nil && *in.ExpiresAt != "" {
		t, err := parseDateOrTime(*in.ExpiresAt)
		if err != nil {
			return httpx.BadRequest("Invalid expiry date")
		}
		if !t.After(s.Now()) {
			return httpx.BadRequest("Expiry must be in the future")
		}
		expires = &t
	}
	var wsName string
	if err := s.DB.QueryRowContext(r.Context(), `SELECT name FROM workspaces WHERE id = ?`, in.WorkspaceID).Scan(&wsName); errors.Is(err, sql.ErrNoRows) {
		return httpx.BadRequest("Workspace not found")
	} else if err != nil {
		return err
	}
	before, _, _, _, err := s.effectivePlan(r.Context(), in.WorkspaceID)
	if err != nil {
		return err
	}
	var exp any
	if expires != nil {
		exp = *expires
	}
	res, err := s.DB.ExecContext(r.Context(), `INSERT INTO plan_grants (workspace_id, plan, granted_by, reason, expires_at) VALUES (?, ?, ?, ?, ?)`,
		in.WorkspaceID, in.Plan, userFrom(r).ID, in.Reason, exp)
	if err != nil {
		return err
	}
	id, _ := res.LastInsertId()
	after, _, _, _, _ := s.effectivePlan(r.Context(), in.WorkspaceID)
	s.audit(r, userFrom(r).ID, &in.WorkspaceID, "admin.plan_granted", wsName, jsonString(map[string]any{
		"grantId": id, "plan": in.Plan, "expiresAt": expires, "reason": in.Reason, "before": before.ID, "after": after.ID,
	}))
	httpx.JSON(w, http.StatusCreated, map[string]any{"id": id, "effectivePlan": after.ID})
	return nil
}

func parseDateOrTime(v string) (time.Time, error) {
	if t, err := time.Parse(time.RFC3339, v); err == nil {
		return t.UTC(), nil
	}
	t, err := time.Parse("2006-01-02", v)
	if err != nil {
		return t, err
	}
	return t.Add(24*time.Hour - time.Second), nil // end of that day, UTC
}

func (s *Server) adminRevokeGrant(w http.ResponseWriter, r *http.Request) error {
	id, err := idParam(r, "grantID")
	if err != nil {
		return err
	}
	var in struct {
		Password string `json:"password"`
		Reason   string `json:"reason"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := s.confirmAdminPassword(r, in.Password); err != nil {
		return err
	}
	var wsID int64
	var plan string
	if err := s.DB.QueryRowContext(r.Context(), `SELECT workspace_id, plan FROM plan_grants WHERE id = ? AND revoked_at IS NULL`, id).Scan(&wsID, &plan); errors.Is(err, sql.ErrNoRows) {
		return httpx.ErrNotFound
	} else if err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE plan_grants SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL`,
		s.Now(), userFrom(r).ID, id); err != nil {
		return err
	}
	after, _, _, _, _ := s.effectivePlan(r.Context(), wsID)
	s.audit(r, userFrom(r).ID, &wsID, "admin.plan_revoked", plan, jsonString(map[string]any{"grantId": id, "reason": httpx.Trim(in.Reason), "after": after.ID}))
	httpx.OK(w, map[string]any{"ok": true, "effectivePlan": after.ID})
	return nil
}

func (s *Server) adminListGrants(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.DB.QueryContext(r.Context(), `SELECT g.id, g.workspace_id, w.name, o.email, g.plan, g.reason, g.expires_at, g.revoked_at, g.created_at, a.email
		FROM plan_grants g
		JOIN workspaces w ON w.id = g.workspace_id
		JOIN users o ON o.id = w.owner_id
		JOIN users a ON a.id = g.granted_by
		ORDER BY g.created_at DESC LIMIT 200`)
	if err != nil {
		return err
	}
	defer rows.Close()
	type row struct {
		ID            int64      `json:"id"`
		WorkspaceID   int64      `json:"workspaceId"`
		WorkspaceName string     `json:"workspaceName"`
		OwnerEmail    string     `json:"ownerEmail"`
		Plan          string     `json:"plan"`
		Reason        string     `json:"reason"`
		ExpiresAt     *time.Time `json:"expiresAt"`
		RevokedAt     *time.Time `json:"revokedAt"`
		CreatedAt     time.Time  `json:"createdAt"`
		GrantedBy     string     `json:"grantedBy"`
		Active        bool       `json:"active"`
	}
	out := []row{}
	for rows.Next() {
		var x row
		var exp, rev sql.NullTime
		if err := rows.Scan(&x.ID, &x.WorkspaceID, &x.WorkspaceName, &x.OwnerEmail, &x.Plan, &x.Reason, &exp, &rev, &x.CreatedAt, &x.GrantedBy); err != nil {
			return err
		}
		x.ExpiresAt, x.RevokedAt = nullTimePtr(exp), nullTimePtr(rev)
		x.Active = plans.Grant{ExpiresAt: x.ExpiresAt, RevokedAt: x.RevokedAt}.Active(s.Now())
		out = append(out, x)
	}
	httpx.OK(w, map[string]any{"grants": out})
	return rows.Err()
}

func (s *Server) adminAudit(w http.ResponseWriter, r *http.Request) error {
	return s.writeAudit(w, r, nil, r.URL.Query().Get("action"))
}

func (s *Server) writeAudit(w http.ResponseWriter, r *http.Request, wsID *int64, actionPrefix string) error {
	q := `SELECT l.id, l.action, l.target, l.ip, l.meta, l.created_at, u.email, l.workspace_id
		FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id WHERE 1=1`
	args := []any{}
	if wsID != nil {
		q += ` AND l.workspace_id = ?`
		args = append(args, *wsID)
	}
	if actionPrefix != "" {
		q += ` AND l.action LIKE ?`
		args = append(args, strings.NewReplacer(`%`, `\%`, `_`, `\_`).Replace(actionPrefix)+"%")
	}
	q += ` ORDER BY l.id DESC LIMIT 200`
	rows, err := s.DB.QueryContext(r.Context(), q, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	type row struct {
		ID          int64     `json:"id"`
		Action      string    `json:"action"`
		Target      string    `json:"target"`
		IP          string    `json:"ip"`
		Meta        string    `json:"meta"`
		CreatedAt   time.Time `json:"createdAt"`
		Actor       *string   `json:"actor"`
		WorkspaceID *int64    `json:"workspaceId"`
	}
	out := []row{}
	for rows.Next() {
		var x row
		var actor sql.NullString
		var ws sql.NullInt64
		if err := rows.Scan(&x.ID, &x.Action, &x.Target, &x.IP, &x.Meta, &x.CreatedAt, &actor, &ws); err != nil {
			return err
		}
		x.Actor, x.WorkspaceID = nullStringPtr(actor), nullInt64Ptr(ws)
		out = append(out, x)
	}
	httpx.OK(w, map[string]any{"logs": out})
	return rows.Err()
}

func (s *Server) workspaceAudit(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	if err := requireFeature(r, plans.FeatureAuditLog, "The workspace audit log"); err != nil {
		return err
	}
	ws := wsFrom(r)
	return s.writeAudit(w, r, &ws.ID, "")
}
