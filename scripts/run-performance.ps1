param([int[]]$Levels = @(10,50,100,200), [int]$Repetitions = 3, [int]$DurationSeconds = 60)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
Set-Location $root
$k6=(Get-Command k6 -ErrorAction SilentlyContinue).Source
if(-not $k6){ throw 'k6 executable not found on PATH.' }
if(-not $env:TEST_PASSWORD){ throw 'Set TEST_PASSWORD in the process environment. It is not saved by this script.' }
New-Item -ItemType Directory -Force artifacts\experiments\performance | Out-Null
$runId=[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$transcript=Join-Path $root "artifacts\experiments\performance\$runId-loadtest.txt"
$limits=Get-Content .env -ErrorAction SilentlyContinue
$authLimit=10
$gatewayLimit=600
foreach($line in $limits){
  if($line -match '^AUTH_RATE_LIMIT_PER_MINUTE=(\d+)'){ $authLimit=[int]$Matches[1] }
  if($line -match '^RATE_LIMIT_PER_MINUTE=(\d+)'){ $gatewayLimit=[int]$Matches[1] }
}
if($authLimit -lt 400 -or $gatewayLimit -lt 50000){ throw 'For 200 VU runs, set AUTH_RATE_LIMIT_PER_MINUTE=600 and RATE_LIMIT_PER_MINUTE=100000 in .env, then recreate core-service and gateway.' }
Start-Transcript -Path $transcript -Force | Out-Null
foreach($vus in $Levels){ for($rep=1;$rep -le $Repetitions;$rep++){
  $id="$runId-v$vus-r$rep"
  $out="artifacts/experiments/performance/$id.json"
  Write-Host "Running authenticated k6: vus=$vus repetition=$rep duration=${DurationSeconds}s"
  & $k6 run --vus $vus --duration "${DurationSeconds}s" --summary-export $out -e "BASE_URL=http://localhost:9090" -e "VUS=$vus" -e "DURATION=${DurationSeconds}s" -e "RUN_ID=$id" -e "TEST_PASSWORD=$env:TEST_PASSWORD" scripts\k6\authenticated-timer.js
  if($LASTEXITCODE -ne 0){ throw "k6 failed for $id; inspect output and raw JSON." }
}}
Stop-Transcript | Out-Null
Write-Host "Raw summaries saved under artifacts/experiments/performance; console output: $transcript"
