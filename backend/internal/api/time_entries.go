package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"time"

	"timetracker/internal/httpx"
)

type entry struct {
	ID              int64      `json:"id"`
	WorkspaceID     int64      `json:"workspaceId"`
	UserID          int64      `json:"userId"`
	UserName        string     `json:"userName"`
	UserColor       string     `json:"userColor"`
	ProjectID       *int64     `json:"projectId"`
	ProjectName     *string    `json:"projectName"`
	ProjectColor    *string    `json:"projectColor"`
	ClientName      *string    `json:"clientName"`
	TaskID          *int64     `json:"taskId"`
	TaskTitle       *string    `json:"taskTitle"`
	Description     string     `json:"description"`
	StartAt         time.Time  `json:"startAt"`
	EndAt           *time.Time `json:"endAt"`
	DurationSeconds int64      `json:"durationSeconds"`
	Billable        bool       `json:"billable"`
	Tags            []string   `json:"tags"`
	HourlyRateCents *int       `json:"hourlyRateCents"`
	UserAvatar      *string    `json:"userAvatar"`
}

const entrySelect = `SELECT e.id, e.workspace_id, e.user_id, u.name, u.avatar_color, e.project_id, p.name, p.color, c.name, e.task_id, t.title,
	e.description, e.start_at, e.end_at, e.billable, e.tags, p.hourly_rate_cents, u.avatar_file, u.avatar_version
	FROM time_entries e JOIN users u ON u.id = e.user_id
	LEFT JOIN projects p ON p.id = e.project_id
	LEFT JOIN clients c ON c.id = p.client_id
	LEFT JOIN tasks t ON t.id = e.task_id `

func (s *Server) queryEntries(ctx context.Context, where string, args ...any) ([]entry, error) {
	rows, err := s.DB.QueryContext(ctx, entrySelect+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	now := s.Now()
	out := []entry{}
	for rows.Next() {
		var e entry
		var pid, tid, rate sql.NullInt64
		var pname, pcolor, cname, ttitle sql.NullString
		var end sql.NullTime
		var tags string
		var avatarFile sql.NullString
		var avatarVersion int
		if err := rows.Scan(&e.ID, &e.WorkspaceID, &e.UserID, &e.UserName, &e.UserColor, &pid, &pname, &pcolor, &cname, &tid, &ttitle,
			&e.Description, &e.StartAt, &end, &e.Billable, &tags, &rate, &avatarFile, &avatarVersion); err != nil {
			return nil, err
		}
		e.ProjectID, e.ProjectName, e.ProjectColor, e.ClientName = nullInt64Ptr(pid), nullStringPtr(pname), nullStringPtr(pcolor), nullStringPtr(cname)
		e.TaskID, e.TaskTitle, e.EndAt, e.HourlyRateCents = nullInt64Ptr(tid), nullStringPtr(ttitle), nullTimePtr(end), nullIntPtr(rate)
		stop := now
		if e.EndAt != nil {
			stop = *e.EndAt
		}
		e.DurationSeconds = int64(stop.Sub(e.StartAt).Seconds())
		e.Tags = parseStringList(tags)
		e.UserAvatar = avatarURL(e.UserID, avatarFile, avatarVersion)
		out = append(out, e)
	}
	return out, rows.Err()
}

func parseRange(r *http.Request, defFrom, defTo time.Time) (time.Time, time.Time, error) {
	from, to := defFrom, defTo
	if v := r.URL.Query().Get("from"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			return from, to, httpx.BadRequest("from must be an RFC3339 timestamp")
		}
		from = t.UTC()
	}
	if v := r.URL.Query().Get("to"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			return from, to, httpx.BadRequest("to must be an RFC3339 timestamp")
		}
		to = t.UTC()
	}
	if !to.After(from) {
		return from, to, httpx.BadRequest("to must be after from")
	}
	return from, to, nil
}

