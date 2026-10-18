#!/usr/bin/env bash
# Create the bench with the pinned Frappe tag, then fetch the pinned apps listed in apps.json.
# Run inside monika-dev as the frappe user. Re-runnable: skips what already exists.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"

FRAPPE_TAG="v16.52.0"
BENCH_DIR="$HOME/frappe-bench"
APPS_JSON="/mnt/d/new_monika_erp/platform/backend/apps.json"

if [ ! -d "$BENCH_DIR/apps/frappe" ]; then
  cd "$HOME"
  bench init frappe-bench --frappe-branch "$FRAPPE_TAG" --python "$(uv python find 3.14)" --verbose
fi

cd "$BENCH_DIR"
# One entry per app: get-app at the pinned tag (skips if already present).
python3 - "$APPS_JSON" <<'PY' | while read -r url branch name; do
import json, sys
for a in json.load(open(sys.argv[1])):
    print(a["url"], a["branch"], a["url"].rstrip("/").split("/")[-1])
PY
  case "$name" in crm) app=crm;; *) app="$name";; esac
  if [ ! -d "apps/$app" ]; then
    bench get-app --branch "$branch" "$url"
  fi
done

echo "== installed apps in bench =="
ls apps
for a in apps/*; do printf '%s ' "$(basename "$a")"; git -C "$a" describe --tags --always 2>/dev/null || true; done
