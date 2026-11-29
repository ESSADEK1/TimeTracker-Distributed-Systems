# Experiment results

## Failure scenarios F1–F5 — all passed

Run on 2026-11-29 (about 3 min) against the rebuilt Docker Compose stack through the gateway, with a membership cache TTL of 45 s. A fresh account and workspace were registered, and each scenario wrote one entry (timer start + stop) that produces two events (`time_entry.created` and `timer.stopped`). Raw output: [20261129T165405Z-f1-f5.json](results/failures/20261129T165405Z-f1-f5.json).

| Scenario | Outcome | Time to full recovery | Entries written | Events delivered | Zero loss |
|---|---|---:|---:|---:|---|
| **F1** RabbitMQ stopped | Entry saved while the broker was down; both events delivered after restart | 40.4 s | 1 | 2 | yes |
| **F2** Reporting stopped | Backlog projected after Reporting restarted | 7.8 s | 1 | 2 | yes |
| **F3** Core stopped | `200` before the 45 s cache expired; `503 workspace_authorization_unavailable` after | 56.1 s (scenario) | 1 | 2 | yes |
| **F4** Time Service killed | Entry and events survived; delivery resumed after restart | 9.7 s | 1 | 2 | yes |
| **F5** Duplicate delivery | Same `event_id` published twice; notification count stayed 77,580 → 77,580 | n/a | 1 | 2 | yes |

"Time to full recovery" is measured from the start of the scenario until both the reporting projection and the notification journal contain the entry's events. It includes the time the component was deliberately down, so it reflects the whole scenario and not only the restart.

## Performance measurements

Generated from raw run output by `python scripts/summarize-results.py`. The authenticated 10–200 VU matrix used three 60-second repetitions per level; the 200-VU set was repeated after the outbox batch optimization. The latency test used 50 samples and the replica comparison used 50 VUs for 60 seconds per setting. No numbers are filled in by hand.

Test host and tool versions: [host-info-final-20261129.json](results/host-info-final-20261129.json).

<!-- MEASURED:START -->
### Authenticated load test (k6)

| Virtual users | Runs | Median p95 latency (ms) | Median throughput (req/s) | Max HTTP failure rate |
|---:|---:|---:|---:|---:|
| 10 | 3 | 23.4 | 21.6 | 0.00% |
| 50 | 3 | 57.6 | 72.6 | 0.03% |
| 100 | 3 | 92.5 | 95.1 | 0.06% |
| 200 | 3 | 889.3 | 75.9 | 0.10% |

### Event latency (timer stop to reporting projection)

| Samples | Median (ms) | p95 (ms) | Zero event loss | Source |
|---:|---:|---:|---|---|
| 50 | 249.6 | 466.9 | yes | `event-latency-final-20261129.json` |

### One vs two Time Service replicas

| Replicas | Virtual users | p95 latency (ms) | Throughput (req/s) |
|---:|---:|---:|---:|
| 1 | 50 | 55.3 | 73.6 |
| 2 | 50 | 62.5 | 73.1 |

<!-- MEASURED:END -->
