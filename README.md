# Monika Engineers CRM + ERP platform

One shared backend (Frappe v16 + ERPNext v16 + Frappe CRM + a custom app `monika_erp`) with a Windows desktop app (Tauri 2 + React) and an Android/iOS app (Expo / React Native) built on shared TypeScript packages.

**Status: Milestone 1 (local backend) in progress. D1 (final architecture) is provisional until the pilot is reviewed and approved.**

Research and decisions: `D:\new_monika_erp\research` (start with `14-milestone-0-recommendation.md`).

## Layout

| Path | Purpose |
|---|---|
| `backend/apps.json` | Version-pinned upstream apps (the only place versions are chosen) |
| `backend/provision/` | Shell scripts run **inside WSL** to install, create the site and seed synthetic data |
| `backend/.env.example` | Names of settings; real values live in untracked `backend/.env` |
| `scripts/` | PowerShell helpers run on Windows: start, stop, backup, restore |
| `pilot/` | Pilot scenarios A to H: scripts, results (`pilot-results.md`) |
| `docs/` | Setup and operating notes |
| `apps/`, `packages/`, `backend/monika_erp/` | Created when each is first needed (desktop, mobile, shared TS packages, custom Frappe app) |

## Rules
- No secrets in git. No real customer or financial data; synthetic data only.
- Upstream Frappe/ERPNext/CRM code is never edited; changes go in `monika_erp`.
- A milestone is complete only when its workflow is tested and demonstrated.
- The backend database is MariaDB (as Frappe requires). Not Docker, not SQLite.
