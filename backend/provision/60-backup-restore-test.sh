#!/usr/bin/env bash
# Backup -> change data -> restore -> verify the change is gone. Proves the backup/restore procedure end to end.
# Backups include the database, public and private files and site_config (secrets stay inside the WSL home, not git).
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
SITE="monika.localhost"
cd "$HOME/frappe-bench"
ROOT_USER="bench_admin"; ROOT_PW="$(cat "$HOME/.secrets/mariadb_bench_admin")"

count() { bench --site "$SITE" mariadb -e "select count(*) from tabCustomer" 2>/dev/null | tail -1; }

BEFORE="$(count)"; echo "customers before backup: $BEFORE"
bench --site "$SITE" backup --with-files 2>&1 | grep -E "Config|Database|Public|Private|Backup" | cut -c1-160
DB="$(ls -t sites/$SITE/private/backups/*-database.sql.gz | head -1)"
PUB="$(ls -t sites/$SITE/private/backups/*-files.tar 2>/dev/null | head -1 || true)"
PRIV="$(ls -t sites/$SITE/private/backups/*-private-files.tar 2>/dev/null | head -1 || true)"
echo "using: $DB"

bench --site "$SITE" mariadb -e "insert into tabCustomer (name, creation, modified, modified_by, owner, docstatus, idx, customer_name, customer_type) values ('RESTORE-TEST', now(), now(), 'Administrator', 'Administrator', 0, 0, 'RESTORE-TEST', 'Company')" >/dev/null
AFTER_CHANGE="$(count)"; echo "customers after change: $AFTER_CHANGE"

ARGS=(--db-root-username "$ROOT_USER" --db-root-password "$ROOT_PW" --force)
[ -n "$PUB" ]  && ARGS+=(--with-public-files "$PUB")
[ -n "$PRIV" ] && ARGS+=(--with-private-files "$PRIV")
bench --site "$SITE" restore "$DB" "${ARGS[@]}" 2>&1 | tail -3 | cut -c1-160

AFTER_RESTORE="$(count)"; echo "customers after restore: $AFTER_RESTORE"
if [ "$BEFORE" = "$AFTER_RESTORE" ] && [ "$AFTER_CHANGE" != "$AFTER_RESTORE" ]; then
  echo "RESULT: PASS backup/restore (change reverted, counts match)"
else
  echo "RESULT: FAIL backup/restore"; exit 1
fi
