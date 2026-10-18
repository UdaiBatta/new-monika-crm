# Local backend setup (reproducible)

Target: Windows 11 laptop, dedicated WSL2 distro, no Docker. All scripts are in this repository; secrets are generated inside WSL (`~/.secrets`) and never committed.

1. `%USERPROFILE%\.wslconfig`: `memory=6GB`, `processors=6`, `swap=4GB`, `networkingMode=mirrored`, and under `[experimental]` `autoMemoryReclaim=gradual`.
2. Create the distro (once): `wsl --install Ubuntu-24.04 --name monika-dev --location D:\wsl\monika-dev --no-launch`.
3. Inside the distro, in order (run with `wsl -d monika-dev -- bash <path>` from `/mnt/d/new_monika_erp/platform/backend/provision/`):
   `00-bootstrap-root.sh` (as root) → `10-system.sh` → `20-toolchain.sh` → `30-bench-init.sh` → `40-create-site.sh` → `42-run-setup.sh` (runs `41-setup-company.py`) → `52-run-seed.sh` (runs `51-seed-synthetic.py`) → `70-install-india-compliance.sh`.
4. Day to day (PowerShell): `scripts\dev-up.ps1` to start, `scripts\dev-down.ps1` to stop and free memory. API at `http://127.0.0.1:8000`.
5. Verify: `pilot\api_smoke.py`, then `wsl -d monika-dev -- bash /mnt/d/new_monika_erp/platform/pilot/run_scenario.sh <module>` for each scenario in `pilot\scenarios\`, and `pilot\concurrency_test.py`.
6. Backup/restore: `60-backup-restore-test.sh` (proves it), `61-restore-latest.sh` (restores the newest backup; destructive).

Admin password: `wsl -d monika-dev -- cat /home/frappe/.secrets/frappe_admin`. Do not paste it into chat or commit it.

## Known quirks
- Do not edit a provisioning script while it is running (bash reads it incrementally).
- Start Redis before any `bench build`/`get-app` (see `30-bench-init.sh`).
- A closed local port hangs for ~2 minutes in mirrored mode: avoid `redis-cli ping` probes of ports that may be down.
- The PowerShell tool and similar parents kill child processes when they end; start the backend with `dev-up.ps1` (WMI).
