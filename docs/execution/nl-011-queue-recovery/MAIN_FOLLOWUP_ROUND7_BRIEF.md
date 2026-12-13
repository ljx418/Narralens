# NL-011 round7 follow-up brief for Claude

Round6 worker task is complete. MAIN reviewed its receipt and current source. Continue the same NL-011 lane, using a fresh focused follow-up task.

## Required corrections before any candidate freeze

1. **Exact negative-control count.** `runMalformedBindingNegative` already records the selected proposal segments, but `MalformedBindingFacts` / `judgeMalformedBinding` currently accept any `\d+` in the Job reason. Carry the expected proposal segment count into the verdict and require exactly `The proposal has ${count} segment(s) and 1 binding(s); they must correspond one to one`. Reject a count mismatch, a wrong binding count, unrelated `UNSUPPORTED_EDIT`, and unrelated failed/stale causes. Add a direct wrong-count negative test and a red mutation that proves the judge rejects the mismatch.
2. **Exact positive clip mapping.** In `tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts`, the production Binder + NativePlanBuilder path checks only clip count, total frames, and hash length. Compare every `plan.clips[i]` against the corresponding selected proposal segment and binding: segment identity, asset identity, asset digest, source half-open frame range, timeline half-open frame range, and order. Derive exact fields from the production types. Add field/order mutations or equivalent direct negative assertions proving a wrong mapping goes red.
3. **Scope language.** Keep `asset_requirement_ids` semantic matching explicitly NOT VERIFIED / out of this seam unless a current contract requires it. Do not claim requirement-to-asset semantic matching passed.

## Verification and candidate boundaries

- The 41-mutation harness has completed; its report has 41 rows with `exit_code=1`, `restored=true`, and no missed red cases. Do not overlap any further mutation run with the clean Vitest suite or typecheck.
- Run only the relevant focused tests and both NL-011/root TypeScript checks serially after edits. Record the command, exit code, and logs. Then run the mutation checks covering the new predicates, serially, and verify all touched bytes restore.
- Because these corrections change the copied runtime/guarded test closure, do not re-use the round6 prep copy as authoritative. Build a fresh candidate identity and prep/capture in a new isolated `h2` root. Capture must remain `independently_frozen=false`; run PLAN only, do not set `NL011_ACCEPTANCE_EXECUTE`.
- Preserve candidate g and round6 h captures/evidence verbatim; do not commit, push, reset, stash, clean, execute, or freeze.
- Update the receipt with hashes and honest evidence boundaries, then send `worker_done`. Stop for MAIN fixed-snapshot review and an independent review; do not self-sign NL-011 PASS.
