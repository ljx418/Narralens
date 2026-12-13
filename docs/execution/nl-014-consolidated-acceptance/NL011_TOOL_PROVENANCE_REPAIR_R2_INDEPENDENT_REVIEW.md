# NL-011 renderer tool provenance repair R2 — independent review

Date: 2026-12-13  
Review scope: bounded R2 code repair only; no edits by reviewer.  
Result: **PASS — BLOCKER 0 / MAJOR 0 / MINOR 0**.

## Findings checked

1. All three gates require persisted `tool_json`: `MaterializationStore.isComplete`, recovery's complete-row decision in `resumeOrReset`, and `MaterializeService.#assertReady`.
2. The legacy-no-tool regression constructs a row with plan, proxy, lineage and proven facts but no tool identity, asserts it is incomplete, and asserts recovery returns it to `running`. The store regression rejects ready promotion until identity is recorded.
3. Proxy and renderer tool identity are persisted by one SQL `UPDATE` guarded to live states; the materialization service calls it for renderer output.
4. The schema migration is additive. Existing `tool_json` values remain NULL; there is no current-host backfill. The migration test checks the new column and NULL preservation. M4A's ready-row harness now supplies tool fixture identity.

## Review limits

This review is static and did not rerun the reported test commands. The 35-test and earlier 167-test command results are parent-captured receipts. The recovery regression directly tests the store recovery path; it does not reopen a database and run a full Host restart. This bounded review does not establish the complete NL-011 readiness or runtime/H5 gate. It also does not attribute tool provenance retroactively to rows already in `ready` before deployment; those remain unattributed.

## Source hashes reviewed

| File | SHA-256 |
|---|---|
| `src/host/materialize/materialization-store.ts` | `138808ddb1f36fa4f9b946152310268bd593f3f945ee12085262cf120c5a9739` |
| `src/host/materialize/materialize-service.ts` | `954133808aabf84ac9588d1eda5187d97e05f8eb5955792beebeecfc5de11f76` |
| `tests/wave2/m3/materialization-store.test.ts` | `1c7254e8f605fb86c8eff3be2be55d501723498c8612bc4b3017e555481008f4` |
| `tests/wave2/m3/materialize-service.test.ts` | `057b3fe0dd884f7e9de87741a7a88f601ea85c93ad7bf94f17457537dc27c18b` |
| `tests/wave2/m3/lease-and-recovery.test.ts` | `dd7d23463a46c47b0b22c1a65521101be67dc10ee99701726ea9bb2e92791667` |
| `tests/wave2/m4a/harness.ts` | `3bde32d51fccce4da3d60318a2da7b0a7d1fdab2fde9906bbbcb84c81d66bdc1` |

Disposition: bounded R2 repair review is PASS. NL-011 remains open pending full readiness rebuild, exact execution receipts, freeze and independent readiness review. H5 remains `NO-GO / NOT_RUN`.
