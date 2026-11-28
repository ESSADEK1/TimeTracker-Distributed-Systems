# Dépannage

- Docker Desktop must use Linux containers. If `docker info` cannot connect, start Docker Desktop before running the student workflow.
- If a port is occupied, check 5173, 9090, 9100, 9200, and 15672, then stop the conflicting program.
- For unhealthy services, inspect `docker compose ps` and `docker compose logs --tail 100 core-service time-service gateway reporting notifications`.
- If JWT validation fails, confirm Core and Time use the same `JWT_SECRET`, with at least 32 characters, then rebuild the images.
- If Time authorization returns 503 after Core was stopped, restore Core; the expired membership cache correctly fails closed.
- If Reporting is empty, inspect `docker compose logs time-service rabbitmq reporting notifications`; check database migrations, the shared RabbitMQ credentials, outbox relay confirms, and consumer queue health.
- If k6 returns 429 responses, run the full `scripts/run-all.ps1` workflow or set the documented isolated-run limits before running the load script on its own.
- If generated graphs still say NOT EXECUTED, verify the raw JSON files exist under `artifacts/experiments/` and rerun `python scripts/generate-results.py`.
