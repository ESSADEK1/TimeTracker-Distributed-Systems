// Package seed loads a small, realistic demo workspace for local development.
//
// Everything is dated relative to the day it runs: planned work (task start and
// due dates) runs from today through the next three months, and there are two
// weeks of tracked time behind today so dashboards and reports have something
// to show. Running it again later with -reset gives fresh dates.
package seed

import (
	"context"
	"database/sql"
	"fmt"
	"math/rand"
	"time"

	"timetracker/internal/auth"
)

const DemoPassword = "demo12345"

type person struct {
	email, name, color, role string
	id                       int64
}

var demoEmails = []string{"demo@timetracker.dev", "sam@timetracker.dev", "priya@timetracker.dev", "jordan@timetracker.dev"}

// Reset removes the demo users and every workspace they own.
func Reset(ctx context.Context, d *sql.DB) error {
	tx, err := d.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := reset(ctx, tx); err != nil {
		return err
	}
	return tx.Commit()
}

// Check resets and loads the demo data inside one transaction, then rolls it back,
// so the seed can be verified against a real database without changing it.
func Check(ctx context.Context, d *sql.DB) error {
	tx, err := d.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := reset(ctx, tx); err != nil {
		return err
	}
	if err := populate(ctx, tx); err != nil {
		return err
	}
	var tasks, entries int
	_ = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM tasks t JOIN workspaces w ON w.id = t.workspace_id WHERE w.name = 'Northwind Studio'`).Scan(&tasks)
	_ = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM time_entries e JOIN users u ON u.id = e.user_id WHERE u.email LIKE '%@timetracker.dev'`).Scan(&entries)
	fmt.Printf("seed check passed: %d tasks, %d time entries (rolled back, nothing changed)\n", tasks, entries)
	return nil
}

func reset(ctx context.Context, tx *sql.Tx) error {
	for _, e := range demoEmails {
		if _, err := tx.ExecContext(ctx, `DELETE w FROM workspaces w JOIN users u ON u.id = w.owner_id WHERE u.email = ?`, e); err != nil {
			return err
		}
	}
	for _, e := range demoEmails {
		if _, err := tx.ExecContext(ctx, `DELETE FROM users WHERE email = ?`, e); err != nil {
			return err
		}
	}
	return nil
}

// task is one planned card. start and days are offsets from today; col indexes colNames.
type task struct {
	title       string
	start, days int
	col         int
	prio, label string
	est         int // hours
	assignee    int // index into people
}

type project struct {
	name, color string
	client      int // 0 none, 1 Acme, 2 Globex
	billable    bool
	rate, est   any
	tasks       []task
	id, board   int64
	cols        []int64
	taskIDs     []int64
}

const (
	backlog = iota
	todo
	doing
	review
	done
)

var colNames = []struct {
	name string
	done bool
}{{"Backlog", false}, {"To do", false}, {"In progress", false}, {"Review", false}, {"Done", true}}

func Run(ctx context.Context, d *sql.DB) error {
	var n int
	if err := d.QueryRowContext(ctx, `SELECT COUNT(*) FROM users WHERE email = ?`, demoEmails[0]).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		fmt.Println("demo data already present, skipping (run `seed -reset` to reload it with today's dates)")
		return nil
	}
	tx, err := d.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := populate(ctx, tx); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	today := time.Now().UTC().Format("2006-01-02")
	fmt.Printf("Demo data loaded from %s through the next three months. Sign in with %s / %s\n", today, demoEmails[0], DemoPassword)
	return nil
}

