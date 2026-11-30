
package api

import (
	"encoding/json"
	"os"
	"testing"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
)

func TestPublisherPublishesEventToRabbitMQ(t *testing.T) {
	url := os.Getenv("TEST_AMQP_URL")
	if url == "" {
		t.Skip("TEST_AMQP_URL not set")
	}

	conn, err := amqp.Dial(url)
	if err != nil {
		t.Fatalf("connect to RabbitMQ: %v", err)
	}
	defer conn.Close()

	ch, err := conn.Channel()
	if err != nil {
		t.Fatalf("open channel: %v", err)
	}
	defer ch.Close()

	if err := ch.ExchangeDeclare(
		eventsExchange, "topic", true, false, false, false, nil,
	); err != nil {
		t.Fatalf("declare exchange: %v", err)
	}

	q, err := ch.QueueDeclare(
		"", false, true, true, false, nil,
	)
	if err != nil {
		t.Fatalf("declare temporary queue: %v", err)
	}

	if err := ch.QueueBind(
		q.Name, "integration.test", eventsExchange, false, nil,
	); err != nil {
		t.Fatalf("bind temporary queue: %v", err)
	}

	deliveries, err := ch.Consume(
		q.Name, "", true, true, false, false, nil,
	)
	if err != nil {
		t.Fatalf("consume temporary queue: %v", err)
	}

	publisher := NewPublisher(url)
	if publisher == nil {
		t.Fatal("publisher unexpectedly nil")
	}

	expected := map[string]any{
		"testId": "rabbitmq-integration-test",
		"message": "Hello from TimeTracker",
	}

	publisher.Publish("integration.test", expected)

	select {
	case delivery := <-deliveries:
		var actual map[string]any
		if err := json.Unmarshal(delivery.Body, &actual); err != nil {
			t.Fatalf("decode event: %v", err)
		}

		if actual["testId"] != expected["testId"] {
			t.Fatalf("unexpected event: %v", actual)
		}

		if actual["message"] != expected["message"] {
			t.Fatalf("unexpected message: %v", actual)
		}

	case <-time.After(10 * time.Second):
		t.Fatal("timed out waiting for RabbitMQ event")
	}
}
