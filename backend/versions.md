# Pinned versions (verified from package metadata on 2026-10-18)

| Component | Pin | Declared requirement |
|---|---|---|
| Frappe Framework | v16.52.0 | Python >=3.14,<3.15; Node >=24 |
| ERPNext | v16.51.1 | frappe >=16.50.0,<17 |
| Frappe CRM | v1.88.0 | frappe >=15.0.0,<17.0.0 |
| India Compliance | v16.10.1 (installed separately, sandbox only) | frappe >=16.0.0,<17; required app: erpnext |
| MariaDB | 11.8 | Frappe v16 docs and CI |
| Redis | >=6 | Frappe v16 docs |
| Node | 24 | Frappe v16 |
| Python | 3.14 (via uv) | Frappe v16 |

`bench init` takes the Frappe tag; the other apps come from `apps.json`. Runtime compatibility of these pins is verified by the pilot, not assumed.
