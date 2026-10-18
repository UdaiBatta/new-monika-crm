#!/usr/bin/env bash
# Seed synthetic masters (idempotent) through the bench console.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
cd "$HOME/frappe-bench"
bench --site monika.localhost console < /mnt/d/new_monika_erp/platform/backend/provision/51-seed-synthetic.py 2>&1 \
  | grep -E "SEED|Error|Traceback|exception|ValidationError|File \"<" || true
