"""Scenario A (CRM) and B (Sales): lead -> deal -> multi-line quotation -> revision -> accept -> sales order."""
import frappe
from frappe.utils import add_days, nowdate

from common import COMPANY, attempt, rec, summary


def run():
    # ---------- A. CRM ----------
    # ERPNext <-> Frappe CRM link on the same site (adds Quotation.crm_deal, product sync, customer creation).
    # ERPNext has its own switch too; without it the Sales Order step is refused with
    # "Frappe CRM data synchronization is not enabled on ERPNext" (found in the first pilot run).
    erp_crm = frappe.get_single("CRM Settings")
    erp_crm.enable_frappe_crm_data_synchronization = 1
    erp_crm.save(ignore_permissions=True)
    s = frappe.get_single("ERPNext CRM Settings")
    s.enabled = 1
    s.save(ignore_permissions=True)
    frappe.db.commit()
    rec("A", "ERPNext CRM Settings enabled on the same site", frappe.get_single("ERPNext CRM Settings").enabled == 1)

    lead = frappe.get_doc({
        "doctype": "CRM Lead", "first_name": "Synthetic", "last_name": "Buyer",
        "email": "buyer@example.test", "mobile_no": "+910000000001",
        "organization": "Synthetic Industries Pvt Ltd", "status": "New",
    }).insert(ignore_permissions=True)
    rec("A", "synthetic CRM lead created", bool(lead.name), lead.name)

    from crm.fcrm.doctype.crm_lead.crm_lead import convert_to_deal

    deal_name = attempt("A", "lead converts to a deal", lambda: convert_to_deal(lead.name))
    deal_name = getattr(deal_name, "name", deal_name)
    org_ok = frappe.db.exists("CRM Organization", "Synthetic Industries Pvt Ltd")
    rec("A", "organization record created by conversion", bool(org_ok))
    contact_ok = frappe.db.exists("Contact", {"email_id": "buyer@example.test"}) or frappe.db.exists(
        "Contact Email", {"email_id": "buyer@example.test"})
    rec("A", "contact record created by conversion", bool(contact_ok))

    again = attempt("A", "re-running conversion with 'Return Existing' does not create a second deal",
                    lambda: convert_to_deal(lead.name, if_converted="Return Existing"))
    again = getattr(again, "name", again)
    deals = frappe.db.count("CRM Deal", {"lead": lead.name})
    rec("A", "exactly one deal exists for the lead", deals == 1 and again == deal_name, f"deals={deals}")

    attempt("A", "deal status can be moved along the pipeline", lambda: _set_deal_status(deal_name, "Qualification"))
    summary("A")

    # ---------- B. Sales ----------
    qtn = None

    def make_quote():
        d = frappe.get_doc({
            "doctype": "Quotation", "quotation_to": "CRM Deal", "party_name": deal_name,
            "company": COMPANY, "transaction_date": nowdate(), "valid_till": add_days(nowdate(), 30),
            "order_type": "Sales", "crm_deal": deal_name,
            "items": [
                {"item_code": "SYN-VFD-7K5", "qty": 2, "rate": 27500},
                {"item_code": "SYN-PLC-40", "qty": 1, "rate": 14200},
                {"item_code": "SYN-MCB-2P20", "qty": 10, "rate": 470},
            ],
        }).insert(ignore_permissions=True)
        d.submit()
        return d

    qtn = attempt("B", "multi-line quotation (3 products) created and submitted", make_quote)
    if qtn:
        rec("B", "quotation total = 2x27500 + 14200 + 10x470 = 73,900 (before tax)", abs(qtn.total - 73900) < 0.01, qtn.total)
        rec("B", "quotation is addressed to the CRM deal", qtn.quotation_to == "CRM Deal" and qtn.party_name == deal_name)

        # Revision in stable ERPNext v16 is cancel + amend (the revision_of fields exist only on develop).
        def revise():
            qtn.reload()
            qtn.cancel()
            new = frappe.copy_doc(qtn)
            new.amended_from = qtn.name
            new.docstatus = 0
            for row in new.items:
                if row.item_code == "SYN-MCB-2P20":
                    row.qty, row.rate = 12, 450
            new.insert(ignore_permissions=True)
            new.submit()
            return new

        rev = attempt("B", "quotation revised by cancel and amend", revise)
        if rev:
            rec("B", "revised quotation keeps the lineage (amended_from) and a new total", rev.amended_from == qtn.name and abs(rev.total - (55000 + 14200 + 12 * 450)) < 0.01,
                f"{rev.name} total={rev.total}")
            rec("B", "original revision is Cancelled and not orderable", frappe.db.get_value("Quotation", qtn.name, "docstatus") == 2)

            from erpnext.selling.doctype.quotation.quotation import make_sales_order

            def to_so():
                so = make_sales_order(rev.name)
                so.delivery_date = add_days(nowdate(), 14)
                so.po_no, so.po_date = "SYN-PO-0001", nowdate()
                for r in so.items:
                    r.delivery_date = so.delivery_date
                    r.warehouse = "Stores - MTC"
                so.insert(ignore_permissions=True)
                so.submit()
                return so

            so = attempt("B", "accepted quotation converts to a submitted sales order (customer PO no recorded)", to_so)
            if so:
                rec("B", "sales order lines and total carried over from the revision", len(so.items) == 3 and abs(so.total - rev.total) < 0.01, f"{so.name} {so.total}")
                rec("B", "customer was created from the CRM deal automatically", bool(so.customer) and frappe.db.exists("Customer", so.customer), so.customer)
                rec("B", "quotation moved to Ordered", frappe.db.get_value("Quotation", rev.name, "status") == "Ordered",
                    frappe.db.get_value("Quotation", rev.name, "status"))
    frappe.db.commit()
    summary("B")


def _set_deal_status(deal_name, status):
    d = frappe.get_doc("CRM Deal", deal_name)
    d.status = status
    d.save(ignore_permissions=True)
    return frappe.db.get_value("CRM Deal", deal_name, "status") == status
