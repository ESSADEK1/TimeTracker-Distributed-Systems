# TimeTracker — From Monolith to Distributed System

**Technical report · Systèmes Répartis et Distribués · Master IISE, 2026**

## 1. Abstract

TimeTracker is a time-tracking and Kanban application originally built as a Go monolith with a React frontend. This project turns it into a distributed system of independent services that communicate over REST and asynchronous messaging. The work focuses on three questions: where service boundaries should lie, how to publish events reliably when the database and the message broker cannot share a transaction, and how the system behaves when a component fails. The result runs with a single `docker compose up`, and five failure scenarios (broker down, consumer down, identity service down, time service killed, duplicate delivery) were executed on the live stack and all passed. Load and latency measurements are scripted but not yet recorded (see section 8).

## 2. Goals and requirements

| Requirement | How it is addressed |
|---|---|
| Independent components communicating over a network | Six services plus RabbitMQ, each in its own container |
| An appropriate communication mechanism | REST (synchronous queries) and AMQP via RabbitMQ (asynchronous events) |
| Reproducible deployment | Docker Compose with health checks, named volumes and an `.env` template |
| Functional and integration tests | Go unit tests per module; scripted end-to-end chain |
| A real failure experiment | Scenarios F1–F5 run against the live stack |
| Measured performance | k6, latency and replica scripts provided; results pending |

## 3. Architecture

```mermaid
flowchart LR
  Browser[React web app] --> Gateway[Gateway]
  Gateway --> Core[Core Service]
  Gateway --> Time[Time Service]
  Core --> CoreDB[(Core DB)]
  Time --> TimeDB[(Time DB + outbox)]
  Time -- membership, cached --> Core
  Core -- dashboards, reports --> Time
  TimeDB -- relay with confirms --> MQ{{RabbitMQ}}
  MQ --> Reporting[Reporting]
  Reporting --> ReportDB[(Reporting DB)]
  MQ --> Notifications[Notifications]
  Notifications --> Journal[(JSONL journal)]
```

### 3.1 Service decomposition

The split follows data ownership rather than technical layers.

- **Core** owns users, sessions, workspaces, memberships, projects, boards, tasks, billing and administration.
- **Time** owns time entries, running timers and tags. It is the highest-traffic and most event-producing part of the domain, so it benefits most from independent scaling.
- **Reporting** owns a read-optimised projection built only from events.
- **Notifications** owns a durable journal of every event.
- **Gateway** is a stateless entry point that routes by path, assigns an `X-Request-ID` and rate-limits clients.

Each stateful service has its own MariaDB database (Notifications uses a file on a volume). There are no cross-service foreign keys; identifiers are plain values. Time stores display snapshots (user, project, client and task names) with each entry so reads do not require calling Core.

### 3.2 Communication

| Path | Mechanism | Why |
|---|---|---|
| Browser → Gateway → Core/Time | REST over HTTP, cookie-based JWT | Compatible with the existing frontend |
| Time → Core (membership) | Internal REST with `X-Service-Token`, TTL cache | Authorization needs a fresh-enough answer, not an event stream |
| Core → Time (dashboards, reports) | Internal REST | Core no longer stores time data |
| Time → Reporting, Notifications | AMQP topic exchange `timetracker.events` | Producers must not depend on consumer availability |

## 4. Reliable event publication

Writing to a database and publishing to a broker cannot be made atomic. Publishing after the commit can lose the event if the process crashes in between; publishing before can announce a change that is rolled back. The Time Service uses the **transactional outbox** pattern:

1. The entry change and an `outbox_events` row (with a freshly generated `event_id`) are committed in one SQL transaction.
2. A background relay reads unsent rows in order, publishes them as persistent messages and waits for the broker's publisher confirm.
3. Only after the confirm is the row marked sent. Any error leaves it unsent, so it is retried.

