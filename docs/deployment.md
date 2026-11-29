# Deployment

## Requirements

- Docker Desktop (Linux containers) or Docker Engine, with Compose v2
- Free local ports: 5173, 9090, 9100, 9200, 15672

## Start

```bash
cp .env.example .env            # PowerShell: Copy-Item .env.example .env
docker compose up -d --build
docker compose ps               # all services should report "healthy"
```

Open http://localhost:5173. The gateway health check is http://localhost:9090/gateway/health.

## Stop

```bash
docker compose down             # keeps volumes (databases, uploads, broker, journal)
docker compose down -v          # also deletes all data
```

## Configuration

All settings are environment variables read from `.env` (see [.env.example](../.env.example)).

| Variable | Purpose |
|---|---|
| `JWT_SECRET` | Signing key shared by Core and Time. At least 32 characters. |
| `CORE_SERVICE_TOKEN` | Shared secret for Core ↔ Time internal calls. |
| `CORE_DB_*`, `TIME_DB_*`, `REPORT_DB_*` | Name, user and password of each service database. |
| `RABBITMQ_USER`, `RABBITMQ_PASSWORD` | Broker credentials used by the services. |
| `MEMBERSHIP_CACHE_TTL_SECONDS` | How long Time trusts a cached workspace membership (default 45). |
| `RATE_LIMIT_PER_MINUTE`, `AUTH_RATE_LIMIT_PER_MINUTE` | Gateway and auth rate limits (raise only for load tests). |

> The values in `.env.example` and in `rabbitmq/definitions.json` are development placeholders. Change all passwords and secrets before exposing the stack beyond your machine. If you change the RabbitMQ user or password, update `rabbitmq/definitions.json` as well.

## Troubleshooting

| Symptom | Check |
|---|---|
| `docker info` cannot connect | Start Docker Desktop and make sure it uses Linux containers. |
| A port is already in use | Stop the program using 5173, 9090, 9100, 9200 or 15672. |
| A service is unhealthy | `docker compose ps`, then `docker compose logs --tail 100 core-service time-service gateway reporting notifications`. |
| `401` or `403` from Time | Core and Time must share the same `JWT_SECRET` and `CORE_SERVICE_TOKEN`; rebuild after changing them. Clear stale browser cookies. |
| `503 workspace_authorization_unavailable` | Core is down and the membership cache has expired. Restore Core; this is the intended fail-closed behaviour. |
| Reports show no distributed projection | `docker compose logs time-service rabbitmq reporting`. Check that RabbitMQ credentials match in every service and that the queues have consumers in the management UI. |
| `429` during load tests | Raise the rate limits in `.env` and recreate `core-service` and `gateway`; `scripts/run-all.ps1` does this automatically. |
