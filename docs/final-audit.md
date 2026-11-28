# Final audit for this archive

## Implemented

- Time Service owns time entries, caches membership with configurable TTL, writes outbox events in the entry transaction, and relays with publisher confirms and retry.
- Reporting and Notifications deduplicate `event_id`, persist before ACK, and reject poison messages to the configured DLQ path.
- Core time views and reports read from Time Service; Core's duplicated time routes/schema/seed path have been removed.
- Unit tests cover the new Time Service cache/outbox behavior and consumer idempotency.
- Timestamped student scripts, raw-driven report generation, and troubleshooting instructions are included.

## Verified in this preparation session

- `go test ./...` passed in `core-service`, `time-service`, `gateway`, `reporting`, and `notifications`. Exact console output is in `artifacts/test-results/20261128-session-go-tests.json`.
- PowerShell syntax parsing passed for all `.ps1` files. The presentation generator passed Node syntax checking. The generated report PDF has six pages; the generated presentation contains nine slides; the PPTX package XML is valid.
- Compose and Docker files were reviewed by reading their contents. No Docker, Docker Compose, RabbitMQ, MariaDB, or container command was run here.
- Current experiment output folders contain no new raw runs. The generated charts, tables, report, presentation, and matrix therefore say NOT EXECUTED for those measurements.

## Must be run by the student

- Docker image build, Compose health checks, authenticated E2E, live RabbitMQ/MariaDB, F1-F5, all k6 runs, 50+ event-latency samples, and the one-versus-two-replica comparison.
- Follow the exact order in `README.md` and `docs/testing.md`. Then run `python scripts/generate-results.py` to refresh every derived artifact from the saved raw files.

## Historical evidence

The source archive's 38.2 ms event-latency median and 30.77 ms authenticated k6 p95 were measured before the service split. They are labeled in `evidence/README.md` and are excluded from new results.
