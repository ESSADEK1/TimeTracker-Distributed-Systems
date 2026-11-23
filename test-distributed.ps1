$ErrorActionPreference = "Continue"

$Project = "C:\Users\ESSADEK\Documents\GitHub\TimeTracker-Distributed-Systems"

Set-Location $Project

$Passed = 0
$Failed = 0

function Test-Port {
    param([int]$Port)

    $Client = New-Object System.Net.Sockets.TcpClient

    try {
        $Async = $Client.BeginConnect("127.0.0.1", $Port, $null, $null)

        if (-not $Async.AsyncWaitHandle.WaitOne(1500)) {
            return $false
        }

        $Client.EndConnect($Async)
        return $true
    }
    catch {
        return $false
    }
    finally {
        $Client.Close()
    }
}

function Check {
    param(
        [string]$Name,
        [bool]$Result
    )

    if ($Result) {
        Write-Host "[PASS] $Name" -ForegroundColor Green
        $script:Passed++
    }
    else {
        Write-Host "[FAIL] $Name" -ForegroundColor Red
        $script:Failed++
    }
}

Write-Host "`n==================================" -ForegroundColor Cyan
Write-Host " TIMETRACKER AUTOMATED TESTS"
Write-Host "==================================" -ForegroundColor Cyan

# 1. Docker check
docker info *> $null

Check "Docker Engine running" ($LASTEXITCODE -eq 0)

if ($LASTEXITCODE -ne 0) {
    exit
}

# 2. Check main services
$Ports = @{
    "API"          = 8080
    "Gateway"      = 9090
    "MariaDB"      = 3306
    "RabbitMQ"     = 5672
    "Reporting"    = 9200
    "Web Frontend" = 5173
}

Write-Host "`n--- Service Availability ---"

foreach ($Service in $Ports.Keys) {
    Check "$Service available" (Test-Port $Ports[$Service])
}

# 3. Notifications failure test
Write-Host "`n--- Failure Handling Test ---"

docker compose stop notifications

Start-Sleep -Seconds 3

Check "Notifications stopped" (-not (Test-Port 9100))

foreach ($Service in $Ports.Keys) {
    Check "$Service remains available" (Test-Port $Ports[$Service])
}

# 4. Restart Notifications
Write-Host "`n--- Recovery Test ---"

docker compose start notifications

$Healthy = $false

for ($i = 0; $i -lt 60; $i++) {

    $Container = docker compose ps -q notifications

    if ($Container) {
        $Health = docker inspect `
            --format '{{.State.Health.Status}}' $Container 2>$null

        if ($Health -eq "healthy") {
            $Healthy = $true
            break
        }
    }

    Start-Sleep -Seconds 2
}

Check "Notifications recovered and healthy" $Healthy

Check "Notifications port available" (Test-Port 9100)

# 5. Final summary
Write-Host "`n==================================" -ForegroundColor Cyan
Write-Host " TEST RESULTS"
Write-Host "==================================" -ForegroundColor Cyan

Write-Host "Passed: $Passed" -ForegroundColor Green
Write-Host "Failed: $Failed" -ForegroundColor Red

if ($Failed -eq 0) {
    Write-Host "`nALL AUTOMATED CHECKS PASSED!" -ForegroundColor Green
}
else {
    Write-Host "`nSome checks failed. Review the output." -ForegroundColor Yellow
}

Write-Host "`n==================================" -ForegroundColor Cyan