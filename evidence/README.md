# Historical verification evidence — measured before the service split

Everything in this folder is archived evidence from the pre-split architecture. In particular, the event-latency median of 38.2 ms and authenticated k6 p95 of 30.77 ms were measured before the service split. They are historical context only and must never be presented as results of the new architecture. The current report generator excludes this folder and reads only `artifacts/experiments/`.

Collected 23 November 2026 on Windows with Go 1.27.4, Docker CLI 29.9.3, and Docker Compose 5.7.0.

- `go test ./...` passed in backend, gateway, notifications, and reporting. See `go-test-results.json` and the per-module text logs.
- Reporting's RabbitMQ/MariaDB integration test and the API's RabbitMQ publisher integration test were attempted against localhost test endpoints. Both failed with connection refused because no MariaDB or RabbitMQ service was running. See `integration-test-results.json` and the two integration-test logs.
- The integration-chain and 20-sample latency scripts were attempted. They could not connect to the gateway on localhost:9090; the latency run collected zero samples. See their JSON and attempt logs.
- A fresh extracted copy was given `backend/.env` from `.env.example` and a temporary JWT secret. `docker compose config --quiet` passed. `docker compose up -d --build` could not connect to the Docker Engine named pipe. See `fresh-deployment.json` and its console output.
- `docker compose stop rabbitmq` could not connect to the same unavailable engine. No broker outage occurred, so no before/after screenshots or recovery logs exist. See `broker-outage-attempt.txt`.

To finish the container experiments, start Docker Desktop/Engine and repeat the steps in the report and README. Replace or supplement these failed-attempt records with successful evidence; do not treat unavailable-service attempts as passed experiments.
