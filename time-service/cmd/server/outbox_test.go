package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"testing"
	"time"
)

type fakeResult struct{}

func (fakeResult) LastInsertId() (int64, error) { return 1, nil }
func (fakeResult) RowsAffected() (int64, error) { return 1, nil }

type fakeOutboxExecutor struct {
	query string
	args  []any
}

func (f *fakeOutboxExecutor) ExecContext(_ context.Context, query string, args ...any) (sql.Result, error) {
	f.query, f.args = query, args
	return fakeResult{}, nil
}

func TestRecordOutboxWritesStableEnvelopeThroughEntryTransaction(t *testing.T) {
	tx := &fakeOutboxExecutor{}
	data := entryEvent{EntryID: 11, WorkspaceID: 4, UserID: 7, Minutes: 9, StartAt: time.Now().UTC()}
	id, err := recordOutbox(context.Background(), tx, "timer.stopped", "request-1", data, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if tx.query != "INSERT INTO outbox_events(event_id,routing_key,payload) VALUES(?,?,?)" || len(tx.args) != 3 {
		t.Fatalf("outbox insert = %q %#v", tx.query, tx.args)
	}
	if tx.args[0] != id || tx.args[1] != "timer.stopped" {
		t.Fatalf("outbox key/route = %#v %#v", tx.args[0], tx.args[1])
	}
	var envelope eventEnvelope
	if err := json.Unmarshal([]byte(tx.args[2].(string)), &envelope); err != nil {
		t.Fatal(err)
	}
	if envelope.EventID != id || envelope.EventType != "timer.stopped" || envelope.Data.EntryID != data.EntryID || envelope.RequestID != "request-1" {
		t.Fatalf("unexpected event envelope: %+v", envelope)
	}
}

type fakeOutboxStore struct {
	rows []outboxRow
	sent []string
}

func (s *fakeOutboxStore) pending(_ context.Context, _ int) ([]outboxRow, error) {
	return append([]outboxRow(nil), s.rows...), nil
}

func (s *fakeOutboxStore) markSent(_ context.Context, id string, _ time.Time) error {
	s.sent = append(s.sent, id)
	return nil
}

type fakePublisher struct {
	err   error
	tries int
	ids   []string
}

func (p *fakePublisher) Publish(_ context.Context, _ string, body []byte) error {
	p.tries++
	var event eventEnvelope
	if err := json.Unmarshal(body, &event); err != nil {
		return err
	}
	p.ids = append(p.ids, event.EventID)
	if p.err != nil {
		return p.err
	}
	return nil
}

func TestRelayMarksSentOnlyAfterConfirmedPublishAndRetriesSameEvent(t *testing.T) {
	store := &fakeOutboxStore{rows: []outboxRow{{eventID: "event-1", routingKey: "timer.stopped", payload: []byte(`{"event_id":"event-1"}`)}}}
	publisher := &fakePublisher{err: errors.New("broker down")}
	now := time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC)
	if err := relayBatch(context.Background(), store, publisher, func() time.Time { return now }); err == nil {
		t.Fatal("relay should return the publish failure")
	}
	if len(store.sent) != 0 {
		t.Fatalf("marked sent before confirmation: %v", store.sent)
	}
	publisher.err = nil
	if err := relayBatch(context.Background(), store, publisher, func() time.Time { return now }); err != nil {
		t.Fatal(err)
	}
	if len(store.sent) != 1 || store.sent[0] != "event-1" {
		t.Fatalf("sent ids = %v", store.sent)
	}
	if len(publisher.ids) != 2 || publisher.ids[0] != publisher.ids[1] {
		t.Fatalf("retry event ids = %v", publisher.ids)
	}
}

type fakeBatchOutboxStore struct {
	rows       []outboxRow
	markedRows []outboxRow
}

func (s *fakeBatchOutboxStore) pending(context.Context, int) ([]outboxRow, error) {
	return append([]outboxRow(nil), s.rows...), nil
}

func (s *fakeBatchOutboxStore) markSent(context.Context, string, time.Time) error {
	return errors.New("batch path should mark rows with one batch operation")
}

func (s *fakeBatchOutboxStore) markBatchSent(_ context.Context, rows []outboxRow, _ time.Time) error {
	s.markedRows = append([]outboxRow(nil), rows...)
	return nil
}

type fakeBatchPublisher struct {
	err  error
	rows []outboxRow
}

func (p *fakeBatchPublisher) Publish(_ context.Context, _ string, _ []byte) error {
	return errors.New("batch publisher should be used")
}

func (p *fakeBatchPublisher) PublishBatch(_ context.Context, rows []outboxRow) error {
	p.rows = append([]outboxRow(nil), rows...)
	return p.err
}

func TestRelayBatchMarksRowsOnlyAfterBatchConfirmation(t *testing.T) {
	rows := []outboxRow{
		{eventID: "event-1", routingKey: "time_entry.created", payload: []byte(`{"event_id":"event-1"}`)},
		{eventID: "event-2", routingKey: "timer.stopped", payload: []byte(`{"event_id":"event-2"}`)},
	}
	store := &fakeBatchOutboxStore{rows: rows}
	publisher := &fakeBatchPublisher{err: errors.New("broker did not confirm the batch")}
	now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	if err := relayBatch(context.Background(), store, publisher, func() time.Time { return now }); err == nil {
		t.Fatal("relay should return the batch publish failure")
	}
	if len(store.markedRows) != 0 {
		t.Fatalf("marked rows before batch confirmation: %v", store.markedRows)
	}

	publisher.err = nil
	if err := relayBatch(context.Background(), store, publisher, func() time.Time { return now }); err != nil {
		t.Fatal(err)
	}
	if len(publisher.rows) != len(rows) || len(store.markedRows) != len(rows) {
		t.Fatalf("published %d rows and marked %d; want %d each", len(publisher.rows), len(store.markedRows), len(rows))
	}
	for i, row := range rows {
		if publisher.rows[i].eventID != row.eventID || store.markedRows[i].eventID != row.eventID {
			t.Fatalf("batch row %d was reordered or changed: published=%q marked=%q want=%q", i, publisher.rows[i].eventID, store.markedRows[i].eventID, row.eventID)
		}
	}
}
