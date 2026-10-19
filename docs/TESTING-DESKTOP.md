# How to test the Windows app (Sales and Inventory workspaces)

## Start
1. `scripts\dev-up.ps1` (backend), then `npm run desktop:dev` from `D:\new_monika_erp\platform`.
2. Test accounts and passwords are in `backend\dev-user.env` (git-ignored):
   - `owner.test@example.test` – manager roles for sales, stock, accounts and purchasing (sees everything below)
   - `sales.test@example.test` – Sales User
   - `stock.test@example.test` – Stock User (see the known gap below)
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

## Known gaps (not bugs in the app)
- **Stock User cannot create receipts/deliveries from orders**: ERPNext refuses because that role has no read access to the company address used by the mapping. Fixing it means granting the role Address read in ERPNext's Role Permission Manager – a permission decision for you. Use owner.test meanwhile.
- Concurrent dispatch of the same units can still return a server error (ISSUE-001).
- Bulk items (cable reels, packs) are counted by quantity only; their tracking policy is awaiting your decision.
- Two-factor sign-in remains untested (ISSUE-002).
