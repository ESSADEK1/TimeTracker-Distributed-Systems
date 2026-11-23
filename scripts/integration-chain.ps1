param(
    [string]$BaseUrl = 'http://localhost:9090',
    [string]$NotificationsUrl = 'http://localhost:9100',
    [string]$EvidencePath = '.\evidence\integration-chain.json',
    [int]$ProjectionTimeoutSeconds = 45
)

$ErrorActionPreference = 'Stop'
$BaseUrl = $BaseUrl.TrimEnd('/')
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$evidence = [ordered]@{ startedAt = [DateTime]::UtcNow.ToString('o'); baseUrl = $BaseUrl; checks = @() }

function Invoke-Api([string]$Method, [string]$Path, $Body = $null, [string]$ServiceUrl = $BaseUrl) {
    $args = @{ Uri = "$($ServiceUrl.TrimEnd('/'))$Path"; Method = $Method; WebSession = $session; ContentType = 'application/json'; ErrorAction = 'Stop' }
    if ($null -ne $Body) { $args.Body = ($Body | ConvertTo-Json -Depth 12 -Compress) }
    Invoke-RestMethod @args
}

try {
    $csrf = Invoke-Api GET '/api/auth/csrf'
    $session.Headers['X-CSRF-Token'] = $csrf.csrfToken
    $email = "integration-$([guid]::NewGuid().ToString('N'))@example.test"
    $account = Invoke-Api POST '/api/auth/register' @{ name = 'Integration Probe'; email = $email; password = 'Temporary-Run-Password-9342'; company = 'Distributed Integration Probe' }
    $workspaces = Invoke-Api GET '/api/workspaces'
    $workspace = @($workspaces.workspaces)[0]
    if (-not $workspace) { throw 'Registration succeeded but did not return a workspace.' }
    $workspaceId = [int64]$workspace.id

    $started = Invoke-Api POST "/api/w/$workspaceId/timer/start" @{ description = 'integration-chain-probe' }
    $entryId = [int64]$started.id
    Start-Sleep -Seconds 1
    $stoppedAt = [DateTime]::UtcNow
    $stopped = Invoke-Api POST "/api/w/$workspaceId/timer/stop" @{}
    if ([int64]$stopped.entry.id -ne $entryId) { throw "Stopped entry id did not match started entry $entryId." }
    $evidence.checks += [ordered]@{ name = 'timer_start_and_stop'; passed = $true; entryId = $entryId; stoppedAt = $stoppedAt.ToString('o') }

    $from = $stoppedAt.AddMinutes(-2).ToString('o')
    $to = [DateTime]::UtcNow.AddMinutes(2).ToString('o')
    $reportPath = "/api/w/$workspaceId/distributed-report?from=$([uri]::EscapeDataString($from))&to=$([uri]::EscapeDataString($to))"
    $deadline = [DateTime]::UtcNow.AddSeconds($ProjectionTimeoutSeconds)
    $report = $null
    do {
        try { $report = Invoke-Api GET $reportPath } catch { $report = $null }
        if ($report -and [int]$report.entryCount -ge 1) { break }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $deadline)
    if (-not $report -or [int]$report.entryCount -lt 1) { throw "Reporting projection did not show the stopped timer within $ProjectionTimeoutSeconds seconds." }
    $evidence.checks += [ordered]@{ name = 'reporting_projection'; passed = $true; entryCount = $report.entryCount; totalMinutes = $report.totalMinutes; source = $report.source }

    $notificationDeadline = [DateTime]::UtcNow.AddSeconds($ProjectionTimeoutSeconds)
    $notifications = $null
    do {
        $notifications = Invoke-Api GET '/api/notifications' $null $NotificationsUrl
        $match = @($notifications.items | Where-Object { $_.event.entryId -eq $entryId }) | Select-Object -First 1
        if ($match) { break }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $notificationDeadline)
    if (-not $match) { throw "Notifications Service did not store event for entry $entryId within $ProjectionTimeoutSeconds seconds." }
    $evidence.checks += [ordered]@{ name = 'notification_delivery'; passed = $true; routingKey = $match.routing_key; entryId = $entryId }
    $evidence.passed = $true
    $evidence.workspaceId = $workspaceId
    $evidence.entryId = $entryId
    $evidence.completedAt = [DateTime]::UtcNow.ToString('o')
    Write-Host "PASS: timer $entryId reached Reporting and Notifications Services."
} catch {
    $evidence.passed = $false
    $evidence.error = $_.Exception.Message
    $evidence.completedAt = [DateTime]::UtcNow.ToString('o')
    throw
} finally {
    $parent = Split-Path -Parent $EvidencePath
    if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $evidence | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 $EvidencePath
    Write-Host "Evidence: $((Resolve-Path $EvidencePath).Path)"
}
