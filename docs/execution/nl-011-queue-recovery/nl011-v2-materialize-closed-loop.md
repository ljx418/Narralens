# NL-011 · the isolated v2 acceptance · the materialize closed loop

**Task:** `task_09a1fd4dfe2e` · **dispatch:** `ctx_56bb2cdedf0d` · **terminal:** `term_9f49b537d5609085866bb207b2e66993`
**Scope:** the fourth producer of the four-way contention (`materialize`), and the prerequisites the
acceptance round has to satisfy before that leg can run. This document is a *preparation*: nothing
here was executed, and no row was written anywhere.

---

## 1. The verdict: materialize cannot be enqueued on the 79-second project

The materializer runs against an **activated OpenFilm target**, not against a created project.
`MaterializeService.request` refuses anything else, and the 79-second project is a *created*
project (its origin is `created`, it was produced by the created lane and it holds a
`created_source_fact` rather than a migrated asset ledger).

| check (read-only, this round) | where | result |
|---|---|---|
| the 79-second project's kind | `project-resolver.ts` / the context route | `created` — the materializer refuses it (`UNSUPPORTED_EDIT`, 422, "Materialize runs against an activated OpenFilm target") |
| migrated projects in either ledger | `migration`, `migration_step` | **empty in both** — no migrated target exists |
| stored comparisons | `var/proposal-comparisons` | 6 comparisons, **all six** of `d1-30s` (base_revision 2, selection `shot-001`, frames 0–300); none of an activated target |
| classic asset import journal | `asset_import_journal` | empty — no imported asset, no `migrated_asset` row |
| legacy projects in the catalog registry | `project-catalog.ts` | exactly one: `d1-30s` → `fixtures/d1-30s/narralens.project.json` |

So the prerequisite is genuinely missing rather than merely inconvenient: **there is no activated
target, no comparison of an activated target, and no migrated asset** in the material of this
machine. The acceptance round has to produce them, and the legal way to produce them is the
Host's own migration and proposal path.

## 2. The legal closed loop

Three production routes, in this order. Every input is an output of the previous step; nothing is
typed in by hand, and nothing is written to a database by the client.

### Step 1 — the migration (produces the activated target)

```
POST /api/migration/v1/projects/d1-30s/migrate-copy
{ "idempotency_key": "<8..128 chars>" }
```

`server.ts` `#migrateCopy` runs `migrations.plan` and then `migrations.execute` inside the
source project's serial boundary, and answers with the migration report. The result is an
**activated** project plus `migrated_asset` rows in the asset ledger, each row naming the
`target_path` of the copied bytes inside the target root.

*Prerequisites for this step:* the legacy project's source assets must be readable in the
isolated root, and the migration must run against the isolated ledger. The `d1-30s` fixture
carries its own assets; the migration copies them **into the target root under `$PREP`**, which
is what keeps the round's absolute roots inside the preparation root.

The source material of `d1-30s` is on this machine and was read this round (read-only):

| fact | value | where |
|---|---|---|
| the legacy project's id and revision | `d1-30s`, revision **2** | `fixtures/d1-30s/narralens.project.json` |
| its frame rate and length | 30 fps, 900 frames | same |
| its shots | `shot-001` 0–300, `shot-002` 300–600, `shot-003` 600–900 | same |
| its video assets | `asset_visual_baseline` (`assets/generated/visual-10s.mp4`, 300 frames, sha256 `38cc9e8b7d251b70096f8a355b9823872cff8aedec440074c9d09a2f827db225`) and `asset_visual_d4_alt` (`visual-alt-10s.mp4`, 300 frames, sha256 `95b24adf…`) | `fixtures/d1-30s/narralens.assets.json` |
| the bytes themselves | `visual-10s.mp4` is 3 376 451 bytes on disk and its sha256 **matches the manifest**; `visual-alt-10s.mp4` is 18 129 bytes; `narration-30s.wav` and `narration-raw.wav` are next to them | `fixtures/d1-30s/assets/generated/` |

So the materialization has a legal source without a download: the migrated copy of
`asset_visual_baseline` is a 10-second 30 fps video, and a 3–8 second span of it
(90–240 frames) is inside its range.

*What it yields:* the target project id, the target's revision and source digest, its
registered shots, and the `asset_id` + `sha256` + `target_path` of every migrated asset.

### Step 2 — the comparison (produces the `comparison_id`)

```
POST /api/projects/<target>/proposals
{
  "base_revision": <the target's revision>,
  "selection": { "shot_id": "<a registered shot of the target>", "start_frame": <int>, "end_frame_exclusive": <int> },
  ...
}
```

