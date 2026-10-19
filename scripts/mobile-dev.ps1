# Starts the Expo development server (Metro) for the phone. Run scripts\dev-up.ps1 and scripts\tailscale-up.ps1 first,
# then once: wsl -d monika-dev -- bash /mnt/d/new_monika_erp/platform/scripts/tailscale-wsl.sh serve
# Metro listens on this computer only (127.0.0.1:8082); Tailscale Serve shows it to your own devices at https://<name>.ts.net:8443.
# (Port 8081 is taken by another program on this machine, so 8082 is used.)
param([string]$TailnetHost = 'monika-dev.tailc13e06.ts.net')
$env:NODE_OPTIONS = '--dns-result-order=ipv4first'   # make "localhost" mean 127.0.0.1 so Serve can reach it
$env:EXPO_NO_TELEMETRY = '1'
$env:EXPO_PACKAGER_PROXY_URL = "https://${TailnetHost}:8443"
$env:REACT_NATIVE_PACKAGER_HOSTNAME = $TailnetHost
Set-Location (Join-Path (Split-Path -Parent $PSScriptRoot) 'apps\mobile')
npx expo start --host localhost --port 8082
