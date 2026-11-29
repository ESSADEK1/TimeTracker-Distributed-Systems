# API overview

All browser traffic goes through the gateway (`http://localhost:9090`; the web app on `:5173` proxies `/api`). Authentication uses httpOnly cookies (`tt_access`, HS256 JWT). Mutating requests need the double-submit CSRF token: read it from `GET /api/auth/csrf` and send it as `X-CSRF-Token`.

This is a summary, not an OpenAPI specification.

## Gateway

| Method | Path | Notes |
|---|---|---|
| GET | `/gateway/health` | `{"gateway":"up","upstream":"up"}`, or `503` if Core does not answer |

Paths below that belong to Time are routed to the Time Service; all others go to Core.

## Time Service (routed by the gateway)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/timer` | Current running timer of the user |
| POST | `/api/timer` | Stop the running timer |
| GET, POST | `/api/w/{ws}/time-entries` | List entries (`from`, `to`, `userId`) / create a manual entry |
| PATCH, DELETE | `/api/w/{ws}/time-entries/{id}` | Edit or delete an entry |
| POST | `/api/w/{ws}/timer/start` | Start a timer |
| POST | `/api/w/{ws}/timer/stop` | Stop the timer |
| GET | `/api/w/{ws}/tags` | Tags used in the workspace |
| GET | `/api/w/{ws}/presence` | Who is tracking now |
| GET | `/api/health` | Service health (also checks the database) |

Internal, token-protected (`X-Service-Token`), not exposed by the gateway: `GET /internal/time-entries`, `POST /internal/timers/stop`.

## Core Service

| Area | Endpoints (under `/api`) |
|---|---|
| Health, plans | `GET /health`, `GET /plans` |
| Auth | `GET /auth/csrf`, `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` |
| Account | `GET, PATCH /me`, `PATCH /me/preferences`, avatar, sessions, `GET /me/export` |
| Workspaces | `GET, POST /workspaces`, `GET, PATCH /w/{ws}`, members, invites, audit log |
| Planning | clients, projects, boards, columns, tasks (move, duplicate, comments, checklist, attachments) |
| Reports | `GET /w/{ws}/dashboard`, `/reports/summary`, `/reports/export.csv`, `/reports/invoice`, saved reports |
| Distributed projection | `GET /w/{ws}/distributed-report` (proxies to Reporting after checking membership) |
| Approvals, billing | `/w/{ws}/approvals/*`, `/w/{ws}/billing/*` (checkout is a mock) |
| Platform admin | `/admin/*` (hidden with `404` for non-admins) |
| Internal (token) | `GET /internal/workspaces/{ws}/members/{user}`, `GET /internal/workspaces/{ws}/time-references` |

Dashboards, summaries and report totals in Core read their time data from the Time Service.

## Reporting Service

| Method | Path |
|---|---|
| GET | `/api/health` |
| GET | `/api/reports/summary?workspaceId=…&from=…&to=…[&userId=…]` |

## Notifications Service

| Method | Path |
|---|---|
| GET | `/api/notifications` — journal of received events |
| GET | `/api/notifications/health` |
