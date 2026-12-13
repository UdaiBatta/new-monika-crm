# How to test the Windows app (Sales, Inventory, Purchasing and Finance)

## Start
1. `scripts\dev-up.ps1` (backend), then `npm run desktop:dev` from `D:\new_monika_erp\platform`.
2. Test accounts and passwords are in `backend\dev-user.env` (git-ignored):
   - `owner.test@example.test` – manager roles for sales, stock, accounts and purchasing (sees everything below)
   - `sales.test@example.test` – Sales User
   - `stock.test@example.test` – Stock User (see the known gap below)
   - `purchase.test@example.test` – Purchase User
   - `finance.test@example.test` – Accounts User
   (New users are added by `scripts/provision-dev-user.sh`; existing users keep their passwords, so open sessions are not ended.)
3. To switch user: account menu at the bottom of the sidebar → Sign out.

## Shell (all users)
- Sidebar: collapse/expand with the panel button at the top; the choice is remembered. Ctrl/middle-click a sidebar entry opens it in a new tab.
- Tabs: records open in their own tab; opening the same record again re-uses its tab. Right-click a tab for Close / Close others / Close to the right; drag tabs to reorder; Ctrl+T new, Ctrl+W close, Ctrl+Tab next, Ctrl+K search.
- Settings (sidebar → Administration): light / dark theme.

