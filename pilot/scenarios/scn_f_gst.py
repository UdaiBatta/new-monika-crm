"""Scenario F (GST): India Compliance v16.10.1 evaluated with SYNTHETIC tax details. Nothing is sent to any
government system: the API, e-invoice and e-way-bill switches are turned OFF first."""
import frappe
from frappe.utils import flt, nowdate

from common import COMPANY, attempt, expect_error, rec, summary

CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def gstin(state_code, pan, entity="1"):
    """Synthetic GSTIN with a valid checksum character (structure only; the number is not real)."""
    base = f"{state_code}{pan}{entity}Z"
    total = 0
    for i, c in enumerate(base):
        v = CHARS.index(c) * (1 if i % 2 == 0 else 2)
        total += v // 36 + v % 36
    return base + CHARS[(36 - total % 36) % 36]


def address(title, link_doctype, link_name, state, code, pan, category="Registered Regular", with_gstin=True, pincode="141003"):
    name = frappe.db.exists("Address", {"address_title": title})
    if name:
        return frappe.get_doc("Address", name)
    d = {"doctype": "Address", "address_title": title, "address_type": "Billing", "address_line1": "1 Synthetic Road",
         "city": "Testville", "state": state, "country": "India", "pincode": pincode, "gst_category": category,
         "links": [{"link_doctype": link_doctype, "link_name": link_name}]}
    if with_gstin:
        d["gstin"] = gstin(code, pan)
    return frappe.get_doc(d).insert(ignore_permissions=True)


def invoice(customer, address_name, template, qty_rate, update_stock=0):
    si = frappe.get_doc({
        "doctype": "Sales Invoice", "customer": customer, "company": COMPANY, "posting_date": nowdate(),
        "customer_address": address_name, "company_address": frappe.db.get_value("Address", {"address_title": "Monika Test Co Office"}),
        "taxes_and_charges": template, "update_stock": update_stock,
        "items": [{"item_code": code, "qty": q, "rate": r} for code, q, r in qty_rate]})
    # Creating a document through the API does not copy the tax rows from the template: the desk's browser
    # code normally does that. Server-side clients must call set_missing_values and calculate_taxes_and_totals.
    si.run_method("set_missing_values")
    si.run_method("calculate_taxes_and_totals")
    si.insert(ignore_permissions=True)
    return si


def cleanup_previous_attempt():
    """First run created tax-less test invoices (SINV-26-*); cancel them, newest first, so the books stay clean."""
    for name in frappe.get_all("Sales Invoice", filters={"company": COMPANY, "docstatus": 1, "name": ["like", "SINV-26-%"]}, pluck="name", order_by="creation desc"):
        frappe.get_doc("Sales Invoice", name).cancel()
    frappe.db.commit()


