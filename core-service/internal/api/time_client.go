package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"timetracker/internal/httpx"
)

type timeEntryQuery struct {
	WorkspaceID *int64
	UserID      *int64
	ProjectID   *int64
	TaskID      *int64
	From        *time.Time
	To          *time.Time
	Running     bool
}

func (s *Server) timeEntries(ctx context.Context, query timeEntryQuery) ([]entry, error) {
	if query.WorkspaceID == nil {
		if workspace, ok := ctx.Value(wsKey).(*Workspace); ok {
			workspaceID := workspace.ID
			query.WorkspaceID = &workspaceID
		}
	}
	base := os.Getenv("TIME_SERVICE_URL")
	if base == "" {
		base = "http://time-service:8081"
	}
	target, err := url.Parse(base + "/internal/time-entries")
	if err != nil {
		return nil, httpx.E(http.StatusServiceUnavailable, "time_service_unavailable", "Time Service is temporarily unavailable")
	}
	values := target.Query()
	if query.WorkspaceID != nil {
		values.Set("workspaceId", strconv.FormatInt(*query.WorkspaceID, 10))
	}
	if query.UserID != nil {
		values.Set("userId", strconv.FormatInt(*query.UserID, 10))
	}
	if query.ProjectID != nil {
		values.Set("projectId", strconv.FormatInt(*query.ProjectID, 10))
	}
	if query.TaskID != nil {
		values.Set("taskId", strconv.FormatInt(*query.TaskID, 10))
	}
	if query.From != nil {
		values.Set("from", query.From.UTC().Format(time.RFC3339Nano))
	}
	if query.To != nil {
		values.Set("to", query.To.UTC().Format(time.RFC3339Nano))
	}
	if query.Running {
		values.Set("running", "true")
	}
	target.RawQuery = values.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-Service-Token", os.Getenv("CORE_SERVICE_TOKEN"))
	resp, err := (&http.Client{Timeout: 5 * time.Second}).Do(req)
	if err != nil {
		return nil, httpx.E(http.StatusServiceUnavailable, "time_service_unavailable", "Time Service is temporarily unavailable")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, httpx.E(http.StatusServiceUnavailable, "time_service_unavailable", "Time Service is temporarily unavailable")
	}
	var result struct {
		Entries []entry `json:"entries"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, fmt.Errorf("decode Time Service entries: %w", err)
	}
	return result.Entries, nil
}

func sumEntrySeconds(entries []entry) int64 {
	var total int64
	for _, item := range entries {
		total += item.DurationSeconds
	}
	return total
}

func (s *Server) stopTimeServiceTimer(ctx context.Context, userID, workspaceID int64) error {
	base := os.Getenv("TIME_SERVICE_URL")
	if base == "" {
		base = "http://time-service:8081"
	}
	body, err := json.Marshal(map[string]int64{"userId": userID, "workspaceId": workspaceID})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/internal/timers/stop", strings.NewReader(string(body)))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Service-Token", os.Getenv("CORE_SERVICE_TOKEN"))
	resp, err := (&http.Client{Timeout: 5 * time.Second}).Do(req)
	if err != nil {
		return httpx.E(http.StatusServiceUnavailable, "time_service_unavailable", "Time Service is temporarily unavailable")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return httpx.E(http.StatusServiceUnavailable, "time_service_unavailable", "Time Service is temporarily unavailable")
	}
	return nil
}
