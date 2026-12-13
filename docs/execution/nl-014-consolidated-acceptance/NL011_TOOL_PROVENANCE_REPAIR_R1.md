# NL-011 renderer provenance repair R1

Date: 2026-12-13  
Baseline HEAD: `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`  
Status: implementation evidence only; readiness is not frozen or independently reviewed.

## Finding and bounded change

R7 correctly identified that `ProxyRenderer` returned `{ profile_id, version, argv_is_fixed }`, while the durable materialization row stored only plan, proxy and lineage. The worker therefore had the observed value but could not recover or prove it after restart.

The repair adds nullable internal SQLite column `tool_json`. `MaterializeService` now persists the renderer's returned tool identity in the same guarded SQL update as the proxy. Existing databases receive an additive `ALTER TABLE`; existing rows remain NULL and are never populated from the current machine. The public `narralens.materialization@1.0` response/schema is unchanged. No H5, provider, network, asset download or Host mutation was run.

## Evidence

| Check | Command | Result |
|---|---|---|
| TypeScript | `pnpm exec tsc --noEmit` | exit 0 |
| Materialization / worker / recovery | `pnpm exec vitest run --config vitest.config.ts tests/wave2/m3/materialization-store.test.ts tests/wave2/m3/materialize-service.test.ts tests/wave2/m3/lease-and-recovery.test.ts` | exit 0; 3 files, 63 tests |
| Whitespace | `git diff --check` | exit 0 |

The tests cover an old-schema database reopening without invented provenance, a real proxy-producing worker writing the observed tool identity, and lease/recovery behavior. Source hashes at this candidate:

| File | SHA-256 |
|---|---|
| `src/host/materialize/materialization-store.ts` | `e1b9314058d8b06357d0bcdbb008fd90c74b8c5153ccc887442c45f92ac045e0` |
| `src/host/materialize/materialize-service.ts` | `954133808aabf84ac9588d1eda5187d97e05f8eb5955792beebeecfc5de11f76` |
| `tests/wave2/m3/materialization-store.test.ts` | `cb307e8d3bc90707de61b078f36688303685cd806c4a692c236c81f5e04986ae` |
| `tests/wave2/m3/materialize-service.test.ts` | `057b3fe0dd884f7e9de87741a7a88f601ea85c93ad7bf94f17457537dc27c18b` |

## Decision and remaining gate

This closes only the production source/persistence defect for newly rendered proxies. It does not freeze NL-011 readiness, establish tool-lock identity for a future H5 run, or authorize H5. Existing rows remain explicitly unattributed. Before NL-011 may advance, the R7 readiness procedure must be rebuilt against the exact candidate, all required execution-time tool/environment receipts must exist, and a non-participant must independently review the frozen candidate. H5 remains `NO-GO / NOT_RUN` until its separate authorization gates pass.

The current worktree has extensive pre-existing dirty and untracked content. This repair has not been committed, staged, pushed, or used to clean/reset/stash the worktree.

## Historical review disposition

R1 was independently reviewed and returned `NOT PASS (BLOCKER=0 / MAJOR=1 / MINOR=0)`: completion/readiness and recovery paths did not require persisted tool identity. R2 supersedes this candidate with fail-closed completeness, readiness and recovery behavior. R1 and its captured evidence remain unchanged as historical evidence.
