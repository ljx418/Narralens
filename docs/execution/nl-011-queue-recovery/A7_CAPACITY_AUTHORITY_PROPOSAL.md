# NL-011-A7 · one persistent local-media budget per database — minimal proposal

**Status:** proposal only. No production file that MAIN owns was touched. The only code
this lane changed is `src/host/materialize/materialize-service.ts` (the producer side, the
A6 admission) and one fixture line in the frozen M3 file.

**Scope of the ruling this answers**

> 裁决：materialize 留在统一媒体预算，默认容量 1，保留历史 M3 捕获和断言。检查当前测试能否用既有真实注入显式配置 2/3，仅调 fixture 来保留合成并行活性断言，默认生产行为仍由 A6 覆盖。若无注入先报告。混配采用同 SQLite 库单一持久预算，env 仅首次初始化候选或启动一致性声明，已有库禁止第二进程用 env 隐式改额，领取事务同读预算和占用。兼容旧库，先核对能否复用已有设置和可信调额入口。显式降额不抢占；升额仅在权威更新后生效。请给最小提案、文件归属与测试，先做无冲突 fixture 或测试准备，不编辑 MAIN 持有的共享 Store、公共合同和 server。包含两连接两种启动顺序与重开场景。不要运行重型媒体。新 429 停本票。

---

## 1 · The injection exists, so the fixture may be changed

The ruling asks to report first if there is no injection. There is one, and it is a real
production injection, not a test-only seam:

| seam | where | what it is |
|---|---|---|
| `new RevisionStore(path, { mediaCapacity })` | `src/host/projects/revision-store.ts:321-335` | the budget a connection declares |
| `new NarralensHost({ mediaCapacity })` | `src/host/server.ts:266, 437-438` | the same budget, named by the Host |
| `NARRALENS_MEDIA_CAPACITY` | `src/host/media-admission.ts:92, 196-204` | the per-process environment candidate |

`RevisionStore` is MAIN's, but the option is read from the constructor and not from the
schema, so a **fixture** may use it without any MAIN-owned file changing. That is exactly
what the frozen M3 file now does:

```
tests/wave2/m3/drain-liveness.test.ts:102
  const revisions = new RevisionStore(join(base, "narralens.sqlite"), { mediaCapacity: 3 });
```

**Nothing else in the frozen file changed.** The diff is one constructor line plus the
comment that explains it (`A7_FROZEN_FILE_DIFF.txt`): every capture and every assertion is
the historical one.

### Why the fixture has to ask for three

The historical assertions of that file are *"several materializations run at once"* —
`entered.length >= 2`, `parked() === 3`. Under the production default of one
(`MEDIA_ADMISSION_DEFAULT_CAPACITY = 1`, `src/host/media-admission.ts:89`) those assertions
cannot hold, and `QUEUE_ADMISSION_CONTRACT.md:13,20` puts materialize into the local-media
class with a same-machine heavy concurrency of one. The measured attribution:

| tree | frozen M3 file | why |
|---|---|---|
| HEAD (production and fixture both at HEAD) | **18 passed** | the file never used the shared budget |
| production at HEAD, fixture asks for 3 | **18 passed** | the historical assertions hold once the fixture declares the budget |
| production with the A6 admission, fixture at HEAD (budget 1) | **10 failed / 8 passed** | the assertions need 2–3 concurrent materializations |
| production with the A6 admission, fixture asks for 3 (**this tree**) | **18 passed** | — |

The four runs are in `A7_BASELINE_BOTH_REVERTED.txt`, `A7_BASELINE_PRODUCTION_REVERTED.txt`,
`A7_BASELINE_FIXTURE_REVERTED.txt` and `A7_GREEN_SUITES.txt`. They are single-file swaps in
a copy of the tree under `/tmp`, so the shared worktree was never touched.

The production default stays at one and stays covered: `tests/agent-driven/integration/
nl-011-a6-materialize-admission.test.ts` asserts on the real store that only one
materialization runs at a time under the shared budget, and the A4/A5 suites cover the
admission itself.

