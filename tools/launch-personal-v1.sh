#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
# Optional explicit bounded cache budget: argv only, never read from the
# environment and never forwarded into the started unit's environment.
command=""
budget_token=""
budget_count=0
budget_pending=0
while (($#)); do
 arg="$1"
 shift
 if ((budget_pending)); then
  budget_token="$arg"
  budget_pending=0
  continue
 fi
 case "$arg" in
  --cache-budget-mib)
   budget_count=$((budget_count + 1))
   budget_pending=1 ;;
  --cache-budget-mib=*)
   budget_count=$((budget_count + 1))
   budget_token="${arg#--cache-budget-mib=}" ;;
  --cache-budget*)
   printf 'The cache budget option must be spelled exactly as --cache-budget-mib.\n' >&2
   exit 2 ;;
  -*)
   printf 'Unknown option: %s\n' "$arg" >&2
   exit 2 ;;
  *)
   [[ -z "$command" ]] || { printf 'Unexpected argument: %s\n' "$arg" >&2; exit 2; }
   command="$arg" ;;
 esac
done
if ((budget_pending)); then
 printf 'The cache budget option requires a value.\n' >&2
 exit 2
fi
if ((budget_count > 1)); then
 printf 'The cache budget option may be given at most once.\n' >&2
 exit 2
