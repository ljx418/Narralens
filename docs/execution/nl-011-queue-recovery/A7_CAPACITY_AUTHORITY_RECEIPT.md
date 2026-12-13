# NL-011-A7 · receipt — one persistent local-media budget per database

**Task:** `task_97ea00a9a0d9` · dispatch `ctx_7c51a4a164b5` · terminal
`term_63c0c2f84962af2e5888a8a01e16085a`
**Lane:** NL-011 queue recovery · worktree `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`
**Branch:** `agent-driven/main-a-integration` · **HEAD:** `fe665c32c491d2acc526fa4f05d334e58e436841`
**Date:** 2026-12-09

The proposal itself is `A7_CAPACITY_AUTHORITY_PROPOSAL.md`. This receipt is what was
actually run, what came back, and what was not done.

---

## 1 · What was delivered

### 1.1 The injection exists — the fixture may be changed

The ruling asked to report first if there is no injection. There is one, and it is a real
production injection: `new RevisionStore(path, { mediaCapacity })`
(`src/host/projects/revision-store.ts:321-335`) and `new NarralensHost({ mediaCapacity })`
(`src/host/server.ts:266, 437-438`). The frozen M3 file now asks for a budget of three in
its fixture and **nothing else in that file changed**:

```
tests/wave2/m3/drain-liveness.test.ts:102
  const revisions = new RevisionStore(join(base, "narralens.sqlite"), { mediaCapacity: 3 });
```

The complete diff is one constructor line plus the comment that explains it
(`A7_FROZEN_FILE_DIFF.txt`): every capture and every assertion is the historical one. The
production default stays at one and stays covered by the A6 admission test.

### 1.2 The producer side: one row, one drain call

`src/host/materialize/materialize-service.ts` — the only production file this lane owns —
carries the A6 admission plus one correction that the frozen file exposed:

* the materialization asks the shared admission **by its own job id** (`#claim`,
  `:363-383`, `expectJobId`), so it never takes the head of somebody else's job;
* a refusal takes nothing: no lease, no attempt, no `running` event, the row stays
  `queued`;
* the drain converges the queue inside one call — a pass that started nothing new ends the
  call — and **every row is attempted at most once per drain call**. Without that rule the
  drain re-took the row that had just failed retryably inside the same call, and the frozen
  case *"leaves the row retryable when the layer below says the facts were not verified"*
  hung (60 s timeout). The rule is the `attempted` set in `#drainLoop` / `#drainOnce`
  (`:770-860`) and the comment at `:805-809` was rewritten to match it.

### 1.3 The mixing: a proposal, an acceptance probe and prepared cases

Not implemented — it belongs to MAIN. Delivered instead:

* `A7_CAPACITY_AUTHORITY_PROPOSAL.md` — the minimal proposal: one `host_media_budget` row
  per database; the environment as a first-time candidate and afterwards a consistency
  declaration; the claim transaction reading the record and the occupancy together; the
  compatibility rule for an old database (`min(candidate, the smallest budget it has
  already run at)`); an explicit downgrade that does not preempt and an upgrade that
  takes effect only after the authority was updated; the file ownership; the reuse check
  (no settings table and no trusted adjustment entry exist today).
* `NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs` — the acceptance probe over **two connections,
  both start-up orders, and the re-open**. It asserts what the tree does today (4/4
  observations hold) and reports what the ruling requires (**0/4 exercisable properties
  hold**, 2 more not exercisable until a trusted adjustment entry exists). It **exits 1 by
  design**: it is the acceptance probe for the MAIN-owned change, not a gate on the tree.
* `tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts` — four acceptance
  cases, **all skipped** (`4 skipped`, exit 0), so the criteria are written down before
  the implementation and the gate stays green.

---

## 2 · The commands that were actually run

| # | command | result |
|---|---|---|
| 1 | `npx vitest run --config vitest.config.ts --testTimeout=60000 --maxWorkers=1 --no-file-parallelism tests/wave2/m3/drain-liveness.test.ts` | **18 passed**, exit 0 |
| 2 | same, over `materialize-service` + `lease-and-recovery` + the A6 and A5 admission files | **49 passed**, exit 0 |
| 3 | same, over the six files of §2 (the five above + the prepared A7 cases) | **67 passed + 4 skipped**, exit 0 → `A7_GREEN_SUITES.txt` |
| 4 | same, over the 7-file regression batch (project-creation host/store, media-admission, shared-media-admission-host, controlled-recovery-families, created-task-worker, m2.2/project-coordinator) | **145 passed**, exit 0 → `A7_REGRESSION_SUITES.txt` |
| 5 | `npx vitest run … tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts` | **4 skipped**, exit 0 |
| 6 | `npx tsc --noEmit` (in the worktree) | **exit 2** — two errors, both in `tests/agent-driven/integration/project-cover-task-prepare.test.ts:39`, an **untracked file another lane is writing** (git `??`, mtime 09:02 during this ticket). Not this lane's file, not touched. |
| 7 | `npx tsc --noEmit` in a copy of the tree without that file | **exit 0**, no output |
| 8 | `NODE_ENV=development node --import tsx …/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs` | **exit 1 by design**, 4/4 observations hold, 0/4 exercisable properties hold → `A7_CAPACITY_AUTHORITY_PROBE_RUN.txt` |
| 9 | `NODE_ENV=development node --import tsx …/NL011_A5_CAPACITY_MIXING_PROBE.mjs` (the A5 probe, re-run for the current tree) | **4/4 observations hold**, exit 0 |

### 2.1 The attribution, measured and not asserted

The four runs of the frozen M3 file, each a single-file swap in a copy of the tree under
`/tmp` (the shared worktree was never touched):

