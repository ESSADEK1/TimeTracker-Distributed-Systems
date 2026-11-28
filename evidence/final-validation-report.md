# Historical validation - measured before the service split

**The 30.77 ms authenticated k6 p95 and all other measurements in this file are from the old architecture, before the service split. Do not present them as results of the new architecture.**

# TimeTracker - Final Validation Report

**Generated:** 2026-11-23 19:03:59

**Overall status:** PASS

## Summary

- Passed checks: 16
- Failed checks: 0
- Authenticated P95: 30.766115 ms
- HTTP failure rate: 0
- Failed k6 checks: 0

## Validation results

| Check | Status | Details |
|---|---|---|
| Docker Engine | PASS | Docker is running. |
| Container: rabbitmq | PASS | State=running; Health=healthy |
| Container: mariadb | PASS | State=running; Health=healthy |
| Container: reporting | PASS | State=running; Health=healthy |
| Container: api | PASS | State=running; Health=healthy |
| Container: gateway | PASS | State=running; Health=healthy |
| Container: web | PASS | State=running; Health=no-healthcheck |
| Container: notifications | PASS | State=running; Health=healthy |
| Gateway API | PASS | API status: ok |
| Database connectivity | PASS | Database status: up |
| Integration chain | PASS | Valid JSON evidence: integration-chain.json |
| Event latency | PASS | Valid JSON evidence: event-latency.json |
| Authenticated k6 load test | PASS | Valid JSON evidence: authenticated-load-summary.json |
| Authenticated P95 latency | PASS | 30.77 ms; target < 1000 ms |
| HTTP failure rate | PASS | 0%; target < 5% |
| k6 failed checks | PASS | 0 failed checks |
## Evidence files

- integration-chain.json
- event-latency.json
- authenticated-load-summary.json
- final-validation.json

## Scope and limitations

This report verifies current Compose container state, API/database
connectivity, saved test evidence, and authenticated k6 performance
metrics.

Existing integration-chain evidence is checked for presence and valid
JSON; the integration test is not rerun by this script.

The load test measures the tested workload and does not establish
production-scale capacity or unlimited scalability.

