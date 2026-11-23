# Final Project Audit

**Audit date:** 2026-11-23  
**Scope:** source and evidence available in the supplied TimeTracker folder and staged delivery copy. The original Desktop working tree was not modified. Its Git status showed uncommitted tracked changes and untracked project additions; those working-tree files were included in the delivery copy. Git internals were excluded.

## Architecture

The Compose deployment defines seven independently built services: `web`, `gateway`, `api`, `mariadb`, `rabbitmq`, `notifications`, and `reporting`. The browser uses HTTP through the Go Gateway to the central Go API. The API owns authentication, users, timer operations and primary business writes. It publishes events over AMQP to RabbitMQ. Reporting and Notifications consume events independently. Reporting owns a projection table/schema on the same MariaDB server and exposes summaries through HTTP; the authenticated API proxies scoped report requests. Notifications stores events in JSON Lines on a named volume. This is a hybrid distributed architecture, not a fully decomposed microservices system. All containers are configured for one host; MariaDB is shared infrastructure, not a separate database server per service.

## Implemented features verified from source/configuration

- React/TypeScript web application and Go API Gateway.
- Central Go API with authentication, project/time-entry features and RabbitMQ event publishing.
- RabbitMQ topic exchange and durable queues for reporting and notifications.
- Reporting consumer, database projection, health/summary endpoints and API proxy.
- Notifications consumer and JSONL persistence.
- Docker Compose deployment, Dockerfiles, health checks and named data volumes.
- SQL migrations, service tests, k6 scripts, JSON load-test results and an outage walkthrough.
- Architecture and deployment descriptions, report source and presentation outline.

## Requirement status and evidence map

| Requirement | Status | Evidence and limits |
|---|---|---|
| Independent networked components; not only modules | PASS | `docker-compose.yml`, service Dockerfiles and service entrypoints show separately deployed processes. Single-host scope is a limitation. |
| Modern inter-service communication | PASS | HTTP proxy/routing and AMQP publisher/consumers in backend, gateway, reporting and notifications source. |
| User interface/demo interface | PASS | `frontend/src`; Compose exposes the web UI. Live browser workflow not rerun for this package. |
| Reproducible deployment | PARTIAL | Compose configuration validation passed with the example environment file. Compose expects `backend/.env`, which is intentionally excluded; copy `.env.example`, set a JWT secret, then start. Docker engine was unavailable, so runtime deployment was not run. |
| Error handling and failure/unavailability scenario | PARTIAL | Gateway health behavior, reconnecting publisher/consumers and `scripts/demo-broker-outage.ps1`; historical textual notes are retained. Live outage was not rerun for this archive. |
| Functional and integration tests | PARTIAL | Fresh backend and Reporting `go test ./...` passed. Gateway and Notifications compiled successfully and have no test files. RabbitMQ publisher integration was not run because Docker engine was unavailable. Historical `test-results.txt` records an older Notifications build failure before its dependency manifest was corrected. |
| Performance measurement and interpretation | PARTIAL | k6 scripts and JSON results exist; historical measurements are summarized in report. Tests target health/plans, not full timer workload; threshold metadata conflicts with recorded metrics. |
| Technical report with required structure and page limit | PASS | Final Markdown/PDF provided; PDF parses and is within the 20-page limit. |
| Presentation and demonstration | PARTIAL | PDF, PPTX source, Markdown outline and five-minute demo steps included. Live demo still requires local Docker and credentials setup. |
| Individual contributions | PARTIAL | Project documentation names Oussama Essadek and Mohamed Aderak with roles. Git attribution was not audited. Assignment says teams must have 3–4 members; project records identify two. Confirm with instructor. |
| Git history included | FAIL (archive scope) | `.git` is intentionally excluded from the ZIP. Source files and current working-tree additions/changes are included. Submit the GitHub repository separately if history is required. |

## Existing test/evidence notes

Fresh delivery-time tests used Go 1.27.4 with `GOPROXY=off`: backend `go test ./...` passed; Reporting `go test ./...` passed; Gateway and Notifications `go test ./...` compiled successfully and reported no test files. The RabbitMQ integration test was not run because no Docker engine/broker was available. Compose configuration validation passed, but this is not a runtime deployment. An older `test-results.txt` records an earlier Notifications dependency failure; current `notifications/go.mod` declares the dependency and compiles. Retained k6 results are historical observations and their threshold metadata is internally inconsistent with recorded metrics. No claim of a new successful runtime deployment or failure experiment is made.

## Known limitations / remaining actions

1. Create `backend/.env` from the example and set a local development JWT secret before Compose startup.
2. Run a clean Docker Compose deployment and verify the frontend, gateway, API, reporting and notification flows on a machine with Docker available.
3. Run the RabbitMQ-to-Reporting/Notifications integration scenarios and record dated evidence.
4. Re-run controlled k6 tests with verified thresholds and document hardware, duration, workload and latency percentiles.
5. Confirm the two-member team against the assignment's 3–4-person rule with the professor.
6. Submit/link the Git repository through Classroom separately if its history is required; `.git` is excluded from this archive.

## Audit conclusion

The supplied working tree provides a substantial distributed-system prototype and source-level evidence for its service architecture. The archive includes the available historical artifacts and newly generated report/presentation deliverables. The ZIP integrity and extracted contents are verified. It is **not represented as freshly runtime-deployed** because the Docker engine was unavailable in this delivery session.
