# NL-011-A9T · the start-up boundary and the test list, frozen before the change

**Task:** `task_349827bb85fb` · **dispatch:** `ctx_770bd5ffc7c4`
**Finding source (canonical, read-only):** `docs/execution/nl-011-queue-recovery/NL011_A9S_STARTUP_INDEPENDENT_REVIEW.md`
**Predecessor:** `A9S_STARTUP_LOCK_SEAM_RECEIPT.md` (the A9S candidate: busy timeout, WAL, failed-connection release)

This document freezes **what the start-up may change** and **which case proves what** before any
byte of production code moves. The implementation follows it; a case that is not on this list is
not a case this ticket may add.

---

## 1. The two gaps the independent review found

| # | gap | where | why it is a gap |
|---|---|---|---|
| P1 | two processes may read the same missing column and both add it | `revision-store.ts:432–446` (the `PRAGMA table_info` check and the `ALTER TABLE` that follows it) | the check and the statement that acts on it are two separate decisions, and the fresh `CREATE TABLE project_state` does not carry `attention_reason` or `control_revision`, so *every* fresh start-up performs those `ALTER`s |
| P2 | an unusable declaration is refused after the database was opened | `revision-store.ts:345–364` (`new DatabaseSync(path)` runs before `mediaCapacityDeclaration(...)`, and the refusal happens outside the failure cleanup) | the refused start-up creates the file and leaves the handle of the connection it opened behind |

Both gaps **predate A9S**; A9S closed the busy-timeout window, not these two.

## 2. The frozen start-up boundary

The start-up of one database is the following ordered sequence. Only the steps marked *(new)* or
*(moved)* change; everything else keeps its place and its meaning.

```
1.  validate the declaration                      (new — pure, no connection)
      mediaCapacityDeclaration(option)  →  throws MEDIA_CAPACITY_INVALID / RangeError
      researchProfileEnabled()            →  reads the environment
2.  open the connection                          (unchanged)   new DatabaseSync(path)
3.  prepare the connection                       (unchanged, A9S)
      PRAGMA busy_timeout=5000
      PRAGMA journal_mode=WAL        (busy-only retry, A9S — a journal mode cannot be changed
                                      inside a transaction)
      PRAGMA foreign_keys=ON
4.  THE SCHEMA, in ONE write transaction          (new)
      BEGIN IMMEDIATE
        CREATE TABLE IF NOT EXISTS …              (unchanged, plus the two columns below)
        the column check and the ALTER that follows it   ← one decision, under the lock
      COMMIT
5.  the job-kind migration                        (unchanged, OUTSIDE — it opens its own
                                                   transaction; nesting is forbidden)
6.  the first initialization of the budget        (unchanged, OUTSIDE — the store's own
                                                   `atomic()` opens its own transaction)
```

**The rules of the boundary**

1. **No transaction inside a transaction.** Step 4 opens and closes its own transaction; step 5
   opens one of its own (`job-kind-migration.ts:202`) and step 6 opens one through the store's
   `atomic()`. Neither is inside step 4. The start-up transaction is therefore **not** the store's
   `atomic()`: that one is the runtime transaction, and the first initialization of the budget —
   the decision the A7/A9 cases race — must stay the first call to it.
2. **The journal mode is made before the transaction**, because a journal mode cannot be changed
   inside one.
3. **The busy timeout stays the existing bounded one** (`STARTUP_BUSY_TIMEOUT_MS = 5_000`), and it
   is still configured before the first statement that may take a lock. A `BEGIN IMMEDIATE` waits
   for the write lock through that timeout (proved: 5 005 ms, then `database is locked`, errcode 5).
4. **A refused start-up closes the connection it opened** and rethrows the original error. The
   error is never replaced by a friendlier one and never swallowed — not a `duplicate column`, not
   a busy answer, not a corrupt file (`file is not a database`, errcode 26 — which is not busy and
   is therefore raised at once).
