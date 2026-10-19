# Monika Engineers – Windows app (Tauri 2 + React/TypeScript)

Shared logic lives in `packages/` (`api-client`, `domain`, `design-tokens`); this app only adds the Windows shell and the screens.

## Run it (development)

1. Start the backend only when needed: `scripts\dev-up.ps1` (stop with `scripts\dev-down.ps1`).
2. Once per backend: in WSL run `scripts/provision-dev-user.sh`. It creates a Stock User test account if missing, gives it and the sales test user random passwords, and writes them to `backend/dev-user.env` (git-ignored; never commit it).
3. `npm run desktop:dev` from the repository root. The first Rust build takes several minutes; use `CARGO_BUILD_JOBS=1` on a low-memory machine.

The server address defaults to `VITE_MONIKA_API_URL` (see `.env.example`) and can be changed on the sign-in screen. Plain http is accepted only for this device; any other server must be https.

## Tests

* `npm test` – unit and UI tests with a fake server (no backend needed). Rust tests: `cargo test` in `src-tauri`.
* Live tests against the real backend (sign-in, restore, sign-out, ended sessions, every list query, stock totals):
  `set -a; . backend/dev-user.env; set +a; MONIKA_LIVE_URL=http://127.0.0.1:8000 npm test --workspace @monika/desktop -- live`

## Sign-in and security

* **Sign-in happens inside the app** with the user's Frappe username and password. `session_login` (Rust) posts them once to Frappe's own `/api/method/login` and keeps only the resulting Frappe session id. Passwords are never stored, logged or kept in the UI after sending; Frappe's lock-outs, roles and (when enabled) two-factor step apply unchanged.
* **Session id**: held in Rust and in Windows Credential Manager (`sid::<server>`), never exposed to the web view. All server access goes through the `api_request` command, which attaches it only to the server it belongs to, follows no redirects, and refuses plain http except to this device. The page CSP and capabilities give the web view no direct network access.
* **Expiry, logout, revocation**: Frappe decides expiry. A request from an ended session looks like a 403 to Frappe, so the client re-checks the session on a 403 (one shared call) and returns to sign-in with a notice if it is gone. Sign-out deletes the session on the server and the stored copy. Clearing sessions on the server (administrator) ends the app's session at its next request.
* **Two-factor**: the second step (`tmp_id` + `otp`) is implemented from Frappe's source and unit-tested; it has not been run against a server with two-factor enabled. **Authentication is not production-ready**; open items are tracked in `docs/issues/ISSUE-002-authentication-not-production-ready.md`.
* **System-browser OAuth 2 + PKCE** (`src-tauri/src/sso.rs`, `SessionManager`) is kept for a possible future single-sign-on option. It is not used by the app.
