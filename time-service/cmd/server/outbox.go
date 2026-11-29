package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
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
	rows, err := s.db.QueryContext(ctx, "SELECT event_id,routing_key,payload FROM outbox_events WHERE sent_at IS NULL ORDER BY outbox_id LIMIT ?", limit)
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

type eventPublisher interface {
	Publish(context.Context, string, []byte) error
}

func relayBatch(ctx context.Context, store outboxStore, publisher eventPublisher, now func() time.Time) error {
	rows, err := store.pending(ctx, 100)
	if err != nil {
		return err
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

type rabbitPublisher struct{ url string }

func (p rabbitPublisher) Publish(ctx context.Context, routingKey string, body []byte) error {
	conn, err := amqp.Dial(p.url)
	if err != nil {
		return err
	}
	defer conn.Close()
	channel, err := conn.Channel()
	if err != nil {
		return err
	}
	defer channel.Close()
	if err := channel.ExchangeDeclare("timetracker.events", "topic", true, false, false, false, nil); err != nil {
		return err
	}
	if err := channel.Confirm(false); err != nil {
		return err
	}
	confirms := channel.NotifyPublish(make(chan amqp.Confirmation, 1))
	if err := channel.PublishWithContext(ctx, "timetracker.events", routingKey, false, false, amqp.Publishing{
		ContentType: "application/json", DeliveryMode: amqp.Persistent, Timestamp: time.Now().UTC(), Body: body,
	}); err != nil {
		return err
	}
	select {
	case <-ctx.Done():
		return ctx.Err()
	case confirmation, ok := <-confirms:
		if !ok || !confirmation.Ack {
			return errors.New("RabbitMQ did not confirm publish")
		}
		return nil
	}
}
