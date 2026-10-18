# Run through the bench console (see 52-run-seed.sh). SYNTHETIC data only; idempotent.
import frappe

COMPANY = "Monika Test Co"
ABBR = "MTC"


def ensure(doctype, name_filters, values=None, name=None):
    existing = frappe.db.exists(doctype, name_filters)
    if existing:
        return frappe.get_doc(doctype, existing)
    doc = frappe.get_doc({"doctype": doctype, **(values or name_filters)})
    doc.insert(ignore_permissions=True)
    return doc


# --- Stock Settings required by the approved tracking policy ---
# enable_serial_and_batch_no_for_item: ERPNext refuses has_serial_no on any item until this is on.
# allow_existing_serial_no defaults to 1 ("Allow existing Serial No to be Manufactured/Received again");
# 0 enforces the duplicate-identity rule (UT08), so it is switched off here.
stock_settings = frappe.get_single("Stock Settings")
stock_settings.enable_serial_and_batch_no_for_item = 1
stock_settings.allow_existing_serial_no = 0
stock_settings.enable_stock_reservation = 1
stock_settings.auto_reserve_serial_and_batch = 1
stock_settings.save(ignore_permissions=True)

# --- warehouses (the tracking policy needs separate quarantine, returns and repair places) ---
for wh in ("Quarantine", "Returns", "Repair"):
    ensure("Warehouse", {"warehouse_name": wh, "company": COMPANY},
           {"warehouse_name": wh, "company": COMPANY})

# --- brands used by the (synthetic) items ---
for b in ("Delta", "Inovance", "CHINT"):
    ensure("Brand", {"brand": b}, {"brand": b})

# --- items: every one of them serial-tracked (universal-traceability scope) ---
ITEMS = [
    ("SYN-VFD-7K5", "VFD 7.5 kW (synthetic)", "Delta", "SYN-VFD-.#####", 27500),
    ("SYN-PLC-40", "PLC 40 I/O (synthetic)", "Delta", "SYN-PLC-.#####", 14200),
    ("SYN-MCB-2P20", "MCB 2P 20A (synthetic)", "CHINT", "SYN-MCB-.#####", 470),
]
for code, name, brand, series, rate in ITEMS:
    item = ensure("Item", {"item_code": code}, {
        "item_code": code, "item_name": name, "item_group": "Products", "stock_uom": "Nos",
        "brand": brand, "is_stock_item": 1, "has_serial_no": 1, "serial_no_series": series,
        "warranty_period": "365", "standard_rate": rate,
        "description": name,
    })
    for plist in ("Standard Selling", "Standard Buying"):
        if frappe.db.exists("Price List", plist) and not frappe.db.exists(
                "Item Price", {"item_code": code, "price_list": plist}):
            frappe.get_doc({"doctype": "Item Price", "item_code": code, "price_list": plist,
                            "price_list_rate": rate if plist == "Standard Selling" else round(rate * 0.8, 2)}
                           ).insert(ignore_permissions=True)

# --- suppliers and customers (obviously fake) ---
for sname in ("Synthetic Supplier One", "Synthetic Supplier Two"):
    ensure("Supplier", {"supplier_name": sname}, {"supplier_name": sname, "supplier_group": "All Supplier Groups"})

for cname in ("Test Customer A Pvt Ltd", "Test Customer B Industries", "Test Customer C Works"):
    ensure("Customer", {"customer_name": cname}, {
        "customer_name": cname, "customer_type": "Company",
        "customer_group": "Commercial", "territory": "India"})

frappe.db.commit()
print("SEED ITEMS:", frappe.get_all("Item", filters={"item_code": ["like", "SYN-%"]}, pluck="name"))
print("SEED CUSTOMERS:", frappe.get_all("Customer", pluck="name"))
print("SEED SUPPLIERS:", frappe.get_all("Supplier", pluck="name"))
print("SEED WAREHOUSES:", frappe.get_all("Warehouse", filters={"company": COMPANY}, pluck="name"))
