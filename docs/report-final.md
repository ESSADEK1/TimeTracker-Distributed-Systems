# TimeTracker: A Distributed Time Tracking and Reporting System

**Module:** Systèmes Répartis et Distribués  
**Project:** TimeTracker Distributed Systems  
**Team:** Mohamed Aderak and Oussama Essadek  
**Report date:** 23 November 2026

## Abstract

TimeTracker is a web application for project planning and time tracking. This project extends its Go API with a gateway, asynchronous event distribution through RabbitMQ, an independently deployed reporting projection, and a notification consumer. The API remains the source of truth for entries. Reporting consumes `time_entry.created` and `timer.stopped` events and stores aggregates in a separate database schema; notifications persist received events in an append-only JSON Lines file. REST is used where an immediate response is required, while AMQP decouples event production from consumers. Docker Compose reproduces the seven-process deployment on one host.

The included k6 records measure public health and plans endpoints only. In the archived stress comparison, the direct API served 7,710 requests/s at 2.92 ms median and 15.08 ms p95; the gateway path served 2,845 requests/s at 12.15 ms median and 30.89 ms p95. Both files report zero failed requests. These are throughput measurements for the specified public endpoints, not reporting-path or event-latency measurements. The repository now includes scripts to run an API-to-broker-to-reporting-and-notification integration chain and a 20-plus sample event-latency experiment. These scripts must be run in the Docker environment and their generated evidence included before claiming those experiments have passed.

## 1. Context and objectives

A time entry must be saved promptly even when secondary reporting work is delayed. Calculating reports synchronously inside the main API would couple user-facing writes to report processing. The project therefore keeps entry ownership and writes in the existing API and sends durable RabbitMQ messages for downstream consumers.

The objectives are to demonstrate separate processes, modern service communication, reproducible deployment, failure handling, a visible report projection, tests, performance measurement, and a broker-outage demonstration. The system is a teaching prototype deployed on one host. Container and process separation demonstrates distributed communication; it is not a multi-host cluster or a production high-availability claim.

## 2. Design decisions

REST/HTTP supports browser calls, gateway forwarding, and the authenticated API-to-reporting query. These calls need an immediate response. RabbitMQ's topic exchange supports asynchronous fan-out: the API publishes an event without naming a specific consumer, and reporting and notifications maintain independent queues. Docker Compose describes services, ports, health checks, startup dependencies, and persistent volumes in one reproducible configuration.

The original TimeTracker application supplies the core product: Go API, MariaDB schema and business rules, React/TypeScript UI, authentication, timer, reports page, and product assets. The distributed-systems additions are the gateway, RabbitMQ event publisher, reporting service and projection schema, notification consumer and storage, Compose deployment, outage and experiment scripts, and distributed-systems documentation. External libraries are declared in the respective Go modules and frontend package manifest; their dependency licenses and versions should be retained with the source distribution.

| Reused library | Use in this project | Pinned version / location |
|---|---|---|
| chi | Go HTTP routing in the base API | v5.5.0, `backend/go.mod` |
| go-sql-driver/mysql | Go database driver for API and reporting | v1.10.1, `backend/go.mod`, `reporting/go.mod` |
| golang-jwt/jwt | Access-token handling in the base API | v5.3.1, `backend/go.mod` |
| golang.org/x/crypto | Password hashing support in the base API | v0.58.0, `backend/go.mod` |
| rabbitmq/amqp091-go | AMQP publisher, reporting consumer, notification consumer | v1.10.0 in API/reporting; v1.17.0 in notifications module manifests |
| React, React DOM, Vite, TypeScript | Existing web application and build system | Versions are pinned/ranged in `frontend/package.json` and `frontend/package-lock.json` |

The distributed services use the official AMQP 0-9-1 Go client; the source archive contains module checksums for reproducible dependency resolution. The core application's frontend and backend were reused as the product base and are identified separately from the new distributed-system services above.

## 3. Architecture

