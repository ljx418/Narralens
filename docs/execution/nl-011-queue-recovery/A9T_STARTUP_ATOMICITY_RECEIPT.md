# NL-011-A9T · the start-up boundary made atomic — implementation receipt

**Task:** `task_349827bb85fb` · **dispatch:** `ctx_770bd5ffc7c4` · **terminal:** `term_0d9bd7c6c312c0de19fcec6593604c42`
**Finding source (canonical, read-only):** `docs/execution/nl-011-queue-recovery/NL011_A9S_STARTUP_INDEPENDENT_REVIEW.md` (P1 and P2)
**Frozen boundary and test list (written before the change):** `A9T_STARTUP_BOUNDARY_AND_TEST_PLAN.md`
**Predecessor:** `A9S_STARTUP_LOCK_SEAM_RECEIPT.md` (the A9S candidate: busy timeout, WAL, failed-connection release)

Scope: the start-up / `MigrationStore` initialization seam and pinpoint tests. No other shared logic, no
lifecycle change, no media run, no browser run, no GPU, no full suite, no commit, no push.

---

## 1. What the review found, and what this ticket did about it

| # | finding | what changed |
|---|---|---|
| P1 | two processes can read the same missing column and both add it — the check and the `ALTER` that acts on it were two decisions | the schema is now **ONE write transaction** (`BEGIN IMMEDIATE` … `COMMIT`) and the fresh `CREATE TABLE project_state` carries `attention_reason` and `control_revision`, so a fresh database needs no `ALTER` at all and only an old database reaches the `ALTER` path — under the write lock |
| P2 | an unusable declaration was refused **after** the database was opened: the file was created and the handle of the connection that was opened was left behind | the pure validation now runs **before** `new DatabaseSync(path)`, so a refused declaration leaves no file and no descriptor |

## 2. The boundary, as implemented

```
1.  validate the declaration          (moved)  mediaCapacityDeclaration(option) → MEDIA_CAPACITY_INVALID
2.  open the connection                (unchanged)
3.  prepare the connection             (unchanged, A9S)  busy_timeout → WAL (busy-only retry) → foreign_keys
4.  THE SCHEMA, in ONE write transaction (new)  BEGIN IMMEDIATE … CREATE TABLE … the column check and
                                                the ALTER that follows it … COMMIT
5.  the job-kind migration             (unchanged, OUTSIDE)  its own BEGIN IMMEDIATE (job-kind-migration.ts:202)
6.  the first initialization of the budget (unchanged, OUTSIDE)  the store's own atomic()
```

* **No transaction inside a transaction.** The start-up transaction is *not* the store's `atomic()`: the
  first initialization of the budget must stay the first call to it, because that is the decision the A7/A9
  acceptance races (the A7 suite installs its hook on `RevisionStore.prototype.atomic`). The job-kind
  migration and the budget initialization each open a transaction of their own and run **after** the schema
  transaction has been closed — `migration-store.ts` opens no transaction of its own at all, and
  `job-kind-migration.ts:202` is the only other `BEGIN IMMEDIATE` in that path.
* **The journal mode is still made before the transaction** (a journal mode cannot be changed inside one),
  and the existing bounded busy timeout (`STARTUP_BUSY_TIMEOUT_MS = 5_000`) is still configured before the
  first statement that may take a lock. Nothing was widened.
* **A failed start-up closes the connection and rethrows the original error.** The schema transaction is
  rolled back when it fails, so the database is left exactly as it was found, and a
  "duplicate column name" is **never swallowed** to make a race look like a success — the A9T suite proves
  that error still surfaces, verbatim.
* **The pure validation is before the connection.** The declaration is settled, then the connection is
  opened. A refused start-up creates nothing.

## 3. The evidence

### 3.0 The frozen cases, as implemented

| frozen case | where it is implemented |
|---|---|
| T1 · an unusable capacity is refused **before** the database is opened | the A9T file, case 1 — `MEDIA_CAPACITY_INVALID`, no file, no descriptor (0, -1 and 1.5) |
| T2 · two processes, the same **fresh** database, the same declaration | the A9T file, case 2 — forced race, both accepted, one budget row |
| T3 · two processes, the same **old** database (missing columns) | the A9T file, case 3 — forced race, both accepted, each column added exactly once |
| T4 · two processes, different declarations | the A9T file, case 4 — forced race, exactly one refusal, refused on its merits (`HOST_MEDIA_CAPACITY_MISMATCH`); the A9S file keeps its own (unforced) version of the same case |
| T5 · a start-up that fails leaves the database as it was, and it can start again | the A9T file, case 5 — the real `duplicate column name` surfaces, the tables are rolled back, the descriptor is closed, and the repaired database starts |
| T6 · the A9 matrix | the A7 file (10), the A9S file (4) and the 8 focused files (113) — §3.3 |

### 3.1 The negative control — the pre-fix bytes, reconstructed and hash-proven

