# Raw experiment tables

Generated from `artifacts/experiments/` only. `evidence/` is excluded because those measurements predate the service split.

## Authenticated k6
| VUs | Rep | p95 latency (ms) | Throughput (req/s) | Thresholds | Source |
|---:|---:|---:|---:|---|---|
| NOT EXECUTED | — | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No current raw k6 summaries |

## Failure recovery
| Scenario | Recovery (ms) | Entries | Events | Zero loss | Source |
|---|---:|---:|---:|---|---|
| F1 RabbitMQ stopped | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No raw run |
| F2 Reporting stopped | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No raw run |
| F3 Core stopped across cache TTL | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No raw run |
| F4 Time Service restart | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No raw run |
| F5 duplicate delivery | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No raw run |

## Event latency
| Raw file | Samples | Median (ms) | p95 (ms) | Status |
|---|---:|---:|---:|---|
| No current raw event-latency file | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |

## Replica comparison
| Replicas | VUs | p95 (ms) | Throughput (req/s) | Source |
|---:|---:|---:|---:|---|
| NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No replica comparison files |
