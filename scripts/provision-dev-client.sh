#!/usr/bin/env bash
# Runs inside the monika-dev WSL distro. See provision_dev_client.py.
set -euo pipefail
cd "$(dirname "$0")"
MONIKA_ADMIN_PASSWORD="$(cat "$HOME/.secrets/frappe_admin")" python3 provision_dev_client.py "${1:-http://127.0.0.1:8000}"
