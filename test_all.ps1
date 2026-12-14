<#
Run from my_cosmos with: .\test_all.ps1

This script only runs checks. It does not install packages, edit project files,
start servers, stop processes, or modify data.
#>

$ErrorActionPreference = "Continue"
$ProjectRoot = $PSScriptRoot
$BackendDir = Join-Path $ProjectRoot "backend"
$FrontendDir = Join-Path $ProjectRoot "frontend"
$Checks = [System.Collections.Generic.List[object]]::new()

function Add-Check {
    param(
        [string]$Name,
        [ValidateSet("PASS", "FAIL", "NOT RUN")][string]$Status,
        [string]$Detail
    )

    $Checks.Add([pscustomobject]@{ Check = $Name; Status = $Status; Detail = $Detail })
}

function Invoke-ProjectCommand {
    param(
        [string]$Name,
        [string]$Executable,
        [string[]]$Arguments,
        [string]$WorkingDirectory
    )

    Push-Location $WorkingDirectory
    try {
        $output = & $Executable @Arguments 2>&1 | Out-String
        $exitCode = $LASTEXITCODE
    }
    finally {
        Pop-Location
    }

    if ($exitCode -eq 0) {
        Add-Check -Name $Name -Status "PASS" -Detail "Command completed successfully."
    }
    else {
        $detail = ($output.Trim() -split "`r?`n" | Select-Object -Last 8) -join " | "
        Add-Check -Name $Name -Status "FAIL" -Detail "Exit code $exitCode. $detail"
    }
}

# Prefer the project's isolated environment; otherwise use Python on PATH.
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
if (Test-Path $VenvPython) {
    $Python = $VenvPython
}
else {
    $PythonCommand = Get-Command python -ErrorAction SilentlyContinue
    $Python = if ($PythonCommand) { $PythonCommand.Source } else { $null }
}

$BackendDependenciesAvailable = $false
if (-not $Python) {
    Add-Check -Name "Python environment" -Status "FAIL" -Detail "Python was not found on PATH and backend .venv is absent."
}
else {
    $version = & $Python --version 2>&1 | Out-String
    if ($LASTEXITCODE -eq 0) {
        Add-Check -Name "Python environment" -Status "PASS" -Detail $version.Trim()
    }
    else {
        Add-Check -Name "Python environment" -Status "FAIL" -Detail $version.Trim()
    }

    Push-Location $BackendDir
    try {
        & $Python -c "import fastapi, httpx, numpy, pydantic, pypdf, pytest, scipy, sklearn, uvicorn; print('Required backend imports available')" 2>&1 | Out-Null
        $BackendDependenciesAvailable = ($LASTEXITCODE -eq 0)
    }
    finally {
        Pop-Location
    }

    if ($BackendDependenciesAvailable) {
        Add-Check -Name "Backend dependencies" -Status "PASS" -Detail "FastAPI, NumPy, SciPy, scikit-learn, pypdf, httpx, pytest and uvicorn import successfully."
    }
    else {
        Add-Check -Name "Backend dependencies" -Status "FAIL" -Detail "A required import is missing. Install backend\requirements.txt into backend\.venv."
    }
}

if ($BackendDependenciesAvailable) {
    Invoke-ProjectCommand -Name "Backend pytest suite" -Executable $Python -Arguments @("-m", "pytest", "-q", "-p", "no:cacheprovider") -WorkingDirectory $BackendDir
    Invoke-ProjectCommand -Name "Search tests" -Executable $Python -Arguments @("-m", "pytest", "-q", "-p", "no:cacheprovider", "tests\test_search.py") -WorkingDirectory $BackendDir
}
else {
    Add-Check -Name "Backend pytest suite" -Status "NOT RUN" -Detail "Backend dependencies are unavailable."
    Add-Check -Name "Search tests" -Status "NOT RUN" -Detail "Backend dependencies are unavailable."
}

$Npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $Npm) {
    Add-Check -Name "Frontend lint" -Status "FAIL" -Detail "npm.cmd was not found on PATH."
    Add-Check -Name "Frontend production build" -Status "FAIL" -Detail "npm.cmd was not found on PATH."
}
elseif (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Add-Check -Name "Frontend lint" -Status "FAIL" -Detail "frontend\node_modules is missing; install the existing package-lock dependencies first."
    Add-Check -Name "Frontend production build" -Status "FAIL" -Detail "frontend\node_modules is missing; install the existing package-lock dependencies first."
}
else {
    Invoke-ProjectCommand -Name "Frontend lint" -Executable $Npm.Source -Arguments @("run", "lint") -WorkingDirectory $FrontendDir
    Invoke-ProjectCommand -Name "Frontend production build" -Executable $Npm.Source -Arguments @("run", "build") -WorkingDirectory $FrontendDir
}

