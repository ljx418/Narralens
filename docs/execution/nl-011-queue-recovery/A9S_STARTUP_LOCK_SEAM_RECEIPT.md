# NL-011-A9S · the start-up lock seam — implementation receipt

**Task:** `task_80564c88d3c4` · **dispatch:** `ctx_873e22df605a` · **terminal:** `term_b9f8f4cdb565f759fe9b22bf273c2465`
**Finding source (canonical, read-only):** `docs/execution/nl-011-queue-recovery/NL011_A9_CAPACITY_INDEPENDENT_REVIEW.md`
**Scope:** the start-up seam and pinpoint tests only. No lifecycle change, no media run, no full suite.

---

## 1. The finding

The independent review found that **6 of 6** simultaneous cold starts on the same fresh database
lost the race on one side, with `ERR_SQLITE_ERROR: database is locked`. The stack pointed at the
`MigrationStore` constructor (`migration-store.ts:70–86`), reached from the `RevisionStore`
constructor (`revision-store.ts:344–357`):

> 此时尚未配置 busy timeout 或进入预算判定

The review also recorded that the gap **predates A9**: the working tree and the baseline HEAD both
construct `MigrationStore` *before* the `busy_timeout` pragma, and `migration-store.ts` is identical
to HEAD. So the first statement that may take a lock — `CREATE TABLE IF NOT EXISTS migration …` —
ran on a connection that had no busy handler configured at all.

## 2. What changed

### 2.1 A new start-up seam — `src/host/projects/sqlite-startup-seam.ts` (new)

```ts
export const STARTUP_BUSY_TIMEOUT_MS = 5_000;

export function withBusyOnlyRetry<T>(
  work: () => T,
  options: { readonly attempts?: number; readonly delayMs?: number } = {},
): T {
  const attempts = Math.max(1, options.attempts ?? 20);
  const delayMs = Math.max(0, options.delayMs ?? 50);
  for (let attempt = 1; ; attempt += 1) {
    try { return work(); }
    catch (error) {
      if (attempt >= attempts || !isSqliteBusyError(error)) throw error;
      waitMs(delayMs);
    }
  }
}

export function prepareStartupConnection(db: DatabaseSync): void {
  db.exec(`PRAGMA busy_timeout=${STARTUP_BUSY_TIMEOUT_MS};`);
  withBusyOnlyRetry(() => { db.exec("PRAGMA journal_mode=WAL;"); });
  db.exec("PRAGMA foreign_keys=ON;");
}
```

Three properties of this seam, each deliberate:

* **The busy timeout is the *existing* bounded one.** `STARTUP_BUSY_TIMEOUT_MS = 5_000` is the same
  value the pre-existing `PRAGMA busy_timeout=5000` carried. Nothing was widened.
* **Only SQLite busy is retried.** The retry predicate is the **canonical** helper
  `isSqliteBusyError` imported from `src/host/media-admission.ts:295–304` — *not* a second copy.
  A busy answer (`errcode` 5 = `SQLITE_BUSY`, 6 = `SQLITE_LOCKED`, or a "database is locked"
  text) is waited for; **every other error is raised on the first attempt**, unwaited and
  un-swallowed. The bound is 20 attempts × 50 ms of `Atomics.wait` (a synchronous, non-spinning
  sleep), so the retry cannot run away.
* **The retry exists for one statement only.** A probe established that `busy_timeout` **is**
  honoured by `CREATE TABLE` (it waited 301 ms and then failed) but that `PRAGMA journal_mode=WAL`
  **never runs the busy handler** (it failed after 0 ms). Moving the timeout alone therefore does
  *not* close the WAL switch — which is exactly the fallback the task allows. The retry is
  confined to that single statement at the initialization seam; no other call site uses it.

### 2.2 `src/host/projects/revision-store.ts` — the constructor now runs behind the seam

The DDL block was extracted verbatim into a private `#initializeSchema()` (the byte content of the
DDL is unchanged; only the enclosing method changed), and the constructor became:

```ts
this.#db = new DatabaseSync(path);
this.databasePath = path;
this.#mediaCapacityDeclaration = mediaCapacityDeclaration(options.mediaCapacity);
this.#mediaResearchEnabled = options.mediaResearchEnabled ?? researchProfileEnabled();
let initialized: { readonly migrations: MigrationStore; readonly mediaCapacity: number };
try {
  initialized = this.#initializeSchema();
} catch (error) {
  try { this.#db.close(); } catch { /* the database is already gone */ }
  throw error;
}
```

**Order inside `#initializeSchema()`** (`revision-store.ts:381–382` onward):

1. `prepareStartupConnection(this.#db)` → `busy_timeout` **first**, then `journal_mode=WAL`
   (busy-only retry), then `foreign_keys=ON`;
2. `new MigrationStore(this.#db)` → the `CREATE TABLE`/`CREATE INDEX` DDL — now behind the timeout;
3. the rest of the DDL, the `ALTER`s, `migrateJobKind`;
4. `#initializeMediaBudget(...)` → the budget row, last, as before.

The relative order of **WAL before foreign keys is preserved** (the pre-fix single pragma line was
`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;`).

**Failed-connection release.** Before this change only the *budget refusal* path closed the
connection; a failure in the DDL left the handle open (the negative control measured **26** open
descriptors where the baseline was **23** — three leaked handles). Now **every** start-up failure
closes the connection it opened, and the original error is rethrown unchanged.

### 2.3 Pointpin tests

* `tests/fixtures/media-budget-gated-initializer.ts` (new) — one process that is *preloaded*
  (the store module loaded, the database **not** open), waits for a gate file, waits for a shared
  epoch-millisecond moment, and only then opens the store. Both processes are released by **one
  gate** into the **same millisecond**.
