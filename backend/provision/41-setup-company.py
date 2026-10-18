# Run through `bench --site monika.localhost console < 41-setup-company.py` (see 42-run-setup.sh).
# Completes the ERPNext setup wizard with a SYNTHETIC company. No real data.
import os
import frappe

from frappe.desk.page.setup_wizard.setup_wizard import setup_complete

if frappe.is_setup_complete():
    print("SETUP: already complete")
else:
    args = {
        "language": "English",
        "country": "India",
        "timezone": "Asia/Kolkata",
        "currency": "INR",
        "full_name": "Dev Admin",
        "email": "dev.admin@example.test",
        "password": os.environ["MONIKA_ADMIN_PASSWORD"],
        "company_name": "Monika Test Co",
        "company_abbr": "MTC",
        "chart_of_accounts": "India - Chart of Accounts",
        "fy_start_date": "2026-04-01",
        "fy_end_date": "2027-03-31",
        "bank_account": "Test Bank",
        "domain": "Distribution",
        "setup_demo": 0,
        "enable_telemetry": 0,
    }
    result = setup_complete(args)
    frappe.db.commit()
    print("SETUP RESULT:", result)

print("SETUP COMPLETE FLAG:", frappe.is_setup_complete())
print("COMPANIES:", frappe.get_all("Company", pluck="name"))