---

## 2 · The reuse check: what exists and what does not

> 兼容旧库，先核对能否复用已有设置和可信调额入口。

**Settings that could hold the budget — none.** The tables of a real database are listed
in the probe output (`A7_CAPACITY_AUTHORITY_PROBE_RUN.txt` §1 observation 4): there is no
settings, configuration, capacity or budget table. The candidates that exist and why each
one is the wrong home:

| existing thing | where | why it is not the authority |
|---|---|---|
| `host_identity` (one row, `id=1`, actor uuid) | `revision-store.ts:374-376` | it is the identity of this installation, written once by `ensureHostIdentity`; it is not a configuration channel, and its `id=1` singleton is already spoken for |
| `migration` / `migration_step` | `migration-store.ts:73-85` | per-project migration jobs, not host configuration |
| `schema_migration` | `job-kind-migration.ts:121-124` | a schema version log |
| `engine_binding` | `revision-store.ts:445-451` | one row per project, pinned to an engine upstream sha |
| the `media.budget` in the payload of every `running` event | written by `claimMediaJob`, `revision-store.ts:1484-1486` | it is the **running history**, and the code itself says so: "the budget in force is written into the payload of every media claim event". It is a consequence of a claim, never a configuration. It is also read by `#mediaBudgetFloor()` (`:1539-1545`) as a *floor that never rises*, which is why "raise the budget afterwards" cannot work today |

**A trusted adjustment entry — none.** Today the amount can only be changed by:

* the environment variable, which is read **per process** (`configuredMediaCapacity()`,
  `media-admission.ts:196-204`), so two processes on one file may disagree; and
* the constructor injection, which is a code-level declaration of one connection; and
* `HOST_MEDIA_CAPACITY_MISMATCH` (`server.ts:444-446`), which only compares the injected
  store with the Host's own number **inside one process**.

There is no admin route, no CLI and no store method that changes the budget of a database.
So the proposal has to add one; §3.5 says how small it can be.

---

## 3 · The minimal proposal

### 3.1 One record per database

```
CREATE TABLE IF NOT EXISTS host_media_budget (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  capacity INTEGER NOT NULL,
  source   TEXT NOT NULL,          -- 'env_candidate' | 'explicit'
  actor    TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
```

One row, one database, written once at the first initialization and changed only through
the trusted entry. It follows the `host_identity` precedent (a singleton row in the same
database) rather than inventing a second store. A separate append-only history table is
**optional** and is MAIN's decision: the `running` event of every claim already records
the budget that was in force for that claim, so the history of what ran under which budget
exists either way.

### 3.2 The initialization rules (the compatibility rule)

| the database | the budget it starts with |
|---|---|
| new: no record, no running history | the environment candidate, else `MEDIA_ADMISSION_DEFAULT_CAPACITY` (1) |
| old: no record, but it has running history | `min(environment candidate, the smallest budget it has already run at)` — an old database is never silently raised |
| known: it has a record | the record, whatever the environment says |

The second row is the whole compatibility story: an old database keeps the behaviour it
has been running with, its `job`/`job_event` rows are not touched, and the new table is
added by the ordinary `CREATE TABLE IF NOT EXISTS` the constructor already runs
(`revision-store.ts:338-377`). Nothing is migrated and nothing is re-derived.

### 3.3 The environment is a first-time candidate, then a consistency declaration

* **First initialization**: the environment (or the constructor option) is a *candidate*.
  Two connections that open a fresh database at the same time must agree: the write is
  `INSERT OR IGNORE`, the winner's number is read back, and the loser uses the record —
  not its own candidate.
* **After that**: the environment is a *declaration*, never an instruction. A second
  process that declares a different number cannot change the amount.

**The one decision this proposal needs from MAIN** — what happens when a second process
declares a number that differs from the record:

