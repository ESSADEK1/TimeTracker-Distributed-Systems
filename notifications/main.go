package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"sync"
	"sync/atomic"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
)

const (
	exchangeName = "timetracker.events"
	queueName    = "notifications"
)

// Notification is one stored event.
type Notification struct {
	EventID    string          `json:"event_id"`
	ReceivedAt time.Time       `json:"received_at"`
	RoutingKey string          `json:"routing_key"`
	Event      json.RawMessage `json:"event"`
}

// store keeps notifications in memory and in an append-only file (its own storage).
type store struct {
	mu    sync.Mutex
	path  string
	items []Notification
	seen  map[string]struct{}
}

func newStore(path string) *store {
	s := &store{path: path, seen: make(map[string]struct{})}
	f, err := os.Open(path)
	if err != nil {
		return s
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1024*1024), 1024*1024)
	for sc.Scan() {
		var n Notification
		if json.Unmarshal(sc.Bytes(), &n) == nil {
			if n.EventID != "" {
				if _, exists := s.seen[n.EventID]; exists {
					continue
				}
				s.seen[n.EventID] = struct{}{}
			}
			s.items = append(s.items, n)
		}
	}
	return s
}

func (s *store) add(n Notification) error {
	line, err := json.Marshal(n)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if n.EventID != "" {
		if _, exists := s.seen[n.EventID]; exists {
			return nil
		}
	}
	f, err := os.OpenFile(s.path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer f.Close()
	if _, err := f.Write(append(line, '\n')); err != nil {
		return err
	}
	if err := f.Sync(); err != nil {
		return err
	}
	s.items = append(s.items, n)
	if n.EventID != "" {
		s.seen[n.EventID] = struct{}{}
	}
	return nil
}

func (s *store) latest(limit int) (int, []Notification) {
	s.mu.Lock()
	defer s.mu.Unlock()
	total := len(s.items)
	out := make([]Notification, 0, limit)
	for i := total - 1; i >= 0 && len(out) < limit; i-- {
		out = append(out, s.items[i])
	}
	return total, out
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func notificationFromEvent(routingKey string, body []byte, receivedAt time.Time) (Notification, bool) {
	var envelope struct {
		EventID   string `json:"event_id"`
		EventType string `json:"event_type"`
	}
	if json.Unmarshal(body, &envelope) != nil || envelope.EventID == "" || envelope.EventType != routingKey {
		return Notification{}, false
	}
	return Notification{EventID: envelope.EventID, ReceivedAt: receivedAt.UTC(), RoutingKey: routingKey, Event: append(json.RawMessage(nil), body...)}, true
}

var brokerUp atomic.Bool

func consumeOnce(st *store, url string) error {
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
	if err := ch.ExchangeDeclare(exchangeName, "topic", true, false, false, false, nil); err != nil {
		return err
	}
	if _, err := ch.QueueDeclare(queueName, true, false, false, false, amqp.Table{"x-dead-letter-exchange": exchangeName + ".dlx", "x-dead-letter-routing-key": queueName}); err != nil {
		return err
	}
	if err := ch.QueueBind(queueName, "#", exchangeName, false, nil); err != nil {
		return err
	}
	if err := ch.Qos(10, 0, false); err != nil {
		return err
	}
	msgs, err := ch.Consume(queueName, "", false, false, false, false, nil)
	if err != nil {
		return err
	}
	brokerUp.Store(true)
	defer brokerUp.Store(false)
	log.Printf("consumer connected: queue %q bound to exchange %q", queueName, exchangeName)

	for d := range msgs {
		n, valid := notificationFromEvent(d.RoutingKey, d.Body, time.Now())
		if !valid {
			_ = d.Nack(false, false)
			continue
		}
		if err := st.add(n); err != nil {
			log.Printf("store error, message requeued: %v", err)
			_ = d.Nack(false, true)
			time.Sleep(time.Second)
			continue
		}
		_ = d.Ack(false) // acknowledge only after the event is saved
		log.Printf("event stored: %s", d.RoutingKey)
	}
	return errors.New("channel closed")
}

func consume(st *store, url string) {
	for {
		if err := consumeOnce(st, url); err != nil {
			log.Printf("consumer: %v; retrying in 5s", err)
		}
		time.Sleep(5 * time.Second)
	}
}

func newHandler(st *store) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/notifications/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		broker := "disconnected"
		if brokerUp.Load() {
			broker = "connected"
		}
		_ = json.NewEncoder(w).Encode(map[string]string{"service": "up", "broker": broker})
	})
	mux.HandleFunc("/api/notifications", func(w http.ResponseWriter, r *http.Request) {
		total, items := st.latest(50)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"total": total, "items": items})
	})

	return mux
}

func main() {
	port := env("PORT", "9100")
	url := env("AMQP_URL", "amqp://guest:guest@rabbitmq:5672/")
	st := newStore(env("DATA_FILE", "/data/notifications.jsonl"))
	log.Printf("loaded %d stored notifications", len(st.items))
	go consume(st, url)

	srv := &http.Server{Addr: ":" + port, Handler: newHandler(st), ReadHeaderTimeout: 10 * time.Second}
	log.Printf("notifications listening on :%s", port)
	log.Fatal(srv.ListenAndServe())
}