func (s *Server) listEntries(w http.ResponseWriter, r *http.Request) error {
	ws := wsFrom(r)
	from, to, err := parseRange(r, weekStart(s.Now()), weekStart(s.Now()).AddDate(0, 0, 7))
	if err != nil {
		return err
	}
	where := `WHERE e.workspace_id = ? AND e.start_at < ? AND COALESCE(e.end_at, ?) > ?`
	args := []any{ws.ID, to, s.Now(), from}
	switch v := r.URL.Query().Get("userId"); v {
	case "all":
		if !canSeeTeam(r) {
			where += ` AND e.user_id = ?`
			args = append(args, userFrom(r).ID)
		}
	case "", "me":
		where += ` AND e.user_id = ?`
		args = append(args, userFrom(r).ID)
	default:
		uid, err := strconv.ParseInt(v, 10, 64)
		if err != nil {
			return httpx.BadRequest("Invalid userId")
		}
		if uid != userFrom(r).ID && !canSeeTeam(r) {
			return httpx.ErrForbidden
		}
		where += ` AND e.user_id = ?`
		args = append(args, uid)
	}
	es, err := s.queryEntries(r.Context(), where+` ORDER BY e.start_at DESC LIMIT 2000`, args...)
	if err != nil {
		return err
	}
	httpx.OK(w, map[string]any{"entries": es})
	return nil
}

type entryInput struct {
	ProjectID    *int64    `json:"projectId"`
	ClearProject bool      `json:"clearProject"`
	TaskID       *int64    `json:"taskId"`
	ClearTask    bool      `json:"clearTask"`
	Description  *string   `json:"description"`
	StartAt      *string   `json:"startAt"`
	EndAt        *string   `json:"endAt"`
	Billable     *bool     `json:"billable"`
	Tags         *[]string `json:"tags"`
}

// resolveRefs validates the project/task belong to this workspace and fills the project from the task.
func (s *Server) resolveRefs(r *http.Request, in *entryInput) (projectBillable bool, err error) {
	ws := wsFrom(r)
	if in.TaskID != nil {
		var pid int64
		err := s.DB.QueryRowContext(r.Context(), `SELECT project_id FROM tasks WHERE id = ? AND workspace_id = ?`, *in.TaskID, ws.ID).Scan(&pid)
		if errors.Is(err, sql.ErrNoRows) {
			return false, httpx.BadRequest("Unknown task")
		} else if err != nil {
			return false, err
		}
		in.ProjectID = &pid
	}
	if in.ProjectID != nil {
		err := s.DB.QueryRowContext(r.Context(), `SELECT billable FROM projects WHERE id = ? AND workspace_id = ?`, *in.ProjectID, ws.ID).Scan(&projectBillable)
		if errors.Is(err, sql.ErrNoRows) {
			return false, httpx.BadRequest("Unknown project")
		} else if err != nil {
			return false, err
		}
	}
	if in.Description != nil {
		d := httpx.Trim(*in.Description)
		if len(d) > 255 {
			return false, httpx.BadRequest("Description is too long")
		}
		in.Description = &d
	}
	if in.Tags != nil {
		t := cleanList(*in.Tags, 10, 30)
		in.Tags = &t
	}
	return projectBillable, nil
}

func parseTS(v *string, field string) (*time.Time, error) {
	if v == nil || *v == "" {
		return nil, nil
	}
	t, err := time.Parse(time.RFC3339, *v)
	if err != nil {
		return nil, httpx.BadRequest(field + " must be an RFC3339 timestamp")
	}
	t = t.UTC().Truncate(time.Second)
	return &t, nil
}

