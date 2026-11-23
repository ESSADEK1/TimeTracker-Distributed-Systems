# TimeTracker — Final Presentation Source

**Timing:** 10-minute presentation + 5-minute demonstration.

## Slide 1: TimeTracker

Distributed systems project | Master IISE | Ibn Zohr University

**Speaker note:** Oussama Essadek · Mohamed Aderak

## Slide 2: Problem and goals

Keep time tracking responsive while independent components process reports and event records asynchronously.

**Speaker note:** Demonstrate network communication, deployment, selected failure behavior and measurable experiments.

## Slide 3: Architecture at a glance

Browser → React frontend → Go API Gateway → Main Go API → MariaDB

**Speaker note:** Main API → RabbitMQ → Reporting Service + Notifications Service. Seven Compose services; hybrid distributed architecture.

## Slide 4: Component responsibilities

Main API: authentication, users, timers and primary records. Gateway: HTTP routing. Reporting: event projection and scoped summaries. Notifications: JSONL event records.

**Speaker note:** MariaDB is one server with service-owned data areas. RabbitMQ carries asynchronous events.

## Slide 5: Communication and event flow

Synchronous: HTTP from browser through gateway to API; authenticated API proxy to Reporting.

**Speaker note:** Asynchronous: API publishes persistent AMQP events; durable queues route to consumers; Reporting acknowledges after database write.

## Slide 6: Deployment

Docker Compose starts web, gateway, api, mariadb, rabbitmq, notifications and reporting.

**Speaker note:** Local setup: copy backend/.env.example to backend/.env, set a development JWT secret, then docker compose up -d --build.

## Slide 7: Testing and evidence

Backend and Reporting Go tests passed in the delivery run; Gateway and Notifications compile and contain no test files.

**Speaker note:** The RabbitMQ integration scenario was not run because Docker was unavailable. Historical results and k6 JSON remain in evidence.

## Slide 8: Failure experiment

Walkthrough: stop RabbitMQ, keep API running, save and stop a timer, restart broker, inspect API/Reporting logs and refresh report.

**Speaker note:** Not rerun for this archive because the Docker engine was unavailable. Pending events are buffered in API memory.

## Slide 9: Performance observations

Historical k6 stress runs: API 7,710 req/s, p95 15.083 ms; Gateway 2,845 req/s, p95 30.891 ms.

**Speaker note:** Health/plans endpoints only; non-controlled runs; thresholds conflict with metrics. Treat as observations, not capacity limits.

## Slide 10: Limitations and next steps

Single-host deployment; shared MariaDB server; no transactional outbox or exactly-once processing; notification disk sync not guaranteed.

**Speaker note:** Repeat controlled tests, verify live failure demo, and consider outbox and idempotent consumer improvements.

## Slide 11: Contributions and conclusion

Oussama: distributed architecture, infrastructure, RabbitMQ, integration, failure/performance evaluation and documentation. Mohamed: full-stack application work.

**Speaker note:** Assignment requires 3–4 students; project names two. Confirm this discrepancy with the instructor. Demo: 5 minutes after the 10-minute presentation.