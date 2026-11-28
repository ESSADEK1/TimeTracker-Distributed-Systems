package api

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"timetracker/internal/auth"
	"timetracker/internal/httpx"
	"timetracker/internal/plans"
)

type ctxKey int

const (
	userKey ctxKey = iota
	wsKey
)

const (
	accessCookie  = "tt_access"
	refreshCookie = "tt_refresh"
	csrfCookie    = "tt_csrf"
	csrfHeader    = "X-CSRF-Token"
)

type User struct {
	ID                int64           `json:"id"`
	Email             string          `json:"email"`
	Name              string          `json:"name"`
	AvatarColor       string          `json:"avatarColor"`
	Theme             string          `json:"theme"`
	WeeklyGoalMinutes int             `json:"weeklyGoalMinutes"`
	IsPlatformAdmin   bool            `json:"isPlatformAdmin"`
	CreatedAt         time.Time       `json:"createdAt"`
	AvatarURL         *string         `json:"avatarUrl"`
	Preferences       json.RawMessage `json:"preferences"`
}

type Workspace struct {
	ID         int64
	Name       string
	OwnerID    int64
	Role       string
	Plan       plans.Plan
	PlanSource plans.Source
	Grant      *plans.Grant
}

func userFrom(r *http.Request) *User    { return r.Context().Value(userKey).(*User) }
func wsFrom(r *http.Request) *Workspace { return r.Context().Value(wsKey).(*Workspace) }

var roleRank = map[string]int{"viewer": 0, "member": 1, "admin": 2, "owner": 3}

// requireRole fails unless the caller's workspace role is at least min.
func requireRole(r *http.Request, min string) error {
	if roleRank[wsFrom(r).Role] < roleRank[min] {
		return httpx.ErrForbidden
	}
	return nil
}

func idParam(r *http.Request, name string) (int64, error) {
	id, err := strconv.ParseInt(chi.URLParam(r, name), 10, 64)
	if err != nil || id <= 0 {
		return 0, httpx.ErrNotFound
	}
	return id, nil
}

func (s *Server) loadUser(ctx context.Context, id int64) (*User, error) {
	u := &User{}
	var prefs sql.NullString
	var avatar sql.NullString
	var avatarVersion int
	err := s.DB.QueryRowContext(ctx, `SELECT id, email, name, avatar_color, theme, weekly_goal_minutes, is_platform_admin, created_at, preferences, avatar_file, avatar_version
		FROM users WHERE id = ?`, id).Scan(&u.ID, &u.Email, &u.Name, &u.AvatarColor, &u.Theme, &u.WeeklyGoalMinutes, &u.IsPlatformAdmin, &u.CreatedAt, &prefs, &avatar, &avatarVersion)
	if err != nil {
		return nil, err
	}
	u.AvatarURL = avatarURL(u.ID, avatar, avatarVersion)
	u.Preferences = json.RawMessage(`{}`)
	if prefs.Valid && prefs.String != "" {
		u.Preferences = json.RawMessage(prefs.String)
	}
	return u, nil
}

// requireAuth validates the access-token cookie and loads the user fresh from the database.
func (s *Server) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(accessCookie)
		if err != nil {
			httpx.Fail(w, httpx.ErrUnauthorized)
			return
		}
		uid, err := auth.ParseAccessToken(s.Cfg.JWTSecret, c.Value)
		if err != nil {
			httpx.Fail(w, httpx.ErrUnauthorized)
			return
		}
		u, err := s.loadUser(r.Context(), uid)
		if err != nil {
			httpx.Fail(w, httpx.ErrUnauthorized)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey, u)))
	})
}

