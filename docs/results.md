# Experiment results

## Failure scenarios F1–F5 — all passed

Run on 2026-11-28 (about 2 min 20 s) against the full Docker Compose stack through the gateway, with a membership cache TTL of 45 s. A fresh account and workspace were registered, and each scenario wrote one entry (timer start + stop) that produces two events (`time_entry.created` and `timer.stopped`). Raw output: [results/failure-experiments-20261128.json](results/failure-experiments-20261128.json).

| Scenario | Outcome | Time to full recovery | Entries written | Events delivered | Zero loss |
|---|---|---:|---:|---:|---|
| **F1** RabbitMQ stopped | Entry saved while the broker was down; both events delivered after restart | 69.0 s | 1 | 2 | yes |
| **F2** Reporting stopped | Backlog projected after Reporting restarted | 3.5 s | 1 | 2 | yes |
| **F3** Core stopped | `200` before the cache expired; `503 workspace_authorization_unavailable` after | 52.1 s (scenario) | 1 | 2 | yes |
| **F4** Time Service killed | Entry and events survived; delivery resumed after restart | 7.6 s | 1 | 2 | yes |
| **F5** Duplicate delivery | Same `event_id` published twice; notification count stayed 20 → 20 | n/a | 1 | 2 | yes |

"Time to full recovery" is measured from the start of the scenario until both the reporting projection and the notification journal contain the entry's events. It includes the time the component was deliberately down, so it reflects the whole scenario and not only the restart.

## Performance measurements

Generated from raw run output by `python scripts/summarize-results.py` after `scripts/run-all.ps1`. A measurement with no raw file is listed as not measured; no numbers are filled in by hand.

<!-- MEASURED:START -->
### Authenticated load test (k6)

Not measured yet.

### Event latency (timer stop to reporting projection)

Not measured yet.

### One vs two Time Service replicas

Not measured yet.

<!-- MEASURED:END -->