* **(a) refuse to start**, with a distinct error next to the existing
  `HOST_MEDIA_CAPACITY_MISMATCH` (`server.ts:444-446`). Loud, matches the project's
  "fail loudly, never resolve silently" style, and makes the environment a real
  consistency check. Cost: a Host whose environment is stale does not start at all.
* **(b) start and use the record**, with the mismatch reported as a diagnostic. The amount
  still does not change, so the ruling is satisfied; cost: the operator learns about the
  mismatch only from a diagnostic.

**Recommendation: (a)**, with one refinement: an *absent* environment is not a declaration
and must not be a conflict — only an environment that names a number and contradicts the
record is one. The prepared acceptance case accepts either outcome, so MAIN can choose
without the test having to be rewritten.

### 3.4 The claim transaction reads the budget and the occupancy together

`claimMediaJob` (`revision-store.ts:1434-1500`) already runs the capacity check, the
occupancy, the candidate choice, the lease compare-and-set and the `running` event in one
write transaction (`this.atomic(...)`, `:1448`). What changes is only **where the budget
comes from**: `#effectiveMediaCapacity` (`:1525-1530`) must read the **record** inside that
same transaction instead of reading a field that was fixed when the connection was
constructed.

That single change is what removes the mixing: today the budget is a per-process field
(`#mediaCapacity`, `:311, :335`), so two connections over one file each carry their own
number. After the change the budget is a row, and the row is read under the same write
lock as the occupancy, so a budget that is updated while a claim waits for the lock is seen
by that claim.

`#mediaBudgetFloor()` (`:1539-1545`) changes role: it stops clamping every claim (that
clamp is what makes an explicit upgrade impossible today) and becomes **the initialization
source for an old database** (§3.2). The claim event still records the budget in force,
so the history keeps its meaning.

### 3.5 An explicit downgrade and an explicit upgrade

The trusted adjustment entry is one store method on MAIN's store, for example

```ts
revisionStore.setMediaBudget(capacity: number, actor: string): { previous: number; current: number }
```

which writes the record inside a write transaction and returns what changed. Two rules:

* **A downgrade does not preempt.** Lowering the record from two to one while two heavy
  local jobs are running does not kill them and does not take their slots back: they finish
  on their own leases. The next claim is refused while the occupancy is at or above the
  new budget, because the occupancy and the budget are read together (§3.4). No job is
  settled, cancelled or failed by a budget change.
* **An upgrade takes effect only after the authority was updated.** Raising the record
  from one to two changes what the *next* claim may do and nothing before it: a claim that
  was already refused stays refused, and a claim that is inside the transaction that
  performed the update sees the new number only if it read the record after the update
  committed — which is why the read has to be inside the claim transaction (§3.4) and not
  in a cache.

The entry may be a store method only (the smallest thing that works); whether it is also
exposed as an HTTP route or a CLI command is MAIN's decision, and the routing surface is
MAIN's anyway.

### 3.6 What does not change

* The four producers, their kinds, the global head, the project rotation, the refusal
  reasons and the `running` event shape (`media.budget`, `media.producer`) — all untouched.
* The producer side of this lane: the materialize producer already asks the shared
  admission (`#claim`, `materialize-service.ts:363-390`) and needs no change for any of
  this.
* The public contracts in `contracts/` — nothing in the proposal changes a public payload.
  The `running` event keeps carrying `media.budget`, and it now carries the budget that
  the record was in force with.

---

## 4 · File ownership

