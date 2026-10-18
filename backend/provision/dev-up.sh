#!/usr/bin/env bash
# Start the whole development backend (MariaDB, Redis x2, web, socketio, scheduler, worker) via `bench start`.
# Runs in the foreground; scripts/dev-up.ps1 launches it in the background and logs to backend/logs.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"

sudo systemctl start mariadb
# Redis instances started manually for the build step would clash with bench's own: stop them first.
pkill -u "$USER" -x redis-server 2>/dev/null || true
sleep 1

cd "$HOME/frappe-bench"
exec bench start