5. **The pure validation happens before the connection is opened**, so a refused declaration
   leaves no file on disk and no descriptor behind.

## 3. The frozen test list

Every case below is a case this ticket implements. The *proof* column names what makes the case
meaningful — a case that cannot fail on the old bytes proves nothing.

| # | case | proves | on the pre-fix bytes |
|---|---|---|---|
| T1 | an unusable capacity is refused **before** the database is opened | no file, no descriptor, the same `MEDIA_CAPACITY_INVALID` | **red**: the file exists and the descriptor count grew |
| T2 | two processes open the **same fresh** database at the same moment, both declaring the same budget | both accepted, one budget row | **red**: `duplicate column name: attention_reason` |
| T3 | two processes open the **same legacy** database (missing columns) at the same moment | both accepted, the columns added exactly once | **red**: `duplicate column name` |
| T4 | two processes open the same fresh database with **different** declarations | exactly one accepted, the other refused **on its merits** (`HOST_MEDIA_CAPACITY_MISMATCH`), not on a lock | covered by the A9S file (A9 matrix) |
| T5 | a start-up that fails leaves the database **exactly as it was** and can be started again | the transaction rolls back, the connection is closed, the real error surfaces | **red**: the tables the failed start-up created are left behind |
| T6 | the A9 matrix (the capacity-authority file and the A9S seam file) | nothing that was already proved is broken | — |

**The forced race.** T2 and T3 are *forced*, not hoped for: the two processes are ordered by a
hook that lives **in the test process only** (no production change) and puts them at the same
point before they contend for the write lock. The hook has two rendezvous points:

* **before the lock** — both processes arrive before the first statement of the connection;
* **after the column read** — both processes have really read `PRAGMA table_info(project_state)`
  before either of them acts on it.

The second rendezvous is **skipped when the connection holds a write lock**: a barrier inside the
lock would deadlock (the holder waits for the other, the other waits for the lock). That is why
the hook is only used where it cannot deadlock — and it is exactly the difference between the two
versions: on the old bytes the column read happens outside any transaction, so the barrier applies
and the race is real; on the new bytes the read happens inside the transaction, so the barrier is
skipped and the two processes are serialized by the write lock.

## 4. Reviewed, and deliberately **not** changed

| path | what the review found | why it is not changed here |
|---|---|---|
| `job-kind-migration.ts:97–117` | a legacy database whose `job` table is still at version 1 is **not safe** under two concurrent cold starts: the decision ("does this need the migration?"), the backup (`VACUUM INTO`, which cannot run inside a transaction) and the migration itself are three separate windows. The second process can remove the first process's backup, or fail on the `schema_migration` row it inserts | the fix needs either a start-up mutex (a new file next to the database, with a staleness policy — a Host that can never start again is the failure mode this module exists to prevent) or a redesign of the backup boundary. Both change operator-visible semantics, so they are **reported as a design question**, not implemented here |
| `migration-store.ts:178` | `setTargetSnapshot` adds `target_total_frames` with an unconditional `ALTER TABLE` — the same shape as P1, on a **runtime** path, not on the start-up path | it is not the start-up seam. It is reported as an open item; it is not reachable from a start-up |
| `revision-store.ts` — the fresh `project_state` | the fresh `CREATE TABLE` does not carry `attention_reason` or `control_revision`, so every fresh start-up performed two `ALTER`s | **fixed here**: the fresh definition carries both columns, so a fresh database needs no `ALTER` at all and only an old database reaches the `ALTER` path — under the lock |

## 5. What this ticket does not do

* No lifecycle change, no media run, no browser run, no GPU, no full suite.
* No change to any other lane's file (`src/host/media/project-cover-candidate-read.ts` is the
  concurrent cover lane's and is not touched).
* No commit, no push, no change to `main`.
* No independent review and no stage PASS: the receipt is the implementer's own evidence.
