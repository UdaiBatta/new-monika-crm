"""Re-check of scenario G history on the data already created by scn_dcg_inventory (first run counted
reservation rows from the same child table because the query did not filter on the parent type)."""
import frappe

from common import rec, summary


def run():
    target = frappe.db.get_value("Serial No", {"item_code": "SYN-VFD-7K5", "warehouse": "Returns - MTC"}, "name")
    hist = frappe.db.sql("""select sbe.voucher_type, sbe.type_of_transaction from `tabSerial and Batch Entry` sbe
        where sbe.serial_no=%s and sbe.parenttype='Serial and Batch Bundle' and ifnull(sbe.is_cancelled,0)=0
        order by sbe.posting_datetime, sbe.creation""", target, as_dict=True)
    types = [(h.voucher_type, h.type_of_transaction) for h in hist]
    rec("G", "movement history of the unit: receipt in, delivery out, return in (corrected query)",
        types == [("Purchase Receipt", "Inward"), ("Delivery Note", "Outward"), ("Delivery Note", "Inward")], f"{target} {types}")
    summary("G")
