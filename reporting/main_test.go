package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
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
	schema, err := os.ReadFile("migrations/001_report_events.sql")
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(string(schema))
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
	endAt := time.Now().UTC()
	message, err := json.Marshal(event{EventID: fmt.Sprintf("test-%d", entryID), EventType: "time_entry.created", Data: eventData{EntryID: entryID, WorkspaceID: entryID + 1, UserID: entryID + 2, ProjectID: &projectID, Minutes: 42, StartAt: endAt.Add(-time.Hour), EndAt: &endAt}})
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

func TestValidReportEventRequiresCompletedStopAndRecognizedType(t *testing.T) {
	start := time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC)
	end := start.Add(time.Minute)
	if validReportEvent(event{EventType: "timer.stopped", Data: eventData{StartAt: start}}) {
		t.Fatal("timer stop without end time accepted")
	}
	if !validReportEvent(event{EventType: "timer.stopped", Data: eventData{StartAt: start, EndAt: &end}}) {
		t.Fatal("valid timer stop rejected")
	}
	if validReportEvent(event{EventType: "unexpected", Data: eventData{StartAt: start, EndAt: &end}}) {
		t.Fatal("unknown event accepted")
	}
}

type fakeReportResult int64

func (r fakeReportResult) LastInsertId() (int64, error) { return 1, nil }
func (r fakeReportResult) RowsAffected() (int64, error) { return int64(r), nil }

type fakeReportTransaction struct {
	seenIDs          map[string]bool
	eventInserts     int
	projectionWrites int
}

func (tx *fakeReportTransaction) Exec(query string, args ...any) (sql.Result, error) {
	if strings.HasPrefix(query, "INSERT IGNORE INTO report_events") {
		tx.eventInserts++
		id := args[0].(string)
		if tx.seenIDs[id] {
			return fakeReportResult(0), nil
		}
		tx.seenIDs[id] = true
		return fakeReportResult(1), nil
	}
	tx.projectionWrites++
	return fakeReportResult(1), nil
}

func (*fakeReportTransaction) Commit() error   { return nil }
func (*fakeReportTransaction) Rollback() error { return nil }

func TestReportingProjectionDeduplicatesEventID(t *testing.T) {
	tx := &fakeReportTransaction{seenIDs: map[string]bool{}}
	e := event{EventID: "stable-event-id", EventType: "timer.stopped", Data: eventData{EntryID: 9, WorkspaceID: 2, UserID: 3, Minutes: 5, StartAt: time.Now().UTC()}}
	for i := 0; i < 2; i++ {
		if err := persistReportEvent(tx, e.EventType, e); err != nil {
			t.Fatal(err)
		}
	}
	if tx.eventInserts != 2 || tx.projectionWrites != 1 {
		t.Fatalf("event inserts=%d projection writes=%d, want 2 insert attempts and one projection write", tx.eventInserts, tx.projectionWrites)
	}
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
