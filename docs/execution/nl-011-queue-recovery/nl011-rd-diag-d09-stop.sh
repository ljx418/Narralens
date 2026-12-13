#!/bin/sh
# Stop both of this round's Hosts (the production-path one on 39417 and the diagnostic one
# on 39419), then take the post-run containment baseline for both trees and for the roots
# the ticket declared untouchable.
set -eu
PREP=/tmp/nl011-v2run.iwXHIy
DIAG=/tmp/nl011-roundd-diag
EV="$PREP/evidence/round-d"
DEV="$DIAG/evidence/diag"
REPO=/mnt/c/workspace/videoworkline/Narralens-agents/main-integration

for f in "$EV/classic-host.pid" "$DEV/classic-host.pid"; do
  PID=$(cat "$f")
  kill -TERM "$PID" 2>/dev/null || true
  i=0
  while [ "$i" -lt 30 ]; do
    kill -0 "$PID" 2>/dev/null || break
    i=$((i+1)); sleep 1
  done
  kill -0 "$PID" 2>/dev/null && { kill -KILL "$PID" 2>/dev/null || true; sleep 1; }
  echo "$f -> stopped: $(kill -0 "$PID" 2>/dev/null && echo no || echo yes)"
done
sleep 1

# Roots the ticket declared untouchable: the two original state roots and the product
# repo's var/ and the fixture the target was migrated from.
node --no-warnings "$PREP/scripts/c01-guard-manifest-abs.mjs" \
  /home/administrator/.local/state/nl010-live-d43749afa54e \
  /home/administrator/.local/state/narralens-v1-personal-film-001 > "$EV/original-roots.after.txt"
node --no-warnings "$PREP/scripts/manifest.mjs" "$REPO/var" > "$EV/repo-var.after.txt"
node --no-warnings "$PREP/scripts/manifest.mjs" "$REPO/fixtures/d1-30s" > "$EV/fixture-d1-30s.after.txt"

du -sb "$PREP" | cut -f1 > "$EV/prep-du.after.txt"
du -sb "$DIAG" | cut -f1 > "$DEV/diag-du.after.txt"
df -B1 "$PREP" > "$EV/df.after.txt"
df -B1 "$DIAG" > "$DEV/df.after.txt"
{ ss -ltnp 2>/dev/null | grep -E '39417|39419' || echo "no-listener-on-39417-39419"; } > "$EV/ports.after.txt"
sha256sum "$PREP/runtime/host.sqlite" | cut -d' ' -f1 > "$EV/db.after.sha256"
sha256sum "$DIAG/runtime/host.sqlite" | cut -d' ' -f1 > "$DEV/db.after.sha256"
ls -l "$DIAG/runtime/" > "$DEV/db-files.after.txt"
rm -f "$EV/.session-token" "$DEV/.session-token"

echo "PREP bytes before/after: $(cat "$EV/prep-du.before.txt") / $(cat "$EV/prep-du.after.txt")"
echo "DIAG bytes: $(cat "$DEV/diag-du.after.txt")"
echo "ports: $(cat "$EV/ports.after.txt")"
for f in original-roots repo-var fixture-d1-30s; do
  echo "$f diff:"; diff "$EV/$f.before.txt" "$EV/$f.after.txt" | head -20 || true
done
echo "session tokens removed: $( [ -f "$EV/.session-token" ] && echo no || echo yes ) $( [ -f "$DEV/.session-token" ] && echo no || echo yes )"
