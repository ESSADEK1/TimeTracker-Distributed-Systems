# Failure experiments — completion status

F1–F5 are not safe to count as passing against this revision because the Time outbox relay, TTL authorization cache, and event_id deduplication are not implemented. Docker was unavailable during this delivery. Existing `scripts/demo-broker-outage.ps1` provides a broker-stop demonstration against the legacy API but does not prove durable Time event recovery.

After completing those mechanisms, use the scripts in `../` (`demo-broker-outage.ps1`, `integration-chain.ps1`) as starting points. Record UTC start/stop/recovery timestamps and raw API/consumer logs under `artifacts/experiments/`. Never change a NOT EXECUTED result to PASS without the corresponding run output.
