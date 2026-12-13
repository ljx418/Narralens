# NL-011 renderer tool provenance repair R2

Date: 2026-12-13  
Baseline HEAD: `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`  
Status: bounded implementation and independent code review PASS; NL-011 readiness remains open.

## Why R2 exists

The R1 implementation persisted the renderer-returned tool identity with a newly created proxy, but its independent review found a MAJOR: completion/readiness and recovery paths did not require the identity. A pre-existing or directly populated proxy row could therefore be treated as complete without renderer provenance. R1 is retained as historical evidence and is not represented as passing.

## R2 bounded repair

- `tool_json` remains an additive nullable internal column. Existing rows are not backfilled from the current host.
- `MaterializeService` persists the actual `{profile_id, version, argv_is_fixed}` returned by the renderer atomically with the proxy under the state guard.
- `MaterializationStore.isComplete` requires tool provenance.
- `resumeOrReset` treats a proxy without tool provenance as incomplete, requeues it for rendering, and preserves the existing proxy until a replacement is produced.
- `#assertReady` refuses readiness when renderer identity is missing.
- Regression tests cover legacy schema migration, worker persistence, ready refusal, and recovery of a legacy proxy row without promotion.
- The public `narralens.materialization@1.0` contract is unchanged. No H5, provider, network, asset download, Host mutation, or heavy render was run.

## Evidence

| Check | Command | Result |
|---|---|---|
| TypeScript | `pnpm exec tsc --noEmit` | exit 0; captured at `NL011_TOOL_PROVENANCE_R2/typecheck.*` |
| Store + recovery final-candidate tests | `pnpm exec vitest run --config vitest.config.ts tests/wave2/m3/materialization-store.test.ts tests/wave2/m3/lease-and-recovery.test.ts` | exit 0; 2 files, 35 tests; captured stdout/stderr/exit under `NL011_TOOL_PROVENANCE_R2/` |
| Broader M3/M4A focused regression before the final dedicated recovery assertion | `pnpm exec vitest run --config vitest.config.ts tests/wave2/m3/materialization-store.test.ts tests/wave2/m3/materialize-service.test.ts tests/wave2/m3/lease-and-recovery.test.ts tests/wave2/m4a` | exit 0; 12 files, 167 tests |
| Whitespace | `git diff --check` | exit 0 |

### Final source hashes

| File | SHA-256 |
|---|---|
| `src/host/materialize/materialization-store.ts` | `138808ddb1f36fa4f9b946152310268bd593f3f945ee12085262cf120c5a9739` |
| `src/host/materialize/materialize-service.ts` | `954133808aabf84ac9588d1eda5187d97e05f8eb5955792beebeecfc5de11f76` |
| `tests/wave2/m3/materialization-store.test.ts` | `1c7254e8f605fb86c8eff3be2be55d501723498c8612bc4b3017e555481008f4` |
| `tests/wave2/m3/materialize-service.test.ts` | `057b3fe0dd884f7e9de87741a7a88f601ea85c93ad7bf94f17457537dc27c18b` |
| `tests/wave2/m3/lease-and-recovery.test.ts` | `dd7d23463a46c47b0b22c1a65521101be67dc10ee99701726ea9bb2e92791667` |
| `tests/wave2/m4a/harness.ts` | `3bde32d51fccce4da3d60318a2da7b0a7d1fdab2fde9906bbbcb84c81d66bdc1` |

## Gate and limits

The bounded R2 code repair was independently reviewed PASS against the exact source hashes (review: `NL011_TOOL_PROVENANCE_REPAIR_R2_INDEPENDENT_REVIEW.md`). This only closes the renderer provenance code defect; it does not close NL-011's full readiness/DAG/runtime/tool/path/source-lock/CAND-PREP evidence. R7 remains historical, H5 remains `NO-GO / NOT_RUN`, and no PLAN/freeze/EXECUTE/H5 action is authorized by this repair.

The worktree was already extensively dirty before this repair. These changes were not staged, committed, pushed, reset, cleaned, or stashed.
