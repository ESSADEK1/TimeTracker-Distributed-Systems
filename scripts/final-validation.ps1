
$ErrorActionPreference = "Stop"

# ==========================================
# TIMETRACKER FINAL VALIDATION
# Health + Evidence + Performance + Report
# PowerShell 5.1 compatible
# ==========================================

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$Evidence = Join-Path $Root "evidence"
$Gateway = "http://localhost:9090"

$Results = @()
$Failures = 0

New-Item -ItemType Directory -Force -Path $Evidence | Out-Null

function Add-Check {
    param(
        [string]$Name,
        [bool]$Passed,
        [string]$Details
    )

    $script:Results += [PSCustomObject]@{
        Check   = $Name
        Status  = if ($Passed) { "PASS" } else { "FAIL" }
        Details = $Details
    }

    if (!$Passed) {
        $script:Failures++
    }

    $Status = if ($Passed) { "PASS" } else { "FAIL" }
    $Color = if ($Passed) { "Green" } else { "Red" }

    Write-Host "[$Status] $Name - $Details" -ForegroundColor $Color
}

Write-Host "`n======================================"
Write-Host " TIMETRACKER FINAL VALIDATION"
Write-Host "======================================"

# 1. Docker
Write-Host "`n[1/6] Docker and Compose"

try {
    docker info | Out-Null

    if ($LASTEXITCODE -ne 0) {
        throw "Docker Engine unavailable."
    }

    Add-Check "Docker Engine" $true "Docker is running."
}
catch {
    Add-Check "Docker Engine" $false $_.Exception.Message
    throw "Cannot continue without Docker."
}

# 2. Compose services
Write-Host "`n[2/6] Container health"

$Services = @(docker compose config --services)

if ($LASTEXITCODE -ne 0 -or $Services.Count -eq 0) {
    throw "Could not discover Compose services."
}

foreach ($Service in $Services) {
    $ContainerId = docker compose ps -q $Service

    if ($LASTEXITCODE -ne 0 -or !$ContainerId) {
        Add-Check "Container: $Service" $false "Container is not running."
        continue
    }

    $Inspect = docker inspect --format '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' $ContainerId

    if ($LASTEXITCODE -ne 0) {
        Add-Check "Container: $Service" $false "Could not inspect container."
        continue
    }

    $Parts = $Inspect -split '\|'
    $State = $Parts[0]
    $Health = $Parts[1]

    $Passed = ($State -eq "running") -and ($Health -ne "unhealthy")

    Add-Check "Container: $Service" $Passed "State=$State; Health=$Health"
}

# 3. API and database health
Write-Host "`n[3/6] Gateway and database"

try {
    $Health = Invoke-RestMethod "$Gateway/api/health" -TimeoutSec 10

    $DbOK = ($Health.database -eq "up")
    $ApiOK = ($Health.status -eq "ok")

    Add-Check "Gateway API" $ApiOK "API status: $($Health.status)"
    Add-Check "Database connectivity" $DbOK "Database status: $($Health.database)"
}
catch {
    Add-Check "Gateway/API database health" $false $_.Exception.Message
}

# 4. Verify existing evidence
Write-Host "`n[4/6] Distributed-system evidence"

$EvidenceFiles = @(
    @{
        Name = "Integration chain"
        Path = "integration-chain.json"
    },
    @{
        Name = "Event latency"
        Path = "event-latency.json"
    },
    @{
        Name = "Authenticated k6 load test"
        Path = "authenticated-load-summary.json"
    }
)

foreach ($Item in $EvidenceFiles) {
    $File = Join-Path $Evidence $Item.Path

    try {
        if (!(Test-Path $File)) {
            throw "Evidence file missing."
        }

        $Json = Get-Content $File -Raw | ConvertFrom-Json

        Add-Check $Item.Name $true "Valid JSON evidence: $($Item.Path)"
    }
    catch {
        Add-Check $Item.Name $false $_.Exception.Message
    }
}

