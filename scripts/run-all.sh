#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
command -v docker >/dev/null || { echo 'Docker CLI is required.' >&2; exit 1; }
command -v pwsh >/dev/null || { echo 'PowerShell 7 (pwsh) is required for the shared authenticated experiment scripts.' >&2; exit 1; }
[[ -f .env ]] || { echo 'Copy .env.example to .env and set the team secrets first.' >&2; exit 1; }
[[ -n "${TEST_PASSWORD:-}" ]] || { echo 'Set TEST_PASSWORD in the process environment.' >&2; exit 1; }
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="artifacts/experiments"
mkdir -p "$out"
transcript="$out/$stamp-run-all.txt"
backup="$(mktemp)"
cp .env "$backup"
restore() {
  cp "$backup" .env
  rm -f "$backup"
  docker compose up -d --force-recreate core-service gateway >/dev/null 2>&1 || true
}
trap restore EXIT
set_env() {
  local key="$1" value="$2"
  if grep -q "^${key}=" .env; then
    sed -i "s/^${key}=.*/${key}=${value}/" .env
  else
    printf '%s=%s\n' "$key" "$value" >> .env
  fi
}
{
  set_env AUTH_RATE_LIMIT_PER_MINUTE 600
  set_env RATE_LIMIT_PER_MINUTE 100000
  docker compose config
  docker compose up -d --build
  for url in http://localhost:9090/gateway/health http://localhost:9200/api/health http://localhost:9100/api/notifications/health http://localhost:5173/; do
    ready=0
    for _ in $(seq 1 60); do
      if curl --fail --silent "$url" >/dev/null; then ready=1; break; fi
      sleep 2
    done
    [[ "$ready" -eq 1 ]] || { echo "Health wait timed out for $url"; exit 1; }
  done
  docker compose ps
  pwsh -NoProfile -File scripts/integration-chain.ps1 -EvidencePath "$out/$stamp-e2e.json"
  pwsh -NoProfile -File scripts/run-failure-experiments.ps1
  pwsh -NoProfile -File scripts/run-performance.ps1 -Levels 10,50,100,200 -Repetitions 3 -DurationSeconds "${LOAD_DURATION_SECONDS:-60}"
  pwsh -NoProfile -File scripts/measure-event-latency.ps1 -SampleCount "${LATENCY_SAMPLES:-50}" -ProjectionTimeoutSeconds 60
  pwsh -NoProfile -File scripts/compare-replicas.ps1 -VUs 50 -DurationSeconds "${LOAD_DURATION_SECONDS:-60}"
  {
    echo "Collected at: $(date -u --iso-8601=seconds)"
    echo '--- docker version ---'
    docker version
    echo '--- CPU ---'
    (lscpu 2>/dev/null || sysctl -n machdep.cpu.brand_string 2>/dev/null || uname -p)
    echo '--- RAM ---'
    (free -h 2>/dev/null || vm_stat 2>/dev/null || true)
    echo '--- OS ---'
    uname -a
  } > "$out/$stamp-host-info.txt" 2>&1
  echo "Raw experiments saved under $out; run python scripts/generate-results.py after measurements."
} 2>&1 | tee "$transcript"