The API is the system of record. It checks the signed-in user and workspace membership before forwarding a distributed-report request; clients cannot supply a report workspace identity to bypass this check. Workspace members receive their own projection while owners and admins can query the team projection. The Reporting Service has a separate schema/database on the same MariaDB server. This gives it independent data ownership and deployment, although it does not isolate database-server failures.

## 4. Implementation

After a timer stops, the API updates the primary row and returns the result. It then queues a `timer.stopped` message with entry, workspace, user, project, minute, start, and end fields. The API also publishes `time_entry.created` for manual entries. The publisher uses persistent AMQP messages and broker confirms. Reporting inserts the event into its own table and acknowledges only after the insert. A unique `(event_type, entry_id)` key makes repeat delivery idempotent. Notifications stores the raw event and routing key in JSONL before acknowledging it. The Reports page displays the projection after it catches up.

Reporting is a small satellite of the main API. The split allows reporting reads and consumers to scale independently, isolates projection code and schema from primary writes, and keeps report computation asynchronous. The main API remains the core service because it owns users, authorization, timers, and authoritative entries.

### Component diagram

```mermaid
flowchart LR
  Web[React web] -->|REST| Gateway[Go gateway]
  Gateway -->|REST proxy| API[TimeTracker API]
  API --> MainDB[(MariaDB timetracker)]
  API -->|AMQP topic| MQ[(RabbitMQ)]
  MQ --> Reporting[Reporting Service]
  Reporting --> ReportDB[(MariaDB timetracker_reporting)]
  MQ --> Notifications[Notifications Service]
  Notifications --> Store[(JSONL volume)]
  API -->|REST summary| Reporting
```

### Deployment diagram

```mermaid
flowchart TB
  subgraph Host[One Docker Compose host]
    Web[web :5173] --> Gateway[gateway :9090]
    Gateway --> API[api :8080]
    API --> DB[(mariadb :3306)]
    API --> MQ[(rabbitmq :5672)]
    API --> Reporting[reporting :9200]
    Reporting --> DB
    Reporting --> MQ
    MQ --> Notifications[notifications :9100]
    Notifications --> Store[(persistent JSONL volume)]
  end
```

### Timer-stop sequence

```mermaid
sequenceDiagram
  actor User
  participant Web as React UI
  participant API as TimeTracker API
  participant DB as Primary MariaDB
  participant MQ as RabbitMQ
  participant RS as Reporting Service
  User->>Web: Stop timer
  Web->>API: POST timer/stop
  API->>DB: Update end time
  DB-->>API: Commit
  API-->>Web: Timer stopped
  API->>MQ: Publish timer.stopped
  MQ->>RS: Deliver event
  RS->>RS: Insert projection and commit
  RS-->>MQ: Acknowledge
  Web->>API: GET distributed-report
  API->>RS: REST summary query
  RS-->>API: Aggregate response
  API-->>Web: Report projection
```

## 5. Deployment and reproducibility

Prerequisites are Docker Engine/Desktop with Docker Compose v2 and PowerShell for the helper scripts. From the extracted project root:

```powershell
Copy-Item backend/.env.example backend/.env
# Edit backend/.env: set JWT_SECRET to a random value of at least 32 characters.
docker compose up -d --build
```

Open `http://localhost:5173`. Compose starts seven application/infrastructure containers: web, gateway, API, MariaDB, RabbitMQ, reporting, and notifications. The MariaDB initializer creates the reporting schema when the data volume is first created. Existing volumes are retained across restarts. Host ports are bound to loopback: web 5173, API 8080, gateway 9090, MariaDB 3306, RabbitMQ 5672 and management UI 15672, notifications 9100, and reporting 9200. The browser normally uses the gateway for API requests.

The supplied assignment requires a 20-page maximum, architecture/deployment/sequence diagrams, a PDF report and presentation, source and deployment instructions, test scripts and experimental results, plus identifiable individual contributions. The PDFs, source and reproducible scripts are included. The team reported two members, while the assignment specifies teams of three to four students; confirm any approved exception with the instructor. Include runtime logs and measurements generated by the scripts before final submission. Available local versions were Go 1.27.4, Docker CLI 29.9.3, and Compose 5.7.0. Docker Engine was unavailable on this host.

