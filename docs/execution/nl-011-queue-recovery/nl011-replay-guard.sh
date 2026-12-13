#!/bin/sh
# Guard manifests for the replay round. $1 = "before" | "after"
set -eu
PREP=/tmp/nl011-v2run.iwXHIy
REPO=/mnt/c/workspace/videoworkline/Narralens-agents/main-integration
EV="$PREP/evidence/round-c"
mkdir -p "$EV"
node --no-warnings "$PREP/scripts/c01-guard-manifest-abs.mjs" \
  /home/administrator/.local/state/nl010-live-d43749afa54e \
  /home/administrator/.local/state/narralens-v1-personal-film-001 \
  > "$EV/original-roots.$1.txt"
node --no-warnings "$PREP/scripts/manifest.mjs" "$REPO/var" > "$EV/repo-var.$1.txt"
node --no-warnings "$PREP/scripts/manifest.mjs" "$REPO/fixtures/d1-30s" > "$EV/fixture-d1-30s.$1.txt"
for f in original-roots repo-var fixture-d1-30s; do
  printf '%s %s: %s lines\n' "$f" "$1" "$(wc -l < "$EV/$f.$1.txt")"
done
