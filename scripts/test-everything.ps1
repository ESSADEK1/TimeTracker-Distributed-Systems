# scripts\test-everything.ps1
# Une seule commande : tests Go, sante Docker, RabbitMQ, E2E, pannes F1-F5,
# charge k6, latence des evenements, comparaison de replicas.
# Preuves : artifacts\test-results\SUMMARY-<date>.txt/.json et fichiers bruts dans artifacts\experiments\
#
# Usage :
#   pwsh -File scripts\test-everything.ps1             (test complet, environ 35-45 min)
#   pwsh -File scripts\test-everything.ps1 -SkipLoad   (sans k6, latence, replicas : environ 10-12 min)
#   pwsh -File scripts\test-everything.ps1 -LoadOnly   (seulement la partie charge, pour la rejouer)
param(
    [switch]$SkipLoad,
    [switch]$LoadOnly,
    [int]$ProjectionTimeoutSeconds = 180
)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$Stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$StartedAt = [DateTime]::UtcNow
$ExpDir = Join-Path $Root 'artifacts\experiments'
$ResDir = Join-Path $Root 'artifacts\test-results'
New-Item -ItemType Directory -Force -Path $ExpDir | Out-Null
New-Item -ItemType Directory -Force -Path $ResDir | Out-Null
$TranscriptPath = Join-Path $ResDir "$Stamp-test-everything.txt"
Start-Transcript -Path $TranscriptPath -Force | Out-Null

# Mot de passe temporaire pour les comptes de test k6 (uniquement dans ce processus)
if (-not $env:TEST_PASSWORD) { $env:TEST_PASSWORD = 'Temporary-Run-Password-9342' }

$Gw = 'http://127.0.0.1:9090'
$Notif = 'http://127.0.0.1:9100'
$Rep = 'http://127.0.0.1:9200'
$Web = 'http://127.0.0.1:5173'
$Rmq = 'http://127.0.0.1:15672'

$script:SkipReason = $null
$Results = [System.Collections.Generic.List[object]]::new()

function Invoke-Step {
    param([string]$Name, [scriptblock]$Body)
    Write-Host ''
    Write-Host "=== $Name ===" -ForegroundColor Cyan
    $script:SkipReason = $null
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $status = 'PASS'
    $detail = ''
    try {
        & $Body | Out-Host
        if ($script:SkipReason) { $status = 'SKIP'; $detail = $script:SkipReason }
    } catch {
        $status = 'FAIL'
        $detail = $_.Exception.Message
    }
    $seconds = [int][Math]::Round($sw.Elapsed.TotalSeconds)
    $color = 'Green'
    if ($status -eq 'FAIL') { $color = 'Red' } elseif ($status -eq 'SKIP') { $color = 'Yellow' }
    Write-Host ("[{0}] {1} ({2}s) {3}" -f $status, $Name, $seconds, $detail) -ForegroundColor $color
    $Results.Add([pscustomobject]@{ step = $Name; status = $status; seconds = $seconds; detail = $detail })
}

function Assert-Exit([string]$What) {
    if ($LASTEXITCODE -ne 0) { throw "$What failed (exit code $LASTEXITCODE)" }
}

function Wait-Http([string]$Url, [int]$TimeoutSeconds = 180) {
    $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    while ([DateTime]::UtcNow -lt $deadline) {
        try {
            $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
            if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 300) { return }
        } catch {}
        Start-Sleep -Seconds 2
    }
    throw "Timed out waiting for $Url"
}

function Wait-Stack {
    Wait-Http "$Gw/gateway/health"
    Wait-Http "$Rep/api/health"
    Wait-Http "$Notif/api/notifications/health"
    Wait-Http "$Web/"
}

function Invoke-Child {
    param([string]$ScriptName, [string]$ArgText = '')
    $path = Join-Path $Root "scripts\$ScriptName"
    $command = "& '$path' $ArgText" + '; exit $LASTEXITCODE'
    & pwsh -NoProfile -Command $command 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "$ScriptName failed (exit code $LASTEXITCODE). See the console output above." }
}

function Set-EnvValue([string]$Text, [string]$Name, [string]$Value) {
    $pattern = "(?m)^$([regex]::Escape($Name))=.*$"
    if ([regex]::IsMatch($Text, $pattern)) { return [regex]::Replace($Text, $pattern, "$Name=$Value") }
    return $Text.TrimEnd() + "`r`n$Name=$Value`r`n"
}

Write-Host "=== TimeTracker test-everything - run $Stamp ===" -ForegroundColor Cyan
Write-Host "Branch: $(git branch --show-current)   Commit: $(git log --oneline -1)"

