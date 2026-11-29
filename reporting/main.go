package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	_ "github.com/go-sql-driver/mysql"
	amqp "github.com/rabbitmq/amqp091-go"
)

const exchange = "timetracker.events"

type event struct {
	EventID    string    `json:"event_id"`
	EventType  string    `json:"event_type"`
	OccurredAt time.Time `json:"occurred_at"`
	RequestID  string    `json:"request_id"`
	Data       eventData `json:"data"`
}

type eventData struct {
	EntryID     int64      `json:"entryId"`
	WorkspaceID int64      `json:"workspaceId"`
	UserID      int64      `json:"userId"`
	ProjectID   *int64     `json:"projectId"`
	TaskID      *int64     `json:"taskId"`
	Description string     `json:"description"`
	Billable    bool       `json:"billable"`
	Tags        []string   `json:"tags"`
	Minutes     int        `json:"minutes"`
	StartAt     time.Time  `json:"startAt"`
	EndAt       *time.Time `json:"endAt"`
}

type reportTransaction interface {
	Exec(string, ...any) (sql.Result, error)
	Commit() error
	Rollback() error
}

func persistReportEvent(tx reportTransaction, routingKey string, e event) error {
	result, err := tx.Exec(`INSERT IGNORE INTO report_events (event_id,event_type,entry_id,workspace_id,user_id,project_id,minutes,started_at,ended_at) VALUES (?,?,?,?,?,?,?,?,?)`, e.EventID, routingKey, e.Data.EntryID, e.Data.WorkspaceID, e.Data.UserID, e.Data.ProjectID, e.Data.Minutes, e.Data.StartAt.UTC(), e.Data.EndAt)
	if err != nil {
		return err
	}
	inserted, err := result.RowsAffected()
	if err != nil || inserted == 0 {
		return err
	}
	if routingKey == "time_entry.deleted" {
		_, err = tx.Exec(`UPDATE time_entry_projection SET deleted=1 WHERE entry_id=?`, e.Data.EntryID)
		return err
	}
	_, err = tx.Exec(`INSERT INTO time_entry_projection(entry_id,workspace_id,user_id,project_id,minutes,started_at,ended_at,deleted) VALUES(?,?,?,?,?,?,?,0) ON DUPLICATE KEY UPDATE workspace_id=VALUES(workspace_id),user_id=VALUES(user_id),project_id=VALUES(project_id),minutes=VALUES(minutes),started_at=VALUES(started_at),ended_at=VALUES(ended_at),deleted=0`, e.Data.EntryID, e.Data.WorkspaceID, e.Data.UserID, e.Data.ProjectID, e.Data.Minutes, e.Data.StartAt.UTC(), e.Data.EndAt)
	return err
}

type app struct{ db *sql.DB }

func env(k, fallback string) string {
	if value := os.Getenv(k); value != "" {
		return value
	}
	return fallback
}

func main() {
	db, err := sql.Open("mysql", env("DB_DSN", ""))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	err = db.PingContext(ctx)
	cancel()
	if err != nil {
		log.Fatal("database unavailable: ", err)
	}
	migrationDir := "/app/migrations"
	if _, err := os.Stat(migrationDir); err != nil {
		migrationDir = "migrations"
	}
	migrations, err := os.ReadDir(migrationDir)
	if err != nil {
		log.Fatal("read report migrations: ", err)
	}
	for _, migration := range migrations {
		if migration.IsDir() || !strings.HasSuffix(migration.Name(), ".sql") {
			continue
		}
		schema, err := os.ReadFile(migrationDir + "/" + migration.Name())
		if err != nil {
			log.Fatal("read report migration: ", err)
		}
		if _, err := db.Exec(string(schema)); err != nil {
			log.Fatal("apply report migration: ", err)
		}
	}

	service := &app{db: db}
	go service.consumeLoop(env("AMQP_URL", "amqp://guest:guest@rabbitmq:5672/"))
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"service": "reporting", "status": "up"})
	})
	mux.HandleFunc("GET /api/reports/summary", service.summary)
	server := &http.Server{Addr: ":" + env("PORT", "9200"), Handler: mux, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 10 * time.Second}
	log.Printf("reporting service listening on %s", server.Addr)
	log.Fatal(server.ListenAndServe())
}

func (s *app) consumeLoop(url string) {
	for {
		if err := s.consume(url); err != nil {
			log.Printf("reporting consumer: %v; reconnecting in 5s", err)
		}
		time.Sleep(5 * time.Second)
	}
}

func (s *app) consume(url string) error {
	return s.consumeQueue(url, "reporting", nil)
}

