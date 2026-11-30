package api

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"timetracker/internal/httpx"
)

type task struct {
	ID              int64      `json:"id"`
	ProjectID       int64      `json:"projectId"`
	ProjectName     string     `json:"projectName"`
	ProjectColor    string     `json:"projectColor"`
	BoardID         int64      `json:"boardId"`
	ColumnID        int64      `json:"columnId"`
	Title           string     `json:"title"`
	Description     string     `json:"description"`
	AssigneeID      *int64     `json:"assigneeId"`
	AssigneeName    *string    `json:"assigneeName"`
	AssigneeColor   *string    `json:"assigneeColor"`
	DueDate         *string    `json:"dueDate"`
	Priority        string     `json:"priority"`
	Labels          []string   `json:"labels"`
	EstimateMinutes *int       `json:"estimateMinutes"`
	Position        float64    `json:"position"`
	CompletedAt     *time.Time `json:"completedAt"`
	CreatedAt       time.Time  `json:"createdAt"`
	TrackedSeconds  int64      `json:"trackedSeconds"`
	ChecklistTotal  int        `json:"checklistTotal"`
	ChecklistDone   int        `json:"checklistDone"`
	CommentCount    int        `json:"commentCount"`
	StartDate       *string    `json:"startDate"`
	CoverURL        *string    `json:"coverUrl"`
	CoverColor      *string    `json:"coverColor"`
	CoverID         *int64     `json:"coverAttachmentId"`
	AttachmentCount int        `json:"attachmentCount"`
	AssigneeAvatar  *string    `json:"assigneeAvatar"`
}

const taskSelect = `SELECT t.id, t.project_id, p.name, p.color, t.board_id, t.column_id, t.title, t.description,
	t.assignee_id, u.name, u.avatar_color, t.due_date, t.priority, t.labels, t.estimate_minutes, t.position, t.completed_at, t.created_at,
	0,
	(SELECT COUNT(*) FROM checklist_items c WHERE c.task_id = t.id),
	(SELECT COUNT(*) FROM checklist_items c WHERE c.task_id = t.id AND c.done = 1),
	(SELECT COUNT(*) FROM task_comments c WHERE c.task_id = t.id),
	t.start_date, t.cover_color, t.workspace_id,
	(SELECT a.id FROM task_attachments a WHERE a.id = t.cover_attachment_id AND a.is_image = 1),
	(SELECT COUNT(*) FROM task_attachments a WHERE a.task_id = t.id),
	u.avatar_file, COALESCE(u.avatar_version, 0)
	FROM tasks t JOIN projects p ON p.id = t.project_id LEFT JOIN users u ON u.id = t.assignee_id `

