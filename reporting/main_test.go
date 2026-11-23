package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	_ "github.com/go-sql-driver/mysql"
	amqp "github.com/rabbitmq/amqp091-go"
)

func TestRangeQueryParsesExplicitUTCWindow(t *testing.T) {
	req := httptest.NewRequest("GET", "/api/reports/summary?from=2026-11-01T00:00:00Z&to=2026-11-08T00:00:00Z", nil)
	from, to, err := rangeQuery(req)
	if err != nil {
		t.Fatal(err)
	}
	if got := to.Sub(from); got != 7*24*time.Hour {
		t.Fatalf("range duration = %s, want 168h", got)
	}
}

func TestRabbitMQEventProjectsIntoReportingDatabase(t *testing.T) {
	dsn, broker := os.Getenv("TEST_REPORTING_DSN"), os.Getenv("TEST_AMQP_URL")
	if dsn == "" || broker == "" {
		t.Skip("set TEST_REPORTING_DSN and TEST_AMQP_URL to run the reporting integration test")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := db.Ping(); err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS report_events (
		id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
		event_type VARCHAR(80) NOT NULL, entry_id BIGINT NOT NULL, workspace_id BIGINT NOT NULL,
		user_id BIGINT NOT NULL, project_id BIGINT NULL, minutes INT NOT NULL,
		started_at DATETIME(6) NOT NULL, ended_at DATETIME(6) NOT NULL,
		received_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
		UNIQUE KEY uq_report_event (event_type, entry_id),
		KEY idx_report_workspace_project (workspace_id, project_id),
		KEY idx_report_workspace_date (workspace_id, started_at)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
	if err != nil {
		t.Fatal(err)
	}

	entryID := time.Now().UnixNano()
	queue := fmt.Sprintf("reporting-test-%d", entryID)
	ready := make(chan struct{})
	go func() { _ = (&app{db: db}).consumeQueue(broker, queue, ready) }()
	select {
	case <-ready:
	case <-time.After(10 * time.Second):
		t.Fatal("reporting consumer did not connect")
	}

	conn, err := amqp.Dial(broker)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	ch, err := conn.Channel()
	if err != nil {
		t.Fatal(err)
	}
	defer ch.Close()
	defer func() { _, _ = ch.QueueDelete(queue, false, false, false) }()
	if err := ch.ExchangeDeclare(exchange, "topic", true, false, false, false, nil); err != nil {
		t.Fatal(err)
	}
	projectID := int64(77)
	message, err := json.Marshal(event{EntryID: entryID, WorkspaceID: entryID + 1, UserID: entryID + 2, ProjectID: &projectID, Minutes: 42, StartAt: time.Now().UTC().Add(-time.Hour), EndAt: time.Now().UTC()})
	if err != nil {
		t.Fatal(err)
	}
	if err := ch.Publish(exchange, "time_entry.created", false, false, amqp.Publishing{ContentType: "application/json", Body: message}); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		var count int
		if err := db.QueryRow(`SELECT COUNT(*) FROM report_events WHERE event_type=? AND entry_id=?`, "time_entry.created", entryID).Scan(&count); err == nil && count == 1 {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("event was not stored by the Reporting Service")
}

func TestRangeQueryRejectsInvalidAndReversedWindows(t *testing.T) {
	for _, query := range []string{
		"?from=not-a-date&to=2026-11-08T00:00:00Z",
		"?from=2026-11-08T00:00:00Z&to=2026-11-01T00:00:00Z",
	} {
		req := httptest.NewRequest("GET", "/api/reports/summary"+query, nil)
		if _, _, err := rangeQuery(req); err == nil {
			t.Errorf("rangeQuery(%s) succeeded; want validation error", query)
		}
	}
}
