param(
    [string]$BaseUrl = 'http://localhost:9090',
    [string]$NotificationsUrl = 'http://localhost:9100',
    [string]$EvidencePath = '',
    [int]$SampleCount = 50,
    [int]$ProjectionTimeoutSeconds = 45
)

$ErrorActionPreference = 'Stop'
if ($SampleCount -lt 50) { throw 'Use at least 50 samples to meet the project experiment requirement.' }
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$RunStamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
if (-not $EvidencePath) { $EvidencePath = "artifacts\experiments\event-latency-$RunStamp.json" }
$TranscriptPath = [IO.Path]::ChangeExtension($EvidencePath, '.txt')
Start-Transcript -Path $TranscriptPath -Force | Out-Null
$BaseUrl = $BaseUrl.TrimEnd('/')
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$samples = [System.Collections.Generic.List[object]]::new()
$httpCalls = [System.Collections.Generic.List[object]]::new()

function Invoke-Api([string]$Method, [string]$Path, $Body = $null, [string]$ServiceUrl = $BaseUrl) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $recordCount = $httpCalls.Count
    $requestArgs = @{ Uri = "$($ServiceUrl.TrimEnd('/'))$Path"; Method = $Method; WebSession = $session; ContentType = 'application/json'; ErrorAction = 'Stop'; SkipHttpErrorCheck = $true }
    if ($null -ne $Body) { $requestArgs.Body = ($Body | ConvertTo-Json -Depth 12 -Compress) }
    try {
        $response = Invoke-WebRequest @requestArgs
        $statusCode = [int]$response.StatusCode
        $httpCalls.Add([ordered]@{ method = $Method; path = $Path; statusCode = $statusCode; elapsedMs = [Math]::Round($timer.Elapsed.TotalMilliseconds, 1) })
        if ($statusCode -lt 200 -or $statusCode -ge 300) { throw "HTTP $statusCode for ${Method} ${Path}: $($response.Content)" }
        if (-not $response.Content) { return $null }
        return $response.Content | ConvertFrom-Json
    } catch {
        if ($httpCalls.Count -eq $recordCount) {
            $httpCalls.Add([ordered]@{ method = $Method; path = $Path; statusCode = 0; elapsedMs = [Math]::Round($timer.Elapsed.TotalMilliseconds, 1); error = $_.Exception.Message })
        }
        throw
    }
}
function Get-Percentile([double[]]$Values, [double]$P) {
    $ordered = @($Values | Sort-Object)
    $index = [Math]::Max(0, [Math]::Ceiling($P * $ordered.Count) - 1)
    [double]$ordered[$index]
}

