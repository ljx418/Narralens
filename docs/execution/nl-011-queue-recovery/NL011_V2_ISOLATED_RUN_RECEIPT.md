# NL-011 · the real v2 isolated run · receipt

**Task:** `task_e8d4e4106e9b` · **dispatch:** `ctx_9b678a87ac06` · **terminal:** `term_c0b019ac6f060b36390e2971c71e7c2d`
**Lane:** main-integration (implementation lane). Round root: `/tmp/nl011-v2run.iwXHIy` (40 MB).
**No product file was changed. No other lane was touched. No stage PASS is claimed here.**

---

## 1. The verdict of this round

| leg asked by the ticket | outcome |
|---|---|
| run the normal production API on a **unique new root** and its **own loopback port** | **done** — two production entry points, two private ports, one new root (§3) |
| copy / read-only-reference `d1-30s` into an isolated path | **done** — the fixture was copied into the round root; the original bytes were never written (§9) |
| **real `migrate-copy`** | **done** — HTTP 200, `mig_97c8152eb5304476a4d8d8a11e13e645`, target `of_d1-30s_4179b536`, engine-verified (§4) |
| read the **activated target** and the **ledger** | **done** — durable report + history read back; ledger read row by row (§5, §6) |
| confirm a **controlled local, zero-payment, no-external-network runner** | **done, with an honest caveat** — the production default binding is remote and paid, so the round bound a **local deterministic runner fixture** through the runner's own executable lookup (§7) |
| **real proposal comparison** | **done** — job `job_0b2b4e70934240ecb3181e92e55fa940`, comparison `comparison_0fcb7207_d850_48af_9573_74f17bb62be1` (§8) |
| every write path proven inside this round's root | **done** — 17 written files, all inside `$PREP`; the original repo `var/` tree is byte-identical (§9) |
| do **not** touch the shared delivery root | **done** — 473 shared-delivery entries unchanged; the round's own delivery root stayed empty (§9) |
| re-check the original-root guard | **done** — 4 833 lines compared against the *preparation* round's snapshot, exit 0 (§10) |

**Not run (§11):** materialize, any render, any FFmpeg encoding, any browser, the four-way
contention, the controlled interruption, any download, the comparison against a *real* LLM
provider, independent review, any stage PASS.

---

## 2. Why the round had to copy the source tree (the decisive structural fact)

`src/host/server.ts:167`

```ts
const projectRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
```

The Host's project root follows **the module's own location**, not the cwd and not an
environment variable. Every write path that the migration / proposal / comparison code
uses is derived from it:

| path | line | consequence |
|---|---|---|
| `var/proposals` | 439 | proposal bytes land in the **repo tree** |
| `var/proposal-comparisons` | 440 | comparison staging lands in the **repo tree** |
| `var/adoption-stage` | 186 | adoption staging lands in the **repo tree** |
| `var/snapshots` | 489 | snapshots land in the **repo tree** |
| `var/migrations` | 511 | **engine staging** lands in the repo tree |
| `var/derived` | 525 | derived media lands in the repo tree |
| `var/projects` | 573 | registered project roots land in the repo tree |
| `dist` | 1946 | the served UI bundle is read from the repo tree |
| the OpenFilm vendor | 165 | the pinned checkout is resolved from the repo tree |

So isolation cannot be achieved by pointing an environment variable somewhere else: **the
source tree itself has to be the thing that is isolated.** `tools/start-agent-runtime.sh`
does `cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."` before exec'ing, so a *copied* tree
makes `projectRoot` the copy's root, and every one of the paths above becomes a path
inside the round root.

What was copied into `$PREP/repo` (38 MB): `src/`, `contracts/`, `tools/`, `fixtures/`,
`package.json`, `tsconfig.json`, `tests/fixtures/fake-runner.mjs`. `node_modules` is a
**symlink** to the repository's `node_modules` (read-only use: `tsx` is loaded from it).

