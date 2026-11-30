package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

func TestNotificationStorePersistsAndReturnsNewestFirst(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notifications.jsonl")
	st := newStore(path)
	first := Notification{EventID: "event-1", ReceivedAt: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC), RoutingKey: "time_entry.created", Event: json.RawMessage(`{"event_id":"event-1","event_type":"time_entry.created","data":{"entryId":1}}`)}
	second := Notification{EventID: "event-2", ReceivedAt: time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC), RoutingKey: "timer.stopped", Event: json.RawMessage(`{"event_id":"event-2","event_type":"timer.stopped","data":{"entryId":2}}`)}
	if err := st.add(first); err != nil {
		t.Fatal(err)
	}
	if err := st.add(second); err != nil {
		t.Fatal(err)
	}

	reloaded := newStore(path)
	total, items := reloaded.latest(1)
	if total != 2 || len(items) != 1 {
		t.Fatalf("latest result total=%d items=%d, want 2 and 1", total, len(items))
	}
	if items[0].RoutingKey != second.RoutingKey || string(items[0].Event) != string(second.Event) {
		t.Errorf("latest item = %+v, want newest notification %+v", items[0], second)
	}
}

func TestNotificationHTTPHandlersReturnHealthAndStoredEvents(t *testing.T) {
	previous := brokerUp.Load()
	brokerUp.Store(false)
	t.Cleanup(func() { brokerUp.Store(previous) })
	st := newStore(filepath.Join(t.TempDir(), "notifications.jsonl"))
	if err := st.add(Notification{EventID: "health-event", ReceivedAt: time.Now().UTC(), RoutingKey: "timer.stopped", Event: json.RawMessage(`{"event_id":"health-event","event_type":"timer.stopped","data":{"entryId":42}}`)}); err != nil {
		t.Fatal(err)
	}
	handler := newHandler(st)

	health := httptest.NewRecorder()
	handler.ServeHTTP(health, httptest.NewRequest(http.MethodGet, "/api/notifications/health", nil))
	if health.Code != http.StatusOK || !json.Valid(health.Body.Bytes()) {
		t.Fatalf("health response = %d %s", health.Code, health.Body.String())
	}
	var healthBody map[string]string
	if err := json.Unmarshal(health.Body.Bytes(), &healthBody); err != nil {
		t.Fatal(err)
	}
	if healthBody["service"] != "up" || healthBody["broker"] != "disconnected" {
		t.Errorf("health body = %v", healthBody)
	}

	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/notifications", nil))
	var body struct {
		Total int            `json:"total"`
		Items []Notification `json:"items"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusOK || body.Total != 1 || len(body.Items) != 1 || body.Items[0].RoutingKey != "timer.stopped" {
		t.Fatalf("notifications response = %d %+v", response.Code, body)
	}
}

func TestNotificationStoreDeduplicatesEventIDsAcrossRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notifications.jsonl")
	st := newStore(path)
	item := Notification{EventID: "event-42", ReceivedAt: time.Now().UTC(), RoutingKey: "timer.stopped", Event: json.RawMessage(`{"event_id":"event-42"}`)}
	if err := st.add(item); err != nil {
		t.Fatal(err)
	}
	if err := st.add(item); err != nil {
		t.Fatal(err)
	}
	reloaded := newStore(path)
	if err := reloaded.add(item); err != nil {
		t.Fatal(err)
	}
	total, items := reloaded.latest(10)
	if total != 1 || len(items) != 1 || items[0].EventID != item.EventID {
		t.Fatalf("duplicate event persisted: total=%d items=%+v", total, items)
	}
}

func TestNotificationRejectsPoisonEventAndAcceptsEnvelope(t *testing.T) {
	now := time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC)
	if _, ok := notificationFromEvent("timer.stopped", []byte("not-json"), now); ok {
		t.Fatal("malformed event was accepted")
	}
	if _, ok := notificationFromEvent("timer.stopped", []byte(`{"event_id":"e1","event_type":"time_entry.created"}`), now); ok {
		t.Fatal("route mismatch was accepted")
	}
	notification, ok := notificationFromEvent("timer.stopped", []byte(`{"event_id":"e1","event_type":"timer.stopped"}`), now)
	if !ok || notification.EventID != "e1" {
		t.Fatalf("valid notification = %+v, accepted=%v", notification, ok)
	}
}
