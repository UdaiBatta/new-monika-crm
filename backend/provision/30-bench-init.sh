#!/usr/bin/env bash
# Create the bench with the pinned Frappe tag, then fetch the pinned apps listed in apps.json.
# Run inside monika-dev as the frappe user. Re-runnable: skips what already exists.
#
# Why Redis is started before building: with WSL mirrored networking a connection to a CLOSED local port
# times out instead of being refused, and Frappe v16 opens its Redis cache connection even for `bench build`.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"

FRAPPE_TAG="v16.52.0"
BENCH_DIR="$HOME/frappe-bench"
APPS_JSON="/mnt/d/new_monika_erp/platform/backend/apps.json"

if [ ! -d "$BENCH_DIR/apps/frappe" ]; then
  cd "$HOME"
  bench init frappe-bench --frappe-branch "$FRAPPE_TAG" --python "$(uv python find 3.14)" --skip-assets --verbose
fi

cd "$BENCH_DIR"
bench setup redis
for conf in redis_cache redis_queue; do
  port="$(grep -m1 '^port' "config/$conf.conf" | awk '{print $2}')"
  # pgrep, not redis-cli: probing a closed port hangs for ~2 minutes in mirrored mode
  pgrep -f "redis-server.*:${port}" >/dev/null || redis-server "config/$conf.conf" --daemonize yes >/dev/null
done

python3 - "$APPS_JSON" <<'PY' | while read -r url branch name; do
import json, sys
for a in json.load(open(sys.argv[1])):
    print(a["url"], a["branch"], a["url"].rstrip("/").split("/")[-1])
PY
  if [ ! -d "apps/$name" ]; then
    bench get-app --skip-assets --branch "$branch" "$url"
  fi
done

bench build

echo "== installed apps in bench =="
ls apps
for a in apps/*; do printf '%s ' "$(basename "$a")"; git -C "$a" describe --tags --always 2>/dev/null || true; done
