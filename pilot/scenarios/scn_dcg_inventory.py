"""Scenarios D (Purchasing), C (Inventory) and G (Traceability), chained: PO -> receipt of serial units ->
reservation -> delivery -> stock-ledger checks -> return -> serial trace. Synthetic data only."""
import frappe
from frappe.utils import add_days, nowdate

from common import COMPANY, attempt, expect_error, rec, summary

WH = "Stores - MTC"
RET = "Returns - MTC"


def _serials(item, **filters):
    return frappe.get_all("Serial No", filters={"item_code": item, **filters}, pluck="name", order_by="creation asc")


def _bin(item, wh=WH):
    return frappe.db.get_value("Bin", {"item_code": item, "warehouse": wh}, "actual_qty") or 0


def run():
    from erpnext.buying.doctype.purchase_order.purchase_order import make_purchase_receipt
    from erpnext.stock.serial_batch_bundle import SerialBatchCreation

    # ---------- D. Purchasing ----------
    def make_po():
        po = frappe.get_doc({
            "doctype": "Purchase Order", "supplier": "Synthetic Supplier One", "company": COMPANY,
            "transaction_date": nowdate(), "schedule_date": add_days(nowdate(), 7),
            "items": [
                {"item_code": "SYN-VFD-7K5", "qty": 5, "rate": 22000, "warehouse": WH, "schedule_date": add_days(nowdate(), 7)},
                {"item_code": "SYN-PLC-40", "qty": 3, "rate": 11360, "warehouse": WH, "schedule_date": add_days(nowdate(), 7)},
                {"item_code": "SYN-MCB-2P20", "qty": 20, "rate": 376, "warehouse": WH, "schedule_date": add_days(nowdate(), 7)},
            ]}).insert(ignore_permissions=True)
        po.submit()
        return po

    before = {i: _bin(i) for i in ("SYN-VFD-7K5", "SYN-PLC-40", "SYN-MCB-2P20")}
    po = attempt("D", "supplier purchase order (3 products) created and submitted", make_po)
    pr = None
    if po:
        def receive_without_serials():
            doc = make_purchase_receipt(po.name)
            doc.insert(ignore_permissions=True)
            doc.submit()
            return doc

        # The honest first attempt: submit the receipt with no serial information at all.
        try:
            pr = receive_without_serials()
            rec("D", "receipt submits with NO serial information (internal IDs generated automatically)", True, pr.name)
        except Exception as exc:  # noqa: BLE001
            rec("D", "receipt submits with NO serial information (internal IDs generated automatically)", False,
                f"{type(exc).__name__}: {str(exc)[:140]}")
            frappe.db.rollback()

        if not pr:
            # Same thing the 'auto create bundle' action does: let ERPNext generate IDs from the item's naming series.
            def receive_with_generated_ids():
                doc = make_purchase_receipt(po.name)
                for row in doc.items:
                    bundle = SerialBatchCreation({
                        "item_code": row.item_code, "warehouse": row.warehouse, "company": COMPANY,
                        "type_of_transaction": "Inward", "voucher_type": "Purchase Receipt",
                        "qty": row.qty, "do_not_submit": True,
                        "posting_datetime": frappe.utils.now_datetime(),
                    }).make_serial_and_batch_bundle()
                    row.serial_and_batch_bundle = bundle.name
                    row.use_serial_batch_fields = 0
                doc.insert(ignore_permissions=True)
                doc.submit()
                return doc

            pr = attempt("D", "receipt with internal IDs generated through a Serial and Batch Bundle", receive_with_generated_ids)

    if pr:
        got = {i: _bin(i) - before[i] for i in before}
        rec("D", "stock on hand increased by 5 VFD, 3 PLC, 20 MCB", got == {"SYN-VFD-7K5": 5, "SYN-PLC-40": 3, "SYN-MCB-2P20": 20}, got)
        vfd = _serials("SYN-VFD-7K5", status="Active", warehouse=WH)
        rec("D", "one unique Serial No per received unit (5 VFD), all Active in Stores", len(vfd) == len(set(vfd)) == 5, vfd[:2])
        rec("D", "auto-generated IDs follow the item series (SYN-VFD-#####)", all(s.startswith("SYN-VFD-") for s in vfd), vfd[:1])
        rec("D", "purchase order progressed to fully received", frappe.db.get_value("Purchase Order", po.name, "per_received") == 100,
            frappe.db.get_value("Purchase Order", po.name, "status"))
    frappe.db.commit()
    summary("D")

    # ---------- C. Inventory ----------
    so_name = frappe.db.get_value("Sales Order", {"company": COMPANY, "docstatus": 1, "customer": ["like", "Synthetic Industries%"]}, "name", order_by="creation desc")
    so = frappe.get_doc("Sales Order", so_name) if so_name else None
    rec("C", "a submitted sales order (from scenario B) is available", bool(so), so_name)
    if so and pr:
        from erpnext.selling.doctype.sales_order.sales_order import make_delivery_note

        vfd_row = next(r for r in so.items if r.item_code == "SYN-VFD-7K5")
        plc_row = next(r for r in so.items if r.item_code == "SYN-PLC-40")

        # (1) native automatic reservation: ERPNext picks serials (FIFO) for the VFD line
        frappe.db.set_value("Sales Order Item", vfd_row.name, "reserve_stock", 1)
        so.reload()
        attempt("C", "reserve VFD line: ERPNext picks 2 specific serials (FIFO)", lambda: so.create_stock_reservation_entries(
            items_details=[{"sales_order_item": vfd_row.name, "qty_to_reserve": 2, "warehouse": WH}], notify=False) or True)
        vfd_res = frappe.get_all("Stock Reservation Entry", filters={"voucher_no": so.name, "item_code": "SYN-VFD-7K5", "docstatus": 1},
                                 fields=["name", "reserved_qty", "reservation_based_on", "status"])
        rec("C", "VFD reservation recorded against the order, based on serials", bool(vfd_res) and vfd_res[0].reservation_based_on == "Serial and Batch", vfd_res)
        # parent of SRE entries is the reservation itself
        sre_entries = frappe.db.sql("""select sbe.serial_no from `tabSerial and Batch Entry` sbe
            join `tabStock Reservation Entry` sre on sre.name = sbe.parent
            where sre.voucher_no=%s and sre.item_code='SYN-VFD-7K5' and sre.docstatus=1""", so.name, as_list=True)
        reserved_serials = [r[0] for r in sre_entries]
        rec("C", "exactly 2 distinct VFD serials are held for this order", len(set(reserved_serials)) == 2, reserved_serials)

        # (2) a DIFFERENT order must not be able to take the reserved units
        def other_takes_reserved():
            dn = frappe.get_doc({"doctype": "Delivery Note", "customer": so.customer, "company": COMPANY,
                                 "items": [{"item_code": "SYN-VFD-7K5", "qty": 1, "rate": 27500, "warehouse": WH,
                                            "use_serial_batch_fields": 1, "serial_no": reserved_serials[0]}]})
            dn.insert(ignore_permissions=True)
            dn.submit()
        frappe.db.commit()
        expect_error("C", "units reserved for this order cannot be shipped on an unrelated delivery note", other_takes_reserved)
        frappe.db.rollback()

        # (3) explicit choice of one specific PLC unit (not the oldest)
        plc_serials = _serials("SYN-PLC-40", status="Active", warehouse=WH)
        chosen = plc_serials[2]

        def reserve_specific():
            bundle = SerialBatchCreation({
                "item_code": "SYN-PLC-40", "warehouse": WH, "company": COMPANY, "type_of_transaction": "Outward",
                "voucher_type": "Delivery Note", "qty": 1, "serial_nos": [chosen], "do_not_submit": True}).make_serial_and_batch_bundle()
            so.reload()
            so.create_stock_reservation_entries(items_details=[{
                "sales_order_item": plc_row.name, "qty_to_reserve": 1, "warehouse": WH,
                "serial_and_batch_bundle": bundle.name}], notify=False)
            return True
        frappe.db.set_value("Sales Order Item", plc_row.name, "reserve_stock", 1)
        attempt("C", f"reserve one explicitly chosen PLC unit ({chosen})", reserve_specific)

        # (4) dispatch: delivery note from the order; serials taken from the reservations / FIFO
        def dispatch():
            dn = make_delivery_note(so.name)
            for r in dn.items:
                r.warehouse = WH
            dn.insert(ignore_permissions=True)
            dn.submit()
            return dn

        dn = attempt("C", "delivery note created from the sales order and submitted", dispatch)
        if dn:
            frappe.db.commit()
            after = {i: _bin(i) for i in ("SYN-VFD-7K5", "SYN-PLC-40", "SYN-MCB-2P20")}
            rec("C", "stock decreased: VFD 5->3, PLC 3->2, MCB 20->8", after == {"SYN-VFD-7K5": 3, "SYN-PLC-40": 2, "SYN-MCB-2P20": 8}, after)
            delivered = _serials("SYN-VFD-7K5", status="Delivered")
            rec("C", "2 VFD serials are Delivered to the customer of the order", len(delivered) == 2 and
                all(frappe.db.get_value("Serial No", s, "customer") == so.customer for s in delivered), delivered)
            rec("C", "the reserved VFD units are the ones that shipped", set(delivered) == set(reserved_serials), delivered)
            rec("C", "the explicitly chosen PLC unit is the one that shipped", frappe.db.get_value("Serial No", chosen, "status") == "Delivered")
            exp = frappe.db.get_value("Serial No", delivered[0], "warranty_expiry_date")
            rec("C", "warranty expiry set from the delivery date (item warranty 365 days)", str(exp) == str(add_days(nowdate(), 365)), exp)
            for item in ("SYN-VFD-7K5", "SYN-PLC-40", "SYN-MCB-2P20"):
                active = frappe.db.count("Serial No", {"item_code": item, "status": "Active", "warehouse": WH})
                led = frappe.db.sql("select ifnull(sum(actual_qty),0) from `tabStock Ledger Entry` where item_code=%s and warehouse=%s and is_cancelled=0", (item, WH))[0][0]
                rec("C", f"ledger quantity equals the count of active serials ({item})", active == led == after[item], f"active={active} ledger={led} bin={after[item]}")
            rec("C", "sales order shows fully delivered", frappe.db.get_value("Sales Order", so.name, "per_delivered") == 100)

            # (5) the same unit cannot be dispatched twice
            def double_dispatch():
                d2 = frappe.get_doc({"doctype": "Delivery Note", "customer": so.customer, "company": COMPANY,
                                     "items": [{"item_code": "SYN-VFD-7K5", "qty": 1, "rate": 27500, "warehouse": WH,
                                                "use_serial_batch_fields": 1, "serial_no": delivered[0]}]})
                d2.insert(ignore_permissions=True)
                d2.submit()
            frappe.db.commit()
            expect_error("C", "an already delivered unit cannot be dispatched again", double_dispatch)
            frappe.db.rollback()
            summary("C")

            # ---------- G. Traceability: supplier receipt -> sale -> return ----------
            target = delivered[0]

            def make_return():
                from erpnext.stock.doctype.delivery_note.delivery_note import make_sales_return
                ret = make_sales_return(dn.name)
                keep = [r for r in ret.items if r.item_code == "SYN-VFD-7K5"]
                ret.items = keep
                ret.items[0].qty = -1
                ret.items[0].warehouse = RET
                ret.items[0].use_serial_batch_fields = 1
                ret.items[0].serial_no = target
                ret.items[0].serial_and_batch_bundle = None
                ret.insert(ignore_permissions=True)
                ret.submit()
                return ret

            ret = attempt("G", "customer return of one delivered unit accepted into the Returns warehouse", make_return)
            sn = frappe.get_doc("Serial No", target)
            if ret:
                rec("G", "returned unit is Active again, in Returns, with customer and warranty cleared",
                    sn.status == "Active" and sn.warehouse == RET and not sn.customer and not sn.warranty_expiry_date,
                    f"{sn.status} {sn.warehouse} cust={sn.customer} warranty={sn.warranty_expiry_date}")
            hist = frappe.db.sql("""select sbe.voucher_type, sbe.voucher_no, sbe.type_of_transaction, sbe.warehouse
                from `tabSerial and Batch Entry` sbe where sbe.serial_no=%s and sbe.parenttype='Serial and Batch Bundle' and ifnull(sbe.is_cancelled,0)=0
                order by sbe.posting_datetime, sbe.creation""", target, as_dict=True)
            types = [(h.voucher_type, h.type_of_transaction) for h in hist]
            rec("G", "movement history of the unit: receipt in, delivery out, return in",
                types == [("Purchase Receipt", "Inward"), ("Delivery Note", "Outward"), ("Delivery Note", "Inward")], types)
            pr_doc = next((h.voucher_no for h in hist if h.voucher_type == "Purchase Receipt"), None)
            supplier = frappe.db.get_value("Purchase Receipt", pr_doc, "supplier") if pr_doc else None
            rec("G", "supplier of the unit is reachable through its receipt", supplier == "Synthetic Supplier One", f"{pr_doc} {supplier}")
            dn_row = frappe.db.get_value("Delivery Note Item", {"parent": dn.name, "item_code": "SYN-VFD-7K5"}, ["against_sales_order"], as_dict=True)
            rec("G", "sales order of the unit is reachable through its delivery note", dn_row and dn_row.against_sales_order == so.name, dn_row)
            cust = frappe.db.get_value("Delivery Note", dn.name, "customer")
            rec("G", "customer of the unit is reachable through its delivery note", cust == so.customer, cust)
            frappe.db.commit()
            summary("G")
    else:
        rec("C", "prerequisites (order and received stock) missing, scenario not run", False)
        summary("C")
        summary("G")
