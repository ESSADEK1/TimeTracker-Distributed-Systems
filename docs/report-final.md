# TimeTracker â€” Final Technical Report

**Module:** Distributed and Distributed Systems (2026)
**Program:** Master d'Excellence â€” IISE
**Institution:** Ibn Zohr University
**Professor:** Youssef EL HABOUZ
**Team:** Oussama Essadek, Mohamed Aderak

## Abstract

TimeTracker is a project and time-tracking web application extended with independently deployed services. A Go API Gateway routes synchronous HTTP requests to a Go business API. The API stores primary data in MariaDB and publishes events through RabbitMQ. Independent Reporting and Notifications consumers build a reporting projection and a persistent JSONL event record. This report describes the implemented hybrid distributed architecture, deployment, tests and retained experimental observations, including the limits of the available evidence.

## 1. Introduction and problem

The project explores how a time-tracking application can coordinate independent networked components while keeping the primary timer workflow responsive. The distributed design separates request routing, core business operations and asynchronous read-side processing. It also makes broker, consumer and network failures visible engineering concerns. The application domain is time tracking; the assignment permits subjects outside agriculture when approved by the instructor.

## 2. Related concepts and technology choices

HTTP/REST provides request-response communication for browser operations and authenticated report queries. AMQP through RabbitMQ decouples event publication from reporting and notification consumers. Go is used for the API, gateway and consumers; React with TypeScript provides the user interface; MariaDB stores the primary records and a separate reporting projection schema; Docker Compose defines the local multi-container environment; k6 scripts and JSON result files capture load observations. These tools are documented by their respective upstream projects in the references.

## 3. Software architecture

The implementation is a hybrid distributed system, not a fully decomposed microservices suite. The frontend, gateway, central API, MariaDB server, RabbitMQ broker, Reporting Service and Notifications Service are separately deployed Compose services. The central API retains authentication, user and timer business logic. The API owns writes to the primary application tables. Reporting owns its projection table in a separate schema on the same MariaDB server. Notifications persist consumed event records as JSONL on a named volume. The architecture and deployment diagrams are included as SVG/PNG with editable Mermaid sources.

## 3.1 Communication and event flow

For a timer operation, the browser sends HTTP through the Gateway to the main API. The API updates the primary data and publishes a timer event to the timetracker.events topic exchange. RabbitMQ routes messages to durable reporting and notification queues. Reporting consumes time_entry.created and timer.stopped events, stores an idempotent projection keyed by event type and entry ID, and serves summaries over HTTP. The main API authenticates and scopes report requests before proxying them. Notifications consumes events and appends records to JSONL.

## 3.2 Data and deployment

Docker Compose defines seven services: web, gateway, api, mariadb, rabbitmq, notifications and reporting. Persistent named volumes hold MariaDB data, RabbitMQ state, uploads and notification records. Reporting uses the existing MariaDB server and a service-owned reporting table; this is separate data ownership, not a separate database server. All services in the supplied Compose file run on one host, so the deployment does not provide host-level high availability.

## 4. Implementation

The project retains the existing application and adds reporting event consumption, a reporting HTTP API and an authenticated API proxy. The broker exchange and queues are durable, published events are marked persistent, and the publisher uses confirms. Reporting acknowledges messages after successful database writes and uses a unique key to avoid duplicate projection rows. Notification persistence is local JSON Lines. The API has a bounded in-memory publisher queue: events not yet delivered to RabbitMQ can be lost if the API process exits. Exactly-once processing and a transactional outbox are not implemented.

## 5. Deployment and operation

Prerequisites: Docker Desktop with Compose, and a local development JWT secret. From the project root, copy backend/.env.example to backend/.env, replace the placeholder JWT_SECRET with a random value of at least 32 characters, then run docker compose up -d --build and inspect docker compose ps and docker compose logs. The Compose file supplies container-to-container database and broker URLs. Browser access is at http://127.0.0.1:5173; the Gateway is at port 9090, Notifications at 9100, Reporting at 9200 and RabbitMQ management at 15672. Stop with docker compose down. Do not use `down -v` where retained local data matters.

## 6. Tests and experimental evaluation

The source tree contains Go unit tests for API, authentication and plan logic, a publisher integration test that requires TEST_AMQP_URL, Reporting Service tests, deployment health checks in retained logs, a broker-outage walkthrough, and k6 baseline/stress scripts with JSON result files. Fresh delivery-time `go test ./...` runs passed for backend and Reporting; Gateway and Notifications compiled successfully and have no test files. The RabbitMQ publisher integration test was not run because no broker was available. An older transcript records a Notifications build failure before its current module requirement was present; the present package now compiles. Docker Compose configuration validation passed, but Docker Desktop's engine was unavailable, so containers and live integration/failure flows were not verified.

## 6.1 Performance results and interpretation

Retained k6 JSON files report these historical observations: baseline API 7,804 requests, 156.02 requests/s, 1.323 ms average and 2.209 ms p95; baseline Gateway 7,588 requests, 151.62 requests/s, 2.832 ms average and 5.478 ms p95; stress API 385,522 requests, 7,710.30 requests/s, 4.804 ms average and 15.083 ms p95; stress Gateway 142,240 requests, 2,844.76 requests/s, 13.777 ms average and 30.891 ms p95. The scripts exercise health and plans endpoints, not a complete authenticated timer workload. Runs were not controlled identical-condition benchmarks. Stored threshold metadata is inconsistent with the recorded metrics, so these figures are observations, not verified capacity limits.

## 6.2 Failure scenario

The repository includes a PowerShell walkthrough that stops RabbitMQ while leaving the API running, exercises a timer operation, restarts RabbitMQ, checks API/Reporting logs and refreshes the distributed report. The live scenario was not rerun for this archive because the Docker engine was unavailable. The API publisher buffer is in memory, so an API restart during broker unavailability can lose undelivered events. A retained historical testing document describes notification consumer recovery from a durable queue; the delivery archive preserves the associated textual test artifacts.

## 7. Limitations and future work

The deployment is single-host and Reporting shares the MariaDB server with the main API. Publisher buffering is in memory, duplicate event delivery remains possible, exactly-once delivery is not guaranteed, and notification writes do not establish physical disk synchronization. Performance runs need controlled repeatability and corrected threshold interpretation. Further work could add a transactional outbox, idempotent notification handling, independent database infrastructure where justified, automated end-to-end tests, centralized observability and a reproducible benchmark environment.

## 8. Conclusion and references

The project demonstrates independent deployable components and both synchronous and asynchronous communication, along with projections and selected failure handling. The evidence supports an educational hybrid distributed-system prototype, with the limits above stated explicitly. References: Go documentation (https://go.dev/doc/); RabbitMQ documentation (https://www.rabbitmq.com/docs); Docker Compose documentation (https://docs.docker.com/compose/); MariaDB documentation (https://mariadb.com/docs/); k6 documentation (https://grafana.com/docs/k6/latest/); React documentation (https://react.dev/).

## Individual contributions

Project records identify two members. Oussama Essadek is credited in the supplied documentation with distributed architecture, backend distributed services, Docker deployment, RabbitMQ integration, testing and failure-recovery experiments, performance evaluation, documentation and integration. Mohamed Aderak is credited with full-stack development, frontend and backend application work. The assignment requires teams of 3â€“4; this two-member discrepancy must be confirmed with the instructor. These contribution statements are based on supplied project documentation; Git attribution was not audited in this delivery task.
