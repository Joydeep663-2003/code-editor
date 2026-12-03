$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting CodeSync services from: $RootDir" -ForegroundColor Cyan

$procs = @()

try {
    Write-Host "[1/3] Starting Python LangGraph AI Agent (http://127.0.0.1:8000)..." -ForegroundColor Yellow
    $procs += Start-Process -FilePath "python" -ArgumentList "main.py" -WorkingDirectory (Join-Path $RootDir "codesync-ai-agent") -NoNewWindow -PassThru

    Write-Host "[2/3] Starting Express Backend (http://localhost:5000)..." -ForegroundColor Yellow
    $procs += Start-Process -FilePath "npm.cmd" -ArgumentList "run", "dev" -WorkingDirectory (Join-Path $RootDir "codesync-backend") -NoNewWindow -PassThru

    Write-Host "[3/3] Starting React Frontend (http://localhost:3000)..." -ForegroundColor Yellow
    $procs += Start-Process -FilePath "npm.cmd" -ArgumentList "start" -WorkingDirectory (Join-Path $RootDir "codesync-frontend") -NoNewWindow -PassThru

    Write-Host ""
    Write-Host "All services launched! Press Ctrl+C to stop all of them." -ForegroundColor Green
    Write-Host "  - AI Agent : http://127.0.0.1:8000"
    Write-Host "  - Backend  : http://localhost:5000"
    Write-Host "  - Frontend : http://localhost:3000"
    Write-Host ""

    while ($true) {
        Start-Sleep -Seconds 1
        foreach ($p in $procs) {
            if ($p.HasExited) {
                Write-Host "Process $($p.Id) exited with code $($p.ExitCode)." -ForegroundColor Red
            }
        }
    }
}
finally {
    Write-Host ""
    Write-Host "Stopping all CodeSync services..." -ForegroundColor Cyan
    foreach ($p in $procs) {
        if ($p -and -not $p.HasExited) {
            taskkill /PID $p.Id /T /F 2>$null | Out-Null
        }
    }
}
