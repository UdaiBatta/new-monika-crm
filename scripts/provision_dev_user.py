"""Local development only: make sure the synthetic test users exist and give each a fresh random password,
written to backend/dev-user.env (git-ignored) so tests and manual checks can sign in.

  sales.test@example.test  (already exists; Sales User)       -> MONIKA_DEV_USER / MONIKA_DEV_PASSWORD
  stock.test@example.test  (created if missing; Stock User)   -> MONIKA_STOCK_USER / MONIKA_STOCK_PASSWORD
  owner.test@example.test  (created if missing; manager roles for sales, stock, accounts and purchasing, used to try the owner's overview;
                            the real owner role design is still undecided)  -> MONIKA_OWNER_USER / MONIKA_OWNER_PASSWORD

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


def call(opener, method, path, data=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(data).encode() if data is not None else None, method=method)
    req.add_header("Content-Type", "application/json")
    try:
        with opener.open(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def new_password():
    return secrets.token_urlsafe(18) + "aA1!"


def main():
    admin = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    if call(admin, "POST", "/api/method/login", {"usr": "Administrator", "pwd": os.environ["MONIKA_ADMIN_PASSWORD"]}) != 200:
        sys.exit("Administrator sign-in failed. Is the backend running?")

    users = [
        ("DEV", "sales.test@example.test", None),
        ("STOCK", "stock.test@example.test", ["Stock User"]),
        ("OWNER", "owner.test@example.test", ["Sales Manager", "Stock Manager", "Accounts Manager", "Purchase Manager"]),
    ]
    out = []
    for prefix, user, roles in users:
        if roles and call(admin, "GET", "/api/resource/User/" + urllib.parse.quote(user)) == 404:
            status = call(admin, "POST", "/api/resource/User", {
                "email": user, "first_name": user.split(".")[0].title(), "last_name": "Test", "send_welcome_email": 0,
                "user_type": "System User", "roles": [{"role": r} for r in roles]})
            if status not in (200, 201):
                sys.exit(f"Could not create {user} (HTTP {status}).")
        pw = new_password()
        if call(admin, "PUT", "/api/resource/User/" + urllib.parse.quote(user), {"new_password": pw}) != 200:
            sys.exit(f"Could not set the password for {user}.")
        out += [f"MONIKA_{prefix}_USER={user}", f"MONIKA_{prefix}_PASSWORD={pw}"]
    (ROOT / "backend/dev-user.env").write_text("\n".join(out) + "\n", newline="\n")
    print("Wrote backend/dev-user.env (git-ignored).")


if __name__ == "__main__":
    main()
