set -eu
umask 077
base="$HOME/.local/state/narralens-quality-1216"
out="$HOME/.local/state/narralens-v3-six"
trial=$(mktemp -d "$out/candidate-XXXXXXXX")
echo "$trial"
export NODE_OPTIONS="--max-old-space-size=192 --max-semi-space-size=4" MALLOC_ARENA_MAX=2 MALLOC_TRIM_THRESHOLD_=131072
python3 tools/run-resource-bounded.py --allow-windows-paging --observe-cache-disk-only --cache "$trial" --log "$trial/guard.jsonl" -- node --import tsx "$(dirname "$0")/calibrate.mts" "$base"/host/snapshots/*/b7be8252*/source "$trial/run"
