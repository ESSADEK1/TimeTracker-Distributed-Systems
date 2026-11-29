param([int]$LoadDurationSeconds = 60, [int]$LatencySamples = 50, [int]$FailureTimeoutSeconds = 120, [switch]$SkipFailures)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
if (-not (Test-Path '.env')) { throw 'Copy .env.example to .env and set the team secrets before running this script.' }
if (-not $env:TEST_PASSWORD) { throw 'Set TEST_PASSWORD in the process environment. It is used only for temporary k6 accounts.' }
$RunStamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$OutDir = Join-Path $Root 'artifacts\experiments'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$TranscriptPath = Join-Path $OutDir "$RunStamp-run-all.txt"
$EnvPath = Join-Path $Root '.env'
$OriginalEnv = Get-Content -Raw $EnvPath
$RestoreEnv = $true

function Set-EnvValue([string]$Text, [string]$Name, [string]$Value) {
    $pattern = "(?m)^$([regex]::Escape($Name))=.*$"
    if ([regex]::IsMatch($Text, $pattern)) { return [regex]::Replace($Text, $pattern, "$Name=$Value") }
    return $Text.TrimEnd() + "`r`n$Name=$Value`r`n"
}

function Wait-Http([string]$Url, [int]$TimeoutSeconds = 120) {
    $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    do {
        try {
            $response = Invoke-WebRequest -Uri $Url -TimeoutSec 3 -UseBasicParsing
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300) { return }
        } catch {}
        Start-Sleep -Seconds 2
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Health wait timed out for $Url"
}

Start-Transcript -Path $TranscriptPath -Force | Out-Null
try {
    $adjusted = Set-EnvValue $OriginalEnv 'AUTH_RATE_LIMIT_PER_MINUTE' '600'
    $adjusted = Set-EnvValue $adjusted 'RATE_LIMIT_PER_MINUTE' '100000'
    Set-Content -Path $EnvPath -Value $adjusted -Encoding utf8
    & docker compose config
    if ($LASTEXITCODE -ne 0) { throw 'docker compose config failed; see the transcript.' }
    & docker compose up -d --build
    if ($LASTEXITCODE -ne 0) { throw 'docker compose up -d --build failed.' }
    Wait-Http 'http://localhost:9090/gateway/health'
    Wait-Http 'http://localhost:9200/api/health'
    Wait-Http 'http://localhost:9100/api/notifications/health'
    Wait-Http 'http://localhost:5173/'
    & docker compose ps
    if ($LASTEXITCODE -ne 0) { throw 'docker compose ps failed.' }

    $e2ePath = Join-Path $OutDir "$RunStamp-e2e.json"
    & (Join-Path $PSScriptRoot 'integration-chain.ps1') -EvidencePath $e2ePath
    if ($LASTEXITCODE -ne 0) { throw 'Authenticated E2E chain failed.' }

    if ($SkipFailures) {
        Write-Host 'Skipping F1-F5 failure experiments (-SkipFailures). Existing results in docs/results are kept.'
    } else {
        & (Join-Path $PSScriptRoot 'run-failure-experiments.ps1') -ProjectionTimeoutSeconds $FailureTimeoutSeconds
        if ($LASTEXITCODE -ne 0) { throw 'F1–F5 failure experiments failed.' }
    }

    & (Join-Path $PSScriptRoot 'run-performance.ps1') -Levels @(10, 50, 100, 200) -Repetitions 3 -DurationSeconds $LoadDurationSeconds
    if ($LASTEXITCODE -ne 0) { throw 'k6 load tests failed.' }

    & (Join-Path $PSScriptRoot 'measure-event-latency.ps1') -SampleCount $LatencySamples -ProjectionTimeoutSeconds 60
    if ($LASTEXITCODE -ne 0) { throw 'Event latency experiment failed.' }

    & (Join-Path $PSScriptRoot 'compare-replicas.ps1') -VUs 50 -DurationSeconds $LoadDurationSeconds
    if ($LASTEXITCODE -ne 0) { throw 'Replica comparison failed.' }

    $info = [ordered]@{
        collectedAt = [DateTime]::UtcNow.ToString('o')
        dockerVersion = (& docker version 2>&1 | Out-String).Trim()
        cpu = @(Get-CimInstance Win32_Processor | ForEach-Object { $_.Name })
        logicalProcessors = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
        totalMemoryBytes = (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
        operatingSystem = (Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber, OSArchitecture)
    }
    $info | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 (Join-Path $OutDir "$RunStamp-host-info.json")
    Write-Host "All raw experiment files are under artifacts/experiments. Plot k6 results with scripts/plot-performance.py."
} finally {
    if ($RestoreEnv) {
        Set-Content -Path $EnvPath -Value $OriginalEnv -Encoding utf8
        try { & docker compose up -d --force-recreate core-service gateway | Out-Null } catch {}
        $RestoreEnv = $false
    }
    Stop-Transcript | Out-Null
}
