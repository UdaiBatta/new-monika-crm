#!/usr/bin/env bash
# Install the project's own small Frappe app (backend/apps/monika_erp) into the local bench, after a backup.
# The bench uses a link to the repository copy, so changes in the repository apply after `bench restart`.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
cd "$HOME/frappe-bench"
SRC="/mnt/d/new_monika_erp/platform/backend/apps/monika_erp"

bench --site monika.localhost backup 2>&1 | grep -E "Database" | cut -c1-160
[ -e apps/monika_erp ] || ln -s "$SRC" apps/monika_erp
./env/bin/pip install -q -e apps/monika_erp
grep -qx monika_erp sites/apps.txt || { [ -z "$(tail -c1 sites/apps.txt)" ] || echo >> sites/apps.txt; echo monika_erp >> sites/apps.txt; }
bench --site monika.localhost list-apps | grep -q '^monika_erp' || bench --site monika.localhost install-app monika_erp
bench --site monika.localhost list-apps