| file | owner | what it would need |
|---|---|---|
| `src/host/projects/revision-store.ts` | **MAIN** | the `host_media_budget` table; reading the record inside `claimMediaJob`; the initialization rules; `setMediaBudget` |
| `src/host/media-admission.ts` | **MAIN** | the meaning of the environment variable (candidate → declaration); the new error code for a conflicting declaration; the new public types |
| `src/host/server.ts` | **MAIN** | the composition: pass the candidate instead of a fixed number, and turn a conflicting declaration into a refusal (or a diagnostic, per §3.3) |
| `src/host/persistent-job-store.ts` | **MAIN** | a thin pass-through for the adjustment entry, if the entry is exposed through the job store |
| `contracts/` | **MAIN** | nothing: no public payload changes |
| `src/host/materialize/materialize-service.ts` | **this lane** | already changed: the producer asks the shared admission and its drain converges the queue (§5) |
| `tests/wave2/m3/drain-liveness.test.ts` | **this lane** | already changed: one fixture line, no assertion touched |
| `tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts` | **this lane** | already there from A6 |
| `tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts` | **this lane** | **prepared, all four cases skipped** (§6) |
| `docs/execution/nl-011-queue-recovery/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs` | **this lane** | **prepared**: the acceptance probe (§6) |

---

## 5 · The producer side that this lane did change

`src/host/materialize/materialize-service.ts` (the only production file this lane owns):

* the materialization asks the shared admission **by its own job id** (`#claim`,
  `materialize-service.ts:363-383`, with `expectJobId`), so it never takes the head of
  somebody else's job;
* a refusal takes nothing: no lease, no attempt, no `running` event, the row stays
  `queued`;
* the drain converges the queue inside one call: a pass that started nothing new ends the
  call, and **every row is attempted at most once per drain call**, so a row that failed
  retryably is left retryable for a later poll instead of being taken again in a loop.

The last rule is what keeps the frozen M3 file green: without it, the drain re-took the
row that had just failed retryably inside the same call, and the case "leaves the row
retryable when the layer below says the facts were not verified" hung.

---

## 6 · The tests

### 6.1 Prepared here, NOT RUN

`tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts` — four cases, all
**skipped** (`4 skipped`, exit 0), because the change they pin belongs to MAIN:

1. *runs one heavy local job at a time over one database, whichever connection starts
   first* — the mixing counterexample: the connection that declared two may not take a
   second slot. **Broken today** (the probe's T1/T3).
2. *holds the connection that declares more to the budget of the database* — the other
   start-up order. Already holds today; kept as the regression guard.
3. *does not let the environment change the budget of a database that already has one* —
   the re-open scenario. Accepts either of the two outcomes of §3.3 (refuse to start, or
   start and use the record).
4. *does not preempt running work when the budget is lowered, and takes an upgrade up only
   after the authority was updated* — the body is empty on purpose: the trusted adjustment
   entry does not exist yet, and its shape decides how the case is written.

### 6.2 Prepared here, red by design

`docs/execution/nl-011-queue-recovery/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs`

```
NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs
```

It covers exactly the scenarios the ruling names — **two connections, both start-up
orders, and the re-open** — and it prints two lists:

* §1 *what the tree does today*: **4/4 observations hold** (asserted; a mismatch fails the
  probe);
* §2 *what the ruling requires*: **0/4 exercisable properties hold**, 2 more are *not
  exercisable* until a trusted adjustment entry exists.

The exit code is 0 only when §1 and §2 both hold, so **on today's tree the probe exits 1
by design**: it is the acceptance probe for the MAIN-owned change, not a gate on the tree
as it stands. The same file must exit 0 once that change has landed. Nothing renders and
no provider is called: the producers only contribute the durable rows the admission reads.

### 6.3 What MAIN should add with the change

The same three scenarios as vitest cases, plus the two that need the adjustment entry
(downgrade without preemption, upgrade after the update). The probe's §2 list (T1…T6) is
the checklist.

---

## 7 · What was not done

* No MAIN-owned file was edited: not `revision-store.ts`, not `media-admission.ts`, not
  `server.ts`, not `persistent-job-store.ts`, not `contracts/`.
* No heavy media was run: no rendering, no encoding, no GPU, no provider call. Every case
  and the probe stop at the admission.
* No stage PASS and no independent review is claimed here. The frozen M3 file is green and
  the focused suites are green; whether the change is right is MAIN's and the reviewer's
  call.
* The 1/2 mixing is **not** implemented — it is proposed, and the acceptance criteria for
  it are written down and executable.