# ---------------------------------------------------------------- 1. Prerequisites
Invoke-Step 'Prerequisites: .env, Docker engine, k6' {
    if (-not (Test-Path (Join-Path $Root '.env'))) { throw '.env is missing (copy .env.example to .env).' }
    docker version --format '{{.Server.Version}}' | Out-Host
    Assert-Exit 'docker engine (is Docker Desktop running?)'
    if (-not $SkipLoad) {
        if (-not (Get-Command k6 -ErrorAction SilentlyContinue)) { throw 'k6 is not installed or not on PATH.' }
        k6 version | Out-Host
    }
    Write-Host "PowerShell $($PSVersionTable.PSVersion)"
}
$Abort = ($Results[$Results.Count - 1].status -eq 'FAIL')

if (-not $Abort) {

    # ------------------------------------------------------------ 2. Go unit tests
    if (-not $LoadOnly) {
        Invoke-Step 'Go unit tests (5 services)' {
            if (-not (Get-Command go -ErrorAction SilentlyContinue)) {
                $script:SkipReason = 'Go is not installed on this PC (earlier run: artifacts\test-results\20261128-session-go-tests.json)'
                return
            }
            foreach ($m in 'core-service', 'time-service', 'gateway', 'reporting', 'notifications') {
                Push-Location (Join-Path $Root $m)
                try {
                    go test ./... 2>&1 | Out-Host
                    Assert-Exit "go test in $m"
                } finally { Pop-Location }
            }
        }
    }

    # ------------------------------------------------------------ 3. Start the stack
    Invoke-Step 'Docker Compose: validate, start, wait for health' {
        docker compose config --quiet
        Assert-Exit 'docker compose config'
        docker compose up -d --build 2>&1 | Out-Host
        Assert-Exit 'docker compose up'
        Wait-Stack
    }

    Invoke-Step 'All 10 services healthy' {
        $services = 'core-db', 'time-db', 'report-db', 'rabbitmq', 'core-service', 'time-service', 'reporting', 'notifications', 'gateway', 'web'
        $bad = @()
        foreach ($svc in $services) {
            $id = (docker compose ps -q $svc) | Select-Object -First 1
            $state = 'missing'
            if ($id) { $state = (docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' $id) }
            Write-Host ("  {0,-15} {1}" -f $svc, $state)
            if ($state -ne 'healthy' -and $state -ne 'running') { $bad += $svc }
        }
        if ($bad.Count -gt 0) { throw "Not healthy: $($bad -join ', ')" }
    }

    Invoke-Step 'RabbitMQ: user, queues, consumers, dead-letter empty' {
        $users = docker compose exec -T rabbitmq rabbitmqctl -q list_users
        if (-not ($users -match 'timetracker_dev')) { throw 'RabbitMQ user timetracker_dev not found' }
        $queues = @{}
        $lines = docker compose exec -T rabbitmq rabbitmqctl -q list_queues name consumers messages
        foreach ($line in $lines) {
            if ("$line" -match '^(\S+)\s+(\d+)\s+(\d+)\s*$') {
                $queues[$Matches[1]] = @{ Consumers = [int]$Matches[2]; Messages = [int]$Matches[3] }
            }
        }
        foreach ($q in 'reporting', 'notifications') {
            if (-not $queues.ContainsKey($q)) { throw "queue '$q' is missing" }
            Write-Host ("  {0,-14} consumers={1} messages={2}" -f $q, $queues[$q].Consumers, $queues[$q].Messages)
            if ($queues[$q].Consumers -lt 1) { throw "queue '$q' has no consumer" }
        }
        if (-not $queues.ContainsKey('dead-letter')) { throw "queue 'dead-letter' is missing" }
        Write-Host ("  {0,-14} consumers={1} messages={2}" -f 'dead-letter', $queues['dead-letter'].Consumers, $queues['dead-letter'].Messages)
        if ($queues['dead-letter'].Messages -ne 0) { throw "dead-letter holds $($queues['dead-letter'].Messages) message(s)" }
    }

    # ------------------------------------------------------------ 4. E2E and failures
    if (-not $LoadOnly) {
        Invoke-Step 'E2E: account -> timer -> Reporting + Notifications' {
            $e2ePath = Join-Path $ExpDir "$Stamp-e2e.json"
            Invoke-Child 'integration-chain.ps1' "-BaseUrl '$Gw' -NotificationsUrl '$Notif' -EvidencePath '$e2ePath'"
        }

        Invoke-Step 'Failures F1-F5 (RabbitMQ, Reporting, Core, Time Service, duplicate event)' {
            Invoke-Child 'run-failure-experiments.ps1' "-BaseUrl '$Gw' -NotificationsUrl '$Notif' -RabbitManagementUrl '$Rmq' -ProjectionTimeoutSeconds $ProjectionTimeoutSeconds"
            Wait-Stack
        }
    }

    # ------------------------------------------------------------ 5. Load, latency, replicas
    if ($SkipLoad) {
        Invoke-Step 'Load tests (k6), event latency, replica comparison' {
            $script:SkipReason = 'skipped with -SkipLoad'
        }
    } else {
        $envPath = Join-Path $Root '.env'
        $originalEnv = $null
        if (Test-Path $envPath) { $originalEnv = Get-Content -Raw $envPath }
        $envBackup = Join-Path $env:TEMP "tt-env-backup-$Stamp.env"
        if ($originalEnv) { Set-Content -Path $envBackup -Value $originalEnv -Encoding utf8 -NoNewline }
        try {
            Invoke-Step 'Load setup: raise rate limits in .env (restored at the end)' {
                if (-not $originalEnv) { throw '.env not readable' }
                $text = Set-EnvValue $originalEnv 'AUTH_RATE_LIMIT_PER_MINUTE' '600'
                $text = Set-EnvValue $text 'RATE_LIMIT_PER_MINUTE' '100000'
                Set-Content -Path $envPath -Value $text -Encoding utf8 -NoNewline
                docker compose up -d --force-recreate core-service gateway 2>&1 | Out-Host
                Assert-Exit 'docker compose recreate core-service gateway'
                Wait-Stack
            }

            Invoke-Step 'k6 authenticated load: 10/50/100/200 VUs x 3 repetitions x 60 s' {
                Invoke-Child 'run-performance.ps1' '-Levels 10,50,100,200 -Repetitions 3 -DurationSeconds 60'
            }

            Invoke-Step 'Event latency: at least 50 stop-to-projection samples' {
                Invoke-Child 'measure-event-latency.ps1' "-BaseUrl '$Gw' -NotificationsUrl '$Notif' -SampleCount 50 -ProjectionTimeoutSeconds 60"
            }

            Invoke-Step 'Replica comparison: 1 vs 2 Time Service replicas' {
                Invoke-Child 'compare-replicas.ps1' '-VUs 50 -DurationSeconds 60'
            }
        } finally {
            Invoke-Step 'Restore .env and normal configuration (1 Time Service replica)' {
                if ($originalEnv) { Set-Content -Path $envPath -Value $originalEnv -Encoding utf8 -NoNewline }
                docker compose up -d --force-recreate core-service gateway 2>&1 | Out-Host
                Assert-Exit 'docker compose recreate core-service gateway'
                docker compose up -d --scale time-service=1 time-service 2>&1 | Out-Host
                Assert-Exit 'docker compose scale time-service=1'
                Wait-Stack
            }
        }

        Invoke-Step 'Host details (for the report)' {
            $info = [ordered]@{
                collectedAt = [DateTime]::UtcNow.ToString('o')
                dockerVersion = (& docker version 2>&1 | Out-String).Trim()
                cpu = @(Get-CimInstance Win32_Processor | ForEach-Object { $_.Name })
                logicalProcessors = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
                totalMemoryBytes = (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
                operatingSystem = (Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber, OSArchitecture)
            }
            $info | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 (Join-Path $ExpDir "$Stamp-host-info.json")
        }
    }

    Invoke-Step 'Final state: all services up' {
        docker compose ps 2>&1 | Out-Host
    }
}

# ---------------------------------------------------------------- Summary
$failed = @($Results | Where-Object { $_.status -eq 'FAIL' }).Count
$passed = @($Results | Where-Object { $_.status -eq 'PASS' }).Count
$skipped = @($Results | Where-Object { $_.status -eq 'SKIP' }).Count
$overall = 'PASS'
if ($failed -gt 0) { $overall = 'FAIL' }

$lines = @()
$lines += "TimeTracker test-everything summary"
$lines += "Run: $Stamp   Branch: $(git branch --show-current)   Commit: $(git log --oneline -1)"
$lines += "Options: SkipLoad=$([bool]$SkipLoad) LoadOnly=$([bool]$LoadOnly)"
$lines += ''
foreach ($r in $Results) { $lines += ("{0,-4}  {1,5}s  {2}  {3}" -f $r.status, $r.seconds, $r.step, $r.detail) }
$lines += ''
$lines += "OVERALL: $overall  (PASS=$passed FAIL=$failed SKIP=$skipped)"
$lines += "Raw experiment files: artifacts\experiments\   Transcript: $TranscriptPath"

Write-Host ''
Write-Host '==================== SUMMARY ====================' -ForegroundColor Cyan
foreach ($l in $lines) { Write-Host $l }

$summaryTxt = Join-Path $ResDir "SUMMARY-$Stamp.txt"
$summaryJson = Join-Path $ResDir "SUMMARY-$Stamp.json"
$lines | Set-Content -Path $summaryTxt -Encoding utf8
[ordered]@{
    runId = $Stamp
    startedAt = $StartedAt.ToString('o')
    completedAt = [DateTime]::UtcNow.ToString('o')
    skipLoad = [bool]$SkipLoad
    loadOnly = [bool]$LoadOnly
    overall = $overall
    passed = $passed
    failed = $failed
    skipped = $skipped
    steps = @($Results)
} | ConvertTo-Json -Depth 6 | Set-Content -Path $summaryJson -Encoding utf8

Stop-Transcript | Out-Null
if ($failed -gt 0) { exit 1 } else { exit 0 }