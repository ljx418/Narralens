# NL-011 Round 9 implementation brief — repair the acceptance composition

Owner: ClaudeCode implementation lane; MAIN owns candidate review, source-pin freeze and any controlled execution decision.

## Context and immutable prior result

Round 8 h3 candidate `nl011-v2-candidate-d4f4308c0085ba2f` was frozen and run once. Its execution exited 1 and proved the four-producer contention scenario did **not** occur. Preserve h3 and all logs/database states; never rerun h3. Failure evidence:

- `round8-freeze/controlled-execute.log` (driver exit 1; SHA-256 `bdc18b0beae60d95bf8db4aa4cd07f40e4dc04728e9735d7272ecc985b64e7f7`)
- `round8-freeze/post-execute-ledger-readback.log`
- Prep DB after run: `/tmp/nl011-v2prep.2026-12-10h3/runtime/host.sqlite`, SHA-256 `4ccf450c1cc4eb6cd8299c2d00e266706d616dd5d3bc5338f177653f0706fcce`
- Candidate DB was not run/changed: `/tmp/nl011-v2cand.2026-12-10h3/runtime/host.sqlite`, SHA-256 `20d858b2c0f4110850c3a19263bb6918adff172eba612107336cc1f8e8e0059f`

The report identified the concrete acceptance-composition gap: created project A had only the `brief` input (`input_refs=0`), so the real created-task route lacked the required script/storyboard facts and produced no task job; consequently the Host preview worker had no `SOURCE_ONLY` output and produced no preview job. Materialization did settle. Do not treat this as proof of a production bug without tracing the real route and minimum valid request contract.

## Required work

1. Read the h3 failure log, post-execute ledger readback, round8 receipt, driver, route contracts and existing task/preview tests.
2. Trace the real v2 project/task path to define the smallest valid project-A content state and request that produces one real created-task job and a `SOURCE_ONLY` package. Supply required brief, script and storyboard references/facts through real public/internal production entry points; do not insert fake jobs or directly write job/state tables.
3. Ensure that successful task output triggers the actual Host preview worker and its real preview job. Keep materialize as its own producer. The controlled lane must observe four distinct producer roles contending for the shared capacity-one lease.
4. Add targeted tests/guards that fail if any producer is missing, has no owned job/output, if task/preview inputs are incomplete, or if waiters accrue attempts/leases. Retain exact binding/refusal negative controls and DB before/after attribution.
5. Build a **fresh** candidate/prep identity (h4), run focused tests, exact mutations, type checks, candidate capture and PLAN only. Capture every command's actual exit and file hashes. Do not freeze or execute h4; hand it to MAIN for an independent review.
6. Keep changes limited to the acceptance driver, its fixtures/contracts/tests and round9 evidence/docs unless tracing proves a specific production defect. If a production code change is necessary, document why, add a focused regression, and keep the bounded scope.

## Constraints

- No changes to h3, h2, g, f, prior evidence, the 79-second or 21:43 video artifacts, or user files.
- No `NL011_ACCEPTANCE_EXECUTE=1`; no freeze/signature; no media rendering, GPU/provider calls, browser/UI, production root, or desktop/focus interaction.
- Keep mutation runs serial, preserve restoration evidence, and never share a mutable candidate with another lane.
- Do not claim NL-011 or any stage PASS. State unverified actual Host per-clip mapping, `asset_requirement_ids` semantics, and shared-worktree exclusivity honestly.
- If ClaudeCode reports 429, stop this task and return the exact state; do not switch to self-implementation.

## Deliverables

- Round9 receipt with root cause and file map.
- New candidate and prepared DB identities plus hashes.
- Focused tests, exact mutation attribution/restoration results, typechecks, unsigned capture and PLAN, with one actual exit code per command.
- Evidence manifest with verified hashes.
- Independent review request/result path and precise remaining limits.