func (s *Server) createEntry(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	var in entryInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	pb, err := s.resolveRefs(r, &in)
	if err != nil {
		return err
	}
	start, err := parseTS(in.StartAt, "startAt")
	if err != nil {
		return err
	}
	end, err := parseTS(in.EndAt, "endAt")
	if err != nil {
		return err
	}
	if start == nil || end == nil {
		return httpx.BadRequest("Start and end are required for a manual entry")
	}
	if !end.After(*start) || end.Sub(*start) > 7*24*time.Hour {
		return httpx.BadRequest("End must be after start, and an entry can span at most 7 days")
	}
	if end.After(s.Now().Add(24 * time.Hour)) {
		return httpx.BadRequest("Entries cannot be in the future")
	}
	billable := pb
	if in.Billable != nil {
		billable = *in.Billable
	}
	desc, tags := "", "[]"
	if in.Description != nil {
		desc = *in.Description
	}
	if in.Tags != nil {
		tags = jsonString(*in.Tags)
	}
	res, err := s.DB.ExecContext(r.Context(), `INSERT INTO time_entries (workspace_id, user_id, project_id, task_id, description, start_at, end_at, billable, tags)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, wsFrom(r).ID, userFrom(r).ID, nullable(in.ProjectID), nullable(in.TaskID), desc, *start, *end, billable, tags)
	if err != nil {
		return err
	}
	id, _ := res.LastInsertId()
	s.Events.Publish("time_entry.created", map[string]any{"entryId": id, "workspaceId": wsFrom(r).ID, "userId": userFrom(r).ID, "projectId": in.ProjectID, "minutes": int(end.Sub(*start).Minutes()), "startAt": *start, "endAt": *end})
	return s.respondEntry(w, r, id, http.StatusCreated)
}

func (s *Server) respondEntry(w http.ResponseWriter, r *http.Request, id int64, status int) error {
	es, err := s.queryEntries(r.Context(), `WHERE e.id = ?`, id)
	if err != nil {
		return err
	}
	if len(es) == 0 {
		return httpx.ErrNotFound
	}
	httpx.JSON(w, status, es[0])
	return nil
}

// ownEntry loads an entry in this workspace that the caller may edit (their own, or any if admin).
func (s *Server) ownEntry(r *http.Request, id int64) (userID int64, start time.Time, end *time.Time, err error) {
	var e sql.NullTime
	err = s.DB.QueryRowContext(r.Context(), `SELECT user_id, start_at, end_at FROM time_entries WHERE id = ? AND workspace_id = ?`, id, wsFrom(r).ID).
		Scan(&userID, &start, &e)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, start, nil, httpx.ErrNotFound
	} else if err != nil {
		return
	}
	end = nullTimePtr(e)
	if userID != userFrom(r).ID {
		if rerr := requireRole(r, "admin"); rerr != nil {
			return 0, start, nil, rerr
		}
	}
	return
}

func (s *Server) updateEntry(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "entryID")
	if err != nil {
		return err
	}
	_, curStart, curEnd, err := s.ownEntry(r, id)
	if err != nil {
		return err
	}
	var in entryInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if _, err := s.resolveRefs(r, &in); err != nil {
		return err
	}
	start, err := parseTS(in.StartAt, "startAt")
	if err != nil {
		return err
	}
	end, err := parseTS(in.EndAt, "endAt")
	if err != nil {
		return err
	}
	newStart, newEnd := curStart, curEnd
	if start != nil {
		newStart = *start
	}
	if end != nil {
		if curEnd == nil {
			return httpx.BadRequest("Stop the running timer instead of setting its end")
		}
		newEnd = end
	}
	if newEnd != nil && (!newEnd.After(newStart) || newEnd.Sub(newStart) > 7*24*time.Hour) {
		return httpx.BadRequest("End must be after start, and an entry can span at most 7 days")
	}
	if newEnd == nil && newStart.After(s.Now()) {
		return httpx.BadRequest("A running timer cannot start in the future")
	}
	var tags any
	if in.Tags != nil {
		tags = jsonString(*in.Tags)
	}
	updates := []struct {
		col string
		ok  bool
		v   any
	}{
		{"project_id", in.ProjectID != nil || in.ClearProject, nullable(in.ProjectID)},
		{"task_id", in.TaskID != nil || in.ClearTask, nullable(in.TaskID)},
		{"description", in.Description != nil, nullable(in.Description)},
		{"start_at", start != nil, newStart},
		{"end_at", end != nil, nullable(newEnd)},
		{"billable", in.Billable != nil, nullable(in.Billable)},
		{"tags", in.Tags != nil, tags},
	}
	for _, u := range updates {
		if !u.ok {
			continue
		}
		if _, err := s.DB.ExecContext(r.Context(), `UPDATE time_entries SET `+u.col+` = ? WHERE id = ? AND workspace_id = ?`, u.v, id, wsFrom(r).ID); err != nil {
			return err
		}
	}
	return s.respondEntry(w, r, id, http.StatusOK)
}

func (s *Server) deleteEntry(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "entryID")
	if err != nil {
		return err
	}
	if _, _, _, err := s.ownEntry(r, id); err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM time_entries WHERE id = ? AND workspace_id = ?`, id, wsFrom(r).ID); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

// startTimer stops whatever timer the user has running (in any workspace) and starts a new one.
func (s *Server) startTimer(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	var in entryInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	pb, err := s.resolveRefs(r, &in)
	if err != nil {
		return err
	}
	billable := pb
	if in.Billable != nil {
		billable = *in.Billable
	}
	desc, tags := "", "[]"
	if in.Description != nil {
		desc = *in.Description
	}
	if in.Tags != nil {
		tags = jsonString(*in.Tags)
	}
	u, now := userFrom(r), s.Now().Truncate(time.Second)
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(r.Context(), `UPDATE time_entries SET end_at = GREATEST(?, start_at + INTERVAL 1 SECOND) WHERE user_id = ? AND end_at IS NULL`, now, u.ID); err != nil {
		return err
	}
	res, err := tx.ExecContext(r.Context(), `INSERT INTO time_entries (workspace_id, user_id, project_id, task_id, description, start_at, billable, tags)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, wsFrom(r).ID, u.ID, nullable(in.ProjectID), nullable(in.TaskID), desc, now, billable, tags)
	if isDuplicate(err) {
		return httpx.E(http.StatusConflict, "timer_running", "A timer is already running")
	} else if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	id, _ := res.LastInsertId()
	if in.TaskID != nil {
		s.taskActivity(r, *in.TaskID, "timer", "")
	}
	return s.respondEntry(w, r, id, http.StatusCreated)
}

func (s *Server) stopTimer(w http.ResponseWriter, r *http.Request) error {
	u := userFrom(r)
	// Optional body {"at": RFC3339} stops the timer at an earlier moment (e.g. when idle began).
	stopAt := s.Now().Truncate(time.Second)
	if r.ContentLength > 0 {
		var in struct {
			At string `json:"at"`
		}
		if err := httpx.Decode(r, &in); err != nil {
			return err
		}
		if in.At != "" {
			t, err := parseTS(&in.At, "at")
			if err != nil {
				return err
			}
			if t.Before(stopAt) {
				stopAt = *t
			}
		}
	}
	var id, workspaceID int64
	var projectID sql.NullInt64
	var startAt time.Time
	err := s.DB.QueryRowContext(r.Context(), `SELECT id, workspace_id, project_id, start_at FROM time_entries WHERE user_id = ? AND end_at IS NULL`, u.ID).Scan(&id, &workspaceID, &projectID, &startAt)
	if errors.Is(err, sql.ErrNoRows) {
		httpx.OK(w, map[string]any{"entry": nil})
		return nil
	} else if err != nil {
		return err
	}
	if !stopAt.After(startAt) {
		stopAt = startAt.Add(time.Second)
	}
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE time_entries SET end_at = GREATEST(?, start_at + INTERVAL 1 SECOND) WHERE id = ?`, stopAt, id); err != nil {
		return err
	}
	minutes := int(stopAt.Sub(startAt).Minutes())
	var projectValue any
	if projectID.Valid {
		projectValue = projectID.Int64
	}
	s.Events.Publish("timer.stopped", map[string]any{"entryId": id, "workspaceId": workspaceID, "userId": u.ID, "projectId": projectValue, "minutes": minutes, "startAt": startAt, "endAt": stopAt})
	es, err := s.queryEntries(r.Context(), `WHERE e.id = ?`, id)
	if err != nil || len(es) == 0 {
		return err
	}
	httpx.OK(w, map[string]any{"entry": es[0]})
	return nil
}

func (s *Server) currentTimer(w http.ResponseWriter, r *http.Request) error {
	es, err := s.queryEntries(r.Context(), `WHERE e.user_id = ? AND e.end_at IS NULL`, userFrom(r).ID)
	if err != nil {
		return err
	}
	var cur *entry
	if len(es) > 0 {
		cur = &es[0]
	}
	httpx.OK(w, map[string]any{"entry": cur})
	return nil
}

func (s *Server) listTags(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.DB.QueryContext(r.Context(), `SELECT tags FROM time_entries WHERE workspace_id = ? AND tags <> '[]' ORDER BY id DESC LIMIT 1000`, wsFrom(r).ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	counts := map[string]int{}
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return err
		}
		for _, t := range parseStringList(raw) {
			counts[t]++
		}
	}
	tags := make([]string, 0, len(counts))
	for t := range counts {
		tags = append(tags, t)
	}
	sort.Slice(tags, func(i, j int) bool { return counts[tags[i]] > counts[tags[j]] })
	httpx.OK(w, map[string]any{"tags": tags})
	return rows.Err()
}

func (s *Server) presence(w http.ResponseWriter, r *http.Request) error {
	es, err := s.queryEntries(r.Context(), `WHERE e.workspace_id = ? AND e.end_at IS NULL ORDER BY e.start_at`, wsFrom(r).ID)
	if err != nil {
		return err
	}
	httpx.OK(w, map[string]any{"tracking": es})
	return nil
}
