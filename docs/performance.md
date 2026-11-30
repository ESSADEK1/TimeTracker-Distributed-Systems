# Performance measurements: how to run and publish them

The brief requires at least one performance or load measurement, presented as tables or charts **with an interpretation**.
The measurement scripts already exist; this page is the exact procedure to produce the evidence and put it in the repository.
No number in this repository is typed by hand: tables are generated from raw files.

## What is measured

| Experiment | Script | Output | Question answered |
|---|---|---|---|
| Authenticated load test, 10 / 50 / 100 / 200 virtual users, 3 repetitions each | `scripts/run-performance.ps1` | `artifacts/experiments/performance/*.json` | How do p95 latency and throughput change with load through the gateway? |
| Timer-stop to reporting-projection latency (50+ samples) | `scripts/measure-event-latency.ps1` | `artifacts/experiments/event-latency-*.json` | How long is the asynchronous path (outbox, RabbitMQ, Reporting) in practice? |
| One vs two Time Service replicas at 50 VUs | `scripts/compare-replicas.ps1` | `artifacts/experiments/replicas/*.json` | Does horizontal scaling of the Time Service help? |
| Failure scenarios F1-F5 | `scripts/run-failure-experiments.ps1` | `artifacts/experiments/failures/*.json` | Does the system keep every entry and event through each failure? Results in `results.md` |

## Prerequisites

- Docker Desktop with Compose v2, and the stack built: `docker compose up -d --build`
- PowerShell 7 (`pwsh`), k6 on the PATH (`k6 version`), Python 3 with Pillow (`pip install -r scripts/requirements-plots.txt`)
- `.env` copied from `.env.example`

## Run (Windows cmd)

```bat
copy .env.example .env
set TEST_PASSWORD=choose-a-temporary-password
pwsh -File scripts\run-all.ps1
```

`run-all.ps1` raises the rate limits for the run (`AUTH_RATE_LIMIT_PER_MINUTE=600`, `RATE_LIMIT_PER_MINUTE=100000`), executes the
end-to-end chain, F1-F5, the k6 levels, the latency test and the replica comparison, records the host hardware in
`*-host-info.json`, then restores your `.env`. Expect roughly 30-40 minutes; sequential account provisioning for 100 and 200 VUs adds time beyond the 12 one-minute measurements.
Do not use the machine for anything heavy meanwhile, otherwise the numbers measure your other applications.

To run only one experiment, call its script directly. The load scripts refuse to start if the rate limits in `.env` are too low,
because a rate-limited run measures the limiter, not the system.

## Publish the evidence into the repository

`artifacts/` is git-ignored, but the brief asks for the experimental results in the repository. After the run:

```bat
pip install -r scripts\requirements-plots.txt
python scripts\publish-results.py
```

On Windows, make sure `python` runs the same Python installation that `pip` installed Pillow into; if Python is managed through the Windows launcher, use `py -m pip install -r scripts\requirements-plots.txt` and `py scripts\publish-results.py`.

This copies the raw JSON evidence into `docs/results/`, draws the charts into `docs/results/graphs/`, fills the tables in
`docs/results.md`, and refuses to copy anything if a secret from `.env` appears in a file. Then commit `docs/results/` and `docs/results.md`.

## Interpret the results (this is graded)

Write the interpretation in the report, using the generated tables. Questions to answer with your own numbers:

1. Where does p95 latency start to climb as VUs increase, and does throughput keep growing or flatten? That point is the practical capacity of one host.
2. What is the failure rate at 200 VUs? The k6 thresholds are `http_req_failed < 2%` and `p95 < 1500 ms`: say whether they held.
3. What is the median and p95 delay of the asynchronous path, and why is it acceptable (or not) for reports?
4. Did two Time Service replicas help? On a single laptop all containers share the same CPU and the databases are not replicated, so a small or no gain is a legitimate, explainable result. Say so; do not hide it.
5. State the limits: single host, development configuration, simulated users, one database instance per service.

## Record the test environment

Report the CPU, RAM, OS and Docker version from `artifacts/experiments/*-host-info.json`, the k6 version, the number of
repetitions and the test duration, so that the measurements can be reproduced.
