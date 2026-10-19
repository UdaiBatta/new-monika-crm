# Monika Engineers – Windows app (Tauri 2 + React/TypeScript)

Shared logic lives in `packages/` (`api-client`, `domain`, `design-tokens`); this app only adds the Windows shell and the screens.

## Run it (development)

1. Start the backend only when needed: `scripts\dev-up.ps1` (stop with `scripts\dev-down.ps1`).
2. Once per backend: in WSL run `scripts/provision-dev-client.sh`. It creates the public OAuth client and writes `apps/desktop/.env.local` and `backend/dev-user.env` (both git-ignored; never commit them).
3. `npm run desktop:dev` from the repository root. The first Rust build takes several minutes; use `CARGO_BUILD_JOBS=1` on a low-memory machine.

The server address defaults to `VITE_MONIKA_API_URL` and can be changed on the sign-in screen (kept in local storage).

## Tests

* `npm test` – unit and UI tests with a fake server (no backend needed).
* Live tests against the real backend (sign-in with PKCE, every list query, stock totals):
  `set -a; . backend/dev-user.env; set +a; MONIKA_LIVE_URL=http://127.0.0.1:8000 MONIKA_OAUTH_CLIENT_ID=<id from .env.local> npm test --workspace @monika/desktop -- live`

## Security notes

* Tokens: the refresh token is stored in Windows Credential Manager (service `com.monikaengineers.platform`); the access token lives in memory only. Sign-out revokes both and deletes the stored entry.
* Network: all requests go through Rust (`tauri-plugin-http`), restricted by `src-tauri/capabilities/default.json` (loopback over http, any host over https). The page CSP allows no direct network access.
* **Known limitation – password entry.** The app currently collects the user's password itself and exchanges it for an authorization code (`oauth_authorize` in `src-tauri/src/lib.rs`). That works for development but is not the recommended pattern for native apps (RFC 8252) and cannot complete two-factor sign-in. Planned replacement: system-browser sign-in with a loopback redirect; the shared `AuthorizationFlow` interface is the only thing that changes.
