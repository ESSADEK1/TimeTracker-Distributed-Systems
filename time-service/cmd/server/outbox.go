package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
)

type outboxExecutor interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}

type entryEvent struct {
	EntryID         int64      `json:"entryId"`
	WorkspaceID     int64      `json:"workspaceId"`
	UserID          int64      `json:"userId"`
	ProjectID       *int64     `json:"projectId"`
	TaskID          *int64     `json:"taskId"`
	UserName        string     `json:"userName"`
	UserColor       string     `json:"userColor"`
	ProjectName     *string    `json:"projectName"`
	ProjectColor    *string    `json:"projectColor"`
	ClientName      *string    `json:"clientName"`
	TaskTitle       *string    `json:"taskTitle"`
	HourlyRateCents *int       `json:"hourlyRateCents"`
	Description     string     `json:"description"`
	Billable        bool       `json:"billable"`
	Tags            []string   `json:"tags"`
	Minutes         int        `json:"minutes"`
	StartAt         time.Time  `json:"startAt"`
	EndAt           *time.Time `json:"endAt"`
}

type entryMetadata struct {
	ProjectID       *int64  `json:"projectId"`
	UserName        string  `json:"userName"`
	UserColor       string  `json:"userColor"`
	ProjectName     *string `json:"projectName"`
	ProjectColor    *string `json:"projectColor"`
	ClientName      *string `json:"clientName"`
	TaskTitle       *string `json:"taskTitle"`
	HourlyRateCents *int    `json:"hourlyRateCents"`
}

type eventEnvelope struct {
	EventID   string     `json:"event_id"`
	EventType string     `json:"event_type"`
	Occurred  time.Time  `json:"occurred_at"`
	RequestID string     `json:"request_id,omitempty"`
	Data      entryEvent `json:"data"`
}

const eventExchange = "timetracker.events"

func newEventID() (string, error) {
	value := make([]byte, 16)
	if _, err := rand.Read(value); err != nil {
		return "", err
	}
	value[6] = (value[6] & 0x0f) | 0x40
	value[8] = (value[8] & 0x3f) | 0x80
	encoded := hex.EncodeToString(value)
	return fmt.Sprintf("%s-%s-%s-%s-%s", encoded[:8], encoded[8:12], encoded[12:16], encoded[16:20], encoded[20:]), nil
}