try {
    $csrf = Invoke-Api GET '/api/auth/csrf'
    $session.Headers['X-CSRF-Token'] = $csrf.csrfToken
    $email = "latency-$([guid]::NewGuid().ToString('N'))@example.test"
    Invoke-Api POST '/api/auth/register' @{ name = 'Latency Probe'; email = $email; password = 'Temporary-Run-Password-9342'; company = 'Distributed Latency Probe' } | Out-Null
    $workspaces = Invoke-Api GET '/api/workspaces'
    $workspaceId = [int64]@($workspaces.workspaces)[0].id
    $from = [DateTime]::UtcNow.AddMinutes(-2).ToString('o')
    $to = [DateTime]::UtcNow.AddMinutes(10).ToString('o')
    $query = "?from=$([uri]::EscapeDataString($from))&to=$([uri]::EscapeDataString($to))"
    $reportPath = "/api/w/$workspaceId/distributed-report$query"
    $initial = Invoke-Api GET $reportPath
    $baselineCount = [int]$initial.entryCount

    for ($i = 1; $i -le $SampleCount; $i++) {
        $entryRequestStart = $httpCalls.Count
        $started = Invoke-Api POST "/api/w/$workspaceId/timer/start" @{ description = "latency-sample-$i" }
        $startStatus = $httpCalls[$entryRequestStart].statusCode
        if ($startStatus -ne 201) { throw "Timer start returned HTTP $startStatus at sample $i." }
        $entryId = [int64]$started.id
        Start-Sleep -Seconds 1
        $stoppedAt = [DateTime]::UtcNow
        $stopped = Invoke-Api POST "/api/w/$workspaceId/timer/stop" @{}
        $stopStatus = $httpCalls[$entryRequestStart + 1].statusCode
        if ($stopStatus -ne 200) { throw "Timer stop returned HTTP $stopStatus at sample $i." }
        if ([int64]$stopped.entry.id -ne $entryId) { throw "Entry mismatch at sample $i." }
        $deadline = [DateTime]::UtcNow.AddSeconds($ProjectionTimeoutSeconds)
        do {
            $current = Invoke-Api GET $reportPath
            if ([int]$current.entryCount -ge ($baselineCount + $i)) { break }
            Start-Sleep -Milliseconds 200
        } while ([DateTime]::UtcNow -lt $deadline)
        if ([int]$current.entryCount -lt ($baselineCount + $i)) { throw "Entry $entryId did not reach the projection before timeout." }
        $projectionStatus = $httpCalls[$httpCalls.Count - 1].statusCode
        $visibleAt = [DateTime]::UtcNow
        $notifications = Invoke-Api GET '/api/notifications' $null $NotificationsUrl
        $notificationStatus = $httpCalls[$httpCalls.Count - 1].statusCode
        $delivered = @($notifications.items | Where-Object { $_.event.data.entryId -eq $entryId })
        if ($delivered.Count -lt 2) { throw "Only $($delivered.Count) of 2 events reached Notifications for sample $i." }
        $samples.Add([ordered]@{ sample = $i; entryId = $entryId; entriesWritten = 1; eventsDelivered = $delivered.Count; zeroEventLoss = $true; startStatus = $startStatus; stopStatus = $stopStatus; projectionStatus = $projectionStatus; notificationsStatus = $notificationStatus; stoppedAt = $stoppedAt.ToString('o'); visibleAt = $visibleAt.ToString('o'); delayMs = [Math]::Round(($visibleAt - $stoppedAt).TotalMilliseconds, 1) })
        Write-Progress -Activity 'Measuring event-to-report latency' -Status "$i / $SampleCount" -PercentComplete (100 * $i / $SampleCount)
    }
    $delays = [double[]]@($samples | ForEach-Object { [double]$_.delayMs })
    $totalEventsDelivered = 0
    foreach ($sample in $samples) { $totalEventsDelivered += [int]$sample.eventsDelivered }
    $result = [ordered]@{
        experiment = 'timer.stopped to reporting projection visible'
        baseUrl = $BaseUrl; workspaceId = $workspaceId; sampleCount = $SampleCount
        entriesWritten = $samples.Count; eventsDelivered = $totalEventsDelivered; zeroEventLoss = (@($samples | Where-Object { -not $_.zeroEventLoss }).Count -eq 0)
        medianMs = Get-Percentile $delays 0.50
        p95Ms = Get-Percentile $delays 0.95
        samples = @($samples)
        httpRequests = @($httpCalls)
        collectedAt = [DateTime]::UtcNow.ToString('o')
    }
    $parent = Split-Path -Parent $EvidencePath
    if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $result | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 $EvidencePath
    Stop-Transcript | Out-Null
    Write-Host "Median: $($result.medianMs) ms; p95: $($result.p95Ms) ms; n=$SampleCount"
    Write-Host "Evidence: $((Resolve-Path $EvidencePath).Path)"
} catch {
    $totalEventsDelivered = 0
    foreach ($sample in $samples) { $totalEventsDelivered += [int]$sample.eventsDelivered }
    $failure = [ordered]@{ experiment = 'timer.stopped to reporting projection visible'; sampleCountRequested = $SampleCount; entriesWritten = $samples.Count; eventsDelivered = $totalEventsDelivered; zeroEventLoss = $false; httpRequests = @($httpCalls); collectedSamples = @($samples); error = $_.Exception.Message; collectedAt = [DateTime]::UtcNow.ToString('o') }
    $parent = Split-Path -Parent $EvidencePath
    if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $failure | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 $EvidencePath
    Stop-Transcript | Out-Null
    throw
}
