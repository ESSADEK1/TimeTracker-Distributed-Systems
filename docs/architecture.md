# Architecture

TimeTracker runs as six independent processes plus RabbitMQ. Each service owns its data; services never read each other's databases.

```mermaid
flowchart LR
  Browser[React web app] --> Gateway[Gateway :9090]
  Gateway --> Core[Core Service :8080]
  Gateway --> Time[Time Service :8081]
  Core --> CoreDB[(Core DB)]
  Time --> TimeDB[(Time DB + outbox)]
  Time -- membership, cached with TTL --> Core
  Core -- dashboards and reports --> Time
  TimeDB -- outbox relay, publisher confirms --> MQ{{RabbitMQ<br/>timetracker.events}}
  MQ --> Reporting[Reporting Service :9200]
  Reporting --> ReportDB[(Reporting DB)]
  MQ --> Notifications[Notifications Service :9100]
  Notifications --> Journal[(JSONL journal)]
```

## Service boundaries

| Service | Owns | Talks to |
|---|---|---|
| **Gateway** | Nothing (stateless) | Routes `/api/timer`, `/api/w/{id}/time-entries`, `/api/w/{id}/timer/*`, `/api/w/{id}/tags` and `/api/w/{id}/presence` to Time; everything else to Core. Adds `X-Request-ID`, rate-limits per client. |
| **Core** | Users, sessions, workspaces, memberships, projects, boards, tasks, billing, admin, audit | Reads time data from Time for dashboards and reports; queries Reporting for the distributed projection; exposes a token-protected membership endpoint to Time. |
| **Time** | Time entries, running timers, tags, outbox | Validates the user's JWT, checks membership against Core (TTL cache), writes events to its outbox. |
| **Reporting** | `report_events` and `time_entry_projection` tables | Consumes RabbitMQ events; serves workspace-scoped summaries. |
| **Notifications** | Durable JSONL journal of every event | Consumes RabbitMQ events; serves the journal over HTTP. |

There are no cross-service foreign keys: workspace, user and project identifiers are plain values. Time stores display snapshots (user, project, client and task names) with each entry so it can answer reads without calling Core.

## Timer write and event flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant G as Gateway
  participant T as Time Service
  participant D as Time DB
  participant R as Outbox relay
  participant Q as RabbitMQ
  participant P as Reporting
  participant N as Notifications
  B->>G: POST /api/w/{id}/timer/stop
  G->>T: proxy (adds X-Request-ID)
  T->>D: BEGIN; update entry; insert outbox row; COMMIT
  T-->>B: 200
  R->>D: read unsent outbox rows
  R->>Q: publish persistent message, wait for confirm
  R->>D: mark row sent (only after confirm)
  Q->>P: deliver
  P->>P: insert event_id + update projection (one transaction)
  P-->>Q: ack
  Q->>N: deliver
  N->>N: persist event_id + envelope
  N-->>Q: ack
```

1. The entry change and its event envelope are written in **one SQL transaction**, so an entry never exists without its event.
2. A background relay publishes unsent rows as persistent messages and marks a row sent **only after the broker confirms**. Broker errors leave the row unsent, so it is retried.
3. A crash after the confirmation but before the row is marked sent can publish the same `event_id` twice. This makes delivery **at-least-once**; the consumers make it effectively-once.
4. Reporting commits its projection before acknowledging; Notifications persists the event before acknowledging. Both ignore an `event_id` they have already seen.
5. Malformed events are rejected without requeue and routed to the `dead-letter` queue through `timetracker.events.dlx`.

The event format is documented in [event-contract.md](event-contract.md).

## Authorization across services

Time validates the user's JWT (HS256, shared `JWT_SECRET`) and asks Core, using `X-Service-Token`, whether the user is a member of the workspace. Membership answers are cached for `MEMBERSHIP_CACHE_TTL_SECONDS` (45 by default).

- Core down, cache still valid → the request is authorized from the cache.
- Core down, cache expired → Time **fails closed** with `503 {"error":"workspace_authorization_unavailable"}`.
- Viewers cannot mutate time data.

## Failure behaviour

| Failure | What happens | Verified |
|---|---|---|
| RabbitMQ unavailable | Entries are still saved; events stay in the outbox and are published after the broker returns. | F1 |
| Reporting unavailable | RabbitMQ retains the messages; Reporting resumes and catches up. | F2 |
| Core unavailable | Cached membership keeps working until the TTL expires, then Time returns JSON `503`. | F3 |
| Time Service killed | Entries and pending events survive in MariaDB; the relay resumes after restart. | F4 |
| Duplicate event delivery | Consumers ignore a repeated `event_id`. | F5 |
| Poison message | Rejected without requeue, routed to the dead-letter queue. | Implemented; not part of F1–F5 |

Results of F1–F5 are in [results.md](results.md).

## Deployment topology

```mermaid
flowchart TB
  subgraph Host[Docker Compose, single host]
    web[web :5173 → 80] --> gw[gateway :9090]
    gw --> core[core-service :8080]
    gw --> time[time-service :8081]
    core --> cdb[(core-db)]
    time --> tdb[(time-db)]
    time --> mq{{rabbitmq :5672 / :15672}}
    mq --> rep[reporting :9200]
    rep --> rdb[(report-db)]
    mq --> notif[notifications :9100]
    notif --> nvol[(notifications-data)]
  end
```

Only the web app, gateway, reporting, notifications and the RabbitMQ management UI are published, all bound to `127.0.0.1`. Databases and internal APIs stay on the Compose network. This is a single-host deployment for development and teaching, not a multi-host high-availability setup.

## Limits and trade-offs

- Delivery is at-least-once, not exactly-once.
- Core and Time share a JWT secret and a service token (symmetric); a production system would use per-service credentials or mutual TLS.
- Notifications use a JSONL file on a volume to keep the service dependency-free; a database would be preferable at scale.
- Compose runs one instance of each service. Running two Time Service replicas behind the gateway is supported by the Compose file but has not been measured yet.