The A9 and A9S candidates were never committed, so `git checkout` would destroy the user's dirty work.
`A9T_RECONSTRUCT_PREFIX_BYTES.py` rebuilds the pre-fix bytes by reversing exactly the edits of this ticket
(and the `sed` re-indentation of the two DDL blocks, on the same line ranges), and **refuses to emit
unless the result hashes to the sha256 the A9S receipt froze**:

```
src/host/projects/revision-store.ts
  reconstructed sha256: b294e7f50a2bae62d6ce24351afd5d764d8e879fddbbe4fdd8ceb0aef47dfb8e
  expected by the A9S receipt: b294e7f50a2bae62d6ce24351afd5d764d8e879fddbbe4fdd8ceb0aef47dfb8e
  MATCH: the rebuild is byte-for-byte the pre-fix file
src/host/projects/sqlite-startup-seam.ts
  reconstructed sha256: 11e3e4927eb437316118a95c3c2722e0902b5c1fd9b357e61568da72ddf76427
  expected by the A9S receipt: 11e3e4927eb437316118a95c3c2722e0902b5c1fd9b357e61568da72ddf76427
  MATCH: the rebuild is byte-for-byte the pre-fix file
```

The new suite was then run against those exact bytes and **went red** — `A9T_NEGATIVE_CONTROL.txt`, exit 1,
**5 of 5 failed**:

| case | pre-fix | what it showed |
|---|---|---|
| an unusable capacity is refused before the database is opened | ❌ `expected true to be false` — **the file was created** | P2 reproduces |
| two processes, same declaration, fresh database | ❌ `Error: duplicate column name: attention_reason` | P1 reproduces, on a fresh database too |
| two processes, same declaration, old database | ❌ `Error: duplicate column name: attention_reason` | P1 reproduces on the old database |
| two processes, different declarations | ❌ `duplicate column name` instead of `HOST_MEDIA_CAPACITY_MISMATCH` | the loser never reached the budget judgement |
| a start-up that fails leaves the database as it was | ❌ the tables the failed start-up created were left behind (`asset_import_journal`, `edit_idempotency`, `host_identity`, `host_media_budget`, `migration`, `migration_step`, `revision_event`) | the schema was not one transaction |

The **descriptor** half of P2 was measured separately, on the same pre-fix bytes:

```
refusal: RangeError: MEDIA_CAPACITY_INVALID:0
descriptors before: 70 after: 71 leaked: 1      ← pre-fix
refusal: RangeError: MEDIA_CAPACITY_INVALID:0
descriptors before: 42 after: 42 leaked: 0      ← the fixed bytes
```

The fixed bytes were restored afterwards and re-verified by hash (§3.4).

### 3.2 The forced race — a hook that lives in the test process only

`tests/fixtures/startup-race-initializer.ts` opens the same database at a moment both processes agreed on,
and can be **ordered** against the other one. It patches the SQLite binding of *its own* process — no
production code carries a test hook. Two rendezvous points:

* **before the lock** — the first statement of the connection waits for the other process, so the two of
  them really contend for the write lock;
* **after the column read** — a process that has really read `PRAGMA table_info(project_state)` waits for
  the other one to have read it too, before either of them acts on the answer.

The second rendezvous is used **only when the connection holds no write lock**: a barrier inside the lock
would deadlock (the holder waits for the other process, the other process waits for the lock). That is
also exactly the difference between the two versions of the start-up — on the pre-fix bytes the column read
happens outside any transaction, so the barrier applies and the race is real; on the fixed bytes the read
happens inside the transaction, so the barrier is skipped and the write lock serialises the two processes.
The negative control shows the race really fires: the pre-fix run fails with the review's own
`duplicate column name: attention_reason`.

### 3.3 The runs

| window | log | result |
|---|---|---|
| the new A9T file (T1–T5) | `A9T_MATRIX_RUN.txt` | **19 passed / exit 0** together with the A9S file (4) and the A7 file (10) |
| the A9 matrix — the 8 focused files | `A9T_FOCUSED_SUITES.txt` | **113 passed / exit 0** (`--testTimeout=60000`, 158 s) |
| the host-composition file (the one `new DatabaseSync` site) | — | **12 passed / exit 0** |
| the negative control (pre-fix bytes) | `A9T_NEGATIVE_CONTROL.txt` | **5 failed / exit 1** — the finding reproduces |
| type check | `A9T_TSC.txt` | see §3.5 |

