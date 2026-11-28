# TimeTracker Distributed Final

This archive contains the updated service split and student-run experiment workflow. Core owns accounts and workspace membership; Time Service owns time entries; Reporting and Notifications consume durable events. The report and presentation are generated from experiment files and show **NOT EXECUTED** wherever current raw measurements are absent.

## Prerequisites

- Windows with PowerShell 7, Docker Desktop in Linux-container mode, and Docker Compose v2.
- Go for local unit tests; Python 3.10+, Node.js/npm, and `k6` on `PATH` for result generation and load tests.
- Ports 5173, 9090, 9100, 9200, and 15672 available.

## Run everything in order (Windows)

From this folder:

```powershell
Copy-Item .env.example .env
notepad .env
```

Replace the development JWT, database, RabbitMQ, and internal-service token values in `.env`. Then run all Go unit suites:

```powershell
foreach ($module in @('core-service','time-service','gateway','reporting','notifications')) {
  Push-Location $module
  go test ./...
  if ($LASTEXITCODE -ne 0) { throw "Go tests failed in $module" }
  Pop-Location
}
```

Set the temporary password for generated k6 accounts and run the student's Docker workflow:

```powershell
$env:TEST_PASSWORD = 'Choose-A-Temporary-Run-Password'
.\scripts\run-all.ps1
```

The script validates Compose, builds and starts services, waits for health, runs authenticated E2E and F1–F5, executes k6 at 10/50/100/200 virtual users with three repetitions, gathers at least 50 event-latency samples, compares one versus two Time Service replicas, and records host details. Raw output is saved with UTC timestamps in `artifacts/experiments/`.

Generate deliverables from those raw files and stop the stack:

```powershell
npm --prefix docs install
python -m pip install -r docs/requirements.txt
python scripts/generate-results.py
docker compose down
```

The Bash runner is `bash scripts/run-all.sh`; it requires Docker, `pwsh`, `k6`, and the same `TEST_PASSWORD` variable. See [docs/testing.md](docs/testing.md) for the full sequence and troubleshooting.

## Open the app

After the stack is healthy, use `http://localhost:5173`; the API Gateway is at `http://localhost:9090`. Create a new account in the application. No sample login is claimed as verified.

## Current verification state

All five Go module suites have been run in this preparation session and their console output is saved in `artifacts/test-results/20261128-session-go-tests.json`. Docker, Compose runtime, RabbitMQ, authenticated E2E, F1–F5, k6, event-latency, and replica experiments were not run here. Those remain **NOT EXECUTED** until run by the student.

The source archive's historical measurements are labeled as measured before the service split in [evidence/README.md](evidence/README.md). They are not current-architecture results.

## Troubleshooting

- If Docker is unavailable, start Docker Desktop in Linux-container mode and confirm `docker info` works before running the workflow.
- For unhealthy services, inspect `docker compose ps` and `docker compose logs --tail 100 core-service time-service gateway reporting notifications`.
- Check that `.env` credentials match across service DSNs and RabbitMQ settings. Core and Time must share the JWT secret and internal service token.
- A membership request returns JSON 503 when Core is down and the cached membership has expired; restore Core and retry.
- If k6 is not found, install it and reopen the terminal so it is on `PATH`. Keep `TEST_PASSWORD` set for the whole run.
- If generated outputs still say NOT EXECUTED, check for timestamped JSON under `artifacts/experiments/` and run the result generator again.
