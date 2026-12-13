# ISSUE-001: Simultaneous inventory requests return HTTP 500 deadlocks

**Status:** OPEN. **Severity:** blocks marking any reservation or dispatch workflow production-ready. **Does not block** the desktop shell or read-only CRM views.
**Found:** 2026-10-19, pilot scenario H (`pilot/concurrency_test.py`, `pilot/results/raw.log`). **Verdict at the time:** PARTIAL.

## What happens
Eight simultaneous requests against the same record, on the Frappe development server:

| Race | Safety (must hold) | Observed behaviour of the losers |
|---|---|---|
| Same serial received 8× | Exactly 1 receipt succeeded, 1 Serial No exists | 7× HTTP 500 `QueryDeadlockError` |
| One unit on 8 delivery notes | Exactly 1 dispatch, 1 outward ledger row, unit Delivered once | 7× HTTP 500 `QueryDeadlockError` |
| 8 reservation requests, 3 units free | Never more than the units available; no unit reserved twice | 7× HTTP 500; only 1 of 3 free units was reserved |

**No duplicate allocation, no inconsistent ledger was observed.** The defects are (a) an unhandled HTTP 500 instead of a controlled response, and (b) under contention requests that could legitimately have succeeded (units 2 and 3) were also lost.

## Required before any reservation/dispatch workflow is production-ready
1. **Diagnose the deadlock:** capture `SHOW ENGINE INNODB STATUS` during the race; identify which rows are locked in which order (candidates: `tabSerial No`, `tabBin`, `tabStock Reservation Entry`, `tabSerial and Batch Bundle`, `tabStock Ledger Entry`). Record the lock order.
2. **Decide the response policy per operation:**
   - Operations that are *idempotent or not yet committed* (a deadlock rolls the whole transaction back): bounded retry with jitter (for example 3 attempts) inside the server method is acceptable.
   - Operations the client may repeat (receive, reserve, dispatch) must carry an **idempotency key** (Frappe has none natively); a replay with the same key returns the original result, never a second movement.
   - Never blindly replay a non-idempotent call from the client.
   - If retries are exhausted, return a **controlled error** (for example HTTP 409 with a stable error code `CONFLICT_RETRY`), not HTTP 500.
3. **Tests that must exist and pass:**
   - Regression: the three races above, asserting the safety rows, **no HTTP 500**, and that 3 free units yield 3 reservations when 3 distinct requests compete for distinct units.
   - Ledger integrity after each race: count of active serials equals ledger quantity; no unit in two reservations.
   - Retry exhaustion returns the controlled error and leaves no partial documents.
   - Same idempotency key twice returns one movement.
4. **Test on the production-style server** (gunicorn workers), not only the development server.

## Client-side gate (2026-10-20)
The shared API client maps `QueryDeadlockError` / `TimestampMismatchError` to a `conflict` error with the message "Someone else changed the same stock at the same moment. Nothing was saved – reload and try again." It never replays the request. This makes the failure understandable; it does **not** fix the lost-but-valid requests or add idempotency. Status stays OPEN.

## Finding (2026-12-13): MariaDB snapshot isolation
Eight simultaneous enquiry creates failed the same way (7× `QueryDeadlockError`, MariaDB error 1020 "Record has changed since last read in table 'tabSeries'"). Cause: MariaDB 11.6+ defaults `innodb_snapshot_isolation=ON`; Frappe's naming series and stock code assume the MariaDB 10.x behaviour (wait for the row lock). With the setting OFF (now in `backend/provision/10-system.sh`) the 8 creates gave exactly 1 record and 7 controlled refusals. **The three stock races above have not been re-run with the setting OFF yet**; they may now behave differently. Status stays OPEN until they are re-run.

## Where the fix will live
The custom Frappe app `monika_erp` (to be created): thin whitelisted methods around receive/reserve/dispatch, with idempotency table and bounded retry. The desktop and mobile clients treat any non-2xx response on these calls as "not done" and show the controlled error.

## Out of scope here
Throughput tuning, and any change to ERPNext upstream code.
