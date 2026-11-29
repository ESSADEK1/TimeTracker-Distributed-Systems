# Code reuse, third-party software and references

The project brief requires that every reuse of code, models or libraries is documented and referenced. This file is that record.
Licenses below are the ones declared by each project; before the final submission, spot-check them against the
`LICENSE` file of the version actually installed (`go mod download` / `npm ci`).

## 1. Origin of the project code

| Part | Origin |
|---|---|
| Base application (React frontend, original Go API, original database schema) | Written by a teammate before the module project: **[TEAMMATE NAME]**. It is the starting point, not new work for this module. |
| Distributed architecture: service split, `gateway`, `time-service` (membership cache, transactional outbox, relay), `reporting`, `notifications`, RabbitMQ topology, Compose files, failure and performance scripts, documentation | Written for this module by the team (see `docs/git-contributions.md` for who committed what). |
| Frontend adaptation to the split API | **[WHO]** |

> Fill the bracketed fields before submitting. If the base application itself reuses a template or tutorial code, list it here.

## 2. Go libraries

| Library | Used by | Purpose | License |
|---|---|---|---|
| `github.com/go-chi/chi/v5` v5.5.0 | core-service | HTTP router | MIT |
| `github.com/go-sql-driver/mysql` v1.10.1 | core, time, reporting | MariaDB/MySQL driver | MPL-2.0 |
| `github.com/golang-jwt/jwt/v5` v5.3.1 | core, time | JWT validation (HS256) | MIT |
| `golang.org/x/crypto` v0.58.0 | core-service | bcrypt password hashing | BSD-3-Clause |
| `github.com/rabbitmq/amqp091-go` v1.10.0 (v1.17.0 in notifications) | time, reporting, notifications, core | AMQP client, publisher confirms | BSD-2-Clause |
| `filippo.io/edwards25519` v1.2.0 | indirect (MySQL driver) | transitive dependency | BSD-3-Clause |

The gateway uses only the Go standard library (`net/http/httputil` reverse proxy).
Exact versions are pinned in each module's `go.mod` / `go.sum`.

## 3. Frontend libraries (`frontend/package.json`)

| Package | Purpose | License |
|---|---|---|
| `react`, `react-dom` | UI framework | MIT |
| `react-router-dom` | Routing | MIT |
| `@tanstack/react-query` | Server-state caching | MIT |
| `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` | Drag and drop on the Kanban board | MIT |
| `framer-motion` | Animations | MIT |
| `recharts` | Report charts | MIT |
| `jspdf`, `jspdf-autotable` | PDF export of reports | MIT |
| `lucide-react` | Icons | ISC |
| `clsx` | Class-name helper | MIT |
| `vite`, `@vitejs/plugin-react` | Build tooling | MIT |
| `tailwindcss`, `@tailwindcss/vite` | Styling | MIT |
| `typescript`, `oxlint`, `@types/*` | Type-checking and linting | Apache-2.0 / MIT |

## 4. Infrastructure and images

| Component | Version | Role | License |
|---|---|---|---|
| MariaDB | 11.4 | One database per service | GPL-2.0 (server) |
| RabbitMQ | 3.13 (management image) | Message broker | MPL-2.0 |
| nginx | 1.27-alpine | Serves the built frontend | BSD-2-Clause |
| Go toolchain image | `golang:1.27-alpine` | Build stage | BSD-3-Clause |
| Node image | `node:22-alpine` | Frontend build stage | MIT |
| Alpine Linux | 3.20 | Runtime base of the Go services | various open-source licenses |

## 5. Tooling used for tests, experiments and documentation (not shipped in the images)

| Tool | Use | License |
|---|---|---|
| k6 | Load testing (`scripts/k6/authenticated-timer.js`) | AGPL-3.0 (run as an external tool, not redistributed here) |
| Pillow | Charts in `scripts/plot-performance.py` | HPND |
| Mermaid / `@mermaid-js/mermaid-cli` | UML diagram sources and rendering in `docs/uml/` | MIT |
| GitHub Actions | Continuous integration (`.github/workflows/ci.yml`) | n/a (service) |

## 6. Design patterns and references

The architecture applies established patterns; the implementation is the team's own.

- Transactional outbox: C. Richardson, *Microservices Patterns*, Manning, 2018; https://microservices.io/patterns/data/transactional-outbox.html
- Idempotent consumer and at-least-once delivery: same source, chapter on messaging.
- RabbitMQ publisher confirms: https://www.rabbitmq.com/docs/confirms
- RabbitMQ dead-letter exchanges: https://www.rabbitmq.com/docs/dlx
- k6 documentation: https://k6.io/docs/
- The Twelve-Factor App (configuration through the environment): https://12factor.net/

## 7. Generative AI assistance

> **To be completed honestly by the team.** If an AI assistant was used (code, tests, scripts, documentation), say which tool,
> for which parts, and that the team reviewed and understands the result. Every member must be able to explain
> all of the code at the defense.

## 8. Checklist before submission

- [ ] Section 1 filled in (teammate name, who adapted the frontend)
- [ ] Section 7 filled in
- [ ] No copied code from tutorials or other repositories without a comment and a reference here
