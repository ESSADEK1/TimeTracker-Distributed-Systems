# Requirements matrix

Implementation state and experiment status for this archive. Measured values are generated only from `artifacts/experiments/`; the archived `evidence/` folder is explicitly pre-split.

| Requirement | Implementation / evidence | Status |
|---|---|---|
| Time Service owns time entries | `time-service/`; entry writes and event outbox share a transaction | IMPLEMENTED |
| Membership cache with TTL and 503 fallback | `time-service/cmd/server/membership.go`; unit tests | IMPLEMENTED |
| Outbox relay with publisher confirms and retry | `time-service/cmd/server/outbox.go`; unit tests | IMPLEMENTED |
| Consumer event_id idempotency and commit-before-ACK | `reporting/`, `notifications/`; unit tests | IMPLEMENTED |
| Core time views read Time Service | dashboard, reports, project/task/member summaries | IMPLEMENTED |
| Docker runtime and authenticated E2E | Timestamped `*-e2e.json` | NOT EXECUTED |
| F1 RabbitMQ stopped | `artifacts/experiments/failures/` | NOT EXECUTED |
| F2 Reporting stopped | `artifacts/experiments/failures/` | NOT EXECUTED |
| F3 Core stopped across membership TTL | `artifacts/experiments/failures/` | NOT EXECUTED |
| F4 Time Service restart | `artifacts/experiments/failures/` | NOT EXECUTED |
| F5 duplicate delivery | `artifacts/experiments/failures/` | NOT EXECUTED |
| Authenticated k6 at 10/50/100/200 VUs, 3 repetitions | `artifacts/experiments/performance/` JSON | NOT EXECUTED |
| Event latency, minimum 50 samples | `artifacts/experiments/event-latency-*.json` | NOT EXECUTED |
| One versus two Time Service replicas | `artifacts/experiments/replicas/` JSON | NOT EXECUTED |
| Compose configuration review | Read-only review; Docker commands not run here | REVIEWED, NOT EXECUTED |
| Technical report and presentation | `docs/rapport-final.pdf`, `docs/presentation.pdf`, `.pptx` | GENERATED FROM AVAILABLE RAW FILES |
| Go unit suite: core-service | `core-service/`: `go test ./...` | PASS |
| Go unit suite: time-service | `time-service/`: `go test ./...` | PASS |
| Go unit suite: gateway | `gateway/`: `go test ./...` | PASS |
| Go unit suite: reporting | `reporting/`: `go test ./...` | PASS |
| Go unit suite: notifications | `notifications/`: `go test ./...` | PASS |

## Raw measurements

See [results-tables.md](results-tables.md). If a raw experiment is absent or incomplete, its table and graphs display NOT EXECUTED.
