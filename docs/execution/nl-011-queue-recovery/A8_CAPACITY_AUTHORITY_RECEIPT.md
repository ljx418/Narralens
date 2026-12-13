# NL-011-A8 · the single-row media budget authority — receipt

**Task** `task_e74a5b1105d9` · dispatch `ctx_4c50d9f698df` · lane NL-011 queue recovery
**Worktree** `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration` · branch
`agent-driven/main-a-integration` · HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`

This is an **implementation candidate**. It is not an independent review and it does not
claim a stage PASS. Every command below was run in this worktree; every exit code is the
real one.

---

## 1 · The policy that was implemented

The A8 task approves the single-row SQLite authority of the A7 proposal §3 and rules on
§3.3(a):

* Only an **explicit declaration** that contradicts the persisted value is a
  configuration error. A connection that declares nothing uses the value of the database.
* Both start-up orders of two connections must assert a concrete result.
* An old database is initialized conservatively, keeps its jobs and its history, and the
  historical budget takes part in the initialization only.
* An explicit env value and an explicit option are distinguished from the default.
* The claim reads the budget and the occupancy in its own write transaction.
* The trusted adjustment is a Host-internal store method only — no API, no CLI.
* A downgrade does not cancel running work; an explicit upgrade takes effect on the next
  claim.

### 1.1 The distinction that carries the ruling

The ruling turns on one thing: **whether the connection declared anything at all**. The
default is not a declaration, so it is never compared with the record.

`src/host/media-admission.ts:209-272`

```ts
export type MediaCapacitySource = "option" | "environment" | "default";
export interface MediaCapacityDeclaration {
  readonly value: number;
  readonly source: MediaCapacitySource;
  readonly declared: boolean;      // the default is NOT a declaration
}
export function mediaCapacityDeclaration(option, raw = process.env[MEDIA_CAPACITY_ENV]):
  MediaCapacityDeclaration
