
param(
    [string]$ComposeProject = "timetracker-final",
    [string]$BaseApi = "http://127.0.0.1:8080",
    [string]$Gateway = "http://127.0.0.1:9090",
    [string]$Frontend = "http://127.0.0.1:5173",
    [string]$Reporting = "http://127.0.0.1:9200",
    [string]$Notifications = "http://127.0.0.1:9100",
    [int]$EventWaitSeconds = 45
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$Root = (Get-Location).Path
$ResultsDir = Join-Path $Root "artifacts\test-results"
New-Item -ItemType Directory -Force -Path $ResultsDir | Out-Null

$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$ReportPath = Join-Path $ResultsDir "test-report-$Stamp.txt"
$JsonPath = Join-Path $ResultsDir "test-report-$Stamp.json"

$script:Results = @()
$script:Session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$script:CsrfToken = $null
$script:WorkspaceId = $null
$script:UserId = $null
$script:ApiReady = $false
$script:Registered = $false

function Add-Result {
    param(
        [string]$Name,
        [string]$Status,
        [string]$Details
    )

    $script:Results += [PSCustomObject]@{
        Test = $Name
        Status = $Status
        Details = $Details
        Time = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    }

    $color = if ($Status -eq "PASS") {
        "Green"
    } elseif ($Status -eq "FAIL") {
        "Red"
    } else {
        "Yellow"
    }

    Write-Host "[$Status] $Name - $Details" -ForegroundColor $color
}

function Run-Test {
    param(
        [string]$Name,
        [scriptblock]$Action
    )

    try {
        $details = & $Action
        Add-Result -Name $Name -Status "PASS" -Details ([string]$details)
        return $true
    }
    catch {
        Add-Result -Name $Name -Status "FAIL" -Details $_.Exception.Message
        return $false
    }
}

function Get-HttpStatus {
    param($ErrorRecord)

    try {
        return [int]$ErrorRecord.Exception.Response.StatusCode
    }
    catch {
        return 0
    }
}

function Get-PropertyValue {
    param(
        $Object,
        [string[]]$Names
    )

    if ($null -eq $Object) {
        return $null
    }

    foreach ($name in $Names) {
        $property = $Object.PSObject.Properties[$name]
        if ($null -ne $property -and $null -ne $property.Value) {
            return $property.Value
        }
    }

    return $null
}

function Call-Api {
    param(
        [string]$Method,
        [string]$Path,
        $Body = $null,
        [switch]$UseCsrf
    )

    $headers = @{}

    if ($UseCsrf) {
        if ([string]::IsNullOrWhiteSpace($script:CsrfToken)) {
            throw "CSRF token is unavailable"
        }

        $headers["X-CSRF-Token"] = $script:CsrfToken
    }

    $params = @{
        Uri = "$BaseApi$Path"
        Method = $Method
        WebSession = $script:Session
        Headers = $headers
        TimeoutSec = 15
    }

    if ($null -ne $Body) {
        $params["ContentType"] = "application/json"
        $params["Body"] = ($Body | ConvertTo-Json -Depth 10 -Compress)
    }

    return Invoke-RestMethod @params
}

function Wait-ForEvent {
    param(
        [int]$OldNotificationCount,
        [int]$WorkspaceId
    )

    $deadline = (Get-Date).AddSeconds($EventWaitSeconds)
    $notificationReceived = $false
    $reportReceived = $false

    while ((Get-Date) -lt $deadline) {
        try {
            $notifications = Invoke-RestMethod `
                -Uri "$Notifications/api/notifications" `
                -TimeoutSec 5

            if ([int]$notifications.total -gt $OldNotificationCount) {
                $notificationReceived = $true
            }
        }
        catch {
            # Retry until timeout.
        }

        try {
            $report = Call-Api -Method "GET" `
                -Path "/api/w/$WorkspaceId/distributed-report"

            if ([int]$report.entryCount -gt 0) {
                $reportReceived = $true
            }
        }
        catch {
            # Retry until timeout.
        }

        if ($notificationReceived -and $reportReceived) {
            return "Reporting projection and Notifications both received the event"
        }

        Start-Sleep -Seconds 2
    }

    $missing = @()

    if (-not $notificationReceived) {
        $missing += "Notifications did not receive a new event"
    }

    if (-not $reportReceived) {
        $missing += "Reporting projection did not contain an entry"
    }

    throw ($missing -join "; ")
}

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host " TIMETRACKER - AUTOMATED TEST SUITE" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "Project: $ComposeProject"
Write-Host "Folder:  $Root"
Write-Host "Started: $(Get-Date)"
Write-Host ""

# ------------------------------------------------------------
# 1. Docker Compose services
# ------------------------------------------------------------

Write-Host "`n--- 1. DOCKER COMPOSE ---" -ForegroundColor Cyan

$composeAvailable = $false

Run-Test "Docker Compose command" {
    $version = & docker compose version 2>&1

    if ($LASTEXITCODE -ne 0) {
        throw "Docker Compose is unavailable"
    }

    $script:composeAvailable = $true
    return ($version | Select-Object -First 1)
} | Out-Null

if ($composeAvailable) {
    Run-Test "All seven Compose services running" {
        $services = @(
            "mariadb",
            "api",
            "gateway",
            "web",
            "rabbitmq",
            "notifications",
            "reporting"
        )

        $running = @(
            & docker compose -p $ComposeProject ps --services --filter "status=running" 2>&1
        )

        if ($LASTEXITCODE -ne 0) {
            throw ($running -join " ")
        }

        $missing = @(
            $services | Where-Object {
                $_ -notin $running
            }
        )

        if ($missing.Count -gt 0) {
            throw "Services not running: $($missing -join ', ')"
        }

        return "All seven expected services are running"
    } | Out-Null
}

# ------------------------------------------------------------
# 2. HTTP health checks
# ------------------------------------------------------------

Write-Host "`n--- 2. SERVICE HEALTH ---" -ForegroundColor Cyan

Run-Test "Frontend HTTP" {
    $r = Invoke-WebRequest -Uri $Frontend -UseBasicParsing -TimeoutSec 10
    if ([int]$r.StatusCode -ne 200) {
        throw "Frontend returned HTTP $($r.StatusCode)"
    }
    return "HTTP $($r.StatusCode)"
} | Out-Null

Run-Test "API health and database" {
    $r = Invoke-RestMethod -Uri "$BaseApi/api/health" -TimeoutSec 10

    if ($r.status -ne "ok" -or $r.database -ne "up") {
        throw "API or database health is degraded"
    }

    $script:ApiReady = $true
    return "API healthy; database up"
} | Out-Null

Run-Test "Gateway health and upstream" {
    $r = Invoke-RestMethod -Uri "$Gateway/gateway/health" -TimeoutSec 10

    if ($r.gateway -ne "up" -or $r.upstream -ne "up") {
        throw "Gateway or API upstream is unavailable"
    }

    return "Gateway and API upstream healthy"
} | Out-Null

Run-Test "Reporting health" {
    $r = Invoke-RestMethod -Uri "$Reporting/api/health" -TimeoutSec 10

    if ($r.status -ne "up") {
        throw "Reporting service is not healthy"
    }

    return "Reporting service up"
} | Out-Null

Run-Test "Notifications health" {
    $r = Invoke-RestMethod -Uri "$Notifications/api/notifications/health" -TimeoutSec 10

    if ($r.service -ne "up") {
        throw "Notifications service is not healthy"
    }

    return "Notifications service up; broker: $($r.broker)"
} | Out-Null

# ------------------------------------------------------------
# 3. API authentication and CSRF
# ------------------------------------------------------------

Write-Host "`n--- 3. AUTHENTICATION AND SECURITY ---" -ForegroundColor Cyan

if ($script:ApiReady) {

    Run-Test "CSRF token endpoint" {
        $csrf = Invoke-RestMethod `
            -Uri "$BaseApi/api/auth/csrf" `
            -Method GET `
            -WebSession $script:Session `
            -TimeoutSec 10

        if ([string]::IsNullOrWhiteSpace($csrf.csrfToken)) {
            throw "CSRF token missing"
        }

        $script:CsrfToken = [string]$csrf.csrfToken

        $cookie = $script:Session.Cookies.GetCookies([Uri]$BaseApi) |
            Where-Object { $_.Name -eq "tt_csrf" } |
            Select-Object -First 1

        if ($null -eq $cookie) {
            throw "CSRF cookie was not set"
        }

        return "CSRF token and cookie obtained"
    } | Out-Null

    Run-Test "CSRF protection rejects missing token" {
        try {
            Invoke-RestMethod `
                -Uri "$BaseApi/api/auth/logout" `
                -Method POST `
                -WebSession $script:Session `
                -ContentType "application/json" `
                -Body "{}" `
                -TimeoutSec 10 | Out-Null

            throw "Request unexpectedly succeeded without CSRF header"
        }
        catch {
            $status = Get-HttpStatus $_

            if ($status -ne 403) {
                throw "Expected HTTP 403, got HTTP $status"
            }
        }

        return "Missing CSRF header correctly rejected with HTTP 403"
    } | Out-Null

    Run-Test "Public plans endpoint" {
        $r = Call-Api -Method "GET" -Path "/api/plans"

        if ($null -eq $r) {
            throw "Plans response was empty"
        }

        return "Plans endpoint returned a response"
    } | Out-Null

    # --------------------------------------------------------
    # 4. Registration and authenticated workflow
    # --------------------------------------------------------

    Write-Host "`n--- 4. USER AND WORKSPACE WORKFLOW ---" -ForegroundColor Cyan

    $unique = [Guid]::NewGuid().ToString("N").Substring(0, 12)
    $email = "automated-$unique@example.com"

    $registration = Run-Test "Register test user" {
        $body = @{
            name = "Automated Test"
            email = $email
            password = "TestPassword!2026"
            company = "TimeTracker Automated Tests"
        }

        $r = Call-Api -Method "POST" `
            -Path "/api/auth/register" `
            -Body $body `
            -UseCsrf

        $script:Registered = $true

        return "Registration successful for generated test account"
    }

    if ($registration) {

        Run-Test "Authenticated current user endpoint" {
            $r = Call-Api -Method "GET" -Path "/api/me"

            $user = Get-PropertyValue $r @("user")
            if ($null -eq $user) {
                $user = $r
            }

            $script:UserId = Get-PropertyValue $user @("id", "ID")

            if ($null -eq $script:UserId) {
                throw "User ID missing from authenticated response"
            }

            return "Authenticated user ID: $($script:UserId)"
        } | Out-Null

        Run-Test "Retrieve workspaces" {
            $r = Call-Api -Method "GET" -Path "/api/workspaces"

            $workspaces = Get-PropertyValue $r @("workspaces")

            if ($null -eq $workspaces) {
                $workspaces = $r
            }

            if ($workspaces -isnot [System.Array]) {
                $workspaces = @($workspaces)
            }

            if ($workspaces.Count -eq 0) {
                throw "No workspace returned"
            }

            $ws = $workspaces | Select-Object -First 1
            $script:WorkspaceId = Get-PropertyValue $ws @("id", "ID", "workspaceId")

            if ($null -eq $script:WorkspaceId) {
                throw "Could not extract workspace ID"
            }

            return "Workspace ID: $($script:WorkspaceId)"
        } | Out-Null

        if ($null -ne $script:WorkspaceId) {

            Run-Test "Workspace dashboard" {
                $r = Call-Api -Method "GET" `
                    -Path "/api/w/$($script:WorkspaceId)/dashboard"

                if ($null -eq $r) {
                    throw "Dashboard response was empty"
                }

                return "Dashboard endpoint returned successfully"
            } | Out-Null

            # ------------------------------------------------
            # 5. Timer start/stop and event propagation
            # ------------------------------------------------

            Write-Host "`n--- 5. TIMER AND DISTRIBUTED EVENTS ---" -ForegroundColor Cyan

            $notificationBaseline = 0

            try {
                $before = Invoke-RestMethod `
                    -Uri "$Notifications/api/notifications" `
                    -TimeoutSec 5

                $notificationBaseline = [int]$before.total
            }
            catch {
                Write-Warning "Could not read notification baseline"
            }

            $timerStarted = Run-Test "Start timer" {
                $body = @{
                    description = "Automated distributed systems test"
                }

                $r = Call-Api -Method "POST" `
                    -Path "/api/w/$($script:WorkspaceId)/timer/start" `
                    -Body $body `
                    -UseCsrf

                $entry = Get-PropertyValue $r @("entry")
                if ($null -eq $entry) {
                    $entry = $r
                }

                $entryId = Get-PropertyValue $entry @("id", "ID", "entryId")

                if ($null -eq $entryId) {
                    throw "Timer start response did not contain an entry ID"
                }

                $script:TimerEntryId = $entryId

                return "Timer started; entry ID $entryId"
            }

            if ($timerStarted) {

                Run-Test "Current timer endpoint" {
                    $r = Call-Api -Method "GET" -Path "/api/timer"

                    if ($null -eq $r) {
                        throw "Timer response was empty"
                    }

                    return "Current timer endpoint responded"
                } | Out-Null

                Start-Sleep -Seconds 2

                $timerStopped = Run-Test "Stop timer" {
                    $r = Call-Api -Method "POST" `
                        -Path "/api/w/$($script:WorkspaceId)/timer/stop" `
                        -Body @{} `
                        -UseCsrf

                    if ($null -eq $r) {
                        throw "Timer stop response was empty"
                    }

                    return "Timer stopped successfully"
                }

                if ($timerStopped) {

                    Run-Test "Time entries persistence" {
                        $r = Call-Api -Method "GET" `
                            -Path "/api/w/$($script:WorkspaceId)/time-entries"

                        $entries = Get-PropertyValue $r @("entries")

                        if ($null -eq $entries) {
                            throw "Time entries response has no entries property"
                        }

                        $found = @(
                            $entries | Where-Object {
                                $id = Get-PropertyValue $_ @("id", "ID", "entryId")
                                "$id" -eq "$($script:TimerEntryId)"
                            }
                        )

                        if ($found.Count -eq 0) {
                            throw "Stopped timer entry was not found in time entries"
                        }

                        return "Timer entry $($script:TimerEntryId) persisted"
                    } | Out-Null

                    Run-Test "RabbitMQ event delivery to Reporting and Notifications" {
                        return Wait-ForEvent `
                            -OldNotificationCount $notificationBaseline `
                            -WorkspaceId $script:WorkspaceId
                    } | Out-Null

                    Run-Test "Direct Reporting summary endpoint" {
                        $r = Invoke-RestMethod `
                            -Uri "$Reporting/api/reports/summary?workspaceId=$($script:WorkspaceId)" `
                            -TimeoutSec 10

                        if ($null -eq $r.entryCount) {
                            throw "Reporting summary missing entryCount"
                        }

                        return "Reporting summary returned $($r.entryCount) entries"
                    } | Out-Null
                }
            }
        }
    }
}
else {
    Add-Result "Authentication and functional workflow" "SKIP" "API health check failed"
}

# ------------------------------------------------------------
# 6. Go module tests
# ------------------------------------------------------------

Write-Host "`n--- 6. GO TEST SUITES ---" -ForegroundColor Cyan

$go = Get-Command go -ErrorAction SilentlyContinue

if ($null -eq $go) {
    Add-Result "Go module tests" "SKIP" "Go executable not installed or not in PATH"
}
else {
    $modules = @(
        "backend",
        "reporting",
        "gateway",
        "notifications"
    )

    foreach ($module in $modules) {
        $modulePath = Join-Path $Root $module

        if (-not (Test-Path (Join-Path $modulePath "go.mod"))) {
            Add-Result "Go tests: $module" "SKIP" "go.mod not found"
            continue
        }

        Push-Location $modulePath

        try {
            $output = & go test ./... 2>&1
            $exitCode = $LASTEXITCODE

            if ($exitCode -eq 0) {
                Add-Result "Go tests: $module" "PASS" ($output -join " ")
            }
            else {
                Add-Result "Go tests: $module" "FAIL" ($output -join " ")
            }
        }
        catch {
            Add-Result "Go tests: $module" "FAIL" $_.Exception.Message
        }
        finally {
            Pop-Location
        }
    }
}

# ------------------------------------------------------------
# 7. Summary and report generation
# ------------------------------------------------------------

Write-Host "`n--- 7. FINAL SUMMARY ---" -ForegroundColor Cyan

$passed = @($script:Results | Where-Object Status -eq "PASS").Count
$failed = @($script:Results | Where-Object Status -eq "FAIL").Count
$skipped = @($script:Results | Where-Object Status -eq "SKIP").Count

$summary = @"
TIMETRACKER AUTOMATED TEST REPORT
=================================
Date: $(Get-Date)
Project: $ComposeProject
Root: $Root

PASSED:  $passed
FAILED:  $failed
SKIPPED: $skipped
TOTAL:   $($script:Results.Count)

DETAILED RESULTS
----------------
"@

foreach ($result in $script:Results) {
    $summary += "`r`n[$($result.Status)] $($result.Test)`r`n$($result.Details)`r`n"
}

$summary += "`r`nNOTE: A skipped test is not a passing test. This report records only checks actually executed.`r`n"

$summary | Set-Content -Path $ReportPath -Encoding UTF8

$reportObject = [PSCustomObject]@{
    Project = $ComposeProject
    GeneratedAt = (Get-Date).ToString("o")
    Passed = $passed
    Failed = $failed
    Skipped = $skipped
    Total = $script:Results.Count
    Results = $script:Results
}

$reportObject |
    ConvertTo-Json -Depth 10 |
    Set-Content -Path $JsonPath -Encoding UTF8

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host " PASSED:  $passed" -ForegroundColor Green
Write-Host " FAILED:  $failed" -ForegroundColor Red
Write-Host " SKIPPED: $skipped" -ForegroundColor Yellow
Write-Host "==========================================" -ForegroundColor Cyan

Write-Host ""
Write-Host "Text report: $ReportPath"
Write-Host "JSON report: $JsonPath"

if ($failed -gt 0) {
    Write-Host "`nTEST SUITE FINISHED WITH FAILURES." -ForegroundColor Red
    exit 1
}

Write-Host "`nTEST SUITE FINISHED WITHOUT FAILURES." -ForegroundColor Green
exit 0
