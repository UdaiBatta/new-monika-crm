# Stops the backend and releases the memory held by the WSL VM.
wsl -d monika-dev -- bash -c 'pkill -f "bench start" ; pkill -x redis-server ; sudo systemctl stop mariadb' 2>$null
wsl --terminate monika-dev
Write-Host 'monika-dev stopped.'
