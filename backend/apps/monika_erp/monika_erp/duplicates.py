"""Server-side duplicate guard: the same customer, enquiry, supplier or purchase request is not entered twice.

The apps already warn while someone types; this is the check that also holds when two people press Create in
the same second, or when something other than our apps writes to the server.

Enquiries, customers, suppliers: a second record with the same email, phone (last 10 digits) or GSTIN is refused.
Similar names are only warned about in the apps, never refused here (too many genuine look-alikes).
Purchase requests: an open request with exactly the same items, quantities and needed-by date, raised in the
last 24 hours, is refused (a double submission).

Only the owner (System Manager) can create a duplicate on purpose, through `insert_allowing_duplicate`.
"""

import json

import frappe
from frappe import _
from frappe.utils import add_to_date, get_fullname, now_datetime


class DuplicateRecordError(frappe.ValidationError):
	pass


# doctype -> [(field, label, normalise)]
_digits = lambda v: "".join(ch for ch in (v or "") if ch.isdigit())[-10:]  # noqa: E731
_lower = lambda v: (v or "").strip().lower()  # noqa: E731
_upper = lambda v: (v or "").strip().upper()  # noqa: E731
KEYS = {
	"CRM Lead": [("email", "email", _lower), ("mobile_no", "phone", _digits)],
	"Customer": [("gstin", "GSTIN", _upper), ("email_id", "email", _lower), ("mobile_no", "phone", _digits)],
	"Supplier": [("gstin", "GSTIN", _upper)],
}
LABEL = {"CRM Lead": "An enquiry", "Customer": "A customer", "Supplier": "A supplier", "Material Request": "A purchase request"}
OPEN_REQUEST = ("Draft", "Pending", "Partially Ordered")


def _serialise(doctype: str):
	"""One creator of this doctype at a time until its transaction ends, so two simultaneous creates cannot both
	pass the check. ponytail: one lock per doctype; per-key locks only if creates ever queue noticeably."""
	lock = f"monika_dup:{doctype}"[:64]
	if frappe.flags.get(f"monika_lock:{lock}"):
		return
	if not frappe.db.sql("SELECT GET_LOCK(%s, 15)", lock)[0][0]:
		frappe.throw(_("The server is busy creating another record. Please try again."), frappe.QueryTimeoutError)
	frappe.flags[f"monika_lock:{lock}"] = True

	def release():
		frappe.db.sql("SELECT RELEASE_LOCK(%s)", lock)
		frappe.flags.pop(f"monika_lock:{lock}", None)

	frappe.db.after_commit.add(release)
	frappe.db.after_rollback.add(release)


def _refuse(doc, existing: str, why: str):
	owner = frappe.db.get_value(doc.doctype, existing, "owner")
	frappe.throw(
		_("{0} with the same {1} already exists: {2} (entered by {3}). Open that one instead; only the owner can create a second one.").format(
			LABEL[doc.doctype], why, existing, get_fullname(owner)
		),
		DuplicateRecordError,
		title=_("Already exists"),
	)


def guard(doc, method=None):
	if frappe.flags.get("monika_allow_duplicate"):
		return
	if doc.doctype == "Material Request":
		return _guard_request(doc)
	before = None if doc.is_new() else doc.get_doc_before_save()
	checks = []
	for field, why, norm in KEYS[doc.doctype]:
		value = norm(doc.get(field))
		if len(value) < (8 if why == "phone" else 3):
			continue
		if before is not None and norm(before.get(field)) == value:
			continue  # unchanged: old duplicates must not block unrelated edits
		checks.append((field, why, value))
	if not checks:
		return
	_serialise(doc.doctype)
	table = f"`tab{doc.doctype}`"
	for field, why, value in checks:
		column = f"RIGHT(REGEXP_REPLACE(`{field}`, '[^0-9]', ''), 10)" if why == "phone" else f"LOWER(TRIM(`{field}`))"
		# a locking read sees what others committed while we waited for the lock
		hit = frappe.db.sql(
			f"SELECT name FROM {table} WHERE {column} = %s AND name != %s LIMIT 1 LOCK IN SHARE MODE",
			(value.lower(), doc.name or ""),
		)
		if hit:
			_refuse(doc, hit[0][0], why)


def _lines(items) -> list:
	return sorted((i.get("item_code"), float(i.get("qty") or 0)) for i in items)


def _guard_request(doc):
	if not doc.is_new():
		return
	_serialise(doc.doctype)
	since = add_to_date(now_datetime(), hours=-24)
	mine = _lines(doc.items)
	candidates = frappe.db.sql(
		"""SELECT name FROM `tabMaterial Request` WHERE docstatus < 2 AND status IN %s AND material_request_type = %s
		AND schedule_date = %s AND creation >= %s LOCK IN SHARE MODE""",
		(OPEN_REQUEST, doc.material_request_type, doc.schedule_date, since),
	)
	for (name,) in candidates:
		items = frappe.get_all("Material Request Item", filters={"parent": name, "parenttype": "Material Request"}, fields=["item_code", "qty"])
		if _lines(items) == mine:
			_refuse(doc, name, _("items, quantities and needed-by date"))


@frappe.whitelist(methods=["POST"])
def open_requests(item_codes: str | list):
	"""Open purchase requests that already include any of these items, for the warning in the apps."""
	codes = json.loads(item_codes) if isinstance(item_codes, str) else item_codes
	if not codes:
		return []
	rows = frappe.get_list(
		"Material Request",
		filters=[["Material Request Item", "item_code", "in", codes], ["docstatus", "<", 2], ["status", "in", OPEN_REQUEST]],
		fields=["name", "status", "schedule_date", "owner", "`tabMaterial Request Item`.item_code as item_code", "`tabMaterial Request Item`.qty as qty"],
		order_by="creation desc",
		limit_page_length=50,
	)
	for r in rows:
		r["owner_name"] = get_fullname(r.pop("owner"))
	return rows


@frappe.whitelist(methods=["POST"])
def insert_allowing_duplicate(doc: str | dict):
	"""The owner creates a record on purpose even though one with the same email, phone, GSTIN or items exists."""
	frappe.only_for("System Manager")
	data = json.loads(doc) if isinstance(doc, str) else doc
	if data.get("doctype") not in LABEL:
		frappe.throw(_("Not a record type this applies to."))
	frappe.flags.monika_allow_duplicate = True
	try:
		new = frappe.get_doc(data).insert()
	finally:
		frappe.flags.monika_allow_duplicate = False
	new.add_comment("Comment", _("Created although a record with the same details exists (allowed by {0}).").format(get_fullname()))
	return new.as_dict()
