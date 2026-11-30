# Reporting Service

Consumes time-entry events from RabbitMQ and maintains a read-only report projection in its own MariaDB database (`report_events` and `time_entry_projection`, created by `migrations/`). It serves workspace-scoped summaries over HTTP.

## Endpoints

- `GET /api/health`
- `GET /api/reports/summary?workspaceId=1&from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z[&userId=…]`

Core authenticates the user and forwards only that user's workspace to this service (`GET /api/w/{ws}/distributed-report`).

## Delivery guarantees

- Consumes `time_entry.created`, `timer.stopped` and `time_entry.deleted` from the durable `reporting` queue.
- Inserts the `event_id` and updates the projection in one transaction, and acknowledges only after the commit.
- A repeated `event_id` is ignored, so redelivery is harmless.
- Invalid payloads are rejected without requeue and end up in the dead-letter queue; transient database errors are requeued.

Events are produced by the Time Service outbox, so a RabbitMQ outage does not lose events (see [../docs/architecture.md](../docs/architecture.md)).

## Tests

```bash
go test ./...
# optional RabbitMQ + MariaDB integration test
TEST_REPORTING_DSN="user:pw@tcp(127.0.0.1:3306)/db?parseTime=true" TEST_AMQP_URL="amqp://guest:guest@127.0.0.1:5672/" go test ./...
```
