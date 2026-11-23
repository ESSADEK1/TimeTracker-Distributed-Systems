# TimeTracker Distributed Systems — Presentation and Demo

**10-minute presentation + 5-minute demonstration.** Team: Mohamed Aderak and Oussama Essadek.

## Slide 1 — Problem and objective (1 minute)

Time tracking is a synchronous user operation. Reporting is secondary work that can happen asynchronously. Goal: keep timer writes available while an independent projection and notification consumer process events.

**Speaker cue:** TimeTracker's API remains the source of truth; this project adds distributed consumers around it.

## Slide 2 — Architecture (2 minutes)

Show the seven Compose services: web, gateway, API, MariaDB, RabbitMQ, Reporting Service, Notifications Service. Explain that each process has its own container and Dockerfile. Reporting has a separate database schema and notifications has a JSONL volume. All containers run on one host.

## Slide 3 — Communication choices (1 minute)

REST handles browser-to-gateway, gateway-to-API, and API-to-reporting summary requests. RabbitMQ topic messages handle API-to-reporting and API-to-notifications delivery. REST gives an immediate answer; a broker lets consumers process independently.

## Slide 4 — Timer event and projection (1 minute)

On stop, the API updates MariaDB and emits `timer.stopped` with entry/workspace/user/project IDs, minutes, start, and end. Reporting inserts using `(event_type, entry_id)` as an idempotency key and acknowledges after commit. The UI gets the report through the authenticated API proxy.

## Slide 5 — Failure behavior (1 minute)

Broker loss does not block the primary timer write. The API publisher retries and buffers up to a bounded in-memory queue; consumers reconnect. Reporting outages make the distributed card unavailable while the primary report remains usable. API outages surface through the gateway as 502.

## Slide 6 — HTTP performance results (1 minute)

Use the archived stress JSON: 7,710.3 requests/s direct API versus 2,844.8 through gateway, with p95 15.08 ms vs 30.89 ms and zero failed requests in each file. Clarify scope: health and plans endpoints at 50 VUs; no authenticated reporting or event latency in these k6 runs. The proxy path added overhead in this run; this is not a controlled causal benchmark.

## Slide 7 — Tests and event latency (1 minute)

Run `scripts/integration-chain.ps1` and show its JSON proving timer stop, reporting projection, and notification delivery. Run `scripts/measure-event-latency.ps1 -SampleCount 20` and show measured median/p95. If run outputs are absent, say the measurement has not been run; never substitute example values.

## Slide 8 — Limits, contributions, conclusion (2 minutes)

State one-host deployment, shared MariaDB server with separate schemas, bounded in-memory publisher buffer, and missing update/delete projection events. Mohamed Aderak handled the full-stack frontend/backend application; Oussama Essadek handled the distributed-systems implementation and experiments. The assignment asks for 3–4 students; the reported team has two, so confirm the approved team size with the instructor. Conclude that asynchronous projection isolates report processing from timer writes, with evidence and limits stated plainly.

## Five-minute live demo

1. Open Reports and point out the distributed projection.
2. Run `scripts/demo-broker-outage.ps1`; stop RabbitMQ.
3. Stop a timer in the UI while the broker is down; verify the entry is saved.
4. Restart RabbitMQ and show API and reporting reconnect logs.
5. Refresh Reports and show the projection update. Explain why the API must stay running while its pending messages are only in memory.

Save the console output and before/after screenshots to `evidence/` and record outage and recovery timestamps. If the run has not happened, present this as the planned demo, not as an observed result.