func populate(ctx context.Context, tx *sql.Tx) error {
	hash, err := auth.HashPassword(DemoPassword)
	if err != nil {
		return err
	}
	exec := func(q string, args ...any) int64 {
		if err != nil {
			return 0
		}
		res, e := tx.ExecContext(ctx, q, args...)
		if e != nil {
			err = fmt.Errorf("%w: %s", e, q)
			return 0
		}
		id, _ := res.LastInsertId()
		return id
	}

	people := []*person{
		{email: demoEmails[0], name: "Alex Rivera", color: "#C029C2", role: "owner"},
		{email: demoEmails[1], name: "Sam Okafor", color: "#2563EB", role: "member"},
		{email: demoEmails[2], name: "Priya Nair", color: "#16A34A", role: "member"},
		{email: demoEmails[3], name: "Jordan Lee", color: "#D97706", role: "member"},
	}
	for _, p := range people {
		p.id = exec(`INSERT INTO users (email, name, password_hash, avatar_color, weekly_goal_minutes) VALUES (?, ?, ?, ?, 1800)`, p.email, p.name, hash, p.color)
	}
	ws := exec(`INSERT INTO workspaces (name, owner_id) VALUES ('Northwind Studio', ?)`, people[0].id)
	for _, p := range people {
		exec(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, ?)`, ws, p.id, p.role)
	}
	// Each teammate also gets a personal workspace, like a normal sign-up.
	for _, p := range people[1:] {
		pws := exec(`INSERT INTO workspaces (name, owner_id) VALUES (?, ?)`, p.name+"'s workspace", p.id)
		exec(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'owner')`, pws, p.id)
	}
	clients := []any{nil,
		exec(`INSERT INTO clients (workspace_id, name) VALUES (?, 'Acme Corp')`, ws),
		exec(`INSERT INTO clients (workspace_id, name) VALUES (?, 'Globex')`, ws),
	}

	// Three months of planned work. Offsets are days from today.
	projects := []*project{
		{name: "Website Redesign", color: "#2563EB", client: 1, billable: true, rate: 8500, est: 4800, tasks: []task{
			{"Audit the current site structure", -6, 5, done, "medium", `["research"]`, 6, 0},
			{"Homepage hero, two directions", -2, 6, review, "high", `["design"]`, 10, 0},
			{"Design tokens and type scale", 0, 8, doing, "high", `["design"]`, 8, 2},
			{"Pricing page layout", 7, 6, todo, "medium", `["design"]`, 6, 0},
			{"Responsive navigation", 12, 7, todo, "medium", `["frontend"]`, 8, 1},
			{"Move blog posts to the new CMS", 20, 10, backlog, "low", `["frontend"]`, 12, 3},
			{"Accessibility pass", 32, 6, backlog, "high", `["frontend"]`, 6, 2},
			{"Launch checklist and handover", 40, 4, backlog, "urgent", `["client"]`, 4, 0},
		}},
		{name: "Mobile App v2", color: "#16A34A", client: 2, billable: true, rate: 9500, est: 7200, tasks: []task{
			{"Onboarding flow", -4, 9, doing, "high", `["frontend"]`, 14, 1},
			{"Offline sync", 3, 18, todo, "urgent", `["backend"]`, 24, 1},
			{"Push notifications", 14, 10, backlog, "medium", `["backend"]`, 10, 3},
			{"Dark mode", 26, 8, backlog, "low", `["design"]`, 8, 2},
			{"Crash reporting", 36, 5, backlog, "medium", `["backend"]`, 4, 1},
			{"Beta with 20 Globex staff", 50, 14, backlog, "high", `["client"]`, 10, 3},
			{"App Store screenshots and copy", 72, 6, backlog, "medium", `["design"]`, 6, 2},
			{"Release 2.0", 84, 4, backlog, "urgent", `["client"]`, 4, 1},
		}},
		{name: "Brand Refresh", color: "#D97706", client: 1, billable: true, rate: 7000, est: 1800, tasks: []task{
			{"Logo sketches", -8, 6, done, "medium", `["design"]`, 8, 2},
			{"Typeface shortlist", -1, 5, review, "medium", `["design"]`, 4, 2},
			{"Brand guidelines PDF", 6, 12, todo, "high", `["design"]`, 12, 2},
			{"Social templates", 21, 7, backlog, "low", `["design"]`, 5, 3},
		}},
		{name: "Internal Ops", color: "#7C3AED", client: 0, billable: false, rate: nil, est: nil, tasks: []task{
			{"Hire a frontend developer", 0, 45, doing, "high", `[]`, 10, 0},
			{"New invoice template", 5, 4, todo, "low", `[]`, 2, 3},
			{"Quarterly planning", 28, 2, backlog, "medium", `[]`, 4, 0},
			{"Team retro and offsite", 60, 3, backlog, "medium", `[]`, 6, 0},
		}},
	}

	now := time.Now().UTC()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	day := func(off int) string { return today.AddDate(0, 0, off).Format("2006-01-02") }
	notes := map[int]string{
		backlog: "Not started yet. Scope and estimate to be confirmed.",
		todo:    "Ready to pick up.",
		doing:   "In progress. Check the comments for open questions.",
		review:  "Waiting for feedback before it can be closed.",
		done:    "Finished and signed off.",
	}
	for _, p := range projects {
		p.id = exec(`INSERT INTO projects (workspace_id, client_id, name, color, billable, hourly_rate_cents, estimate_minutes) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			ws, clients[p.client], p.name, p.color, p.billable, p.rate, p.est)
		p.board = exec(`INSERT INTO boards (workspace_id, project_id, name) VALUES (?, ?, 'Main board')`, ws, p.id)
		for i, c := range colNames {
			p.cols = append(p.cols, exec(`INSERT INTO board_columns (board_id, name, position, is_done) VALUES (?, ?, ?, ?)`, p.board, c.name, float64(i+1)*1000, c.done))
		}
		for i, t := range p.tasks {
			var completed any
			if t.col == done {
				completed = today.AddDate(0, 0, t.start+t.days).Add(16 * time.Hour)
			}
			tid := exec(`INSERT INTO tasks (workspace_id, project_id, board_id, column_id, title, description, assignee_id, start_date, due_date, priority, labels, estimate_minutes, position, completed_at, created_by)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				ws, p.id, p.board, p.cols[t.col], t.title, notes[t.col], people[t.assignee].id, day(max(t.start, 0)), day(max(t.start+t.days, 0)),
				t.prio, t.label, t.est*60, float64(i+1)*1000, completed, people[0].id)
			p.taskIDs = append(p.taskIDs, tid)
			doneItems := map[int]int{backlog: 0, todo: 0, doing: 1, review: 2, done: 3}[t.col]
			for j, item := range []string{"Draft", "Review with the team", "Ship it"} {
				exec(`INSERT INTO checklist_items (task_id, text, done, position) VALUES (?, ?, ?, ?)`, tid, item, j < doneItems, j+1)
			}
		}
	}
	comment := func(p *project, task, who int, body string) {
		exec(`INSERT INTO task_comments (task_id, user_id, body) VALUES (?, ?, ?)`, p.taskIDs[task], people[who].id, body)
	}
	comment(projects[0], 1, 1, "I like the second direction. Can we try it with real product shots?")
	comment(projects[0], 2, 0, "Spacing scale is settled, colors still open.")
	comment(projects[1], 0, 3, "Globex wants sign-in with their SSO on the first screen.")
	comment(projects[2], 1, 0, "Two of these are free for commercial use, one needs a license.")

	// Tracked time: the last two weeks of workdays, two or three blocks a day each.
	rng := rand.New(rand.NewSource(7))
	descs := []string{"Focused work", "Client call", "Pairing", "Review and feedback", "Planning"}
	tagSets := []string{`[]`, `["deep-work"]`, `["meeting"]`, `["review"]`}
	active := []*project{projects[0], projects[1], projects[2], projects[3]}
	for _, p := range people {
		for off := 14; off >= 1; off-- {
			date := today.AddDate(0, 0, -off)
			if date.Weekday() == time.Saturday || date.Weekday() == time.Sunday {
				continue
			}
			t := date.Add(time.Duration(8*60+rng.Intn(4)*15) * time.Minute)
			for k := 0; k < 2+rng.Intn(2); k++ {
				pr := active[rng.Intn(len(active))]
				tid := pr.taskIDs[rng.Intn(min(3, len(pr.taskIDs)))]
				dur := time.Duration(45+rng.Intn(8)*15) * time.Minute
				exec(`INSERT INTO time_entries (workspace_id, user_id, project_id, task_id, description, start_at, end_at, billable, tags) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					ws, p.id, pr.id, tid, descs[rng.Intn(len(descs))], t, t.Add(dur), pr.billable, tagSets[rng.Intn(len(tagSets))])
				t = t.Add(dur + time.Duration(15+rng.Intn(4)*15)*time.Minute)
			}
		}
	}
	// Today: a finished block for the demo user (if the day is far enough along) and two live timers.
	if now.Sub(today) > 3*time.Hour {
		s := now.Add(-3 * time.Hour).Truncate(time.Minute)
		exec(`INSERT INTO time_entries (workspace_id, user_id, project_id, task_id, description, start_at, end_at, billable, tags) VALUES (?, ?, ?, ?, 'Design tokens', ?, ?, 1, '["deep-work"]')`,
			ws, people[0].id, projects[0].id, projects[0].taskIDs[2], s, s.Add(80*time.Minute))
	}
	exec(`INSERT INTO time_entries (workspace_id, user_id, project_id, task_id, description, start_at, billable, tags) VALUES (?, ?, ?, ?, 'Onboarding screens', ?, 1, '[]')`,
		ws, people[1].id, projects[1].id, projects[1].taskIDs[0], now.Add(-47*time.Minute))
	exec(`INSERT INTO time_entries (workspace_id, user_id, project_id, task_id, description, start_at, billable, tags) VALUES (?, ?, ?, ?, 'Typeface pairings', ?, 1, '[]')`,
		ws, people[2].id, projects[2].id, projects[2].taskIDs[1], now.Add(-12*time.Minute))

	return err
}
