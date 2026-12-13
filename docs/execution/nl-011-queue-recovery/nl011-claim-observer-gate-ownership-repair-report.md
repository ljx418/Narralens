# NL-011 claim observer — the surgical repair of the release gate's waiter ownership

**Scope.** The one remaining MAJOR of the independent review of the NL-011 claim
observer: the **release gate** — the predicate the driver waits on before it releases the
one shared slot — did not require the holder's two reads to be two *distinct* reads, and
it did not know **which producer owns the waiter** a refusal is about. The verdict
function (`judge`) already had both rules; the gate did not, so a round could release the
holder and be marked green by a refusal that the final judge would later refuse.

This is a repair report. It is **not** an acceptance, **not** an independent review and
**not** a self-signed PASS: the acceptance driver was never executed, and this report
does not claim that NL-011 is accepted.

The evidence — every command, its real exit, the digests and the boundaries — is in
`nl011-claim-observer-gate-repair-evidence/` (`RECEIPT.md`, the four logs,
`SHA256SUMS.txt`).

## 1. What changed

### (1) The two holder reads have to be two reads

`holderReadProblem` (the gate's own helper) now refuses a pair of holder reads that
carries **no read sequence** on either side, and refuses a pair whose **before and after
carry the SAME sequence** — one read used twice. This is the same read-sequence rule
`claimRefusalProblems` already applied to the verdict's path:

```ts
  if (before.read_seq === null || after.read_seq === null) {
    return "the holder's reads carry no read sequence";
  }
  if (before.read_seq === after.read_seq) {
    return "the same holder read was used for both sides of the call";
  }
```

### (2) The round's waiters carry the producer that owns them

`PreReleaseRoundFacts` no longer carries a flat list of waiter job ids. It carries the
round's own waiters **with their producers**:

```ts
export interface PreReleaseRoundFacts {
  readonly holder_job_id: string;
  readonly holder_parked_at_ms: number | null;
  readonly waiters: readonly PreReleaseWaiter[];
}

export interface PreReleaseWaiter {
  readonly job_id: string;
  readonly producer: ProducerName;
}
```

A flat list of job ids cannot say **who** was waiting. The gate now refuses, with its own
reason, a refusal that

- is for a job the round never saw waiting (*"the refusal was not for one of the round's
  own waiters"*),
- has **no identity** at all (the same reason), or
- is for one of the round's waiters but is made by a **producer that does not own that
  waiter** (*"created_task: job_materialize is the waiter of materialize, not of
  created_task"*), or
- belongs to an **ambiguous association** — two waiter rows for one job id, so the round
  cannot say which producer was waiting (*"the round's own waiters are ambiguous for
  job_materialize"*).

The repaired read-sequence and waiter-ownership predicates now match the corresponding
checks in the verdict's `judge` path (not-for-a-waiter → ambiguous → not-the-owner). This
is predicate-level alignment only: the final judge also checks lease state, owner,
attempt, expiry and the exclusive release-time boundary. It remains the authority for
the round verdict; the live poll, release and reconciliation sequence has not been run.

The driver now hands the gate the association it owns:
`waiters: waiting.map((waiter) => ({ job_id: waiter.job_id, producer: waiter.producer }))`.

### (3) One focused regression

`tests/agent-driven/integration/nl-011-v2-claim-observer.test.ts` — one new case,
*"the release gate waits for the round's own waiters, two real reads, and the release
reconciles exactly those"*, which pins all of it in one place:

- a **reused read** (the same `read_seq` on both sides) → the gate stays **pending** and
  says *"the same holder read was used for both sides of the call"*;
- a read with **no sequence** → the gate stays pending and says *"the holder's reads
  carry no read sequence"*;
- a refusal for one of the round's own waiters made by **another producer** → the gate
  stays pending and names the owner (*"is the waiter of materialize, not of
  created_task"*);
- an **ambiguous** association → the gate stays pending;
- the gate that IS satisfied names **exactly** the round's own eligible waiter ids;
- and the **post-release reconciliation** of those ids refuses a gate-eligible waiter
  that was never really taken, naming the waiter.

## 2. The evidence

- **Focused cases: 69 passed (28 in the claim-observer file, 41 in the host-verdicts
  file), exit 0.**
- **Driver typecheck exit 0** (`tsconfig.driver.json`, the driver's own nine modules).
- **Root typecheck exit 0** — the only check that compiles the edited test file, since the
  root `tsconfig.json` includes `tests/**/*.ts`.
- **The 43 collector anchors: 0 problems** (each anchor present exactly once in its
  target file), checked statically.

## 3. The collector's two changed expectations — NOT verified by execution

The brief forbids running the mutation collector, so the two expected failing sets that
the new case changes are **static**:

| mutation | before | after |
|---|---|---|
| `pre-release-gate-counts-a-refusal-for-another-job` | `[GATE]` | `[GATE, GATE_OWNERS]` |
| `eligible-waiters-ignores-a-waiter-that-was-never-taken` | `[ELIGIBLE]` | `[ELIGIBLE, GATE_OWNERS]` |

The first mutation's **anchor** was re-written: its old anchor named
`input.facts.waiter_job_ids`, a field this repair removed, so the anchor had gone and
the mutation would have been recorded as *"not run"*. The new anchor is the whole
waiter-eligibility block of the gate, and the mutation's permissive form drops all three
refusals (foreign waiter, ambiguous association, non-owning producer) while keeping the
code's shape.

The new expected sets are **derived, not observed**: the new case asserts that a refusal
by a non-owning producer, an ambiguous association and a never-taken waiter are all
refused, so those three mutations have to redden it as well. **Nobody has run the
collector since** — the reviewer has to run it before these numbers can be trusted.

## 4. What is NOT claimed

- **No driver acceptance**: the driver was edited and type-checked, never executed.
- **No acceptance of NL-011, H5, NL-014 or V1**, and no claim that the round passes end
  to end.
- **No independent review and no self-signed PASS.**
- **NOT RUN:** the driver, the mutation collector, the full suite, any test outside the
  two focused files, the H5 driver, the candidate, the Host, any media render, any preview
  object, any capture, any freeze, any signature, anything GPU-bound. No MAIN resource
  booking was needed or taken.
- **The concurrent NL013 work in this shared tree was not touched**, and no file outside
  the NL-011 lane and the one cited NL-011 test file was edited.
