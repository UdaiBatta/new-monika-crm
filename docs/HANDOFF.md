# Monika Engineers platform – handoff for a new chat (2026-12-13)

## Staff usability and enquiry intake decisions

Design for 15–20 staff with mixed technical experience. Apply these acceptance checks to Windows, Android and iPhone as screens are developed.

- Give each step one obvious next action. Use everyday verbs, explain blocked actions, preserve drafts and confirm before discarding work or posting documents.
- Keep actions in one row with single-line labels. Move secondary actions into More on narrow screens. Keep the primary action visible.
- Keep labels, step order and outcomes consistent across devices. Use stacked record summaries in place of wide tables and a tab picker for overflow. No sideways scrolling or clipped controls.
- Group people on the same record with overlapping initials and a single gentle fade. Show who is editing and let staff expand the group for names and accounts. Keep conflict warnings visible. Respect reduced motion.
- Use shared components, colours and visible focus rings. Test touch, keyboard, light and dark themes, long names, phone text enlargement and Windows scaling at 125% and 150%.
- Aim for 16px body text and at least 14px labels at regular weight or heavier. Never shrink text to fit actions.
- Pair urgency with words and colour. Use red for overdue or blocked, amber for needs review, blue for in progress and green for complete. Explain what to do next.

Approved duplicate review for the shared inbox (pending integration). Match the request separately from the customer. Compare products, quantities, references and timing across numbers. Show the responsible employee and last actual response when available and permitted. Offer Open enquiry, Link message and Create separate enquiry. Keep source messages, prevent repeat imports by source message ID and never silently merge requests. A returning customer can have a new requirement. The existing server contact guard still needs adaptation.

Paste this file into the new chat, or tell the new chat: "Read D:\new_monika_erp\platform\docs\HANDOFF.md first."

## What the business wants (owner's words, summarised)
- **Tally** stays the main system for pricing, accounts and records.
- This platform is the **CRM and lead management** system for all staff:
  - a **lead planner / lead generation** tool;
  - the owner can **see what each staff member is doing** and how they work.
- An **application, not a website**: a Windows desktop app plus **iPhone and Android** apps, with a **cloud server** underneath, available all the time and with no office hardware.
- Integrations wanted:
  - **WhatsApp**;
  - **TradeIndia** inquiries (and possibly IndiaMART);
  - **email sorting**: quotation requests detected in the mailbox and turned into enquiries and quotations.
- Several people work on the same records. There must be no silent overwrites and no duplicate enquiries or requests.
- Paying a modest amount for proper hosting and tools is now acceptable (earlier rule was "no paid cloud").

## Architecture (built, running locally)
- **Backend:**
  - ERPNext v16.51.1, Frappe 16.52, Frappe CRM 1.88.0 and India Compliance 16.10.1.
  - Runs in the WSL distro `monika-dev`; bench is at `~/frappe-bench` and the site is `monika.localhost`.
  - The API is at http://127.0.0.1:8000.
  - MariaDB 11.8 on port 3307.
- **Custom Frappe app** `monika_erp`:
  - Source is in `platform/backend/apps/monika_erp`, symlinked into the bench and installed with `pip install -e`.
  - Installed by `backend/provision/80-install-monika-erp.sh`.
  - `api.py`: presence (who has a record open; heartbeats are kept in Redis for 40 s) and leave.
  - `duplicates.py`: a server-side duplicate guard, `open_requests`, and `insert_allowing_duplicate` (owner only).
  - `setup.py`: switches on change history (track_changes) for Quotation.
- **Monorepo** `D:\new_monika_erp\platform` (git, branch `main`):
  - `apps/desktop`: Windows app, Tauri 2 + React/TS. Run it with `npm run desktop:dev`.
  - `apps/mobile`: Expo SDK 57 app. It is prepared, has a sign-in layer and scan lookup, and is paused.
  - `packages/api-client`: Frappe client with session auth, PKCE and typed errors (`errors.ts` maps conflicts).
  - `packages/domain`: business functions: sales, purchasing, finance, people, collab, transactions, inventory.
  - `packages/design-tokens`.