What was **not** copied, and why: the pinned OpenFilm vendor (1.3 GB) was used **read-only
in place** (`--vendor /mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm`).
The engine is a reader of the staged root; it never writes into the vendor. The round's
*engine staging* — the thing the ticket calls "引擎 staging" — is `$PREP/repo/var/migrations/<migration_id>/`
and is inside the root (§9).

---

## 3. The two production API surfaces this round ran

Both are shipped production entry points; both ran **inside the round root** on their own
loopback ports.

### 3.1 The classic production Host — `npm start` → `src/host/start.ts`

```
$PREP/scripts/start-classic-host.sh
  export PATH="$PREP/bin:$PATH"
  export NARRALENS_DB_PATH="$PREP/runtime/host.sqlite"
  export NARRALENS_PORT=39417
  export NARRALENS_OPENFILM_VENDOR=/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b
  cd "$PREP/repo" && exec node --import tsx src/host/start.ts
```

* log: `$PREP/evidence/classic-host.log` → `Narralens listening on http://127.0.0.1:39417`
* its own ledger: `$PREP/runtime/host.sqlite` (a *new* file, 28 tables)
* this is the surface that serves `migrate-copy` and the proposal-comparison route.

### 3.2 The v2 owned runtime — `tools/start-agent-runtime.sh` (A-mode)

```
$PREP/scripts/start-v2-runtime.sh
  export PATH="$PREP/bin:$PATH"
  export NARRALENS_DELIVERY_ROOT="$PREP/deliveries"
  cd "$PREP/repo"
  exec ./tools/start-agent-runtime.sh start --root "$PREP/runtime-v2" --port 39418 \
       --vendor /mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm
```

* log: `$PREP/evidence/v2-runtime.log` →
  `{"event":"host.listening","instance_id":"instance_35279ce792129ba7cc3219da7b08cd3a","generation":1,"pid":4179691,"origin":"http://127.0.0.1:39418","health":"degraded"}`
* its own ledger: `$PREP/runtime-v2/host.sqlite`; its own delivery root: `$PREP/deliveries`
  (**empty at the end of the round**).
* stopped with the launcher's own stop command:
  `{"event":"host.stopped","instance_id":"instance_35279ce792129ba7cc3219da7b08cd3a","generation":1}`

Both hosts are stopped: `ss -ltn` shows no listener on 39417 or 39418, and no
`src/host/start.ts` / `agent-runtime.ts` process remains.

---

## 4. The real `migrate-copy`

```
POST http://127.0.0.1:39417/api/migration/v1/projects/d1-30s/migrate-copy
  (Origin: http://127.0.0.1:39417, Authorization: Bearer <session token from GET /api/session>)
{"idempotency_key":"nl011-v2run-iwXHIy-migrate-copy-1"}
```

**HTTP 200, 1.84 s** (started 2026-12-09T06:20:44Z). Raw response:
`$PREP/evidence/migrate-copy.response.txt`.

| fact | value |
|---|---|
| migration id | `mig_97c8152eb5304476a4d8d8a11e13e645` |
| request digest | `111a744c70570d295b461d914b77901bad3326c26b4fd03b0d93706dad82f15c` |
| source project / revision | `d1-30s` / 2, engine `hypit` |
| source digest before | `af90a60117c6074b65b650d8332445bd902bb838e6f0824566431c9caaa1b33b` |
| source digest after | `af90a60117c6074b65b650d8332445bd902bb838e6f0824566431c9caaa1b33b` (**unchanged**) |
| target project | `of_d1-30s_4179b536`, engine `openfilm@e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3` |
| target snapshot id | `1450bea03143d89d4c9cc03ae8a21df047800c0c7fb07ca782fea19d89a76ce9` |
| target source digest | `fd42d3608f47df9781aa7690151fb314cdb6b398c5ea4f19a6c438fe539be24f` |
| clips | `shot-001/002/003` → native page clips, 0–300 / 300–600 / 600–900 |
| features | `timeline.shot_clips` mapped · `audio.narration` mapped · `subtitle.timing` lossy (the source has no subtitles) |
| steps | 8 / 8 `done` (`plan, stage, validate, snapshot, commit, asset_ledger, bind, report`) |
| validation | "engine confirmed 3 native editable clips" — the **pinned engine read the staged film**, it was not asserted |
| blocking | `[]` |

