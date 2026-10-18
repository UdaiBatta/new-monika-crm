#!/usr/bin/env bash
# Create the development site, install the pinned apps, and complete the ERPNext company setup with synthetic data.
# Run inside monika-dev as the frappe user. Re-runnable: skips what exists.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"

SITE="monika.localhost"
cd "$HOME/frappe-bench"
install -d -m 700 "$HOME/.secrets"

if [ ! -s "$HOME/.secrets/frappe_admin" ]; then
  head -c 24 /dev/urandom | base64 | tr -d '/+=' | head -c 20 > "$HOME/.secrets/frappe_admin"
  chmod 600 "$HOME/.secrets/frappe_admin"
fi

if [ ! -d "sites/$SITE" ]; then
  bench new-site "$SITE" \
    --db-host 127.0.0.1 --db-port 3307 \
    --db-root-username bench_admin --db-root-password "$(cat "$HOME/.secrets/mariadb_bench_admin")" \
    --admin-password "$(cat "$HOME/.secrets/frappe_admin")" \
    --mariadb-user-host-login-scope=127.0.0.1
fi

installed="$(bench --site "$SITE" list-apps 2>/dev/null || true)"
echo "$installed" | grep -q '^erpnext' || bench --site "$SITE" install-app erpnext
echo "$installed" | grep -q '^crm'     || bench --site "$SITE" install-app crm

bench use "$SITE"
bench --site "$SITE" set-config developer_mode 1
bench set-config -g serve_default_site true
bench --site "$SITE" list-apps
