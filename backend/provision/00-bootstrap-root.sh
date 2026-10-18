#!/usr/bin/env bash
# Run once as root inside the monika-dev distro: creates the service user and enables systemd.
set -euo pipefail

id frappe >/dev/null 2>&1 || useradd -m -s /bin/bash -G sudo frappe
echo "frappe ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/frappe
chmod 440 /etc/sudoers.d/frappe

cat > /etc/wsl.conf <<'EOF'
[boot]
systemd=true

[user]
default=frappe
EOF

echo "bootstrap done:"; id frappe; cat /etc/wsl.conf