**An honest note on the batch run.** The first run of the 8 focused files, with vitest's default 5 s
timeout, was **red on two cases** — `shared-media-admission-host.test.ts` ("a real Host project creation
waits for the shared media budget instead of taking a lease of its own": *Test timed out in 5000ms*) and an
ordering assertion in `nl-011-a5-shared-admission-startup.test.ts`. Neither is this ticket's doing:

* the timed-out case **fails identically on the pre-fix bytes** (same command, same `A9T_NEGATIVE_CONTROL`
  swap), and it **passes when it is given room** (`--testTimeout=60000` → 5523 ms): the case needs more
  than vitest's default budget on this machine at the moment, and it is a load artifact, not a behaviour
  change;
* the ordering assertion passes when its file is run **singly** (3 passed / exit 0) and is sensitive to
  parallel load — a different ordering case of the same file failed in the second batch run and passed in
  the third;
* the third batch run was **113 passed / exit 0**.

### 3.4 File sha256 (read from disk at hand-over time)

| file | sha256 |
|---|---|
| `src/host/projects/sqlite-startup-seam.ts` (modified) | `b418a2f5a2c19958c8c48a7debd77aa486c5b94cd14ade7dfb16b64c90eb6a5a` |
| `src/host/projects/revision-store.ts` (modified) | `b206bb86d9c324798672e5d32cfbb6c76db72e5ffeb0bb63479c9a6b369945ae` |
| `tests/fixtures/startup-race-initializer.ts` (new) | `25e58f191b060675667cc03596da72f501492dc88bff4f778231edc494f03921` |
| `tests/agent-driven/integration/nl-011-a9t-startup-atomicity.test.ts` (new) | `09cc273718cc21af358daa978c2cb0deaadf53911539d6225f765cabcf1b6626` |
| `docs/execution/nl-011-queue-recovery/A9T_RECONSTRUCT_PREFIX_BYTES.py` (new) | `a8aa181dd91af2a2f7bddac1e2a5bb53b742954975b61e24f11a982a72dee743` |
| `docs/execution/nl-011-queue-recovery/A9T_PREFIX_REVISION_STORE.ts` (the pre-fix bytes) | `b294e7f50a2bae62d6ce24351afd5d764d8e879fddbbe4fdd8ceb0aef47dfb8e` |
| `docs/execution/nl-011-queue-recovery/A9T_PREFIX_SQLITE_STARTUP_SEAM.ts` (the pre-fix bytes) | `11e3e4927eb437316118a95c3c2722e0902b5c1fd9b357e61568da72ddf76427` |

`src/host/projects/revision-store.ts` was already dirty from A9 and A9S and was **not** reset or stashed;
the A9T change is layered on top of that dirty state.

### 3.5 An honest note on the type check

`npx tsc --noEmit` exits **2**, and all four errors are in **a file that is not mine**:

```
tests/agent-driven/media/project-cover-reservation.test.ts(1020,13): error TS2451: Cannot redeclare block-scoped variable 'request'.
tests/agent-driven/media/project-cover-reservation.test.ts(1021,13): error TS2451: Cannot redeclare block-scoped variable 'before'.
tests/agent-driven/media/project-cover-reservation.test.ts(1022,13): error TS2451: Cannot redeclare block-scoped variable 'request'.
tests/agent-driven/media/project-cover-reservation.test.ts(1023,13): error TS2451: Cannot redeclare block-scoped variable 'before'.
```

That file is **untracked**, belongs to the concurrent cover lane (`mtime 12:54`, after this ticket's clean
`tsc` run at 12:30), and is outside this lane's write scope; it was not edited. Every file this ticket
touched type-checks clean.

## 4. Reviewed, and deliberately **not** changed

| path | what the review found | why it is not changed here |
|---|---|---|
| `job-kind-migration.ts:97–117` | a legacy database whose `job` table is still at version 1 is **not safe** under two concurrent cold starts: the decision ("does this need the migration?"), the backup (`VACUUM INTO`, which cannot run inside a transaction) and the migration itself are three separate windows. The second process can remove the first process's backup, or fail on the `schema_migration` row it inserts | the fix needs either a start-up mutex (a new file next to the database, with a staleness policy — a Host that can never start again is the failure mode this module exists to prevent) or a redesign of the backup boundary. Both change operator-visible semantics, so this is **reported as a design question**, not implemented here. The migration stays **outside** the start-up transaction, so nothing is nested |
| `migration-store.ts:178` | `setTargetSnapshot` adds `target_total_frames` with an unconditional `ALTER TABLE` — the same shape as P1, on a **runtime** path | it is not the start-up seam and it is not reachable from a start-up. Reported as an open item |

## 5. NOT_RUN (declared, not claimed)

* **No media run, no browser run, no GPU, no full suite** — forbidden by the task and not attempted.
* **No independent external review and no stage PASS** — this receipt is the implementer's own evidence;
  the independent reviewer and MAIN's acceptance are still open.
* **No L2/L3/R6 grading** — the whole ticket is L1 (pure/mock and two real local subprocesses).
* **The job-kind migration race was not fixed** (§4) — it is reported, not implemented.
* **The busy behaviour on a remote filesystem (NFS/SMB) was not examined**; the seam only covers the
  local-file cold-start window the finding describes.
* **The pre-fix bytes were reconstructed, not recovered from a commit** — the proof of that reconstruction
  is the sha256 the A9S receipt froze, and the two artefacts are kept next to this receipt.

## 6. Hand-back

Scope held: only the start-up / `MigrationStore` initialization seam and pinpoint tests changed; no
lifecycle change, no other lane's file modified, no commit, no push, no change to `main`.
