// Package api wires HTTP routes to handlers.
package api

import (
	"database/sql"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"timetracker/internal/config"
	"timetracker/internal/httpx"
)

type Server struct {
	DB     *sql.DB
	Cfg    config.Config
	Now    func() time.Time
	Events *Publisher

	authLimiter  *httpx.RateLimiter
	adminLimiter *httpx.RateLimiter
}

func New(db *sql.DB, cfg config.Config) *Server {
	return &Server{
		DB:           db,
		Cfg:          cfg,
		Now:          func() time.Time { return time.Now().UTC() },
		Events:       NewPublisher(os.Getenv("AMQP_URL")),
		authLimiter:  httpx.NewRateLimiter(10, time.Minute),
		adminLimiter: httpx.NewRateLimiter(60, time.Minute),
	}
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(s.securityHeaders)
	r.Use(s.cors)
	r.Use(s.csrf)

	r.Route("/api", func(r chi.Router) {
		r.Get("/health", s.handleHealth)
		r.Get("/plans", s.listPlans)
		r.Get("/auth/csrf", s.csrfToken)

		r.Group(func(r chi.Router) {
			r.Use(s.authLimiter.Middleware)
			r.Post("/auth/register", httpx.Handler(s.register))
			r.Post("/auth/login", httpx.Handler(s.login))
			r.Post("/auth/refresh", httpx.Handler(s.refresh))
			r.Post("/contact", httpx.Handler(s.contact))
		})
		r.Post("/auth/logout", httpx.Handler(s.logout))
		r.Get("/invites/{token}", httpx.Handler(s.inviteInfo))

		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/me", httpx.Handler(s.me))
			r.Patch("/me", httpx.Handler(s.updateMe))
			r.With(s.authLimiter.Middleware).Post("/me/password", httpx.Handler(s.changePassword))
			r.Patch("/me/preferences", httpx.Handler(s.updatePreferences))
			r.Post("/me/avatar", httpx.Handler(s.uploadAvatar))
			r.Delete("/me/avatar", httpx.Handler(s.deleteAvatar))
			r.Get("/me/sessions", httpx.Handler(s.listSessions))
			r.Delete("/me/sessions/{sessionID}", httpx.Handler(s.revokeSession))
			r.Post("/me/sessions/revoke-others", httpx.Handler(s.revokeOtherSessions))
			r.Get("/me/export", httpx.Handler(s.exportData))
			r.With(s.authLimiter.Middleware).Post("/me/delete", httpx.Handler(s.deleteAccount))
			r.Get("/users/{userID}/avatar", httpx.Handler(s.getAvatar))
			r.Post("/invites/{token}/accept", httpx.Handler(s.acceptInvite))
			r.Get("/workspaces", httpx.Handler(s.listWorkspaces))
			r.Post("/workspaces", httpx.Handler(s.createWorkspace))
			r.Get("/timer", httpx.Handler(s.currentTimer))

			r.Route("/w/{wsID}", func(r chi.Router) {
				r.Use(s.workspaceScope)
				s.workspaceRoutes(r)
			})

			// Platform administration. Hidden (404) for everyone except platform admins,
			// whose flag is re-read from the database on every request.
			r.Route("/admin", func(r chi.Router) {
				r.Use(s.requirePlatformAdmin)
				r.Use(s.adminLimiter.Middleware)
				r.Get("/stats", httpx.Handler(s.adminStats))
				r.Get("/users", httpx.Handler(s.adminUsers))
				r.Get("/workspaces", httpx.Handler(s.adminWorkspaces))
				r.Get("/grants", httpx.Handler(s.adminListGrants))
				r.Post("/grants", httpx.Handler(s.adminCreateGrant))
				r.Post("/grants/{grantID}/revoke", httpx.Handler(s.adminRevokeGrant))
				r.Get("/audit", httpx.Handler(s.adminAudit))
				r.Get("/messages", httpx.Handler(s.adminMessages))
				r.Patch("/messages/{messageID}", httpx.Handler(s.adminMarkMessage))
			})
		})
		r.NotFound(func(w http.ResponseWriter, _ *http.Request) { httpx.Fail(w, httpx.ErrNotFound) })
	})
	if s.Cfg.StaticDir != "" {
		r.NotFound(spaHandler(s.Cfg.StaticDir))
	}
	return r
}

