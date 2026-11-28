# Tests and experiments

Run the steps below in order from the repository root. No experiment result is considered complete unless its timestamped raw output is saved under `artifacts/experiments/`.

## Prerequisites

- Windows 10/11, PowerShell 7, Docker Desktop using Linux containers, and Docker Compose v2.
- Go version declared by the project modules, Python 3.10+, Node.js/npm, and `k6` on `PATH`.
- Python document dependencies: `python -m pip install -r docs/requirements.txt`.
- The `run-all.ps1` runner needs an available Docker Engine and free ports 5173, 9090, 9100, 9200, and 15672.

## Exact command order (Windows)

1. Configure the development environment and replace the example secrets in `.env`:

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

2. Run the Go unit suite in each module. These tests use local fakes and do not start service containers:

   ```powershell
   foreach ($module in @('core-service','time-service','gateway','reporting','notifications')) {
     Push-Location $module
     go test ./...
     if ($LASTEXITCODE -ne 0) { throw "Go tests failed in $module" }
     Pop-Location
   }
   ```

3. Set a temporary password used only for generated load-test accounts, then run the full student workflow:

   ```powershell
   $env:TEST_PASSWORD = 'Choose-A-Temporary-Run-Password'
   .\scripts\run-all.ps1
   ```

   The runner validates Compose, builds and starts the stack, waits for health, runs authenticated E2E, F1–F5, k6 at 10/50/100/200 VUs with three repetitions each, collects at least 50 stop-to-projection samples, compares one and two Time Service replicas, then records host details. It writes timestamped raw files in `artifacts/experiments/`. It temporarily adjusts the auth and Gateway rate limits in `.env`, restores the original file, and recreates those services at the end.

4. Generate the graphs, Markdown/LaTeX tables, requirements matrix, report PDF (maximum 20 pages), and presentation PDF/PPTX from the collected raw files:

   ```powershell
   npm --prefix docs install
   python -m pip install -r docs/requirements.txt
   python scripts/generate-results.py
   ```

5. Shut down the student-run stack when finished:

   ```powershell
   docker compose down
   ```

The Bash entry point is `bash scripts/run-all.sh`; it requires Docker, `pwsh`, `k6`, and the same `TEST_PASSWORD` environment variable. Both runners invoke the PowerShell experiment scripts to keep the collection logic shared.

## Output and interpretation

- k6 summaries: `artifacts/experiments/performance/` (12 JSON files at the default settings).
- F1–F5: `artifacts/experiments/failures/`.
- Event latency: `artifacts/experiments/event-latency-*.json`.
- Replica comparison: `artifacts/experiments/replicas/`.
- Host details and transcripts: `artifacts/experiments/` and each experiment subfolder.
- Generated plots/tables: `docs/results/`; generated report, matrix, and presentation: `docs/`.

The result generator reads only `artifacts/experiments/`. It ignores archived `evidence/` data. Missing or incomplete measurements appear as **NOT EXECUTED**, not as sample values.

## Troubleshooting

- **Docker engine unavailable:** start Docker Desktop, switch to Linux containers, then check `docker info`. The run script does not start a daemon.
- **Compose health wait times out:** run `docker compose ps` and `docker compose logs --tail 100 core-service time-service gateway reporting notifications`; check ports and the `.env` DSNs/secrets.
- **401/403 in the authenticated chain:** clear stale browser cookies, use the Gateway URL, and check that `JWT_SECRET` and `CORE_SERVICE_TOKEN` match across Core and Time.
- **Membership 503:** confirm Core is healthy and `TIME_SERVICE_URL` / `CORE_SERVICE_URL` resolve to Compose service names. With Core stopped, an expired membership cache correctly returns 503.
- **RabbitMQ connection or F1 recovery failure:** check the configured `RABBITMQ_USER` and `RABBITMQ_PASSWORD` match in all services; inspect `docker compose logs rabbitmq time-service reporting notifications`.
- **k6 rate limit or missing binary:** install k6 and keep `TEST_PASSWORD` set. The full runner adjusts configured rate limits for its run; if running `run-performance.ps1` alone, set the documented limits in `.env` and recreate Core/Gateway first.
- **Report still says NOT EXECUTED:** confirm the raw JSON files exist under the documented experiment folders, then rerun `python scripts/generate-results.py`.
