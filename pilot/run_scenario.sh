#!/usr/bin/env bash
# Usage (inside WSL): pilot/run_scenario.sh <module>   e.g. scn_ab_crm_sales
# Runs <module>.run() through `bench console` (bench execute only accepts installed-app modules) and prints RESULT/SUMMARY lines. Output is also appended to pilot/results/raw.log.
set -uo pipefail
export PATH="$HOME/.local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
MOD="$1"
export PYTHONPATH="/mnt/d/new_monika_erp/platform/pilot/scenarios:${PYTHONPATH:-}"
export PYTHONDONTWRITEBYTECODE=1
cd "$HOME/frappe-bench"
mkdir -p /mnt/d/new_monika_erp/platform/pilot/results
printf "import %s as m
m.run()
" "$MOD" | bench --site monika.localhost console 2>&1 | grep -E "RESULT\||SUMMARY\||TRACE\||Traceback|Error" | tee -a /mnt/d/new_monika_erp/platform/pilot/results/raw.log
