# Stage 1 Pilot Results (local backend, synthetic data)

Run 2026-10-19 on the laptop's dedicated WSL2 distro `monika-dev` (no Docker). Raw output of every run, including the failures that were fixed along the way, is in `raw.log` in this folder.

**Versions tested (pinned in `backend/apps.json`):** Frappe v16.52.0, ERPNext v16.51.1, Frappe CRM v1.88.0, India Compliance v16.10.1; MariaDB 11.8.9, Python 3.14.8, Node 24.22.0. **Not tested:** production-style serving (the development server was used), any client application.

Verdict scale: **PASS** all checks passed, **PARTIAL** safety held but behaviour has a gap that needs work, **FAIL**, **NOT TESTED**.

| | Scenario | Verdict | Checks | Evidence and findings |
|---|---|---|---|---|
| A | CRM: customer, contact, opportunity | **PASS** | 8/8 | `scn_ab_crm_sales.py`. Frappe CRM lead converted to a deal with organization and contact; re-running conversion with `Return Existing` created no second deal. |
| B | Sales: multi-line quote, revise, accept, sales order | **PASS** | 10/10 (second run) | 3-line quotation (total 73,900), revised by cancel-and-amend (74,600), converted to a submitted sales order with customer PO no.; customer auto-created from the CRM deal; quotation status Ordered. **First run FAILED** at the sales-order step: ERPNext's own switch `CRM Settings > enable_frappe_crm_data_synchronization` was off (separate from the Frappe CRM-side switch). |
| C | Inventory: receive serials, reserve units, dispatch, ledger | **PASS** | 17/17 | Units reserved by ERPNext (FIFO) and one explicitly chosen unit; an unrelated delivery note could not take reserved units; stock fell 5→3, 3→2, 20→8; ledger quantity equals count of active serials for all three items; warranty expiry set from delivery date; second dispatch of a delivered unit refused. |
| D | Purchasing: PO, receive, inventory updates | **PASS** | 6/6 | PO for 3 products received in full; a receipt with **no serial information** generated internal IDs from the item series (SYN-VFD-00001 ...), one unique Serial No per unit. |
| E | Accounting: invoice, partial payment, receivables, GL | **PASS** | 16/16 | Invoice 47,100 (returned VFD correctly not billed); partial payment 20,000; outstanding 27,100 and "Partly Paid"; receivable report agrees; every voucher balances; stock-in-hand account equals stock ledger value; cost of goods sold posted on delivery; back-dated posting into a closed period refused; payment cancel restores the receivable. First attempt used a setting that does not exist on stable v16 (the freeze date lives on the Company). |
| F | GST: India Compliance with synthetic details | **PASS** (21 checks) + **NOT TESTED** (e-invoice, e-way bill, GSTR filing) | 21/21 | CGST+SGST 9%+9% for Punjab→Punjab, IGST 18% for Punjab→Maharashtra; place of supply from the buyer address; separate Output Tax ledger accounts; wrong template for the supply type refused; GSTIN checksum, pincode-vs-state and 6-digit HSN rules enforced; unregistered buyer accepted; credit note reverses the tax; HSN summary report runs. **Default settings after install had the GST API and e-way bill switched ON (sandbox mode)**; they were turned off before any test. Nothing was sent to any government system. First run had no tax lines because a server-side client must call `set_missing_values` / `calculate_taxes_and_totals`. |
| G | Traceability: receipt → sale → return | **PASS** | 6/6 | One VFD traced: supplier receipt in, delivery out (customer and sales order reachable), customer return in to Returns warehouse (customer and warranty cleared). First check FAILED on my own query (reservation rows share a table); corrected. |
| H | Concurrency: simultaneous allocation and dispatch | **PARTIAL** | 8/8 safety checks | 8 simultaneous requests: same serial received 8× → exactly 1 succeeded; one unit on 8 delivery notes → exactly 1 dispatched, one ledger row; 8 reservation requests for 3 units → never more than 1 reserved, no unit held twice. **But the losers received HTTP 500 `QueryDeadlockError`**, not a clean business refusal, and in the reservation race only 1 of 3 available units was reserved (the others deadlocked). No double allocation, but clients must treat this as "not done, retry", and the backend needs retry-on-deadlock handling. |

## Other pilot findings (all verified by running)
1. **Quotation revision on stable v16.51.1 is cancel-and-amend** (`amended_from`, name suffix `-1`). The `revision_of` / `is_latest_revision` fields I cited in earlier research exist only on the development branch. Reports 02, 04, 08 and 12 need that correction.
2. **Stock Settings must be changed for the approved policy:** `enable_serial_and_batch_no_for_item` must be on (ERPNext refuses `has_serial_no` otherwise) and `allow_existing_serial_no` defaults to **1** ("allow existing serial to be received again"); it was set to 0 to enforce duplicate prevention.
3. **Receipts generate internal IDs natively** when the item has a serial series and no serials are supplied.
4. **WSL mirrored networking:** connecting to a *closed* local port times out (about 2 minutes) instead of being refused. Frappe's `bench build` opens its Redis cache connection, so Redis must be running first. Services also stop when the last `wsl.exe` process exits; `scripts/dev-up.ps1` starts the backend through WMI so it survives.
5. **Security posture:** the WSL VM's Hyper-V firewall default is **Block** inbound, so the dev server (bound to all addresses, Werkzeug debugger on) is not reachable from other devices. Phone testing will need an explicit firewall rule; none was created.
6. **Backup/restore proven** (`60-backup-restore-test.sh`): database and files backed up, a change made, restored, change gone, counts equal. Used once for real when the first India Compliance install attempt failed (WSL had shut down mid-install).
7. **API smoke test** (`api_smoke.py`): 10/10, covering anonymous refusal, wrong password, session login, API-key authentication, and a sales-role user refused General Ledger access by the server.

## Not done in this milestone
- OAuth 2 + PKCE exchange (API-key and session authentication were tested instead).
- Maker's-serial field, parent link for cut pieces, reels, packs, panels (unresolved operational decisions; not built).
- Any Windows, Android or iOS application.
- Production-style serving and load; GST API features; India Compliance e-invoice/e-way bill.
