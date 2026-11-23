# Final Delivery Checklist

| Requirement | Location | Test/evidence | Status | Remaining action |
|---|---|---|---|---|
| Complete application source | `backend/`, `gateway/`, `reporting/`, `notifications/`, `frontend/` | Source inventory | PASS | None |
| Docker Compose and Dockerfiles | `docker-compose.yml`, service `Dockerfile`s | `docker compose config --quiet` passed; Docker daemon unavailable | PARTIAL | Run Compose on recipient host |
| Database migrations and reporting schema | `backend/internal/db/migrations/`, `reporting/init.sql` | Source files present | PASS | None |
| RabbitMQ setup and event consumers | `docker-compose.yml`, Go source | Exchange, durable queues and consumer source present | PASS | Re-run live integration verification |
| Safe environment template | `backend/.env.example` | Template included; `.env` excluded | PASS | Copy template and set local JWT secret |
| README/setup instructions | `README.md`, `docs/deployment.md`, `docs/FINAL_HANDOVER.md` | Files included | PASS | Follow local setup steps |
| Final technical report Markdown/PDF | `docs/report-final.md`, `docs/TimeTracker_Final_Technical_Report.pdf` | PDF parses and is within 20-page limit | PASS | Review academic/team details before submission |
| Final presentation PDF and source | `docs/TimeTracker_Final_Presentation.pdf`, `.pptx`, `presentation-final.md` | PDF parses; slide count recorded in manifest | PASS | Present and run live demo |
| Architecture diagrams | `docs/architecture-final.svg/.png/.mmd`, `docs/deployment-final.svg/.png/.mmd` | Rendered diagrams and editable sources included; logical diagram embedded in report and presentation | PASS | None |
| Unit/functional/integration tests | Go test files, `tests/`, `reporting/main_test.go` | Fresh backend + Reporting tests passed; Gateway + Notifications compile (no tests); broker integration not run | PARTIAL | Verify integration with RabbitMQ |
| Test and performance scripts | `scripts/`, `loadtest/` | Scripts/results included | PASS | Controlled repeat run recommended |
| Experimental evidence/logs | `docs/evidence/` | Historical evidence retained | PARTIAL | Add fresh dated runtime logs |
| Final audit/checklist/handover | `docs/FINAL_PROJECT_AUDIT.md`, this file, `docs/FINAL_HANDOVER.md` | Included | PASS | Confirm manual items |
| Deployment verified from clean archive | Compose instructions | Not run during packaging | NOT VERIFIED | Deploy after extracting ZIP |
| ZIP extracted and contents checked | `DELIVERY_CONTENTS.txt` | 180 entries; extracted file names, sizes and SHA-256 hashes match the staged tree; archive CRC passed | PASS | None |

## Assignment requirements

The assignment PDF is the authority. It specifies an independent distributed architecture, service/network communication, deployment and experiments, tests, report sections with a 20-page maximum, PDF presentation, contribution identification, and a 10-minute presentation plus 5-minute demonstration. Its team-size rule is 3–4 students; the supplied project identifies two members. That discrepancy is disclosed in the audit and report.
