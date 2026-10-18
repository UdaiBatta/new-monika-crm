"""Milestone 1 smoke test: API reachable, session login, token authentication, server-side permissions.

Standard library only. Needs the backend running (scripts/dev-up.ps1) and
MONIKA_ADMIN_PASSWORD in the environment (never printed, never stored in git).
Usage: python pilot/api_smoke.py [base_url]
"""
import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")
TEST_USER = "sales.test@example.test"
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  [{detail}]" if detail else ""))


def call(method, path, data=None, opener=None, headers=None):
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(BASE + path, data=body, method=method)
    req.add_header("Content-Type", "application/json")
    req.add_header("Accept", "application/json")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with (opener or urllib.request.build_opener()).open(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw or b"{}")
        except ValueError:
            return e.code, {"raw": raw[:200].decode(errors="replace")}


def main():
    password = os.environ.get("MONIKA_ADMIN_PASSWORD")
    if not password:
        sys.exit("MONIKA_ADMIN_PASSWORD not set")

    status, body = call("GET", "/api/method/ping")
    check("ping answers", status == 200 and body.get("message") == "pong")

    status, _ = call("GET", "/api/resource/Customer")
    check("anonymous access to Customer is refused", status in (401, 403), f"HTTP {status}")

    status, _ = call("POST", "/api/method/login", {"usr": "Administrator", "pwd": "wrong-password"})
    check("wrong password is refused", status in (401, 403), f"HTTP {status}")

    jar = http.cookiejar.CookieJar()
    admin = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    status, _ = call("POST", "/api/method/login", {"usr": "Administrator", "pwd": password}, admin)
    check("administrator session login", status == 200, f"HTTP {status}")

    status, body = call("GET", "/api/resource/Customer?limit_page_length=50", opener=admin)
    names = [r["name"] for r in body.get("data", [])]
    check("administrator can list seeded customers", status == 200 and "Test Customer A Pvt Ltd" in names, f"{len(names)} customers")

    status, body = call("GET", "/api/resource/Item?filters=" + urllib.parse.quote('[["item_code","like","SYN-%"]]'), opener=admin)
    check("seeded serial-tracked items visible", status == 200 and len(body.get("data", [])) == 3, f"{len(body.get('data', []))} items")

    # A restricted user: sales role only.
    status, body = call("GET", f"/api/resource/User/{urllib.parse.quote(TEST_USER)}", opener=admin)
    if status != 200:
        status, body = call("POST", "/api/resource/User", {
            "email": TEST_USER, "first_name": "Sales", "last_name": "Test", "send_welcome_email": 0,
            "roles": [{"role": "Sales User"}]}, admin)
        check("created restricted test user (Sales User)", status in (200, 201), f"HTTP {status}")
    else:
        check("restricted test user already exists", True)

    status, body = call("POST", "/api/method/frappe.core.doctype.user.user.generate_keys?user=" + urllib.parse.quote(TEST_USER), opener=admin)
    keys = body.get("message", {})
    check("API key and secret generated for the test user", status == 200 and keys.get("api_key") and keys.get("api_secret"))
    auth = {"Authorization": f"token {keys.get('api_key')}:{keys.get('api_secret')}"}

    status, _ = call("GET", "/api/resource/Customer?limit_page_length=5", headers=auth)
    check("token auth: sales user may read Customers", status == 200, f"HTTP {status}")

    status, _ = call("GET", "/api/resource/GL Entry?limit_page_length=1".replace(" ", "%20"), headers=auth)
    check("token auth: sales user is refused General Ledger entries", status in (401, 403), f"HTTP {status}")

    passed = sum(1 for _, ok in results if ok)
    print(f"\n{passed}/{len(results)} checks passed")
    sys.exit(0 if passed == len(results) else 1)


if __name__ == "__main__":
    main()
