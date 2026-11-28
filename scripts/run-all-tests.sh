#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
mkdir -p artifacts/test-results
LOG="artifacts/test-results/run-$STAMP.txt"
exec > >(tee "$LOG") 2>&1
for module in core-service time-service gateway reporting notifications; do
  echo "=== go test: $module ==="
  (cd "$module" && go test ./...)
done
docker compose config --quiet
docker compose up -d --build
if command -v pwsh >/dev/null 2>&1; then
  pwsh -NoProfile -File scripts/integration-chain.ps1 -EvidencePath "artifacts/test-results/integration-$STAMP.json"
else
  echo 'ERROR: PowerShell 7 (pwsh) required to run authenticated integration chain.' >&2
  exit 2
fi