The migration is a *real* copy of the fixture's bytes: the staged and snapshot copies of
`visual-10s.mp4`, `visual-alt-10s.mp4` and `narration-30s.wav` hash exactly to the digests
the ledger records, and to the digests the source manifest records.

| staged / snapshot artifact | sha256 |
|---|---|
| `film.html` | `91f328c7e5e806739293568c76e133ec0e56b80cd8da8da8ba2001216202ef89` |
| `scenes/shot-001.html` | `89a812ccd098efaa213a07eaab53cd3cecm69f8cf084be5514f3ec8dcfa4cbc7` |
| `scenes/shot-002.html` | `29b8f1d73332fb3b90c9a83d2e51e2d73b786120730d2a69fd842b047faef978` |
| `scenes/shot-003.html` | `612cbb8c85eba0e05c13e11c4da501f29a9b2f74dd799ef726d1cf75c6a4026b` |
| `assets/visual-10s.mp4` | `38cc9e8b7d251b70096f8a355b9823872cff8aedec440074c9d09a2f827db225` (= source) |
| `assets/visual-alt-10s.mp4` | `95b24adfd889fac7d63c5f7ead20d76595d63ef47aa5c17c55b5de7e621572aa` (= source) |
| `assets/narration-30s.wav` | `ca8d3773b8dea14ff1950de9f4d991797f0d739743ab250e51a14e24eb2bb07a` (= source) |

---

## 5. Reading the activated target back

| read | result |
|---|---|
| `GET /api/migration/v1/migrations/mig_97c8152eb5304476a4d8d8a11e13e645` | **200** — the durable report, identical to the POST response |
| `GET /api/migration/v1/projects/of_d1-30s_4179b536/history` | **200** — `narralens.history@1.0`, one entry: revision 1, snapshot `1450bea0…`, kind `migration`, transaction `mig_97c8152e…` — this is the route that *does* resolve an activated (migrated) project |
| `GET /api/migration/v1/projects/of_d1-30s_4179b536/engine` | **404** "Project not found" |
| `GET /api/projects/of_d1-30s_4179b536/assets` | **404** "Project not found" |
| `POST /api/projects/of_d1-30s_4179b536/proposals` | **404** "Project not found" |

**Finding (structural, worth a ticket):** the classic protocol resolves a project through
`ProjectCatalog`'s registry, and that registry holds exactly one entry — `d1-30s` →
`fixtures/d1-30s/narralens.project.json` (`src/host/projects/project-catalog.ts:24`). A
*migrated* target is resolvable by `ProjectResolver` (derived from the migration record),
so the history route and the materializer can see it, but `GET /api/projects/<target>`,
`GET …/engine`, `GET …/assets` and `POST …/proposals` cannot. `registerProject` is
deliberately a no-op (`src/host/server.ts:581`, with the comment that W2.0 removed the
write-only map). Therefore **the migrated target is not a legal subject of the classic
proposal route**, and the comparison leg below necessarily ran against the *source*
project `d1-30s` — which is the only subject the catalog exposes. This is a real answer
from a real route, not a modelled one.

---

## 6. The ledger, read row by row

`$PREP/runtime/host.sqlite` (28 tables) after the round:

| table | rows | what it proves |
|---|---|---|
| `migration` | 1 | the migration row: state `reported`, target `of_d1-30s_4179b536`, target snapshot `1450bea0…`, `target_total_frames` 900 |
| `migration_step` | 8 | plan / stage / validate / snapshot / commit / asset_ledger / bind / report, all `done` |
| `migrated_asset` | 2 | `asset_visual_baseline` and `asset_visual_d4_alt`, 300 frames each, `source_sha256 == target_sha256`, `provenance: migration` |
| `engine_binding` | 2 | the target bound to openfilm |
| `snapshot` / `active_commit` | 1 / 1 | the published snapshot is the active commit |
| `project_state` | 2 | source and target states |
| `job` | **1** | **only** the proposal-comparison job (§8) |
| `job_event` | 3 | queued → running (lease `host_5fa008686bcde00aa1637156`) → succeeded |
| `materialization` | **0** | materialize never happened |
| `asset_import_journal` | 0 | no manual import |
| `adoption_transaction_fact` | 0 | no adoption |
| `host_media_budget` | 1 | the budget row the Host initialised (never consumed) |