## Sales (sign in as sales.test or owner.test)
1. Sales → **Sales overview**: drafts, open quotations (with expiry), enquiries, orders to deliver. Toggle *Mine* / *All I can see*.
2. **New quotation** (top right) → search a customer → choose contact/address → "Add product" search → set quantity (leave rate empty for the price list) → **Save draft** (Ctrl+S). Prices, GST (CGST+SGST in-state, IGST out-of-state) and totals now come from ERPNext.
3. Change a quantity → "Unsaved changes" appears; try closing the tab → you are asked to confirm.
4. **Submit** → status Open. The fields lock (a submitted quotation is final).
5. **Cancel** → **Amend** → a new draft named `…-1` opens, linked to the original (ERPNext's cancel-and-amend).
6. Submit the amendment → **Create sales order** → pick a promised date (and optional customer PO) → a draft order opens in a new tab → **Submit sales order**.
7. On the order: "From quotation" link, deliveries, invoices, fulfilment %. On the customer page: quotations, orders, invoices and **Interactions** (record a call; it is stored on the customer's ERPNext timeline).
8. Availability column on the quotation: available = in stock − reserved; red when the line needs more than is available. It is a guide, not a reservation.

## Inventory (sign in as owner.test)
1. Inventory → **Inventory overview**: items in stock, value, items short, purchase orders to receive, orders to dispatch with **Ready / Waiting for stock** (stock handed to orders in promised-date order), serial counts, latest stock movements.
2. **Receive** on a purchase order (or "Receive goods" on a purchase order record): in the scan box type/scan the item code, press Enter, then each unit's serial number + Enter. Quantity follows the serials. **Create draft receipt** → **Submit**. The serials become Active in the warehouse.
3. **Dispatch** on a sales order (or "Dispatch" on the order record): scan serial numbers (the app checks each one is in stock, in the right warehouse, on this order) or click the chips listing units in stock → **Create draft delivery note** → **Submit**. The serials become Delivered.
4. Open a serial (Inventory → Serialized units → click one): **History of this unit** shows every receipt and delivery it went through.
5. Products and stock → click an item: stock by warehouse (on hand, reserved, on order, projected) and the open orders needing it.

## Purchasing (sign in as purchase.test; receiving as owner.test)
1. Purchasing → **Purchasing overview**: open orders and value, awaiting receipt (overdue in red), incoming stock value (still to arrive, excl. GST), pending requirements, unpaid supplier invoices, shortages, recent receipts, drafts. Every tile opens the filtered list.
2. **New requirement** (or "Raise requirement" on a shortage) → needed-by date, items, quantities → **Save draft requirement** → on the requirement: **Submit**.
3. On the submitted requirement: pick a supplier → **Create draft purchase order** (ERPNext copies the lines and keeps the link). Nothing is ordered automatically.
4. Purchase order editor (also *New purchase order*): supplier, dates, **GST template** (use "Input GST In-state - MTC" with *Synthetic GST Supplier Punjab*), items, qty, rate (empty = ERPNext's buying price) → **Save draft** (Ctrl+S not wired here) → totals and CGST/SGST come from ERPNext → **Submit**. A supplier without GSTIN cannot carry GST: ERPNext refuses with its own message.
5. **Receive goods** → the same scan-first receiving screen as Inventory (serials mandatory). The Purchase User role may not be allowed to receive; sign in as owner.test for this step.
6. Supplier record (Purchasing → Suppliers → click one): contacts and addresses (add new ones), all its orders, receipts, invoices and payments, **New purchase order**, **Edit supplier**.
7. Cancel / Amend on a purchase order works like quotations (only while nothing was received or billed).

## Finance (sign in as finance.test, or owner.test)
1. Finance → **Finance overview**, choose the period: Invoiced, Collected, Receivable and Payable outstanding, Paid to suppliers, overdue invoices, GST per account (from the ledger), invoices by status, links to the reports. The note under the tiles explains each figure; none is profit, orders booked is not revenue.
2. Sales invoice: on a submitted delivery note or sales order → **Create invoice** (ERPNext copies lines, prices and GST) → the draft opens → **Submit**.
3. On the submitted invoice: **Record a payment received** → amount (part is fine), mode (Cash; for bank modes a reference/UTR is required) → **Create draft payment** → the payment opens → **Submit** → back on the invoice the outstanding amount and status (Partly Paid / Paid) are ERPNext's. Repeat for the balance.
4. **Accounting entries** on every submitted invoice, payment, receipt and delivery: the ledger rows ERPNext posted (debit = credit).
5. Supplier invoice: on a goods receipt (or purchase order) → **Supplier invoice** → supplier's invoice number and date → draft opens → **Submit** → **Record a payment to the supplier**. The same supplier invoice number twice is refused.
6. Finance → **Receivables report / Payables report / Trial balance**: ERPNext's own reports, read-only.
7. As sales.test the finance pages show "not available for your role" where ERPNext refuses (ledger, reports).

## People and access (owner.test only)
1. Administration → **People and access**: everyone who can sign in, their working groups, last sign-in, status.
2. **Add person** → name, work email, working groups (the roles they get are listed) → a strong first password is suggested → **Create account** → the password is shown once; hand it over in person. No email is sent.
3. **Change access** on a row → pick other groups → Save. Roles are exactly the union of the groups; removed groups lose their roles. It applies from their next click.
4. **Disable** signs the person out everywhere at once; **Enable** lets them back. **New password** sets and shows a new one once. You cannot disable yourself or remove your own full administration.
5. **Working groups**: click a group to change its roles (applies to everyone in it), or **New group**. Default groups: Sales, Sales management, Store, Store management, Purchasing, Purchasing management, Accounts, Accounts management, Owner (plus ERPNext's own Inventory, Manufacturing, Purchase).
6. Sign in as a person you created: the sidebar only shows what their groups may open; everything else is refused by ERPNext.

## Two people on the same record
1. Sign in as owner.test in the app and as another user (e.g. finance.test) in a second copy or another PC; open the same record (e.g. a sales invoice).
2. Under the title: **Also open now: Finance Test** (and "(editing)" while they have unsaved changes in an editor). It updates every 15 s; closing the tab removes you at once.
3. If someone saves the record after you opened it, a yellow notice says **who saved it and when**, with **Reload**.
4. If you save anyway from an outdated screen (quotation or purchase-order editor, supplier form), ERPNext refuses it: "Someone else saved this… Nothing of yours was saved – reload". Only the first save is kept; nothing is mixed.
5. **Recent changes** at the bottom of records: who changed which field, from what to what (ERPNext version history; switched on for quotations by monika_erp).
6. Enquiries → **New enquiry**: while typing, existing enquiries with the same email, phone (spacing ignored) or a similar organisation appear; creating one anyway needs a tick. Same for new suppliers (name, GSTIN).
7. CRM → **Possible duplicates**: enquiries sharing an email or phone, customers/suppliers sharing a GSTIN. Nothing is merged automatically.
8. **The server also refuses duplicates** (monika_erp `duplicates.py`), so the check holds when two people press Create in the same second or something other than the app writes: a second enquiry with the same email or phone, a customer with the same GSTIN/email/phone, a supplier with the same GSTIN, or a purchase request with exactly the same items, quantities and needed-by date raised in the last 24 h. The message names the existing record and who entered it. Similar names are only warned about, never refused. Editing an old record is never blocked by duplicates that already existed.
9. After a refusal, **Create anyway (owner only)** appears. Only an owner account (System Manager) can use it; the new record gets a comment saying who allowed it.
10. Purchasing → **New requirement**: when you add an item, open requests that already include it are listed (number, quantity, needed-by date, who raised it).

The server part is the project's own Frappe app `backend/apps/monika_erp` (installed with `backend/provision/80-install-monika-erp.sh`; restart the backend after installing).

## Decisions waiting for you
- **Who may create and edit suppliers?** It needs *Purchase Master Manager*. owner.test now has it (Owner group); give it to buyers by putting them in *Purchasing management* (People and access).
- **Stock User address read** (below) – same kind of decision.
- **Supplier invoice number uniqueness**: ERPNext's own check (Accounts Settings → "Check Supplier Invoice Number Uniqueness") is OFF. The app refuses duplicates itself, but only the server setting protects every path. Turning it on is an accounting setting for you/your accountant.
- **Mode of payment accounts**: "Wire Transfer", "Cheque" etc. have no bank account set; payments then use the company's default bank account. Set accounts per mode in ERPNext if that is wrong.
- **Purchase User and receiving**: whether buyers may also receive goods, or only the store.

## Known gaps (not bugs in the app)
- **Stock User cannot create receipts/deliveries from orders**: ERPNext refuses because that role has no read access to the company address used by the mapping. Fixing it means granting the role Address read in ERPNext's Role Permission Manager – a permission decision for you. Use owner.test meanwhile.
- **Database setting**: MariaDB 11.6+ (the dev box runs 11.8) has `innodb_snapshot_isolation` on by default, which makes simultaneous creates of the same kind of record fail while ERPNext numbers them. It is now OFF (`backend/provision/10-system.sh`, MariaDB 10.x behaviour). Any production server must use the same setting or MariaDB 10.6–11.4.
- Concurrent dispatch of the same units (ISSUE-001): the app now shows a clear "someone else changed the same stock – nothing was saved, reload" message instead of a server error, and never retries on its own. The server-side fix (retry/idempotency) is not built: receiving and dispatch are **not production-ready**.
- Sales and supplier invoices are created from orders/receipts/deliveries; their lines are not edited in the app (cancel and amend the source, or edit in ERPNext).
- Not verified by clicking through in the Windows app by me: purchasing and finance screens are covered by automated UI tests and live tests only (see the report).
- Bulk items (cable reels, packs) are counted by quantity only; their tracking policy is awaiting your decision.
- Two-factor sign-in remains untested (ISSUE-002).
## Staff guide and enquiry labels

For an existing local bench, back up the development site and run
`bench --site monika.localhost execute monika_erp.setup.enquiry_fields` from the bench before upgrading clients. New installs and migrations include these fields.

1. On first sign-in for this account and server on this device, choose English, हिन्दी or ਪੰਜਾਬੀ. Later dismisses the guide. Guide on the top bar starts it again.
2. Select Quick tour or a specific section. Click the highlighted sidebar link or Open. The guide stays visible and follows the controls inside that section. Next on a sidebar step skips that module. Try Quotations → Open → Next → Next → Open to see customer search, product search and Save draft without creating a document. Change language while touring. Closing and reopening restarts the guide.
3. In CRM → Enquiries open a synthetic lead. Choose Business enquiry and PO received - delivery pending. Tick On hold. A reason and review date are required in the desktop form. Save labels.
4. Return to the list and filter by On hold or Review due. Remove the hold and save again. Check the original stage remains. Use Recent changes to see prior edits.

Labels are manual. They do not create a PO, change CRM conversion status, send messages or confirm delivery. The active hold reason and date clear on resume. Use a synthetic Sales account for the focused live test named “tracks a synthetic enquiry”.
