#!/usr/bin/env bash
# Toolchain for Frappe v16 inside the monika-dev distro, as the frappe user: uv + Python 3.14, nvm + Node 24, Yarn, bench.
# Safe to re-run.
set -euo pipefail

# --- uv and Python 3.14 (Ubuntu 24.04 ships 3.12) ---
if ! command -v uv >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/uv" ]; then
  curl -LsSf https://astral.sh/uv/install.sh -o /tmp/uv-install.sh
  sh /tmp/uv-install.sh
fi
export PATH="$HOME/.local/bin:$PATH"
uv python install 3.14
uv python find 3.14

# --- nvm and Node 24 ---
export NVM_DIR="$HOME/.nvm"
if [ ! -s "$NVM_DIR/nvm.sh" ]; then
  curl -fsSL -o /tmp/nvm-install.sh https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh
  bash /tmp/nvm-install.sh
fi
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
nvm install 24
nvm alias default 24
npm install -g yarn

# --- bench (the Frappe CLI) ---
uv tool install frappe-bench

# Make the tools available in every login shell.
grep -q 'monika-dev toolchain' "$HOME/.bashrc" || cat >> "$HOME/.bashrc" <<'EOF'

# monika-dev toolchain
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
EOF

echo "== versions =="
python3.14 --version 2>/dev/null || "$(uv python find 3.14)" --version
node --version
yarn --version
bench --version