# Read only the non-secret API URL setting; never print the environment file.
$ApiBase = "http://localhost:8020"
$ApiModeFile = Join-Path $FrontendDir ".env.api"
if (Test-Path $ApiModeFile) {
    $ApiUrlLine = Get-Content $ApiModeFile | Where-Object { $_ -match '^\s*VITE_API_URL\s*=' } | Select-Object -Last 1
    if ($ApiUrlLine -match '^\s*VITE_API_URL\s*=\s*(.+?)\s*$') {
        $ApiBase = $Matches[1].Trim('"', "'")
    }
}

$ApiBase = $ApiBase.TrimEnd('/')
$ApiHealthUri = "$ApiBase/health"
$ApiOnline = $false
try {
    $health = Invoke-RestMethod -Uri $ApiHealthUri -TimeoutSec 4
    if ($health.status -eq "ok") {
        $ApiOnline = $true
        Add-Check -Name "Backend API health" -Status "PASS" -Detail "Health endpoint responded at the configured API URL."
    }
    else {
        Add-Check -Name "Backend API health" -Status "FAIL" -Detail "Health endpoint returned an unexpected response."
    }
}
catch {
    if ($_.Exception.Response) {
        Add-Check -Name "Backend API health" -Status "FAIL" -Detail "Health endpoint returned HTTP $([int]$_.Exception.Response.StatusCode)."
    }
    else {
        Add-Check -Name "Backend API health" -Status "NOT RUN" -Detail "No API server responded at the configured URL. Start it with: backend\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8020 (from backend)."
    }
}

if ($ApiOnline) {
    Add-Type -AssemblyName System.Net.Http
    $client = [System.Net.Http.HttpClient]::new()
    try {
        $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Options, $ApiHealthUri)
        $request.Headers.Add("Origin", "http://localhost:5173")
        $request.Headers.Add("Access-Control-Request-Method", "GET")
        $cors = $client.SendAsync($request).GetAwaiter().GetResult()
        $allowedOrigins = $cors.Headers.GetValues("Access-Control-Allow-Origin")
        if ($cors.IsSuccessStatusCode -and $allowedOrigins -contains "http://localhost:5173") {
            Add-Check -Name "Frontend/API CORS" -Status "PASS" -Detail "The API allows the Vite API-mode origin on port 5173."
        }
        else {
            Add-Check -Name "Frontend/API CORS" -Status "FAIL" -Detail "The API did not allow the expected frontend origin."
        }
    }
    catch {
        Add-Check -Name "Frontend/API CORS" -Status "FAIL" -Detail "CORS preflight failed: $($_.Exception.Message)"
    }
    finally {
        $client.Dispose()
    }
}
else {
    Add-Check -Name "Frontend/API CORS" -Status "NOT RUN" -Detail "The API is not running."
}

$FrontendOnline = $false
foreach ($port in @(5173, 5174)) {
    if ($FrontendOnline) { break }
    try {
        $null = Invoke-WebRequest -Uri "http://localhost:$port/" -TimeoutSec 10
        $FrontendOnline = $true
        Add-Check -Name "Vite frontend health" -Status "PASS" -Detail "Frontend responded on port $port."
    }
    catch { }
}
if (-not $FrontendOnline) {
    Add-Check -Name "Vite frontend health" -Status "NOT RUN" -Detail "No Vite server responded on ports 5173 or 5174."
}

Write-Host ""
Write-Host "COSMOS verification report"
Write-Host "--------------------------"
$Checks | Format-Table -AutoSize -Wrap
$Passed = @($Checks | Where-Object Status -eq "PASS").Count
$Failed = @($Checks | Where-Object Status -eq "FAIL").Count
$NotRun = @($Checks | Where-Object Status -eq "NOT RUN").Count
Write-Host "PASS: $Passed  FAIL: $Failed  NOT RUN: $NotRun"

if ($Failed -gt 0) {
    exit 1
}
exit 0
