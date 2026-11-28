# Phase 0 — Project Analysis

**Authority:** the professor's 2026 Systèmes Répartis et Distribués assignment PDF. It asks for independent components that communicate over a network, an appropriate modern communication mechanism, reproducible deployment, functional/integration tests, a real failure experiment, measured performance, a report (maximum 20 pages), a PDF presentation, a demonstration, and identifiable member contributions. It also specifies teams of 3–4 and a 10-minute presentation plus 5-minute demonstration.

## Reused from the supplied archive

- Existing React/TypeScript application and its API contracts.
- Go API, Go reverse-proxy gateway, RabbitMQ publisher and the Reporting and Notifications consumers.
- MariaDB schema/migrations, Dockerfiles and Compose wiring.
- Existing unit tests, test and experiment scripts, k6 source/result files, retained evidence, screenshots, and report/presentation source materials.

The supplied ZIP has no `.git` directory, so no original commit history is available for contribution attribution. The source archive is retained unchanged in Downloads; this isolated working copy is the only copy modified here.

## Changes completed in this revision

1. Core and Time are separate services behind the path-aware Gateway; time-entry storage and routes belong to Time.
2. Core, Time, and Reporting use separate MariaDB databases and volumes.
3. Time validates JWTs, uses a configurable membership cache, and writes stable event IDs to its transactional outbox.
4. Reporting and Notifications deduplicate by `event_id`, persist before ACK, and reject poison events to the configured dead-letter path.
5. Core time-dependent views read from Time; the existing frontend contract is routed through Gateway.
6. Timestamped experiment scripts, test records, requirements matrix, French report, presentation, and student handover instructions are included. Live experiments remain NOT EXECUTED until run by the student.

## Risks and constraints

- Core dashboards, project/task summaries, member totals, admin statistics, and reports have been migrated to Time API reads; the initial Core time table and seed path were removed.
- Project/task snapshots are returned by Core's internal reference endpoint. Cached membership supports a Core outage only until TTL expiry, then the API fails closed with JSON 503.
- The outbox is at-least-once: a crash after broker confirmation and before marking a row sent can cause redelivery. Consumers deduplicate by stable event ID.
- Docker-dependent builds, health checks and experiments are left for the student as requested; no live result is claimed.
- Project documents name Oussama Essadek and Mohamed Aderak, while the assignment requires 3–4 people. The TD/TP group and group leader are not supplied. These fields remain explicit TODOs for the team and instructor.
- The supplied ZIP has no original Git history; contribution records must be based on real student work and commits, not inferred authorship.

## Acceptance approach

Use source-level Go unit tests and frontend build checks where dependencies permit; validate Compose configuration from a clean environment template. Run Docker-based integration/failure/performance experiments only when the engine is actually available. Keep raw machine-readable evidence for every measurement and mark other gates NOT EXECUTED in the report and requirements matrix.