The comparison's `provider_receipt_json` holds the whole comparison
(`kind: "local.proposal-comparison@1"`), i.e. the durable authority is the job row; the
file under `var/proposal-comparisons/` is only the fallback for pre-settlement comparisons
— consistent with the adapter's own comment. That directory exists and is **empty**.

---

## 7. The runner gate — what was confirmed, and the caveat that must travel with it

**The production default binding does not satisfy the ticket's gate.**
`ControlledAgentRunner` (`src/adapters/openmontage/controlled-agent-runner.ts:47`) spawns
the executable **`claude`** with `--print --safe-mode --permission-mode plan --tools "" …`
and feeds the request on stdin. On this machine that resolves to
`/home/administrator/.npm-global/bin/claude`, and the session's `ANTHROPIC_BASE_URL` is
`https://api.minimax.cn` — a **remote, external, paid** provider. `runComparison` records
`total_cost_usd` in the audit precisely because the provider bills. So the production
binding is **remote + paid** and was therefore *not* used.

**What the round used instead:** the repository's own deterministic runner fixture
`tests/fixtures/fake-runner.mjs` (sha256 `db4852eca0f904ce8c52d2fee1a89ecf6f71b1c62a56095a9bc011fb01670224`),
reached through the runner's *own* executable lookup via a PATH shim
`$PREP/bin/claude` → `exec node "$PREP/repo/tests/fixtures/fake-runner.mjs" "$@"`.
**No product code was changed to do this** — the shim only changes what `spawn("claude")`
finds.

Why this satisfies the gate as written: the process is local, it makes **no network call
at all** (the fixture reads stdin and writes stdout; it contains no client code), and it
costs **nothing**. The comparison that results is a real Host-side artifact — a real job
row, a real lease, a real settlement, a real `comparison_id` — whose *provider output* is
deterministic template text rather than a language model's prose.

**The caveat, stated plainly:** the comparison's `generation_audit` shows
`model_names: ["fake-model"]`, `total_cost_usd: 0.0123`, `service_tier: "test"` — those
three values are **hard-coded in the fixture**, not measured. The audit therefore reports
a simulated cost of 0.0123 even though the process billed nothing. A comparison against a
*real* LLM provider is **NOT_RUN**, and its prerequisite is an authorisation for the
remote paid binding (§11). If the acceptance requires a genuine model-produced proposal
set, this leg has to be re-run under that authorisation and this receipt does **not**
stand in for it.

---

## 8. The real proposal comparison

```
POST http://127.0.0.1:39417/api/projects/d1-30s/proposals
{"base_revision":2,
 "selection":{"shot_id":"shot-001","start_frame":0,"end_frame_exclusive":300},
 "intent":"NL-011 真实 v2 隔离联验：为一个已迁移目标的源工程生成三套结构化提案比较方案",
 "preserve":["narration","duration"],
 "proposal_count":3}
```

**HTTP 202** in 430 ms → `job_0b2b4e70934240ecb3181e92e55fa940` (`state: queued`).
The job was then settled by the Host itself and read back:

