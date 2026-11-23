<div align="center">

<img src="docs/brand/app-icon.svg" alt="TimeTracker logo" width="72"/>

# TimeTracker

### Plan the work. Track every minute.

Kanban boards and time tracking in one app, so every task knows how long it took<br/>and every hour knows what it was for. Built for freelancers, startups and enterprises.

![Go](https://img.shields.io/badge/Go-1.27-00ADD8?logo=go&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-v4-06B6D4?logo=tailwindcss&logoColor=white)
![MariaDB](https://img.shields.io/badge/MariaDB-11+-003545?logo=mariadb&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)

<img src="docs/screenshots/home.jpg" alt="TimeTracker landing page" width="100%"/>

</div>

---

## Highlights

| | |
|---|---|
| **Boards** | Projects, multiple Kanban boards, drag-and-drop cards, checklists, comments, labels, due dates, priorities and estimates. Every card has a one-tap ▶ timer and a tracked-vs-estimate meter. |
| **Time tracking** | The **Pulse bar** (a global timer: one running timer per user, enforced by the database), manual entries, a timesheet, a week calendar, tags, billable flags and Pomodoro **focus mode**. |
| **Today dashboard** | The **Day Ring** (a 24h clock of your tracked time), the **Time River** (your week as a timeline you can click to edit and drag to resize), a focus list, project health and live "who's tracking now" presence. |
| **Reports** | Hours by day, project, member, client and tag, billable amounts, CSV export, a PDF export studio, invoice summaries and saved filters. |
| **Teams** | Invites, roles (owner / admin / member / guest), timesheet approvals and a workspace audit log. |
| **Command palette** | <kbd>⌘K</kbd> / <kbd>Ctrl K</kbd> searches tasks and projects, starts timers and jumps anywhere. |
| **Plans** | Free (forever), Pro, Business and Enterprise. Limits are enforced server-side, and platform admins can grant any plan without payment. |
| **Everywhere** | Light and dark themes in black and white with one brand color (four alternatives in Settings), responsive down to phone width with a native-style bottom nav. |

---

## Tour

### Today: Day Ring, weekly goal and Time River
Your day as a 24-hour clock, your week against a goal, and every entry on a timeline you can click to edit or drag to resize.

<img src="docs/screenshots/today.png" alt="Today dashboard" width="100%"/>

### Boards: Kanban with built-in timers
Each column totals its tracked time. Each card shows its checklist progress, due date, assignee, and a meter of time tracked against the estimate.

<img src="docs/screenshots/board.png" alt="Kanban board" width="100%"/>

### Calendar: your week, hour by hour
Drag entries to move them and drag their edges to resize. Task due dates appear as flags on each day.

<img src="docs/screenshots/calendar.png" alt="Week calendar" width="100%"/>

### Reports: where the time went, and what it's worth
Filter by date range, project, member, client and billable status. Breakdowns by project, member, client and tag. Export to CSV or a styled PDF.

<img src="docs/screenshots/reports.png" alt="Reports" width="100%"/>

### Command palette
Press <kbd>Ctrl K</kbd>, type, and press Enter to jump to a project or start a timer on a task.

<img src="docs/screenshots/palette.png" alt="Command palette" width="100%"/>

<table>
  <tr>
    <td width="50%"><b>Projects</b><br/><img src="docs/screenshots/projects.png" alt="Projects"/></td>
    <td width="50%"><b>Timesheet</b><br/><img src="docs/screenshots/timesheet.png" alt="Timesheet"/></td>
  </tr>
  <tr>
    <td width="50%"><b>Team & roles</b><br/><img src="docs/screenshots/team.png" alt="Team"/></td>
    <td width="50%"><b>Plans & billing</b><br/><img src="docs/screenshots/billing.png" alt="Billing"/></td>
  </tr>
  <tr>
    <td width="50%"><b>Pricing page</b><br/><img src="docs/screenshots/pricing.png" alt="Pricing"/></td>
    <td width="50%" align="center"><b>Mobile</b><br/><img src="docs/screenshots/mobile.png" alt="Mobile" width="55%"/></td>
  </tr>
</table>

---

## Website

The public marketing site uses a shared layout (`frontend/src/components/site/`) and includes: Home, Features, Solutions for freelancers, startups and enterprise, Pricing, About, Contact, Security, Changelog, Help center, Terms, Privacy and a 404 page.

The home page opens with a working demo timer visitors can try without signing up, followed by "A day in it": a timeline that fills in from 8:00 to 18:00 as you scroll. The feature rows animate as they come into view (a board, a calendar and an invoice whose total counts up), and all motion respects the reduced-motion setting.

Contact-form messages are stored in the `contact_messages` table (rate-limited, with a honeypot spam filter) and appear in **Admin → Messages**. The legal pages, contact email and changelog are starter content: review and replace them before launch.

---

## Design

Black and white, plus one brand color: Fuchsia, `#C029C2`. The brand color is kept for actions and live state (buttons, the running timer, today's highlight and progress); everything else, including the charts and the demo projects, stays black, white and gray. There are no gradients or glow effects.

Headings use [Schibsted Grotesk](https://fonts.google.com/specimen/Schibsted+Grotesk), body text IBM Plex Sans, and numbers IBM Plex Mono.

Every color is a token in [frontend/src/index.css](frontend/src/index.css). Surfaces swap for dark mode, and `--brand` swaps when a user picks another accent in **Settings → Appearance** (Magenta, Violet, Cobalt or Signal). Each brand fill is dark enough to carry white text at a 4.5:1 contrast ratio or better in both themes; `--brand-text` is a lighter shade for brand-colored text on dark backgrounds. Shared fills are plain classes: `brand-fill` for the brand color and `ink-fill` for the inverted black/white chip.

---

## Stack

| Layer | Tech |
|---|---|
| **API** | Go: chi, database/sql, golang-jwt, bcrypt, embedded SQL migrations |
| **DB** | MariaDB 11+ |
| **Web** | React 19 + TypeScript + Vite, Tailwind CSS v4, TanStack Query, dnd-kit, Recharts, Framer Motion, jsPDF |

```
backend/
  cmd/server/            entrypoint + CLI (serve, migrate, seed, create-admin, promote-admin, demote-admin)
  internal/api/          HTTP handlers, middleware, integration tests
  internal/plans/        plan catalog, limits and effective-plan resolution (single source of truth)
  internal/auth/         passwords, access tokens, random tokens
  internal/db/           connection + migration runner, migrations/*.sql
  internal/seed/         demo data
frontend/
  src/pages/             Today, Projects, Board, Timesheet, Calendar, Reports, Team, Billing, Settings, Admin, public pages
  src/components/        Pulse bar, Day Ring, Time River, command palette, modals, UI kit
docs/screenshots/        images used in this README
```

---

## Run it locally

**Prerequisites:** Go 1.27+, Node 20+, and MariaDB (a native install, or `docker compose up -d` with the included compose file).

```bash
# 1. Database (native MariaDB): create a DB and a user
mariadb -uroot -e "CREATE DATABASE timetracker CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  CREATE USER 'timetracker'@'localhost' IDENTIFIED BY 'choose-a-password';
  GRANT ALL PRIVILEGES ON timetracker.* TO 'timetracker'@'localhost';"

# 2. API
cd backend
cp .env.example .env          # then edit DB_DSN and JWT_SECRET
go run ./cmd/server migrate
go run ./cmd/server seed      # optional demo data: demo@timetracker.dev / demo12345
                              # -reset reloads it with fresh dates, -check validates it without changing anything
go run ./cmd/server           # http://localhost:8080

# 3. Web (new terminal)
cd frontend
npm install
npm run dev                   # http://localhost:5173 (proxies /api to :8080)
```

Then sign in with **`demo@timetracker.dev` / `demo12345`** to explore the seeded *Northwind Studio* workspace.

The demo data is dated from the day you run it: tasks are planned from today through the next three months, with two weeks of tracked time behind today. Run `seed -reset` whenever you want fresh dates (it deletes and recreates only the four `@timetracker.dev` demo users and their workspaces).

### Production build

```bash
cd frontend && npm run build
cd ../backend && go build -o bin/server ./cmd/server
APP_ENV=production COOKIE_SECURE=true STATIC_DIR=../frontend/dist ./bin/server
```

With `STATIC_DIR` set, one process serves both the API and the app. Put it behind HTTPS.

---

## Plans

| | Free | Pro ($9/user/mo) | Business ($19/user/mo) | Enterprise |
|---|---|---|---|---|
| Members | 5 | 25 | unlimited | unlimited |
| Projects | 10 | unlimited | unlimited | unlimited |
| Clients | 5 | unlimited | unlimited | unlimited |
| Boards, tasks, timers, Pomodoro, calendar, CSV/PDF | ✓ | ✓ | ✓ | ✓ |
| Report history | 90 days | 2 years | unlimited | unlimited |
| Invoice summaries, saved reports | | ✓ | ✓ | ✓ |
| Approvals, admin & guest roles, audit log | | | ✓ | ✓ |
| Owned workspaces | 1 | 3 | unlimited | unlimited |

All of this lives in [backend/internal/plans/catalog.go](backend/internal/plans/catalog.go). The UI reads it from `GET /api/plans`, so limits only change in one place. A request that hits a limit returns **HTTP 402**, and the app shows an upgrade dialog.

Checkout is a **mock**: card numbers are Luhn-checked (use `4242 4242 4242 4242`) and never stored, only their last 4 digits. To go live, replace `checkout` in `internal/api/billing.go` with Stripe Checkout and a webhook that writes the `subscriptions` row.

---

## Platform admins & plan grants

Platform admins can give any workspace Pro, Business or Enterprise **without payment**, optionally with an expiry date.

**How it's kept secure**

- Admin rights live in `users.is_platform_admin`, and **no HTTP endpoint can set it**. Sign-up forces it to `0`, and request bodies reject unknown fields, so `{"isPlatformAdmin": true}` gets a 400.
- Admins can only be created from the server's command line, which requires shell access and the database credentials:
  ```bash
  go run ./cmd/server create-admin -email you@company.com -name "Your Name"   # prints a generated password
  go run ./cmd/server promote-admin -email existing@user.com
  go run ./cmd/server demote-admin  -email someone@company.com                # also revokes their sessions
  ```
- Every `/api/admin/*` request re-reads the admin flag **from the database** (tokens carry only the user id), so a demotion takes effect on the very next request. Non-admins get a plain **404**, so the admin area isn't advertised.
- **Step-up auth:** every grant and revoke requires the admin to re-enter their password, so a hijacked session alone can't hand out plans.
- Every grant, revoke and failed step-up is written to the **audit log** with the actor, IP, reason and before/after plan. A reason is mandatory.
- Admin routes are rate-limited. Sessions use httpOnly `SameSite=Strict` cookies with double-submit CSRF tokens, refresh-token rotation with reuse detection, and bcrypt (cost 12). Two tabs refreshing at the same moment get a short grace window instead of being treated as a stolen token.
- Workspace owners and admins are **not** platform admins. They can buy a plan through checkout but can never grant one.

A workspace's effective plan is its highest active admin grant, otherwise an active paid subscription, otherwise Free.

**Inside a workspace**

- Only the owner can grant the admin role, change an admin's role or remove an admin. Admins manage members and guests.
- Nobody approves their own timesheet, except the owner.
- Invite links are single-use, even if two people open the same link at once.
- Endpoints that check a password (change password, delete account, sign-in) are rate-limited per IP.
- Deleting an account also removes the files that user uploaded in other workspaces, and their avatar.
- When `STATIC_DIR` is set, the app is served with a Content-Security-Policy, `X-Frame-Options: DENY`, a Permissions-Policy and, with `COOKIE_SECURE=true`, HSTS. Uploaded files get their own sandboxed CSP and are only shown inline if they are PNG, JPEG, GIF or WebP.
- CSV exports escape values that a spreadsheet would run as a formula.

---

## Tests

```bash
cd backend
go test ./...    # unit tests: plan resolution & limits, tokens, passwords
go run ./cmd/server seed -check   # loads the demo data in a transaction and rolls it back

# Integration tests against a throwaway MariaDB database (it is wiped!):
TEST_DB_DSN="timetracker:pw@tcp(127.0.0.1:3306)/timetracker_test?parseTime=true&loc=UTC&multiStatements=true" go test ./internal/api/
```

The integration suite covers CSRF enforcement, attempts to self-assign admin, admin routes hidden from non-admins and forged tokens, the full grant → effective plan → revoke → demotion lifecycle, the Free 10-project limit and mock checkout, the single-running-timer rule, and cross-workspace isolation.

---

## Notes

- Attachments and avatars are stored on disk under `UPLOAD_DIR` (default `backend/uploads`). Back this folder up together with the database. Only PNG/JPEG/GIF/WebP files are shown inline; every other file type is served as a download.
- No mail server is wired up: an invite produces a link you copy and share (it's also logged in development). Each link works only for the invited email address, for 7 days.
- Times are stored in UTC. Dashboards and reports bucket by the browser's time zone.

---

## Distributed System Architecture

TimeTracker also includes a distributed deployment composed of seven Docker services.

### Services

| Service | Technology | Responsibility |
|---|---|---|
| Web | React, TypeScript, Nginx | User interface |
| Gateway | Go | HTTP reverse proxy and request routing |
| API | Go, Chi | Business logic and REST API |
| MariaDB | MariaDB 11.4 | Persistent application database |
| RabbitMQ | RabbitMQ 3.13 | Asynchronous event messaging |
| Notifications | Go | Event consumption and notification storage |
| Reporting | Go | Consumes time-entry events and builds an asynchronous report projection |

### Communication

- **HTTP/REST:** Frontend → API Gateway → Backend API.
- **SQL:** Backend API → MariaDB.
- **AMQP:** Backend API → RabbitMQ → Notification Service.
- **AMQP + REST:** Backend API → RabbitMQ → Reporting Service; the authenticated API proxies workspace-scoped report queries to the Reporting Service.

RabbitMQ uses the `timetracker.events` topic exchange and durable `notifications` and `reporting` queues. Events are published as persistent messages. The Reporting Service owns a `report_events` projection table in the existing MariaDB database, so the extension works with an existing data volume and does not require a destructive database change.

### Run the Distributed Deployment

Prerequisites: Docker Desktop with Docker Compose.

From the project root:

```bash
# Build and start all services
docker compose up -d --build

# Check service status
docker compose ps

# View logs
docker compose logs -f

# Stop services
docker compose down
```

### Health Checks

| Component | URL |
|---|---|
| Frontend | http://127.0.0.1:5173 |
| Backend API | http://127.0.0.1:8080/api/health |
| API Gateway | http://127.0.0.1:9090/gateway/health |
| Notification Service | http://127.0.0.1:9100/api/notifications/health |
| Notification Events | http://127.0.0.1:9100/api/notifications |
| Reporting Service | http://127.0.0.1:9200/api/health |
| RabbitMQ Management | http://127.0.0.1:15672 |

### Architecture Documentation

Detailed architecture and deployment documentation:

- [Logical Architecture](docs/architecture.md)
- [Deployment Architecture](docs/deployment.md)
- [Testing and Evaluation](docs/testing.md)
- [Distributed Reporting flow, diagrams, and outage demonstration](docs/distributed-systems.md)
- [Presentation outline](docs/presentation-outline.md)

### Integration Test

The backend includes a RabbitMQ publisher integration test.

```bash
cd backend
set TEST_AMQP_URL=amqp://guest:guest@127.0.0.1:5672/
go test -run "^TestPublisherPublishesEventToRabbitMQ$" -v ./internal/api
```

The distributed deployment uses Docker Compose named volumes for persistent database, broker and notification data.

The **Reports** page also shows a **Distributed report projection** card. Create a manual entry or stop a timer, wait a few seconds, and refresh Reports. The total is built asynchronously from RabbitMQ events. Members see their own entries; workspace admins and owners see team totals.

Run the Reporting Service unit tests with `cd reporting && go test ./...`. The optional RabbitMQ-to-database integration test uses `TEST_REPORTING_DSN` and `TEST_AMQP_URL`; see [reporting/README.md](reporting/README.md). The RabbitMQ outage walkthrough is [scripts/demo-broker-outage.ps1](scripts/demo-broker-outage.ps1). Keep the API running during that test because its pending event buffer is in memory.


## Final submission bundle

The final academic deliverables and audit are in [`docs/`](docs/):

- [Final technical report (Markdown)](docs/report-final.md) and [PDF](docs/TimeTracker_Final_Technical_Report.pdf).
- [Final presentation source (PPTX)](docs/TimeTracker_Final_Presentation.pptx), [PDF](docs/TimeTracker_Final_Presentation.pdf), and [Markdown outline](docs/presentation-final.md).
- [Project audit](docs/FINAL_PROJECT_AUDIT.md), [delivery checklist](docs/FINAL_DELIVERY_CHECKLIST.md), and [handover/demo instructions](docs/FINAL_HANDOVER.md).
- Architecture diagrams: [logical architecture PNG](docs/architecture-final.png) / [SVG](docs/architecture-final.svg) / [Mermaid source](docs/architecture-final.mmd); [deployment PNG](docs/deployment-final.png) / [SVG](docs/deployment-final.svg) / [Mermaid source](docs/deployment-final.mmd).
- Historical verification and test artifacts are organized under [`docs/evidence/`](docs/evidence/). Results are labeled by their recorded status; they are not presented as new test runs.

For a clean Compose startup, copy `backend/.env.example` to `backend/.env`, replace the JWT placeholder with a development-only random secret, then follow the Docker Compose instructions above.
