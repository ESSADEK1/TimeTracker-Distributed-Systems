# Final Handover

## Architecture

Seven Docker Compose services run on a single host: React/Nginx web, Go Gateway, central Go API, MariaDB, RabbitMQ, Reporting Service and Notifications Service. The API owns core business operations and publishes timer/time-entry events. RabbitMQ routes events to Reporting and Notifications. Reporting builds a service-owned projection schema on the shared MariaDB server and serves summaries through an authenticated API proxy. Notifications persists event records as JSONL.

## Start from a clean extraction

In PowerShell, from the extracted `TimeTracker` directory:

```powershell
Copy-Item backend/.env.example backend/.env
notepad backend/.env
```

Replace `JWT_SECRET` with a random development-only secret of at least 32 characters. Then run:

```powershell
docker compose up -d --build
docker compose ps
docker compose logs --tail 100
```

Open the frontend at `http://127.0.0.1:5173`. Service endpoints are listed in the README. Keep named volumes if you want the local database and event records to persist; `docker compose down -v` deletes them.

## Tests and demonstrations

```powershell
cd backend; go test ./...; cd ..
cd reporting; go test ./...; cd ..
cd notifications; go test ./...; cd ..
```

For the publisher integration test, set `TEST_AMQP_URL` to a reachable RabbitMQ URL and run the command in `README.md`. Reporting integration tests require `TEST_REPORTING_DSN` and `TEST_AMQP_URL` (see `reporting/README.md`). The failure walkthrough is `scripts/demo-broker-outage.ps1`; keep the API running during broker downtime because its pending queue is in memory. Run k6 using the scripts in `loadtest/` and retain the generated JSON with environment details.

Delivery-time verification: backend and Reporting Go test suites passed; Gateway and Notifications compiled and have no test files. Compose configuration validation passed. Docker Desktop was unavailable, so publisher-to-broker integration and live deployment/failure demonstration remain to be run.

Suggested five-minute demonstration: show the UI and distributed report; stop RabbitMQ; create and stop a timer while API stays running; restart RabbitMQ; inspect API/Reporting logs; refresh the report; explain the in-memory event-buffer limitation.

## Deliverables and evidence

- Report source/PDF: `docs/report-final.md`, `docs/TimeTracker_Final_Technical_Report.pdf`
- Presentation PDF/source: `docs/TimeTracker_Final_Presentation.pdf`, `docs/TimeTracker_Final_Presentation.pptx`, `docs/presentation-final.md`
- Architecture diagrams: `docs/architecture-final.mmd`, `docs/deployment-final.mmd`
- Historical test/performance evidence: `docs/evidence/`
- Audit/checklist: `docs/FINAL_PROJECT_AUDIT.md`, `docs/FINAL_DELIVERY_CHECKLIST.md`

## Limitations and manual tasks

- Compose configuration and source-level Go tests passed as described above, but live deployment and broker integration were unavailable during archive preparation; verify runtime after extraction.
- Existing k6 results are historical observations, mainly health/plans endpoints. Stored threshold metadata is inconsistent with metric values.
- API event buffering is in memory; no transactional outbox or exactly-once processing is implemented.
- Single-host Compose and shared MariaDB do not establish high availability or database isolation per service.
- Confirm the two-member team against the assignment's 3–4-member requirement with the instructor.
- `.git` is excluded from the archive; submit the repository URL separately if the course requires history.