fi
budget_args=()
if ((budget_count == 1)); then
 case "$budget_token" in
  ''|*[!0123456789]*)
   printf 'The cache budget must be 1536-3072 plain ASCII digits.\n' >&2
   exit 2 ;;
 esac
 if ((${#budget_token} > 4)); then
  printf 'The cache budget must be 1536-3072 plain ASCII digits.\n' >&2
  exit 2
 fi
 budget_mib=$((10#$budget_token))
 if ((budget_mib < 1536 || budget_mib > 3072)); then
  printf 'The cache budget must be between 1536 and 3072 MiB.\n' >&2
  exit 2
 fi
 budget_args=(--cache-budget-mib "$budget_token")
fi
command -v node >/dev/null
command -v python3 >/dev/null
command -v flock >/dev/null
test -f node_modules/tsx/package.json || { printf 'Local locked dependencies are missing.\n' >&2; exit 1; }
test -f dist/m5/narralens-panel.js || { printf 'Build the reviewed UI before starting.\n' >&2; exit 1; }
RUNTIME_ROOT="${NARRALENS_PERSONAL_RUNTIME_ROOT:-/home/administrator/.local/state/narralens-v1-personal-film-001}"
export NARRALENS_DELIVERY_ROOT="$PWD/var/v1-personal/host-deliveries"
command="${command:-start}"
case "$command" in
 status|stop|open)
  if ((budget_count)); then
   printf 'The cache budget option applies to start only.\n' >&2
   exit 2
  fi
  exec bash tools/start-agent-runtime.sh "$command" --root "$RUNTIME_ROOT" ;;
 start)
  # The narration declaration is read as data by the real start-up parser and handed
  # to the isolated unit explicitly, one --setenv element per declared variable.
  # Nothing declared is echoed, logged or expanded by this script.
  mkdir -p var/personal-startup
  holding="$(mktemp -d "$PWD/var/personal-startup/holding-XXXXXXXX")"
  trap 'rm -rf -- "$holding"' EXIT
  default_assets_root="$PWD/var/v1-personal/creator-inputs"
  if ! node --import tsx tools/narration-startup-probe.ts plan \
   --runtime-root "$RUNTIME_ROOT" --default-assets-root "$default_assets_root" >"$holding/unit-environment"; then
   printf 'The narration configuration was refused; nothing was started.\n' >&2
   exit 2
  fi
  mapfile -d '' -t unit_environment <"$holding/unit-environment"
  # Hold the existing owned launcher outside the short-lived Windows/WSL
  # command. Its lock, authenticated probe and safe stop remain authoritative.
  unit="narralens-personal-$(printf '%s' "$RUNTIME_ROOT" | sha256sum | cut -c1-16)"
  if ! bash tools/start-agent-runtime.sh status --root "$RUNTIME_ROOT" >"$holding/status.json" 2>/dev/null; then
   if ! systemctl --user is-active --quiet "$unit.service"; then
    vendor="${NARRALENS_PERSONAL_OPENFILM_ROOT:-}"
    if [[ -z "$vendor" ]]; then
     for candidate in "$PWD/../Narralens-openfilm-m1b/vendor/openfilm" "$PWD/../../Narralens-openfilm-m1b/vendor/openfilm"; do
      if [[ -f "$candidate/packages/openfilm/package.json" ]]; then vendor="$candidate"; break; fi
     done
    fi
    [[ -n "$vendor" && -f "$vendor/packages/openfilm/package.json" ]] || { printf 'Pinned OpenFilm is missing; set NARRALENS_PERSONAL_OPENFILM_ROOT to the existing vendor/openfilm directory.\n' >&2; exit 1; }
    vendor="$(realpath -- "$vendor")"
    command -v systemd-run >/dev/null || { printf 'The local user service manager is required for desktop startup.\n' >&2; exit 1; }
    systemctl --user list-units --no-legend --no-pager >/dev/null 2>&1 || { printf 'The local user service manager is unavailable.\n' >&2; exit 1; }
    test -f tools/run-resource-bounded.py || { printf 'The reviewed local resource supervisor is missing.\n' >&2; exit 1; }
    # Reuse the original no-alias/owner/mode validation before creating cache.
    node --import tsx --input-type=module -e \
     'import {runtimeRoot} from "./src/host/agent-driven/owned-runtime.ts"; import {join} from "node:path"; const root=runtimeRoot(process.argv[1]); runtimeRoot(join(root,"projects-tasks"));' -- "$RUNTIME_ROOT"
    log="$(mktemp "$PWD/var/personal-startup/start-XXXXXXXX.txt")"
    if ! systemd-run --user --quiet --collect --unit="$unit" \
     --property="WorkingDirectory=$PWD" --property="StandardOutput=append:$log" --property="StandardError=append:$log" \
     --property="MemoryAccounting=yes" --property="MemoryHigh=1073741824" \
     --setenv="PATH=$PATH" --setenv="NARRALENS_DELIVERY_ROOT=$NARRALENS_DELIVERY_ROOT" \
     --setenv="NODE_OPTIONS=--max-old-space-size=256" \
     --setenv="NARRALENS_ENABLE_RESEARCH_PROFILE=${NARRALENS_ENABLE_RESEARCH_PROFILE:-1}" \
     --setenv="NARRALENS_OBSERVE_LOCAL_CREATIVE_PROVIDERS=1" \
     ${unit_environment[@]+"${unit_environment[@]}"} \
     python3 "$PWD/tools/run-resource-bounded.py" --allow-windows-paging --observe-cache-disk-only \
      --cache "$RUNTIME_ROOT/projects-tasks" --log "$log.resources.jsonl" ${budget_args[@]+"${budget_args[@]}"} -- \
      bash tools/start-agent-runtime.sh start --root "$RUNTIME_ROOT" --vendor "$vendor"; then
     # A concurrent launch may already own the unit. Whatever answers below was not
     # provisioned with this declaration, so it is verified like any other instance;
     # an inactive unit is a plain start failure.
     systemctl --user is-active --quiet "$unit.service" || { printf 'The local user service could not be started; inspect var/personal-startup.\n' >&2; exit 1; }
    fi
   fi
  fi
  ready=0
  for ((attempt=0;attempt<60;attempt++)); do
   if bash tools/start-agent-runtime.sh status --root "$RUNTIME_ROOT" >"$holding/status.json" 2>/dev/null; then ready=1; break; fi
   sleep 1
  done
  if ((!ready)); then
   printf 'Narralens did not become ready; inspect var/personal-startup.\n' >&2
   exit 1
  fi
  # Every runtime that is actually ready must prove it carries the declaration made
  # now — an instance this launch provisioned, one another launch provisioned in a
  # concurrent start, and one that was already running. A different or unprovable
  # fingerprint is never stopped automatically.
  if ! verdict="$(node --import tsx tools/narration-startup-probe.ts compare \
   --runtime-root "$RUNTIME_ROOT" --default-assets-root "$default_assets_root" \
   --status-json "$holding/status.json")"; then
   printf 'The narration configuration was refused; the running instance was left untouched.\n' >&2
   exit 2
  fi
  if [[ "$verdict" != "match" ]]; then
   if [[ "$verdict" == "mismatch" ]]; then
    printf 'A running instance carries a different narration configuration.\n' >&2
   else
    printf 'A running instance cannot prove which narration configuration it carries.\n' >&2
   fi
   printf 'Nothing was stopped and nothing was restarted.\n' >&2
   printf 'Load the declared configuration with the existing safe stop and reopen:\n' >&2
   printf '  bash tools/launch-personal-v1.sh stop\n' >&2
   printf '  bash tools/launch-personal-v1.sh start\n' >&2
   exit 1
  fi
  cat -- "$holding/status.json"
  exit 0 ;;
 *) printf 'Use start, status, stop or open.\n' >&2; exit 2 ;;
esac
