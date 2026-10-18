# Starts the local backend inside the monika-dev WSL distro (no Docker). Output: backend\logs\bench.log
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$log  = Join-Path $root 'backend\logs\bench.log'
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null

$running = wsl -d monika-dev -- bash -c 'pgrep -f "bench start" >/dev/null && echo yes || echo no'
if ($running -match 'yes') { Write-Host 'Backend already running.'; exit 0 }

Start-Process -FilePath wsl.exe -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError "$log.err" `
  -ArgumentList '-d','monika-dev','--','bash','/mnt/d/new_monika_erp/platform/backend/provision/dev-up.sh'
Write-Host "Starting... log: $log"
Write-Host 'API: http://127.0.0.1:8000 (ping: /api/method/ping)'