# 5. Analyze authenticated k6 summary
Write-Host "`n[5/6] Performance analysis"

$K6File = Join-Path $Evidence "authenticated-load-summary.json"

$P95 = $null
$FailureRate = $null
$CheckFailures = $null

try {
    if (!(Test-Path $K6File)) {
        throw "k6 summary file is missing."
    }

    $K6 = Get-Content $K6File -Raw | ConvertFrom-Json
    $Metrics = $K6.metrics

    # Correct k6 JSON structure:
    # Metrics are direct properties, not nested under .values

    $P95 = $Metrics.http_req_duration.'p(95)'
    $FailureRate = $Metrics.http_req_failed.value
    $CheckFailures = $Metrics.checks.fails

    if ($null -eq $P95 -or
        $null -eq $FailureRate -or
        $null -eq $CheckFailures) {
        throw "Required k6 metrics are missing."
    }

    $P95 = [double]$P95
    $FailureRate = [double]$FailureRate
    $CheckFailures = [int]$CheckFailures

    Add-Check "Authenticated P95 latency" `
        ($P95 -lt 1000) `
        "$([math]::Round($P95, 2)) ms; target < 1000 ms"

    Add-Check "HTTP failure rate" `
        ($FailureRate -lt 0.05) `
        "$([math]::Round($FailureRate * 100, 3))%; target < 5%"

    Add-Check "k6 failed checks" `
        ($CheckFailures -eq 0) `
        "$CheckFailures failed checks"
}
catch {
    Add-Check "k6 performance analysis" $false $_.Exception.Message
}

# 6. Generate final reports
Write-Host "`n[6/6] Generating reports"

$PassedCount = @($Results | Where-Object Status -eq "PASS").Count
$FailedCount = @($Results | Where-Object Status -eq "FAIL").Count

$Overall = if ($FailedCount -eq 0) { "PASS" } else { "FAIL" }

$Report = [PSCustomObject]@{
    Project = "TimeTracker Distributed Systems"
    GeneratedAt = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    OverallStatus = $Overall
    PassedChecks = $PassedCount
    FailedChecks = $FailedCount
    Performance = [PSCustomObject]@{
        AuthenticatedP95Ms = $P95
        HttpFailureRate = $FailureRate
        FailedK6Checks = $CheckFailures
    }
    Checks = $Results
}

$JsonPath = Join-Path $Evidence "final-validation.json"
$MarkdownPath = Join-Path $Evidence "final-validation-report.md"

$Report | ConvertTo-Json -Depth 8 |
    Set-Content $JsonPath -Encoding UTF8

$Markdown = @"
# TimeTracker - Final Validation Report

**Generated:** $($Report.GeneratedAt)

**Overall status:** $Overall

## Summary

- Passed checks: $PassedCount
- Failed checks: $FailedCount
- Authenticated P95: $P95 ms
- HTTP failure rate: $FailureRate
- Failed k6 checks: $CheckFailures

## Validation results

| Check | Status | Details |
|---|---|---|
"@

foreach ($Result in $Results) {
    $SafeDetails = $Result.Details -replace '\|', '/'
    $Markdown += "`n| $($Result.Check) | $($Result.Status) | $SafeDetails |"
}

$Markdown += @"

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
"@

$Markdown | Set-Content $MarkdownPath -Encoding UTF8

Write-Host "`n======================================"
Write-Host " FINAL VALIDATION SUMMARY"
Write-Host "======================================"

Write-Host "Passed: $PassedCount" -ForegroundColor Green
Write-Host "Failed: $FailedCount" -ForegroundColor $(if ($FailedCount -eq 0) { "Green" } else { "Red" })
Write-Host "Overall: $Overall"

Write-Host "`nGenerated files:"
Write-Host $JsonPath
Write-Host $MarkdownPath

if ($FailedCount -gt 0) {
    exit 1
}

exit 0