- **Starting it:**
  - `scripts/dev-up.ps1` starts the backend; `scripts/dev-down.ps1` stops it.
  - Logs go to `backend/logs/bench.log`.
  - Port 8000 must be free. Another project of the owner's (`D:\archi-ai clone`, uvicorn) uses 8000 too.
- **Test users:**
  - `backend/dev-user.env` holds the users: sales.test (DEV), stock, owner.test (OWNER), purchase, finance.
  - Provisioned by `scripts/provision_dev_user.py`, which also creates the Role Profiles used as working groups (Sales, Store, Purchasing, Accounts and their management groups, Owner).
  - Frappe caps sessions per user. Many test logins sign the app out, so you have to sign in again.

## Built so far (git log, newest first)
- `0d153a6` **Server-side duplicate guard.**
  - The server refuses a second enquiry with the same email or phone (last 10 digits), a customer with the same GSTIN, email or phone, and a supplier with the same GSTIN.
  - It also refuses a purchase request with identical items, quantities and needed-by date raised within 24 h.
  - Creates are serialised with a MariaDB `GET_LOCK` per doctype, and the duplicate lookup uses a locking read.
  - The owner (System Manager) can override with "Create anyway (owner only)".
  - The purchase-request form lists open requests for the same items.
  - **MariaDB `innodb_snapshot_isolation=OFF`** (in `backend/provision/10-system.sh` and `/etc/mysql/mariadb.conf.d/99-monika.cnf`). With it on (the MariaDB 11.6+ default), simultaneous creates failed with error 1020 on `tabSeries`. Verified: 8 simultaneous creates now give 1 record and 7 controlled refusals.
- `aeca9e1` **Same-record safety.**
  - Stale saves are refused: the `modified` stamp is sent, and the server raises TimestampMismatchError, shown as a "conflict".
  - "Also open now: X (editing)" presence bar.
  - "X saved this after you opened it – Reload".
  - Recent changes panel.
  - Duplicate warnings while typing.
  - CRM → Possible duplicates page.
- `c344e0d` People and access: the owner adds staff, assigns working groups (Role Profiles), disables users and resets passwords. There are guards against locking yourself out.
- `e3ff72f` Purchasing and finance workspaces on ERPNext documents: material request → PO → receipt → supplier invoice → payment, plus ledger and reports.
- `0233d5a` Inventory: scan-first receiving and dispatch with serials, unit history.
- `d9ce8e0` Sales: quotation editor, cancel and amend, sales orders, interactions.
- `49514ad`, `f8810fd`: Windows shell with Chrome-like tabs, record pages, owner dashboard.
- Earlier commits: in-app username/password sign-in, the mobile sign-in layer, Tailscale for phone testing, and pilot tests (GST, concurrency, backup/restore).

**Tests (2026-12-13):**
- 25 live tests pass (`apps/desktop/src/live.test.ts`; needs `MONIKA_LIVE_URL=http://127.0.0.1:8000` plus `backend/dev-user.env` loaded).
- 18 UI tests pass (`app.test.tsx`).
- Domain package: 18 tests pass. API client: 48 tests pass.

## Open issues
- **ISSUE-001** (`docs/issues/ISSUE-001-…md`): simultaneous stock dispatch and reservation gave 500 deadlocks.
  - The new finding is that snapshot isolation is likely the cause.
  - **The stock races have not been re-run with the setting off.** Status: OPEN.
- **ISSUE-002**: authentication is not production-ready (two-factor untested and more). Status: OPEN.
- **Not production-ready yet.**

## Decisions waiting for the owner
1. **Focus:** since Tally is the master for accounts and stock, pause the ERPNext accounting and stock features and concentrate on the CRM? (This was asked last and is unanswered.)
2. **Hosting:** Frappe Cloud is recommended (managed updates, backups and restore, India region, our app installed from a private GitHub repo). The alternative is AWS Lightsail in Mumbai.
   - Any production MariaDB must have `innodb_snapshot_isolation=OFF`, or run MariaDB 10.6–11.4.
   - No Docker.
