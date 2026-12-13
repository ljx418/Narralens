# NL-011 · claim observer — the acceptance design of the Round 9 findings

Task `task_4362877c4bb0` (dispatch `ctx_a97ecb2f802d`) · closing
`docs/execution/nl-014-consolidated-acceptance/NL011_CLAIM_OBSERVER_INDEPENDENT_REVIEW.md`
(**HOLD · B0 / M4 / m2**).

**This document is a DESIGN.** Nothing in it has been executed yet: MAIN's scheduling
message `msg_22d783b44956` holds the focused tests, the type checks and the mutation
collector until MAIN opens an explicit test window. Every command below is written as it
will be run, and every number that a run would produce is written as `NOT_RUN`.

---

## 1. The finding → the change → the case that can go red → the mutation

| finding | what was wrong | the change | the focused case | the mutation |
|---|---|---|---|---|
| **M1** | the refusals were not bound to ONE parked holder, to the window in which the round held it, or to the round's own waiters; `request_job_id` was never compared with the resolved `request_identity` | the verdict takes the round's `ClaimRoundFacts` (holder, park/release window, waiters) and refuses a refusal that is outside them; a named request has to BE the identity its durable input resolved to | `the real refusal is bound to the round's holder, its window and its waiter, and the waiter is really taken after the release` · `a named request whose job is not the resolved identity is red` · `a refusal behind another holder, outside the window, or for another job is not evidence` | `claim-verdict-ignores-the-parked-holder` · `claim-verdict-ignores-the-window` · `claim-verdict-ignores-a-named-job-mismatch` · `claim-verdict-ignores-a-waiter-that-was-not-queued` · `claim-verdict-ignores-a-waiter-that-was-never-taken` |
| **M2** | a background preview poll can produce a REAL `CAPACITY_EXHAUSTED`, and the verdict accumulated failure reasons over the WHOLE trace; the driver released the holder without waiting for the two real refusals | an unattributed call, a call that is not for one of the round's waiters, and a call outside the window are **DIAGNOSTICS**, never reasons; the driver waits, BOUNDED, for two distinct attributed producer roles WHILE the holder is still live, and only then releases | `a background poll around two real refusals is a diagnostic and does not redden the verdict` · `a direct claim by the round is observed but is not a producer's claim` | `claim-verdict-ignores-an-unattributed-call` · `claim-verdict-treats-a-background-poll-as-a-failure` |
| **M3** | the holder reader had no production occupancy constraint, the verdict compared the job id and the live flag only (no owner, no attempt), and the timestamp was taken BEFORE the connect and the SELECT | the reader uses the production occupancy predicate (`running`, or `cancel_requested` while it still holds a lease, with a lease owner), selects the owner and the attempt too, and judges liveness at the READ-BACK moment; the verdict compares the owner, the attempt and the expiry across the two reads | `the holder is the job that really occupies the shared budget, and only that one` · `a holder whose lease has expired is not a live holder` · `the holder's owner, state, attempt and expiry are checked on both sides of the call` | `observer-reads-a-non-occupying-job-as-the-holder` · `observer-counts-an-expired-lease-as-live` · `observer-reads-no-attempt` · `observer-reads-the-holder-once` · `claim-verdict-ignores-a-reused-holder-read` · `claim-verdict-ignores-a-changed-owner` · `claim-verdict-ignores-a-changed-attempt` · `claim-verdict-ignores-a-moved-expiry` |
| **M4** | `line.includes(site.call_site)` matched a path SUBSTRING, `.fake.ts` normalised onto the production path, and a distant ancestor frame was enough | the DIRECT call frame is parsed and compared to the FULLY RESOLVED path of the allowed module, for EQUALITY; the frame has to be one of the module's claim functions | `the caller is read from the DIRECT call frame, and only a Host producer counts` · `the production module and the request role have to agree, and the call has to bind to the producer's own input` | `observer-accepts-a-lookalike-path` · `observer-takes-an-ancestor-frame` · `observer-accepts-a-frame-that-is-not-a-claim` · `observer-ignores-the-producer-agreement` · `observer-ignores-the-durable-binding` |
| **m1** | the receipt's observer-test SHA (`68aa281f…`) did not match the file (`3e9a2f0e…`); the receipt covered 49 tests and nine mutations of an EARLIER file | the receipt, its `SHA256SUMS.txt` and the evidence are re-bound to the FINAL bytes; the collector's expectations are the reporter's own failing sets, compared for EXACT equality | every case above | every mutation above |
| **m2** | the driver patched the prototype BEFORE the `try`/`finally` that restores it, so a fault in the Host's construction or in the earliest ledger/evidence write left the production class patched | the install moved INSIDE the round's restoring scope, and the install itself goes through `installClaimObserver`, which puts the prototype back when the round's FIRST step throws | `a fault in the round's earliest evidence write puts the prototype back exactly, and the fault is re-thrown` · `a fault in the Host's construction puts the prototype back exactly, and the fault is re-thrown` · `the prototype is put back on the normal exit as well` · `the driver patches the prototype INSIDE the round's restoring scope` | `observer-install-does-not-restore-on-a-fault` · `observer-restore-does-not-restore` · `driver-installs-outside-the-restoring-scope` |

