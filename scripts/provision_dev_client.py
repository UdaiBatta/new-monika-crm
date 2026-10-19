"""Local development only: make the desktop app able to sign in against the local backend.

 * finds (or creates) the public OAuth client the apps use (Authorization Code + PKCE, no secret, first-party),
 * writes apps/desktop/.env.local (git-ignored) with the server URL and client id,
 * gives the synthetic sales test user a fresh random password and writes it to backend/dev-user.env (git-ignored).

Run inside WSL with the backend up:  scripts/provision-dev-client.sh
Standard library only. The admin password comes from MONIKA_ADMIN_PASSWORD and is never printed.
"""
import http.cookiejar
import json
import os
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")
REDIRECT = "http://127.0.0.1:53682/callback"
APP_NAME = "Monika Apps (pilot)"
USER = "sales.test@example.test"


def call(opener, method, path, data=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(data).encode() if data is not None else None, method=method)
    req.add_header("Content-Type", "application/json")
    try:
        with opener.open(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def main():
    admin = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    s, _ = call(admin, "POST", "/api/method/login", {"usr": "Administrator", "pwd": os.environ["MONIKA_ADMIN_PASSWORD"]})
    if s != 200:
        sys.exit(f"Administrator sign-in failed (HTTP {s}). Is the backend running?")

    q = urllib.parse.quote(json.dumps([["app_name", "=", APP_NAME]]))
    s, b = call(admin, "GET", f"/api/resource/OAuth%20Client?filters={q}")
    if b.get("data"):
        s, b = call(admin, "GET", "/api/resource/OAuth%20Client/" + urllib.parse.quote(b["data"][0]["name"]))
        client_id = b["data"]["client_id"]
    else:
        s, b = call(admin, "POST", "/api/resource/OAuth%20Client", {
            "app_name": APP_NAME, "scopes": "all openid", "redirect_uris": REDIRECT, "default_redirect_uri": REDIRECT,
            "grant_type": "Authorization Code", "response_type": "Code", "token_endpoint_auth_method": "None", "skip_authorization": 1})
        if s not in (200, 201):
            sys.exit(f"Could not create the OAuth client (HTTP {s}).")
        client_id = b["data"]["client_id"]

    (ROOT / "apps/desktop/.env.local").write_text(f"VITE_MONIKA_API_URL={BASE}\nVITE_MONIKA_OAUTH_CLIENT_ID={client_id}\n", newline="\n")

    pw = secrets.token_urlsafe(18) + "aA1!"
    s, _ = call(admin, "PUT", "/api/resource/User/" + urllib.parse.quote(USER), {"new_password": pw})
    if s != 200:
        sys.exit(f"Could not set the test user's password (HTTP {s}).")
    (ROOT / "backend/dev-user.env").write_text(f"MONIKA_DEV_USER={USER}\nMONIKA_DEV_PASSWORD={pw}\n", newline="\n")
    print("OAuth client ready; wrote apps/desktop/.env.local and backend/dev-user.env (both git-ignored).")


if __name__ == "__main__":
    main()
