"""Local development only: make sure the synthetic test users exist and give each a fresh random password,
written to backend/dev-user.env (git-ignored) so tests and manual checks can sign in.

  sales.test@example.test  (already exists; Sales User)       -> MONIKA_DEV_USER / MONIKA_DEV_PASSWORD
  stock.test@example.test  (created if missing; Stock User)   -> MONIKA_STOCK_USER / MONIKA_STOCK_PASSWORD
  owner.test@example.test  (created if missing; manager roles for sales, stock, accounts and purchasing, used to try the owner's overview;
                            the real owner role design is still undecided)  -> MONIKA_OWNER_USER / MONIKA_OWNER_PASSWORD
  purchase.test@example.test (created if missing; Purchase User)  -> MONIKA_PURCHASE_USER / MONIKA_PURCHASE_PASSWORD
  finance.test@example.test  (created if missing; Accounts User)  -> MONIKA_FINANCE_USER / MONIKA_FINANCE_PASSWORD

A user already listed in backend/dev-user.env keeps its password (changing it would end that user's open sessions).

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


def synthetic_gstin(state, pan):
    chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    body = f"{state}{pan}1Z"
    total = 0
    for i, ch in enumerate(body):
        p = chars.index(ch) * (2 if i % 2 else 1)
        total += p // 36 + p % 36
    return body + chars[(36 - total % 36) % 36]


def ensure_gst_supplier(admin):
    """Synthetic registered supplier in Punjab (in-state), so purchase GST can be tested. Created once."""
    name = "Synthetic GST Supplier Punjab"
    if call(admin, "GET", "/api/resource/Supplier/" + urllib.parse.quote(name)) == 200:
        return
    gstin = synthetic_gstin("03", "AAACZ9999Z")
    for path, body in [
        ("/api/resource/Supplier", {"supplier_name": name, "gst_category": "Registered Regular", "gstin": gstin}),
        ("/api/resource/Address", {"address_title": name, "address_type": "Billing", "address_line1": "Synthetic Industrial Area 1", "city": "Ludhiana",
                                   "state": "Punjab", "pincode": "141001", "country": "India", "gstin": gstin, "is_primary_address": 1,
                                   "links": [{"link_doctype": "Supplier", "link_name": name}]}),
        ("/api/resource/Contact", {"first_name": "Synthetic Contact", "email_ids": [{"email_id": "supplier.contact@example.test", "is_primary": 1}],
                                   "links": [{"link_doctype": "Supplier", "link_name": name}]}),
    ]:
        status = call(admin, "POST", path, body)
        if status not in (200, 201):
            sys.exit(f"Could not create the synthetic supplier ({path}: HTTP {status}).")
    print("Created the synthetic supplier", name)


WORKING_GROUPS = {
    "Sales": ["Sales User"],
    "Sales management": ["Sales Manager", "Sales User"],
    "Store": ["Stock User"],
    "Store management": ["Stock Manager", "Stock User", "Item Manager"],
    "Purchasing": ["Purchase User"],
    "Purchasing management": ["Purchase Manager", "Purchase User", "Purchase Master Manager"],
    "Accounts": ["Accounts User"],
    "Accounts management": ["Accounts Manager", "Accounts User"],
}
WORKING_GROUPS["Owner"] = sorted({r for roles in WORKING_GROUPS.values() for r in roles} | {"System Manager"})


def ensure_working_groups(admin):
    """Default working groups (ERPNext Role Profiles). Created once; the owner edits them in the app afterwards."""
    for name, roles in WORKING_GROUPS.items():
        if call(admin, "GET", "/api/resource/Role%20Profile/" + urllib.parse.quote(name)) == 200:
            continue
        status = call(admin, "POST", "/api/resource/Role%20Profile", {"role_profile": name, "roles": [{"role": r} for r in roles]})
        if status not in (200, 201):
            sys.exit(f"Could not create the working group {name} (HTTP {status}).")
    # the owner test account represents the business owner: full control, including people and access
    if call(admin, "PUT", "/api/resource/User/owner.test@example.test", {"role_profiles": [{"role_profile": "Owner"}]}) != 200:
        sys.exit("Could not put owner.test in the Owner working group.")


def main():
    admin = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    if call(admin, "POST", "/api/method/login", {"usr": "Administrator", "pwd": os.environ["MONIKA_ADMIN_PASSWORD"]}) != 200:
        sys.exit("Administrator sign-in failed. Is the backend running?")

    users = [
        ("DEV", "sales.test@example.test", None),
        ("STOCK", "stock.test@example.test", ["Stock User"]),
        ("OWNER", "owner.test@example.test", ["Sales Manager", "Stock Manager", "Accounts Manager", "Purchase Manager"]),
        ("PURCHASE", "purchase.test@example.test", ["Purchase User"]),
        ("FINANCE", "finance.test@example.test", ["Accounts User"]),
    ]
    env_file = ROOT / "backend/dev-user.env"
    known = dict(l.split("=", 1) for l in env_file.read_text().splitlines() if "=" in l) if env_file.exists() else {}
    out = []
    for prefix, user, roles in users:
        if roles and call(admin, "GET", "/api/resource/User/" + urllib.parse.quote(user)) == 404:
            status = call(admin, "POST", "/api/resource/User", {
                "email": user, "first_name": user.split(".")[0].title(), "last_name": "Test", "send_welcome_email": 0,
                "user_type": "System User", "roles": [{"role": r} for r in roles]})
            if status not in (200, 201):
                sys.exit(f"Could not create {user} (HTTP {status}).")
        pw = known.get(f"MONIKA_{prefix}_PASSWORD")
        if pw and known.get(f"MONIKA_{prefix}_USER") == user:
            out += [f"MONIKA_{prefix}_USER={user}", f"MONIKA_{prefix}_PASSWORD={pw}"]
            continue
        pw = new_password()
        if call(admin, "PUT", "/api/resource/User/" + urllib.parse.quote(user), {"new_password": pw}) != 200:
            sys.exit(f"Could not set the password for {user}.")
        out += [f"MONIKA_{prefix}_USER={user}", f"MONIKA_{prefix}_PASSWORD={pw}"]
    ensure_gst_supplier(admin)
    ensure_working_groups(admin)
    env_file.write_text("\n".join(out) + "\n", newline="\n")
    print("Wrote backend/dev-user.env (git-ignored).")


if __name__ == "__main__":
    main()
