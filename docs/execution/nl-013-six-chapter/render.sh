set -eu
umask 077
export NODE_OPTIONS="--max-old-space-size=192 --max-semi-space-size=4" MALLOC_ARENA_MAX=2 MALLOC_TRIM_THRESHOLD_=131072
mkdir -p "${1}-segments"
python3 tools/run-resource-bounded.py --allow-windows-paging --observe-cache-disk-only --cache "${1}-segments" --log "$1/$2.guard.jsonl" -- node --import tsx "$(dirname "$0")/render.mts" "$1" "$2"
