
$ErrorActionPreference = "Stop"

# ==========================================
# TimeTracker - Authenticated Load Test
# ==========================================

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$BaseUrl = "http://localhost:9090"
$K6 = "C:\Program Files\k6\k6.exe"
$Evidence = Join-Path $Root "evidence"

$TestFile = Join-Path $Root "scripts\authenticated-load-test.js"
$SummaryFile = Join-Path $Evidence "authenticated-load-summary.json"

New-Item -ItemType Directory -Force -Path $Evidence | Out-Null

Write-Host "`n====================================="
Write-Host " TIMETRACKER AUTHENTICATED LOAD TEST"
Write-Host "====================================="

try {
    # 1. Verify prerequisites
    Write-Host "`n[1/7] Checking prerequisites..."

    if (!(Test-Path $K6)) {
        throw "k6 executable not found: $K6"
    }

    $Health = Invoke-RestMethod "$BaseUrl/api/health"

    if ($Health.status -ne "ok" -or $Health.database -ne "up") {
        throw "Gateway or database health check failed."
    }

    Write-Host "PASS: Gateway and database healthy."
    Write-Host "PASS: k6 installed."

    # 2. Request credentials securely
    Write-Host "`n[2/7] Authentication"

    $Email = Read-Host "Enter your account email"
    $SecurePassword = Read-Host "Enter your password" -AsSecureString

    $Ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePassword)

    try {
        $Password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Ptr)
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Ptr)
    }

    # 3. Obtain CSRF token and authenticate
    Write-Host "`n[3/7] Logging in..."

    $Session = New-Object Microsoft.PowerShell.Commands.WebRequestSession

    $Csrf = Invoke-RestMethod `
        -Uri "$BaseUrl/api/auth/csrf" `
        -Method Get `
        -WebSession $Session

    $LoginBody = @{
        email = $Email
        password = $Password
    } | ConvertTo-Json

    Invoke-RestMethod `
        -Uri "$BaseUrl/api/auth/login" `
        -Method Post `
        -WebSession $Session `
        -Headers @{ "X-CSRF-Token" = $Csrf.csrfToken } `
        -ContentType "application/json" `
        -Body $LoginBody | Out-Null

    $Password = $null
    $SecurePassword = $null

    $Cookies = $Session.Cookies.GetCookies([Uri]"$BaseUrl/api/me")
    $AccessCookie = $Cookies |
        Where-Object { $_.Name -eq "tt_access" } |
        Select-Object -First 1

    if (!$AccessCookie) {
        throw "Login succeeded but access cookie was not found."
    }

    Write-Host "PASS: Authenticated successfully."

    # 4. Retrieve workspace
    Write-Host "`n[4/7] Discovering workspaces..."

    $WorkspaceResponse = Invoke-RestMethod `
        -Uri "$BaseUrl/api/workspaces" `
        -Method Get `
        -WebSession $Session

    if ($WorkspaceResponse.workspaces) {
        $Workspaces = @($WorkspaceResponse.workspaces)
    }
    elseif ($WorkspaceResponse.items) {
        $Workspaces = @($WorkspaceResponse.items)
    }
    elseif ($WorkspaceResponse -is [array]) {
        $Workspaces = @($WorkspaceResponse)
    }
    else {
        throw "Could not identify workspace list in API response."
    }

    if ($Workspaces.Count -eq 0) {
        throw "No workspaces found for this account."
    }

    for ($i = 0; $i -lt $Workspaces.Count; $i++) {
        $W = $Workspaces[$i]
        Write-Host "$($i + 1). $($W.name) (ID: $($W.id))"
    }

    if ($Workspaces.Count -eq 1) {
        $Selected = $Workspaces[0]
    }
    else {
        $Choice = [int](Read-Host "Select workspace number")
        if ($Choice -lt 1 -or $Choice -gt $Workspaces.Count) {
            throw "Invalid workspace selection."
        }
        $Selected = $Workspaces[$Choice - 1]
    }

    $WorkspaceId = [string]$Selected.id

    if ([string]::IsNullOrWhiteSpace($WorkspaceId)) {
        throw "Selected workspace has no ID."
    }

    Write-Host "PASS: Selected workspace $WorkspaceId"

    # 5. Generate authenticated k6 script
    Write-Host "`n[5/7] Generating load-test script..."

    $Js = @'
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL;
const ACCESS = __ENV.TT_ACCESS_COOKIE;
const WS = encodeURIComponent(__ENV.TT_WORKSPACE_ID);

export const options = {
    stages: [
        { duration: '30s', target: 5 },
        { duration: '30s', target: 10 },
        { duration: '30s', target: 15 },
        { duration: '15s', target: 0 },
    ],
    thresholds: {
        http_req_failed: ['rate<0.05'],
        http_req_duration: ['p(95)<1000'],
    },
};

const headers = {
    headers: {
        Cookie: `tt_access=${ACCESS}`,
    },
};

export default function () {
    const endpoints = [
        '/api/me',
        '/api/workspaces',
        '/api/timer',
        `/api/w/${WS}/`,
        `/api/w/${WS}/dashboard`,
        `/api/w/${WS}/projects`,
        `/api/w/${WS}/tasks`,
        `/api/w/${WS}/time-entries`,
        `/api/w/${WS}/reports/summary`,
        `/api/w/${WS}/distributed-report`,
    ];

    for (const endpoint of endpoints) {
        const response = http.get(`${BASE_URL}${endpoint}`, headers);

        check(response, {
            [`${endpoint} returns 2xx`]: (r) =>
                r.status >= 200 && r.status < 300,
        });
    }

    sleep(1);
}
'@

    Set-Content -Path $TestFile -Value $Js -Encoding UTF8

    Write-Host "PASS: k6 script generated."

    # 6. Run authenticated load test
    Write-Host "`n[6/7] Running authenticated load test..."
    Write-Host "Maximum virtual users: 15"
    Write-Host "Duration: approximately 1m45s"
    Write-Host "Requests are GET-only."

    $env:BASE_URL = $BaseUrl
    $env:TT_ACCESS_COOKIE = $AccessCookie.Value
    $env:TT_WORKSPACE_ID = $WorkspaceId

    & $K6 run "--summary-export=$SummaryFile" $TestFile

    $ExitCode = $LASTEXITCODE

    if ($ExitCode -ne 0) {
        throw "k6 reported a failed test. Exit code: $ExitCode"
    }

    # 7. Finish and report
    Write-Host "`n[7/7] Test completed."

    Write-Host "`n====================================="
    Write-Host " AUTHENTICATED LOAD TEST FINISHED"
    Write-Host "====================================="

    Write-Host "k6 script: $TestFile"
    Write-Host "Evidence:  $SummaryFile"

    Write-Host "`nReview the k6 thresholds and checks above."
}
catch {
    Write-Host "`nTEST STOPPED: $($_.Exception.Message)" -ForegroundColor Red
}
finally {
    $env:BASE_URL = $null
    $env:TT_ACCESS_COOKIE = $null
    $env:TT_WORKSPACE_ID = $null
    $Password = $null
}
