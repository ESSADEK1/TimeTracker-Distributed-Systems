# Testing

## Unit tests

Each service is its own Go module:

```bash
for m in core-service time-service gateway reporting notifications; do
  (cd "$m" && go test ./...)
done
```

They use local fakes and need no containers. They cover plan limits and authentication (Core), the membership cache and outbox relay (Time), request routing and rate limiting (Gateway), and consumer idempotency (Reporting, Notifications).

Optional integration tests, skipped unless the environment variable is set (they need a running RabbitMQ and/or MariaDB):

- Core publisher → RabbitMQ: `TEST_AMQP_URL`
- Reporting → RabbitMQ → MariaDB: `TEST_REPORTING_DSN`, `TEST_AMQP_URL`
- Core API against MariaDB: `TEST_DB_DSN` (**wipes** the target database)

## Scripts

The scripts are written for PowerShell 7 and need a running stack (`docker compose up -d --build`). k6 is required for load tests. Raw output is written to `artifacts/` (git-ignored).

| Script | What it does |
|---|---|
| `scripts/run-all-tests.ps1` / `.sh` | Go unit tests for all modules, then Compose validation and the end-to-end chain |
| `scripts/integration-chain.ps1` | Register → start/stop a timer → check the reporting projection → check the notification journal |
| `scripts/run-failure-experiments.ps1` | Failure scenarios F1–F5 (see below) |
| `scripts/run-performance.ps1` | Authenticated k6 load test at 10, 50, 100 and 200 virtual users, 3 repetitions each |
| `scripts/measure-event-latency.ps1` | At least 50 samples of timer-stop → projection latency |
| `scripts/compare-replicas.ps1` | One versus two Time Service replicas under the same load |
| `scripts/run-all.ps1` / `.sh` | The whole suite above, adjusting rate limits for the run and restoring `.env` afterwards |
| `scripts/demo-broker-outage.ps1` | Interactive RabbitMQ outage demo |
| `scripts/summarize-results.py` | Fills the measured-results section of `docs/results.md` from `artifacts/experiments/` |
| `scripts/plot-performance.py` | Plots k6, latency and replica results (`pip install -r scripts/requirements-plots.txt`) |
| `scripts/publish-results.py` | Copies raw evidence to `docs/results/`, draws the charts, updates `docs/results.md` (see [performance.md](performance.md)) |
| `scripts/git-contributions.py` | Summarises commits per author from `git log` (run it in your clone) |
| `scripts/check-deliverables.py` | Checks the repository against the brief's deliverables list |
| `scripts/k6/authenticated-timer.js` | The k6 workload used by the performance scripts |

Typical full run:

```powershell
Copy-Item .env.example .env
$env:TEST_PASSWORD = 'choose-a-temporary-password'   # used only for generated k6 accounts
.\scripts\run-all.ps1
python scripts/summarize-results.py   # updates docs/results.md
```

## Failure scenarios

| ID | Scenario | Expected result |
|---|---|---|
| F1 | Stop RabbitMQ, write an entry, restart the broker | Entry saved; event delivered after recovery; no loss |
| F2 | Stop Reporting, write an entry, restart it | Backlog is projected after restart |
| F3 | Stop Core, call Time before and after the cache TTL | `200` while cached, JSON `503` after expiry |
| F4 | Kill the Time Service during activity | State and pending events survive; delivery resumes |
| F5 | Re-publish an event with an existing `event_id` | Duplicate ignored by the consumers |

Recorded results: [results.md](results.md).

## Continuous integration

`.github/workflows/ci.yml` runs `go vet` and `go test` for every Go module, lints and builds the frontend, and validates and builds the Compose stack on each push and pull request.
