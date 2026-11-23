param(
    [string]$BaseUrl = 'http://localhost:9090',
    [string]$EvidencePath = '.\evidence\event-latency.json',
    [int]$SampleCount = 20,
    [int]$ProjectionTimeoutSeconds = 45
)

$ErrorActionPreference = 'Stop'
if ($SampleCount -lt 20) { throw 'Use at least 20 samples to meet the project experiment requirement.' }
$BaseUrl = $BaseUrl.TrimEnd('/')
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$samples = [System.Collections.Generic.List[object]]::new()

function Invoke-Api([string]$Method, [string]$Path, $Body = $null) {
    $args = @{ Uri = "$BaseUrl$Path"; Method = $Method; WebSession = $session; ContentType = 'application/json'; ErrorAction = 'Stop' }
    if ($null -ne $Body) { $args.Body = ($Body | ConvertTo-Json -Depth 12 -Compress) }
    Invoke-RestMethod @args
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
        $started = Invoke-Api POST "/api/w/$workspaceId/timer/start" @{ description = "latency-sample-$i" }
        $entryId = [int64]$started.id
        Start-Sleep -Seconds 1
        $stoppedAt = [DateTime]::UtcNow
        $stopped = Invoke-Api POST "/api/w/$workspaceId/timer/stop" @{}
        if ([int64]$stopped.entry.id -ne $entryId) { throw "Entry mismatch at sample $i." }
        $deadline = [DateTime]::UtcNow.AddSeconds($ProjectionTimeoutSeconds)
        do {
            $current = Invoke-Api GET $reportPath
            if ([int]$current.entryCount -ge ($baselineCount + $i)) { break }
            Start-Sleep -Milliseconds 200
        } while ([DateTime]::UtcNow -lt $deadline)
        if ([int]$current.entryCount -lt ($baselineCount + $i)) { throw "Entry $entryId did not reach the projection before timeout." }
        $visibleAt = [DateTime]::UtcNow
        $samples.Add([ordered]@{ sample = $i; entryId = $entryId; stoppedAt = $stoppedAt.ToString('o'); visibleAt = $visibleAt.ToString('o'); delayMs = [Math]::Round(($visibleAt - $stoppedAt).TotalMilliseconds, 1) })
        Write-Progress -Activity 'Measuring event-to-report latency' -Status "$i / $SampleCount" -PercentComplete (100 * $i / $SampleCount)
    }
    $delays = [double[]]@($samples | ForEach-Object { [double]$_.delayMs })
    $result = [ordered]@{
        experiment = 'timer.stopped to reporting projection visible'
        baseUrl = $BaseUrl; workspaceId = $workspaceId; sampleCount = $SampleCount
        medianMs = Get-Percentile $delays 0.50
        p95Ms = Get-Percentile $delays 0.95
        samples = @($samples)
        collectedAt = [DateTime]::UtcNow.ToString('o')
    }
    $parent = Split-Path -Parent $EvidencePath
    if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $result | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 $EvidencePath
    Write-Host "Median: $($result.medianMs) ms; p95: $($result.p95Ms) ms; n=$SampleCount"
    Write-Host "Evidence: $((Resolve-Path $EvidencePath).Path)"
} catch {
    $failure = [ordered]@{ experiment = 'timer.stopped to reporting projection visible'; sampleCountRequested = $SampleCount; collectedSamples = @($samples); error = $_.Exception.Message; collectedAt = [DateTime]::UtcNow.ToString('o') }
    $parent = Split-Path -Parent $EvidencePath
    if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $failure | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 $EvidencePath
    throw
}
