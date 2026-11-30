package api

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
)

const eventsExchange = "timetracker.events"

type eventMsg struct {
	key  string
	body []byte
}

// Publisher sends events to RabbitMQ in the background.
// A nil *Publisher is valid and does nothing, so the API works without a broker.
type Publisher struct {
	url string
	ch  chan eventMsg
}

func NewPublisher(url string) *Publisher {
	if url == "" {
		return nil
	}

	p := &Publisher{
		url: url,
		ch:  make(chan eventMsg, 1000),
	}

	go p.run()
	return p
}

// Publish queues an event without blocking the caller.
func (p *Publisher) Publish(routingKey string, payload any) {
	if p == nil {
		return
	}

	body, err := json.Marshal(payload)
	if err != nil {
		log.Printf("events: marshal %s: %v", routingKey, err)
		return
	}

	select {
	case p.ch <- eventMsg{key: routingKey, body: body}:
	default:
		log.Printf("events: buffer full, dropping %s", routingKey)
	}
}

func (p *Publisher) run() {
	for {
		if err := p.session(); err != nil {
			log.Printf("events: %v; retrying in 5s", err)
		}

		time.Sleep(5 * time.Second)
	}
}

func (p *Publisher) session() error {
	conn, err := amqp.Dial(p.url)
	if err != nil {
		return err
	}
	defer conn.Close()

	ch, err := conn.Channel()
	if err != nil {
		return err
	}
	defer ch.Close()

	if err := ch.ExchangeDeclare(
		eventsExchange,
		"topic",
		true,
		false,
		false,
		false,
		nil,
	); err != nil {
		return err
	}

	// Enable RabbitMQ publisher confirms.
	if err := ch.Confirm(false); err != nil {
		return fmt.Errorf("enable publisher confirms: %w", err)
	}

	confirms := ch.NotifyPublish(make(chan amqp.Confirmation, 1))
	closed := conn.NotifyClose(make(chan *amqp.Error, 1))

	log.Printf("events: connected to broker with publisher confirms")

	for {
		select {
		case m := <-p.ch:
			ctx, cancel := context.WithTimeout(
				context.Background(),
				5*time.Second,
			)

			err := ch.PublishWithContext(
				ctx,
				eventsExchange,
				m.key,
				false,
				false,
				amqp.Publishing{
					ContentType:  "application/json",
					DeliveryMode: amqp.Persistent,
					Timestamp:    time.Now().UTC(),
					Body:         m.body,
				},
			)

			cancel()

			if err != nil {
				p.requeue(m)
				return fmt.Errorf("publish %s: %w", m.key, err)
			}

			// Wait for RabbitMQ to acknowledge or reject the message.
			select {
			case confirmation, ok := <-confirms:
				if !ok {
					p.requeue(m)
					return fmt.Errorf("publisher confirmation channel closed")
				}

				if !confirmation.Ack {
					p.requeue(m)
					return fmt.Errorf("broker rejected message: %s", m.key)
				}

				log.Printf("events: broker acknowledged %s", m.key)

			case <-time.After(5 * time.Second):
				p.requeue(m)
				return fmt.Errorf("publisher confirmation timeout: %s", m.key)

			case e := <-closed:
				p.requeue(m)
				return fmt.Errorf("connection closed before confirmation: %v", e)
			}

		case e := <-closed:
			return fmt.Errorf("connection closed: %v", e)
		}
	}
}

func (p *Publisher) requeue(m eventMsg) {
	select {
	case p.ch <- m:
		log.Printf("events: requeued %s", m.key)
	default:
		log.Printf("events: buffer full, unable to requeue %s", m.key)
	}
}
