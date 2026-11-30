param(
    [string]$BaseUrl = 'http://127.0.0.1:9090',
    [string]$NotificationsUrl = 'http://localhost:9100',
    [string]$RabbitManagementUrl = 'http://localhost:15672',
    [int]$ProjectionTimeoutSeconds = 120
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$RunStamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$RunStartedAt = [DateTime]::UtcNow
$OutDir = Join-Path $Root 'artifacts\experiments\failures'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$JsonPath = Join-Path $OutDir "$RunStamp-f1-f5.json"
$TranscriptPath = Join-Path $OutDir "$RunStamp-f1-f5.txt"
$BaseUrl = $BaseUrl.TrimEnd('/')
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$results = [System.Collections.Generic.List[object]]::new()
$httpCalls = [System.Collections.Generic.List[object]]::new()
$errorText = $null
$account = $null
$workspaceId = 0L

function Invoke-Api([string]$Method, [string]$Path, $Body = $null) {
    $request = @{ Uri = "$BaseUrl$Path"; Method = $Method; WebSession = $session; ContentType = 'application/json'; ErrorAction = 'Stop'; SkipHttpErrorCheck = $true }
    if ($null -ne $Body) { $request.Body = ($Body | ConvertTo-Json -Depth 16 -Compress) }
    $timer = [Diagnostics.Stopwatch]::StartNew()
    try {
        $response = Invoke-WebRequest @request
        $status = [int]$response.StatusCode
        $parsed = $response.Content
        if ($response.Content) { try { $parsed = $response.Content | ConvertFrom-Json } catch {} }
        $elapsedMs = [Math]::Round($timer.Elapsed.TotalMilliseconds, 1)
        $httpCalls.Add([ordered]@{ method = $Method; path = $Path; statusCode = $status; elapsedMs = $elapsedMs })
        return [ordered]@{ status = $status; body = $parsed; elapsedMs = $elapsedMs }
    } catch {
        $elapsedMs = [Math]::Round($timer.Elapsed.TotalMilliseconds, 1)
        $httpCalls.Add([ordered]@{ method = $Method; path = $Path; statusCode = 0; elapsedMs = $elapsedMs; error = $_.Exception.Message })
        return [ordered]@{ status = 0; body = $_.Exception.Message; elapsedMs = $elapsedMs }
    }
}

function Invoke-Compose([string[]]$Arguments) {
    & docker compose @Arguments
    if ($LASTEXITCODE -ne 0) { throw "docker compose $($Arguments -join ' ') failed with exit code $LASTEXITCODE" }
}

function New-StoppedEntry([string]$Description) {
    $start = Invoke-Api POST "/api/w/$workspaceId/timer/start" @{ description = $Description }
    if ($start.status -ne 201) { throw "timer start returned $($start.status): $($start.body | ConvertTo-Json -Compress -Depth 8)" }
    Start-Sleep -Milliseconds 1100
    $stopAt = [DateTime]::UtcNow
    $stop = Invoke-Api POST "/api/w/$workspaceId/timer/stop" @{}
    if ($stop.status -ne 200) { throw "timer stop returned $($stop.status): $($stop.body | ConvertTo-Json -Compress -Depth 8)" }
    return [ordered]@{ entryId = [int64]$start.body.id; startStatus = $start.status; stopStatus = $stop.status; stoppedAt = $stopAt.ToString('o'); stopElapsedMs = $stop.elapsedMs }
}

function Get-EntryList {
    $from = [DateTime]::UtcNow.AddDays(-1).ToString('o')
    $to = [DateTime]::UtcNow.AddMinutes(2).ToString('o')
    $path = "/api/w/$workspaceId/time-entries?from=$([uri]::EscapeDataString($from))&to=$([uri]::EscapeDataString($to))"
    return Invoke-Api GET $path
}

function Get-Report {
    return Invoke-Api GET "/api/w/$workspaceId/distributed-report"
}

function Get-Notifications {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    try {
        $body = Invoke-RestMethod -Uri "$($NotificationsUrl.TrimEnd('/'))/api/notifications" -Method Get -ErrorAction Stop
        $httpCalls.Add([ordered]@{ method = 'GET'; path = '/api/notifications'; statusCode = 200; elapsedMs = [Math]::Round($timer.Elapsed.TotalMilliseconds, 1) })
        return $body
    } catch {
        $httpCalls.Add([ordered]@{ method = 'GET'; path = '/api/notifications'; statusCode = 0; elapsedMs = [Math]::Round($timer.Elapsed.TotalMilliseconds, 1); error = $_.Exception.Message })
        throw
    }
}

function Get-EventCount([int64]$EntryId) {
    $body = Get-Notifications
    return @($body.items | Where-Object { $_.event.data.entryId -eq $EntryId }).Count
}

function Wait-Delivery([int64]$EntryId, [int]$BaseProjectionCount) {
    $deadline = [DateTime]::UtcNow.AddSeconds($ProjectionTimeoutSeconds)
    $report = $null
    $events = 0
    do {
        $reportResponse = Get-Report
        if ($reportResponse.status -eq 200) { $report = $reportResponse.body }
        $events = Get-EventCount $EntryId
        if ($report -and [int]$report.entryCount -ge ($BaseProjectionCount + 1) -and $events -ge 2) { break }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $deadline)
    return [ordered]@{ report = $report; events = $events; passed = ($null -ne $report -and [int]$report.entryCount -ge ($BaseProjectionCount + 1) -and $events -ge 2) }
}

function Get-CacheTtlSeconds {
    $line = Get-Content '.env' -ErrorAction SilentlyContinue | Where-Object { $_ -match '^MEMBERSHIP_CACHE_TTL_SECONDS=' } | Select-Object -First 1
    if ($line -match '=(\d+)') {
        $value = [int]$Matches[1]
        if ($value -ge 30 -and $value -le 60) { return $value }
    }
    return 45
}

function Get-ProjectEnvValue([string]$Name, [string]$Default) {
    if (Test-Path '.env') {
        $line = Get-Content '.env' | Where-Object { $_ -match "^$([regex]::Escape($Name))=" } | Select-Object -Last 1
        if ($line) { return ($line -split '=', 2)[1].Trim().Trim('"').Trim("'") }
    }
    return $Default
}

Start-Transcript -Path $TranscriptPath -Force | Out-Null
try {
    $csrf = Invoke-Api GET '/api/auth/csrf'
    if ($csrf.status -ne 200) { throw "CSRF bootstrap returned $($csrf.status)" }
    $session.Headers['X-CSRF-Token'] = $csrf.body.csrfToken
    $email = "failure-$RunStamp@example.test"
    $register = Invoke-Api POST '/api/auth/register' @{ name = 'Failure Experiment'; email = $email; password = 'Temporary-Run-Password-9342'; company = "failure-$RunStamp" }
    if ($register.status -ne 200 -and $register.status -ne 201) { throw "registration returned $($register.status): $($register.body | ConvertTo-Json -Compress -Depth 8)" }
    $account = $email
    $workspaces = Invoke-Api GET '/api/workspaces'
    $firstWorkspace = @($workspaces.body.workspaces)[0]
    $workspaceId = [int64]$firstWorkspace.id
    if ($workspaceId -lt 1) { throw 'Registration returned no workspace.' }

    $f1Started = [DateTime]::UtcNow
    $f1Base = [int](Get-Report).body.entryCount
    Invoke-Compose @('stop', 'rabbitmq')
    try {
        $f1Entry = New-StoppedEntry "F1-$RunStamp"
        $f1Written = Get-EntryList
    } finally {
        Invoke-Compose @('start', 'rabbitmq')
    }
    if ($f1Written.status -ne 200 -or @($f1Written.body.entries | Where-Object { $_.id -eq $f1Entry.entryId }).Count -ne 1) { throw 'F1 entry did not remain in Time DB during broker outage.' }
    $f1Delivery = Wait-Delivery $f1Entry.entryId $f1Base
    $results.Add([ordered]@{ scenario = 'F1 RabbitMQ stopped'; startedAt = $f1Started.ToString('o'); recoveredAt = [DateTime]::UtcNow.ToString('o'); recoveryMs = [Math]::Round(([DateTime]::UtcNow - $f1Started).TotalMilliseconds, 1); entryId = $f1Entry.entryId; startStatus = $f1Entry.startStatus; stopStatus = $f1Entry.stopStatus; entriesWritten = 1; eventsDelivered = $f1Delivery.events; zeroEventLoss = $f1Delivery.passed; passed = $f1Delivery.passed })
    if (-not $f1Delivery.passed) { throw 'F1 event recovery timed out.' }

    $f2Started = [DateTime]::UtcNow
    $f2Base = [int](Get-Report).body.entryCount
    Invoke-Compose @('stop', 'reporting')
    try {
        $f2Entry = New-StoppedEntry "F2-$RunStamp"
        $f2Written = Get-EntryList
    } finally {
        Invoke-Compose @('start', 'reporting')
    }
    if ($f2Written.status -ne 200 -or @($f2Written.body.entries | Where-Object { $_.id -eq $f2Entry.entryId }).Count -ne 1) { throw 'F2 entry did not remain in Time DB during Reporting outage.' }
    $f2Delivery = Wait-Delivery $f2Entry.entryId $f2Base
    $results.Add([ordered]@{ scenario = 'F2 Reporting stopped'; startedAt = $f2Started.ToString('o'); recoveredAt = [DateTime]::UtcNow.ToString('o'); recoveryMs = [Math]::Round(([DateTime]::UtcNow - $f2Started).TotalMilliseconds, 1); entryId = $f2Entry.entryId; startStatus = $f2Entry.startStatus; stopStatus = $f2Entry.stopStatus; entriesWritten = 1; eventsDelivered = $f2Delivery.events; zeroEventLoss = $f2Delivery.passed; passed = $f2Delivery.passed })
    if (-not $f2Delivery.passed) { throw 'F2 projection recovery timed out.' }

    $ttlSeconds = Get-CacheTtlSeconds
    # Force any previous membership-cache entry to expire before warming it;
    # otherwise the warm request can reuse an entry with only milliseconds left.
    Start-Sleep -Seconds ($ttlSeconds + 1)
    $warm = Get-EntryList
    if ($warm.status -ne 200) { throw "F3 could not warm authorization cache: $($warm.status)" }
    $f3Started = [DateTime]::UtcNow
    $f3Base = [int](Get-Report).body.entryCount
    Invoke-Compose @('stop', 'core-service')
    try {
        Start-Sleep -Seconds 2
        $f3Entry = New-StoppedEntry "F3-$RunStamp"
        $f3WithinTtl = Get-EntryList
        $remaining = [Math]::Ceiling($ttlSeconds + 1 - ([DateTime]::UtcNow - $f3Started).TotalSeconds)
        if ($remaining -gt 0) { Start-Sleep -Seconds $remaining }
        $f3Expired = Get-EntryList
    } finally {
        Invoke-Compose @('start', 'core-service')
    }
    if ($f3WithinTtl.status -ne 200) { throw "F3 cache did not authorize before expiry: $($f3WithinTtl.status)" }
    if ($f3Expired.status -ne 503) { throw "F3 expired cache returned $($f3Expired.status), expected 503" }
    $healthDeadline = [DateTime]::UtcNow.AddSeconds(90)
    do {
        try { $coreHealth = Invoke-RestMethod "$BaseUrl/gateway/health" -TimeoutSec 2; if ($coreHealth.upstream -eq 'up') { break } } catch {}
        Start-Sleep -Seconds 2
    } while ([DateTime]::UtcNow -lt $healthDeadline)
    if (-not $coreHealth -or $coreHealth.upstream -ne 'up') { throw 'Core did not recover after F3.' }
    $f3Delivery = Wait-Delivery $f3Entry.entryId $f3Base
    $expiredBody = $f3Expired.body
    if ($expiredBody -is [string]) { try { $expiredBody = $expiredBody | ConvertFrom-Json } catch {} }
    $results.Add([ordered]@{ scenario = 'F3 Core stopped before and after TTL'; cacheTtlSeconds = $ttlSeconds; startedAt = $f3Started.ToString('o'); recoveredAt = [DateTime]::UtcNow.ToString('o'); beforeExpiryStatus = $f3WithinTtl.status; afterExpiryStatus = $f3Expired.status; afterExpiryBody = $expiredBody; entryId = $f3Entry.entryId; startStatus = $f3Entry.startStatus; stopStatus = $f3Entry.stopStatus; entriesWritten = 1; eventsDelivered = $f3Delivery.events; zeroEventLoss = $f3Delivery.passed; passed = ($f3Delivery.passed -and $f3WithinTtl.status -eq 200 -and $f3Expired.status -eq 503) })
    if (-not $f3Delivery.passed) { throw 'F3 events did not reach projections after Core recovery.' }

    $f4Started = [DateTime]::UtcNow
    $f4Base = [int](Get-Report).body.entryCount
    $f4Timer = Invoke-Api POST "/api/w/$workspaceId/timer/start" @{ description = "F4-$RunStamp" }
    if ($f4Timer.status -ne 201) { throw "F4 timer start returned $($f4Timer.status)" }
    Invoke-Compose @('kill', 'time-service')
    Start-Sleep -Seconds 2
    Invoke-Compose @('up', '-d', 'time-service')
    $timeDeadline = [DateTime]::UtcNow.AddSeconds(90)
    do {
        $f4TimerRead = Invoke-Api GET '/api/timer'
        if ($f4TimerRead.status -eq 200) { break }
        Start-Sleep -Seconds 2
    } while ([DateTime]::UtcNow -lt $timeDeadline)
    if ($f4TimerRead.status -ne 200) { throw 'Time Service did not recover during F4.' }
    Start-Sleep -Milliseconds 1100
    $f4Stop = Invoke-Api POST "/api/w/$workspaceId/timer/stop" @{}
    if ($f4Stop.status -ne 200) { throw "F4 timer stop returned $($f4Stop.status)" }
    $f4EntryId = [int64]$f4Timer.body.id
    $f4Delivery = Wait-Delivery $f4EntryId $f4Base
    $results.Add([ordered]@{ scenario = 'F4 Time Service killed during activity'; startedAt = $f4Started.ToString('o'); recoveredAt = [DateTime]::UtcNow.ToString('o'); recoveryMs = [Math]::Round(([DateTime]::UtcNow - $f4Started).TotalMilliseconds, 1); entryId = $f4EntryId; startStatus = $f4Timer.status; stopStatus = $f4Stop.status; entriesWritten = 1; eventsDelivered = $f4Delivery.events; zeroEventLoss = $f4Delivery.passed; passed = $f4Delivery.passed })
    if (-not $f4Delivery.passed) { throw 'F4 outbox events were not relayed after restart.' }

    $f5Base = [int](Get-Report).body.entryCount
    $f5Entry = New-StoppedEntry "F5-$RunStamp"
    $f5Delivery = Wait-Delivery $f5Entry.entryId $f5Base
    if (-not $f5Delivery.passed) { throw 'F5 source event did not reach both consumers.' }
    $beforeDuplicate = Get-Notifications
    $source = @($beforeDuplicate.items | Where-Object { $_.event.data.entryId -eq $f5Entry.entryId } | Select-Object -First 1)
    if ($source.Count -ne 1) { throw 'F5 could not find a delivered event envelope.' }
    $rabbitUser = if ($env:RABBITMQ_USER) { $env:RABBITMQ_USER } else { Get-ProjectEnvValue 'RABBITMQ_USER' 'timetracker_dev' }
    $rabbitPassword = if ($env:RABBITMQ_PASSWORD) { $env:RABBITMQ_PASSWORD } else { Get-ProjectEnvValue 'RABBITMQ_PASSWORD' 'change-me-rabbit-password' }
    $basic = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("${rabbitUser}:${rabbitPassword}"))
    $duplicateBody = @{ properties = @{ delivery_mode = 2; content_type = 'application/json' }; routing_key = $source[0].routing_key; payload = ($source[0].event | ConvertTo-Json -Depth 16 -Compress); payload_encoding = 'string' } | ConvertTo-Json -Depth 16 -Compress
    $duplicateTimer = [Diagnostics.Stopwatch]::StartNew()
    $duplicateResponse = Invoke-RestMethod -Uri "$($RabbitManagementUrl.TrimEnd('/'))/api/exchanges/%2F/timetracker.events/publish" -Method Post -Headers @{ Authorization = "Basic $basic" } -ContentType 'application/json' -Body $duplicateBody -ErrorAction Stop
    $httpCalls.Add([ordered]@{ method = 'POST'; path = '/api/exchanges/%2F/timetracker.events/publish'; statusCode = 200; elapsedMs = [Math]::Round($duplicateTimer.Elapsed.TotalMilliseconds, 1) })
    Start-Sleep -Seconds 2
    $afterDuplicate = Get-Notifications
    $afterReport = Get-Report
    $eventsAfter = Get-EventCount $f5Entry.entryId
    $f5Passed = ($duplicateResponse.routed -eq $true -and $afterDuplicate.total -eq $beforeDuplicate.total -and $eventsAfter -eq 2 -and $afterReport.status -eq 200 -and [int]$afterReport.body.entryCount -eq [int]$f5Delivery.report.entryCount)
    $results.Add([ordered]@{ scenario = 'F5 duplicate delivery'; startedAt = $f5Entry.stoppedAt; completedAt = [DateTime]::UtcNow.ToString('o'); entryId = $f5Entry.entryId; duplicateEventId = $source[0].event.event_id; duplicateRouted = $duplicateResponse.routed; entriesWritten = 1; eventsDelivered = $eventsAfter; notificationCountBefore = $beforeDuplicate.total; notificationCountAfter = $afterDuplicate.total; zeroEventLoss = $f5Delivery.passed; duplicateIgnored = ($afterDuplicate.total -eq $beforeDuplicate.total -and $eventsAfter -eq 2); passed = $f5Passed })
    if (-not $f5Passed) { throw 'F5 event_id deduplication did not hold.' }
} catch {
    $errorText = $_.Exception.Message
    Write-Host "Experiment failed: $errorText"
} finally {
    foreach ($service in @('rabbitmq', 'reporting', 'core-service', 'time-service')) {
        try { Invoke-Compose @('start', $service) } catch { $errorText = "$errorText; recovery start $service failed: $($_.Exception.Message)" }
    }
    $result = [ordered]@{ runId = $RunStamp; startedAt = $RunStartedAt.ToString('o'); completedAt = [DateTime]::UtcNow.ToString('o'); baseUrl = $BaseUrl; account = $account; workspaceId = $workspaceId; projectionTimeoutSeconds = $ProjectionTimeoutSeconds; httpRequests = @($httpCalls); scenarios = @($results); passed = ($null -eq $errorText -and $results.Count -eq 5); error = $errorText }
    $result | ConvertTo-Json -Depth 20 | Set-Content -Encoding utf8 $JsonPath
    Stop-Transcript | Out-Null
}
Write-Host "Raw JSON: $JsonPath"
Write-Host "Transcript: $TranscriptPath"
if ($errorText) { exit 1 }
