"""Scenario H: do simultaneous inventory transactions ever allocate or dispatch the same unit twice?

Runs from Windows against the REST API (like the real clients will), with many threads firing at once.
Needs the backend running and MONIKA_ADMIN_PASSWORD in the environment. Standard library only. Synthetic data.
Note: the development server is a single threaded process; production (gunicorn workers) is not covered.
"""
import concurrent.futures as cf
import http.cookiejar
import json
import os
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")
WH = "Stores - MTC"
COMPANY = "Monika Test Co"
THREADS = 8
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(f"RESULT|H|{'PASS' if ok else 'FAIL'}|{name}|{detail}")


def call(method, path, data=None, opener=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(data).encode() if data is not None else None, method=method)
    req.add_header("Content-Type", "application/json")
    try:
        with (opener or urllib.request.build_opener()).open(req, timeout=120) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except ValueError:
            return e.code, {}


def session():
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    s, _ = call("POST", "/api/method/login", {"usr": "Administrator", "pwd": os.environ["MONIKA_ADMIN_PASSWORD"]}, op)
    assert s == 200, "login failed"
    return op


def reasons(outcome):
    """Distinct refusal messages (HTTP status + first server message), to see WHY requests were refused."""
    seen = {}
    for status, body in outcome:
        if status == 200:
            continue
        msg = ""
        try:
            msg = json.loads(json.loads(body.get("_server_messages", "[]"))[0]).get("message", "")
        except Exception:  # noqa: BLE001
            msg = str(body.get("exc_type") or body.get("exception") or "")
        key = f"HTTP {status}: {msg[:90]}"
        seen[key] = seen.get(key, 0) + 1
    return "; ".join(f"{n}x {k}" for k, n in seen.items())


def race(fn, n=THREADS):
    """Run fn(i) in n threads released together; return the list of (status, body)."""
    gate = threading.Barrier(n)

    def worker(i):
        gate.wait()
        return fn(i)

    with cf.ThreadPoolExecutor(max_workers=n) as pool:
        return list(pool.map(worker, range(n)))


def get(op, doctype, name):
    return call("GET", f"/api/resource/{urllib.parse.quote(doctype)}/{urllib.parse.quote(name)}", opener=op)[1].get("data", {})


def count(op, doctype, filters):
    _, b = call("GET", f"/api/method/frappe.client.get_count?doctype={urllib.parse.quote(doctype)}&filters={urllib.parse.quote(json.dumps(filters))}", opener=op)
    return b.get("message")


def receipt_draft(op, item, serial, rate=300):
    s, b = call("POST", "/api/resource/Stock%20Entry", {
        "stock_entry_type": "Material Receipt", "purpose": "Material Receipt", "company": COMPANY, "to_warehouse": WH,
        "items": [{"item_code": item, "t_warehouse": WH, "qty": 1, "basic_rate": rate, "use_serial_batch_fields": 1, "serial_no": serial}]}, op)
    assert s in (200, 201), (s, b)
    return b["data"]["name"]


def submit(op, doctype, name):
    return call("PUT", f"/api/resource/{urllib.parse.quote(doctype)}/{urllib.parse.quote(name)}", {"docstatus": 1}, op)


