# Distributed Systems Design

## Project scope

TimeTracker is demonstrated as a distributed time-tracking system. The existing Go API owns user-facing business operations and the primary application database. The Reporting Service is an independently deployed Go service with a dedicated `report_events` projection table in the existing MariaDB database. RabbitMQ distributes time-entry events from the API to both the Reporting Service and Notifications Service. The gateway routes synchronous HTTP traffic.

## Component architecture

```mermaid
flowchart LR
  Browser[React web app] -->|HTTPS or local HTTP REST| Gateway[Go API Gateway]
  Gateway -->|REST proxy| API[Go TimeTracker API]
  API -->|SQL| MainDB[(MariaDB timetracker)]
  API -->|AMQP topic events| MQ[(RabbitMQ timetracker.events)]
  MQ -->|time_entry.created / timer.stopped| Reporting[Reporting Service]
  Reporting -->|SQL projection| ReportDB[(MariaDB report_events table)]
  MQ -->|all events| Notify[Notifications Service]
  Notify -->|append JSONL| NotifyStore[(Notification file)]
  Browser -->|authenticated REST through API| Gateway
  Gateway -->|workspace-scoped report proxy| API
  API -->|REST summary query| Reporting
```

The browser never chooses the reporting workspace ID. The API authenticates the request and derives the workspace ID from its workspace middleware before proxying the request. Members receive a user-scoped projection; workspace admins and owners can see the full team projection. RabbitMQ events are asynchronous; report projections can therefore lag behind the primary write by a few seconds.

## Deployment

```mermaid
flowchart TB
  subgraph compose[Docker Compose network]
    Web[web :80]
    Gateway[gateway :9090]
    API[api :8080]
    DB[(mariadb :3306, app and report tables)]
    MQ[(rabbitmq :5672)]
    Report[reporting :9200]
    Notify[notifications :9100]
    Web --> Gateway
    Gateway --> API
    API --> DB
    API --> MQ
    API --> Report
    Report --> DB
    Report --> MQ
    Notify --> MQ
  end
```

## Timer-stop sequence

```mermaid
sequenceDiagram
  actor User
  participant Web as React UI
  participant API as TimeTracker API
  participant DB as Main MariaDB
  participant MQ as RabbitMQ
  participant RS as Reporting Service
  participant RDB as Reporting DB
  User->>Web: Stop timer
  Web->>API: POST /api/w/{workspace}/timer/stop
  API->>DB: Set end_at
  DB-->>API: Updated entry
  API-->>Web: Timer stopped
  API->>MQ: Publish timer.stopped (async)
  MQ-->>API: Publisher confirm
  MQ->>RS: Deliver event
  RS->>RDB: Insert projection (idempotent key)
  RDB-->>RS: Commit
  RS-->>MQ: Ack after commit
  Web->>API: GET distributed-report
  API->>RS: GET report summary (workspace-scoped)
  RS-->>API: Aggregate from projection
  API-->>Web: Report JSON
```

## Event contract

Routing keys are `time_entry.created` and `timer.stopped`. Both payloads contain `entryId`, `workspaceId`, `userId`, nullable `projectId`, `minutes`, `startAt`, and `endAt`. The Reporting Service acknowledges only after its database insert succeeds. The unique key `(event_type, entry_id)` prevents duplicate deliveries of the same event type from counting twice.

## Failure risks and handling

| Failure | Current behavior | Limitation / demonstration |
|---|---|---|
| RabbitMQ unavailable | API publisher retries and keeps events in a bounded in-memory buffer; Reporting Service reconnects every five seconds | API process restart or buffer overflow can lose not-yet-published events; demonstrate recovery and state this limitation |
| Reporting Service unavailable | Main timer operations continue; the report proxy returns HTTP 503; RabbitMQ retains unacknowledged messages and redelivers | The Reports page marks the distributed projection unavailable while the main report remains available |
| Reporting DB write fails | Consumer negatively acknowledges with requeue; delivery is retried | Persistent DB errors can cause repeated delivery; inspect logs and restore the DB |
| Duplicate RabbitMQ delivery | Unique `(event_type, entry_id)` and `INSERT IGNORE` make the projection idempotent | A manual time-entry edit is not yet represented as an update event |
| Main API unavailable | Gateway returns 502; UI cannot complete normal application requests | Demonstrate with `docker compose stop api`, then `docker compose start api` |

This is a teaching prototype, not a claim of exactly-once delivery. The main API currently uses an in-memory publisher buffer rather than a transactional outbox. Main application data and the report projection share a MariaDB server; the service and table have separate ownership, while database-server isolation remains future work.

## Reproducible outage demonstration

1. Start the application and sign in. Open **Reports** and note the distributed projection total.
2. Run `powershell -ExecutionPolicy Bypass -File .\scripts\demo-broker-outage.ps1` from the repository root.
3. While prompted, create and stop a timer in the UI. The primary entry should save even while RabbitMQ is stopped.
4. Allow the script to restart RabbitMQ. Wait for the API publisher and Reporting Service to reconnect; check their logs.
5. Refresh Reports. The projection should include the stopped timer if the API stayed running and the event remained within its in-memory queue.
6. Save terminal output and screenshots and record how long recovery took. Repeat by stopping the Reporting Service to show its report endpoint returning unavailable while the main report continues to work.

## Performance experiment

The existing k6 script measures public API health and plan endpoints through direct API and gateway paths. It does not measure the authenticated reporting path or asynchronous event latency. For this module, run the baseline and stress scripts with the same machine, duration, and data; record request rate, p50/p95 latency, and error rate. For the event path, record publish-to-visible-report delay for at least 20 entries and report median and p95. Do not compare results collected under different load or hardware conditions.

Example k6 commands from the repository root (install k6 first):

```powershell
k6 run -e BASE_URL=http://localhost:8080 --summary-export=loadtest/results-api-new.json loadtest/stress.js
k6 run -e BASE_URL=http://localhost:9090 --summary-export=loadtest/results-gateway-new.json loadtest/stress.js
```

For the event-latency experiment, create and stop at least 20 timers, record each stop time and the first time the corresponding total appears in the distributed projection, then calculate the median and p95 delay. Keep raw output and add a results table or chart with a short interpretation to the report.

## Report and presentation checklist

- Explain why reporting is separated: independent scaling, asynchronous projections, and isolation from primary writes.
- Include the three diagrams above and a technology-choice justification (REST for request/response, AMQP for decoupled event delivery).
- Include test commands and actual results, outage steps, measured tables/graphs, limitations, references, and member contribution details.
- Keep the final report within the teacher's 20-page maximum. Add the final report and presentation PDFs to the repository when prepared.
