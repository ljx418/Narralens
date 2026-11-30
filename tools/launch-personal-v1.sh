#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
command -v corepack >/dev/null
command -v flock >/dev/null
test -f node_modules/tsx/package.json || { printf 'Local locked dependencies are missing.\n' >&2; exit 1; }
test -f dist/m5/narralens-panel.js || { printf 'Build the reviewed UI before starting.\n' >&2; exit 1; }
RUNTIME_ROOT="${NARRALENS_PERSONAL_RUNTIME_ROOT:-/home/administrator/.local/state/narralens-v1-personal-film-001}"
export NARRALENS_DELIVERY_ROOT="$PWD/var/v1-personal/host-deliveries"
export NARRALENS_LOCAL_ASSETS_ROOT="$PWD/var/v1-personal/creator-inputs"
command="${1:-start}"
case "$command" in
 status|stop|open) exec bash tools/start-agent-runtime.sh "$command" --root "$RUNTIME_ROOT" ;;
 start)
  if ! bash tools/start-agent-runtime.sh status --root "$RUNTIME_ROOT" >/dev/null 2>&1; then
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
   mkdir -p var/personal-startup
   log="$(mktemp "$PWD/var/personal-startup/start-XXXXXXXX.txt")"
   # Hold the existing owned launcher outside the short-lived Windows/WSL
   # command. Its lock, authenticated probe and safe stop remain authoritative.
   unit="narralens-personal-$(printf '%s' "$RUNTIME_ROOT" | sha256sum | cut -c1-16)"
   if ! systemctl --user is-active --quiet "$unit.service"; then
    systemd-run --user --quiet --collect --unit="$unit" \
     --property="WorkingDirectory=$PWD" --property="StandardOutput=append:$log" --property="StandardError=append:$log" \
     --setenv="PATH=$PATH" --setenv="NARRALENS_DELIVERY_ROOT=$NARRALENS_DELIVERY_ROOT" \
     --setenv="NARRALENS_LOCAL_ASSETS_ROOT=$NARRALENS_LOCAL_ASSETS_ROOT" \
     bash tools/start-agent-runtime.sh start --root "$RUNTIME_ROOT" --vendor "$vendor" || \
      systemctl --user is-active --quiet "$unit.service"
   fi
  fi
  for ((attempt=0;attempt<60;attempt++)); do
   if bash tools/start-agent-runtime.sh status --root "$RUNTIME_ROOT"; then exit 0; fi
   sleep 1
  done
  printf 'Narralens did not become ready; inspect var/personal-startup.\n' >&2
  exit 1 ;;
 *) printf 'Use start, status, stop or open.\n' >&2; exit 2 ;;
esac
