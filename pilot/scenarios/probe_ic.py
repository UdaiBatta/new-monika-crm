"""Read-only probe: what did India Compliance create for the synthetic company?"""
import frappe


def run():
    print("PROBE|tax templates:", frappe.get_all("Sales Taxes and Charges Template", filters={"company": "Monika Test Co"}, pluck="name"))
    print("PROBE|purchase templates:", frappe.get_all("Purchase Taxes and Charges Template", filters={"company": "Monika Test Co"}, pluck="name"))
    print("PROBE|gst accounts:", frappe.get_all("Account", filters={"company": "Monika Test Co", "account_name": ["like", "%GST%"]}, pluck="name")[:12])
    print("PROBE|item tax templates:", frappe.get_all("Item Tax Template", filters={"company": "Monika Test Co"}, pluck="name")[:10])
    gs = frappe.get_single("GST Settings")
    print("PROBE|GST Settings:", {k: gs.get(k) for k in ("enable_api", "validate_hsn_code", "min_hsn_digits", "enable_e_invoice", "enable_e_waybill", "e_invoice_applicable_from", "validate_gstin_status", "sandbox_mode", "round_off_gst_values")})
    print("PROBE|gst custom fields on Item:", [f for f in frappe.get_meta("Item").get_fieldnames_with_value() if "gst" in f or "hsn" in f][:5] if hasattr(frappe.get_meta("Item"), "get_fieldnames_with_value") else "n/a")
    print("PROBE|Item fields:", [f.fieldname for f in frappe.get_meta("Item").fields if "gst" in f.fieldname or "hsn" in f.fieldname])
    print("PROBE|Company fields:", [f.fieldname for f in frappe.get_meta("Company").fields if "gst" in f.fieldname])
    print("PROBE|Sales Invoice gst fields:", [f.fieldname for f in frappe.get_meta("Sales Invoice").fields if f.fieldname in ("place_of_supply", "billing_address_gstin", "company_gstin", "gst_category", "invoice_type", "is_reverse_charge", "ewaybill", "irn")])
    print("PROBE|Address gst fields:", [f.fieldname for f in frappe.get_meta("Address").fields if "gst" in f.fieldname])
