# NL-011 claim observer · the focused baseline triage

The window's first stage was RED (exit 1) and the fail-fast guard stopped the run where
it was, so the 35 mutations, the collect and the post-mutation re-runs were NOT RUN and
no load was spent on them. This is the triage of the four red cases: what each one is,
where it comes from, and the smallest candidate fix. **Nothing was patched** — no
production file, no test file, no collector.

Everything below is stated against the bytes that are on the disk NOW, and every line
number is a line number of those bytes.

## 0. What the window did, and what it did not do

| | |
|---|---|
| the runner | `docs/execution/nl-011-queue-recovery/nl011-claim-observer-evidence/run-focused.sh` (sha `35ce92363854150fb62c04fa515daa6ee47773e420cd9617de9389e637d9febb`) |
| stage 1 | `focused-tests.log` — **exit 1** (sha `30cb7fe8a9941fbd9081546844b6bb7b8790970e8af005431c4faf93ed9913cc`) |
| stage 1, the rest | `typecheck-driver.log`, `typecheck-root.log` — **NOT RUN** (the guard stopped at the first failure) |
| stage 2 | `mutation-collect.log` — **NOT RUN** |
| stage 3 | the 35 mutations — **NOT RUN** |
| stage 4 | the post-mutation re-runs — **NOT RUN** |
| the guard | `run-focused.sh:85-87` — a non-zero baseline stops the run; `:92-94` a non-zero collect stops the mutations; `:99-100` a non-zero mutation run stops the re-runs; every log is kept |

The three lane sources are **byte-identical before and after** the window, which is the
proof that the mutations did not run and did not touch them:

```
3490645c66edf61cec99eedeabe60ecff5c9b0204b38025074594a9f02be8b1f  nl011-v2-claim-observer.ts
5b85fc75373df4f6af1b1561904a35dd03b6c088d87aeff6704320c39387fd5b  nl011-v2-materialize-host-verdicts.ts
46e0cc48ef06385c25c864b902c12dea1052b36ed0edfd6dc020253008fecab9  nl011-v2-materialize-host-driver.ts
7a674202f1581e973b53f4b971e05acf2461b9953b1aadadc1d15a557bac60ec  nl011-v2-freeze.ts                (unchanged)
19f463a098b21ac65c4d9327b697d6a4ba2b90260c57e7538226b8db21ace556  tsconfig.driver.json              (unchanged)
```

The focused files and the collector:

```
46b93483935c042d6663f47fbcceaab0e3354f73b2b2d86021a3fc558f9b81d6  tests/…/nl-011-v2-claim-observer.test.ts   23 cases: 19 green, 4 red
81bff5f1f9e20cfa32bf5895018b8fd6e009f952edbd475b73d1cab49c603a26  tests/…/nl-011-v2-host-verdicts.test.ts     41 cases: all green
636b78979b4f59c2fca855e59eb2bf77dac7c4ff87335c43c7ee6859f2fc3a6e  nl011-v2-claim-observer-mutations.py      scope: 3 files, 35 mutations
8804db5f98fa1d06259aa7f66d3f5a7ef8a1396e0a8da73be1ddca7ce3e4e3b7  nl011-v2-mutation-attribution-selftest.py (unchanged)
```

The collector's scope note now says what it does: it mutates **THREE** lane source files
— the observer (15), the verdicts (19) and the driver (1) — and `assert_scope()` checks
every mutation's target path against those three before a single byte is written; a
target outside them aborts with exit 1.

One temporary probe (`tests/…/nl-011-v2-probe.test.ts`) was written to see what
`classifyClaimCaller` actually returns, and **deleted** right after; it is not in the
tree.

### The resources of the window

| | before (19:55:54) | after (19:56:08) |
|---|---|---|
| free (MB) | used 6919 / available 8950 | used 5974 / available 9895 |
| swap | 2351 used of 4096 | 2351 used of 4096 |
| df | `C:\ 1.9T, 170G free, 91%` | the same |
| the evidence | 140 K | 152 K |

The window took 14 seconds. The peak RSS of the processes in it: **node 729 MB** (the
vitest worker), **python 62 MB** (the runner). Nothing grew abnormally — the memory
available went UP after the run, and no process kept growing between two samples.

## 1. The four red cases

### A · "the caller is read from the DIRECT call frame, and only a Host producer counts"

* red at `nl-011-v2-claim-observer.test.ts:339`, and the same mistake stands at `:344`,
  `:346`, `:349`, `:353`, `:357`, `:359` — seven call sites, only the first is reached
