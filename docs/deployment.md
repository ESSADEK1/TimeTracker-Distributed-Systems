# Deployment

The Docker Compose deployment has seven services: `web`, `gateway`, `api`, `mariadb`, `rabbitmq`, `notifications`, and `reporting`.

Before startup, copy `backend/.env.example` to `backend/.env` and set a random development JWT secret of at least 32 characters. From the project root run:

```powershell
docker compose up -d --build
docker compose ps
docker compose logs --tail 100
```

Use `docker compose down` to stop services. Avoid `docker compose down -v` if you need to retain data. The [deployment diagram](deployment-final.svg) shows the single-host deployment and named volumes. For the delivery verification status, see [evidence](evidence/final-verification-2026-11-23.md).
