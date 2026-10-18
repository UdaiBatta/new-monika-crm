# Starts the local backend inside the monika-dev WSL distro (no Docker). Output: backend\logs\bench.log
# The process is created through WMI so it is not tied to the calling shell: WSL shuts the VM (and every
# service in it) down as soon as its last wsl.exe process exits, which is what happens to a plain child process.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$log  = Join-Path $root 'backend\logs\bench.log'
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null

$running = wsl -d monika-dev -- bash -c 'pgrep -f "bench start" >/dev/null && echo yes || echo no'
if ($running -match 'yes') { Write-Host 'Backend already running.'; exit 0 }

$cmd = "cmd.exe /c wsl.exe -d monika-dev -- bash /mnt/d/new_monika_erp/platform/backend/provision/dev-up.sh > `"$log`" 2>&1"
$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd }
if ($r.ReturnValue -ne 0) { throw "Could not start the backend (WMI return code $($r.ReturnValue))" }
Write-Host "Starting... log: $log"
Write-Host 'API: http://127.0.0.1:8000 (ping: /api/method/ping)'