def main():
    admin = session()
    tag = str(os.getpid())

    # ---- H1: the same serial number received by 8 users at the same moment ----
    serial = f"SYN-RACE-{tag}-A"
    drafts = [receipt_draft(admin, "SYN-MCB-2P20", serial) for _ in range(THREADS)]
    ops = [session() for _ in range(THREADS)]
    outcome = race(lambda i: submit(ops[i], "Stock Entry", drafts[i]))
    ok = [o for o in outcome if o[0] == 200]
    check("H1 same serial received 8x at once: exactly one receipt succeeds", len(ok) == 1, f"succeeded={len(ok)} refused={THREADS - len(ok)} | {reasons(outcome)}")
    check("H1 exactly one Serial No record exists", count(admin, "Serial No", [["serial_no", "=", serial]]) == 1)
    sn = get(admin, "Serial No", serial)
    check("H1 the unit is Active in Stores", sn.get("status") == "Active" and sn.get("warehouse") == WH, f"{sn.get('status')} {sn.get('warehouse')}")

    # ---- H2: one unit dispatched on 8 delivery notes at the same moment ----
    dn_names = []
    for _ in range(THREADS):
        s, b = call("POST", "/api/resource/Delivery%20Note", {
            "customer": "Test Customer B Industries", "company": COMPANY, "set_warehouse": WH,
            "items": [{"item_code": "SYN-MCB-2P20", "qty": 1, "rate": 470, "warehouse": WH, "use_serial_batch_fields": 1, "serial_no": serial}]}, admin)
        assert s in (200, 201), (s, str(b)[:200])
        dn_names.append(b["data"]["name"])
    outcome = race(lambda i: submit(ops[i], "Delivery Note", dn_names[i]))
    ok = [o for o in outcome if o[0] == 200]
    check("H2 one unit on 8 delivery notes at once: exactly one dispatch succeeds", len(ok) == 1, f"succeeded={len(ok)} | {reasons(outcome)}")
    sn = get(admin, "Serial No", serial)
    check("H2 the unit is Delivered exactly once", sn.get("status") == "Delivered", sn.get("status"))
    _, led = call("GET", "/api/resource/Stock%20Ledger%20Entry?fields=" + urllib.parse.quote('["name","actual_qty"]') + "&filters=" +
                  urllib.parse.quote(json.dumps([["serial_and_batch_bundle", "is", "set"], ["is_cancelled", "=", 0], ["item_code", "=", "SYN-MCB-2P20"], ["voucher_type", "=", "Delivery Note"], ["voucher_no", "in", dn_names]])), opener=admin)
    outs = [r for r in led.get("data", []) if r["actual_qty"] < 0]
    check("H2 the stock ledger holds exactly one outward movement for the unit", len(outs) == 1, f"outward rows={len(outs)}")

    # ---- H3: more reservations requested than units exist ----
    _, b = call("GET", "/api/resource/Serial%20No?fields=" + urllib.parse.quote('["name"]') + "&filters=" +
                urllib.parse.quote(json.dumps([["item_code", "=", "SYN-VFD-7K5"], ["status", "=", "Active"], ["warehouse", "=", WH]])), opener=admin)
    units = [r["name"] for r in b.get("data", [])]
    so_names = []
    for _ in range(THREADS):
        s, b = call("POST", "/api/resource/Sales%20Order", {
            "customer": "Test Customer C Works", "company": COMPANY, "delivery_date": "2026-12-31",
            "items": [{"item_code": "SYN-VFD-7K5", "qty": 1, "rate": 27500, "warehouse": WH, "delivery_date": "2026-12-31", "reserve_stock": 1}]}, admin)
        assert s in (200, 201), (s, str(b)[:200])
        so_names.append(b["data"]["name"])
        assert submit(admin, "Sales Order", b["data"]["name"])[0] == 200
    outcome = race(lambda i: call("POST", "/api/method/run_doc_method", {"dt": "Sales Order", "dn": so_names[i], "method": "create_stock_reservation_entries", "args": {"notify": False}}, ops[i]))
    ok3 = [o for o in outcome if o[0] == 200]
    print(f"INFO|H3 requests accepted={len(ok3)} of {THREADS} | {reasons(outcome)}")
    _, b = call("GET", "/api/resource/Stock%20Reservation%20Entry?fields=" + urllib.parse.quote('["name","reserved_qty","voucher_no"]') + "&limit_page_length=100&filters=" +
                urllib.parse.quote(json.dumps([["voucher_no", "in", so_names], ["docstatus", "=", 1]])), opener=admin)
    held = b.get("data", [])
    total = sum(r["reserved_qty"] for r in held)
    check("H3 reservations never exceed the units in stock", total <= len(units), f"units={len(units)} reserved={total} orders={len(held)}")
    names = [r["name"] for r in held]
    serial_rows = []
    for n in names:
        sre = get(admin, "Stock Reservation Entry", n)
        serial_rows += [e.get("serial_no") for e in sre.get("sb_entries", [])]
    check("H3 no unit is reserved by two orders", len(serial_rows) == len(set(serial_rows)), f"reserved serials={sorted(serial_rows)}")

    passed = sum(1 for r in results if r)
    print(f"SUMMARY|H|{passed}/{len(results)} checks passed")
    sys.exit(0 if passed == len(results) else 1)


if __name__ == "__main__":
    main()
