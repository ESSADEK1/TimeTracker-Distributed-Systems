package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
)

type entryReader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func nullableString(value sql.NullString) *string {
	if !value.Valid {
		return nil
	}
	return &value.String
}

func nullableRate(value sql.NullInt64) *int {
	if !value.Valid {
		return nil
	}
	result := int(value.Int64)
	return &result
}

func closeRunningTimer(ctx context.Context, tx *sql.Tx, userID int64, stoppedAt time.Time, requestID string) error {
	var id, workspaceID int64
	var projectID, taskID, rate sql.NullInt64
	var projectName, projectColor, clientName, taskTitle sql.NullString
	var description, rawTags string
	var userName, userColor string
	var startedAt time.Time
	var billable bool
	err := tx.QueryRowContext(ctx, "SELECT id,workspace_id,project_id,task_id,user_name,user_color,project_name,project_color,client_name,task_title,hourly_rate_cents,description,start_at,billable,tags FROM time_entries WHERE user_id=? AND end_at IS NULL FOR UPDATE", userID).
		Scan(&id, &workspaceID, &projectID, &taskID, &userName, &userColor, &projectName, &projectColor, &clientName, &taskTitle, &rate, &description, &startedAt, &billable, &rawTags)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if !stoppedAt.After(startedAt) {
		stoppedAt = startedAt.Add(time.Second)
	}
	if _, err := tx.ExecContext(ctx, "UPDATE time_entries SET end_at=? WHERE id=? AND user_id=? AND end_at IS NULL", stoppedAt, id, userID); err != nil {
		return err
	}
	data := entryEvent{EntryID: id, WorkspaceID: workspaceID, UserID: userID, UserName: userName, UserColor: userColor, ProjectName: nullableString(projectName), ProjectColor: nullableString(projectColor), ClientName: nullableString(clientName), TaskTitle: nullableString(taskTitle), HourlyRateCents: nullableRate(rate), Description: description, StartAt: startedAt, EndAt: &stoppedAt, Billable: billable, Minutes: int(stoppedAt.Sub(startedAt).Minutes())}
	if projectID.Valid {
		data.ProjectID = &projectID.Int64
	}
	if taskID.Valid {
		data.TaskID = &taskID.Int64
	}
	if err := json.Unmarshal([]byte(rawTags), &data.Tags); err != nil {
		return err
	}
	_, err = recordOutbox(ctx, tx, "timer.stopped", requestID, data, stoppedAt)
	return err
}

func readEntryEvent(ctx context.Context, query entryReader, id, userID, workspaceID int64) (entryEvent, error) {
	var data entryEvent
	var projectID, taskID, rate sql.NullInt64
	var projectName, projectColor, clientName, taskTitle sql.NullString
	var endAt sql.NullTime
	var tags string
	err := query.QueryRowContext(ctx, "SELECT id,workspace_id,user_id,project_id,task_id,user_name,user_color,project_name,project_color,client_name,task_title,hourly_rate_cents,description,start_at,end_at,billable,tags FROM time_entries WHERE id=? AND user_id=? AND workspace_id=?", id, userID, workspaceID).
		Scan(&data.EntryID, &data.WorkspaceID, &data.UserID, &projectID, &taskID, &data.UserName, &data.UserColor, &projectName, &projectColor, &clientName, &taskTitle, &rate, &data.Description, &data.StartAt, &endAt, &data.Billable, &tags)
	if err != nil {
		return entryEvent{}, err
	}
	if projectID.Valid {
		data.ProjectID = &projectID.Int64
	}
	if taskID.Valid {
		data.TaskID = &taskID.Int64
	}
	data.ProjectName, data.ProjectColor, data.ClientName, data.TaskTitle, data.HourlyRateCents = nullableString(projectName), nullableString(projectColor), nullableString(clientName), nullableString(taskTitle), nullableRate(rate)
	if endAt.Valid {
		data.EndAt = &endAt.Time
		data.Minutes = int(endAt.Time.Sub(data.StartAt).Minutes())
	} else {
		data.Minutes = int(time.Since(data.StartAt).Minutes())
	}
	if err := json.Unmarshal([]byte(tags), &data.Tags); err != nil {
		return entryEvent{}, err
	}
	if data.Tags == nil {
		data.Tags = []string{}
	}
	return data, nil
}

