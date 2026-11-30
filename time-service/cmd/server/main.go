package main

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	_ "github.com/go-sql-driver/mysql"
	"github.com/golang-jwt/jwt/v5"
)

type app struct {
	db      *sql.DB
	secret  []byte
	members *membershipCache
}
type claims struct{ jwt.RegisteredClaims }

func env(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
func (a *app) user(r *http.Request) (int64, error) {
	c, e := r.Cookie("tt_access")
	if e != nil {
		return 0, e
	}
	cl := &claims{}
	_, e = jwt.ParseWithClaims(c.Value, cl, func(t *jwt.Token) (any, error) {
		if t.Method.Alg() != jwt.SigningMethodHS256.Alg() {
			return nil, errors.New("bad algorithm")
		}
		return a.secret, nil
	}, jwt.WithValidMethods([]string{"HS256"}), jwt.WithIssuer("timetracker"), jwt.WithExpirationRequired())
	if e != nil {
		return 0, e
	}
	return strconv.ParseInt(cl.Subject, 10, 64)
}
func (a *app) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		ctx, c := context.WithTimeout(r.Context(), time.Second)
		defer c()
		if a.db.PingContext(ctx) != nil {
			writeError(w, http.StatusServiceUnavailable, "database_unavailable")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"service":"time","status":"up"}`)
	})
	mux.HandleFunc("GET /internal/time-entries", a.internalEntries)
	mux.HandleFunc("POST /internal/timers/stop", a.internalStopTimer)
	mux.HandleFunc("/api/", a.api)
	return mux
}
func (a *app) api(w http.ResponseWriter, r *http.Request) {
	uid, e := a.user(r)
	if e != nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
		csrf, err := r.Cookie("tt_csrf")
		header := r.Header.Get("X-CSRF-Token")
		if err != nil || len(csrf.Value) != len(header) || subtle.ConstantTimeCompare([]byte(csrf.Value), []byte(header)) != 1 {
			writeError(w, http.StatusForbidden, "csrf_validation_failed")
			return
		}
	}
	p := strings.Trim(r.URL.Path, "/")
	parts := strings.Split(p, "/")
	if p == "api/timer" {
		a.timer(w, r, uid)
		return
	}
	if len(parts) >= 3 && parts[1] == "timer" {
		a.timer(w, r, uid)
		return
	}
	if len(parts) >= 4 && parts[1] == "w" {
		ws, er := strconv.ParseInt(parts[2], 10, 64)
		if er != nil || ws < 1 {
			http.Error(w, "invalid workspace", 400)
			return
		}
		role, status := a.member(r, uid, ws)
		if status != http.StatusOK {
			writeError(w, status, "workspace_authorization_unavailable")
			return
		}
		if r.Method != http.MethodGet && role == "viewer" {
			writeError(w, http.StatusForbidden, "workspace_role_cannot_change_time")
			return
		}
		if parts[3] == "time-entries" {
			a.entries(w, r, uid, ws, role, parts[4:])
			return
		}
		if parts[3] == "timer" {
			a.entries(w, r, uid, ws, role, append([]string{"timer"}, parts[4:]...))
			return
		}
		if parts[3] == "tags" && r.Method == http.MethodGet {
			a.tags(w, r, uid, ws)
			return
		}
		if parts[3] == "presence" && r.Method == http.MethodGet {
			a.presence(w, r, ws)
			return
		}
	}
	http.NotFound(w, r)
}
func (a *app) member(r *http.Request, uid, ws int64) (string, int) {
	member, status := a.members.get(r.Context(), uid, ws)
	return member.Role, status
}

func writeError(w http.ResponseWriter, status int, code string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": code})
}
func (a *app) timer(w http.ResponseWriter, r *http.Request, uid int64) {
	switch r.Method {
	case "GET":
		var id, ws int64
		e := a.db.QueryRowContext(r.Context(), "SELECT id,workspace_id FROM time_entries WHERE user_id=? AND end_at IS NULL", uid).Scan(&id, &ws)
		if e == sql.ErrNoRows {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]any{"entry": nil})
			return
		}
		if e != nil {
			writeError(w, http.StatusServiceUnavailable, "timer_unavailable")
			return
		}
		_, status := a.member(r, uid, ws)
		if status != http.StatusOK {
			writeError(w, status, "workspace_authorization_unavailable")
			return
		}
		data, err := readEntryEvent(r.Context(), a.db, id, uid, ws)
		if err != nil {
			writeError(w, http.StatusServiceUnavailable, "timer_unavailable")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"entry": map[string]any{"id": id, "workspaceId": ws, "userId": uid, "userName": data.UserName, "userColor": data.UserColor, "projectId": data.ProjectID, "projectName": data.ProjectName, "projectColor": data.ProjectColor, "clientName": data.ClientName, "taskId": data.TaskID, "taskTitle": data.TaskTitle, "hourlyRateCents": data.HourlyRateCents, "startAt": data.StartAt, "endAt": data.EndAt, "description": data.Description, "durationSeconds": time.Since(data.StartAt).Seconds(), "billable": data.Billable, "tags": data.Tags}})
	case "POST":
		a.stop(w, r, uid)
	default:
		http.Error(w, "method not allowed", 405)
	}
}
func (a *app) entries(w http.ResponseWriter, r *http.Request, uid, ws int64, role string, parts []string) {
	if len(parts) > 0 && parts[0] == "timer" {
		if len(parts) > 1 && parts[1] == "start" && r.Method == "POST" {
			a.start(w, r, uid, ws)
			return
		}
		if len(parts) > 1 && parts[1] == "stop" && r.Method == "POST" {
			a.stop(w, r, uid)
			return
		}
	}
	if len(parts) > 0 {
		if len(parts) != 1 {
			http.NotFound(w, r)
			return
		}
		id, err := strconv.ParseInt(parts[0], 10, 64)
		if err != nil || id < 1 {
			writeError(w, http.StatusBadRequest, "invalid_entry_id")
			return
		}
		switch r.Method {
		case http.MethodPatch:
			a.updateEntry(w, r, uid, ws, id)
		case http.MethodDelete:
			a.deleteEntry(w, r, uid, ws, id)
		default:
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed")
		}
		return
	}
	switch r.Method {
	case "GET":
		query := "SELECT id,workspace_id,user_id,user_name,user_color,project_name,project_color,client_name,task_title,hourly_rate_cents,description,start_at,end_at,project_id,task_id,billable,tags FROM time_entries WHERE workspace_id=?"
		args := []any{ws}
		userID := uid
		requestedUser := r.URL.Query().Get("userId")
		if requestedUser != "" && requestedUser != "me" && requestedUser != "all" {
			parsedUser, err := strconv.ParseInt(requestedUser, 10, 64)
			if err != nil || parsedUser < 1 {
				writeError(w, http.StatusBadRequest, "invalid_user_id")
				return
			}
			if parsedUser != uid && role != "admin" && role != "owner" {
				writeError(w, http.StatusForbidden, "forbidden")
				return
			}
			userID = parsedUser
			query += " AND user_id=?"
			args = append(args, userID)
		} else if requestedUser != "all" || (role != "admin" && role != "owner") {
			query += " AND user_id=?"
			args = append(args, uid)
		}
		if v := r.URL.Query().Get("to"); v != "" {
			t, err := time.Parse(time.RFC3339, v)
			if err != nil {
				writeError(w, http.StatusBadRequest, "to_must_be_rfc3339")
				return
			}
			query += " AND start_at < ?"
			args = append(args, t.UTC())
		}
		if v := r.URL.Query().Get("from"); v != "" {
			t, err := time.Parse(time.RFC3339, v)
			if err != nil {
				writeError(w, http.StatusBadRequest, "from_must_be_rfc3339")
				return
			}
			query += " AND COALESCE(end_at,UTC_TIMESTAMP(6)) > ?"
			args = append(args, t.UTC())
		}
		query += " ORDER BY start_at DESC LIMIT 500"
		rows, e := a.db.QueryContext(r.Context(), query, args...)
		if e != nil {
			writeError(w, http.StatusServiceUnavailable, "entries_unavailable")
			return
		}
		defer rows.Close()
		out := []map[string]any{}
		for rows.Next() {
			var id, wid, usr int64
			var d, tags, userName, userColor string
			var projectName, projectColor, clientName, taskTitle sql.NullString
			var st time.Time
			var en sql.NullTime
			var proj, task, rate sql.NullInt64
			var bill bool
			if rows.Scan(&id, &wid, &usr, &userName, &userColor, &projectName, &projectColor, &clientName, &taskTitle, &rate, &d, &st, &en, &proj, &task, &bill, &tags) != nil {
				writeError(w, http.StatusServiceUnavailable, "entries_unavailable")
				return
			}
			{
				var end any
				stop := time.Now().UTC()
				if en.Valid {
					end = en.Time
					stop = en.Time
				}
				var project, taskID any
				if proj.Valid {
					project = proj.Int64
				}
				if task.Valid {
					taskID = task.Int64
				}
				out = append(out, map[string]any{"id": id, "workspaceId": wid, "userId": usr, "userName": userName, "userColor": userColor, "projectName": nullableString(projectName), "projectColor": nullableString(projectColor), "clientName": nullableString(clientName), "taskTitle": nullableString(taskTitle), "hourlyRateCents": nullableRate(rate), "description": d, "startAt": st, "endAt": end, "durationSeconds": int64(stop.Sub(st).Seconds()), "projectId": project, "taskId": taskID, "billable": bill, "tags": json.RawMessage(tags)})
			}
		}
		if rows.Err() != nil {
			writeError(w, http.StatusServiceUnavailable, "entries_unavailable")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"entries": out})
	case "POST":
		var in struct {
			Description string     `json:"description"`
			ProjectID   *int64     `json:"projectId"`
			TaskID      *int64     `json:"taskId"`
			Billable    bool       `json:"billable"`
			Tags        []string   `json:"tags"`
			StartAt     *time.Time `json:"startAt"`
			EndAt       *time.Time `json:"endAt"`
		}
		if json.NewDecoder(r.Body).Decode(&in) != nil || in.StartAt == nil || in.EndAt == nil || !in.EndAt.After(*in.StartAt) {
			http.Error(w, "invalid time entry", 400)
			return
		}
		if in.Tags == nil {
			in.Tags = []string{}
		}
		if len(in.Description) > 255 || len(in.Tags) > 10 {
			writeError(w, http.StatusBadRequest, "invalid_time_entry")
			return
		}
		metadata, status := a.entryMetadata(r, uid, ws, in.ProjectID, in.TaskID)
		if status != http.StatusOK {
			writeError(w, status, "time_reference_unavailable")
			return
		}
		if metadata.ProjectID != nil {
			in.ProjectID = metadata.ProjectID
		}
		tags, _ := json.Marshal(in.Tags)
		tx, e := a.db.BeginTx(r.Context(), nil)
		if e != nil {
			writeError(w, http.StatusServiceUnavailable, "database_unavailable")
			return
		}
		defer tx.Rollback()
		res, e := tx.ExecContext(r.Context(), "INSERT INTO time_entries(workspace_id,user_id,project_id,task_id,user_name,user_color,project_name,project_color,client_name,task_title,hourly_rate_cents,description,start_at,end_at,billable,tags) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", ws, uid, in.ProjectID, in.TaskID, metadata.UserName, metadata.UserColor, metadata.ProjectName, metadata.ProjectColor, metadata.ClientName, metadata.TaskTitle, metadata.HourlyRateCents, in.Description, *in.StartAt, *in.EndAt, in.Billable, string(tags))
		if e != nil {
			writeError(w, http.StatusServiceUnavailable, "entry_creation_failed")
			return
		}
		id, e := res.LastInsertId()
		if e != nil {
			writeError(w, http.StatusServiceUnavailable, "entry_creation_failed")
			return
		}
		data := entryEvent{EntryID: id, WorkspaceID: ws, UserID: uid, ProjectID: in.ProjectID, TaskID: in.TaskID, UserName: metadata.UserName, UserColor: metadata.UserColor, ProjectName: metadata.ProjectName, ProjectColor: metadata.ProjectColor, ClientName: metadata.ClientName, TaskTitle: metadata.TaskTitle, HourlyRateCents: metadata.HourlyRateCents, Description: in.Description, Billable: in.Billable, Tags: in.Tags, Minutes: int(in.EndAt.Sub(*in.StartAt).Minutes()), StartAt: in.StartAt.UTC(), EndAt: in.EndAt}
		if _, e = recordOutbox(r.Context(), tx, "time_entry.created", r.Header.Get("X-Request-ID"), data, time.Now()); e != nil {
			writeError(w, http.StatusServiceUnavailable, "event_record_failed")
			return
		}
		if e = tx.Commit(); e != nil {
			writeError(w, http.StatusServiceUnavailable, "entry_commit_failed")
			return
		}
		w.WriteHeader(201)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"id": id, "workspaceId": ws, "userId": uid, "userName": metadata.UserName, "userColor": metadata.UserColor, "projectName": metadata.ProjectName, "projectColor": metadata.ProjectColor, "clientName": metadata.ClientName, "taskTitle": metadata.TaskTitle, "hourlyRateCents": metadata.HourlyRateCents, "description": in.Description, "startAt": in.StartAt, "endAt": in.EndAt, "projectId": in.ProjectID, "taskId": in.TaskID, "billable": in.Billable, "tags": in.Tags})
	default:
		http.Error(w, "method not allowed", 405)
	}
}
func (a *app) tags(w http.ResponseWriter, r *http.Request, uid, ws int64) {
	rows, err := a.db.QueryContext(r.Context(), "SELECT tags FROM time_entries WHERE workspace_id=?", ws)
	if err != nil {
		http.Error(w, "tags unavailable", 503)
		return
	}
	defer rows.Close()
	set := map[string]struct{}{}
	for rows.Next() {
		var raw string
		if rows.Scan(&raw) != nil {
			continue
		}
		var values []string
		if json.Unmarshal([]byte(raw), &values) == nil {
			for _, value := range values {
				value = strings.TrimSpace(value)
				if value != "" {
					set[value] = struct{}{}
				}
			}
		}
	}
	out := make([]string, 0, len(set))
	for value := range set {
		out = append(out, value)
	}
	sort.Strings(out)
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"tags": out})
}

func (a *app) start(w http.ResponseWriter, r *http.Request, uid, ws int64) {
	var in struct {
		Description string   `json:"description"`
		ProjectID   *int64   `json:"projectId"`
		TaskID      *int64   `json:"taskId"`
		Billable    bool     `json:"billable"`
		Tags        []string `json:"tags"`
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if in.Tags == nil {
		in.Tags = []string{}
	}
	if len(in.Description) > 255 || len(in.Tags) > 10 {
		writeError(w, http.StatusBadRequest, "invalid_time_entry")
		return
	}
	metadata, status := a.entryMetadata(r, uid, ws, in.ProjectID, in.TaskID)
	if status != http.StatusOK {
		writeError(w, status, "time_reference_unavailable")
		return
	}
	if metadata.ProjectID != nil {
		in.ProjectID = metadata.ProjectID
	}
	tags, _ := json.Marshal(in.Tags)
	tx, e := a.db.BeginTx(r.Context(), nil)
	if e != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable")
		return
	}
	defer tx.Rollback()
	now := time.Now().UTC().Truncate(time.Second)
	if e = closeRunningTimer(r.Context(), tx, uid, now, r.Header.Get("X-Request-ID")); e != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_update_failed")
		return
	}
	res, e := tx.Exec("INSERT INTO time_entries(workspace_id,user_id,project_id,task_id,user_name,user_color,project_name,project_color,client_name,task_title,hourly_rate_cents,description,start_at,billable,tags) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", ws, uid, in.ProjectID, in.TaskID, metadata.UserName, metadata.UserColor, metadata.ProjectName, metadata.ProjectColor, metadata.ClientName, metadata.TaskTitle, metadata.HourlyRateCents, in.Description, now, in.Billable, string(tags))
	if e != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_create_failed")
		return
	}
	id, e := res.LastInsertId()
	if e != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_create_failed")
		return
	}
	data := entryEvent{EntryID: id, WorkspaceID: ws, UserID: uid, ProjectID: in.ProjectID, TaskID: in.TaskID, UserName: metadata.UserName, UserColor: metadata.UserColor, ProjectName: metadata.ProjectName, ProjectColor: metadata.ProjectColor, ClientName: metadata.ClientName, TaskTitle: metadata.TaskTitle, HourlyRateCents: metadata.HourlyRateCents, Description: in.Description, Billable: in.Billable, Tags: in.Tags, StartAt: now}
	if _, e = recordOutbox(r.Context(), tx, "time_entry.created", r.Header.Get("X-Request-ID"), data, now); e != nil {
		writeError(w, http.StatusServiceUnavailable, "event_record_failed")
		return
	}
	if tx.Commit() != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_commit_failed")
		return
	}
	w.WriteHeader(201)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"id": id, "workspaceId": ws, "userId": uid, "userName": metadata.UserName, "userColor": metadata.UserColor, "projectName": metadata.ProjectName, "projectColor": metadata.ProjectColor, "clientName": metadata.ClientName, "taskTitle": metadata.TaskTitle, "hourlyRateCents": metadata.HourlyRateCents, "description": in.Description, "startAt": now, "endAt": nil, "projectId": in.ProjectID, "taskId": in.TaskID, "billable": in.Billable, "tags": in.Tags})
}
func (a *app) stop(w http.ResponseWriter, r *http.Request, uid int64) {
	now := time.Now().UTC().Truncate(time.Second)
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable")
		return
	}
	defer tx.Rollback()
	var id, ws int64
	err = tx.QueryRowContext(r.Context(), "SELECT id,workspace_id FROM time_entries WHERE user_id=? AND end_at IS NULL FOR UPDATE", uid).Scan(&id, &ws)
	if errors.Is(err, sql.ErrNoRows) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"entry": nil})
		return
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_lookup_failed")
		return
	}
	if _, status := a.members.get(r.Context(), uid, ws); status != http.StatusOK {
		writeError(w, status, "workspace_authorization_unavailable")
		return
	}
	data, err := readEntryEvent(r.Context(), tx, id, uid, ws)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_lookup_failed")
		return
	}
	if !now.After(data.StartAt) {
		now = data.StartAt.Add(time.Second)
	}
	if _, err = tx.ExecContext(r.Context(), "UPDATE time_entries SET end_at=? WHERE id=? AND user_id=? AND end_at IS NULL", now, id, uid); err != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_stop_failed")
		return
	}
	data.EndAt = &now
	data.Minutes = int(now.Sub(data.StartAt).Minutes())
	if _, err = recordOutbox(r.Context(), tx, "timer.stopped", r.Header.Get("X-Request-ID"), data, now); err != nil {
		writeError(w, http.StatusServiceUnavailable, "event_record_failed")
		return
	}
	if err = tx.Commit(); err != nil {
		writeError(w, http.StatusServiceUnavailable, "timer_commit_failed")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"entry": map[string]any{"id": id, "workspaceId": ws, "userId": uid, "userName": data.UserName, "userColor": data.UserColor, "projectId": data.ProjectID, "projectName": data.ProjectName, "projectColor": data.ProjectColor, "clientName": data.ClientName, "taskId": data.TaskID, "taskTitle": data.TaskTitle, "hourlyRateCents": data.HourlyRateCents, "description": data.Description, "startAt": data.StartAt, "endAt": now, "durationSeconds": int64(now.Sub(data.StartAt).Seconds()), "billable": data.Billable, "tags": data.Tags}})
}
func main() {
	dsn := env("TIME_DB_DSN", "")
	db, e := sql.Open("mysql", dsn)
	if e != nil {
		log.Fatal(e)
	}
	db.SetMaxOpenConns(10)
	ctx, c := context.WithTimeout(context.Background(), 15*time.Second)
	defer c()
	if e = db.PingContext(ctx); e != nil {
		log.Fatal(e)
	}
	migrationDir := "/app/migrations"
	if _, e = os.Stat(migrationDir); e != nil {
		migrationDir = "migrations"
	}
	migrations, e := os.ReadDir(migrationDir)
	if e != nil {
		log.Fatal(e)
	}
	for _, migration := range migrations {
		if migration.IsDir() || !strings.HasSuffix(migration.Name(), ".sql") {
			continue
		}
		schema, err := os.ReadFile(migrationDir + "/" + migration.Name())
		if err != nil {
			log.Fatal(err)
		}
		if _, err = db.Exec(string(schema)); err != nil {
			log.Fatal(err)
		}
	}
	a := &app{db: db, secret: []byte(env("JWT_SECRET", "")), members: newMembershipCache(membershipTTL(), fetchMembership, time.Now)}
	if len(a.secret) < 32 {
		log.Fatal("JWT_SECRET must be at least 32 chars")
	}
	go runOutboxRelay(context.Background(), sqlOutboxStore{db: db}, &rabbitPublisher{url: env("AMQP_URL", "amqp://guest:guest@rabbitmq:5672/")})
	log.Fatal(http.ListenAndServe(":"+env("PORT", "8081"), a.handler()))
}
