package main

import (
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

func validServiceToken(r *http.Request) bool {
	expected, supplied := env("CORE_SERVICE_TOKEN", ""), r.Header.Get("X-Service-Token")
	return expected != "" && len(expected) == len(supplied) && subtle.ConstantTimeCompare([]byte(expected), []byte(supplied)) == 1
}

func (a *app) entryMetadata(r *http.Request, userID, workspaceID int64, projectID, taskID *int64) (entryMetadata, int) {
	member, status := a.members.get(r.Context(), userID, workspaceID)
	if status != http.StatusOK {
		return entryMetadata{}, status
	}
	metadata := entryMetadata{UserName: member.UserName, UserColor: member.UserColor}
	if projectID == nil && taskID == nil {
		return metadata, http.StatusOK
	}
	base := env("CORE_SERVICE_URL", "http://core-service:8080/api")
	target, err := url.Parse(fmt.Sprintf("%s/internal/workspaces/%d/time-references", base, workspaceID))
	if err != nil {
		return entryMetadata{}, http.StatusServiceUnavailable
	}
	query := target.Query()
	if projectID != nil {
		query.Set("projectId", strconv.FormatInt(*projectID, 10))
	}
	if taskID != nil {
		query.Set("taskId", strconv.FormatInt(*taskID, 10))
	}
	target.RawQuery = query.Encode()
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, target.String(), nil)
	if err != nil {
		return entryMetadata{}, http.StatusServiceUnavailable
	}
	req.Header.Set("X-Service-Token", env("CORE_SERVICE_TOKEN", ""))
	resp, err := (&http.Client{Timeout: 2 * time.Second}).Do(req)
	if err != nil {
		return entryMetadata{}, http.StatusServiceUnavailable
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return entryMetadata{}, http.StatusBadRequest
	}
	if resp.StatusCode != http.StatusOK {
		return entryMetadata{}, http.StatusServiceUnavailable
	}
	if err := json.NewDecoder(resp.Body).Decode(&metadata); err != nil {
		return entryMetadata{}, http.StatusServiceUnavailable
	}
	metadata.UserName, metadata.UserColor = member.UserName, member.UserColor
	return metadata, http.StatusOK
}

func (a *app) internalEntries(w http.ResponseWriter, r *http.Request) {
	if !validServiceToken(r) {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	query := "SELECT id,workspace_id,user_id,user_name,user_color,project_name,project_color,client_name,task_title,hourly_rate_cents,description,start_at,end_at,project_id,task_id,billable,tags FROM time_entries WHERE 1=1"
	args := make([]any, 0, 6)
	for _, field := range []struct{ key, column string }{{"workspaceId", "workspace_id"}, {"userId", "user_id"}, {"projectId", "project_id"}, {"taskId", "task_id"}} {
		if value := r.URL.Query().Get(field.key); value != "" {
			id, err := strconv.ParseInt(value, 10, 64)
			if err != nil || id < 1 {
				writeError(w, http.StatusBadRequest, "invalid_"+field.key)
				return
			}
			query += " AND " + field.column + "=?"
			args = append(args, id)
		}
	}
	if r.URL.Query().Get("from") != "" {
		from, err := time.Parse(time.RFC3339Nano, r.URL.Query().Get("from"))
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_from")
			return
		}
		query += " AND COALESCE(end_at,UTC_TIMESTAMP(6))>?"
		args = append(args, from.UTC())
	}
	if r.URL.Query().Get("to") != "" {
		to, err := time.Parse(time.RFC3339Nano, r.URL.Query().Get("to"))
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_to")
			return
		}
		query += " AND start_at<?"
		args = append(args, to.UTC())
	}
	if r.URL.Query().Get("running") == "true" {
		query += " AND end_at IS NULL"
	}
	query += " ORDER BY start_at DESC LIMIT 20000"
	rows, err := a.db.QueryContext(r.Context(), query, args...)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "time_entries_unavailable")
		return
	}
	defer rows.Close()
	items := make([]map[string]any, 0)
	now := time.Now().UTC()
	for rows.Next() {
		var id, workspaceID, userID int64
		var description, rawTags, userName, userColor string
		var projectName, projectColor, clientName, taskTitle sql.NullString
		var startedAt time.Time
		var endedAt sql.NullTime
		var projectID, taskID, rate sql.NullInt64
		var billable bool
		if err := rows.Scan(&id, &workspaceID, &userID, &userName, &userColor, &projectName, &projectColor, &clientName, &taskTitle, &rate, &description, &startedAt, &endedAt, &projectID, &taskID, &billable, &rawTags); err != nil {
			writeError(w, http.StatusServiceUnavailable, "time_entries_unavailable")
			return
		}
		var endAt, project, task any
		stop := now
		if endedAt.Valid {
			endAt = endedAt.Time
			stop = endedAt.Time
		}
		if projectID.Valid {
			project = projectID.Int64
		}
		if taskID.Valid {
			task = taskID.Int64
		}
		items = append(items, map[string]any{"id": id, "workspaceId": workspaceID, "userId": userID, "userName": userName, "userColor": userColor, "projectName": nullableString(projectName), "projectColor": nullableString(projectColor), "clientName": nullableString(clientName), "taskTitle": nullableString(taskTitle), "hourlyRateCents": nullableRate(rate), "description": description, "startAt": startedAt, "endAt": endAt, "durationSeconds": int64(stop.Sub(startedAt).Seconds()), "projectId": project, "taskId": task, "billable": billable, "tags": json.RawMessage(rawTags)})
	}
	if err := rows.Err(); err != nil {
		writeError(w, http.StatusServiceUnavailable, "time_entries_unavailable")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"entries": items})
}

func (a *app) internalStopTimer(w http.ResponseWriter, r *http.Request) {
	if !validServiceToken(r) {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var input struct {
		UserID      int64 `json:"userId"`
		WorkspaceID int64 `json:"workspaceId"`
	}
	if json.NewDecoder(r.Body).Decode(&input) != nil || input.UserID < 1 || input.WorkspaceID < 1 {
		writeError(w, http.StatusBadRequest, "invalid_timer_request")
		return
	}
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable")
		return
	}
	defer tx.Rollback()
	var id int64
	err = tx.QueryRowContext(r.Context(), "SELECT id FROM time_entries WHERE user_id=? AND workspace_id=? AND end_at IS NULL FOR UPDATE", input.UserID, input.WorkspaceID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]bool{"stopped": false})
		return
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_lookup_failed")
		return
	}
	data, err := readEntryEvent(r.Context(), tx, id, input.UserID, input.WorkspaceID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_lookup_failed")
		return
	}
	now := time.Now().UTC()
	if !now.After(data.StartAt) {
		now = data.StartAt.Add(time.Second)
	}
	if _, err := tx.ExecContext(r.Context(), "UPDATE time_entries SET end_at=? WHERE id=? AND end_at IS NULL", now, id); err != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_stop_failed")
		return
	}
	data.EndAt = &now
	data.Minutes = int(now.Sub(data.StartAt).Minutes())
	if _, err := recordOutbox(r.Context(), tx, "timer.stopped", "", data, now); err != nil {
		writeError(w, http.StatusServiceUnavailable, "event_record_failed")
		return
	}
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_commit_failed")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"stopped": true, "entryId": id})
}