A crash between the confirm and the mark can publish the same event twice. Delivery is therefore **at-least-once**, and the consumers provide the second half of the guarantee.

## 5. Idempotent consumers

Reporting and Notifications follow the same rules: validate the payload, persist, then acknowledge; ignore an `event_id` already seen. Reporting inserts the event ID and updates its projection in a single transaction; Notifications persists the envelope before acknowledging. Invalid messages are rejected without requeue and routed through `timetracker.events.dlx` to a `dead-letter` queue, while transient errors are requeued. The envelope and topology are specified in [event-contract.md](event-contract.md).

## 6. Authorization across services

Time validates the user's JWT itself and asks Core whether the user belongs to the workspace. Answers are cached for a configurable TTL (45 s by default). The behaviour on a Core outage is deliberate:

- cache valid → request served from the cache (availability);
- cache expired → `503 workspace_authorization_unavailable` (fail closed, never grant access on a guess).

This trades a bounded staleness window (revoked members may keep access for up to one TTL) for resilience to Core outages.

## 7. Deployment

`docker-compose.yml` defines the seven containers, three MariaDB databases, health checks with dependency ordering (`depends_on: service_healthy`) and named volumes for databases, uploads, broker data and the journal. Published ports are bound to `127.0.0.1`. Configuration comes from `.env`. A GitHub Actions workflow runs the Go tests, builds the frontend and validates the Compose stack on every push.

## 8. Evaluation

### 8.1 Failure experiments (executed)

Run on 2026-11-28 against the full stack through the gateway; raw data in `docs/results/failure-experiments-20261128.json`. Each scenario writes one entry, producing two events.

| Scenario | Observed behaviour | Duration | Events delivered | Loss |
|---|---|---:|---:|---|
| F1 RabbitMQ stopped | Entry saved while the broker was down; events published after restart | 69.0 s | 2 | none |
| F2 Reporting stopped | Messages retained by RabbitMQ; projected after restart | 3.5 s | 2 | none |
| F3 Core stopped | `200` before cache expiry, `503` JSON after expiry | 52.1 s | 2 | none |
| F4 Time Service killed | Entry and pending events survived; delivery resumed | 7.6 s | 2 | none |
| F5 Duplicate delivery | Same `event_id` re-published; notification count unchanged (20 → 20) | n/a | 2 | none |

Durations run from the start of each scenario until both the projection and the journal contain the events, so they include the time the component was deliberately down. During development, earlier attempts of the failure script failed and were corrected before the passing run; only the passing run is kept as evidence.

### 8.2 Performance (pending)

The authenticated k6 load test (10/50/100/200 virtual users, 3 repetitions), the timer-stop-to-projection latency test (50+ samples) and the one-versus-two-replica comparison are implemented in `scripts/`, but no results have been recorded for this architecture. `python scripts/summarize-results.py` fills [results.md](results.md) once they have been run. No performance claims are made in this report.

## 9. Limitations

- Delivery is at-least-once with consumer-side deduplication, not exactly-once.
- Core and Time share one symmetric JWT secret and service token; production would use per-service credentials or mutual TLS.
- A revoked workspace member can retain access to Time for up to one cache TTL.
- The outbox relay is a single loop per Time instance; it publishes in order but has not been tuned or benchmarked for throughput.
- Notifications use a JSONL file, which does not scale to large volumes.
- Compose targets a single host; there is no automatic failover across machines.
- Checkout and billing are a mock.

## 10. Future work

Record the pending performance measurements; add per-service credentials and TLS; replace the notification journal with a database or stream; add distributed tracing using the existing `X-Request-ID`; add an OpenAPI specification; and move to an orchestrator such as Kubernetes for multi-host deployment.

## 11. Conclusion

Splitting by data ownership, publishing events through a transactional outbox and deduplicating in the consumers gave a system that kept every entry and event through each of the five failure scenarios that were tried. The main open item is quantitative: the performance behaviour of the new architecture still has to be measured.
