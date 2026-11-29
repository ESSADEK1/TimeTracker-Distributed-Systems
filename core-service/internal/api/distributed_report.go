package api

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"

	"timetracker/internal/httpx"
)

// distributedReport proxies the separately computed report after workspaceScope
// has verified membership. The caller never chooses the workspace ID directly.
func (s *Server) distributedReport(w http.ResponseWriter, r *http.Request) error {
	base := os.Getenv("REPORTING_URL")
	if base == "" {
		return fmt.Errorf("REPORTING_URL is not configured")
	}
	query := url.Values{}
	query.Set("workspaceId", fmt.Sprint(wsFrom(r).ID))
	if !canSeeTeam(r) {
		query.Set("userId", fmt.Sprint(userFrom(r).ID))
	}
	for _, key := range []string{"from", "to"} {
		if value := r.URL.Query().Get(key); value != "" {
			if _, err := time.Parse(time.RFC3339Nano, value); err != nil {
				return httpx.BadRequest("Invalid " + key + " date")
			}
			query.Set(key, value)
		}
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, base+"/api/reports/summary?"+query.Encode(), nil)
	if err != nil {
		return err
	}
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return httpx.E(http.StatusServiceUnavailable, "reporting_unavailable", "Reporting service is temporarily unavailable")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return httpx.E(http.StatusServiceUnavailable, "reporting_unavailable", "Reporting service is temporarily unavailable")
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, err = io.Copy(w, io.LimitReader(resp.Body, 1<<20))
	return err
}
