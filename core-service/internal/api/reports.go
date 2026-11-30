package api

import (
	"database/sql"
	"encoding/csv"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"timetracker/internal/httpx"
	"timetracker/internal/plans"
)

func userLocation(r *http.Request) *time.Location {
	if tz := r.URL.Query().Get("tz"); tz != "" && len(tz) < 64 {
		if loc, err := time.LoadLocation(tz); err == nil {
			return loc
		}
	}
	return time.UTC
}

type reportFilter struct {
	From, To       time.Time
	HistoryLimited bool
}

// reportEntries loads entries matching the query filters, clamped to the plan's history window.
func (s *Server) reportEntries(r *http.Request) ([]entry, reportFilter, error) {
	ws := wsFrom(r)
	now := s.Now()
	from, to, err := parseRange(r, now.AddDate(0, 0, -30), now.Add(time.Minute))
	if err != nil {
		return nil, reportFilter{}, err
	}
	f := reportFilter{From: from, To: to}
	if hs := s.historyStart(ws); hs != nil && from.Before(*hs) {
		f.From, f.HistoryLimited = *hs, true
		if !to.After(f.From) {
			return []entry{}, f, nil
		}
	}
	q := r.URL.Query()
	query := timeEntryQuery{WorkspaceID: &ws.ID, From: &f.From, To: &f.To}
	if !canSeeTeam(r) {
		uid := userFrom(r).ID
		query.UserID = &uid
	}
	for _, param := range []string{"projectId", "userId", "clientId"} {
		if value := q.Get(param); value != "" {
			id, err := strconv.ParseInt(value, 10, 64)
			if err != nil || id < 1 {
				return nil, f, httpx.BadRequest("Invalid " + param)
			}
			switch param {
			case "projectId":
				query.ProjectID = &id
			case "userId":
				if !canSeeTeam(r) && id != userFrom(r).ID {
					return nil, f, httpx.ErrForbidden
				}
				if canSeeTeam(r) {
					query.UserID = &id
				}
			case "clientId":
				var count int
				if err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM clients WHERE id=? AND workspace_id=?`, id, ws.ID).Scan(&count); err != nil {
					return nil, f, err
				}
				if count == 0 {
					return []entry{}, f, nil
				}
				clientProjects, err := s.DB.QueryContext(r.Context(), `SELECT id FROM projects WHERE client_id=? AND workspace_id=?`, id, ws.ID)
				if err != nil {
					return nil, f, err
				}
				projectIDs := make(map[int64]struct{})
				for clientProjects.Next() {
					var projectID int64
					if err := clientProjects.Scan(&projectID); err != nil {
						clientProjects.Close()
						return nil, f, err
					}
					projectIDs[projectID] = struct{}{}
				}
				if err := clientProjects.Err(); err != nil {
					clientProjects.Close()
					return nil, f, err
				}
				clientProjects.Close()
				entries, err := s.timeEntries(r.Context(), query)
				if err != nil {
					return nil, f, err
				}
				filtered := make([]entry, 0, len(entries))
				for _, item := range entries {
					if item.ProjectID != nil {
						if _, exists := projectIDs[*item.ProjectID]; exists {
							filtered = append(filtered, item)
						}
					}
				}
				entries = filtered
				if billable := q.Get("billable"); billable == "1" || billable == "0" {
					entries = filterBillable(entries, billable == "1")
				}
				return entries, f, nil
			}
		}
	}
	es, err := s.timeEntries(r.Context(), query)
	if err != nil {
		return nil, f, err
	}
	if billable := q.Get("billable"); billable == "1" || billable == "0" {
		es = filterBillable(es, billable == "1")
	}
	return es, f, nil
}

func filterBillable(entries []entry, billable bool) []entry {
	filtered := make([]entry, 0, len(entries))
	for _, item := range entries {
		if item.Billable == billable {
			filtered = append(filtered, item)
		}
	}
	return filtered
}

func amountCents(e entry) int64 {
	if !e.Billable || e.HourlyRateCents == nil {
		return 0
	}
	return e.DurationSeconds * int64(*e.HourlyRateCents) / 3600
}

type bucket struct {
	Key         string `json:"key"`
	ID          *int64 `json:"id,omitempty"`
	Label       string `json:"label"`
	Color       string `json:"color,omitempty"`
	Seconds     int64  `json:"seconds"`
	Billable    int64  `json:"billableSeconds"`
	AmountCents int64  `json:"amountCents"`
}

type grouper struct {
	m     map[string]*bucket
	order []string
}

func newGrouper() *grouper { return &grouper{m: map[string]*bucket{}} }

func (g *grouper) add(key, label, color string, id *int64, e entry) {
	b, ok := g.m[key]
	if !ok {
		b = &bucket{Key: key, Label: label, Color: color, ID: id}
		g.m[key] = b
		g.order = append(g.order, key)
	}
	b.Seconds += e.DurationSeconds
	if e.Billable {
		b.Billable += e.DurationSeconds
	}
	b.AmountCents += amountCents(e)
}

func (g *grouper) sorted() []bucket {
	out := make([]bucket, 0, len(g.order))
	for _, k := range g.order {
		out = append(out, *g.m[k])
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Seconds > out[j].Seconds })
	return out
}

func (s *Server) reportSummary(w http.ResponseWriter, r *http.Request) error {
	es, f, err := s.reportEntries(r)
	if err != nil {
		return err
	}
	loc := userLocation(r)
	byProject, byUser, byClient, byTag := newGrouper(), newGrouper(), newGrouper(), newGrouper()
	days := map[string]int64{}
	var total, billable, amount int64
	for _, e := range es {
		total += e.DurationSeconds
		if e.Billable {
			billable += e.DurationSeconds
		}
		amount += amountCents(e)
		if e.ProjectID != nil {
			byProject.add(fmt.Sprint(*e.ProjectID), *e.ProjectName, *e.ProjectColor, e.ProjectID, e)
		} else {
			byProject.add("none", "No project", "#9CA3AF", nil, e)
		}
		uid := e.UserID
		byUser.add(fmt.Sprint(uid), e.UserName, e.UserColor, &uid, e)
		if e.ClientName != nil {
			byClient.add(*e.ClientName, *e.ClientName, "", nil, e)
		} else {
			byClient.add("none", "No client", "", nil, e)
		}
		for _, t := range e.Tags {
			byTag.add(t, t, "", nil, e)
		}
		days[e.StartAt.In(loc).Format("2006-01-02")] += e.DurationSeconds
	}
	type day struct {
		Date    string `json:"date"`
		Seconds int64  `json:"seconds"`
	}
	byDay := []day{}
	start := f.From.In(loc)
	for d := time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, loc); d.Before(f.To) && len(byDay) < 800; d = d.AddDate(0, 0, 1) {
		k := d.Format("2006-01-02")
		byDay = append(byDay, day{Date: k, Seconds: days[k]})
	}
	limit := 300
	if v, err := strconv.Atoi(r.URL.Query().Get("detail")); err == nil && v > 0 && v <= 5000 {
		limit = v
	}
	detail := es
	if len(detail) > limit {
		detail = detail[:limit]
	}
	httpx.OK(w, map[string]any{
		"scope": map[bool]string{true: "team", false: "self"}[canSeeTeam(r)],
		"from":  f.From, "to": f.To, "historyLimited": f.HistoryLimited, "historyDays": wsFrom(r).Plan.HistoryDays,
		"totalSeconds": total, "billableSeconds": billable, "amountCents": amount, "entryCount": len(es),
		"byProject": byProject.sorted(), "byUser": byUser.sorted(), "byClient": byClient.sorted(), "byTag": byTag.sorted(),
		"byDay": byDay, "entries": detail,
	})
	return nil
}

func (s *Server) reportCSV(w http.ResponseWriter, r *http.Request) error {
	es, _, err := s.reportEntries(r)
	if err != nil {
		return err
	}
	loc := userLocation(r)
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="timetracker-report.csv"`)
	cw := csv.NewWriter(w)
	_ = cw.Write([]string{"Date", "Start", "End", "Duration (h)", "Member", "Client", "Project", "Task", "Description", "Tags", "Billable", "Amount"})
	str := func(p *string) string {
		if p == nil {
			return ""
		}
		return csvSafe(*p)
	}
	for _, e := range es {
		end := ""
		if e.EndAt != nil {
			end = e.EndAt.In(loc).Format("15:04")
		}
		tags := ""
		for i, t := range e.Tags {
			if i > 0 {
				tags += ", "
			}
			tags += t
		}
		_ = cw.Write([]string{
			e.StartAt.In(loc).Format("2006-01-02"), e.StartAt.In(loc).Format("15:04"), end,
			strconv.FormatFloat(float64(e.DurationSeconds)/3600, 'f', 2, 64), csvSafe(e.UserName),
			str(e.ClientName), str(e.ProjectName), str(e.TaskTitle), csvSafe(e.Description), csvSafe(tags),
			strconv.FormatBool(e.Billable), strconv.FormatFloat(float64(amountCents(e))/100, 'f', 2, 64),
		})
	}
	cw.Flush()
	return cw.Error()
}

// csvSafe neutralises spreadsheet formula injection.
func csvSafe(v string) string {
	if v != "" && strings.ContainsRune("=+-@\t\r", rune(v[0])) {
		return "'" + v
	}
	return v
}

func (s *Server) reportInvoice(w http.ResponseWriter, r *http.Request) error {
	if err := requireFeature(r, plans.FeatureInvoices, "Invoice summaries"); err != nil {
		return err
	}
	es, f, err := s.reportEntries(r)
	if err != nil {
		return err
	}
	type line struct {
		Project         string `json:"project"`
		Color           string `json:"color"`
		Seconds         int64  `json:"seconds"`
		HourlyRateCents int    `json:"hourlyRateCents"`
		AmountCents     int64  `json:"amountCents"`
	}
	type group struct {
		Client      string `json:"client"`
		Lines       []line `json:"lines"`
		Seconds     int64  `json:"seconds"`
		AmountCents int64  `json:"amountCents"`
	}
	groups := map[string]*group{}
	lines := map[string]*line{}
	var order []string
	for _, e := range es {
		if !e.Billable || e.ProjectID == nil {
			continue
		}
		client := "No client"
		if e.ClientName != nil {
			client = *e.ClientName
		}
		g, ok := groups[client]
		if !ok {
			g = &group{Client: client}
			groups[client] = g
			order = append(order, client)
		}
		key := client + "|" + *e.ProjectName
		l, ok := lines[key]
		if !ok {
			rate := 0
			if e.HourlyRateCents != nil {
				rate = *e.HourlyRateCents
			}
			l = &line{Project: *e.ProjectName, Color: *e.ProjectColor, HourlyRateCents: rate}
			lines[key] = l
		}
		l.Seconds += e.DurationSeconds
		l.AmountCents += amountCents(e)
		g.Seconds += e.DurationSeconds
		g.AmountCents += amountCents(e)
	}
	out := []group{}
	var total int64
	for _, c := range order {
		g := groups[c]
		for k, l := range lines {
			if len(k) > len(c) && k[:len(c)+1] == c+"|" {
				g.Lines = append(g.Lines, *l)
			}
		}
		sort.Slice(g.Lines, func(i, j int) bool { return g.Lines[i].AmountCents > g.Lines[j].AmountCents })
		total += g.AmountCents
		out = append(out, *g)
	}
	httpx.OK(w, map[string]any{"from": f.From, "to": f.To, "clients": out, "totalCents": total})
	return nil
}

// ---- Saved reports (Pro+) ----

func (s *Server) listSavedReports(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.DB.QueryContext(r.Context(), `SELECT id, name, filters, created_at FROM saved_reports WHERE workspace_id = ? AND user_id = ? ORDER BY name`,
		wsFrom(r).ID, userFrom(r).ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	type sr struct {
		ID        int64     `json:"id"`
		Name      string    `json:"name"`
		Filters   string    `json:"filters"`
		CreatedAt time.Time `json:"createdAt"`
	}
	out := []sr{}
	for rows.Next() {
		var x sr
		if err := rows.Scan(&x.ID, &x.Name, &x.Filters, &x.CreatedAt); err != nil {
			return err
		}
		out = append(out, x)
	}
	httpx.OK(w, map[string]any{"reports": out, "allowed": wsFrom(r).Plan.Has(plans.FeatureSavedReports)})
	return rows.Err()
}

func (s *Server) createSavedReport(w http.ResponseWriter, r *http.Request) error {
	if err := requireFeature(r, plans.FeatureSavedReports, "Saved reports"); err != nil {
		return err
	}
	var in struct {
		Name    string `json:"name"`
		Filters string `json:"filters"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	name, err := validName(in.Name, 120)
	if err != nil {
		return err
	}
	if len(in.Filters) > 2000 {
		return httpx.BadRequest("Filters are too large")
	}
	res, err := s.DB.ExecContext(r.Context(), `INSERT INTO saved_reports (workspace_id, user_id, name, filters) VALUES (?, ?, ?, ?)`,
		wsFrom(r).ID, userFrom(r).ID, name, in.Filters)
	if err != nil {
		return err
	}
	id, _ := res.LastInsertId()
	httpx.JSON(w, http.StatusCreated, map[string]any{"id": id})
	return nil
}

func (s *Server) deleteSavedReport(w http.ResponseWriter, r *http.Request) error {
	id, err := idParam(r, "reportID")
	if err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM saved_reports WHERE id = ? AND workspace_id = ? AND user_id = ?`, id, wsFrom(r).ID, userFrom(r).ID); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

// ---- Timesheet approvals (Business+) ----

func (s *Server) listApprovals(w http.ResponseWriter, r *http.Request) error {
	ws := wsFrom(r)
	where, args := `WHERE a.workspace_id = ?`, []any{ws.ID}
	if roleRank[ws.Role] < roleRank["admin"] {
		where += ` AND a.user_id = ?`
		args = append(args, userFrom(r).ID)
	}
	rows, err := s.DB.QueryContext(r.Context(), `SELECT a.id, a.user_id, u.name, u.avatar_color, a.week_start, a.status, a.note, a.submitted_at, a.reviewed_at, 0
		FROM timesheet_approvals a JOIN users u ON u.id = a.user_id `+where+` ORDER BY a.week_start DESC, u.name LIMIT 200`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	type ap struct {
		ID          int64      `json:"id"`
		UserID      int64      `json:"userId"`
		UserName    string     `json:"userName"`
		AvatarColor string     `json:"avatarColor"`
		WeekStart   string     `json:"weekStart"`
		Status      string     `json:"status"`
		Note        string     `json:"note"`
		SubmittedAt time.Time  `json:"submittedAt"`
		ReviewedAt  *time.Time `json:"reviewedAt"`
		Seconds     int64      `json:"seconds"`
	}
	out := []ap{}
	for rows.Next() {
		var x ap
		var wk time.Time
		var rev sql.NullTime
		if err := rows.Scan(&x.ID, &x.UserID, &x.UserName, &x.AvatarColor, &wk, &x.Status, &x.Note, &x.SubmittedAt, &rev, &x.Seconds); err != nil {
			return err
		}
		x.WeekStart, x.ReviewedAt = wk.Format("2006-01-02"), nullTimePtr(rev)
		out = append(out, x)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	workspaceID := ws.ID
	entries, err := s.timeEntries(r.Context(), timeEntryQuery{WorkspaceID: &workspaceID})
	if err != nil {
		return err
	}
	for i := range out {
		week, err := time.Parse("2006-01-02", out[i].WeekStart)
		if err != nil {
			return err
		}
		weekEnd := week.AddDate(0, 0, 7)
		for _, item := range entries {
			if item.UserID == out[i].UserID && item.EndAt != nil && !item.StartAt.Before(week) && item.StartAt.Before(weekEnd) {
				out[i].Seconds += item.DurationSeconds
			}
		}
	}
	httpx.OK(w, map[string]any{"approvals": out, "allowed": ws.Plan.Has(plans.FeatureApprovals)})
	return rows.Err()
}

func (s *Server) submitTimesheet(w http.ResponseWriter, r *http.Request) error {
	if err := requireFeature(r, plans.FeatureApprovals, "Timesheet approvals"); err != nil {
		return err
	}
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	var in struct {
		WeekStart string `json:"weekStart"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	wk, err := time.Parse("2006-01-02", in.WeekStart)
	if err != nil {
		return httpx.BadRequest("weekStart must be YYYY-MM-DD")
	}
	wk = weekStart(wk)
	_, err = s.DB.ExecContext(r.Context(), `INSERT INTO timesheet_approvals (workspace_id, user_id, week_start) VALUES (?, ?, ?)
		ON DUPLICATE KEY UPDATE status = IF(status = 'approved', status, 'submitted'), submitted_at = IF(status = 'approved', submitted_at, ?), note = IF(status = 'approved', note, '')`,
		wsFrom(r).ID, userFrom(r).ID, wk.Format("2006-01-02"), s.Now())
	if err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

func (s *Server) reviewTimesheet(w http.ResponseWriter, r *http.Request) error {
	if err := requireFeature(r, plans.FeatureApprovals, "Timesheet approvals"); err != nil {
		return err
	}
	if err := requireRole(r, "admin"); err != nil {
		return err
	}
	id, err := idParam(r, "approvalID")
	if err != nil {
		return err
	}
	var in struct {
		Status string `json:"status"`
		Note   string `json:"note"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Status != "approved" && in.Status != "rejected" {
		return httpx.BadRequest("Status must be approved or rejected")
	}
	if len(in.Note) > 500 {
		return httpx.BadRequest("Note is too long")
	}
	ws, me := wsFrom(r), userFrom(r)
	var owner int64
	if err := s.DB.QueryRowContext(r.Context(), `SELECT user_id FROM timesheet_approvals WHERE id = ? AND workspace_id = ?`, id, ws.ID).Scan(&owner); errors.Is(err, sql.ErrNoRows) {
		return httpx.ErrNotFound
	} else if err != nil {
		return err
	}
	if owner == me.ID && ws.Role != "owner" {
		return httpx.E(http.StatusForbidden, "forbidden", "Someone else needs to review your own timesheet")
	}
	res, err := s.DB.ExecContext(r.Context(), `UPDATE timesheet_approvals SET status = ?, note = ?, reviewer_id = ?, reviewed_at = ? WHERE id = ? AND workspace_id = ?`,
		in.Status, httpx.Trim(in.Note), me.ID, s.Now(), id, ws.ID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return httpx.ErrNotFound
	}
	s.audit(r, userFrom(r).ID, &ws.ID, "timesheet."+in.Status, itoa64(id), "")
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}