| tree | frozen M3 file | file |
|---|---|---|
| production at HEAD **and** fixture at HEAD | **18 passed**, exit 0 | `A7_BASELINE_BOTH_REVERTED.txt` |
| production at HEAD, fixture asks for 3 | **18 passed**, exit 0 | `A7_BASELINE_PRODUCTION_REVERTED.txt` |
| production with the A6 admission, fixture at HEAD (budget 1) | **10 failed / 8 passed**, exit 1 | `A7_BASELINE_FIXTURE_REVERTED.txt` |
| production with the A6 admission, fixture asks for 3 (**this tree**) | **18 passed**, exit 0 | `A7_GREEN_SUITES.txt` |

The third row is the reason the fixture has to change and not the assertions: the
historical assertions of that file are *"several materializations run at once"*
(`entered.length >= 2`, `parked() === 3`), and the production default of one
(`MEDIA_ADMISSION_DEFAULT_CAPACITY = 1`, `src/host/media-admission.ts:89`;
`QUEUE_ADMISSION_CONTRACT.md:13,20`) cannot satisfy them. The second row shows that the
historical assertions themselves are fine once the fixture declares the budget — the
production behaviour and the historical assertions are both kept, in different places.

---

## 3 · The artefacts and their SHA-256

| artefact | SHA-256 |
|---|---|
| `src/host/materialize/materialize-service.ts` | `14a00c21ff0234c758672d29d4e30a1fe526078a65ea23e122fbc412c4306259` |
| `tests/wave2/m3/drain-liveness.test.ts` | `c17c392f112579eee3f400846403a683405abcbd514c517974451409dba8a85a` |
| `tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts` | `2e5eac8e4aae73166680fcdfac015e220942ab5ad7512f8075bb94821f728f95` |
| `tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts` | `bd727604677140a2778c7699cf9d51a2fc8c7dcdc1edfb3523fad6753f983f83` |
| `docs/…/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs` | `402502dd40f97a6b97fe8f63ac62d359df1dc6e6a0023cd4291b13a4eaeabe66` |
| `docs/…/A7_CAPACITY_AUTHORITY_PROPOSAL.md` | `17d561a6e025afdd5aede864642b3ff43fc8c89404811510c03062201278032f` |
| `docs/…/A7_GREEN_SUITES.txt` | `04f72d3df849d797eade1f1ac490b70610b05da949620583a7061c69582b285e` |
| `docs/…/A7_REGRESSION_SUITES.txt` | `89d12153a5350bd88afb30622a9618c6add38918e01ddbc72012bd6584e9160a` |
| `docs/…/A7_FROZEN_FILE_DIFF.txt` | `42997850641b131f6082cc2b72a470f5cf46596336fb1335b579a5c9f76ecee9` |
| `docs/…/A7_BASELINE_BOTH_REVERTED.txt` | `0a5fa8bb805c73ed181328bf6b4f1ced146667e199da4d15595678724824b40b` |
| `docs/…/A7_BASELINE_PRODUCTION_REVERTED.txt` | `abd783d69068a21f53bf220b0e0dcc87ca036d6888456551b551df0597a87b8a` |
| `docs/…/A7_BASELINE_FIXTURE_REVERTED.txt` | `545581992cd5c35123f02e3a51cff6f53d93bf915f5c46b24c28e015b939cd4e` |
| `docs/…/A7_CAPACITY_AUTHORITY_PROBE_RUN.txt` | `9854fb05aab7e0d4e81a09ee2ae4efc7defdc6e1194fe8c6f1600121dbd8f3be` |

---

## 4 · Failures, NOT_RUN and what was not done

**Failures in this lane's own work:** none. Every suite this lane ran is green (§2).

**NOT_RUN:**

* The four acceptance cases of `nl-011-a7-capacity-authority.test.ts` — **skipped on
  purpose**, because the change they pin is MAIN's. They are written down, not run.
* The two properties of the ruling that need a trusted adjustment entry (`T5`, `T6` in the
  probe) — **not exercisable**, because no such entry exists today.
* The whole `npx tsc --noEmit` gate in the worktree is **red for another lane's file**
  (§2 row 6). It was re-run in a copy without that file and is exit 0 (§2 row 7). Nothing
  of that file was touched.

**Not done, on purpose:**

* **No MAIN-owned file was edited** — not `src/host/projects/revision-store.ts`, not
  `src/host/media-admission.ts`, not `src/host/server.ts`, not
  `src/host/persistent-job-store.ts`, not `contracts/`.
* **The 1/2 mixing is not implemented.** It is proposed, with executable acceptance
  criteria. Nothing in the tree pretends to be fixed.
* **No heavy media was run** — no rendering, no encoding, no GPU, no provider call. Every
  case and the probe stop at the admission.
* **No stage PASS and no independent review is claimed.** The frozen file and the focused
  suites are green; whether the change is right is MAIN's and the reviewer's call.
* Nothing was committed, pushed, stashed or reset; the user's dirty work was preserved.

---

## 5 · What MAIN has to decide

1. **The consistency declaration.** A second process that declares a budget different
   from the record: refuse to start (recommended, loud, next to the existing
   `HOST_MEDIA_CAPACITY_MISMATCH`) or start and use the record with a diagnostic? The
   prepared acceptance case accepts either.
2. **The history of budget changes.** One row with its provenance, or one row plus an
   append-only history table? The `running` event of every claim already records the
   budget that was in force, so the history exists either way.

Everything else in the proposal is stated as a rule with its observable: the initialization
rules (§3.2), the transaction (§3.4), the downgrade and the upgrade (§3.5).
