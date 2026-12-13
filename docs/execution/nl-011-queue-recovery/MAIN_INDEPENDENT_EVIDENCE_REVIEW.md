# NL-011 Round 8 evidence review (MAIN)

Date: 2026-12-10

## Scope

Read-only review of the Round 8 evidence package and the h3 candidate preparation. This is not an NL-011 acceptance, candidate freeze, execution authorization, or phase PASS.

## Verified evidence

- `round8-evidence/SHA256SUMS.txt` verifies all 27 listed entries. The manifest SHA-256 is `c3a6f1925b5d9a165e15248174725061148631205df4e27bf78b5e33b496a258`.
- The final mutation report contains 61 unique mutations, zero top-level failures, and records restoration and exact attribution for each item. Its SHA-256 is `81750f5134b0bef08307a8d3b6e853efcb2f14d820e71eed828ba6a465d24015`.
- Focused validation reports 9 files / 123 tests passing; the scoped TypeScript checks exit 0.
- The h3 candidate capture is unsigned (`independently_frozen=false`, `frozen_by=null`). The h3 driver PLAN has 18 passing checks and one expected refusal: no independent acceptance has frozen the source bytes. It explicitly states that the round was not run.
- The first readback failure is retained. The corrected read-only candidate and prep readbacks both exit 0 and agree on the ledger digest and row counts. This addresses readback only; it does not remove the independent-freeze refusal.

## Wording ambiguity

`round8-evidence/h3-closure-mutations.log` ends with: “every mutation was caught, every byte was restored, and the PLAN is green again.” The first two clauses are supported by the per-mutation records. The last clause is ambiguous and conflicts with `h3-driver-plan.log`, which still reports the independent source-freeze refusal. Interpret “PLAN is green again” only as the mutation-restoration check returning to its pre-mutation state; it must not be read as the h3 execution PLAN passing. The captured log is preserved unchanged.

## Limits and disposition

The package itself discloses that real Host per-clip asset/digest mapping, `asset_requirement_ids` semantics, and shared-worktree write exclusivity are not fully proven. This review does not upgrade those claims. No blocker or major issue was found in the reviewed evidence, but the unsigned source pin and the disclosed limits remain open. NL-011 and the NL-010–NL-014 sequence are not declared complete here.
