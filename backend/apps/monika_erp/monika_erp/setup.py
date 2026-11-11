import frappe
from frappe.custom.doctype.property_setter.property_setter import make_property_setter

TRACKED = ["Quotation"]


def track_changes():
	for doctype in TRACKED:
		if not frappe.get_meta(doctype).track_changes:
			make_property_setter(doctype, None, "track_changes", 1, "Check", for_doctype=True, validate_fields_for_doctype=False)
	frappe.db.commit()
