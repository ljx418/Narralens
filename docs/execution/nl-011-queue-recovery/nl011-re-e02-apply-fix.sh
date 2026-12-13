#!/bin/sh
# Apply the product fix to the isolated tree, and record exactly which bytes ran.
#
# The fix is two product files: the new private module and the two call sites in the
# service. They are copied byte for byte from the product worktree, so the host that runs
# below is the product's own code and not a hand-patched copy of it.
#
# Every other file stays at the bytes round D ran with. The four files listed in
# src-diff.before.txt belong to other lanes (the browser panel and the cover lane); they
# are not on the materialize path and are left alone on purpose.
set -eu
PREP=/tmp/nl011-v2run.iwXHIy
EV="$PREP/evidence/round-e"
REPO=/mnt/c/workspace/videoworkline/Narralens-agents/main-integration

for f in src/host/materialize/comparison-identity.ts src/host/materialize/materialize-service.ts; do
  {
    echo "### $f"
    echo "-- product worktree"
    sha256sum "$REPO/$f"
    echo "-- isolated tree before"
    if [ -f "$PREP/repo/$f" ]; then sha256sum "$PREP/repo/$f"; else echo "(absent)"; fi
  } >> "$EV/fix-application.txt"
  cp "$REPO/$f" "$PREP/repo/$f"
  {
    echo "-- isolated tree after"
    sha256sum "$PREP/repo/$f"
    echo
  } >> "$EV/fix-application.txt"
done

diff -rq "$REPO/src" "$PREP/repo/src" > "$EV/src-diff.after.txt" 2>&1 || true

# The seven files round D proved byte-identical, re-proved now, plus the new module.
for f in src/host/server.ts src/host/materialize/materialize-service.ts \
         src/host/materialize/comparison-identity.ts src/host/materialize/binding-service.ts \
         src/host/materialize/proxy-renderer.ts src/host/materialize/native-plan-builder.ts \
         src/host/m5/comparison-replay-service.ts src/host/start.ts; do
  if [ -f "$REPO/$f" ]; then sha256sum "$REPO/$f"; fi
  if [ -f "$PREP/repo/$f" ]; then sha256sum "$PREP/repo/$f"; fi
done > "$EV/source-parity.after.txt"

echo "applied. remaining src differences against the product worktree:"
cat "$EV/src-diff.after.txt"
