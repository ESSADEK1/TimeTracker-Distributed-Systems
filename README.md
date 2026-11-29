<div align="center">

<img src="docs/brand/app-icon.svg" alt="TimeTracker logo" width="72"/>

# TimeTracker — Distributed Systems

**Kanban boards and time tracking, rebuilt as a set of independent services that communicate over REST and asynchronous messaging.**

![Go](https://img.shields.io/badge/Go-1.27-00ADD8?logo=go&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![MariaDB](https://img.shields.io/badge/MariaDB-11.4-003545?logo=mariadb&logoColor=white)
![RabbitMQ](https://img.shields.io/badge/RabbitMQ-3.13-FF6600?logo=rabbitmq&logoColor=white)
![Docker](https://img.shields.io/badge/Docker_Compose-ready-2496ED?logo=docker&logoColor=white)

<img src="docs/screenshots/home.jpg" alt="TimeTracker landing page" width="100%"/>

</div>

---

## Overview

TimeTracker is a time-tracking and Kanban application (projects, boards, timers, timesheets, reports, teams, plans). This repository takes the original monolith and splits it into **independent services**, each with its own database, connected through a gateway, internal REST calls and a RabbitMQ event bus.

Distributed-systems features implemented here:

| Concern | How it is solved |
|---|---|
| **Service ownership** | Core owns identity and workspaces; Time owns time entries. One MariaDB database per service, no cross-service foreign keys. |
| **Reliable events** | Transactional **outbox**: an entry change and its event are committed in one SQL transaction, then relayed to RabbitMQ with publisher confirms and retry. |
| **Idempotent consumers** | Reporting and Notifications deduplicate on `event_id` and acknowledge only after persisting. Poison messages go to a dead-letter queue. |
| **Cross-service authorization** | Time validates the user's JWT and checks workspace membership against Core, cached with a configurable TTL. If Core is down and the cache has expired, Time fails closed with a JSON `503`. |
| **Single entry point** | A Go gateway routes browser traffic, adds `X-Request-ID` and rate-limits clients. |
| **Reproducible deployment** | One `docker compose up` starts everything, with health checks and named volumes. |

The failure scenarios (broker down, consumer down, Core down, Time Service killed, duplicate delivery) were run against the live stack and all passed; see [docs/results.md](docs/results.md).

---

## Architecture

```mermaid
flowchart LR
  Browser[React web app] --> Gateway[Gateway :9090]
  Gateway --> Core[Core Service]
  Gateway --> Time[Time Service]
  Core --> CoreDB[(Core DB)]
  Time --> TimeDB[(Time DB + outbox)]
  Time -- membership, cached with TTL --> Core
  Core -- dashboards and reports --> Time
  TimeDB -- relay, publisher confirms --> MQ{{RabbitMQ<br/>timetracker.events}}
  MQ --> Reporting[Reporting Service]
  Reporting --> ReportDB[(Reporting DB)]
  MQ --> Notifications[Notifications Service]
  Notifications --> Journal[(JSONL journal)]
```

| Service | Stack | Responsibility |
|---|---|---|
| `frontend` | React 19, TypeScript, Vite, Tailwind v4, nginx | Web UI |
| `gateway` | Go | Reverse proxy, path-based routing, request IDs, rate limiting |
| `core-service` | Go, chi | Auth, workspaces, projects, boards, tasks, billing, admin, report orchestration |
| `time-service` | Go | Timers and time entries, membership cache, transactional outbox and relay |
| `reporting` | Go | Consumes events and maintains a report projection (own database) |
| `notifications` | Go | Consumes events and keeps a durable journal |
| `rabbitmq` | RabbitMQ 3.13 | Topic exchange `timetracker.events`, durable queues, dead-letter route |

Full design, sequence diagrams and failure behaviour: [docs/architecture.md](docs/architecture.md).

---

## Quick start

**Prerequisites:** Docker Desktop (or Docker Engine) with Compose v2.

```bash
cp .env.example .env        # development defaults; change the secrets before exposing the stack
docker compose up -d --build
docker compose ps           # wait until every service is healthy
```

Open **http://localhost:5173** and create an account.

| Component | URL |
|---|---|
| Web app | http://localhost:5173 |
| Gateway health | http://localhost:9090/gateway/health |
| Reporting health | http://localhost:9200/api/health |
| Notifications (event journal) | http://localhost:9100/api/notifications |
| RabbitMQ management | http://localhost:15672 (credentials from `.env`) |

Optional demo data (development only, projects and tasks; time entries come from using the app): `docker compose exec core-service /app/server seed`, then sign in with `demo@timetracker.dev` / `demo12345`.

Stop with `docker compose down` (keeps data) or `docker compose down -v` (deletes volumes).

---

## Try the distributed behaviour

1. Start and stop a timer in the app, then open **Reports**: the *Distributed report projection* card is built asynchronously from RabbitMQ events.
2. Stop the broker with `docker compose stop rabbitmq` and stop another timer. The entry is saved and its event waits in the outbox.
3. Run `docker compose start rabbitmq`. The relay publishes the pending event and the projection catches up.

`scripts/demo-broker-outage.ps1` walks through this interactively.

---

## Local development

Each service is an independent Go module (`core-service`, `time-service`, `gateway`, `reporting`, `notifications`).

```bash
# Frontend
cd frontend && npm install && npm run dev        # http://localhost:5173, proxies /api

# Any Go service
cd core-service && go test ./...
```

Standalone Core development (without Compose) needs a MariaDB database; see [core-service/.env.example](core-service/.env.example) and `go run ./cmd/server migrate`.

---

## Testing

```bash
for m in core-service time-service gateway reporting notifications; do (cd $m && go test ./...); done
```

End-to-end, failure and performance scripts (PowerShell 7 + Docker, plus k6 for load tests) are described in [docs/testing.md](docs/testing.md).

---

## Application features

| | |
|---|---|
| **Boards** | Projects, Kanban boards, checklists, comments, labels, due dates, estimates and a one-tap timer per card. |
| **Time tracking** | A global timer (one running timer per user), manual entries, timesheet, week calendar, tags, billable flags, Pomodoro focus mode. |
| **Today dashboard** | Day Ring, Time River timeline, focus list, project health, live presence. |
| **Reports** | Hours by day, project, member, client and tag; CSV and PDF export; invoice summaries; saved filters. |
| **Teams** | Invites, roles (owner / admin / member / guest), timesheet approvals, workspace audit log. |
| **Plans** | Free, Pro, Business, Enterprise with server-enforced limits (`402` + upgrade dialog). Checkout is a mock; no real payments. |

<table>
  <tr>
    <td width="50%"><b>Today</b><br/><img src="docs/screenshots/today.png" alt="Today dashboard"/></td>
    <td width="50%"><b>Boards</b><br/><img src="docs/screenshots/board.png" alt="Kanban board"/></td>
  </tr>
  <tr>
    <td width="50%"><b>Reports</b><br/><img src="docs/screenshots/reports.png" alt="Reports"/></td>
    <td width="50%"><b>Calendar</b><br/><img src="docs/screenshots/calendar.png" alt="Week calendar"/></td>
  </tr>
  <tr>
    <td width="50%"><b>Timesheet</b><br/><img src="docs/screenshots/timesheet.png" alt="Timesheet"/></td>
    <td width="50%"><b>Team and roles</b><br/><img src="docs/screenshots/team.png" alt="Team"/></td>
  </tr>
</table>

---

## Security notes

- Sessions use httpOnly `SameSite=Strict` cookies, double-submit CSRF tokens, refresh-token rotation with reuse detection and bcrypt (cost 12).
- Platform-admin rights can only be granted from the server CLI (`create-admin`, `promote-admin`, `demote-admin`); no HTTP endpoint can set them. Admin actions require step-up password re-entry and are audit-logged.
- Service-to-service calls between Core and Time use a shared `X-Service-Token`.
- All secrets in `.env.example` are **development placeholders**. Replace `JWT_SECRET`, `CORE_SERVICE_TOKEN` and the database and RabbitMQ passwords before any real deployment. `rabbitmq/definitions.json` also contains the development broker user and must be changed accordingly.

---

## Repository layout

```
core-service/    identity, workspaces, projects, boards, billing, admin (Go)
time-service/    timers, time entries, membership cache, outbox relay (Go)
gateway/         reverse proxy and routing (Go)
reporting/       event consumer and report projection (Go)
notifications/   event consumer and durable journal (Go)
frontend/        React + TypeScript web app, served by nginx
rabbitmq/        broker configuration and topology
scripts/         end-to-end, failure-injection, load-test, results and repository-check scripts
LICENSE
.github/        CI workflow
docs/            architecture, UML (docs/uml), API, event contract, testing, results, screenshots
docker-compose.yml
```

## Documentation

- [Technical report](docs/report.md)
- [Architecture and failure behaviour](docs/architecture.md)
- [Event contract](docs/event-contract.md)
- [API overview](docs/api.md)
- [Deployment and troubleshooting](docs/deployment.md)
- [Testing and experiments](docs/testing.md)
- [Experiment results](docs/results.md) and [how to run and publish measurements](docs/performance.md)
- [UML and architecture diagrams](docs/uml/README.md)
- [Code reuse, third-party software and references](docs/THIRD_PARTY.md)
- [Git contribution summary](docs/git-contributions.md) (generated with `python scripts/git-contributions.py`)
- [Contributing rules and workflow](CONTRIBUTING.md)

## License

[MIT](LICENSE)

## Context

Built as the project for the *Systèmes Répartis et Distribués* module (Master IISE, Faculté des Sciences d'Agadir, Ibn Zohr University). The base application (React frontend, Go API, schema) was written by a teammate; the distributed architecture (service split, gateway routing, outbox, consumers, failure experiments) was added on top of it.