func (s *Server) queryTasks(ctx context.Context, where string, args ...any) ([]task, error) {
	rows, err := s.DB.QueryContext(ctx, taskSelect+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []task{}
	for rows.Next() {
		var t task
		var aid, est sql.NullInt64
		var aname, acolor sql.NullString
		var due, done, start sql.NullTime
		var labels string
		var coverColor, avatarFile sql.NullString
		var wsID int64
		var coverID sql.NullInt64
		var avatarVersion int
		if err := rows.Scan(&t.ID, &t.ProjectID, &t.ProjectName, &t.ProjectColor, &t.BoardID, &t.ColumnID, &t.Title, &t.Description,
			&aid, &aname, &acolor, &due, &t.Priority, &labels, &est, &t.Position, &done, &t.CreatedAt,
			&t.TrackedSeconds, &t.ChecklistTotal, &t.ChecklistDone, &t.CommentCount,
			&start, &coverColor, &wsID, &coverID, &t.AttachmentCount, &avatarFile, &avatarVersion); err != nil {
			return nil, err
		}
		t.AssigneeID, t.AssigneeName, t.AssigneeColor = nullInt64Ptr(aid), nullStringPtr(aname), nullStringPtr(acolor)
		t.EstimateMinutes, t.CompletedAt = nullIntPtr(est), nullTimePtr(done)
		if due.Valid {
			d := due.Time.Format("2006-01-02")
			t.DueDate = &d
		}
		t.Labels = parseStringList(labels)
		if start.Valid {
			d := start.Time.Format("2006-01-02")
			t.StartDate = &d
		}
		t.CoverColor, t.CoverID = nullStringPtr(coverColor), nullInt64Ptr(coverID)
		if coverID.Valid {
			u := attachmentURL(wsID, coverID.Int64)
			t.CoverURL = &u
		}
		if aid.Valid {
			t.AssigneeAvatar = avatarURL(aid.Int64, avatarFile, avatarVersion)
		}
		out = append(out, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	entries, err := s.timeEntries(ctx, timeEntryQuery{})
	if err != nil {
		return nil, err
	}
	tracked := make(map[int64]int64)
	for _, item := range entries {
		if item.TaskID != nil {
			tracked[*item.TaskID] += item.DurationSeconds
		}
	}
	for i := range out {
		out[i].TrackedSeconds = tracked[out[i].ID]
	}
	return out, nil
}

func (s *Server) loadTask(r *http.Request, id int64) (task, error) {
	ts, err := s.queryTasks(r.Context(), `WHERE t.id = ? AND t.workspace_id = ?`, id, wsFrom(r).ID)
	if err != nil {
		return task{}, err
	}
	if len(ts) == 0 {
		return task{}, httpx.ErrNotFound
	}
	return ts[0], nil
}

func (s *Server) listMyTasks(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	where := `WHERE t.workspace_id = ? AND p.archived = 0`
	args := []any{wsFrom(r).ID}
	if q.Get("assignee") == "me" {
		where += ` AND t.assignee_id = ?`
		args = append(args, userFrom(r).ID)
	}
	if q.Get("open") == "1" {
		where += ` AND t.completed_at IS NULL`
	}
	where += ` ORDER BY t.due_date IS NULL, t.due_date, FIELD(t.priority, 'urgent', 'high', 'medium', 'low'), t.id LIMIT 200`
	ts, err := s.queryTasks(r.Context(), where, args...)
	if err != nil {
		return err
	}
	httpx.OK(w, map[string]any{"tasks": ts})
	return nil
}

type taskInput struct {
	BoardID         *int64    `json:"boardId"`
	ColumnID        *int64    `json:"columnId"`
	Title           *string   `json:"title"`
	Description     *string   `json:"description"`
	AssigneeID      *int64    `json:"assigneeId"`
	ClearAssignee   bool      `json:"clearAssignee"`
	DueDate         *string   `json:"dueDate"`
	ClearDueDate    bool      `json:"clearDueDate"`
	Priority        *string   `json:"priority"`
	Labels          *[]string `json:"labels"`
	EstimateMinutes *int      `json:"estimateMinutes"`
	StartDate       *string   `json:"startDate"`
	ClearStartDate  bool      `json:"clearStartDate"`
	CoverColor      *string   `json:"coverColor"`
	CoverID         *int64    `json:"coverAttachmentId"`
	ClearCover      bool      `json:"clearCover"`
}

func (s *Server) validateTaskInput(r *http.Request, in *taskInput) error {
	if in.Title != nil {
		t := httpx.Trim(*in.Title)
		if t == "" || len(t) > 255 {
			return httpx.BadRequest("Title is required (max 255 characters)")
		}
		in.Title = &t
	}
	if in.Description != nil && len(*in.Description) > 20000 {
		return httpx.BadRequest("Description is too long")
	}
	if in.Priority != nil {
		switch *in.Priority {
		case "low", "medium", "high", "urgent":
		default:
			return httpx.BadRequest("Invalid priority")
		}
	}
	if in.DueDate != nil && *in.DueDate != "" {
		if _, err := time.Parse("2006-01-02", *in.DueDate); err != nil {
			return httpx.BadRequest("Due date must be YYYY-MM-DD")
		}
	}
	if in.StartDate != nil && *in.StartDate != "" {
		if _, err := time.Parse("2006-01-02", *in.StartDate); err != nil {
			return httpx.BadRequest("Start date must be YYYY-MM-DD")
		}
	}
	if in.CoverColor != nil && !validColor(*in.CoverColor) {
		return httpx.BadRequest("Invalid cover color")
	}
	if in.CoverID != nil {
		var n int
		if err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM task_attachments WHERE id = ? AND workspace_id = ? AND is_image = 1`,
			*in.CoverID, wsFrom(r).ID).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return httpx.BadRequest("Cover must be an image attached to this task")
		}
	}
	if in.EstimateMinutes != nil && (*in.EstimateMinutes < 0 || *in.EstimateMinutes > 100000) {
		return httpx.BadRequest("Estimate is out of range")
	}
	if in.Labels != nil {
		l := cleanList(*in.Labels, 10, 30)
		in.Labels = &l
	}
	if in.AssigneeID != nil {
		var n int
		if err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM workspace_members WHERE workspace_id = ? AND user_id = ?`,
			wsFrom(r).ID, *in.AssigneeID).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return httpx.BadRequest("Assignee must be a workspace member")
		}
	}
	return nil
}

func (s *Server) createTask(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	var in taskInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Title == nil || in.ColumnID == nil {
		return httpx.BadRequest("Title and column are required")
	}
	if err := s.validateTaskInput(r, &in); err != nil {
		return err
	}
	bid, isDone, err := s.columnBoard(r, *in.ColumnID)
	if err != nil {
		return err
	}
	pid, err := s.boardInWorkspace(r, bid)
	if err != nil {
		return err
	}
	var minPos float64
	_ = s.DB.QueryRowContext(r.Context(), `SELECT COALESCE(MAX(position), 0) FROM tasks WHERE column_id = ?`, *in.ColumnID).Scan(&minPos)
	labels := "[]"
	if in.Labels != nil {
		labels = jsonString(*in.Labels)
	}
	desc := ""
	if in.Description != nil {
		desc = *in.Description
	}
	prio := "medium"
	if in.Priority != nil {
		prio = *in.Priority
	}
	var due any
	if in.DueDate != nil && *in.DueDate != "" {
		due = *in.DueDate
	}
	var start any
	if in.StartDate != nil && *in.StartDate != "" {
		start = *in.StartDate
	}
	var completed any
	if isDone {
		completed = s.Now()
	}
	res, err := s.DB.ExecContext(r.Context(), `INSERT INTO tasks (workspace_id, project_id, board_id, column_id, title, description, assignee_id,
		due_date, start_date, priority, labels, estimate_minutes, position, completed_at, created_by, cover_color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		wsFrom(r).ID, pid, bid, *in.ColumnID, *in.Title, desc, nullable(in.AssigneeID), due, start, prio, labels,
		nullable(in.EstimateMinutes), minPos+1000, completed, userFrom(r).ID, nullable(in.CoverColor))
	if err != nil {
		return err
	}
	id, _ := res.LastInsertId()
	s.taskActivity(r, id, "created", "")
	t, err := s.loadTask(r, id)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, t)
	return nil
}

type comment struct {
	ID          int64     `json:"id"`
	Body        string    `json:"body"`
	UserID      int64     `json:"userId"`
	UserName    string    `json:"userName"`
	AvatarColor string    `json:"avatarColor"`
	AvatarURL   *string   `json:"avatarUrl"`
	CreatedAt   time.Time `json:"createdAt"`
}

type activity struct {
	ID        int64     `json:"id"`
	Kind      string    `json:"kind"`
	Detail    string    `json:"detail"`
	UserName  *string   `json:"userName"`
	CreatedAt time.Time `json:"createdAt"`
}

// taskActivity appends to a task's history. Best effort: history never blocks the action.
func (s *Server) taskActivity(r *http.Request, taskID int64, kind, detail string) {
	_, _ = s.DB.ExecContext(r.Context(), `INSERT INTO task_activity (task_id, user_id, kind, detail) VALUES (?, ?, ?, ?)`,
		taskID, userFrom(r).ID, kind, truncate(detail, 500))
}

type checklistItem struct {
	ID       int64   `json:"id"`
	Text     string  `json:"text"`
	Done     bool    `json:"done"`
	Position float64 `json:"position"`
}

func (s *Server) getTask(w http.ResponseWriter, r *http.Request) error {
	id, err := idParam(r, "taskID")
	if err != nil {
		return err
	}
	t, err := s.loadTask(r, id)
	if err != nil {
		return err
	}
	rows, err := s.DB.QueryContext(r.Context(), `SELECT c.id, c.body, u.id, u.name, u.avatar_color, u.avatar_file, u.avatar_version, c.created_at FROM task_comments c
		JOIN users u ON u.id = c.user_id WHERE c.task_id = ? ORDER BY c.created_at`, id)
	if err != nil {
		return err
	}
	comments := []comment{}
	for rows.Next() {
		var c comment
		var file sql.NullString
		var ver int
		if err := rows.Scan(&c.ID, &c.Body, &c.UserID, &c.UserName, &c.AvatarColor, &file, &ver, &c.CreatedAt); err != nil {
			rows.Close()
			return err
		}
		c.AvatarURL = avatarURL(c.UserID, file, ver)
		comments = append(comments, c)
	}
	rows.Close()
	rows, err = s.DB.QueryContext(r.Context(), `SELECT a.id, a.kind, a.detail, u.name, a.created_at FROM task_activity a
		LEFT JOIN users u ON u.id = a.user_id WHERE a.task_id = ? ORDER BY a.id DESC LIMIT 100`, id)
	if err != nil {
		return err
	}
	history := []activity{}
	for rows.Next() {
		var a activity
		var name sql.NullString
		if err := rows.Scan(&a.ID, &a.Kind, &a.Detail, &name, &a.CreatedAt); err != nil {
			rows.Close()
			return err
		}
		a.UserName = nullStringPtr(name)
		history = append(history, a)
	}
	rows.Close()
	attachments, err := s.listAttachments(r, id)
	if err != nil {
		return err
	}
	rows, err = s.DB.QueryContext(r.Context(), `SELECT id, text, done, position FROM checklist_items WHERE task_id = ? ORDER BY position, id`, id)
	if err != nil {
		return err
	}
	items := []checklistItem{}
	for rows.Next() {
		var c checklistItem
		if err := rows.Scan(&c.ID, &c.Text, &c.Done, &c.Position); err != nil {
			rows.Close()
			return err
		}
		items = append(items, c)
	}
	rows.Close()
	workspaceID := wsFrom(r).ID
	entries, err := s.timeEntries(r.Context(), timeEntryQuery{WorkspaceID: &workspaceID, TaskID: &id})
	if err != nil {
		return err
	}
	if len(entries) > 50 {
		entries = entries[:50]
	}
	httpx.OK(w, map[string]any{"task": t, "comments": comments, "checklist": items, "entries": entries, "attachments": attachments, "activity": history})
	return nil
}

func (s *Server) updateTask(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "taskID")
	if err != nil {
		return err
	}
	before, err := s.loadTask(r, id)
	if err != nil {
		return err
	}
	var in taskInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := s.validateTaskInput(r, &in); err != nil {
		return err
	}
	var due, start any
	if in.DueDate != nil && *in.DueDate != "" {
		due = *in.DueDate
	}
	if in.StartDate != nil && *in.StartDate != "" {
		start = *in.StartDate
	}
	var labels any
	if in.Labels != nil {
		labels = jsonString(*in.Labels)
	}
	updates := []struct {
		col string
		ok  bool
		v   any
	}{
		{"title", in.Title != nil, nullable(in.Title)},
		{"description", in.Description != nil, nullable(in.Description)},
		{"assignee_id", in.AssigneeID != nil || in.ClearAssignee, nullable(in.AssigneeID)},
		{"due_date", (in.DueDate != nil) || in.ClearDueDate, due},
		{"priority", in.Priority != nil, nullable(in.Priority)},
		{"labels", in.Labels != nil, labels},
		{"estimate_minutes", in.EstimateMinutes != nil, nullable(in.EstimateMinutes)},
		{"start_date", in.StartDate != nil || in.ClearStartDate, start},
		// A cover is either an image or a color; setting one clears the other.
		{"cover_color", in.CoverColor != nil || in.CoverID != nil || in.ClearCover, nullable(in.CoverColor)},
		{"cover_attachment_id", in.CoverID != nil || in.CoverColor != nil || in.ClearCover, nullable(in.CoverID)},
	}
	for _, u := range updates {
		if !u.ok {
			continue
		}
		// Column names come from the fixed list above, never from input.
		if _, err := s.DB.ExecContext(r.Context(), `UPDATE tasks SET `+u.col+` = ? WHERE id = ? AND workspace_id = ?`, u.v, id, wsFrom(r).ID); err != nil {
			return err
		}
	}
	t, err := s.loadTask(r, id)
	if err != nil {
		return err
	}
	s.logTaskChanges(r, before, t)
	httpx.OK(w, t)
	return nil
}

func strOr(p *string, def string) string {
	if p == nil {
		return def
	}
	return *p
}

func (s *Server) logTaskChanges(r *http.Request, a, b task) {
	if a.Title != b.Title {
		s.taskActivity(r, b.ID, "renamed", b.Title)
	}
	if strOr(a.AssigneeName, "") != strOr(b.AssigneeName, "") {
		s.taskActivity(r, b.ID, "assigned", strOr(b.AssigneeName, "nobody"))
	}
	if strOr(a.DueDate, "") != strOr(b.DueDate, "") {
		s.taskActivity(r, b.ID, "due", strOr(b.DueDate, "none"))
	}
	if a.Priority != b.Priority {
		s.taskActivity(r, b.ID, "priority", b.Priority)
	}
	if a.Description != b.Description {
		s.taskActivity(r, b.ID, "described", "")
	}
}

// duplicateTask copies a task (with an unchecked checklist) into the same column.
func (s *Server) duplicateTask(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "taskID")
	if err != nil {
		return err
	}
	src, err := s.loadTask(r, id)
	if err != nil {
		return err
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(r.Context(), `INSERT INTO tasks (workspace_id, project_id, board_id, column_id, title, description, assignee_id,
		due_date, start_date, priority, labels, estimate_minutes, position, created_by, cover_color)
		SELECT workspace_id, project_id, board_id, column_id, LEFT(CONCAT(title, ' (copy)'), 255), description, assignee_id,
		due_date, start_date, priority, labels, estimate_minutes, position + 0.5, ?, cover_color FROM tasks WHERE id = ? AND workspace_id = ?`,
		userFrom(r).ID, id, wsFrom(r).ID)
	if err != nil {
		return err
	}
	nid, _ := res.LastInsertId()
	if _, err := tx.ExecContext(r.Context(), `INSERT INTO checklist_items (task_id, text, done, position) SELECT ?, text, 0, position FROM checklist_items WHERE task_id = ?`, nid, id); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.taskActivity(r, nid, "duplicated", src.Title)
	t, err := s.loadTask(r, nid)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, t)
	return nil
}

func (s *Server) moveTask(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "taskID")
	if err != nil {
		return err
	}
	cur, err := s.loadTask(r, id)
	if err != nil {
		return err
	}
	var in struct {
		ColumnID int64   `json:"columnId"`
		Position float64 `json:"position"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	bid, isDone, err := s.columnBoard(r, in.ColumnID)
	if err != nil {
		return err
	}
	pid, err := s.boardInWorkspace(r, bid)
	if err != nil {
		return err
	}
	if pid != cur.ProjectID {
		return httpx.BadRequest("Tasks can only move between boards of the same project")
	}
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE tasks SET column_id = ?, board_id = ?, position = ?,
		completed_at = IF(?, COALESCE(completed_at, ?), NULL) WHERE id = ? AND workspace_id = ?`,
		in.ColumnID, bid, in.Position, isDone, s.Now(), id, wsFrom(r).ID); err != nil {
		return err
	}
	if cur.ColumnID != in.ColumnID {
		var colName string
		_ = s.DB.QueryRowContext(r.Context(), `SELECT name FROM board_columns WHERE id = ?`, in.ColumnID).Scan(&colName)
		s.taskActivity(r, id, "moved", colName)
	}
	t, err := s.loadTask(r, id)
	if err != nil {
		return err
	}
	httpx.OK(w, t)
	return nil
}

func (s *Server) deleteTask(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "taskID")
	if err != nil {
		return err
	}
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM tasks WHERE id = ? AND workspace_id = ?`, id, wsFrom(r).ID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return httpx.ErrNotFound
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func (s *Server) addComment(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "taskID")
	if err != nil {
		return err
	}
	if _, err := s.loadTask(r, id); err != nil {
		return err
	}
	var in struct {
		Body string `json:"body"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	body := httpx.Trim(in.Body)
	if body == "" || len(body) > 5000 {
		return httpx.BadRequest("Comment must be 1-5000 characters")
	}
	u := userFrom(r)
	res, err := s.DB.ExecContext(r.Context(), `INSERT INTO task_comments (task_id, user_id, body) VALUES (?, ?, ?)`, id, u.ID, body)
	if err != nil {
		return err
	}
	cid, _ := res.LastInsertId()
	s.taskActivity(r, id, "commented", truncate(body, 120))
	httpx.JSON(w, http.StatusCreated, comment{ID: cid, Body: body, UserID: u.ID, UserName: u.Name, AvatarColor: u.AvatarColor, AvatarURL: u.AvatarURL, CreatedAt: s.Now()})
	return nil
}

func (s *Server) addChecklistItem(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "taskID")
	if err != nil {
		return err
	}
	if _, err := s.loadTask(r, id); err != nil {
		return err
	}
	var in struct {
		Text string `json:"text"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	text, err := validName(in.Text, 255)
	if err != nil {
		return err
	}
	var maxPos float64
	_ = s.DB.QueryRowContext(r.Context(), `SELECT COALESCE(MAX(position), 0) FROM checklist_items WHERE task_id = ?`, id).Scan(&maxPos)
	res, err := s.DB.ExecContext(r.Context(), `INSERT INTO checklist_items (task_id, text, position) VALUES (?, ?, ?)`, id, text, maxPos+1)
	if err != nil {
		return err
	}
	cid, _ := res.LastInsertId()
	httpx.JSON(w, http.StatusCreated, checklistItem{ID: cid, Text: text, Position: maxPos + 1})
	return nil
}

// checklistInWorkspace checks the item's task belongs to the current workspace.
func (s *Server) checklistInWorkspace(r *http.Request, itemID int64) error {
	var n int
	err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM checklist_items c JOIN tasks t ON t.id = c.task_id
		WHERE c.id = ? AND t.workspace_id = ?`, itemID, wsFrom(r).ID).Scan(&n)
	if err != nil {
		return err
	}
	if n == 0 {
		return httpx.ErrNotFound
	}
	return nil
}

func (s *Server) updateChecklistItem(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "itemID")
	if err != nil {
		return err
	}
	if err := s.checklistInWorkspace(r, id); err != nil {
		return err
	}
	var in struct {
		Text *string `json:"text"`
		Done *bool   `json:"done"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Text != nil {
		text, err := validName(*in.Text, 255)
		if err != nil {
			return err
		}
		if _, err := s.DB.ExecContext(r.Context(), `UPDATE checklist_items SET text = ? WHERE id = ?`, text, id); err != nil {
			return err
		}
	}
	if in.Done != nil {
		if _, err := s.DB.ExecContext(r.Context(), `UPDATE checklist_items SET done = ? WHERE id = ?`, *in.Done, id); err != nil {
			return err
		}
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func (s *Server) deleteChecklistItem(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "itemID")
	if err != nil {
		return err
	}
	if err := s.checklistInWorkspace(r, id); err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM checklist_items WHERE id = ?`, id); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}
