app_name = "monika_erp"
app_title = "Monika ERP"
app_publisher = "Monika Engineers"
app_description = "Small server helpers for the Monika desktop and mobile apps (no changes to ERPNext)"
app_email = "dev@example.test"
app_license = "proprietary"

# Keep a change history (who changed which field) on every document people edit together.
# ERPNext ships this on for all of them except Quotation.
after_install = "monika_erp.setup.track_changes"
after_migrate = "monika_erp.setup.track_changes"

# The same customer, enquiry, supplier or purchase request is not entered twice (see duplicates.py).
doc_events = {dt: {"validate": "monika_erp.duplicates.guard"} for dt in ("CRM Lead", "Customer", "Supplier", "Material Request")}