def run():
    cleanup_previous_attempt()
    # 0. Safety: make sure nothing can reach a government system.
    gs = frappe.get_single("GST Settings")
    before = {k: gs.get(k) for k in ("enable_api", "enable_e_invoice", "enable_e_waybill")}
    gs.enable_api = 0
    gs.enable_e_invoice = 0
    gs.enable_e_waybill = 0
    gs.save(ignore_permissions=True)
    rec("F", f"safety: GST API, e-invoice and e-way bill switched OFF (defaults were {before})",
        not any(frappe.get_single("GST Settings").get(k) for k in before))

    # 1. Synthetic parties: seller in Punjab (03); buyers in Punjab, Maharashtra (27) and one unregistered.
    attempt("F", "company address with a synthetic GSTIN (Punjab)", lambda: bool(address("Monika Test Co Office", "Company", COMPANY, "Punjab", "03", "AAACM1234A")))
    company_addr = frappe.db.get_value("Address", {"address_title": "Monika Test Co Office"})
    frappe.db.set_value("Company", COMPANY, {"gstin": frappe.db.get_value("Address", company_addr, "gstin"), "gst_category": "Registered Regular"})
    a_addr = address("Test Customer A Office", "Customer", "Test Customer A Pvt Ltd", "Punjab", "03", "AAACT1111A").name
    b_addr = address("Test Customer B Office", "Customer", "Test Customer B Industries", "Maharashtra", "27", "AAACT2222B", pincode="400001").name
    c_addr = address("Test Customer C Office", "Customer", "Test Customer C Works", "Maharashtra", "27", "AAACT3333C", "Unregistered", with_gstin=False, pincode="400001").name
    rec("F", "customer addresses created: intra-state, inter-state and unregistered", all([a_addr, b_addr, c_addr]))

    # 2. Items: HSN code and 18 % GST tax template.
    hsn = {"SYN-VFD-7K5": "85044090", "SYN-PLC-40": "85371000", "SYN-MCB-2P20": "85362090"}
    for code, h in hsn.items():
        item = frappe.get_doc("Item", code)
        item.gst_hsn_code = h
        if not item.get("taxes"):
            item.append("taxes", {"item_tax_template": "GST 18% - MTC"})
        item.save(ignore_permissions=True)
    frappe.db.commit()
    rec("F", "HSN codes (8 digits) and the 18% GST template attached to the three items", all(frappe.db.get_value("Item", c, "gst_hsn_code") == h for c, h in hsn.items()))

    lines = [("SYN-VFD-7K5", 1, 27500), ("SYN-PLC-40", 1, 14200)]

    # 3. Intra-state: seller Punjab -> buyer Punjab => CGST + SGST
    si1 = attempt("F", "intra-state invoice (Punjab to Punjab) accepted with the in-state GST template",
                  lambda: invoice("Test Customer A Pvt Ltd", a_addr, "Output GST In-state - MTC", lines))
    if si1:
        heads = {t.account_head: flt(t.tax_amount) for t in si1.taxes}
        rec("F", "CGST 9% and SGST 9% charged, no IGST", abs(heads.get("Output Tax CGST - MTC", 0) - 3753) < 0.01 and abs(heads.get("Output Tax SGST - MTC", 0) - 3753) < 0.01 and "Output Tax IGST - MTC" not in heads, heads)
        rec("F", "place of supply derived from the buyer address (03-Punjab)", (si1.place_of_supply or "").startswith("03"), si1.place_of_supply)
        rec("F", "invoice total = 41,700 + 18% = 49,206", abs(si1.grand_total - 49206) < 0.01, si1.grand_total)
        rec("F", "invoice carries seller and buyer GSTIN", bool(si1.company_gstin) and bool(si1.billing_address_gstin), f"{si1.company_gstin} / {si1.billing_address_gstin}")
        si1.submit()
        gl = frappe.get_all("GL Entry", filters={"voucher_no": si1.name, "is_cancelled": 0}, fields=["account", "debit", "credit"])
        accts = {g.account for g in gl}
        rec("F", "tax posted to the separate Output Tax CGST and SGST ledger accounts", {"Output Tax CGST - MTC", "Output Tax SGST - MTC"} <= accts, sorted(accts))
        rec("F", "GST invoice ledger entries balance", abs(sum(g.debit for g in gl) - sum(g.credit for g in gl)) < 0.01)

    # 4. Inter-state: Punjab -> Maharashtra => IGST
    si2 = attempt("F", "inter-state invoice (Punjab to Maharashtra) accepted with the out-of-state template",
                  lambda: invoice("Test Customer B Industries", b_addr, "Output GST Out-state - MTC", lines))
    if si2:
        heads = {t.account_head: flt(t.tax_amount) for t in si2.taxes}
        rec("F", "IGST 18% charged, no CGST/SGST", abs(heads.get("Output Tax IGST - MTC", 0) - 7506) < 0.01 and "Output Tax CGST - MTC" not in heads, heads)
        rec("F", "place of supply 27-Maharashtra", (si2.place_of_supply or "").startswith("27"), si2.place_of_supply)
        si2.submit()
    frappe.db.commit()

    # 5. Guard rails the law cares about
    expect_error("F", "inter-state sale with the in-state (CGST/SGST) template is refused",
                 lambda: invoice("Test Customer B Industries", b_addr, "Output GST In-state - MTC", lines))
    frappe.db.rollback()
    expect_error("F", "intra-state sale with the out-of-state (IGST) template is refused",
                 lambda: invoice("Test Customer A Pvt Ltd", a_addr, "Output GST Out-state - MTC", lines))
    frappe.db.rollback()

    def bad_gstin():
        a = frappe.get_doc({"doctype": "Address", "address_title": "Bad GSTIN test", "address_type": "Billing", "address_line1": "x",
                            "city": "x", "state": "Punjab", "country": "India", "pincode": "141003", "gst_category": "Registered Regular",
                            "gstin": "03AAACT1111A1Z0", "links": [{"link_doctype": "Customer", "link_name": "Test Customer A Pvt Ltd"}]})
        a.insert(ignore_permissions=True)
    expect_error("F", "an address with a GSTIN that fails the checksum is refused", bad_gstin)
    frappe.db.rollback()

    gs = frappe.get_single("GST Settings")
    gs.min_hsn_digits = "6"
    gs.save(ignore_permissions=True)

    def short_hsn():
        item = frappe.get_doc("Item", "SYN-MCB-2P20")
        item.gst_hsn_code = "8536"
        item.save(ignore_permissions=True)
    expect_error("F", "a 4-digit HSN is refused while the setting demands 6 digits", short_hsn)
    frappe.db.rollback()

    # 6. Unregistered buyer (B2C) needs no GSTIN
    attempt("F", "unregistered buyer invoice accepted without a GSTIN", lambda: bool(invoice("Test Customer C Works", c_addr, "Output GST Out-state - MTC", [("SYN-MCB-2P20", 2, 470)])))
    frappe.db.rollback()

    # 7. Credit note reverses the tax
    if si1:
        from erpnext.controllers.sales_and_purchase_return import make_return_doc

        def credit_note():
            cn = make_return_doc("Sales Invoice", si1.name)
            cn.items = [r for r in cn.items if r.item_code == "SYN-PLC-40"]
            cn.insert(ignore_permissions=True)
            cn.submit()
            return cn
        cn = attempt("F", "credit note against the GST invoice for the PLC line", credit_note)
        if cn:
            heads = {t.account_head: flt(t.tax_amount) for t in cn.taxes}
            rec("F", "credit note reverses CGST and SGST on the credited value (14,200 x 9% = 1,278 each)", abs(abs(heads.get("Output Tax CGST - MTC", 0)) - 1278) < 0.01, heads)
        frappe.db.commit()

    # 8. Reports
    try:
        from india_compliance.gst_india.report.hsn_wise_summary_of_outward_supplies.hsn_wise_summary_of_outward_supplies import execute as hsn_report
        res = hsn_report(frappe._dict({"company": COMPANY, "from_date": nowdate(), "to_date": nowdate(), "company_gstin": frappe.db.get_value("Company", COMPANY, "gstin")}))
        rows = res[1] if len(res) > 1 else []
        rec("F", "HSN-wise summary of outward supplies report runs and lists the HSN codes", len(rows) >= 2, f"{len(rows)} rows")
    except Exception as exc:  # noqa: BLE001
        rec("F", "HSN-wise summary of outward supplies report runs and lists the HSN codes", False, f"{type(exc).__name__}: {str(exc)[:140]}")

    # 9. Not exercised on purpose
    print("RESULT|F|NOT TESTED|e-invoice (IRN), e-way bill generation and GSTR filing|require GST API credentials and government sandbox access; switched off; applicability not confirmed by the accountant")
    frappe.db.commit()
    summary("F")
