# Starts Tailscale inside the monika-dev WSL distro and joins your tailnet. Run scripts\dev-up.ps1 first.
# The first time, the log shows a login link: open it and approve this device. Output: backend\logs\tailscale.log
# Created through WMI so it is not tied to the calling shell (see dev-up.ps1).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$log  = Join-Path $root 'backend\logs\tailscale.log'
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null
$cmd = "cmd.exe /c wsl.exe -d monika-dev -- bash /mnt/d/new_monika_erp/platform/scripts/tailscale-wsl.sh start > `"$log`" 2>&1"
$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd }
if ($r.ReturnValue -ne 0) { throw "Could not start Tailscale (WMI return code $($r.ReturnValue))" }
Write-Host "Starting Tailscale... log: $log"
