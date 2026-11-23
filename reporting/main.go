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
	"time"

	_ "github.com/go-sql-driver/mysql"
	amqp "github.com/rabbitmq/amqp091-go"
)

const exchange = "timetracker.events"

type event struct {
	EntryID     int64     `json:"entryId"`
	WorkspaceID int64     `json:"workspaceId"`
	UserID      int64     `json:"userId"`
	ProjectID   *int64    `json:"projectId"`
	Minutes     int       `json:"minutes"`
	StartAt     time.Time `json:"startAt"`
	EndAt       time.Time `json:"endAt"`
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
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS report_events (
		id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
		event_type VARCHAR(80) NOT NULL,
		entry_id BIGINT NOT NULL,
		workspace_id BIGINT NOT NULL,
		user_id BIGINT NOT NULL,
		project_id BIGINT NULL,
		minutes INT NOT NULL,
		started_at DATETIME(6) NOT NULL,
		ended_at DATETIME(6) NOT NULL,
		received_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
		UNIQUE KEY uq_report_event (event_type, entry_id),
		KEY idx_report_workspace_project (workspace_id, project_id),
		KEY idx_report_workspace_date (workspace_id, started_at)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`); err != nil {
		log.Fatal("create report schema: ", err)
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
	q, err := ch.QueueDeclare(queueName, true, false, false, false, nil)
	if err != nil {
		return err
	}
	for _, key := range []string{"time_entry.created", "timer.stopped"} {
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
		if err := json.Unmarshal(delivery.Body, &e); err != nil || e.EntryID <= 0 || e.WorkspaceID <= 0 || e.Minutes < 0 {
			log.Printf("rejecting invalid %s event", delivery.RoutingKey)
			_ = delivery.Nack(false, false)
			continue
		}
		_, err := s.db.Exec(`INSERT IGNORE INTO report_events (event_type,entry_id,workspace_id,user_id,project_id,minutes,started_at,ended_at) VALUES (?,?,?,?,?,?,?,?)`, delivery.RoutingKey, e.EntryID, e.WorkspaceID, e.UserID, e.ProjectID, e.Minutes, e.StartAt.UTC(), e.EndAt.UTC())
		if err != nil {
			log.Printf("store %s entry %d: %v", delivery.RoutingKey, e.EntryID, err)
			_ = delivery.Nack(false, true)
			continue
		}
		_ = delivery.Ack(false)
		log.Printf("stored %s entry=%d", delivery.RoutingKey, e.EntryID)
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
	query := `SELECT COALESCE(project_id,0),SUM(minutes),COUNT(*) FROM report_events WHERE workspace_id=? AND started_at>=? AND started_at<?`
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
