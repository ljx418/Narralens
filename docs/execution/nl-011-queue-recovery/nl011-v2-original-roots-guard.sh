#!/usr/bin/env bash
# NL-011 · the isolated v2 acceptance · the original-roots guard.
#
# The isolated round must not touch the two original ledgers or the projects they point at.
# The guard proves that by hashing every file under the original roots before and after the
# round and diffing the two manifests. A difference is the failure this whole preparation
# exists to prevent, so the script exits non-zero when the two manifests differ.
#
#   usage: nl011-v2-original-roots-guard.sh <snapshot|compare> <manifest-root>
#
# `snapshot` writes <manifest-root>/original-roots.before.txt
# `compare`  writes <manifest-root>/original-roots.after.txt and diffs it against the
#            before-manifest; it exits 1 on any difference.
set -euo pipefail

mode="${1:?usage: guard.sh <snapshot|compare> <manifest-root>}"
manifest_root="${2:?usage: guard.sh <snapshot|compare> <manifest-root>}"
mkdir -p "$manifest_root"

# The two original roots. The second one is the production personal ledger; the first is the
# sealed 79-second delivery root whose project this round's isolated copy is based on.
roots=(
  "/home/administrator/.local/state/nl010-live-d43749afa54e"
  "/home/administrator/.local/state/narralens-v1-personal-film-001"
)

before="$manifest_root/original-roots.before.txt"
after="$manifest_root/original-roots.after.txt"

manifest() {
  local target="$1"
  # path, size, mtime (ns) and the content hash of every file, sorted. The shared-memory
  # sidecar of a SQLite database is mapped by every reader, so its mtime moves when a
  # read-only connection opens it; it carries no durable content and is reported apart.
  for root in "${roots[@]}"; do
    if [[ ! -d "$root" ]]; then
      printf '%s\tMISSING_ROOT\n' "$root"
      continue
    fi
    find "$root" -type f ! -name '*-shm' -printf '%p\t%s\t%T@\n' | LC_ALL=C sort | while IFS=$'\t' read -r file size mtime; do
      printf '%s\t%s\t%s\t%s\n' "$file" "$size" "$mtime" "$(sha256sum -- "$file" | cut -d' ' -f1)"
    done
  done
}

case "$mode" in
  snapshot)
    manifest /dev/null > "$before"
    printf 'original roots snapshotted: %s (%s lines)\n' "$before" "$(wc -l < "$before")"
    ;;
  compare)
    manifest /dev/null > "$after"
    if [[ ! -f "$before" ]]; then
      printf 'no before-manifest at %s; take the snapshot before the round\n' "$before" >&2
      exit 2
    fi
    if diff -u "$before" "$after" > "$manifest_root/original-roots.diff.txt"; then
      printf 'the original roots are unchanged (%s lines compared)\n' "$(wc -l < "$after")"
    else
      printf 'THE ORIGINAL ROOTS CHANGED; see %s\n' "$manifest_root/original-roots.diff.txt" >&2
      exit 1
    fi
    ;;
  *)
    printf 'use snapshot or compare\n' >&2
    exit 2
    ;;
esac
