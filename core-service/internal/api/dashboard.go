package api

import (
	"net/http"
	"time"

	"timetracker/internal/httpx"
)

func (s *Server) dashboard(w http.ResponseWriter, r *http.Request) error {
	ws, u := wsFrom(r), userFrom(r)
	loc := userLocation(r)
	now := s.Now().In(loc)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	wd := (int(today.Weekday()) + 6) % 7
	if r.URL.Query().Get("weekStart") == "sun" {
		wd = int(today.Weekday())
	}
	week := today.AddDate(0, 0, -wd)

	weekEnd := s.Now().Add(time.Second)
	allWeek, err := s.timeEntries(r.Context(), timeEntryQuery{WorkspaceID: &ws.ID, From: &week, To: &weekEnd})
	if err != nil {
		return err
	}
	es := make([]entry, 0, len(allWeek))
	tracking := make([]entry, 0)
	for i := range allWeek {
		item := &allWeek[i]
		start, stop := item.StartAt, s.Now()
		if item.EndAt != nil {
			stop = *item.EndAt
		}
		if start.Before(week) {
			start = week
		}
		if stop.After(weekEnd) {
			stop = weekEnd
		}
		if stop.After(start) {
			item.DurationSeconds = int64(stop.Sub(start).Seconds())
		} else {
			item.DurationSeconds = 0
		}
		if item.UserID == u.ID {
			es = append(es, *item)
		}
		if item.EndAt == nil {
			tracking = append(tracking, *item)
		}
	}
	type day struct {
		Date    string `json:"date"`
		Seconds int64  `json:"seconds"`
	}
	days := make([]day, 7)
	for i := range days {
		days[i].Date = week.AddDate(0, 0, i).Format("2006-01-02")
	}
	var weekSecs, todaySecs, weekAmount int64
	todayEntries := []entry{}
	for _, e := range es {
		start := e.StartAt
		if start.Before(week) {
			start = week
		}
		end := s.Now()
		if e.EndAt != nil {
			end = *e.EndAt
		}
		secs := int64(end.Sub(start).Seconds())
		weekSecs += secs
		weekAmount += amountCents(e)
		idx := int(start.In(loc).Sub(week).Hours() / 24)
		if idx >= 0 && idx < 7 {
			days[idx].Seconds += secs
		}
		if end.After(today) {
			todayEntries = append(todayEntries, e)
			ts := start
			if ts.Before(today) {
				ts = today
			}
			todaySecs += int64(end.Sub(ts).Seconds())
		}
	}

	focus, err := s.queryTasks(r.Context(), `WHERE t.workspace_id = ? AND t.assignee_id = ? AND t.completed_at IS NULL AND p.archived = 0
		ORDER BY t.due_date IS NULL, t.due_date, FIELD(t.priority, 'urgent', 'high', 'medium', 'low') LIMIT 6`, ws.ID, u.ID)
	if err != nil {
		return err
	}

	var stats struct {
		MyOpenTasks       int   `json:"myOpenTasks"`
		Overdue           int   `json:"overdue"`
		CompletedThisWeek int   `json:"completedThisWeek"`
		ActiveProjects    int   `json:"activeProjects"`
		TeamSecondsWeek   int64 `json:"teamSecondsWeek"`
	}
	err = s.DB.QueryRowContext(r.Context(), `SELECT
		(SELECT COUNT(*) FROM tasks WHERE workspace_id = ? AND assignee_id = ? AND completed_at IS NULL),
		(SELECT COUNT(*) FROM tasks WHERE workspace_id = ? AND completed_at IS NULL AND due_date < ?),
		(SELECT COUNT(*) FROM tasks WHERE workspace_id = ? AND completed_at >= ?),
		(SELECT COUNT(*) FROM projects WHERE workspace_id = ? AND archived = 0),
		0`,
		ws.ID, u.ID, ws.ID, today.Format("2006-01-02"), ws.ID).
		Scan(&stats.MyOpenTasks, &stats.Overdue, &stats.CompletedThisWeek, &stats.ActiveProjects, &stats.TeamSecondsWeek)
	if err != nil {
		return err
	}
	for _, item := range allWeek {
		stats.TeamSecondsWeek += item.DurationSeconds
	}

	// Project health: tracked vs. estimate and task completion for active projects.
	rows, err := s.DB.QueryContext(r.Context(), projectSelect+`WHERE p.workspace_id = ? AND p.archived = 0 ORDER BY p.created_at DESC LIMIT 6`, ws.ID)
	if err != nil {
		return err
	}
	health := []project{}
	for rows.Next() {
		p, err := scanProject(rows)
		if err != nil {
			rows.Close()
			return err
		}
		health = append(health, p)
	}
	rows.Close()
	projectSeconds := make(map[int64]int64)
	for _, item := range allWeek {
		if item.ProjectID != nil {
			projectSeconds[*item.ProjectID] += item.DurationSeconds
		}
	}
	for i := range health {
		health[i].TrackedSeconds = projectSeconds[health[i].ID]
	}

	httpx.OK(w, map[string]any{
		"todaySeconds": todaySecs, "weekSeconds": weekSecs, "weeklyGoalMinutes": u.WeeklyGoalMinutes,
		"weekAmountCents": weekAmount, "week": days, "todayEntries": todayEntries, "weekEntries": es,
		"focus": focus, "stats": stats, "projects": health, "tracking": tracking,
	})
	return nil
}

func (s *Server) search(w http.ResponseWriter, r *http.Request) error {
	ws := wsFrom(r)
	q := r.URL.Query().Get("q")
	if len(q) > 100 {
		q = q[:100]
	}
	pat := likePattern(q)
	type hit struct {
		Type     string `json:"type"`
		ID       int64  `json:"id"`
		Title    string `json:"title"`
		Subtitle string `json:"subtitle"`
		Color    string `json:"color"`
		BoardID  *int64 `json:"boardId,omitempty"`
	}
	out := []hit{}
	rows, err := s.DB.QueryContext(r.Context(), `SELECT p.id, p.name, p.color, (SELECT MIN(b.id) FROM boards b WHERE b.project_id = p.id)
		FROM projects p WHERE p.workspace_id = ? AND p.archived = 0 AND p.name LIKE ? ORDER BY p.name LIMIT 6`, ws.ID, pat)
	if err != nil {
		return err
	}
	for rows.Next() {
		var h hit
		var bid *int64
		if err := rows.Scan(&h.ID, &h.Title, &h.Color, &bid); err != nil {
			rows.Close()
			return err
		}
		h.Type, h.Subtitle, h.BoardID = "project", "Project", bid
		out = append(out, h)
	}
	rows.Close()
	tasks, err := s.queryTasks(r.Context(), `WHERE t.workspace_id = ? AND p.archived = 0 AND t.title LIKE ? ORDER BY t.completed_at IS NOT NULL, t.updated_at DESC LIMIT 8`, ws.ID, pat)
	if err != nil {
		return err
	}
	for _, t := range tasks {
		bid := t.BoardID
		out = append(out, hit{Type: "task", ID: t.ID, Title: t.Title, Subtitle: t.ProjectName, Color: t.ProjectColor, BoardID: &bid})
	}
	httpx.OK(w, map[string]any{"results": out})
	return nil
}
