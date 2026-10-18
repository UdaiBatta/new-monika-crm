"""OAuth 2 Authorization Code + PKCE (S256) against Frappe v16, as the desktop and mobile apps will sign in.

Simulates the app: the sign-in step (browser session of the user) is done with a cookie jar; the app side only
ever sees the authorization code and tokens. Standard library only. Needs MONIKA_ADMIN_PASSWORD (never printed).
"""
import base64
import hashlib
import http.cookiejar
import json
import os
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")
REDIRECT = "http://127.0.0.1:53682/callback"
USER = "sales.test@example.test"
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  [{detail}]" if detail else ""))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def call(method, path, data=None, opener=None, form=False, headers=None):
    body = None
    if data is not None:
        body = urllib.parse.urlencode(data).encode() if form else json.dumps(data).encode()
    req = urllib.request.Request(BASE + path, data=body, method=method)
    req.add_header("Content-Type", "application/x-www-form-urlencoded" if form else "application/json")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with (opener or urllib.request.build_opener()).open(req, timeout=30) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw[:1] in (b"{", b"[") else {"raw": raw[:120].decode(errors="replace")}), r.headers
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw or b"{}"), e.headers
        except ValueError:
            return e.code, {"raw": raw[:120].decode(errors="replace")}, e.headers


def pkce_pair():
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def main():
    admin_pw = os.environ["MONIKA_ADMIN_PASSWORD"]
    admin = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    s, _, _ = call("POST", "/api/method/login", {"usr": "Administrator", "pwd": admin_pw}, admin)
    assert s == 200

    # public client (no client secret) for the apps; first-party, so no consent screen
    s, b, _ = call("GET", "/api/resource/OAuth%20Client?filters=" + urllib.parse.quote('[["app_name","=","Monika Apps (pilot)"]]'), opener=admin)
    if not b.get("data"):
        s, b, _ = call("POST", "/api/resource/OAuth%20Client", {
            "app_name": "Monika Apps (pilot)", "scopes": "all openid", "redirect_uris": REDIRECT, "default_redirect_uri": REDIRECT,
            "grant_type": "Authorization Code", "response_type": "Code", "token_endpoint_auth_method": "None", "skip_authorization": 1}, admin)
        client_id = b["data"]["client_id"] if s in (200, 201) else None
    else:
        s, b2, _ = call("GET", "/api/resource/OAuth%20Client/" + urllib.parse.quote(b["data"][0]["name"]), opener=admin)
        client_id = b2["data"]["client_id"]
    check("public OAuth client (no secret, PKCE) available", bool(client_id))

    # a normal user signs in (password set for this run only, never printed or stored)
    user_pw = secrets.token_urlsafe(18) + "aA1!"
    s, _, _ = call("PUT", "/api/resource/User/" + urllib.parse.quote(USER), {"new_password": user_pw}, admin)
    user = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    s, _, _ = call("POST", "/api/method/login", {"usr": USER, "pwd": user_pw}, user)
    check("user signs in with a password", s == 200, f"HTTP {s}")

    verifier, challenge = pkce_pair()
    state = secrets.token_urlsafe(8)
    q = urllib.parse.urlencode({"client_id": client_id, "response_type": "code", "scope": "all", "redirect_uri": REDIRECT, "state": state,
                                "code_challenge": challenge, "code_challenge_method": "S256"})
    cookie_proc = [h for h in user.handlers if isinstance(h, urllib.request.HTTPCookieProcessor)][0]
    nr = urllib.request.build_opener(cookie_proc, NoRedirect)
    s, _, hdrs = call("GET", "/api/method/frappe.integrations.oauth2.authorize?" + q, opener=nr)
    loc = hdrs.get("Location", "") if hdrs else ""
    params = urllib.parse.parse_qs(urllib.parse.urlparse(loc).query)
    code = (params.get("code") or [None])[0]
    check("authorize returns a one-time code to the registered redirect", s in (301, 302, 303) and loc.startswith(REDIRECT) and bool(code), f"HTTP {s}")
    check("state value is echoed back unchanged", (params.get("state") or [None])[0] == state)

    s, b, _ = call("POST", "/api/method/frappe.integrations.oauth2.get_token", {
        "grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT, "client_id": client_id, "code_verifier": "wrong-" + verifier}, form=True)
    check("token exchange with a WRONG code_verifier is refused", s >= 400 and "access_token" not in b, f"HTTP {s}")

    # the code is single use: even the right verifier must fail after a failed attempt, so start a fresh round
    verifier, challenge = pkce_pair()
    q = urllib.parse.urlencode({"client_id": client_id, "response_type": "code", "scope": "all", "redirect_uri": REDIRECT, "state": state,
                                "code_challenge": challenge, "code_challenge_method": "S256"})
    s, _, hdrs = call("GET", "/api/method/frappe.integrations.oauth2.authorize?" + q, opener=nr)
    code = (urllib.parse.parse_qs(urllib.parse.urlparse(hdrs.get("Location", "")).query).get("code") or [None])[0]
    s, tok, _ = call("POST", "/api/method/frappe.integrations.oauth2.get_token", {
        "grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT, "client_id": client_id, "code_verifier": verifier}, form=True)
    check("token exchange with the correct code_verifier succeeds", s == 200 and bool(tok.get("access_token")), f"HTTP {s} keys={sorted(tok)[:5]}")
    access, refresh = tok.get("access_token"), tok.get("refresh_token")

    s, b, _ = call("GET", "/api/method/frappe.auth.get_logged_user", headers={"Authorization": f"Bearer {access}"})
    check("bearer token identifies the user", s == 200 and b.get("message") == USER, b.get("message"))
    s, b, _ = call("GET", "/api/resource/Customer?limit_page_length=2", headers={"Authorization": f"Bearer {access}"})
    check("bearer token may read Customers (role allows it)", s == 200, f"HTTP {s}")
    s, b, _ = call("GET", "/api/resource/GL%20Entry?limit_page_length=1", headers={"Authorization": f"Bearer {access}"})
    check("bearer token is still refused General Ledger entries (server-side permissions)", s in (401, 403), f"HTTP {s}")

    s, new, _ = call("POST", "/api/method/frappe.integrations.oauth2.get_token", {
        "grant_type": "refresh_token", "refresh_token": refresh, "client_id": client_id}, form=True)
    check("refresh token issues a new access token", s == 200 and bool(new.get("access_token")), f"HTTP {s}")

    s, _, _ = call("POST", "/api/method/frappe.integrations.oauth2.revoke_token", {"token": new.get("access_token") or access, "client_id": client_id}, form=True)
    s2, _, _ = call("GET", "/api/method/frappe.auth.get_logged_user", headers={"Authorization": f"Bearer {new.get('access_token') or access}"})
    check("revoked token no longer works", s2 in (401, 403), f"revoke HTTP {s}, then HTTP {s2}")

    n = sum(results)
    print(f"\n{n}/{len(results)} checks passed")
    sys.exit(0 if n == len(results) else 1)


if __name__ == "__main__":
    main()