| fact | value |
|---|---|
| job id | `job_0b2b4e70934240ecb3181e92e55fa940` |
| job kind / state | `proposal_comparison` / **`succeeded`** (attempt 1, max_attempts 1) |
| job payload digest | `104177c15e327154349b38a56753631b6d5a2b98cefae1fa4d18c279c60a8a5f` |
| lease owner | `host_5fa008686bcde00aa1637156` |
| events | 3 — `queued` 06:21:23.031Z, `running` .038Z, `succeeded` .097Z |
| **comparison id** | `comparison_0fcb7207_d850_48af_9573_74f17bb62be1` |
| runner stdout sha256 | `44cd8e3008d62bb388e0c1853f8ccdc0059b2acf35361cd9d919e43f0db9b363` |
| intent digest | `e73be51be6c45b627fac02d83647108576148ebab83d9d518c9cae1d1986c655` |
| base revision / selection | 2 / `shot-001` 0–300 |
| proposals | 3 — `proposal_0fcb7207_d850_48af_9573_74f17bb62be1_1 … _3` |

`GET /api/proposal-comparisons/comparison_0fcb7207_d850_48af_9573_74f17bb62be1` →
**200** with the full comparison object (raw: `$PREP/evidence/comparison.read.json`).
Each proposal's segment durations sum exactly to the 300-frame selection, `source_refs`
are `[]`, `requires_materialization: true`, `renderable: false` — the contract's own
requirements, validated by the Host.

---

## 9. Containment: every write path, proven