func (a *app) updateEntry(w http.ResponseWriter, r *http.Request, uid, ws, id int64) {
	var fields map[string]json.RawMessage
	if json.NewDecoder(r.Body).Decode(&fields) != nil || len(fields) == 0 {
		writeError(w, http.StatusBadRequest, "invalid_entry_update")
		return
	}
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable")
		return
	}
	defer tx.Rollback()
	data, err := readEntryEvent(r.Context(), tx, id, uid, ws)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "entry_not_found")
		return
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "entry_unavailable")
		return
	}
	updates := make([]string, 0, len(fields))
	args := make([]any, 0, len(fields)+3)
	referencesChanged := false
	for key, raw := range fields {
		switch key {
		case "description":
			if json.Unmarshal(raw, &data.Description) != nil || len(data.Description) > 255 {
				writeError(w, http.StatusBadRequest, "invalid_description")
				return
			}
			updates, args = append(updates, "description=?"), append(args, data.Description)
		case "projectId":
			var value *int64
			if string(raw) != "null" && json.Unmarshal(raw, &value) != nil {
				writeError(w, http.StatusBadRequest, "invalid_project_id")
				return
			}
			data.ProjectID = value
			referencesChanged = true
			updates, args = append(updates, "project_id=?"), append(args, value)
		case "taskId":
			var value *int64
			if string(raw) != "null" && json.Unmarshal(raw, &value) != nil {
				writeError(w, http.StatusBadRequest, "invalid_task_id")
				return
			}
			data.TaskID = value
			referencesChanged = true
			updates, args = append(updates, "task_id=?"), append(args, value)
		case "billable":
			if json.Unmarshal(raw, &data.Billable) != nil {
				writeError(w, http.StatusBadRequest, "invalid_billable")
				return
			}
			updates, args = append(updates, "billable=?"), append(args, data.Billable)
		case "tags":
			if json.Unmarshal(raw, &data.Tags) != nil {
				writeError(w, http.StatusBadRequest, "invalid_tags")
				return
			}
			tags, _ := json.Marshal(data.Tags)
			updates, args = append(updates, "tags=?"), append(args, string(tags))
		case "startAt":
			if json.Unmarshal(raw, &data.StartAt) != nil {
				writeError(w, http.StatusBadRequest, "invalid_start_at")
				return
			}
			updates, args = append(updates, "start_at=?"), append(args, data.StartAt.UTC())
		case "endAt":
			if string(raw) == "null" {
				data.EndAt = nil
			} else {
				var value time.Time
				if json.Unmarshal(raw, &value) != nil {
					writeError(w, http.StatusBadRequest, "invalid_end_at")
					return
				}
				data.EndAt = &value
			}
			updates, args = append(updates, "end_at=?"), append(args, data.EndAt)
		default:
			writeError(w, http.StatusBadRequest, "unsupported_entry_field")
			return
		}
	}
	if data.EndAt != nil && !data.EndAt.After(data.StartAt) {
		writeError(w, http.StatusBadRequest, "invalid_entry_range")
		return
	}
	if referencesChanged {
		metadata, status := a.entryMetadata(r, uid, ws, data.ProjectID, data.TaskID)
		if status != http.StatusOK {
			writeError(w, status, "time_reference_unavailable")
			return
		}
		data.UserName, data.UserColor = metadata.UserName, metadata.UserColor
		data.ProjectID = metadata.ProjectID
		data.ProjectName, data.ProjectColor, data.ClientName = metadata.ProjectName, metadata.ProjectColor, metadata.ClientName
		data.TaskTitle, data.HourlyRateCents = metadata.TaskTitle, metadata.HourlyRateCents
		updates = append(updates, "user_name=?", "user_color=?", "project_name=?", "project_color=?", "client_name=?", "task_title=?", "hourly_rate_cents=?")
		args = append(args, metadata.UserName, metadata.UserColor, metadata.ProjectName, metadata.ProjectColor, metadata.ClientName, metadata.TaskTitle, metadata.HourlyRateCents)
	}
	args = append(args, id, uid, ws)
	if _, err = tx.ExecContext(r.Context(), "UPDATE time_entries SET "+strings.Join(updates, ",")+" WHERE id=? AND user_id=? AND workspace_id=?", args...); err != nil {
		writeError(w, http.StatusServiceUnavailable, "entry_update_failed")
		return
	}
	if data.EndAt != nil {
		data.Minutes = int(data.EndAt.Sub(data.StartAt).Minutes())
	}
	if _, err = recordOutbox(r.Context(), tx, "time_entry.created", r.Header.Get("X-Request-ID"), data, time.Now()); err != nil {
		writeError(w, http.StatusServiceUnavailable, "event_record_failed")
		return
	}
	if err = tx.Commit(); err != nil {
		writeError(w, http.StatusServiceUnavailable, "entry_commit_failed")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"id": id, "workspaceId": ws, "userId": uid, "userName": data.UserName, "userColor": data.UserColor, "projectName": data.ProjectName, "projectColor": data.ProjectColor, "clientName": data.ClientName, "taskTitle": data.TaskTitle, "hourlyRateCents": data.HourlyRateCents, "description": data.Description, "startAt": data.StartAt, "endAt": data.EndAt, "projectId": data.ProjectID, "taskId": data.TaskID, "billable": data.Billable, "tags": data.Tags})
}

