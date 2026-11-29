param(
    [string]$BaseUrl = 'http://localhost:9090',
    [string]$NotificationsUrl = 'http://localhost:9100',
    [string]$EvidencePath = '.\artifacts\integration-chain.json',
    [int]$ProjectionTimeoutSeconds = 45
)

$ErrorActionPreference = 'Stop'
$BaseUrl = $BaseUrl.TrimEnd('/')
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$evidence = [ordered]@{ startedAt = [DateTime]::UtcNow.ToString('o'); baseUrl = $BaseUrl; checks = @() }
$httpCalls = [System.Collections.Generic.List[object]]::new()

function Invoke-Api([string]$Method, [string]$Path, $Body = $null, [string]$ServiceUrl = $BaseUrl) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $recordCount = $httpCalls.Count
    $requestArgs = @{ Uri = "$($ServiceUrl.TrimEnd('/'))$Path"; Method = $Method; WebSession = $session; ContentType = 'application/json'; ErrorAction = 'Stop'; SkipHttpErrorCheck = $true }
    if ($null -ne $Body) { $requestArgs.Body = ($Body | ConvertTo-Json -Depth 12 -Compress) }
    try {
        $response = Invoke-WebRequest @requestArgs
        $statusCode = [int]$response.StatusCode
        $httpCalls.Add([ordered]@{ method = $Method; path = $Path; serviceUrl = $ServiceUrl; statusCode = $statusCode; elapsedMs = [Math]::Round($timer.Elapsed.TotalMilliseconds, 1) })
        if ($statusCode -lt 200 -or $statusCode -ge 300) { throw "HTTP $statusCode for ${Method} ${Path}: $($response.Content)" }
        if (-not $response.Content) { return $null }
        return $response.Content | ConvertFrom-Json
    } catch {
        if ($httpCalls.Count -eq $recordCount) {
            $httpCalls.Add([ordered]@{ method = $Method; path = $Path; serviceUrl = $ServiceUrl; statusCode = 0; elapsedMs = [Math]::Round($timer.Elapsed.TotalMilliseconds, 1); error = $_.Exception.Message })
        }
        throw
    }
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
    $evidence.checks += [ordered]@{ name = 'timer_start_and_stop'; passed = $true; entryId = $entryId; startStatus = $httpCalls[$httpCalls.Count - 2].statusCode; stopStatus = $httpCalls[$httpCalls.Count - 1].statusCode; stoppedAt = $stoppedAt.ToString('o') }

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
        $matches = @($notifications.items | Where-Object { $_.event.data.entryId -eq $entryId })
        if ($matches.Count -ge 2) { break }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $notificationDeadline)
    if ($matches.Count -lt 2) { throw "Notifications Service stored $($matches.Count) of 2 expected events for entry $entryId." }
    $evidence.checks += [ordered]@{ name = 'notification_delivery'; passed = $true; routingKey = @($matches | ForEach-Object { $_.routing_key }); eventsDelivered = $matches.Count; entryId = $entryId }
    $evidence.passed = $true
    $evidence.entriesWritten = 1
    $evidence.eventsDelivered = $matches.Count
    $evidence.zeroEventLoss = ($matches.Count -ge 2 -and [int]$report.entryCount -ge 1)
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
    $evidence.httpRequests = @($httpCalls)
    $parent = Split-Path -Parent $EvidencePath
    if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $evidence | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 $EvidencePath
    Write-Host "Evidence: $((Resolve-Path $EvidencePath).Path)"
}
