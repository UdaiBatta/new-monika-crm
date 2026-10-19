# Owner overview (Windows app) – what each figure means and its status

All figures are live queries against ERPNext/Frappe, limited by the signed-in user's permissions. A section the role cannot read says so and the rest still shows. Code: `packages/domain/src/owner.ts`, `apps/desktop/src/pages/Dashboard.tsx`.

| Figure | Definition | Period | Drill-down | Status |
|---|---|---|---|---|
| Invoiced sales | Submitted Sales Invoices (credit notes netted), net total, **excluding GST** | selected | Sales invoices | Implemented, tested live |
| Receivables outstanding / overdue / ageing / largest balances | Submitted invoices with an outstanding amount; overdue = due date before today | as of today | Sales invoices (outstanding / overdue) | Implemented, tested live |
| Orders to deliver | Submitted Sales Orders with status To Deliver (and Bill); value **incl. GST**; "not yet delivered" = value × (100 − % delivered) | as of today | Sales orders (open / late) | Implemented, tested live |
| Open quotations | Submitted quotations with status Open, value incl. GST | created in period | Quotations (open) | Implemented, tested live |
| Quotations by status | Counts and value per status | created in period | Quotations | Implemented, unit-tested |
| Pipeline | CRM deals not Won/Lost at expected value. Never added to sales | as of today | Opportunities | Implemented, tested live |
| Enquiries by status / source | CRM Leads | created in period | Enquiries | Implemented, tested live |
| Stock value, units, reserved, short items | Bin totals; "short" = projected quantity below zero | as of today | Products & stock | Implemented, tested live |
| Draft delivery notes | Delivery notes not yet submitted | as of today | Deliveries (draft) | Implemented, tested live |
| Collected from customers | Submitted Payment Entries of type Receive | selected | – | Implemented, unit-tested |
| Payables, open purchase orders | Purchase Invoice outstanding; open Purchase Orders | as of today | Purchase orders | Implemented, unit-tested (no purchase invoices exist yet) |
| Recent changes | Latest changes to each kind of record, with who and when. **Not** a full audit log (that needs administrator rights) | latest | – | Implemented, tested live |
| Team activity | Enquiries and quotations created per person, open deals per owner | selected | – | Implemented, tested live |

Not shown because the data or workflow does not exist yet: tasks, approvals, follow-ups due, panel and service jobs, supplier payments due, profit and loss. No profit figure is shown because cost accounting data is not set up.