## 6. Tests and experimental evaluation

### 6.1 Automated checks

Run unit and ordinary package tests (Windows, Go 1.27.4, 23 November 2026):

```powershell
Push-Location backend; go test ./...; Pop-Location
Push-Location gateway; go test ./...; Pop-Location
Push-Location notifications; go test ./...; Pop-Location
Push-Location reporting; go test ./...; Pop-Location
```

Run the optional integration tests with dedicated disposable test services:

```powershell
$env:TEST_AMQP_URL = 'amqp://guest:guest@127.0.0.1:5672/'
$env:TEST_REPORTING_DSN = 'timetracker:timetracker@tcp(127.0.0.1:3306)/timetracker_reporting_test?parseTime=true&loc=UTC'
Push-Location reporting
go test -run TestRabbitMQEventProjectsIntoReportingDatabase -v
Pop-Location
Push-Location backend
go test -run TestPublisherPublishesEventToRabbitMQ -v ./internal/api
Pop-Location
```

**Results:** all four `go test ./...` commands exited 0. Outputs are saved in `evidence/go-test-*.txt`, with a machine-readable summary in `evidence/go-test-results.json`. Gateway tests cover reverse-proxy forwarding and request IDs, upstream health, and 502 behavior. Notifications tests cover JSONL persistence/order and health/list endpoints. The reporting RabbitMQ/MariaDB integration test and API RabbitMQ publisher integration test were then attempted against localhost; both exited 1 with connection refused on ports 3306 and 5672. Their outputs are saved in `evidence/integration-test-*.txt` and summarized in `evidence/integration-test-results.json`. The backend's destructive full API integration suite requires a database whose name contains `_test` via `TEST_DB_DSN`; it drops all tables in that database before migration. Never point it at the demo or real data.

The end-to-end chain script creates a temporary test account, starts and stops a timer, then polls both the workspace-scoped reporting projection and notifications endpoint. Run it while Compose is healthy:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\integration-chain.ps1
```

The integration script was attempted on 23 November 2026. It recorded a connection refusal at `localhost:9090` before creating an account or timer; see `evidence/integration-chain.json` and `evidence/integration-chain-attempt.txt`. Its notification request now targets `http://localhost:9100/api/notifications` directly.

