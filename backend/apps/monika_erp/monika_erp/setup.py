import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from frappe.custom.doctype.property_setter.property_setter import make_property_setter

TRACKED = ["Quotation"]


def enquiry_fields():
	"""Add staff labels without changing CRM statuses, conversions or accounting."""
	stages = [
		"New enquiry", "Checking availability", "Quotation pending", "Quotation sent",
		"Follow-up required", "PO received - delivery pending", "Work in progress",
		"Cannot supply", "Ready for billing", "Billed - dispatch pending",
		"Dispatched", "Awaiting acknowledgement", "Issue reported", "Delivered and closed",
	]
	fields = []
	previous = "status"
	for key, label, kind, options in [
		("kind", "Enquiry type", "Select", "\nBusiness enquiry\nAccounts related"),
		("request", "Customer request", "Small Text", None),
		("stage", "Work stage", "Select", "\n" + "\n".join(stages)),
		("hold", "On hold", "Check", None),
		("reason", "Reason for hold", "Small Text", None),
		("review", "Next review", "Date", None),
	]:
		name = "custom_me_" + key
		fields.append(dict(fieldname=name, label=label, fieldtype=kind, options=options,
			insert_after=previous, no_copy=1))
		previous = name
	create_custom_fields({"CRM Lead": fields})


def track_changes():
	enquiry_fields()
	for doctype in TRACKED:
		if not frappe.get_meta(doctype).track_changes:
			make_property_setter(doctype, None, "track_changes", 1, "Check", for_doctype=True, validate_fields_for_doctype=False)
	frappe.db.commit()
