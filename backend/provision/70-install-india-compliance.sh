#!/usr/bin/env bash
# Install India Compliance (GST layer) at the pinned tag, after taking a backup. SANDBOX / synthetic use only:
# no GST credentials are configured and nothing is sent to government systems.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
cd "$HOME/frappe-bench"

IC_TAG="v16.10.1"
bench --site monika.localhost backup --with-files 2>&1 | grep -E "Database" | cut -c1-160

if [ ! -d apps/india_compliance ]; then
  bench get-app --branch "$IC_TAG" https://github.com/resilient-tech/india-compliance
fi
bench --site monika.localhost list-apps | grep -q '^india_compliance' || bench --site monika.localhost install-app india_compliance
bench --site monika.localhost migrate 2>&1 | tail -3
bench --site monika.localhost list-apps
