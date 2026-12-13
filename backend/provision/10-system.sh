#!/usr/bin/env bash
# System packages for Frappe v16: MariaDB 11.8 (official MariaDB apt repo), Redis (binary only), build tools, wkhtmltopdf.
# Run inside the monika-dev distro as the frappe user (uses sudo). Safe to re-run.
set -euo pipefail
APT="sudo DEBIAN_FRONTEND=noninteractive apt-get"  # sudo strips the environment, so pass it explicitly

$APT update -y
$APT install -y --no-install-recommends \
  ca-certificates curl gnupg git build-essential pkg-config cron \
  libffi-dev libssl-dev libjpeg-dev zlib1g-dev libxml2-dev libxslt1-dev \
  fontconfig libxrender1 libxext6 xfonts-75dpi xfonts-base \
  redis-server

# --- MariaDB 11.8 from the official repository (Ubuntu's own package is 10.11) ---
sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsSL https://mariadb.org/mariadb_release_signing_key.pgp -o /etc/apt/keyrings/mariadb-keyring.pgp
echo "deb [signed-by=/etc/apt/keyrings/mariadb-keyring.pgp] https://deb.mariadb.org/11.8/ubuntu noble main" \
  | sudo tee /etc/apt/sources.list.d/mariadb.list >/dev/null
$APT update -y
$APT install -y mariadb-server mariadb-client libmariadb-dev

# Frappe settings: utf8mb4, local-only, non-default port (WSL mirrored mode shares ports with Windows MySQL80).
sudo tee /etc/mysql/mariadb.conf.d/99-monika.cnf >/dev/null <<'EOF'
[mysqld]
port                     = 3307
bind-address             = 127.0.0.1
character-set-client-handshake = FALSE
character-set-server     = utf8mb4
collation-server         = utf8mb4_unicode_ci
innodb_buffer_pool_size  = 512M
skip-name-resolve
# MariaDB 11.6+ turns this on by default. Frappe numbers new records (tabSeries) in a way that then fails with
# "Record has changed since last read" whenever two people create the same kind of record at once. Off = the
# MariaDB 10.x behaviour Frappe is built for: the second create waits a few milliseconds instead of failing.
innodb_snapshot_isolation = OFF

[mysql]
default-character-set    = utf8mb4
EOF

# The system Redis service is not used (bench starts its own instances); keep it off to save memory.
sudo systemctl disable --now redis-server >/dev/null 2>&1 || true

sudo systemctl enable --now mariadb
sudo systemctl restart mariadb

# Admin account for bench (instead of root), password kept only inside WSL.
install -d -m 700 "$HOME/.secrets"
if [ ! -s "$HOME/.secrets/mariadb_bench_admin" ]; then
  head -c 24 /dev/urandom | base64 | tr -d '/+=' | head -c 24 > "$HOME/.secrets/mariadb_bench_admin"
  chmod 600 "$HOME/.secrets/mariadb_bench_admin"
fi
PW="$(cat "$HOME/.secrets/mariadb_bench_admin")"
sudo mariadb <<SQL
CREATE USER IF NOT EXISTS 'bench_admin'@'127.0.0.1' IDENTIFIED BY '${PW}';
CREATE USER IF NOT EXISTS 'bench_admin'@'localhost' IDENTIFIED BY '${PW}';
ALTER USER 'bench_admin'@'127.0.0.1' IDENTIFIED BY '${PW}';
ALTER USER 'bench_admin'@'localhost' IDENTIFIED BY '${PW}';
GRANT ALL PRIVILEGES ON *.* TO 'bench_admin'@'127.0.0.1' WITH GRANT OPTION;
GRANT ALL PRIVILEGES ON *.* TO 'bench_admin'@'localhost' WITH GRANT OPTION;
FLUSH PRIVILEGES;
SQL

# --- wkhtmltopdf with patched Qt (needed for PDF printing); non-fatal if the download fails ---
if ! command -v wkhtmltopdf >/dev/null 2>&1; then
  TMP="$(mktemp -d)"
  if curl -fsSL -o "$TMP/wk.deb" https://github.com/wkhtmltopdf/packaging/releases/download/0.12.6.1-3/wkhtmltox_0.12.6.1-3.jammy_amd64.deb; then
    $APT install -y "$TMP/wk.deb" || echo "WARN: wkhtmltopdf install failed (PDF printing will be unavailable)"
  else
    echo "WARN: wkhtmltopdf download failed (PDF printing will be unavailable)"
  fi
  rm -rf "$TMP"
fi

echo "== versions =="
mariadb --version
redis-server --version
wkhtmltopdf --version 2>/dev/null || echo "wkhtmltopdf: not installed"
ss -ltn | grep -E ':3307|:3306' || true
