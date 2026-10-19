# Testing the Android app on a physical phone

Status: Expo packages installed (SDK 58); the app typechecks and bundles for Android (Metro, 734 modules). **Not yet run on a phone.** Tailscale is not installed yet (awaiting approval).

## Requirement that shapes everything
Passwords may only travel over **https** from a phone. The app refuses plain `http://` for any server address, because on a phone "localhost" is the phone itself. So the phone needs an https address that reaches the laptop's backend and whose certificate the phone already trusts.

## Ways to get a trusted https address (a decision is needed)
| Option | What it needs | Trade-offs |
|---|---|---|
| **A. Tailscale** (free personal plan) | Install Tailscale on laptop and phone, sign in once, enable HTTPS certificates in the tailnet, `tailscale serve` to the backend port | Real, publicly trusted certificate for a `*.ts.net` name; traffic is end-to-end encrypted; works away from the office Wi-Fi. Adds a third-party account and a VPN client. |
| **B. Your own domain** | A DNS name you control pointing at the laptop's LAN address, a Let's Encrypt certificate (DNS challenge), a small reverse proxy (Caddy) in WSL, a Windows firewall rule | No third party in the data path; needs the domain, the proxy and an administrator firewall change; same Wi-Fi only. |
| **C. mkcert / self-signed** | A private certificate authority installed on the phone | **Does not work with Expo Go on current Android** (user-installed certificate authorities are not trusted by default); would need an EAS development build (cloud build, Expo account). |
| **D. Public tunnel** (cloudflared, ngrok) | An account with the tunnel provider | Puts the dev login page on the public internet through a third party. Not recommended. |

Recommendation: **A** for the proof of concept; **B** if the company domain is available and you prefer no third party. Neither has been set up. Both involve installing software or an administrator-level firewall change, so they need approval.

## Steps once approved
1. Backend: `scripts\dev-up.ps1`; provide the https address from the option above in front of port 8000.
2. Install the approved packages (below) and create `apps/mobile/.env.local` from `.env.example` with that https address.
3. Phone: install **Expo Go** from the Play Store; laptop and phone must be able to reach each other for Metro (same Wi-Fi or the tailnet).
4. `npm run start --workspace @monika/mobile`, scan the QR code with Expo Go.
5. Sign in with the stock test user (`backend/dev-user.env`: `MONIKA_STOCK_USER`), open Scan, scan a QR or Code 128 label (or type `SYN-VFD-00001`). Labels for the synthetic serials can be produced with any QR generator.
6. Checks to record: sign-in works; refresh/restart keeps the session; Sign out works; wrong password message; Airplane mode shows the "cannot reach the server" state; a sales user gets "No access" on a serial scan.

## Proof-of-concept scope
Sign-in with the standard Frappe session, secure session storage, customers and products lookup, camera scan of QR and Code 128, serial-number lookup. Offline use, push notifications and iOS are out of scope for this step.

## Chosen route: Tailscale inside the WSL development distro (private, no Funnel)
* Tailscale runs **inside `monika-dev`** in userspace-networking mode, so there is no Windows driver, no administrator install and no Windows firewall change. It stops when the distro stops.
* `tailscale serve` publishes **only** two things, **to devices in your tailnet only**: `https://<name>.<tailnet>.ts.net` → `127.0.0.1:8000` (Frappe) and `https://<name>.<tailnet>.ts.net:8443` → `127.0.0.1:8082` (Metro, for Expo Go). MariaDB (3307) and Redis are never published. **Funnel is never enabled** (`tailscale funnel status` must say off).
* Frappe still sees ordinary requests: same sessions, same CSRF handling, same permissions. Nothing is relaxed.
* If Metro through Serve misbehaves, fallback: set `EXPO_PACKAGER_PROXY_URL` to the https:8443 address.