* `tests/agent-driven/integration/nl-011-a9-startup-lock-seam.test.ts` (new, 4 cases):
  1. two processes, same declaration → **both accepted**, one budget row, no "locked" anywhere;
  2. two processes, different declarations → **exactly one accepted, one explicitly refused** with
     `HOST_MEDIA_CAPACITY_MISMATCH` (not a lock error), one budget row;
  3. a failing start-up leaves **no handle behind** (`/proc/self/fd` count back to baseline);
  4. the retry waits for busy and raises every other error at once (unit case).

## 3. Evidence

### 3.1 The negative control — the pre-fix bytes, reconstructed and hash-proven

The A9 work in `revision-store.ts` is **uncommitted dirty user work**, so `git checkout` was not an
option. `docs/execution/nl-011-queue-recovery/A9S_RECONSTRUCT_PREFIX_BYTES.py` reverses the three
seam edits and **refuses to emit unless the result hashes to the sha256 the A9 receipt froze**:

```
reconstructed sha256: c5ff2a5e42a3bd60a5cf548af76e800c0883965eefb2cf8905c4620f767ddc96
expected by the A9 receipt: c5ff2a5e42a3bd60a5cf548af76e800c0883965eefb2cf8905c4620f767ddc96
MATCH: the rebuild is byte-for-byte the pre-fix file
```

The new suite was then run against that exact pre-fix file and **went red** —
`docs/execution/nl-011-queue-recovery/A9S_NEGATIVE_CONTROL.txt`, exit 1:

| case | pre-fix | what it showed |
|---|---|---|
| two processes, same declaration | ❌ `Error: database is locked` | the finding reproduces |
| two processes, different declarations | ❌ `Error: database is locked` (not the budget refusal) | the loser never reached the budget judgement |
| no handle behind after a failed start-up | ❌ `expected 26 to be 23` | three handles leaked by the DDL failure path |
| the retry unit case | ✅ stayed green | **honest note**: the pre-fix file does not call the new helper, so this case cannot distinguish the two versions |

The fixed bytes were restored afterwards and re-verified (sha256 below).

### 3.2 The two required windows — logs kept

| window | log | result |
|---|---|---|
| the gated two-process start-up (same + different declaration) | `A9S_GATED_STARTUP_RUN.txt` | **4 passed, exit 0** (`12:08:33`) |
| the A9 old-database boundary, run **singly** | `A9S_OLD_DB_BOUNDARY_RUN.txt` | **3 passed / 7 skipped, exit 0** (`12:02:50`) |
| the capacity-authority file (whole file) | `A9S_CAPACITY_SUITE_RUN.txt` | **10 passed, exit 0** (`12:03:08`) |
| the A9 focused batch (8 files) | `A9S_FOCUSED_SUITES.txt` | **113 passed, exit 0**, 166 s (`12:03:38`) |
| type check | `A9S_TSC.txt` | see §3.4 |

### 3.3 File sha256 (read from disk at hand-over time)

| file | sha256 |
|---|---|
| `src/host/projects/sqlite-startup-seam.ts` (new) | `11e3e4927eb437316118a95c3c2722e0902b5c1fd9b357e61568da72ddf76427` |
| `src/host/projects/revision-store.ts` (modified) | `b294e7f50a2bae62d6ce24351afd5d764d8e879fddbbe4fdd8ceb0aef47dfb8e` |
| `tests/fixtures/media-budget-gated-initializer.ts` (new) | `b7fcb016d6887d537600520759d0d0b906526485e107406c2c2efff06c876f96` |
| `tests/agent-driven/integration/nl-011-a9-startup-lock-seam.test.ts` (new) | `a14bb30514987b8b810a13873fe5e6b90fc5e4757ccdb7c13a2335a89b85fdb5` |
| `docs/execution/nl-011-queue-recovery/A9S_RECONSTRUCT_PREFIX_BYTES.py` (new) | `71ebf4e9a884b4096447e15cc47f4247d9b730504b7ecd84df70af357376eb86` |

`src/host/projects/revision-store.ts` was already dirty from A9 and was **not** reset or stashed;
the seam change is layered on top of that dirty state.

### 3.4 An honest note on the type check

`npx tsc --noEmit` exits **2**, and both errors are in a **file that is not mine**:

```
src/host/media/project-cover-candidate-read.ts(262,69): error TS2322: Type 'unknown' is not assignable to type 'number'.
src/host/media/project-cover-candidate-read.ts(279,5): error TS2322: Type 'unknown' is not assignable to type 'number'.
```

That file is **untracked**, was written by the concurrent cover lane
(`task_57fab408b0f1`, mtime `Dec 9 12:06`) and is **outside this lane's write scope**; it was not
edited. Before that file existed, the same `tsc --noEmit` was **exit 0**. Every file this ticket
touched type-checks clean; the one error that *was* mine
(`nl-011-a9-startup-lock-seam.test.ts(149,28)` — `TS2532` under `noUncheckedIndexedAccess`) was
fixed before hand-over and the suite was re-run green afterwards.

## 4. NOT_RUN (declared, not claimed)

* **No media run, no browser run, no GPU, no full suite** — forbidden by the task and not attempted.
* **No independent external review and no stage PASS** — this receipt is the implementer's own
  evidence; the independent reviewer and MAIN's acceptance are still open.
* **No L2/L3/R6 grading** — the whole ticket is L1 (pure/mock and two real local subprocesses).
* The `errcode`-level behaviour of the busy handler on a *remote* filesystem (NFS/SMB) was not
  examined; the seam only covers the local-file cold-start window the finding describes.

## 5. Hand-back

Scope held: only the start-up seam and the pinpoint tests changed; no lifecycle change, no
untouched lane's file modified, no commit, no push, no change to `main`.