**Written during the round — 17 files written by the classic Host, all inside `$PREP`**
(plus the v2 runtime's own ledger under `$PREP/runtime-v2`, its empty `$PREP/deliveries`,
and this round's own evidence and scripts under `$PREP/evidence` and `$PREP/scripts`):

| write path | where it landed |
|---|---|
| state | `$PREP/runtime/host.sqlite` (+ `-wal`, `-shm`); the v2 runtime's own `$PREP/runtime-v2/host.sqlite` |
| engine staging | `$PREP/repo/var/migrations/mig_97c8152e…/` — `film.html`, `scenes/shot-001..003.html`, `assets/{visual-10s.mp4,visual-alt-10s.mp4,narration-30s.wav}` |
| source / target | `$PREP/repo/var/snapshots/of_d1-30s_4179b536/1450bea0…/source/` — `film.html` + the three assets (identical digests) |
| candidates | `$PREP/repo/var/proposal-comparisons/` — created, **empty**; the durable comparison is the job row |
| delivery | `$PREP/deliveries/` — **empty**; nothing was published |
| provider cache | **no such production path exists** — the comparison runner is stateless; the provider's output is carried by the job row's `provider_receipt_json` |

**Proof that nothing outside was written:**

| check | result |
|---|---|
| the repository's `var/` tree, hashed file by file (path, size, mtime, sha256) before vs after | **1 256 lines in both, 0-byte diff** (`repo-var.before.txt` vs `repo-var.after-final.txt`, `repo-var.diff-final.txt` = 0 bytes) |
| the shared delivery root inside it (`var/v1-personal/host-deliveries`, 473 entries) | unchanged |
| the migration source `fixtures/d1-30s` (12 files) | **0-byte diff** — the source project was not written, independently of the migration's own `source.untouched` step |
| the two original ledger roots | see §10 |
| the repository's tracked files | this round only *read* the repository (`cp -a` out of it); the two tracked files whose mtimes fall inside the round window (`tests/agent-driven/integration/helpers/native-source-fixture.ts` 06:24:56Z, `src/app/m5/M5Panel.tsx` 06:19:05Z) are **other lanes'** concurrent edits — the shared worktree has more than one writer |

The round root is **40 MB** (38 MB of it the copied tree); the repository itself grew by
nothing.

**The pinned vendor, explicitly.** The engine seam runs
`git -C <vendorRoot> status --porcelain --untracked-files=no` and then imports the pinned
module (`src/adapters/openfilm/openfilm-upstream.ts:241`). The vendor is therefore a
*reader* of the staged root, not a writer into it. The facts after the round:
`HEAD = e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3` (exactly the pinned SHA the migration
bound the target to), the tree is clean, and `.git/index`'s mtime is still
**2026-10-16 23:10:28** — i.e. the round wrote nothing into the shared checkout, not even
git's stat cache. The vendor is the same checkout the default `--vendor` path names, and
it was used read-only, exactly as the previous rounds of this lane used it.

---

## 10. The original-root guard, re-checked

`docs/execution/nl-011-queue-recovery/nl011-v2-original-roots-guard.sh compare /tmp/nl011-v2prep.DrBMC3x4/evidence`

```
the original roots are unchanged (4833 lines compared)
exit 0
```

The comparison is against the **preparation** round's 05:48Z snapshot, so the two original
roots (`nl010-live-d43749afa54e` — the sealed 79-second ledger, and
`narralens-v1-personal-film-001` — the production personal ledger) are unchanged **across
both rounds**, not merely across this one.

---

## 11. NOT_RUN — named, with the prerequisite where there is one

* **materialize** — not sent, on purpose: the ticket forbids it, and its drain timer starts
  a render within 250 ms of the enqueue. Prerequisite for the next round: an activated
  target **and** a comparison whose `project_id` is that target — and §5 shows the classic
  proposal route cannot produce one, so that leg needs a design decision, not just a run.
* **the four-way contention** and the **controlled interruption** — not started (the ticket
  forbids them in this round). Their scripts stay prepared in this lane folder.
* **any render, any FFmpeg encoding, any browser** — none. The migration's `validate` step
  read the staged film with the pinned engine; it did not encode anything.
* **any download** — none. The only media used was the fixture's own bytes, copied.
* **comparison against a real LLM provider** — NOT_RUN. Prerequisite: an authorisation for
  the remote paid binding (`claude` → `api.minimax.cn`). Until then the provider in §7 is
  the local deterministic fixture and the comparison proves the **Host pipeline**, not the
  model's output quality.
* **independent review / any stage PASS** — not performed and not claimed.

---

## 12. Resources sampled

| resource | value (after the round) |
|---|---|
| CPU | 24 cores |
| memory | 15 869 Mi total, 8 188 Mi available |
| swap | still exhausted (4.0 Gi used, 6.5 Mi free) — unchanged from the preparation round |
| `/` | 16 G free, **96 % used** |
| this round's root | 40 MB |

No render was started, so the disk pressure that blocked the preparation round was not
increased by this round — but a future render still needs MAIN's reservation.

---

## 13. Files this round produced

In the lane folder (`docs/execution/nl-011-queue-recovery/`, untracked):

| file | what it is |
|---|---|
| `NL011_V2_ISOLATED_RUN_RECEIPT.md` | this receipt |
| `nl011-v2run-manifest.mjs` | the path/size/mtime/sha256 manifest used for the containment proof |
| `nl011-v2run-start-classic-host.sh` | the classic Host launch script (port 39417) |
| `nl011-v2run-start-v2-runtime.sh` | the v2 owned-runtime launch script (port 39418) |
| `nl011-v2run-proposal-compare.mjs` | the comparison driver (reads the revision first, then posts) |
| `nl011-v2run-job-watch.mjs` | the job/settlement reader |
| `nl011-v2run-workbench-session.mjs` | the workbench session open/exchange driver |
| `nl011-v2run-v2-instance-probe.mjs` | the A-mode auth-variant probe |
| `nl011-v2run-ledger-read.mjs`, `nl011-v2run-job-tables.mjs` | the read-only ledger readers |

In the round root (`/tmp/nl011-v2run.iwXHIy`): `evidence/` holds every raw response and
manifest named above. Two files held session secrets (`.session-token`, `.v2-session`);
they were **deleted** after the hosts stopped and are not reproduced here.

---

## 14. Two things this round asks the next reader to keep in mind

1. **The migrated target is invisible to the classic project routes** (§5). Anything that
   assumes "migrate, then read/propose on the target" will meet a 404 that is a *design*
   fact, not a bug in the round.
2. **The comparison's provider was a local fixture, not a model** (§7). The Host-side
   chain is proven; the content is deterministic. Do not quote the audit's `total_cost_usd`
   as a cost measurement — it is a constant inside the fixture.

(This is an implementer's receipt. It signs no independent review and no stage PASS.)