export function mediaCapacityConflict(declared, persisted, source): Error
//   HOST_MEDIA_CAPACITY_MISMATCH:declared=…:persisted=…:source=…
```

`mediaCapacityDeclaration` returns `{ value: 1, source: "default", declared: false }` when
neither an option nor an environment value is present. That `declared: false` is what makes
"no declaration" and "declared 1" two different situations even when the numbers are
equal.

### 1.2 The record

`src/host/projects/revision-store.ts:401` — one row on the database:

```sql
CREATE TABLE IF NOT EXISTS host_media_budget (
  id INTEGER PRIMARY KEY CHECK (id = 1), capacity INTEGER NOT NULL, source TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
```

### 1.3 Start-up, both orders, and the old database

`src/host/projects/revision-store.ts:1643-1672` — `#initializeMediaBudget`:

* The record is **read first**. A database that already holds a budget is read, not
  written, so opening a store does not take the write lock of a running Host.
* A record exists and the connection declared nothing → the record is used, no refusal.
* A record exists and the connection declared a different budget →
  `HOST_MEDIA_CAPACITY_MISMATCH`, and the store is closed again
  (`revision-store.ts:490-495`).
* No record yet → the first initialization, inside one write transaction:
  `initial = min(declaration.value, historical floor)` for an old database that has run
  media work, written with `INSERT OR IGNORE` so that two processes racing for the first
  initialization cannot produce two rows. If another process won the race, its value is the
  record, and a declaration that contradicts it is a refusal.

The historical floor is `#mediaBudgetFloor()` — the minimum `media.budget` of the
`running` events of this database. Its doc comment now says it plainly: *"this is the
history of the database, not its configuration. It is read once, when the budget is
initialized for the first time, and it never lowers a claim."* An old database therefore
keeps its jobs and its history, and starts at the budget it ran at.

### 1.4 The claim

`src/host/projects/revision-store.ts:1609-1612` — `#effectiveMediaCapacity` reads the
record **inside the claim's own write transaction**, together with the occupancy:

```ts
#effectiveMediaCapacity(requested: number | undefined): number {
  const persisted = this.#readMediaBudget() ?? MEDIA_ADMISSION_DEFAULT_CAPACITY;
  return Math.min(persisted, requested ?? persisted);
}
```

A caller may still only lower the budget for one claim (`min` with the requested value);
it may never raise it. The record is the upper bound.

### 1.5 The trusted adjustment

`src/host/projects/revision-store.ts:531-547` — `RevisionStore.setMediaBudget(capacity,
{ actor })`. It writes the one record and nothing else:

* no HTTP route, no CLI command and no environment variable reaches it — `grep -rn
  "setMediaBudget" src/ tests/` matches only this method and the acceptance file, and the
  job store is asserted not to expose it (`nl-011-a7-capacity-authority.test.ts:359`);
* a budget it cannot use is refused: `assertMediaCapacity` rejects `0`, `1.5`, `NaN` and
  `-1` with `MEDIA_CAPACITY_INVALID`;
* it writes the record and never touches a job: a downgrade does not cancel, preempt or
  take back work that is already running, and an upgrade never starts one;
* it takes effect for the claims that follow, because the claim reads the record inside
  its own transaction.

`src/host/server.ts:443-453` — the composition names the budget as a **declaration**, not
an override: a Host that is given a store and a number that contradicts the store's record
is refused with the same conflict, and a Host that names nothing uses the budget of the
database.

---

## 2 · The acceptance cases

`tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts` — the four cases that
A7 prepared and left **skipped** are now enabled, rewritten to the selected policy, and
four more were added. All eight run; none is skipped.

| # | Case | What it pins | Was it prepared in A7? |
|---|------|--------------|------------------------|
| 1 | refuses a second connection that declares a different budget, in both start-up orders | order A: 2 then 1 ⇒ the second is refused, the record holds 2, one row; order B: 1 then 2 ⇒ the second is refused, the record holds 1 | case 1 + case 2 of A7 §6.1, rewritten: the ruling replaced "resolve the mixing" with "refuse the contradicting declaration" |
| 2 | holds a connection that declares nothing to the budget of the database | a connection with no declaration reads 2, two claims fit, the third is `CAPACITY_EXHAUSTED` (occupied 2, capacity 2) | the regression guard of A7 case 2 |
| 3 | does not let the environment change the budget of a database that already has one | the environment is a declaration: against a record of 1 it is refused (`HOST_MEDIA_CAPACITY_MISMATCH`), on a fresh database it becomes the record with `source: "environment"` | A7 case 3 |
| 4 | initializes one budget when two processes open the same fresh database at the same time | a real second process (`tests/fixtures/media-budget-initializer.ts`): the same declaration ⇒ one record and both at 3; conflicting declarations ⇒ exactly one refusal, one record, the reader agrees | **new** (concurrent initialization) |
| 5 | keeps the jobs and the history of an old database, and starts it at the budget it ran at | the record is dropped to simulate an old database; the record becomes `min(default 1, floor 2) = 1`; the jobs and the events are unchanged; after `setMediaBudget(3)` a claim under 3 succeeds, so the history no longer clamps | **new** (old-database read-back) |
| 6 | initializes an old database at the budget it ran at, and refuses a declaration that contradicts it | declaring 3 against the old database is accepted (the record stays at the budget it ran at); a later declaration of 3 is refused | **new** (explicit mixing rejection) |
| 7 | does not preempt running work when the budget is lowered, and takes an upgrade up only after the authority was updated | a connection opened **before** the adjustment sees the new budget — so the claim reads the record in its transaction; the running job keeps `state: "running"` and its lease owner; the downgrade refuses the next claim; the upgrade lets the next claim through; the job store exposes no `setMediaBudget` | A7 case 4 (the body was empty on purpose, because the adjustment entry did not exist) |
| 8 | refuses a budget it cannot use | `0`, `1.5`, `NaN`, `-1` ⇒ `MEDIA_CAPACITY_INVALID`; the record is unchanged | **new** (unsupported input) |

The four A7 cases were *prepared but skipped* because the change they pinned belonged to
MAIN. Their expectations had to move: A7 case 1 accepted either outcome of §3.3, and the
ruling fixed that outcome — a contradicting declaration is refused, not resolved.

---

## 3 · The probes

### 3.1 The A8 acceptance probe (rewritten to the selected policy)

`docs/execution/nl-011-queue-recovery/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs`

It encodes **only the selected policy** now. §1 holds six asserted observations (order A,
order B, the re-open, the environment as a declaration, the old database, the
downgrade/upgrade); §2 holds seven checklist properties T1…T7. The exit code is 0 only
when every observation and every property holds.

```
NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs
→ exit 0 · §1 6/6 · §2 7/7        (A8_CAPACITY_AUTHORITY_PROBE_RUN.txt)
```

### 3.2 The A5 mixing probe — rewritten, and the superseded copy kept

The A5 probe asserted the **superseded** policy (two Hosts may disagree, the database
holds no record, the permissive Host wins the second slot). Under the selected policy it
no longer describes the tree: re-running it as it stood exits 1 with
`HOST_MEDIA_CAPACITY_MISMATCH:declared=1:persisted=2:source=option` at its first
observation — the evidence is kept in
`A8_CAPACITY_MIXING_PROBE_SUPERSEDED_RUN.txt`.

So the A5 probe was rewritten to the selected policy, and its superseded bytes are kept
beside it as `NL011_A5_CAPACITY_MIXING_PROBE_SUPERSEDED.mjs` (unchanged, sha256
`9eb0d107…`). The rewritten probe has four observations: the mixing counterexample is
closed, the configuration **is** on the database, the floor binds only at the first
initialization, and every producer is alike.

```
NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A5_CAPACITY_MIXING_PROBE.mjs
→ exit 0 · 4/4 observations hold   (A8_CAPACITY_MIXING_PROBE_RUN.txt)
```

One A5 observation was **not** carried over: *"a producer that does not ask"*. It was
already obsolete before A8 — the A6 ticket wired the materialize producer into the shared
admission (`src/host/materialize/materialize-service.ts:377` now claims through
`claimMedia`) — and it is covered by
`tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts`. The rewritten
A5 probe asserts the remaining part of it (the materialize producer asks the same
admission and is refused with `CAPACITY_EXHAUSTED`, and its job stays `queued` with no
running event).

---

## 4 · Commands, exit codes and artefacts

All commands were run from the repository root of this worktree.

| # | Command | Result |
|---|---------|--------|
| 1 | `npx vitest run --config vitest.config.ts --testTimeout=120000 --maxWorkers=1 --no-file-parallelism tests/host/media-admission.test.ts tests/wave2/m3/materialize-service.test.ts tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts tests/agent-driven/integration/shared-media-admission-host.test.ts tests/wave2/m3/drain-liveness.test.ts tests/wave2/m3/lease-and-recovery.test.ts tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts` | **8 files, 111 tests passed**, exit 0 → `A8_FOCUSED_SUITES.txt` |
| 2 | `npx vitest run --config vitest.config.ts --testTimeout=120000 --maxWorkers=1 --no-file-parallelism tests/agent-driven/integration/project-creation-host.test.ts tests/agent-driven/integration/project-creation-store.test.ts tests/agent-driven/integration/shared-media-admission-host.test.ts tests/agent-driven/integration/controlled-recovery-families.test.ts tests/agent-driven/integration/created-task-worker.test.ts tests/m2.2/project-coordinator.test.ts tests/m2.2/persistent-job-store.test.ts` | **7 files, 129 tests passed**, exit 0 → `A8_REGRESSION_SUITES.txt` |
| 3 | `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs` | exit 0, §1 6/6, §2 7/7 → `A8_CAPACITY_AUTHORITY_PROBE_RUN.txt` |
| 4 | `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A5_CAPACITY_MIXING_PROBE.mjs` | exit 0, 4/4 → `A8_CAPACITY_MIXING_PROBE_RUN.txt` |
| 5 | `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A5_CAPACITY_MIXING_PROBE_SUPERSEDED.mjs` | **exit 1** — the superseded policy against the selected tree; kept as evidence, not a defect of this change → `A8_CAPACITY_MIXING_PROBE_SUPERSEDED_RUN.txt` |
| 6 | `npx tsc --noEmit` | **exit 0**, no output → `A8_TSC.txt` (sha256 of the empty file `e3b0c442…`) |

Both batches were run **twice**: once before a documentation-only edit to
`revision-store.ts` (the removal of a stale sentence that still described the old
"the lower of the two applies" rule) and once after it. The rows above are the run
**against the final bytes**.

No heavy media was run: no rendering, no encoding, no GPU, no provider call. Every case
and both probes stop at the admission.

### 4.1 SHA-256 of the artefacts

| File | sha256 |
|------|--------|
| `src/host/media-admission.ts` | `499e75d1c94aecfacddeb826a1b13f68806793436c1b39347d21658f9856cefc` |
| `src/host/projects/revision-store.ts` | `452d9fc48344016f0627dce36838daf8722f09b0e4a908fb11b22f711d63ef54` |
| `src/host/server.ts` | `84566f221c902a587846f9ac96c18f5fa9491d7d22fc843fc9fa93b7440ef90c` |
| `tests/host/media-admission.test.ts` | `f4f94778a2dd5474cf18083a2e9895dd635d2503b062151f71abd87864cea474` |
| `tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts` | `e8f708ef53bad40c71590099dc4d915bf30ca1355fdda343ab70ed013b342c38` |
| `tests/fixtures/media-budget-initializer.ts` | `987875572380dfc70ecb1a0ab508949cb4c38f250279d39ffc1ab7d4d3dbd4af` |
| `docs/execution/nl-011-queue-recovery/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs` | `6997471e738b414c9250765c3ad971ea36aa027f0b579b22378120682a2f7850` |
| `docs/execution/nl-011-queue-recovery/NL011_A5_CAPACITY_MIXING_PROBE.mjs` | `948ff615dc8131932ea49810b01bbed7161b036093b73dab194d50bbd10b7542` |
| `docs/execution/nl-011-queue-recovery/NL011_A5_CAPACITY_MIXING_PROBE_SUPERSEDED.mjs` | `9eb0d107f3a30a44111974999d989311592a9a925f94e1e81beaa49987e27f68` |
| `A8_FOCUSED_SUITES.txt` | `4496ce6c2ff708a9678a52336175126c7ebbab40f490e85b972e83007d054373` |
| `A8_REGRESSION_SUITES.txt` | `47c5879f7091ffe9cc0570b4993ac625136f01942225d858d8655172d0de7e29` |
| `A8_CAPACITY_AUTHORITY_PROBE_RUN.txt` | `4aaf1880b9876c29e91c880b3af906a0f85f09ab216db4cf73c486a1ec924064` |
| `A8_CAPACITY_MIXING_PROBE_RUN.txt` | `def00a6e7765e7b649e122ec4f4e6b19d023cb343adb450fbd549edb13ffcb43` |
| `A8_CAPACITY_MIXING_PROBE_SUPERSEDED_RUN.txt` | `7f7b1f153f634052a83e1f5862dae297f011eaf3c544da13f1d39aa3305f577f` |
| `A8_TSC.txt` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| `A8_BODY.txt` | `48030ef5331745cd596482b7cf28751df6d56b7fa42aab7f3d694f832b7b9b41` |

---

## 5 · What changed in existing material (and why)

1. **`tests/host/media-admission.test.ts`** — the A4 case *"binds the database to the
   smallest budget it has been claimed under"* was **rewritten** to *"refuses a Host that
   declares another budget, and holds a Host that declares nothing to the budget of the
   database"*. The old case asserted that a second connection declaring a smaller budget
   was held to the smaller one; under the A8 ruling that second connection is **refused at
   start-up** instead. This is a semantic change caused by the ruling, not a test that was
   bent to fit: the rewritten case still proves that the database runs at one budget, that
   a connection with no declaration is held to it, and that the fourth job is refused with
   `CAPACITY_EXHAUSTED` (occupied 2, capacity 2).
2. **The A5 probe** — rewritten to the selected policy, superseded bytes kept (§3.2).
3. **`revision-store.ts`** — one stale doc sentence ("Overrides the configured budget. The
   lower of the two applies.") was removed, because it described the superseded rule.

Everything else this lane wrote in A4–A8 (`src/host/materialize/materialize-service.ts`,
`tests/wave2/m3/drain-liveness.test.ts`, the A5/A6/A7 acceptance files, the two fixtures)
was left as it was.

---

## 6 · Failures and NOT_RUN

* **No failing test in the final runs.** The batches, both probes and the typecheck are
  green against the final bytes (see §4).
* **NOT_RUN:** no heavy-media suite, no GPU, no encoding, no provider call, no B5 UI, no
  cover lane, no PM work — out of the scope of this ticket and of this lane.
* **NOT_RUN:** a broad (whole-directory) test sweep. Only the focused suites and the
  regression suites of §4 were run, as the lane requires.
* **NOT_RUN:** an independent review of this change. The reviewer is MAIN/Codex; nothing
  here is a self-signed PASS.

### 6.1 The typecheck

`npx tsc --noEmit` is **exit 0 with no output** in this worktree. The A7 receipt recorded
two errors in `tests/agent-driven/integration/project-cover-task-prepare.test.ts` — an
untracked file another lane was writing at the time. Those errors are **gone** now, and
nothing in this lane had anything to do with it: the file is still untracked (`git status`
reports `??`), it was last written at 09:25 — before this ticket's first edit at 09:48 —
and it is not in the file list of §4. Nothing was removed to make the gate green, and no
shared file was deleted.

### 6.2 The dirty tree

This worktree carries the dirty work of several parallel lanes (the whole tree was
modified before this ticket started). This ticket changed only the files listed in §4.1
plus the documentation of the lane's own execution directory. No `reset`, no `stash`, no
push, no change to `main`, and no shared file was removed.

---

## 7 · What is deliberately left open

* The record's `source` column is informational: it says where the value came from
  (`option`, `environment`, `default`, `trusted_adjustment`) and who adjusted it
  (`actor`). No code branches on it yet.
* `setMediaBudget` has no caller in production. It is the trusted entry point the task
  asked for, and it is reachable only from inside the Host; wiring it to a control
  surface is MAIN's decision and is not done here.
* The A5 observation *"a producer that does not ask"* moved to the A6 acceptance file;
  it was already obsolete before A8.