3. **Email sorting with an AI service:** this needs approval, because email text goes to the provider and costs a few rupees per email.
4. **WhatsApp:** use the official WhatsApp Business Platform (Meta directly, or a provider such as Interakt or AiSensy) and Frappe CRM's WhatsApp support. Do **not** use unofficial "WhatsApp MCP" or WhatsApp Web tools, because of ban risk and WhatsApp's terms.
5. **TradeIndia:** the owner needs a paid seller account API key. Confirm the API details against TradeIndia's documentation. Also: does the business use IndiaMART too?
6. **App store accounts:** Apple Developer (about US$99 a year) and Google Play (US$25 once) for the phone apps. Distribute privately to staff.
7. **Older decisions:**
   - Stock User address read permission.
   - Server-side supplier invoice number uniqueness (an Accounts Settings switch).
   - Bank accounts per mode of payment.
   - Whether buyers may receive goods.
   - Bulk-item (cable reel) tracking.
   - TDS/TCS and e-invoicing.

## Proposed plan (not started)
1. Cloud server, then the **lead planner** (pipeline New → Contacted → Quoted → Negotiating → Won/Lost with lost reasons; "My follow-ups today"; reminders; automatic lead assignment), then the **team activity dashboard** (per person: enquiries added, follow-ups done and overdue, quotations sent, response time; activity feed; work records only, no location or screen tracking).
2. **Phone app** (resume `apps/mobile`): my follow-ups, add enquiry with the duplicate check, call and WhatsApp buttons, visit log. Mobile needs HTTPS, which the cloud provides.
3. **Lead sources:**
   - TradeIndia inquiry import every 10–15 min. If the buyer already exists, attach the inquiry to the existing enquiry; do not refuse it.
   - Email sorting: the mailbox is connected; rules first, AI extraction optional. Matches appear under "Quotation requests" with one-click enquiry and quotation creation.
4. **WhatsApp** through the official API.
5. **Tally sync:** a small connector on the Tally PC (Tally's XML-over-HTTP interface, port 9000) pushes items, prices and balances hourly, so quotations use Tally prices. Writing orders back into Tally can come later.
6. **Updates and rollback:** pinned versions, git tags per release, a backup before every update, a staging copy, and the Tauri signed updater with files on GitHub Releases.

## Standing rules (from the owner, keep following)
- **Stack:**
  - No Django or FastAPI. No Docker.
  - No new major dependencies without approval.
  - Paid hosting is OK at small-business scale. Confirm specific spend and sign-ups with the owner, and never create accounts for them.
- **Do not touch:** `D:\MonikaERP` and the upstream reference repositories.
- **Sign-in and credentials:**
  - In-app login only; no system-browser login. No OAuth password grant. No OAuth page inside a WebView.
  - Never embed, persist or log passwords, tokens or secrets. No secrets or sensitive business data in localStorage.
  - HTTPS is required for credentials from physical phones.
- **Security and permissions:**
  - Never weaken CSRF, authentication or permission checks. Backend permission enforcement stays unchanged.
  - Changes that expand employee access need approval.
- **Data and compliance:**
  - Synthetic test records only. Never present fake data as real.
  - No accounting, inventory or tax policy without approval.
  - No e-invoice, e-way bill or government submission without explicit approval.
- **Working style:**
  - Don't restart or kill the owner's running sessions or programs without need. Ask first when it's another project's process.
  - Say clearly whether something was tested by API only or verified in the UI.

## Synthetic test records left on the dev backend
Nothing has been deleted:
- CRM leads named "Duplicate Check", "Concurrency Probe", "Same Instant …", "Guard …"
- material requests for SYN-PLC-40
- POs and draft quotations for Test Customer A
- the supplier "Never Created"
- disabled probe.* and employee.* @example.test users
