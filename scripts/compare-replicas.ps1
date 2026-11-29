param([int]$VUs = 50, [int]$DurationSeconds = 60)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
if (-not $env:TEST_PASSWORD) { throw 'Set TEST_PASSWORD in the process environment. It is not saved by this script.' }
$k6 = (Get-Command k6 -ErrorAction SilentlyContinue).Source
if (-not $k6) { throw 'k6 executable not found on PATH.' }
$limits = Get-Content .env -ErrorAction SilentlyContinue
$authLimit, $gatewayLimit = 10, 600
foreach ($line in $limits) {
    if ($line -match '^AUTH_RATE_LIMIT_PER_MINUTE=(\d+)') { $authLimit = [int]$Matches[1] }
    if ($line -match '^RATE_LIMIT_PER_MINUTE=(\d+)') { $gatewayLimit = [int]$Matches[1] }
}
if ($authLimit -lt ($VUs * 2) -or $gatewayLimit -lt ($VUs * 250)) { throw 'For the authenticated comparison, set AUTH_RATE_LIMIT_PER_MINUTE to at least twice VUs and RATE_LIMIT_PER_MINUTE to at least 250 times VUs, then recreate Core and Gateway.' }
$RunStamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$OutDir = Join-Path $Root 'artifacts\experiments\replicas'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$TranscriptPath = Join-Path $OutDir "$RunStamp-replica-comparison.txt"
Start-Transcript -Path $TranscriptPath -Force | Out-Null
try {
    foreach ($replicas in @(1, 2)) {
        $runId = "$RunStamp-r$replicas-v$VUs"
        $summary = Join-Path $OutDir "$runId.json"
        Write-Host "Starting $replicas time-service replica(s), VUs=$VUs, duration=${DurationSeconds}s"
        & docker compose up -d --scale "time-service=$replicas" time-service
        if ($LASTEXITCODE -ne 0) { throw "Could not scale time-service to $replicas." }
        $deadline = [DateTime]::UtcNow.AddSeconds(120)
        do {
            try {
                $health = Invoke-RestMethod 'http://localhost:9090/gateway/health' -TimeoutSec 2
                if ($health.upstream -eq 'up') { break }
            } catch {}
            Start-Sleep -Seconds 2
        } while ([DateTime]::UtcNow -lt $deadline)
        if (-not $health -or $health.upstream -ne 'up') { throw "Gateway health did not recover with $replicas time-service replica(s)." }
        & $k6 run --vus $VUs --duration "${DurationSeconds}s" --summary-export $summary -e 'BASE_URL=http://localhost:9090' -e "VUS=$VUs" -e "DURATION=${DurationSeconds}s" -e "RUN_ID=$runId" -e "TEST_PASSWORD=$env:TEST_PASSWORD" scripts\k6\authenticated-timer.js
        if ($LASTEXITCODE -ne 0) { throw "k6 failed in the $replicas-replica run; inspect $summary." }
    }
} finally {
    Stop-Transcript | Out-Null
}
Write-Host "Raw comparison JSON and transcript: $OutDir"
