"""Shared helpers for the pilot scenarios. Run via `bench --site monika.localhost execute <module>.run`
with PYTHONPATH pointing at this folder (see pilot/run_scenario.sh). SYNTHETIC data only."""
import traceback

import frappe

COMPANY = "Monika Test Co"
RESULTS = []


def rec(scenario, check, ok, detail=""):
    """Record one check. PASS/FAIL are judged by the check itself, never by 'no exception'."""
    RESULTS.append((scenario, check, bool(ok)))
    print(f"RESULT|{scenario}|{'PASS' if ok else 'FAIL'}|{check}|{str(detail)[:200]}")


def attempt(scenario, check, fn):
    """Run fn(); record PASS if it returns truthy, FAIL with the error otherwise. Returns fn's value or None."""
    try:
        value = fn()
        rec(scenario, check, bool(value), "" if value is True else value)
        return value
    except Exception as exc:  # noqa: BLE001 - a pilot must report every failure, not stop
        rec(scenario, check, False, f"{type(exc).__name__}: {str(exc)[:160]}")
        return None


def expect_error(scenario, check, fn):
    """PASS only if fn() is refused by the server (any exception)."""
    try:
        fn()
        rec(scenario, check, False, "was accepted but should have been refused")
        return False
    except Exception as exc:  # noqa: BLE001
        rec(scenario, check, True, f"refused: {type(exc).__name__}: {str(exc)[:100]}")
        return True


def summary(scenario):
    mine = [r for r in RESULTS if r[0] == scenario]
    passed = sum(1 for r in mine if r[2])
    print(f"SUMMARY|{scenario}|{passed}/{len(mine)} checks passed")


def fail_trace():
    print("TRACE|" + traceback.format_exc().replace("\n", " | ")[:600])