The 20-sample latency script was also attempted. It recorded a connection refusal at `localhost:9090` and collected zero samples; see `evidence/event-latency.json` and `evidence/event-latency-attempt.txt`. No event-latency median or p95 is available, so none is presented as a measured result.

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\measure-event-latency.ps1 -SampleCount 20
```

When a live stack is available, the script uses the API's authorized report proxy and measures event transport, consumer processing, projection write, and polling detection together. It is not a broker-only latency measure. Re-run it and replace the blocked result before submission.

### 6.2 Archived HTTP load tests

The original bundle contained seven k6 JSON files. The comparison below uses the baseline pair and the clean stress pair with successful HTTP checks; three alternate stress variants are retained in `loadtest/archived-runs/` and are not mixed into this comparison. The scripts exercise health and plans only; they do not exercise authenticated reporting or timer events.

| Scenario (50 VUs) | Requests/s | Median duration | p95 duration | Failed requests |
|---|---:|---:|---:|---:|
| Direct API (`results-stress-api.json`) | 7,710.3 | 2.92 ms | 15.08 ms | 0 / 385,522 |
| Gateway (`results-stress-gateway.json`) | 2,844.8 | 12.15 ms | 30.89 ms | 0 / 142,240 |

The gateway run achieved about 37% of the direct API request rate in these archived samples. Its additional reverse-proxy hop and gateway request-ID/access-log work plausibly add per-request cost, but this comparison does not isolate causality; host noise and run conditions may also matter. The chart compares only the matching 50-VU stress pair. Baseline records at 10 VUs: direct API 156.0 requests/s, 1.26 ms median, 2.21 ms p95; gateway 151.6 requests/s, 2.47 ms median, 5.48 ms p95; both report zero failures. Stress and baseline rates are not directly comparable because VU settings differ. Raw JSON is retained in `loadtest/`; hardware, duration, and warm-up were not recorded.

### 6.3 Failure demonstration

The requested broker-stop operation was attempted on 23 November 2026, but `docker compose stop rabbitmq` exited 1 because Docker Engine was unavailable. The error is recorded in `evidence/broker-outage-attempt.txt`; RabbitMQ was not stopped, so timer behavior and recovery were not observed and there are no before/after screenshots. Rehearse the five-minute demo when Docker is available.

For fresh-deployment validation, a fresh copy of the delivered project files was placed in a new folder (the supplied archive has no `.git` history), `backend/.env.example` was copied to `.env`, and a temporary JWT secret was set. `docker compose config --quiet` passed. `docker compose up -d --build` exited 1 with the missing-engine-pipe error. See `evidence/fresh-deployment.json`; this checks Compose configuration but does not verify that containers start or communicate.

## 7. Limitations and future work

If RabbitMQ is down, the API keeps handling its main database work and retries publication with a bounded in-memory queue. A restart of the API before publication, or buffer overflow, can lose events. This is not a transactional outbox and does not guarantee exactly-once delivery. If reporting is down, its HTTP proxy returns service unavailable while ordinary report and timer operations remain independent; RabbitMQ can redeliver unacknowledged messages. If the API is down, the gateway returns 502. Compose health checks and dependency conditions make startup order observable but do not provide multi-host resilience.

All services run on one host. Reporting shares the MariaDB server with the main application despite using a different database. The projection currently models creation and timer-stop events; time-entry edits and deletions do not yet update the projection. Notifications persists events for demonstration and does not send external messages. There is no service authentication between internal containers and the compose credentials are development-only. These boundaries should be addressed before production use.

Prometheus/Grafana monitoring and Kubernetes deployment are possible extensions from the course's suggested tool list, not implemented features. A transactional outbox is future work to address the publisher's in-memory loss window.

## Contribution record

The team identified its members and contribution split as follows:

| Student | Contribution |
|---|---|
| [Mohamed Aderak](https://github.com/MohamedAderak/MohamedAderak) | Full-stack application: frontend and backend, including the base app features and UI integration. |
| Oussama Essadek | Distributed-systems implementation: gateway, event communication, reporting and notifications services, deployment, distributed tests, performance scripts, architecture documentation, and demo. |

## 8. Conclusion and references

The implementation demonstrates synchronous REST communication, asynchronous RabbitMQ topic delivery, independently deployed consumers, separate reporting data, workspace-authorized report access, Compose deployment, health checks, and retry behavior. The archived k6 results show the cost of a gateway hop for the tested public endpoints. A real end-to-end run, broker-outage capture, and 20-sample event-latency result remain required evidence; the added scripts make those runs reproducible and save their raw outputs.

1. RabbitMQ, *AMQP Concepts and Tutorials*, https://www.rabbitmq.com/tutorials.
2. Docker, *Docker Compose documentation*, https://docs.docker.com/compose/.
3. The Go Authors, *The Go Programming Language*, https://go.dev/doc/.
4. MariaDB, *MariaDB Server documentation*, https://mariadb.com/docs/server/.
5. React, *React documentation*, https://react.dev/.
6. k6, *Results output and metrics*, https://grafana.com/docs/k6/latest/results-output/.
7. TimeTracker base application: project source included in this archive; distributed modules and experiments are identified in Section 2.
8. go-chi/chi, MySQL Driver, golang-jwt/jwt, golang.org/x/crypto, and rabbitmq/amqp091-go: external libraries documented by name and pinned version in the corresponding `go.mod` files.