* **class: a test/fixture expectation error — the assertion's parentheses are wrong.
  NOT a production defect.**

`classifyClaimCaller` (`nl011-v2-claim-observer.ts:382`) returns a plain
`ClaimCallerAttribution` (`nl011-v2-claim-observer.ts:301-313`: `attributed`,
`call_site`, `producer`, `direct_path`, `direct_function`, `problem`). A probe with the
very same argument as the failing line returned:

```
{"attributed":false,"call_site":null,"producer":null,
 "direct_path":"/repo/tests/agent-driven/integration/x.test.ts",
 "direct_function":"Object.<anonymous>",
 "problem":"the direct caller is not one of the production producer modules"}
```

— exactly what the fixture wants to assert. The failure is the placement of the
matcher: `.toMatchObject` is a matcher of `expect()`, not a property of the value, and
the fixture calls it on the value:

```
expect(classifyClaimCaller("…")            // ← the matcher is called on the VALUE
  .toMatchObject({ attributed: false, … }));
```

The same file gets it right at `:362-365` (`expect(classifyClaimCaller([…].join("\n"))).toMatchObject(…)`),
which is the in-file proof of the intended form.

**smallest candidate fix (NOT applied):** move the closing parenthesis of
`expect(classifyClaimCaller(…))` in front of `.toMatchObject` in the seven call sites.

### B · "the verdict is green only when two distinct producer roles really were refused behind a live holder"

* red at `nl-011-v2-claim-observer.test.ts:760-765`
* **class: a test/fixture expectation error. NOT a production defect, and NOT an
  assertion-priority error — the reason the fixture wants is unreachable BY DESIGN at
  that point.**

The observation under assertion names `request_job_id: "job_materialize"` and resolves
to `request_identity: "job_somebody_else"`. The verdict looks the waiter up **by the
resolved identity** (`nl011-v2-materialize-host-verdicts.ts:622`); `job_somebody_else`
is not one of the round's waiters, so the refusal is recorded as a DIAGNOSTIC
(`:623-626`, "the refusal was not for one of the round's own waiters") and the loop
continues — `claimRefusalProblems` (`:413`, called at `:638`) is never reached, and with
it the two rules the fixture had in mind:

* `:447-450` — the named job and the resolved identity are not the same job;
* `:451-458` — the identity is not a durable job of that producer.

That the refusal is a diagnostic and not a reason is the design's own wording: the
diagnostics are documented as "a background poll, a call outside the holder's window, a
call for a job that is not one of the round's waiters" (`:391-400`). The same rule is
covered by a passing case at `nl-011-v2-claim-observer.test.ts:832-834` (identity
`job_other` → the same diagnostic), so the path is alive; the failing assertion simply
asked a reason for a case the design answers with a diagnostic.

The `only 1 producer role(s) …` line in the output is **not** a summary that covered the
expected reason: the diagnosed refusal never entered `qualifying`, and the role count
(`:647-650`) is appended for that very reason. The role count is a consequence, not a
mask.

**On MAIN's question — check the diagnostics, or change the logic?** Check the
**diagnostics**. Moving the durable-binding rule in front of the waiter filter would
redden a round because of a background poll that has nothing to do with it: `:451-452`
("the invocation could not be joined to the producer's own durable input") is precisely
the signature of a poll with no durable input, and the review forbids counting such a
poll as a real refusal. The waiter filter is what keeps a poll a diagnostic.

**smallest candidate fix (NOT applied):** assert the diagnostic for this observation
(`…diagnostics.map(…).join(" ")` contains "was not for one of the round's own waiters"),
and cover the durable-join rule with a fixture that can actually reach it — an identity
that IS one of the round's waiters of that producer but is NOT in
`producer_owned_jobs[producer]` — which yields "… is not a durable job of materialize".

**residual observation (not a defect):** when the identity is not a waiter, the rule
"the named job and the resolved identity are not the same job" is not named; the trace
is only diagnosed as "not for one of the round's own waiters". The round still cannot
be green on such a trace (the refusal never counts, so two other roles are still
needed), so this is a precision of the message, not a hole in the gate.

### C · "a named request whose job is not the resolved identity is red"

* red at `nl-011-v2-claim-observer.test.ts:856`
* **class: a test/fixture expectation error. NOT a production defect.**

The assertion is `expect(judge([observation({request_job_id: "job_preview",
request_identity: "job_preview"})]).ok).toBe(true)` — ONE observation, and `ok` is
expected to be true. But `judgeClaimRefusals` requires **two distinct roles** by default
(`nl011-v2-materialize-host-verdicts.ts:591-593`, `required_roles ?? 2`), so one
refusal gives the reason "only 1 producer role(s) really were refused behind a live
holder (created_preview), expected at least 2" (`:647-650`) and `ok` is false.

