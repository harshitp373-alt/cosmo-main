param([switch]$CheckOnly)

$ErrorActionPreference = 'Stop'
$ProjectRoot = $PSScriptRoot
$BackendDir = Join-Path $ProjectRoot 'backend'
$FrontendDir = Join-Path $ProjectRoot 'frontend'
$Python = Join-Path $BackendDir '.venv\Scripts\python.exe'
$Vite = Join-Path $FrontendDir 'node_modules\.bin\vite.cmd'
$Started = [System.Collections.Generic.List[System.Diagnostics.Process]]::new()

function Get-LocalHttp {
    param([string]$Uri)
    $raw = & curl.exe -g --noproxy '*' -sS --max-time 3 -w "`n%{http_code}" $Uri 2>$null
    if ($LASTEXITCODE -ne 0) { throw "Request failed for $Uri" }
    $combined = $raw -join "`n"
    $splitAt = $combined.LastIndexOf("`n")
    if ($splitAt -lt 0) { throw "No HTTP status was returned by $Uri" }
    [pscustomobject]@{
        Content = $combined.Substring(0, $splitAt)
        StatusCode = [int]$combined.Substring($splitAt + 1).Trim()
    }
}

function Import-LocalEnvironment {
    $envFile = Join-Path $ProjectRoot '.env'
    if (-not (Test-Path $envFile)) { return }
    foreach ($line in Get-Content $envFile) {
        if ($line -match '^\s*([^#\s][^=]*)=(.*)$') {
            $name = $Matches[1].Trim()
            $value = $Matches[2].Trim().Trim('"').Trim("'")
            [Environment]::SetEnvironmentVariable($name, $value, 'Process')
        }
    }
}

function Test-CurrentApi {
    try {
        $healthResponse = Get-LocalHttp 'http://127.0.0.1:8020/health'
        if ($healthResponse.StatusCode -ne 200) { return $false }
        $health = $healthResponse.Content | ConvertFrom-Json
    } catch { return $false }
    if ($health.status -ne 'ok') { throw 'Unexpected /health response from the service on port 8020.' }

    $me = Get-LocalHttp 'http://127.0.0.1:8020/auth/me'
    if ($me.StatusCode -eq 401) { return $true }
    if ($me.StatusCode -eq 404) {
        throw 'Port 8020 has an older COSMOS API without /auth/me. Stop that existing server and rerun; it was left untouched.'
    }
    throw 'API health worked, but /auth/me did not return the expected 401. Check the API process and configuration.'
}

function Wait-Api {
    for ($i = 0; $i -lt 40; $i++) {
        if (Test-CurrentApi) { return }
        Start-Sleep -Milliseconds 500
    }
    throw 'Backend did not become ready at http://localhost:8020.'
}

function Wait-Frontend {
    $lastError = 'HTML response did not include the COSMOS root element.'
    for ($i = 0; $i -lt 40; $i++) {
        try {
            $response = Get-LocalHttp 'http://[::1]:5173/'
            if ($response.StatusCode -eq 200 -and $response.Content -match 'id="root"') { return }
        } catch { $lastError = $_.Exception.Message }
        Start-Sleep -Milliseconds 500
    }
    throw "Frontend did not become ready at http://localhost:5173. Last check: $lastError"
}

Import-LocalEnvironment
if (-not $env:COSMOS_DB_PATH) { $env:COSMOS_DB_PATH = Join-Path $ProjectRoot 'backend/data/cosmos.sqlite3' }
if (-not $env:COSMOS_DOCUMENTS_DIR) { $env:COSMOS_DOCUMENTS_DIR = Join-Path $ProjectRoot 'backend/data/documents' }
if (-not [System.IO.Path]::IsPathRooted($env:COSMOS_DB_PATH)) { $env:COSMOS_DB_PATH = Join-Path $ProjectRoot $env:COSMOS_DB_PATH }
if (-not [System.IO.Path]::IsPathRooted($env:COSMOS_DOCUMENTS_DIR)) { $env:COSMOS_DOCUMENTS_DIR = Join-Path $ProjectRoot $env:COSMOS_DOCUMENTS_DIR }
if (-not $env:COSMOS_ALLOWED_ORIGINS) { $env:COSMOS_ALLOWED_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173' }
if (-not $env:COSMOS_COOKIE_SECURE) { $env:COSMOS_COOKIE_SECURE = 'false' }

try {
    if (-not (Test-CurrentApi)) {
        if (-not (Test-Path $Python)) { throw "Backend venv not found at $Python. Follow README.md first-time setup." }
        $process = Start-Process -FilePath $Python -ArgumentList @('-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8020') -WorkingDirectory $BackendDir -WindowStyle Hidden -PassThru
        $Started.Add($process)
        Wait-Api
    }

    try {
        $front = Get-LocalHttp 'http://[::1]:5173/'
        if ($front.StatusCode -ne 200 -or $front.Content -notmatch 'id="root"') { throw 'Port 5173 is occupied by a service that does not look like this COSMOS frontend.' }
        $apiModule = Get-LocalHttp 'http://[::1]:5173/src/api/index.ts'
        if ($apiModule.Content -notmatch '"MODE"\s*:\s*"api"') { throw 'Port 5173 serves COSMOS in the wrong Vite mode. Stop that existing Vite process and rerun this script.' }
    } catch {
        if ($_.Exception.Message -like '*occupied*' -or $_.Exception.Message -like '*wrong Vite mode*') { throw }
        if (-not (Test-Path $Vite)) { throw "Vite not found at $Vite. Run npm install in frontend first." }
        $process = Start-Process -FilePath $Vite -ArgumentList @('--mode','api','--host','localhost','--port','5173','--strictPort') -WorkingDirectory $FrontendDir -WindowStyle Hidden -PassThru
        $Started.Add($process)
        Wait-Frontend
    }

    Write-Host 'COSMOS is ready:'
    Write-Host '  Frontend: http://localhost:5173'
    Write-Host '  Backend:  http://localhost:8020 (health verified; auth route verified)'
    if ($CheckOnly) { return }
    Write-Host 'Press Ctrl+C to stop only services started by this script.'
    while ($true) {
        foreach ($process in @($Started.ToArray())) {
            if ($process.HasExited) { throw "A service started by this script exited (PID $($process.Id))." }
        }
        Start-Sleep -Seconds 2
    }
} finally {
    foreach ($process in $Started) {
        if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue }
    }
}
