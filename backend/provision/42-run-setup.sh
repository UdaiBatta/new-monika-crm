#!/usr/bin/env bash
# Run the synthetic company setup (41-setup-company.py) inside the bench console.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
cd "$HOME/frappe-bench"
export MONIKA_ADMIN_PASSWORD="$(cat "$HOME/.secrets/frappe_admin")"
bench --site monika.localhost console < /mnt/d/new_monika_erp/platform/backend/provision/41-setup-company.py 2>&1 | grep -E "SETUP|COMPANIES|Error|Traceback|exception" || true
