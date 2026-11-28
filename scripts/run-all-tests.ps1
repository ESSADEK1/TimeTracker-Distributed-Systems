param([switch]$SkipDocker)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
Set-Location $root
$stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
$out=Join-Path $root "artifacts/test-results/run-$stamp.txt"
New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
Start-Transcript -Path $out | Out-Null
try {
  foreach($module in @('core-service','time-service','gateway','reporting','notifications')) {
    Push-Location (Join-Path $root $module)
    try { go test ./...; if($LASTEXITCODE -ne 0){ throw "Go tests failed in $module" } }
    finally { Pop-Location }
  }
  docker compose config --quiet
  if($LASTEXITCODE -ne 0){ throw 'docker compose config failed' }
  if(-not $SkipDocker) {
    docker compose up -d --build
    if($LASTEXITCODE -ne 0){ throw 'Docker Compose start failed' }
    & (Join-Path $root 'scripts/integration-chain.ps1') -EvidencePath (Join-Path $root "artifacts/test-results/integration-$stamp.json")
    if($LASTEXITCODE -ne 0){ throw 'Authenticated integration chain failed' }
  } else { Write-Warning 'Docker deployment and integration tests skipped by explicit option.' }
  Write-Host 'PASS: requested commands completed.'
} catch { Write-Error $_; exit 1 }
finally { Stop-Transcript | Out-Null }
