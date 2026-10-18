#!/usr/bin/env bash
# Restore the newest backup of monika.localhost (database + public/private files). Destroys current site data.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
SITE="monika.localhost"
cd "$HOME/frappe-bench"
DB="$(ls -t sites/$SITE/private/backups/*-database.sql.gz | head -1)"
base="${DB%-database.sql.gz}"
ARGS=(--db-root-username bench_admin --db-root-password "$(cat "$HOME/.secrets/mariadb_bench_admin")" --force)
[ -f "$base-files.tar" ] && ARGS+=(--with-public-files "$base-files.tar")
[ -f "$base-private-files.tar" ] && ARGS+=(--with-private-files "$base-private-files.tar")
echo "restoring: $DB"
bench --site "$SITE" restore "$DB" "${ARGS[@]}" 2>&1 | tail -3 | cut -c1-160
bench --site "$SITE" list-apps
