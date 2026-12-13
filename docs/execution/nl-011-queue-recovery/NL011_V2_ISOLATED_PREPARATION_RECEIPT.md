# NL-011 · the isolated v2 acceptance — preparation receipt

**Task:** `task_09a1fd4dfe2e` · **dispatch:** `ctx_56bb2cdedf0d` · **terminal:** `term_9f49b537d5609085866bb207b2e66993`
**Canonical plan (read-only):** `NL011_MINIMAL_FINAL_ACCEPTANCE_PLAN.md`
**Scope:** the *preparation* of the real v2 isolated joint verification. Nothing was rendered,
nothing was encoded, no browser was started, no asset was downloaded, and no production file
was edited.

---

## 1. What this round did, in one paragraph

It read the original 79-second ledger **without opening it for writing**, took a consistent
read-only backup of it (and of the production personal ledger) into this round's isolated
preparation root, verified the copy (hash, `quick_check`, table counts, job kinds and states,
job-event counts, row-by-row summary identity), inventoried every **absolute root** the copy
still carries back to the original project, proved that the copy cannot be relocated in place
(the ledger's own triggers refuse it) so that the isolation has to live at the root level,
copied the runtime payload into the isolated root, took a before/after hash manifest of both
original roots to prove that nothing changed, cross-checked the one fact that no API exposes
(the creative-closure digest) against the value the Host itself recorded, and **prepared** the
two real-run scripts (the four-way contention and the controlled interruption) plus the legal
materialize closed loop. **None of the prepared scripts was executed.** No Job row, no migration
row and no comparison row was written anywhere: the only writes of the round are copies and
manifests inside the preparation root.

The preparation root is `/tmp/nl011-v2prep.DrBMC3x4` (63 MB).

## 2. The original 79-second ledger — the facts, read-only

Source: `/home/administrator/.local/state/nl010-live-d43749afa54e/runtime/host.sqlite`
(1 064 960 bytes, sha256 `c949af83ae8b3b34d291706e0bb168f264a6b0f9d92134d613d4e9d1e0818777`,
75 tables, `PRAGMA quick_check` → `ok`).

| fact | value |
|---|---|
| the project | `project_d0d9e3eae3eb4169b24b0b0c382d3b3f`, **origin `created`**, revision 2, control_revision 0 |
| its source digest | `d060d9f549aa389ce8375d103cd5ce84e8b1a0876040fa4a54d64cf8aa97c396` |
| the intake | `intake-6d38a2ba-d495-4bd9-8ab3-67e4147fc460`, current_version 2, brief sha256 `389644c8…` |
| the content decision | `content-decision-6bf111feb9024467bed6b0792b753493`, `accept_content`, decision relay |
| the creative-closure digest | `24dc222b91ff6b392c93219438f056a427da42b95718a8f67144c26d97f35251` |
| the runs | `run-43ca1442-f22b-4eed-a8ce-80a9f7d629c0` (**cancelled**, scope `f103fd4e…`) and `run-43739bfc-f69a-4bb7-936c-be344ccbf215` (**completed**, scope `187cab70…`); template `personal-short-film`, 3 execution grants, all `clip.prepare` |
| the artifacts | brief `brief_d0d9e3ea…` (`389644c8…`), script `artifact-9eb8cbec…` (`35c40db2…`), storyboards `artifact-99657ca9…` (`b4edf80c…`) and `artifact-5c00197e…` (`b2cdce8e…`) |
| the jobs | 8 rows: `render` failed 2, `render` succeeded 2, `snapshot_publish` succeeded 4; 24 job events |
| the registered local asset | `asset_4eb8f9d6fe0348dd24861403fa8ebc0f44aa2fbbb2746b6fe68aadc5` — `audio/wav`, 3 791 084 bytes, 2 370 frames, 78 980 ms, 24 kHz, sha256 `dbf56559…` |
| the preview receipt | **2 370 frames at 30/1 = 79.0 s**, five parts: the preview mp4 (`obj_82facc25…`, 2 482 588 B, sha256 `5db9d6c2…`), the narration wav (`obj_c0e29467…`, 3 791 084 B), the subtitles (`obj_938a39f4…`, 1 980 B), the shot summary (`obj_5b0a7de9…`, 3 757 B), the rights/quality json (`obj_17e077d6…`, 1 339 B) |
| the publication journal | 2 rows (`prepared`, `published`) of `txn_c7c5d4cbf4044e7ab438ff81b1799093` |

**The project pointer of the published delivery.** The journal's `author_root` is
`…/nl010-live-d43749afa54e/runtime/projects/project_d0d9e3eae3eb4169b24b0b0c382d3b3f/source`,
and its `backup_root` / `staging_root` are under the original
`…/runtime/projects-publication/project_d0d9e3eae3eb4169b24b0b0c382d3b3f/publication-6b0b5947-…`.
The published package itself is real and is on disk in the worktree's shared delivery root:
`var/v1-personal/host-deliveries/published/pkg_7bc2a90229495f10a5162a4e4b7cbd56` (8 912 B),
whose object `obj_ca60225ddd1d401dac4666d546f3f359` holds `media.mp4` (3 020 879 B), written at
2026-12-08T07:58:33Z.

**What is *not* there.** In **both** ledgers (the 79-second one and the production personal one)
the tables `migration`, `migration_step`, `migrated_asset`, `asset_import_journal` and
`materialization` hold **0 rows**. There is no activated target, no migrated asset and no
comparison of an activated target on this machine; the six stored comparisons
(`var/proposal-comparisons/`) all belong to `d1-30s`. That is the prerequisite the materialize
leg cannot get around, and it is documented in `nl011-v2-materialize-closed-loop.md`.

## 3. The backup and its verification

Taken at **2026-12-09T05:43:37.135Z** into `$PREP/ledger/`, with `node:sqlite`'s `backup()`
(a logical copy — the copy has the same byte length but a different sha256, which is expected
and is why the copy is verified by content and by row summary, not by hash equality).

| ledger | original | copy | `quick_check` | tables | rows |
|---|---|---|---|---|---|
| `nl010-live-79s` | 1 064 960 B, `c949af83…` | 1 064 960 B, `a2ba6d45…` | `ok` | 75 = 75 | 8 jobs, 24 job events, identical kind/state census |
| `personal-film-001` | 14 258 176 B, `effdbc93…` | 14 258 176 B, `fe8168a2…` | `ok` | 75 = 75 | 113 jobs, 348 job events, identical kind/state census |

The second ledger's job census (source and copy alike): `render` attention 7, cancelled 1,
failed 6, succeeded 52; `snapshot_publish` succeeded 47. For both ledgers
`identical_summary: true` — every table's row count, the job kind/state census and the
job-event count are equal in source and copy. The isolated runtime's own `host.sqlite` is
byte-identical to the first copy (`identical_to_the_consistent_backup: true`, sha256
`a2ba6d45…`, `quick_check` → `ok`).

Evidence: `$PREP/evidence/backup-report.json`, `$PREP/evidence/isolated-root-report.json`.

## 4. The absolute roots, and why the isolation is at the root level

The copy carries 90 triggers, and seven columns in four tables still name the **original** root:

| table | column | rows | the trigger that guards it | its message |
|---|---|---|---|---|
| `created_adoption_fact` | `stage_root` | 1 | `created_adoption_fact_no_update` | `immutable created adoption fact` |
| `created_prepared_source` | `stage_root` | 3 | `created_prepared_source_no_update` | `immutable prepared source mapping` |
| `created_publication_journal` | `author_root` | 2 | `created_publication_journal_no_update` | `immutable publication journal` |
| `created_publication_journal` | `backup_root` | 2 | `created_publication_journal_no_update` | `immutable publication journal` |
| `created_publication_journal` | `staging_root` | 2 | `created_publication_journal_no_update` | `immutable publication journal` |
| `personal_template_schema_receipt` | `backup_path` | 1 | `personal_template_schema_receipt_no_update` | `IMMUTABLE_PERSONAL_SCHEMA_RECEIPT` |
| `research_template_schema_receipt` | `backup_path` | 1 | `research_template_schema_receipt_no_update` | `IMMUTABLE_RESEARCH_SCHEMA_RECEIPT` |

The relocation attempt was made anyway, to find out what the ledger itself says:

```
Error: immutable created adoption fact
    code: 'ERR_SQLITE_ERROR', errcode: 1811, errstr: 'constraint failed'
```

The copy therefore **cannot** be rewritten in place: the ledger's own immutability triggers
refuse the update. The isolation is consequently achieved at the *root* level — the round's
runtime, delivery root and assets root are all inside the preparation root, and the copied
rows that still name the original root are historical records (the schema receipts, two
narration receipts and the studio home files) that were copied byte-identically.

**Payload copy.** 119 payload files were copied into the isolated root; **0** of them differ
from the original; 5 still name the original root (the pre-research schema receipt, the two
narration attempt receipts and `studio-runtime/generation-{1,3}/home/studio.json`).
The 79-second project's five preview objects — including the real 2 370-frame (79.0 s) mp4 —
are inside the isolated root under `runtime/projects-preview-objects`, so the acceptance round
needs no download.

**The isolated declaration.** The runtime is started with `NARRALENS_DELIVERY_ROOT=$PREP/deliveries`,
`NARRALENS_LOCAL_ASSETS_ROOT=$PREP/assets` and an isolated
`$PREP/config/narralens/personal-v1.env` that re-declares the assets root — the original
`narration.env` names the *original* assets root, so it cannot be reused as-is.
`~/.config/narralens/personal-v1.env` does not exist on this machine at all.

## 5. The guard: the original roots did not change

`nl011-v2-original-roots-guard.sh` hashes every file (path, size, mtime, sha256) under

* `/home/administrator/.local/state/nl010-live-d43749afa54e`
* `/home/administrator/.local/state/narralens-v1-personal-film-001`

before and after the round (the `*-shm` sidecars are excluded: they are mapped by every reader
and carry no durable content).

* snapshot: `original-roots.before.txt`, 4 833 lines, at 2026-12-09T05:48Z
* compare: **2026-12-09T06:00:30Z → "the original roots are unchanged (4833 lines compared)"**,
  exit 0, `original-roots.diff.txt` is 0 bytes

The original ledgers' mtimes are still 2026-12-08 16:01:34 (+0800) and 2026-12-07 23:33:42
(+0800), and their sha256 are still `c949af83…` and `effdbc93…`.

## 6. The one fact no API exposes: the creative-closure digest

Every task body has to carry `execution.input_digest` — the digest of the creative input
closure — and the Host computes it from its own rows. No route returns it, so a client has to
rebuild it. The recipe was therefore **cross-checked against the Host's own recorded value**
(`nl011-v2-closure-digest-check.ts`, run at 2026-12-09T05:56Z, read-only):

```json
{"decision_id":"content-decision-6bf111feb9024467bed6b0792b753493","choice":"accept_content",
 "intake_version":2,"brief_digest_matches_the_stored_one":true,"question_count":0,
 "recomputed_closure_digest":"24dc222b91ff6b392c93219438f056a427da42b95718a8f67144c26d97f35251",
 "the_digest_the_host_recorded":"24dc222b91ff6b392c93219438f056a427da42b95718a8f67144c26d97f35251",
 "match":true}
```

`every_check_matched: true` — the client-side recipe reproduces the Host's value exactly, so
the prepared scripts can send a legal digest.

## 7. The prepared real-run scripts

Both are gated: without `NL011_ACCEPTANCE_EXECUTE=1` they print their plan and exit 0 without
touching anything.

### 7.1 The four-way contention — `nl011-v2-four-way-contention.ts`

```bash
export NL011_PREP_ROOT=/tmp/nl011-v2prep.DrBMC3x4
export NL011_ACCEPTANCE_EXECUTE=1
pnpm exec tsx docs/execution/nl-011-queue-recovery/nl011-v2-four-way-contention.ts
```

One media budget, four producers, one ledger:

| leg | producer | what it does |
|---|---|---|
| holder | `created_task` | a real native draft (`assemble_draft`, `step_id: "sample"`) of a **freshly prepared and authorized** run of the 79-second project; it takes the single media lease and holds it |
| 2 | `project_creation` | `POST /api/agent/v1/projects` after an intake + `confirm_brief` |
| 3 | `created_preview` | a second run of the same project — the Host itself enqueues the preview render job from its SOURCE_ONLY completion |
| 4 | `materialize` | `POST /api/migration/v1/projects/:id/proposals/:p/materialize` |

The holder has to be the **sample** step of a *fresh* run: `A_DISPATCHABLE_RUN_STATES` is
`["ready","running"]`, so the completed run `run-43739bfc…` can no longer dispatch, and the
delivery step needs the "sample" gate, which a new run does not yet have.

Evidence it leaves in `$PREP/evidence/four-way/`: `jobs-before.json`, `jobs-after.json`,
`waiting-rows.json`, `prerequisites.json`, `timeline.jsonl` (one line per observation, with its
wall-clock stamp), `summary.json`. When a fact cannot be obtained the driver records the
prerequisite and moves on — a refusal is evidence, never a patched-over row.

### 7.2 The controlled interruption — `nl011-v2-controlled-interruption.sh`

```bash
export NL011_PREP_ROOT=/tmp/nl011-v2prep.DrBMC3x4
export NL011_ACCEPTANCE_EXECUTE=1
export NL011_VENDOR=/path/to/the/pinned/vendor
bash docs/execution/nl-011-queue-recovery/nl011-v2-controlled-interruption.sh
```

It writes the isolated declaration, starts the runtime with `tools/start-agent-runtime.sh start
--root "$RUNTIME" --vendor "$VENDOR"`, enqueues a real draft (`nl011-v2-interrupt-helper.ts
enqueue`) and waits until it is **running** with a lease owner, records the process tree
(`ps -eo pid,ppid,pgid,rss,args --forest`) and the candidate files, then performs **one**
recursive `SIGKILL` of this round's own tree, records the kill time, the launcher's exit code
(expected 137) and the survivors, reopens the same root and observes the job to its terminal
state (`nl011-v2-interrupt-helper.ts observe <project> <job>`), and finally compares the guard
manifests.

## 8. The materialize leg — a legal closed loop, prepared but not run

Full document: **`nl011-v2-materialize-closed-loop.md`**. In short: the 79-second project is a
*created* project and the materializer refuses it (`UNSUPPORTED_EDIT`, "Materialize runs
against an activated OpenFilm target"); the legal closed loop is
`POST /api/migration/v1/projects/d1-30s/migrate-copy` → `POST /api/projects/<target>/proposals`
→ `POST /api/migration/v1/projects/<target>/proposals/<p>/materialize`, every value of which is
an output of the previous step. The source material exists locally (`d1-30s`, revision 2,
900 frames @30, three shots, `asset_visual_baseline` = `visual-10s.mp4`, 300 frames, sha256
`38cc9e8b…`, matching the manifest on disk), so the loop needs no download.

The materialization was **not** enqueued this round, for two independent reasons: the
prerequisite does not exist yet, and the materialize drain timer starts the render within
250 ms of the enqueue, which this task forbids.

## 9. Resources used

Read at **2026-12-09T06:02:43Z** (this is the machine's state, not a reservation):

| resource | reading |
|---|---|
| CPU | 24 logical cores |
| memory | 15 Gi total, 7.8 Gi used, 1.6 Gi free, 6.4 Gi buff/cache, **7.7 Gi available** |
| swap | 4.0 Gi total, **4.0 Gi used, 6.5 Mi free — the swap is exhausted** |
| disk (`/`, `/dev/sdd`) | 393 G total, 359 G used, **15 G available (97 % used)** |
| the preparation root | 63 MB (`/tmp/nl011-v2prep.DrBMC3x4`) |

The swap being exhausted and `/tmp` being at 97 % are the two facts the acceptance round has to
plan around: the round needs a writable `/tmp` for the isolated root and it starts real
renderers, so it should either book the space with MAIN first or place the preparation root on
a volume with room.

## 10. The shared delivery root — a finding for the acceptance round

The worktree's `var/v1-personal/host-deliveries` is the delivery root the Host publishes into,
and it holds the 79-second project's package (`published/pkg_7bc2a90…`). Two manifests of it
were taken during this round:

* `delivery-root-baseline.txt` — 465 entries, taken at 2026-12-09T05:44Z
* `delivery-root-baseline-2.txt` — 473 entries, taken at 2026-12-09T06:04:35Z
  (`find var/v1-personal/host-deliveries -type f -printf '%P\t%s\n' | LC_ALL=C sort`,
  sha256 `8eafdb048c0dc3ada6d0e0ca9847f3a324293ea69b3aab4a2efc1fbf23f43b92`)

The 8-entry difference is exactly the 79-second project's published object directory (7 files)
and its published package (1 file) — yet those files' mtime **and** ctime are
2026-12-08T07:58:33–40Z, so they are not new files. The two manifests therefore cannot both
be plain listings of the same directory at those two moments, and the first manifest's source
command is not reproducible from disk (the tree holds no symlinks, git tracks none of it, and
there is no second copy of the delivery root on this machine). The cause is not resolved here;
what is recorded is the observation and its consequence, which is the same either way:

**the acceptance round must not use the repo's shared delivery root** — it must point
`NARRALENS_DELIVERY_ROOT` at `$PREP/deliveries`, which the prepared interruption script already
does, and the round's own delivery evidence must be collected inside the preparation root.

## 11. Explicitly reserved (NOT signed PASS here)

* **The classic v1 concurrent first upgrade** — the first concurrent start of a classic v1
  instance. Not exercised in this round; the current v2 prerequisites do not sign it.
* **The old project's multi-migration recovery** — `MigrationStore.setTargetSnapshot` after
  several migrations of the same legacy project. Not exercised in this round: there is no
  migrated project on this machine at all (all three migration tables are empty), so the
  recovery path has no subject here.

Both stay **reserved** for a round that can produce the subject; neither is a PASS and neither
is a FAIL.

## 12. NOT_RUN — the things this round did not do

* the four-way contention (**prepared, not run**)
* the controlled interruption (**prepared, not run**)
* the acceptance round itself, and every assertion it is supposed to make
* the materialization enqueue and the migration/proposal closed loop
* any **render**, any **FFmpeg encoding**, any **browser**
* any **download of a new asset**
* an **independent review** and any **stage PASS** — this is an implementer's receipt; the
  acceptance round and its review are other parties' work
* any edit of a production file, and any edit outside this lane

## 13. The files this round added (all inside this lane's folder)

| file | what it is |
|---|---|
| `nl011-v2-isolated-host.ts` | the shared access to the isolated Host: the session exchange, the ledger reader, the closure-digest recipe, the artifact reader, the run preparation and authorization, the draft body |
| `nl011-v2-four-way-contention.ts` | the four-way contention driver (**prepared, gated**) |
| `nl011-v2-interrupt-helper.ts` | `enqueue` / `observe` for the controlled interruption |
| `nl011-v2-controlled-interruption.sh` | the interruption driver (**prepared, gated**) |
| `nl011-v2-closure-digest-check.ts` | the closure-digest cross-check (**ran**, matched) |
| `nl011-v2-original-roots-guard.sh` | the original-roots hash guard (snapshot + compare) |
| `nl011-v2-materialize-closed-loop.md` | the materialize closed loop and its prerequisites |
| `NL011_V2_ISOLATED_PREPARATION_RECEIPT.md` | this receipt |

All four TypeScript files were type-checked with a one-off `pnpm exec tsc --noEmit` (the repo's
`tsconfig.json` covers only `src/**`, `tests/**` and `vite.config.ts`, so `docs/**` is outside
its `include`): **clean, 0 errors**.