// spaHandler serves the built frontend, falling back to index.html for client-side routes.
func spaHandler(dir string) http.HandlerFunc {
	fs := http.FileServer(http.Dir(dir))
	return func(w http.ResponseWriter, r *http.Request) {
		p := filepath.Join(dir, filepath.FromSlash(path.Clean("/"+r.URL.Path)))
		if info, err := os.Stat(p); err != nil || info.IsDir() {
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeFile(w, r, filepath.Join(dir, "index.html"))
			return
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		fs.ServeHTTP(w, r)
	}
}

func (s *Server) workspaceRoutes(r chi.Router) {
	h := httpx.Handler
	r.Get("/", h(s.getWorkspace))
	r.Patch("/", h(s.updateWorkspace))
	r.Get("/search", h(s.search))
	r.Get("/dashboard", h(s.dashboard))
	r.Get("/distributed-report", h(s.distributedReport))

	r.Get("/members", h(s.listMembers))
	r.Patch("/members/{userID}", h(s.updateMember))
	r.Delete("/members/{userID}", h(s.removeMember))
	r.Get("/invites", h(s.listInvites))
	r.Post("/invites", h(s.createInvite))
	r.Delete("/invites/{inviteID}", h(s.deleteInvite))

	r.Get("/clients", h(s.listClients))
	r.Post("/clients", h(s.createClient))
	r.Patch("/clients/{clientID}", h(s.updateClient))
	r.Delete("/clients/{clientID}", h(s.deleteClient))

	r.Get("/projects", h(s.listProjects))
	r.Post("/projects", h(s.createProject))
	r.Patch("/projects/{projectID}", h(s.updateProject))
	r.Delete("/projects/{projectID}", h(s.deleteProject))
	r.Get("/projects/{projectID}/boards", h(s.listBoards))
	r.Post("/projects/{projectID}/boards", h(s.createBoard))

	r.Get("/boards/{boardID}", h(s.getBoard))
	r.Patch("/boards/{boardID}", h(s.updateBoard))
	r.Delete("/boards/{boardID}", h(s.deleteBoard))
	r.Post("/boards/{boardID}/columns", h(s.createColumn))
	r.Patch("/columns/{columnID}", h(s.updateColumn))
	r.Delete("/columns/{columnID}", h(s.deleteColumn))

	r.Get("/tasks", h(s.listMyTasks))
	r.Post("/tasks", h(s.createTask))
	r.Get("/tasks/{taskID}", h(s.getTask))
	r.Patch("/tasks/{taskID}", h(s.updateTask))
	r.Delete("/tasks/{taskID}", h(s.deleteTask))
	r.Post("/tasks/{taskID}/move", h(s.moveTask))
	r.Post("/tasks/{taskID}/duplicate", h(s.duplicateTask))
	r.Post("/tasks/{taskID}/attachments", h(s.uploadAttachment))
	r.Get("/attachments/{attachmentID}", h(s.downloadAttachment))
	r.Delete("/attachments/{attachmentID}", h(s.deleteAttachment))
	r.Post("/tasks/{taskID}/comments", h(s.addComment))
	r.Post("/tasks/{taskID}/checklist", h(s.addChecklistItem))
	r.Patch("/checklist/{itemID}", h(s.updateChecklistItem))
	r.Delete("/checklist/{itemID}", h(s.deleteChecklistItem))

	r.Get("/time-entries", h(s.listEntries))
	r.Post("/time-entries", h(s.createEntry))
	r.Patch("/time-entries/{entryID}", h(s.updateEntry))
	r.Delete("/time-entries/{entryID}", h(s.deleteEntry))
	r.Post("/timer/start", h(s.startTimer))
	r.Post("/timer/stop", h(s.stopTimer))
	r.Get("/tags", h(s.listTags))
	r.Get("/presence", h(s.presence))

	r.Get("/reports/summary", h(s.reportSummary))
	r.Get("/reports/export.csv", h(s.reportCSV))
	r.Get("/reports/invoice", h(s.reportInvoice))
	r.Get("/saved-reports", h(s.listSavedReports))
	r.Post("/saved-reports", h(s.createSavedReport))
	r.Delete("/saved-reports/{reportID}", h(s.deleteSavedReport))

	r.Get("/approvals", h(s.listApprovals))
	r.Post("/approvals/submit", h(s.submitTimesheet))
	r.Post("/approvals/{approvalID}/review", h(s.reviewTimesheet))
	r.Get("/audit", h(s.workspaceAudit))

	r.Get("/billing", h(s.getBilling))
	r.Post("/billing/checkout", h(s.checkout))
	r.Post("/billing/cancel", h(s.cancelSubscription))
	r.Post("/billing/contact-sales", h(s.contactSales))
}

// appCSP applies to the built frontend. Inline styles are allowed because the
// animation library writes style attributes; scripts are same-origin only.
const appCSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
	"font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; " +
	"object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"

func (s *Server) securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		h.Set("Cache-Control", "no-store")
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Content-Security-Policy", appCSP)
		}
		if s.Cfg.CookieSecure {
			h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if origin := r.Header.Get("Origin"); origin != "" && origin == s.Cfg.FrontendOrigin {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
			w.Header().Add("Vary", "Origin")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
