#!/usr/bin/env bash
# Private HTTPS route for phones, run INSIDE the monika-dev WSL distro (nothing is installed on Windows).
#
#   install   one-time: add Tailscale's apt repository and install the package, userspace networking, no autostart
#   start     start the daemon and join the tailnet (first time prints a login link for you to open)
#   serve     publish Frappe (:8000 -> https :443) and Metro (:8082 -> https :8443) to YOUR tailnet only
#   status    daemon, Serve and Funnel state
#   stop      remove Serve rules, leave the tailnet connection down, stop the daemon
#
# Funnel (public internet exposure) is never enabled. MariaDB and Redis are never published.
set -euo pipefail
cmd="${1:-status}"
HOSTNAME_TS="monika-dev"

case "$cmd" in
  install)
    . /etc/os-release
    sudo install -d -m 0755 /usr/share/keyrings
    curl -fsSL "https://pkgs.tailscale.com/stable/ubuntu/${VERSION_CODENAME}.noarmor.gpg" | sudo tee /usr/share/keyrings/tailscale-archive-keyring.gpg >/dev/null
    curl -fsSL "https://pkgs.tailscale.com/stable/ubuntu/${VERSION_CODENAME}.tailscale-keyring.list" | sudo tee /etc/apt/sources.list.d/tailscale.list >/dev/null
    sudo DEBIAN_FRONTEND=noninteractive apt-get update
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -y tailscale
    # userspace networking: no network interface is created inside WSL, so existing networking is untouched.
    # The SOCKS port is bound to 127.0.0.1 only and exists so checks can reach the private https address from this machine.
    printf 'PORT="41641"
FLAGS="--tun=userspace-networking --socks5-server=127.0.0.1:1055"
' | sudo tee /etc/default/tailscaled >/dev/null
    sudo systemctl disable --now tailscaled >/dev/null 2>&1 || true   # only runs while we are developing
    tailscale version | head -1
    ;;
  start)
    sudo systemctl start tailscaled
    sleep 2
    if ! sudo tailscale up --accept-dns=false --accept-routes=false --hostname="$HOSTNAME_TS" --timeout=30m; then
      echo "If a login link was printed above, open it in a browser and approve this device."
    fi
    ;;
  serve)
    sudo tailscale serve --bg --https=443 http://127.0.0.1:8000
    sudo tailscale serve --bg --https=8443 http://127.0.0.1:8082
    sudo tailscale serve status
    ;;
  status)
    systemctl is-active tailscaled || true
    sudo tailscale status 2>&1 | head -5 || true
    sudo tailscale serve status 2>&1 || true
    echo "--- funnel:"; sudo tailscale funnel status 2>&1 || true
    ;;
  stop)
    sudo tailscale serve reset 2>/dev/null || true
    sudo tailscale down 2>/dev/null || true
    sudo systemctl stop tailscaled
    echo "tailscale stopped"
    ;;
  *) echo "usage: $0 install|start|serve|status|stop"; exit 2 ;;
esac
