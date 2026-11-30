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
   mkdir -p var/personal-startup
   log="$(mktemp "$PWD/var/personal-startup/start-XXXXXXXX.txt")"
   nohup bash tools/start-agent-runtime.sh start --root "$RUNTIME_ROOT" >"$log" 2>&1 </dev/null &
  fi
  for ((attempt=0;attempt<60;attempt++)); do
   if bash tools/start-agent-runtime.sh status --root "$RUNTIME_ROOT"; then exit 0; fi
   sleep 1
  done
  printf 'Narralens did not become ready; inspect var/personal-startup.\n' >&2
  exit 1 ;;
 *) printf 'Use start, status, stop or open.\n' >&2; exit 2 ;;
esac