func recordOutbox(ctx context.Context, tx outboxExecutor, routingKey, requestID string, data entryEvent, occurred time.Time) (string, error) {
	id, err := newEventID()
	if err != nil {
		return "", err
	}
	payload, err := json.Marshal(eventEnvelope{EventID: id, EventType: routingKey, Occurred: occurred.UTC(), RequestID: requestID, Data: data})
	if err != nil {
		return "", err
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO outbox_events(event_id,routing_key,payload) VALUES(?,?,?)", id, routingKey, string(payload))
	return id, err
}

type outboxRow struct {
	eventID    string
	routingKey string
	payload    []byte
}

type outboxStore interface {
	pending(context.Context, int) ([]outboxRow, error)
	markSent(context.Context, string, time.Time) error
}

type sqlOutboxStore struct{ db *sql.DB }

func (s sqlOutboxStore) pending(ctx context.Context, limit int) ([]outboxRow, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT event_id,routing_key,payload FROM outbox_events WHERE sent_at IS NULL ORDER BY created_at,outbox_id LIMIT ?", limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []outboxRow
	for rows.Next() {
		var row outboxRow
		if err := rows.Scan(&row.eventID, &row.routingKey, &row.payload); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func (s sqlOutboxStore) markSent(ctx context.Context, eventID string, sentAt time.Time) error {
	_, err := s.db.ExecContext(ctx, "UPDATE outbox_events SET sent_at=? WHERE event_id=? AND sent_at IS NULL", sentAt.UTC(), eventID)
	return err
}

func (s sqlOutboxStore) markBatchSent(ctx context.Context, rows []outboxRow, sentAt time.Time) error {
	if len(rows) == 0 {
		return nil
	}
	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(rows)), ",")
	args := make([]any, 0, len(rows)+1)
	args = append(args, sentAt.UTC())
	for _, row := range rows {
		args = append(args, row.eventID)
	}
	_, err := s.db.ExecContext(ctx, "UPDATE outbox_events SET sent_at=? WHERE sent_at IS NULL AND event_id IN ("+placeholders+")", args...)
	return err
}

type eventPublisher interface {
	Publish(context.Context, string, []byte) error
}

func relayBatch(ctx context.Context, store outboxStore, publisher eventPublisher, now func() time.Time) error {
	rows, err := store.pending(ctx, 100)
	if err != nil {
		return err
	}
	if batchPublisher, ok := publisher.(interface {
		PublishBatch(context.Context, []outboxRow) error
	}); ok {
		if err := batchPublisher.PublishBatch(ctx, rows); err != nil {
			return err
		}
		if batchStore, ok := store.(interface {
			markBatchSent(context.Context, []outboxRow, time.Time) error
		}); ok {
			return batchStore.markBatchSent(ctx, rows, now().UTC())
		}
		for _, row := range rows {
			if err := store.markSent(ctx, row.eventID, now().UTC()); err != nil {
				return err
			}
		}
		return nil
	}
	for _, row := range rows {
		if err := publisher.Publish(ctx, row.routingKey, row.payload); err != nil {
			return err
		}
		if err := store.markSent(ctx, row.eventID, now().UTC()); err != nil {
			return err
		}
	}
	return nil
}

func runOutboxRelay(ctx context.Context, store outboxStore, publisher eventPublisher) {
	delay := time.Second
	for ctx.Err() == nil {
		err := relayBatch(ctx, store, publisher, time.Now)
		if err != nil {
			if delay > 30*time.Second {
				delay = 30 * time.Second
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(delay):
			}
			delay *= 2
			continue
		}
		delay = time.Second
		select {
		case <-ctx.Done():
			return
		case <-time.After(250 * time.Millisecond):
		}
	}
}

type rabbitPublisher struct {
	url      string
	mu       sync.Mutex
	conn     *amqp.Connection
	channel  *amqp.Channel
	confirms <-chan amqp.Confirmation
}

func (p *rabbitPublisher) close() {
	if p.channel != nil {
		_ = p.channel.Close()
		p.channel = nil
	}
	if p.conn != nil {
		_ = p.conn.Close()
		p.conn = nil
	}
	p.confirms = nil
}

func (p *rabbitPublisher) connect() error {
	if p.conn != nil && !p.conn.IsClosed() && p.channel != nil && !p.channel.IsClosed() {
		return nil
	}
	p.close()
	conn, err := amqp.Dial(p.url)
	if err != nil {
		return err
	}
	channel, err := conn.Channel()
	if err != nil {
		_ = conn.Close()
		return err
	}
	if err := channel.ExchangeDeclare(eventExchange, "topic", true, false, false, false, nil); err != nil {
		_ = channel.Close()
		_ = conn.Close()
		return err
	}
	if err := channel.Confirm(false); err != nil {
		_ = channel.Close()
		_ = conn.Close()
		return err
	}
	p.conn, p.channel = conn, channel
	p.confirms = channel.NotifyPublish(make(chan amqp.Confirmation, 100))
	return nil
}

func (p *rabbitPublisher) Publish(ctx context.Context, routingKey string, body []byte) error {
	return p.PublishBatch(ctx, []outboxRow{{routingKey: routingKey, payload: body}})
}

func (p *rabbitPublisher) PublishBatch(ctx context.Context, rows []outboxRow) error {
	if len(rows) == 0 {
		return nil
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.connect(); err != nil {
		return err
	}
	for _, row := range rows {
		if err := p.channel.PublishWithContext(ctx, eventExchange, row.routingKey, false, false, amqp.Publishing{
			ContentType: "application/json", DeliveryMode: amqp.Persistent, Timestamp: time.Now().UTC(), Body: row.payload,
		}); err != nil {
			p.close()
			return err
		}
	}
	for range rows {
		select {
		case <-ctx.Done():
			p.close()
			return ctx.Err()
		case confirmation, ok := <-p.confirms:
			if !ok || !confirmation.Ack {
				p.close()
				return errors.New("RabbitMQ did not confirm publish")
			}
		}
	}
	return nil
}