**On MAIN's question — the waiter/producer pairing of the named-good case:** the pairing
is CORRECT. The default observation is `producer: created_preview`, `request_identity:
job_preview`; the round's waiters are `{created_preview, job_preview}` and
`{materialize, job_materialize}` (`nl-011-v2-claim-observer.test.ts:132-147`), and
`producer_owned_jobs` has `created_preview → [job_preview]` (`:163-166`). The waiter, the
producer and the owned durable job agree; the only reason the verdict is red is that one
role is not two roles.

The rest of that case passes, and it is the review's own invariant: the mismatch
(`request_job_id: "job_something_else"`, identity `job_preview`) does produce "are not
the same job" (`nl011-v2-materialize-host-verdicts.ts:447-450`) at
`nl-011-v2-claim-observer.test.ts:853` — so "the named request_job_id must equal the
request_identity" is live and reachable in the production rule.

**smallest candidate fix (NOT applied):** either assert that this single observation
carries no violation of its own (`reasons` does not contain "are not the same job", and
`diagnostics` is empty), or pass `required_roles: 1` for that one check — the parameter
exists at `nl011-v2-materialize-host-verdicts.ts:591`.

### D · "the holder's owner, state, attempt and expiry are checked on both sides of the call"

* red at `nl-011-v2-claim-observer.test.ts:895-896`
* **class: a test/fixture expectation error — two time conditions are mixed into one
  fixture. NOT a production defect.**

`withBefore({ lease_expires_at: 900_000 })` changes ONLY the before-read; the after-read
keeps `at_ms + 5 + 60_000 = 1_060_005`, and `entry.at_ms` is `1_000_000`. Then:

* `nl011-v2-materialize-host-verdicts.ts:507` — "moved backwards" fires when
  `after < before`, i.e. `1_060_005 < 900_000` → **false**, so the rule cannot fire;
* `:510` — "the call happened after the holder's lease had expired" fires when
  `entry.at_ms > before.lease_expires_at`, i.e. `1_000_000 > 900_000` → **true**, so
  this is the message that was observed.

The fixture's comment says "an expiry that moved BACKWARDS: the lease was taken away,
not renewed", but the number it wrote makes the expiry move FORWARD (900 000 → 1 060
005), which the rule deliberately allows ("a renewed lease moves its expiry FORWARD",
`:506`). The next case in the same fixture (`:900`, `999_999`) is the "already expired"
one and it passes unchanged.

**smallest candidate fix (NOT applied):** give the backwards case a before-expiry that
is GREATER than the after-expiry and later than the call, e.g.
`withBefore({ lease_expires_at: 1_200_000 })` → `1_060_005 < 1_200_000` fires "expiry
moved backwards", and `1_000_000 ≤ 1_200_000` does not fire the "already expired"
rule.

## 2. The summary

| case | red at | class | where it comes from |
|---|---|---|---|
| A · the DIRECT call frame | test `:339` (+6 more) | fixture expectation error (matcher on the value) | observer `:382` returns the right object |
| B · two distinct roles | test `:760-765` | fixture expectation error (a diagnostic where a reason was expected) | verdicts `:622-626` demote it; `:447-458` unreachable there |
| C · the named request | test `:856` | fixture expectation error (one role cannot satisfy `required_roles: 2`) | verdicts `:591-593`, `:647-650` |
| D · the holder's expiry | test `:895-896` | fixture expectation error (two time conditions mixed) | verdicts `:507`, `:510` |

None of the four is a production defect on the evidence of this window: the production
rule that each fixture wanted to see exists, is reachable, and is exercised by a
passing case — the mismatch rule by `nl-011-v2-claim-observer.test.ts:853`, the
waiter/producer pairing by the case at `:808-847`, the "not one of the round's own
waiters" diagnostic by `:832-834`.

**The suggested order:** fix the four fixture defects (they live in one file that this
lane is allowed to touch), re-run stage 1 to get a green baseline, and only then let the
collect, the 35 mutations and the post-mutation re-runs run.

**Not done, explicitly:** no code and no test was patched; the 35 mutations, the
collect, both type checks and the post-mutation re-runs were NOT RUN; no H5
prepare / capture / freeze / sign / execute, no media, no 79-second evidence; the H4
archive was not touched; no commit, no reset, no stash.
