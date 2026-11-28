package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"time"

	"timetracker/internal/httpx"
)

// ---- Clients ----

type client struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Projects int    `json:"projects"`
}

func (s *Server) listClients(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.DB.QueryContext(r.Context(), `SELECT c.id, c.name, (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id)
		FROM clients c WHERE c.workspace_id = ? ORDER BY c.name`, wsFrom(r).ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []client{}
	for rows.Next() {
		var c client
		if err := rows.Scan(&c.ID, &c.Name, &c.Projects); err != nil {
			return err
		}
		out = append(out, c)
	}
	httpx.OK(w, map[string]any{"clients": out})
	return rows.Err()
}

func validName(n string, max int) (string, error) {
	n = httpx.Trim(n)
	if n == "" || len(n) > max {
		return "", httpx.BadRequest("Name is required (max " + itoa(max) + " characters)")
	}
	return n, nil
}

func (s *Server) createClient(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	var in struct {
		Name string `json:"name"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	name, err := validName(in.Name, 120)
	if err != nil {
		return err
	}
	if err := s.checkLimit(r, limitClients); err != nil {
		return err
	}
	res, err := s.DB.ExecContext(r.Context(), `INSERT INTO clients (workspace_id, name) VALUES (?, ?)`, wsFrom(r).ID, name)
	if err != nil {
		return err
	}
	id, _ := res.LastInsertId()
	httpx.JSON(w, http.StatusCreated, client{ID: id, Name: name})
	return nil
}

func (s *Server) updateClient(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "clientID")
	if err != nil {
		return err
	}
	var in struct {
		Name string `json:"name"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	name, err := validName(in.Name, 120)
	if err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE clients SET name = ? WHERE id = ? AND workspace_id = ?`, name, id, wsFrom(r).ID); err != nil {
		return err
	}
	httpx.OK(w, client{ID: id, Name: name})
	return nil
}

func (s *Server) deleteClient(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	id, err := idParam(r, "clientID")
	if err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM clients WHERE id = ? AND workspace_id = ?`, id, wsFrom(r).ID); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

// ---- Projects ----

type project struct {
	ID              int64     `json:"id"`
	Name            string    `json:"name"`
	Color           string    `json:"color"`
	ClientID        *int64    `json:"clientId"`
	ClientName      *string   `json:"clientName"`
	Billable        bool      `json:"billable"`
	HourlyRateCents *int      `json:"hourlyRateCents"`
	EstimateMinutes *int      `json:"estimateMinutes"`
	Archived        bool      `json:"archived"`
	CreatedAt       time.Time `json:"createdAt"`
	TrackedSeconds  int64     `json:"trackedSeconds"`
	OpenTasks       int       `json:"openTasks"`
	DoneTasks       int       `json:"doneTasks"`
	FirstBoardID    *int64    `json:"firstBoardId"`
}

const projectSelect = `SELECT p.id, p.name, p.color, p.client_id, c.name, p.billable, p.hourly_rate_cents, p.estimate_minutes, p.archived, p.created_at,
	0,
	(SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.completed_at IS NULL),
	(SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.completed_at IS NOT NULL),
	(SELECT MIN(b.id) FROM boards b WHERE b.project_id = p.id)
	FROM projects p LEFT JOIN clients c ON c.id = p.client_id `

func scanProject(sc interface{ Scan(...any) error }) (project, error) {
	var p project
	var cid, rate, est, board sql.NullInt64
	var cname sql.NullString
	err := sc.Scan(&p.ID, &p.Name, &p.Color, &cid, &cname, &p.Billable, &rate, &est, &p.Archived, &p.CreatedAt,
		&p.TrackedSeconds, &p.OpenTasks, &p.DoneTasks, &board)
	p.ClientID, p.ClientName, p.HourlyRateCents, p.EstimateMinutes, p.FirstBoardID =
		nullInt64Ptr(cid), nullStringPtr(cname), nullIntPtr(rate), nullIntPtr(est), nullInt64Ptr(board)
	return p, err
}

func (s *Server) listProjects(w http.ResponseWriter, r *http.Request) error {
	q := projectSelect + `WHERE p.workspace_id = ?`
	if r.URL.Query().Get("archived") != "1" {
		q += ` AND p.archived = 0`
	}
	rows, err := s.DB.QueryContext(r.Context(), q+` ORDER BY p.archived, p.name`, wsFrom(r).ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []project{}
	for rows.Next() {
		p, err := scanProject(rows)
		if err != nil {
			return err
		}
		out = append(out, p)
	}
	entries, err := s.timeEntries(r.Context(), timeEntryQuery{})
	if err != nil {
		return err
	}
	tracked := make(map[int64]int64)
	for _, item := range entries {
		if item.ProjectID != nil {
			tracked[*item.ProjectID] += item.DurationSeconds
		}
	}
	for i := range out {
		out[i].TrackedSeconds = tracked[out[i].ID]
	}
	httpx.OK(w, map[string]any{"projects": out})
	return rows.Err()
}

func (s *Server) getProject(ctx context.Context, wsID, id int64) (project, error) {
	p, err := scanProject(s.DB.QueryRowContext(ctx, projectSelect+`WHERE p.id = ? AND p.workspace_id = ?`, id, wsID))
	if errors.Is(err, sql.ErrNoRows) {
		return p, httpx.ErrNotFound
	}
	if err == nil {
		entries, entryErr := s.timeEntries(ctx, timeEntryQuery{WorkspaceID: &wsID, ProjectID: &id})
		if entryErr != nil {
			return p, entryErr
		}
		p.TrackedSeconds = sumEntrySeconds(entries)
	}
	return p, err
}

type projectInput struct {
	Name            *string `json:"name"`
	Color           *string `json:"color"`
	ClientID        *int64  `json:"clientId"`
	ClearClient     bool    `json:"clearClient"`
	Billable        *bool   `json:"billable"`
	HourlyRateCents *int    `json:"hourlyRateCents"`
	EstimateMinutes *int    `json:"estimateMinutes"`
	Archived        *bool   `json:"archived"`
}

func (s *Server) validateProjectInput(r *http.Request, in *projectInput) error {
	if in.Name != nil {
		n, err := validName(*in.Name, 120)
		if err != nil {
			return err
		}
		in.Name = &n
	}
	if in.Color != nil && !validColor(*in.Color) {
		return httpx.BadRequest("Invalid color")
	}
	if in.HourlyRateCents != nil && (*in.HourlyRateCents < 0 || *in.HourlyRateCents > 10_000_000) {
		return httpx.BadRequest("Hourly rate is out of range")
	}
	if in.EstimateMinutes != nil && (*in.EstimateMinutes < 0 || *in.EstimateMinutes > 1_000_000) {
		return httpx.BadRequest("Estimate is out of range")
	}
	if in.ClientID != nil {
		var n int
		if err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM clients WHERE id = ? AND workspace_id = ?`, *in.ClientID, wsFrom(r).ID).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return httpx.BadRequest("Unknown client")
		}
	}
	return nil
}

var defaultColumns = []struct {
	name string
	done bool
}{{"Backlog", false}, {"To do", false}, {"In progress", false}, {"Review", false}, {"Done", true}}

func createBoardTx(ctx context.Context, tx *sql.Tx, wsID, projectID int64, name string) (int64, error) {
	res, err := tx.ExecContext(ctx, `INSERT INTO boards (workspace_id, project_id, name) VALUES (?, ?, ?)`, wsID, projectID, name)
	if err != nil {
		return 0, err
	}
	bid, _ := res.LastInsertId()
	for i, c := range defaultColumns {
		if _, err := tx.ExecContext(ctx, `INSERT INTO board_columns (board_id, name, position, is_done) VALUES (?, ?, ?, ?)`, bid, c.name, float64(i+1)*1000, c.done); err != nil {
			return 0, err
		}
	}
	return bid, nil
}

func (s *Server) createProject(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	var in projectInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Name == nil {
		return httpx.BadRequest("Name is required")
	}
	if err := s.validateProjectInput(r, &in); err != nil {
		return err
	}
	if err := s.checkLimit(r, limitProjects); err != nil {
		return err
	}
	color := "#6D5BFF"
	if in.Color != nil {
		color = *in.Color
	}
	ws := wsFrom(r)
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(r.Context(), `INSERT INTO projects (workspace_id, client_id, name, color, billable, hourly_rate_cents, estimate_minutes)
		VALUES (?, ?, ?, ?, ?, ?, ?)`, ws.ID, nullable(in.ClientID), *in.Name, color, in.Billable != nil && *in.Billable,
		nullable(in.HourlyRateCents), nullable(in.EstimateMinutes))
	if err != nil {
		return err
	}
	pid, _ := res.LastInsertId()
	if _, err := createBoardTx(r.Context(), tx, ws.ID, pid, "Main board"); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	p, err := s.getProject(r.Context(), ws.ID, pid)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, p)
	return nil
}

func (s *Server) updateProject(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "projectID")
	if err != nil {
		return err
	}
	var in projectInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := s.validateProjectInput(r, &in); err != nil {
		return err
	}
	ws := wsFrom(r)
	p, err := s.getProject(r.Context(), ws.ID, id)
	if err != nil {
		return err
	}
	if in.Archived != nil && !*in.Archived && p.Archived {
		if err := s.checkLimit(r, limitProjects); err != nil {
			return err
		}
	}
	set := func(col string, v any) error {
		_, err := s.DB.ExecContext(r.Context(), `UPDATE projects SET `+col+` = ? WHERE id = ? AND workspace_id = ?`, v, id, ws.ID)
		return err
	}
	updates := []struct {
		col string
		ok  bool
		v   any
	}{
		{"name", in.Name != nil, nullable(in.Name)},
		{"color", in.Color != nil, nullable(in.Color)},
		{"client_id", in.ClientID != nil || in.ClearClient, nullable(in.ClientID)},
		{"billable", in.Billable != nil, nullable(in.Billable)},
		{"hourly_rate_cents", in.HourlyRateCents != nil, nullable(in.HourlyRateCents)},
		{"estimate_minutes", in.EstimateMinutes != nil, nullable(in.EstimateMinutes)},
		{"archived", in.Archived != nil, nullable(in.Archived)},
	}
	for _, u := range updates {
		if u.ok {
			if err := set(u.col, u.v); err != nil {
				return err
			}
		}
	}
	p, err = s.getProject(r.Context(), ws.ID, id)
	if err != nil {
		return err
	}
	httpx.OK(w, p)
	return nil
}

func (s *Server) deleteProject(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	id, err := idParam(r, "projectID")
	if err != nil {
		return err
	}
	ws := wsFrom(r)
	res, err := s.DB.ExecContext(r.Context(), `DELETE FROM projects WHERE id = ? AND workspace_id = ?`, id, ws.ID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return httpx.ErrNotFound
	}
	s.audit(r, userFrom(r).ID, &ws.ID, "project.deleted", itoa64(id), "")
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

// ---- Boards & columns ----

type board struct {
	ID        int64  `json:"id"`
	ProjectID int64  `json:"projectId"`
	Name      string `json:"name"`
	TaskCount int    `json:"taskCount"`
}

func (s *Server) listBoards(w http.ResponseWriter, r *http.Request) error {
	pid, err := idParam(r, "projectID")
	if err != nil {
		return err
	}
	rows, err := s.DB.QueryContext(r.Context(), `SELECT b.id, b.project_id, b.name, (SELECT COUNT(*) FROM tasks t WHERE t.board_id = b.id)
		FROM boards b WHERE b.project_id = ? AND b.workspace_id = ? ORDER BY b.position, b.id`, pid, wsFrom(r).ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []board{}
	for rows.Next() {
		var b board
		if err := rows.Scan(&b.ID, &b.ProjectID, &b.Name, &b.TaskCount); err != nil {
			return err
		}
		out = append(out, b)
	}
	httpx.OK(w, map[string]any{"boards": out})
	return rows.Err()
}

func (s *Server) createBoard(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	pid, err := idParam(r, "projectID")
	if err != nil {
		return err
	}
	var in struct {
		Name string `json:"name"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	name, err := validName(in.Name, 120)
	if err != nil {
		return err
	}
	ws := wsFrom(r)
	if _, err := s.getProject(r.Context(), ws.ID, pid); err != nil {
		return err
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	bid, err := createBoardTx(r.Context(), tx, ws.ID, pid, name)
	if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, board{ID: bid, ProjectID: pid, Name: name})
	return nil
}

type column struct {
	ID       int64   `json:"id"`
	Name     string  `json:"name"`
	Position float64 `json:"position"`
	IsDone   bool    `json:"isDone"`
}

func (s *Server) getBoard(w http.ResponseWriter, r *http.Request) error {
	bid, err := idParam(r, "boardID")
	if err != nil {
		return err
	}
	ws := wsFrom(r)
	var b board
	err = s.DB.QueryRowContext(r.Context(), `SELECT id, project_id, name FROM boards WHERE id = ? AND workspace_id = ?`, bid, ws.ID).Scan(&b.ID, &b.ProjectID, &b.Name)
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.ErrNotFound
	} else if err != nil {
		return err
	}
	p, err := s.getProject(r.Context(), ws.ID, b.ProjectID)
	if err != nil {
		return err
	}
	rows, err := s.DB.QueryContext(r.Context(), `SELECT id, name, position, is_done FROM board_columns WHERE board_id = ? ORDER BY position, id`, bid)
	if err != nil {
		return err
	}
	cols := []column{}
	for rows.Next() {
		var c column
		if err := rows.Scan(&c.ID, &c.Name, &c.Position, &c.IsDone); err != nil {
			rows.Close()
			return err
		}
		cols = append(cols, c)
	}
	rows.Close()
	tasks, err := s.queryTasks(r.Context(), `WHERE t.board_id = ? AND t.workspace_id = ? ORDER BY t.position, t.id`, bid, ws.ID)
	if err != nil {
		return err
	}
	httpx.OK(w, map[string]any{"board": b, "project": p, "columns": cols, "tasks": tasks})
	return nil
}

func (s *Server) updateBoard(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	bid, err := idParam(r, "boardID")
	if err != nil {
		return err
	}
	var in struct {
		Name string `json:"name"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	name, err := validName(in.Name, 120)
	if err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE boards SET name = ? WHERE id = ? AND workspace_id = ?`, name, bid, wsFrom(r).ID); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func (s *Server) deleteBoard(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	bid, err := idParam(r, "boardID")
	if err != nil {
		return err
	}
	ws := wsFrom(r)
	var pid int64
	if err := s.DB.QueryRowContext(r.Context(), `SELECT project_id FROM boards WHERE id = ? AND workspace_id = ?`, bid, ws.ID).Scan(&pid); err != nil {
		return httpx.ErrNotFound
	}
	var count int
	_ = s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM boards WHERE project_id = ?`, pid).Scan(&count)
	if count <= 1 {
		return httpx.BadRequest("A project needs at least one board")
	}
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM boards WHERE id = ? AND workspace_id = ?`, bid, ws.ID); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

// boardInWorkspace verifies a board belongs to the current workspace.
func (s *Server) boardInWorkspace(r *http.Request, bid int64) (projectID int64, err error) {
	err = s.DB.QueryRowContext(r.Context(), `SELECT project_id FROM boards WHERE id = ? AND workspace_id = ?`, bid, wsFrom(r).ID).Scan(&projectID)
	if errors.Is(err, sql.ErrNoRows) {
		err = httpx.ErrNotFound
	}
	return
}

func (s *Server) columnBoard(r *http.Request, cid int64) (boardID int64, isDone bool, err error) {
	err = s.DB.QueryRowContext(r.Context(), `SELECT c.board_id, c.is_done FROM board_columns c JOIN boards b ON b.id = c.board_id
		WHERE c.id = ? AND b.workspace_id = ?`, cid, wsFrom(r).ID).Scan(&boardID, &isDone)
	if errors.Is(err, sql.ErrNoRows) {
		err = httpx.ErrNotFound
	}
	return
}

func (s *Server) createColumn(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	bid, err := idParam(r, "boardID")
	if err != nil {
		return err
	}
	if _, err := s.boardInWorkspace(r, bid); err != nil {
		return err
	}
	var in struct {
		Name   string `json:"name"`
		IsDone bool   `json:"isDone"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	name, err := validName(in.Name, 80)
	if err != nil {
		return err
	}
	var maxPos float64
	_ = s.DB.QueryRowContext(r.Context(), `SELECT COALESCE(MAX(position), 0) FROM board_columns WHERE board_id = ?`, bid).Scan(&maxPos)
	res, err := s.DB.ExecContext(r.Context(), `INSERT INTO board_columns (board_id, name, position, is_done) VALUES (?, ?, ?, ?)`, bid, name, maxPos+1000, in.IsDone)
	if err != nil {
		return err
	}
	id, _ := res.LastInsertId()
	httpx.JSON(w, http.StatusCreated, column{ID: id, Name: name, Position: maxPos + 1000, IsDone: in.IsDone})
	return nil
}

func (s *Server) updateColumn(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	cid, err := idParam(r, "columnID")
	if err != nil {
		return err
	}
	if _, _, err := s.columnBoard(r, cid); err != nil {
		return err
	}
	var in struct {
		Name     *string  `json:"name"`
		Position *float64 `json:"position"`
		IsDone   *bool    `json:"isDone"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Name != nil {
		name, err := validName(*in.Name, 80)
		if err != nil {
			return err
		}
		if _, err := s.DB.ExecContext(r.Context(), `UPDATE board_columns SET name = ? WHERE id = ?`, name, cid); err != nil {
			return err
		}
	}
	if in.Position != nil {
		if _, err := s.DB.ExecContext(r.Context(), `UPDATE board_columns SET position = ? WHERE id = ?`, *in.Position, cid); err != nil {
			return err
		}
	}
	if in.IsDone != nil {
		if _, err := s.DB.ExecContext(r.Context(), `UPDATE board_columns SET is_done = ? WHERE id = ?`, *in.IsDone, cid); err != nil {
			return err
		}
		if _, err := s.DB.ExecContext(r.Context(), `UPDATE tasks SET completed_at = IF(?, COALESCE(completed_at, ?), NULL) WHERE column_id = ?`, *in.IsDone, s.Now(), cid); err != nil {
			return err
		}
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func (s *Server) deleteColumn(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	cid, err := idParam(r, "columnID")
	if err != nil {
		return err
	}
	if _, _, err := s.columnBoard(r, cid); err != nil {
		return err
	}
	var n int
	_ = s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM tasks WHERE column_id = ?`, cid).Scan(&n)
	if n > 0 {
		return httpx.BadRequest("Move or delete the tasks in this column first")
	}
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM board_columns WHERE id = ?`, cid); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}