func (a *app) deleteEntry(w http.ResponseWriter, r *http.Request, uid, ws, id int64) {
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable")
		return
	}
	defer tx.Rollback()
	data, err := readEntryEvent(r.Context(), tx, id, uid, ws)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "entry_not_found")
		return
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "entry_unavailable")
		return
	}
	if _, err = tx.ExecContext(r.Context(), "DELETE FROM time_entries WHERE id=? AND user_id=? AND workspace_id=?", id, uid, ws); err != nil {
		writeError(w, http.StatusServiceUnavailable, "entry_delete_failed")
		return
	}
	if _, err = recordOutbox(r.Context(), tx, "time_entry.deleted", r.Header.Get("X-Request-ID"), data, time.Now()); err != nil {
		writeError(w, http.StatusServiceUnavailable, "event_record_failed")
		return
	}
	if err = tx.Commit(); err != nil {
		writeError(w, http.StatusServiceUnavailable, "entry_commit_failed")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *app) presence(w http.ResponseWriter, r *http.Request, workspaceID int64) {
	rows, err := a.db.QueryContext(r.Context(), "SELECT id,workspace_id,user_id,user_name,user_color,project_name,project_color,client_name,task_title,hourly_rate_cents,description,start_at,project_id,task_id,billable,tags FROM time_entries WHERE workspace_id=? AND end_at IS NULL ORDER BY start_at", workspaceID)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "presence_unavailable")
		return
	}
	defer rows.Close()
	items := make([]map[string]any, 0)
	for rows.Next() {
		var id, workspace, userID int64
		var description, rawTags, userName, userColor string
		var projectName, projectColor, clientName, taskTitle sql.NullString
		var startedAt time.Time
		var projectID, taskID, rate sql.NullInt64
		var billable bool
		if err := rows.Scan(&id, &workspace, &userID, &userName, &userColor, &projectName, &projectColor, &clientName, &taskTitle, &rate, &description, &startedAt, &projectID, &taskID, &billable, &rawTags); err != nil {
			writeError(w, http.StatusServiceUnavailable, "presence_unavailable")
			return
		}
		var project, task any
		if projectID.Valid {
			project = projectID.Int64
		}
		if taskID.Valid {
			task = taskID.Int64
		}
		items = append(items, map[string]any{"id": id, "workspaceId": workspace, "userId": userID, "userName": userName, "userColor": userColor, "projectName": nullableString(projectName), "projectColor": nullableString(projectColor), "clientName": nullableString(clientName), "taskTitle": nullableString(taskTitle), "hourlyRateCents": nullableRate(rate), "description": description, "startAt": startedAt, "endAt": nil, "projectId": project, "taskId": task, "billable": billable, "tags": json.RawMessage(rawTags)})
	}
	if err := rows.Err(); err != nil {
		writeError(w, http.StatusServiceUnavailable, "presence_unavailable")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"entries": items})
}
