<#
    Keeps Cadence running in the background on Windows so reminders fire even
    when you have not opened the app.

        npm run autostart:win
        npm run autostart:win -- -Uninstall

    Uses a launcher in the current user's Startup folder rather than a Scheduled
    Task, because that needs no administrator rights. The launcher is a .vbs so
    the server runs with no console window hanging around.
#>
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'

$ProjectDir = Split-Path -Parent $PSScriptRoot
$StartupDir = [Environment]::GetFolderPath('Startup')
$Launcher   = Join-Path $StartupDir 'Cadence.vbs'
$LogDir     = Join-Path $env:LOCALAPPDATA 'Cadence'

if ($Uninstall) {
    if (Test-Path $Launcher) { Remove-Item $Launcher -Force }
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
        Where-Object { $_.CommandLine -like '*server\index.js*' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Write-Host 'Cadence will no longer start automatically.'
    exit 0
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
    Write-Error 'Node.js is not on your PATH. Install it from https://nodejs.org and try again.'
    exit 1
}

if (-not (Test-Path (Join-Path $ProjectDir 'dist'))) {
    Write-Host 'Building the app first...'
    Push-Location $ProjectDir
    npm run build
    Pop-Location
}

New-Item -ItemType Directory -Force -Path $LogDir, (Join-Path $ProjectDir 'data') | Out-Null

# WScript.Shell Run with intWindowStyle 0 = hidden, bWaitOnReturn = false.
$vbs = @"
' Starts Cadence in the background at login. Delete this file to stop that.
Dim shell, fso, cmd
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = "$($ProjectDir -replace '"','""')"
cmd = """$($node -replace '"','""')"" server\index.js"
shell.Run cmd, 0, False
"@

Set-Content -Path $Launcher -Value $vbs -Encoding ASCII

# Start it now so you do not have to log out and back in.
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -like '*server\index.js*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$Launcher`"" -WindowStyle Hidden
Start-Sleep -Seconds 3

$port = 48080
if (Test-Path (Join-Path $ProjectDir '.env')) {
    $line = Select-String -Path (Join-Path $ProjectDir '.env') -Pattern '^\s*CADENCE_PORT\s*=\s*(\d+)' -ErrorAction SilentlyContinue
    if ($line) { $port = $line.Matches[0].Groups[1].Value }
}

try {
    Invoke-WebRequest -Uri "http://localhost:$port/" -UseBasicParsing -TimeoutSec 5 | Out-Null
    Write-Host "Done. Cadence runs at login on http://localhost:$port"
} catch {
    Write-Warning "Installed the startup launcher, but the server did not answer on port $port yet."
    Write-Warning "Try 'npm run serve' once to see any error it prints."
}

Write-Host "Startup launcher: $Launcher"
Write-Host "Remove it with:   npm run autostart:win -- -Uninstall"