// requirePlatformAdmin relies on the user row loaded by requireAuth during this same
// request, so revoking admin rights in the database takes effect immediately. Anyone
// else gets a plain 404 so the admin surface is not advertised.
func (s *Server) requirePlatformAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if u, ok := r.Context().Value(userKey).(*User); !ok || u == nil || !u.IsPlatformAdmin {
			httpx.Fail(w, httpx.ErrNotFound)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// workspaceScope checks membership and attaches the workspace, role and effective plan.
func (s *Server) workspaceScope(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		wsID, err := idParam(r, "wsID")
		if err != nil {
			httpx.Fail(w, err)
			return
		}
		u := userFrom(r)
		ws := &Workspace{ID: wsID}
		err = s.DB.QueryRowContext(r.Context(), `SELECT w.name, w.owner_id, m.role FROM workspaces w
			JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ?
			WHERE w.id = ?`, u.ID, wsID).Scan(&ws.Name, &ws.OwnerID, &ws.Role)
		if errors.Is(err, sql.ErrNoRows) {
			httpx.Fail(w, httpx.ErrNotFound)
			return
		} else if err != nil {
			httpx.Fail(w, err)
			return
		}
		plan, src, grant, _, err := s.effectivePlan(r.Context(), wsID)
		if err != nil {
			httpx.Fail(w, err)
			return
		}
		ws.Plan, ws.PlanSource, ws.Grant = plan, src, grant
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), wsKey, ws)))
	})
}

// csrf enforces the double-submit cookie pattern on every state-changing request.
func (s *Server) csrf(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			next.ServeHTTP(w, r)
			return
		}
		c, err := r.Cookie(csrfCookie)
		hdr := r.Header.Get(csrfHeader)
		if err != nil || c.Value == "" || hdr == "" || subtle.ConstantTimeCompare([]byte(c.Value), []byte(hdr)) != 1 {
			httpx.Fail(w, httpx.E(http.StatusForbidden, "csrf", "Invalid or missing CSRF token, refresh the page"))
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) csrfToken(w http.ResponseWriter, r *http.Request) {
	tok := ""
	if c, err := r.Cookie(csrfCookie); err == nil && len(c.Value) >= 32 {
		tok = c.Value
	} else {
		tok, _ = auth.RandomToken()
		http.SetCookie(w, &http.Cookie{Name: csrfCookie, Value: tok, Path: "/", Secure: s.Cfg.CookieSecure,
			SameSite: http.SameSiteStrictMode, MaxAge: int(auth.RefreshTTL.Seconds())})
	}
	httpx.OK(w, map[string]string{"csrfToken": tok})
}

func (s *Server) setSessionCookies(w http.ResponseWriter, access, refresh string) {
	http.SetCookie(w, &http.Cookie{Name: accessCookie, Value: access, Path: "/api", HttpOnly: true, Secure: s.Cfg.CookieSecure,
		SameSite: http.SameSiteStrictMode, MaxAge: int(auth.AccessTokenTTL.Seconds())})
	if refresh != "" {
		http.SetCookie(w, &http.Cookie{Name: refreshCookie, Value: refresh, Path: "/api/auth", HttpOnly: true, Secure: s.Cfg.CookieSecure,
			SameSite: http.SameSiteStrictMode, MaxAge: int(auth.RefreshTTL.Seconds())})
	}
}

func (s *Server) clearSessionCookies(w http.ResponseWriter) {
	for _, c := range []struct{ name, path string }{{accessCookie, "/api"}, {refreshCookie, "/api/auth"}} {
		http.SetCookie(w, &http.Cookie{Name: c.name, Value: "", Path: c.path, HttpOnly: true, Secure: s.Cfg.CookieSecure,
			SameSite: http.SameSiteStrictMode, MaxAge: -1})
	}
}

// audit records a security-relevant action. Failures are logged by the caller's error path only.
func (s *Server) audit(r *http.Request, actorID int64, wsID *int64, action, target, meta string) {
	if meta == "" {
		meta = "{}"
	}
	var ws any
	if wsID != nil {
		ws = *wsID
	}
	_, _ = s.DB.ExecContext(r.Context(), `INSERT INTO audit_logs (actor_id, workspace_id, action, target, ip, meta) VALUES (?, ?, ?, ?, ?, ?)`,
		actorID, ws, action, target, httpx.ClientIP(r), meta)
}

// canSeeTeam reports whether the caller may view other members' time (admins and owners).
func canSeeTeam(r *http.Request) bool { return roleRank[wsFrom(r).Role] >= roleRank["admin"] }
