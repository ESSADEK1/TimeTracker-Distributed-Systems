package api

import (
	"context"
	"net/http"
	"time"

	"timetracker/internal/httpx"
)

// handleHealth reports whether this service can do its job: it must reach its database.
func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := s.DB.PingContext(ctx); err != nil {
		httpx.JSON(w, http.StatusServiceUnavailable, map[string]string{"status": "degraded", "database": "down"})
		return
	}
	httpx.OK(w, map[string]string{"status": "ok", "database": "up"})
}