## 2. The fixture that was overwritten — RECOVERED, not remembered

The independent review recorded the observer test's SHA as
`3e9a2f0e69347054bbdb5c3d8ec65431af8d2ffda186aa4e22b90eff629c39d7`. The file on disk
was replaced by this task's rewrite, so the old bytes had to come back from somewhere
that could be CHECKED, not from memory.

They were recovered from the completed prior transcript
`/home/administrator/.claude/projects/-mnt-c-workSpace-videoWorkLine/7d38c747-f6dd-4e5d-baaf-bba62891ae42.jsonl`
by replaying that worker's `Write` and `Edit` tool calls against the file, in order. The
reconstruction's sha256 is
`3e9a2f0e69347054bbdb5c3d8ec65431af8d2ffda186aa4e22b90eff629c39d7` — the review's own
digest, exactly. It is kept at `/tmp/old-observer-test.ts` (27 397 bytes).

The recovery is therefore EVIDENCED, not asserted: the digest in the review is the
independent witness.

## 3. The commands, and what each one has to prove

Run in this order, in the repo root, ONLY inside MAIN's test window.

| # | command | exit that means ACCEPTED | what it proves |
|---|---|---|---|
| 1 | `npx vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-claim-observer.test.ts tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | `0` | the 23 observer cases and the verdict file's cases are green |
| 2 | `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit` | `0` | the nine lane modules type-check, observer and driver included |
| 3 | `npx tsc --noEmit` | `0` | the two focused test files type-check (the root tsconfig includes `tests/**`) |
| 4 | `python3 -I docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer-mutations.py --collect --out <tmp> --reports-dir <tmp>` | `0` | the collector's own bookkeeping works; the OBSERVED red sets are recorded without failing |
| 5 | `python3 -I docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer-mutations.py --out … --reports-dir …` | `0` | all 35 mutations are red in EXACTLY the expected set, and every file is restored byte for byte |
| 6 | the two focused files and the two type checks AGAIN | `0` / `0` / `0` | the tree is green again after the mutations, with the SAME bytes |
| 7 | `sha256sum -c SHA256SUMS.txt` in the archived H4 frozen inputs | `0` | the archived H4 bytes are untouched |
| 8 | `sha256sum -c SHA256SUMS.txt` in this evidence directory | `0` | the receipt's digests are the files' own |

Command 4 exists because the EXPECTED red sets have to be stated BEFORE the run that
proves them, or the collector would be grading itself. The expectations in the collector
were derived by reading the cases; command 4 confirms them against the reporter, and any
difference is a defect in the expectation, which is then corrected in the collector — and
the correction is recorded here, not silently.

## 4. How "it went red" is decided

The collector runs the focused file with `--reporter=json --outputFile=…` and reads the
REPORTER's own failing set. The expected set and the observed set have to be EXACTLY
equal:

* a case that stayed green is a failure of the mutation, even if the run exited 1;
* a failure that was not expected is a failure of the mutation, even if the expected case
  did go red;
* a file that could not even be collected is a broken build, not a red case.

The collector's own instrument (`nl011-v2-mutation-attribution.py`) has a self-test
(`nl011-v2-mutation-attribution-selftest.py`) which runs FIRST; if the instrument cannot
say what a red is, the collector says nothing about the rules it checks.

## 5. The restore cannot be interrupted

The mutated file is written back in a `finally`, and the write masks `SIGTERM` and
`SIGINT` while it runs, so a signal that arrives during the write is delivered AFTER the
bytes are back. The sha256 is checked after every restore, and a mismatch is a failure
of the run. A signal handler restores the in-flight file with the same masking.

## 5b. The evidence directory

```
nl011-claim-observer-evidence/
  RECEIPT.md              ← this round's receipt (written after the runs)
  SHA256SUMS.txt          ← this round's manifest (written after the runs)
  focused-tests.log       ← the runs of this round
  typecheck-driver.log
  typecheck-root.log
  mutation-collect.log    ← the collector's expectations, confirmed against the reporter
  mutation-run.log        ← the collector's real run: 35 mutations
  post-mutation-*.log     ← the same runs again, after the mutations
  claim-observer-mutations.json
  mutation-reports/       ← the raw reporter JSON and the console output of every mutation
  run-focused.sh          ← the runner that produces all of the above
  previous-round/         ← the PREVIOUS round's evidence, byte for byte
```

The previous round's evidence was MOVED, not rewritten: its own `SHA256SUMS.txt` still
verifies inside `previous-round/` (`sha256sum -c SHA256SUMS.txt` → 27/27 OK, exit 0),
which is how the previous archive is kept and proved at the same time. Its receipt's
digest (`217354b1692aabf9d24492fd6670bac855d283e3305243e62fc9214101a169b1`) is recorded
in this round's receipt.

## 6. The current bytes (at the time of writing)

| path | sha256 |
|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer.ts` | `3490645c66edf61cec99eedeabe60ecff5c9b0204b38025074594a9f02be8b1f` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | `5b85fc75373df4f6af1b1561904a35dd03b6c088d87aeff6704320c39387fd5b` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `46e0cc48ef06385c25c864b902c12dea1052b36ed0edfd6dc020253008fecab9` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts` | `7a674202f1581e973b53f4b971e05acf2461b9953b1aadadc1d15a557bac60ec` (unchanged) |
| `docs/execution/nl-011-queue-recovery/tsconfig.driver.json` | `19f463a098b21ac65c4d9327b697d6a4ba2b90260c57e7538226b8db21ace556` (unchanged) |
| `docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer-mutations.py` | `636b78979b4f59c2fca855e59eb2bf77dac7c4ff87335c43c7ee6859f2fc3a6e` (the scope note now names the THREE lane files it mutates, and `assert_scope()` checks every target path before a byte is written) |
| `docs/execution/nl-011-queue-recovery/nl011-claim-observer-baseline-triage.md` | `d97c07a831cf44680bf8d778804af354f6f63596ea4a1965c8c926634d026eb2` (the triage of the four red baseline cases) |
| `docs/execution/nl-011-queue-recovery/nl011-claim-observer-evidence/run-focused.sh` | `35ce92363854150fb62c04fa515daa6ee47773e420cd9617de9389e637d9febb` (fail-fast, stage by stage) |
| `tests/agent-driven/integration/nl-011-v2-claim-observer.test.ts` | `46b93483935c042d6663f47fbcceaab0e3354f73b2b2d86021a3fc558f9b81d6` |
| `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | `81bff5f1f9e20cfa32bf5895018b8fd6e009f952edbd475b73d1cab49c603a26` |

This document is the eleventh file of the change; its own digest is pinned in the receipt.

These are the bytes as they stand NOW. The receipt's digests are re-bound to the bytes
at the END, after the runs.

## 7. NOT RUN, and the gaps that stay open

* **H5 NOT RUN.** No preparation, no capture, no freeze, no signature, no acceptance
  round, no media, no 79-second evidence. The archived H4 evidence is untouched.
* The acceptance round ITSELF was not executed: the driver is not run, so the round's
  own `claim-observations.json` and `summary.json` block are NOT produced.
* The focused tests are the only execution evidence; they use an in-process SQLite
  fixture and the Host's own producers. They do not start a Host, a browser, a GPU or a
  candidate.
* The lane's LARGE mutation collector (`nl011-v2-guards-mutations.py`) was not run and is
  not touched by this task.
* The verdict's `required_roles` default is 2. The focused reconciliation case uses
  `required_roles: 1` because only ONE producer role can be driven in a focused test
  without the media stack; the two-role requirement is proved by the verdict's own case
  and by the driver's bounded wait, NOT by a focused two-role execution. This is stated
  rather than hidden.
* The `verdicts` module's own file (`nl011-v2-host-verdicts.test.ts`) is the lane's
  pre-existing test file; it was updated for the new verdict's signature and is listed
  in the receipt's changed paths.

## 8. The 35 mutations and the red set each one has to produce

These expectations were written BEFORE the run, from the cases themselves, and they are
the thing the collector compares the reporter's own failing set against. A difference is
recorded and corrected in the collector, never in the verdict of the run.

| mutation | the file it mutates | the cases it has to turn red |
|---|---|---|
| `observer-accepts-a-lookalike-path` | `nl011-v2-claim-observer.ts` | the caller is read from the DIRECT call frame, and only a Host producer counts |
| `observer-takes-an-ancestor-frame` | `nl011-v2-claim-observer.ts` | the caller is read from the DIRECT call frame, and only a Host producer counts |
| `observer-accepts-a-frame-that-is-not-a-claim` | `nl011-v2-claim-observer.ts` | the caller is read from the DIRECT call frame, and only a Host producer counts |
| `observer-ignores-the-producer-agreement` | `nl011-v2-claim-observer.ts` | the production module and the request role have to agree, and the call has to bind to the producer's own input |
| `observer-ignores-the-durable-binding` | `nl011-v2-claim-observer.ts` | the production module and the request role have to agree, and the call has to bind to the producer's own input, a real producer's call that cannot be bound to its own durable input is not attributed |
| `observer-reads-the-holder-once` | `nl011-v2-claim-observer.ts` | the observer delegates to the real method exactly once and writes down what the call returned, the holder's lease is read independently before and after the call, and both reads are kept, a REAL producer's claim behind a live holder is observed, attributed and refused with CAPACITY_EXHAUSTED, TWO DIFFERENT real producer roles really were refused behind the same live holder, the real refusal is bound to the round's holder, its window and its waiter, and the waiter is really taken after the release |
| `observer-reads-no-attempt` | `nl011-v2-claim-observer.ts` | a REAL producer's claim behind a live holder is observed, attributed and refused with CAPACITY_EXHAUSTED, the real refusal is bound to the round's holder, its window and its waiter, and the waiter is really taken after the release |
| `observer-reads-a-non-occupying-job-as-the-holder` | `nl011-v2-claim-observer.ts` | the holder is the job that really occupies the shared budget, and only that one |
| `observer-counts-an-expired-lease-as-live` | `nl011-v2-claim-observer.ts` | a holder whose lease has expired is not a live holder |
| `observer-forgets-the-identity` | `nl011-v2-claim-observer.ts` | a REAL producer's claim behind a live holder is observed, attributed and refused with CAPACITY_EXHAUSTED, TWO DIFFERENT real producer roles really were refused behind the same live holder, the real refusal is bound to the round's holder, its window and its waiter, and the waiter is really taken after the release |
| `observer-calls-the-real-method-twice` | `nl011-v2-claim-observer.ts` | the observer delegates to the real method exactly once and writes down what the call returned |
| `observer-invents-the-answer` | `nl011-v2-claim-observer.ts` | the observer delegates to the real method exactly once and writes down what the call returned |
| `observer-swallows-the-fault` | `nl011-v2-claim-observer.ts` | a real fault is recorded and re-thrown unchanged |
| `observer-install-does-not-restore-on-a-fault` | `nl011-v2-claim-observer.ts` | a fault in the round's earliest evidence write puts the prototype back exactly, and the fault is re-thrown |
| `observer-restore-does-not-restore` | `nl011-v2-claim-observer.ts` | a fault in the round's earliest evidence write puts the prototype back exactly, and the fault is re-thrown, a fault in the Host's construction puts the prototype back exactly, and the fault is re-thrown, the prototype is put back on the normal exit as well |
| `driver-installs-outside-the-restoring-scope` | `nl011-v2-materialize-host-driver.ts` | the driver patches the prototype INSIDE the round's restoring scope |
| `claim-verdict-always-ok` | `nl011-v2-materialize-host-verdicts.ts` | a direct claim by the round is observed but is not a producer's claim, the verdict is green only when two distinct producer roles really were refused behind a live holder, a refusal behind another holder, outside the window, or for another job is not evidence, a named request whose job is not the resolved identity is red, the holder's owner, state, attempt and expiry are checked on both sides of the call, a background poll around two real refusals is a diagnostic and does not redden the verdict, a missing or forged observer result is red, the waiter is only evidence when it really waited and was really taken afterwards, the real refusal is bound to the round's holder, its window and its waiter, and the waiter is really taken after the release, a real producer's call that cannot be bound to its own durable input is not attributed |
| `claim-verdict-accepts-one-role` | `nl011-v2-materialize-host-verdicts.ts` | the verdict is green only when two distinct producer roles really were refused behind a live holder |
| `claim-verdict-ignores-an-unattributed-call` | `nl011-v2-materialize-host-verdicts.ts` | a direct claim by the round is observed but is not a producer's claim, a background poll around two real refusals is a diagnostic and does not redden the verdict, a real producer's call that cannot be bound to its own durable input is not attributed |
| `claim-verdict-ignores-the-window` | `nl011-v2-materialize-host-verdicts.ts` | a refusal behind another holder, outside the window, or for another job is not evidence |
| `claim-verdict-ignores-the-parked-holder` | `nl011-v2-materialize-host-verdicts.ts` | a refusal behind another holder, outside the window, or for another job is not evidence |
| `claim-verdict-ignores-a-named-job-mismatch` | `nl011-v2-materialize-host-verdicts.ts` | a named request whose job is not the resolved identity is red |
| `claim-verdict-ignores-a-missing-holder-read` | `nl011-v2-materialize-host-verdicts.ts` | a missing or forged observer result is red, the holder's owner, state, attempt and expiry are checked on both sides of the call |
| `claim-verdict-ignores-a-reused-holder-read` | `nl011-v2-materialize-host-verdicts.ts` | the holder's owner, state, attempt and expiry are checked on both sides of the call |
| `claim-verdict-ignores-a-changed-owner` | `nl011-v2-materialize-host-verdicts.ts` | the holder's owner, state, attempt and expiry are checked on both sides of the call |
| `claim-verdict-ignores-a-changed-attempt` | `nl011-v2-materialize-host-verdicts.ts` | the holder's owner, state, attempt and expiry are checked on both sides of the call |
| `claim-verdict-ignores-a-moved-expiry` | `nl011-v2-materialize-host-verdicts.ts` | the holder's owner, state, attempt and expiry are checked on both sides of the call |
| `claim-verdict-ignores-an-unknown-call-site` | `nl011-v2-materialize-host-verdicts.ts` | the verdict is green only when two distinct producer roles really were refused behind a live holder |
| `claim-verdict-ignores-the-call-site-producer` | `nl011-v2-materialize-host-verdicts.ts` | the verdict is green only when two distinct producer roles really were refused behind a live holder |
| `claim-verdict-ignores-the-call-site-path` | `nl011-v2-materialize-host-verdicts.ts` | the verdict is green only when two distinct producer roles really were refused behind a live holder |
| `claim-verdict-ignores-the-occupancy` | `nl011-v2-materialize-host-verdicts.ts` | the verdict is green only when two distinct producer roles really were refused behind a live holder |
| `claim-verdict-treats-a-background-poll-as-a-failure` | `nl011-v2-materialize-host-verdicts.ts` | a background poll around two real refusals is a diagnostic and does not redden the verdict |
| `claim-verdict-ignores-a-waiter-that-was-not-queued` | `nl011-v2-materialize-host-verdicts.ts` | the waiter is only evidence when it really waited and was really taken afterwards |
| `claim-verdict-ignores-a-waiter-that-was-never-taken` | `nl011-v2-materialize-host-verdicts.ts` | the waiter is only evidence when it really waited and was really taken afterwards |
| `claim-verdict-ignores-a-refusal-that-is-not-a-capacity-refusal` | `nl011-v2-materialize-host-verdicts.ts` | a missing or forged observer result is red |

## 9. The window, and where it stopped

The test window opened on 2026-12-10. The runner was made fail-fast first — a non-zero
baseline stops the run, a non-zero collect stops the mutations, a non-zero mutation run
stops the re-runs, and every log is kept — and then it was run once, serially, under a
2-CPU cap (`taskset -c 0,1`) and a 2 GiB RSS watchdog on the whole process group.

The FIRST attempt was RED (`focused-tests.log` exit 1, 4 of 64 cases) and the guard
stopped it there, with the type checks, the collect and the 35 mutations NOT RUN. The
four red cases were triaged without patching anything
(`nl011-claim-observer-baseline-triage.md`); MAIN accepted the triage as fixture-only,
and the four fixtures were fixed. The first attempt's logs are kept as
`first-attempt-focused-tests.log` and `first-attempt-resources.log`.

The SECOND attempt is the one that counts:

| step | exit |
|---|---|
| `focused-tests.log` (the baseline) | **0** |
| `typecheck-driver.log` | **0** |
| `typecheck-root.log` | **0** |
| `mutation-collect.log` | **0** |
| `mutation-run.log` (the 35 mutations) | **1** |
| the post-mutation re-runs | NOT RUN — the guard stopped after the mutations |

**35 mutations: 33 kills, 0 survivors, 2 mismatches.** All 35 were restored byte for
byte, and the three lane sources carry the same digests after the run as before it.
The two mismatches, unpatched, for the independent review:

* `observer-forgets-the-identity` — expected 3 red cases, observed 2; the two-role case
  does not witness the resolved identity;
* `claim-verdict-treats-a-background-poll-as-a-failure` — expected 1 red case,
  observed 3; the two extra reds are TRUE positives (both cases assert the "not for one
  of the round's own waiters" diagnostic, which this mutation removes) and the
  expected set in the collector was under-derived.

**Still NOT RUN, explicitly:** the post-mutation re-runs (stage 4), so the tree's
greenness AFTER the mutations is not re-proven by a run — the restoration proof is the
byte-identity of the sources; the acceptance round itself (the driver is not run, so no
`claim-observations.json` and no `summary.json`); **H5 NOT RUN** — no preparation, no
capture, no freeze, no signature, no execute, no media, no 79-second evidence; the
archived H4 evidence is untouched (`sha256sum -c SHA256SUMS.txt` in the H4 archive:
7/7 OK, exit 0). No commit, no reset, no stash.

The receipt of this round is `nl011-claim-observer-evidence/RECEIPT.md`, with
`SHA256SUMS.txt` (121 entries, verified from the repo root, exit 0). The previous
round's evidence is in `previous-round/` and still verifies there (27/27, exit 0).
