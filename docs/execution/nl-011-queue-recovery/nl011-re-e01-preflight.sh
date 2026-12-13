#!/bin/sh
# Round E preflight: containment baselines, tooling, ports, provider locality.
# Same roots and same guard as round D, so the before/after manifests are comparable.
set -eu
PREP=/tmp/nl011-v2run.iwXHIy
EV="$PREP/evidence/round-e"
REPO=/mnt/c/workspace/videoworkline/Narralens-agents/main-integration
mkdir -p "$EV"

node --no-warnings "$PREP/scripts/c01-guard-manifest-abs.mjs" \
  /home/administrator/.local/state/nl010-live-d43749afa54e \
  /home/administrator/.local/state/narralens-v1-personal-film-001 > "$EV/original-roots.before.txt"
node --no-warnings "$PREP/scripts/manifest.mjs" "$REPO/var" > "$EV/repo-var.before.txt"
node --no-warnings "$PREP/scripts/manifest.mjs" "$REPO/fixtures/d1-30s" > "$EV/fixture-d1-30s.before.txt"

du -sb "$PREP" | cut -f1 > "$EV/prep-du.before.txt"
sha256sum "$PREP/runtime/host.sqlite" | cut -d' ' -f1 > "$EV/db.before.sha256"
df -B1 "$PREP" > "$EV/df.before.txt"
{ command -v ffmpeg; ffmpeg -version | head -1; command -v ffprobe; ffprobe -version | head -1; } > "$EV/ffmpeg.before.txt"
{ ss -ltnp 2>/dev/null | grep -E '39417|39418|39419' || echo "no-listener-on-39417-39419"; } > "$EV/ports.before.txt"
git -C "$REPO" rev-parse HEAD > "$EV/git-head.txt"
git -C "$REPO" status --porcelain | wc -l > "$EV/git-status-count.txt"

# The source parity of the isolated tree against the product worktree, before this round
# applies anything. Round D recorded seven files; this round records the same seven plus
# the new module, and the whole-tree diff, so a reader can see exactly which bytes differ.
for f in src/host/server.ts src/host/materialize/materialize-service.ts \
         src/host/materialize/comparison-identity.ts src/host/materialize/binding-service.ts \
         src/host/materialize/proxy-renderer.ts src/host/materialize/native-plan-builder.ts \
         src/host/m5/comparison-replay-service.ts src/host/start.ts; do
  if [ -f "$REPO/$f" ]; then sha256sum "$REPO/$f"; fi
  if [ -f "$PREP/repo/$f" ]; then sha256sum "$PREP/repo/$f"; fi
done > "$EV/source-parity.before.txt"

diff -rq "$REPO/src" "$PREP/repo/src" > "$EV/src-diff.before.txt" 2>&1 || true

# The provider the classic Host would use for a *new* comparison. In this isolated tree it
# is a local fake runner, so even an accidental proposal call costs nothing.
printf 'claude shim -> ' > "$EV/provider-locality.txt"
cat "$PREP/bin/claude" >> "$EV/provider-locality.txt"
printf 'fake runner present: ' >> "$EV/provider-locality.txt"
test -f "$PREP/repo/tests/fixtures/fake-runner.mjs" && echo yes >> "$EV/provider-locality.txt" || echo no >> "$EV/provider-locality.txt"

echo "PREP bytes: $(cat "$EV/prep-du.before.txt")"
echo "git HEAD: $(cat "$EV/git-head.txt")  dirty entries: $(cat "$EV/git-status-count.txt")"
echo "ports: $(cat "$EV/ports.before.txt")"
echo "manifest lines: roots=$(wc -l < "$EV/original-roots.before.txt") repo_var=$(wc -l < "$EV/repo-var.before.txt") fixtures=$(wc -l < "$EV/fixture-d1-30s.before.txt")"
echo "src differences against the product worktree (before):"
cat "$EV/src-diff.before.txt"