func (s *app) consumeQueue(url, queueName string, ready chan<- struct{}) error {
	conn, err := amqp.Dial(url)
	if err != nil {
		return err
	}
	defer conn.Close()
	ch, err := conn.Channel()
	if err != nil {
		return err
	}
	defer ch.Close()
	if err := ch.ExchangeDeclare(exchange, "topic", true, false, false, false, nil); err != nil {
		return err
	}
	q, err := ch.QueueDeclare(queueName, true, false, false, false, amqp.Table{"x-dead-letter-exchange": exchange + ".dlx", "x-dead-letter-routing-key": queueName})
	if err != nil {
		return err
	}
	for _, key := range []string{"time_entry.created", "timer.stopped", "time_entry.deleted"} {
		if err := ch.QueueBind(q.Name, key, exchange, false, nil); err != nil {
			return err
		}
	}
	if err := ch.Qos(20, 0, false); err != nil {
		return err
	}
	messages, err := ch.Consume(q.Name, "", false, false, false, false, nil)
	if err != nil {
		return err
	}
	if ready != nil {
		close(ready)
	}
	log.Printf("reporting consumer connected; queue=%s", q.Name)
	for delivery := range messages {
		var e event
		if err := json.Unmarshal(delivery.Body, &e); err != nil || e.EventID == "" || e.Data.EntryID <= 0 || e.Data.WorkspaceID <= 0 || e.Data.Minutes < 0 || e.EventType != delivery.RoutingKey {
			log.Printf("rejecting invalid %s event", delivery.RoutingKey)
			_ = delivery.Nack(false, false)
			continue
		}
		if !validReportEvent(e) {
			_ = delivery.Nack(false, false)
			continue
		}
		tx, err := s.db.BeginTx(context.Background(), nil)
		if err != nil {
			log.Printf("begin store %s event %s: %v", delivery.RoutingKey, e.EventID, err)
			_ = delivery.Nack(false, true)
			continue
		}
		err = persistReportEvent(tx, delivery.RoutingKey, e)
		if err == nil {
			err = tx.Commit()
		} else {
			_ = tx.Rollback()
		}
		if err != nil {
			log.Printf("store %s event %s: %v", delivery.RoutingKey, e.EventID, err)
			_ = delivery.Nack(false, true)
			continue
		}
		_ = delivery.Ack(false)
		log.Printf("stored %s event=%s entry=%d", delivery.RoutingKey, e.EventID, e.Data.EntryID)
	}
	return errors.New("RabbitMQ delivery channel closed")
}

func (s *app) summary(w http.ResponseWriter, r *http.Request) {
	workspaceID, err := strconv.ParseInt(r.URL.Query().Get("workspaceId"), 10, 64)
	if err != nil || workspaceID <= 0 {
		http.Error(w, "workspaceId must be a positive integer", http.StatusBadRequest)
		return
	}
	from, to, err := rangeQuery(r)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	userID := int64(0)
	if value := r.URL.Query().Get("userId"); value != "" {
		userID, err = strconv.ParseInt(value, 10, 64)
		if err != nil || userID <= 0 {
			http.Error(w, "userId must be a positive integer", http.StatusBadRequest)
			return
		}
	}
	query := `SELECT COALESCE(project_id,0),SUM(minutes),COUNT(*) FROM time_entry_projection WHERE deleted=0 AND ended_at IS NOT NULL AND workspace_id=? AND started_at>=? AND started_at<?`
	args := []any{workspaceID, from, to}
	if userID > 0 {
		query += ` AND user_id=?`
		args = append(args, userID)
	}
	query += ` GROUP BY project_id ORDER BY SUM(minutes) DESC`
	rows, err := s.db.Query(query, args...)
	if err != nil {
		http.Error(w, "report query unavailable", http.StatusServiceUnavailable)
		return
	}
	defer rows.Close()
	items := make([]map[string]any, 0)
	total, entries := 0, 0
	for rows.Next() {
		var projectID int64
		var minutes, count int
		if err := rows.Scan(&projectID, &minutes, &count); err != nil {
			http.Error(w, "report query failed", http.StatusInternalServerError)
			return
		}
		total += minutes
		entries += count
		items = append(items, map[string]any{"projectId": projectID, "minutes": minutes, "entries": count})
	}
	if err := rows.Err(); err != nil {
		http.Error(w, "report query failed", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"workspaceId": workspaceID, "from": from, "to": to, "totalMinutes": total, "entryCount": entries, "byProject": items, "source": "rabbitmq_projection"})
}

func validReportEvent(e event) bool {
	switch e.EventType {
	case "time_entry.created":
		return e.Data.EndAt == nil || e.Data.EndAt.After(e.Data.StartAt)
	case "timer.stopped":
		return e.Data.EndAt != nil && e.Data.EndAt.After(e.Data.StartAt)
	case "time_entry.deleted":
		return true
	default:
		return false
	}
}

func rangeQuery(r *http.Request) (time.Time, time.Time, error) {
	from := time.Now().UTC().AddDate(0, 0, -7)
	to := time.Now().UTC().Add(time.Second)
	var err error
	if v := r.URL.Query().Get("from"); v != "" {
		from, err = time.Parse(time.RFC3339Nano, v)
		if err != nil {
			return time.Time{}, time.Time{}, fmt.Errorf("from must be RFC3339")
		}
	}
	if v := r.URL.Query().Get("to"); v != "" {
		to, err = time.Parse(time.RFC3339Nano, v)
		if err != nil {
			return time.Time{}, time.Time{}, fmt.Errorf("to must be RFC3339")
		}
	}
	if !to.After(from) {
		return time.Time{}, time.Time{}, fmt.Errorf("to must be later than from")
	}
	return from.UTC(), to.UTC(), nil
}
