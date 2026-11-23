# Reporting Service

The Reporting Service owns a read-only `report_events` projection table in the existing MariaDB database. It consumes `time_entry.created` and `timer.stopped` events from RabbitMQ, stores each event once, and serves workspace-scoped summaries over HTTP. The main API authenticates the user and forwards only the authorized workspace and user scope to this service.

Endpoints:

- `GET /api/health`
- `GET /api/reports/summary?workspaceId=1&from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z`

Messages are acknowledged only after a successful database write. The unique `(event_type, entry_id)` key makes redelivery idempotent. The table belongs to this service, while the MariaDB instance is shared with the main API to support existing Docker volumes without a destructive database migration. The main API's publisher has a bounded in-memory queue; events can be lost if the API exits before they reach RabbitMQ. This prototype does not claim transactional outbox delivery.
