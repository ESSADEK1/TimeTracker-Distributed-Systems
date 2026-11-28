# Experiments - NOT EXECUTED in this archive preparation

The outbox relay, membership TTL cache, Core read migration, and consumer idempotency are implemented and covered by local Go unit tests. No Docker, Compose runtime, RabbitMQ, MariaDB, E2E, F1-F5, k6, event-latency, or replica experiment was run in this session. The student must run the scripts and preserve their timestamped raw files before replacing these statuses.

| Scenario | Recovery time | Entries written | Events delivered | Result |
|---|---:|---:|---:|---|
| Authenticated E2E | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |
| F1 RabbitMQ stopped | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |
| F2 Reporting stopped | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |
| F3 Core stopped before and after membership TTL | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |
| F4 Time Service killed during activity | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |
| F5 duplicate event delivery | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |
| k6 at 10/50/100/200 VUs, 3 repetitions each | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |
| Stop-to-projection event latency, at least 50 samples | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |
| One versus two Time Service replicas | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |

The runners are `scripts/run-all.ps1` (Windows) and `scripts/run-all.sh` (Bash). They write raw JSON/text under `artifacts/experiments/`. After the run, execute `python scripts/generate-results.py`; absent or incomplete measurements remain NOT EXECUTED.