`server.ts` `#createProposal` refuses a base revision that does not match the project
(`REVISION_CONFLICT`) and a selection that is not a registered project shot. It creates a
`proposal_comparison` job, and the controlled OpenMontage runner settles it; the comparison is
then readable through `comparisons.read(comparison_id)` — the settled job row answers first, the
file under `var/proposal-comparisons/` is only a fallback.

*Prerequisites for this step:* the controlled local provider must be reachable, and the target
must have at least one registered shot. The proposal-comparison producer is **not** one of the
four local media producers and does not take the media lease; it is the source of the
`comparison_id` the materializer consumes.

### Step 3 — the materialization (the fourth producer)

```
POST /api/migration/v1/projects/<target>/proposals/<proposal>/materialize
{
  "comparison_id": "<from step 2>",
  "base_revision": <the target's revision>,
  "expected_source_digest": "<the target's source digest>",
  "control_revision": <the target's control revision>,
  "segment_bindings": [
    { "segment_id": "segment-1", "asset_id": "<a migrated asset>",
      "source_start_frame": 0, "source_end_frame_exclusive": <90..240> }
  ],
  "idempotency_key": "<8..128 chars>"
}
```

The route adds the frozen literals itself (`format: narralens.materialize-request@1.0`,
`profile: { profile_id: "wave2-proxy-720p30-v1" }`) and enforces the body contract, including
the 64-segment ceiling and the digest pattern. It answers **202** with the Job receipt and the
`materialization_id`. The job is claimed through `jobs.claimMedia({producer: "materialize"})`,
which is the same admission seam as the other three producers.

*Prerequisites for this step:* all six values above. The frame span is deliberately short —
3 to 8 seconds of the migrated asset (90 to 240 frames at 30 fps) is enough for an acceptable
proxy, and nothing has to be downloaded: the bytes are already inside the migrated target
(`asset_visual_baseline`, 300 frames, is the natural binding).

## 3. What the acceptance round has to have before the four-way leg can include materialize

| # | prerequisite | how it is obtained | how it is checked |
|---|---|---|---|
| P1 | an activated target project | step 1 above, in the isolated root | the context route answers with `origin: "migrated"` |
| P2 | the target's revision, source digest, control revision | the context route / the migration report | they must equal what step 3 sends |
| P3 | a comparison of that target | step 2 above | `comparisons.read(comparison_id)` answers |
| P4 | a migrated asset id (with its ledger sha256) | the target's asset ledger | the row's `target_path` resolves inside the target root; for `d1-30s` the expected asset is `asset_visual_baseline`, sha256 `38cc9e8b…` |
| P5 | a frame span inside that asset | the migrated asset's own frame range | 90..240 frames, non-empty — inside the 300 frames of `asset_visual_baseline` |
| P6 | the controlled provider | the local controlled OpenMontage runner | the comparison settles instead of failing |

The four-way driver takes P1–P5 from the environment
(`NL011_ACTIVATED_PROJECT_ID`, `NL011_COMPARISON_ID`, `NL011_PROPOSAL_ID`,
`NL011_SOURCE_DIGEST`, `NL011_BASE_REVISION`, `NL011_CONTROL_REVISION`,
`NL011_MIGRATED_ASSET_ID`). When they are absent the driver still sends the request, with the
literal `missing` in every place a value is expected, and records the refusal as the evidence.
**That refusal is the honest outcome of this round**: it is a real answer from a real route,
not a fabricated row.

## 4. What this round did not do, and why

* **The materialization was not enqueued.** Two independent reasons: the prerequisite is missing
  (section 1), and the materialize drain timer starts the render within 250 ms of the enqueue —
  the task forbids starting a render in this round. The acceptance round, which does run the
  render, is where this leg belongs.
* **No Job row, no migration row and no comparison row was written.** The only writes of the whole
  preparation round are the copies of the payload files and the SQLite backup files inside
  `$PREP`; the two original ledgers were opened read-only and are byte-identical afterwards
  (`original-roots.before.txt` vs `original-roots.after.txt`, 4 833 lines, no difference).
* **No new asset was downloaded and nothing was encoded.** The 79.0 s media the other legs use
  is the one that already exists: the isolated root carries the original project's five preview
  objects — the 2 370-frame @30 fps preview video (`obj_82facc25…`, 2 482 588 bytes, i.e.
  79.0 s), the narration wav (`obj_c0e29467…`, 3 791 084 bytes), the subtitle file, the shot
  summary and the rights/quality json — copied into `$PREP/runtime/projects-preview-objects`.

## 5. The alternative, for the record

If the acceptance round is not allowed to run a migration inside the isolated ledger, then the
materialize leg has to be recorded as **NOT_RUN with its prerequisite named**, exactly as the
canonical plan says: "若该项缺失，应以四路联验待完成记录，不能用手写库行代替" — if the material is
missing, the four-way joint verification is recorded as pending, and a hand-written database row
is not a substitute.
