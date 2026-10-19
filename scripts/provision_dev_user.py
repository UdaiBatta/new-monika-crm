"""Local development only: give the synthetic sales test user a fresh random password and write it to
backend/dev-user.env (git-ignored) so tests and manual checks can sign in. Nothing else changes on the server.

Run inside WSL with the backend up:  scripts/provision-dev-user.sh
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
USER = "sales.test@example.test"


def call(opener, method, path, data=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(data).encode() if data is not None else None, method=method)
    req.add_header("Content-Type", "application/json")
    try:
        with opener.open(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def main():
    admin = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    if call(admin, "POST", "/api/method/login", {"usr": "Administrator", "pwd": os.environ["MONIKA_ADMIN_PASSWORD"]}) != 200:
        sys.exit("Administrator sign-in failed. Is the backend running?")
    pw = secrets.token_urlsafe(18) + "aA1!"
    if call(admin, "PUT", "/api/resource/User/" + urllib.parse.quote(USER), {"new_password": pw}) != 200:
        sys.exit("Could not set the test user's password.")
    (ROOT / "backend/dev-user.env").write_text(f"MONIKA_DEV_USER={USER}\nMONIKA_DEV_PASSWORD={pw}\n", newline="\n")
    print("Wrote backend/dev-user.env (git-ignored).")


if __name__ == "__main__":
    main()
