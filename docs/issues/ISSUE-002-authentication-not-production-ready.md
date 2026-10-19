# ISSUE-002: Authentication is development-grade; two-factor is untested

**Status:** OPEN. **Severity:** blocks calling sign-in production-ready on any platform. **Does not block** development and testing against synthetic data.
**Opened:** 2026-10-19.

## What is verified (against the local Frappe v16 backend, synthetic users)
* Username/password sign-in inside the app on the **standard Frappe session** (`/api/method/login`, session id `sid`), no custom backend endpoint, no custom token system.
* Wrong password refused with a plain message; roles and permissions unchanged (a Sales User gets 403 on Serial No and General Ledger; a Stock User can read Serial No).
* Restore on start, sign-out deletes the server session, administrator-side session clearing ends the app's session, an ended session is detected even though Frappe reports it as 403 on resources.
* Writes work on a header-only session with no CSRF token: Frappe issues a CSRF token only to browser/desk sessions, and its CSRF check stays enabled for them. A native client sends no ambient browser cookies, so there is nothing for CSRF to abuse.
* Passwords: not stored, not logged (checked app/server logs and the WebView profile), cleared from the form when sent. Windows: session id in Windows Credential Manager. Mobile: Keychain/Keystore via `expo-secure-store` (written, not yet run).
* https is required for every server except this same device; a phone is never "this device".

## What is NOT verified (tracked, do not describe authentication as production-ready until closed)
1. **Two-factor / MFA.** The second step (`tmp_id` + `otp`) follows Frappe's source (`frappe/twofactor.py`) and is unit-tested with fakes on both the Rust/Windows path and the shared mobile path. It has never been run against a server with two-factor enabled. Needs: enable two-factor on a test site (a security-setting change, so needs approval), try the OTP App, Email and SMS methods, wrong and expired codes, lock-out after repeated failures.
2. **Mobile sign-in on a physical phone.** React Native's source shows `Set-Cookie` reaches JavaScript and a manual `Cookie` header is honoured with credentials omitted, on both Android and iOS. Not yet confirmed on a device. Fallback if it fails: a small login adapter in a custom Frappe app that returns the same session id in the response body (still the Frappe session, no new token system).
3. **Session lifetime policy.** Frappe's default session expiry is about 7 days (`Max-Age` 612000 s as observed). Whether that suits the business, and whether idle timeout or per-device session limits are wanted, is undecided.
4. **Brute-force and lock-out settings** on the production site (Frappe has `allow_login_after_fail` and `login_failed` tracking; not reviewed).
5. **HTTPS in development for a phone** (see `docs/MOBILE-TESTING.md`): none chosen yet.
6. **Sign-in over the Windows app against an https server** (only loopback http has been exercised).
7. Optional: single sign-on through the system browser (code kept in `src-tauri/src/sso.rs`, not used).
