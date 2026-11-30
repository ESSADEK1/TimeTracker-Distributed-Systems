# Demo script (5 minutes)

## Before the demo

```bash
cp .env.example .env
docker compose up -d --build
docker compose ps            # wait until every service is healthy
```

Open http://localhost:5173, create an account and a workspace.

## Steps

1. **Architecture (1 min)** — show `docs/uml/01-component-architecture.png`: Core owns identity and membership, Time owns time entries, Reporting and Notifications are event consumers, RabbitMQ carries the events.
2. **Normal flow (1 min)** — start and stop a timer in the app, open **Reports**: the *Distributed report projection* card is built asynchronously from RabbitMQ events.
3. **Broker outage, F1 (1.5 min)** — `docker compose stop rabbitmq`, stop another timer (the entry is saved, its event waits in the outbox), then `docker compose start rabbitmq` and show the projection catching up. `scripts/demo-broker-outage.ps1` runs this interactively.
4. **Fail-closed authorization, F3 (0.5 min)** — stop `core-service`: Time answers `200` while the membership cache is valid, then a JSON `503` after the TTL.
5. **Results (1 min)** — show `docs/results/graphs/` and the tables in `docs/results.md` (k6 at 10/50/100/200 VUs, event latency, replica comparison).
