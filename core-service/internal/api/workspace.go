package api

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"timetracker/internal/auth"
	"timetracker/internal/httpx"
	"timetracker/internal/plans"
)

func (s *Server) listWorkspaces(w http.ResponseWriter, r *http.Request) error {
	wss, err := s.userWorkspaces(r.Context(), userFrom(r).ID)
	if err != nil {
		return err
	}
	httpx.OK(w, map[string]any{"workspaces": wss})
	return nil
}

// createWorkspace allows as many owned workspaces as the best plan among the user's
// existing owned workspaces permits.
func (s *Server) createWorkspace(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name string `json:"name"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Name = httpx.Trim(in.Name)
	if in.Name == "" || len(in.Name) > 120 {
		return httpx.BadRequest("Workspace name must be 1-120 characters")
	}
	u := userFrom(r)
	wss, err := s.userWorkspaces(r.Context(), u.ID)
	if err != nil {
		return err
	}
	best, owned := plans.MustGet(plans.Free), 0
	for _, ws := range wss {
		if ws.OwnerID != u.ID {
			continue
		}
		owned++
		if p := plans.MustGet(plans.ID(ws.PlanID)); p.Rank > best.Rank {
			best = p
		}
	}
	if !plans.Within(best.MaxWorkspaces, owned) {
		return httpx.UpgradeRequired(fmt.Sprintf("Your %s plan allows %d owned workspace(s).", best.Name, best.MaxWorkspaces), "workspaces")
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	id, err := createWorkspaceTx(r.Context(), tx, u.ID, in.Name)
	if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{"id": id, "name": in.Name})
	return nil
}

func (s *Server) getWorkspace(w http.ResponseWriter, r *http.Request) error {
	ws := wsFrom(r)
	u, err := s.workspaceUsage(r.Context(), ws)
	if err != nil {
		return err
	}
	httpx.OK(w, map[string]any{
		"id": ws.ID, "name": ws.Name, "ownerId": ws.OwnerID, "role": ws.Role,
		"plan": ws.Plan, "planSource": ws.PlanSource, "usage": u,
	})
	return nil
}

func (s *Server) updateWorkspace(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	var in struct {
		Name string `json:"name"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Name = httpx.Trim(in.Name)
	if in.Name == "" || len(in.Name) > 120 {
		return httpx.BadRequest("Workspace name must be 1-120 characters")
	}
	ws := wsFrom(r)
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE workspaces SET name = ? WHERE id = ?`, in.Name, ws.ID); err != nil {
		return err
	}
	return s.getWorkspace(w, r)
}

type member struct {
	UserID      int64     `json:"userId"`
	Name        string    `json:"name"`
	Email       string    `json:"email"`
	AvatarColor string    `json:"avatarColor"`
	Role        string    `json:"role"`
	JoinedAt    time.Time `json:"joinedAt"`
	WeekSeconds int64     `json:"weekSeconds"`
	AvatarURL   *string   `json:"avatarUrl"`
}

func (s *Server) listMembers(w http.ResponseWriter, r *http.Request) error {
	ws := wsFrom(r)
	ws0 := weekStart(s.Now())
	rows, err := s.DB.QueryContext(r.Context(), `SELECT u.id, u.name, u.email, u.avatar_color, m.role, m.joined_at, u.avatar_file, u.avatar_version, 0
		FROM workspace_members m JOIN users u ON u.id = m.user_id
		WHERE m.workspace_id = ? ORDER BY FIELD(m.role, 'owner', 'admin', 'member', 'viewer'), u.name`, ws.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []member{}
	for rows.Next() {
		var m member
		var file sql.NullString
		var ver int
		if err := rows.Scan(&m.UserID, &m.Name, &m.Email, &m.AvatarColor, &m.Role, &m.JoinedAt, &file, &ver, &m.WeekSeconds); err != nil {
			return err
		}
		m.AvatarURL = avatarURL(m.UserID, file, ver)
		out = append(out, m)
	}
	weekEnd := s.Now().Add(time.Second)
	workspaceID := ws.ID
	entries, err := s.timeEntries(r.Context(), timeEntryQuery{WorkspaceID: &workspaceID, From: &ws0, To: &weekEnd})
	if err != nil {
		return err
	}
	secondsByUser := make(map[int64]int64)
	for _, item := range entries {
		start, stop := item.StartAt, s.Now()
		if item.EndAt != nil {
			stop = *item.EndAt
		}
		if start.Before(ws0) {
			start = ws0
		}
		if stop.After(weekEnd) {
			stop = weekEnd
		}
		if stop.After(start) {
			secondsByUser[item.UserID] += int64(stop.Sub(start).Seconds())
		}
	}
	for i := range out {
		out[i].WeekSeconds = secondsByUser[out[i].UserID]
	}
	httpx.OK(w, map[string]any{"members": out})
	return rows.Err()
}

func checkRoleAllowed(r *http.Request, role string) error {
	switch role {
	case "member":
		return nil
	case "admin":
		return requireFeature(r, plans.FeatureCustomRoles, "The admin role")
	case "viewer":
		return requireFeature(r, plans.FeatureGuestAccess, "Guest (viewer) access")
	}
	return httpx.BadRequest("Invalid role")
}

func (s *Server) updateMember(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	uid, err := idParam(r, "userID")
	if err != nil {
		return err
	}
	var in struct {
		Role string `json:"role"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := checkRoleAllowed(r, in.Role); err != nil {
		return err
	}
	ws := wsFrom(r)
	if uid == ws.OwnerID {
		return httpx.BadRequest("The owner's role cannot be changed")
	}
	cur, err := s.memberRole(r, uid)
	if err != nil {
		return err
	}
	if (cur == "admin" || in.Role == "admin") && ws.Role != "owner" {
		return httpx.E(http.StatusForbidden, "forbidden", "Only the workspace owner can grant or change the admin role")
	}
	res, err := s.DB.ExecContext(r.Context(), `UPDATE workspace_members SET role = ? WHERE workspace_id = ? AND user_id = ? AND role <> 'owner'`, in.Role, ws.ID, uid)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return httpx.ErrNotFound
	}
	s.audit(r, userFrom(r).ID, &ws.ID, "member.role_changed", fmt.Sprint(uid), jsonString(map[string]string{"role": in.Role}))
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func (s *Server) removeMember(w http.ResponseWriter, r *http.Request) error {
	uid, err := idParam(r, "userID")
	if err != nil {
		return err
	}
	ws, me := wsFrom(r), userFrom(r)
	// Admins can remove others; anyone can leave (except the owner).
	if uid != me.ID {
		if err := requireRole(r, "admin"); err != nil {
			return err
		}
	}
	if uid == ws.OwnerID {
		return httpx.BadRequest("The workspace owner cannot be removed")
	}
	if uid != me.ID && ws.Role != "owner" {
		cur, err := s.memberRole(r, uid)
		if err != nil {
			return err
		}
		if cur == "admin" {
			return httpx.E(http.StatusForbidden, "forbidden", "Only the workspace owner can remove an admin")
		}
	}
	if err := s.stopTimeServiceTimer(r.Context(), uid, ws.ID); err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND role <> 'owner'`, ws.ID, uid); err != nil {
		return err
	}
	s.audit(r, me.ID, &ws.ID, "member.removed", fmt.Sprint(uid), "")
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

// memberRole returns a member's role in the current workspace, or 404 if they are not a member.
func (s *Server) memberRole(r *http.Request, uid int64) (string, error) {
	var role string
	err := s.DB.QueryRowContext(r.Context(), `SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?`, wsFrom(r).ID, uid).Scan(&role)
	if errors.Is(err, sql.ErrNoRows) {
		return "", httpx.ErrNotFound
	}
	return role, err
}

func (s *Server) listInvites(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	rows, err := s.DB.QueryContext(r.Context(), `SELECT id, email, role, expires_at, created_at FROM invites
		WHERE workspace_id = ? AND accepted_at IS NULL AND expires_at > ? ORDER BY created_at DESC`, wsFrom(r).ID, s.Now())
	if err != nil {
		return err
	}
	defer rows.Close()
	type inv struct {
		ID        int64     `json:"id"`
		Email     string    `json:"email"`
		Role      string    `json:"role"`
		ExpiresAt time.Time `json:"expiresAt"`
		CreatedAt time.Time `json:"createdAt"`
	}
	out := []inv{}
	for rows.Next() {
		var x inv
		if err := rows.Scan(&x.ID, &x.Email, &x.Role, &x.ExpiresAt, &x.CreatedAt); err != nil {
			return err
		}
		out = append(out, x)
	}
	httpx.OK(w, map[string]any{"invites": out})
	return rows.Err()
}

func (s *Server) createInvite(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	var in struct {
		Email string `json:"email"`
		Role  string `json:"role"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Role == "" {
		in.Role = "member"
	}
	if err := checkRoleAllowed(r, in.Role); err != nil {
		return err
	}
	email, err := normalizeEmail(in.Email)
	if err != nil {
		return err
	}
	ws := wsFrom(r)
	var exists int
	if err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM workspace_members m JOIN users u ON u.id = m.user_id
		WHERE m.workspace_id = ? AND u.email = ?`, ws.ID, email).Scan(&exists); err != nil {
		return err
	}
	if exists > 0 {
		return httpx.BadRequest("That person is already a member")
	}
	if err := s.checkLimit(r, limitMembers); err != nil {
		return err
	}
	raw, hash := auth.RandomToken()
	if _, err := s.DB.ExecContext(r.Context(), `INSERT INTO invites (workspace_id, email, role, token_hash, invited_by, expires_at) VALUES (?, ?, ?, ?, ?, ?)`,
		ws.ID, email, in.Role, hash, userFrom(r).ID, s.Now().Add(7*24*time.Hour)); err != nil {
		return err
	}
	link := s.Cfg.FrontendOrigin + "/invite/" + raw
	if s.Cfg.IsDev() {
		log.Printf("invite for %s to workspace %d: %s", email, ws.ID, link)
	}
	s.audit(r, userFrom(r).ID, &ws.ID, "member.invited", email, jsonString(map[string]string{"role": in.Role}))
	// No mail server is configured, so the link is returned for the inviter to share.
	httpx.JSON(w, http.StatusCreated, map[string]any{"link": link})
	return nil
}

func (s *Server) deleteInvite(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	id, err := idParam(r, "inviteID")
	if err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM invites WHERE id = ? AND workspace_id = ?`, id, wsFrom(r).ID); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func (s *Server) findInvite(r *http.Request) (id, wsID int64, email, role, wsName string, err error) {
	tok := chi.URLParam(r, "token")
	err = s.DB.QueryRowContext(r.Context(), `SELECT i.id, i.workspace_id, i.email, i.role, w.name FROM invites i
		JOIN workspaces w ON w.id = i.workspace_id
		WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.expires_at > ?`, auth.HashToken(tok), s.Now()).
		Scan(&id, &wsID, &email, &role, &wsName)
	if errors.Is(err, sql.ErrNoRows) {
		err = httpx.E(http.StatusNotFound, "invite_invalid", "This invite link is invalid or has expired")
	}
	return
}

func (s *Server) inviteInfo(w http.ResponseWriter, r *http.Request) error {
	_, _, email, role, wsName, err := s.findInvite(r)
	if err != nil {
		return err
	}
	httpx.OK(w, map[string]string{"workspaceName": wsName, "email": email, "role": role})
	return nil
}

func (s *Server) acceptInvite(w http.ResponseWriter, r *http.Request) error {
	id, wsID, email, role, _, err := s.findInvite(r)
	if err != nil {
		return err
	}
	u := userFrom(r)
	if u.Email != email {
		return httpx.E(http.StatusForbidden, "invite_email_mismatch", "This invite was sent to "+email+". Sign in with that account to accept it.")
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(r.Context(), `UPDATE invites SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL`, s.Now(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return httpx.E(http.StatusNotFound, "invite_invalid", "This invite link is invalid or has expired")
	}
	if _, err := tx.ExecContext(r.Context(), `INSERT IGNORE INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, ?)`, wsID, u.ID, role); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.audit(r, u.ID, &wsID, "member.joined", email, "")
	httpx.OK(w, map[string]any{"workspaceId": wsID})
	return nil
}
