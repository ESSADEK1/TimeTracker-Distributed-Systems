# Distributed Systems Design

## Service boundaries

TimeTracker runs as independent Core, Time, Gateway, Reporting, Notifications, and Web processes. Core owns users, workspaces and memberships. Time owns time entries in its own MariaDB database. Reporting owns a projection database. Notifications stores its durable event journal as JSONL. The Gateway routes browser traffic to Core or Time; Core obtains time data from Time through an internal API.

```mermaid
flowchart LR
  Web[React Web] --> Gateway[Gateway]
  Gateway --> Core[Core Service]
  Gateway --> Time[Time Service]
  Core --> CoreDB[(Core MariaDB)]
  Time --> TimeDB[(Time MariaDB)]
  TimeDB --> Outbox[(Transactional outbox)]
  Outbox -->|publisher confirm and retry| RabbitMQ{{RabbitMQ topic}}
  RabbitMQ --> Reporting[Reporting Service]
  Reporting --> ReportDB[(Reporting MariaDB)]
  RabbitMQ --> Notifications[Notifications Service]
  Notifications --> JSONL[(Durable JSONL)]
  Core -->|membership and time references| Time
```

## Timer write and event flow

A timer or manual entry is written in Time DB. Its event envelope is inserted in `outbox_events` in the same SQL transaction. A background relay publishes persistent messages and marks each row sent only after publisher confirmation. Broker errors leave the row unsent for retry. A crash after publish confirmation but before marking sent can deliver the same `event_id` again.

Reporting inserts the event ID and updates the projection in one transaction, then acknowledges. Notifications persists the event ID and envelope before acknowledging. Duplicate event IDs are ignored. Poison messages are rejected without requeue so the broker's configured dead-letter route can receive them. These are at-least-once delivery semantics, not a claim of end-to-end exactly-once processing.

## Event contract

The exchange is `timetracker.events`. Current routing keys are `time_entry.created`, `timer.stopped`, and `time_entry.deleted`. Each message has `event_id`, `event_type`, `occurred_at`, optional `request_id`, and a `data` object with entry, workspace, user, project/task snapshot, and timing fields. The routing key and `event_type` must match. See `docs/event-contract.md`.

## Authorization and cross-service reads

Time validates the user's JWT and calls a token-protected Core endpoint for membership and project/task references. Membership responses, including display metadata, are cached for a configurable TTL. During a Core outage, a still-valid cache entry can authorize the request; after expiry Time returns a clean JSON 503. Core's dashboards, reports, project/task summaries, and member totals read entries from Time rather than a Core time table.

## Failure behavior

| Failure | Code behavior | Evidence still required |
|---|---|---|
| RabbitMQ unavailable | Time commits entries and outbox rows; the relay retries without marking them sent | F1 proves recovery and zero loss on a live broker |
| Reporting unavailable | RabbitMQ retains queued messages; Reporting reconnects and resumes consumption | F2 proves backlog projection recovery |
| Core unavailable | Cached membership works until expiry; after expiry Time returns JSON 503 | F3 records responses before and after TTL |
| Time Service restart | Entries and pending events remain in MariaDB; relay resumes after restart | F4 verifies timer state and event delivery |
| Duplicate delivery | Reporting and Notifications deduplicate by `event_id` before ACK | F5 proves duplicate is a no-op |
| Poison payload | Consumer rejects without requeue; configured DLQ receives it | Live DLQ inspection remains a student-run check |

Compose is a single-host teaching deployment, not multi-host high availability. Docker builds, RabbitMQ behavior, F1-F5 and performance measurements were not run while preparing this archive. See `docs/testing.md` for the exact student workflow.

## Reproducible experiment commands

On Windows, follow README and run:

```powershell
Copy-Item .env.example .env
# Replace example secrets
$env:TEST_PASSWORD = 'Choose-A-Temporary-Run-Password'
.\scripts\run-all.ps1
npm --prefix docs install
python -m pip install -r docs/requirements.txt
python scripts/generate-results.py
```

Only files under `artifacts/experiments/` feed the new report. Archived `evidence/` data was measured before the service split and is excluded.
