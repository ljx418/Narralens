/**
 * NL-011 · the preview selection, anchored to the round's own task — CONTRACT TEST.
 *
 * WHAT THIS IS, AND WHAT IT IS NOT.
 *
 * A contract test over a read-only query. It starts no Host, enqueues no job, renders
 * nothing, downloads nothing and touches no production state: the ledger it reads is an
 * IN-MEMORY SQLite holding the PRODUCTION schema of the three tables involved, and the
 * selection runs the SAME SQL the driver runs.
 *
 * The rule under test:
 *
 *   - the preview is selected from the round's OWN task, not from the round's project.
 *     A project can hold the previews of several tasks, and ordering those by a random
 *     job id picks one of them without saying which — so a same-project OLD task whose
 *     preview id sorts HIGHER must not be picked;
 *   - a task that prepared MORE THAN ONE source is refused, even when exactly one of its
 *     sources has a preview. The inner join that would have been used to find the
 *     preview would have DROPPED the other source and made the ambiguity disappear
 *     before anybody looked at it, so the ambiguity is counted on rows that are all
 *     visible;
 *   - a source that belongs to ANOTHER project is refused, not accepted;
 *   - a task whose source has no preview yet is PENDING, not refused: the preview worker
 *     enqueues on its own cadence, and waiting is the right answer there;
 *   - a task with no source at all is pending too — it cannot have produced a preview
 *     yet;
 *   - a ledger that cannot be read is UNREADABLE, which is not the same fact as an
 *     absence, and it is not read as one.
 *
 * Every case has a red twin: the two cases that name a defect also run the OLD,
 * unanchored read and show what it would have answered.
 */
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { CREATED_PREPARED_SOURCE_DDL } from "../../../src/host/agent-driven/created-prepared-source-store.js";
import { JOB_TABLE_DDL } from "../../../src/host/projects/job-kind-migration.js";
import {
  selectPreviewForTask,
  type PreviewAnchor,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.js";

/** The production schema of the preview's own input, copied verbatim from
 *  `src/host/agent-driven/created-preview-worker.ts`. */
const PREVIEW_INPUT_DDL = `CREATE TABLE created_preview_input(
 prepared_source_id TEXT PRIMARY KEY REFERENCES created_prepared_source(prepared_source_id),
 job_id TEXT NOT NULL UNIQUE REFERENCES job(job_id),principal_id TEXT NOT NULL);
 CREATE TRIGGER created_preview_input_no_update BEFORE UPDATE ON created_preview_input BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PREVIEW_INPUT'); END;
 CREATE TRIGGER created_preview_input_no_delete BEFORE DELETE ON created_preview_input BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PREVIEW_INPUT'); END;`;

/** The read the driver used before this change: by project, newest job id first. */
const LEGACY_SELECTION_SQL = "SELECT p.job_id FROM created_preview_input p JOIN created_prepared_source s"
  + " ON s.prepared_source_id=p.prepared_source_id WHERE s.project_id=? ORDER BY p.job_id DESC LIMIT 1";

/** The join the ambiguity would have been filtered away by. */
const INNER_SELECTION_SQL = "SELECT p.job_id FROM created_preview_input p JOIN created_prepared_source s"
  + " ON s.prepared_source_id=p.prepared_source_id WHERE s.job_id=? ORDER BY p.job_id DESC";

/** An in-memory ledger with the production schema of the tables involved. */
function ledger(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(JOB_TABLE_DDL);
  db.exec(CREATED_PREPARED_SOURCE_DDL);
  db.exec(PREVIEW_INPUT_DDL);
  return db;
}

function addSource(db: DatabaseSync, source: {
  readonly source_id: string; readonly project_id: string; readonly job_id: string;
}): void {
  db.prepare(`INSERT INTO created_prepared_source (
    prepared_source_id, full_hash, project_id, job_id, request_digest, fact_digest,
    execution_json, base_revision, source_digest, plan_sha256, rights_digest, frame_count,
    fps_numerator, fps_denominator, descriptor, stage_root, roots_json, files_json, created_at
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    source.source_id, `full_hash_${source.source_id}`, source.project_id, source.job_id,
    `request_${source.source_id}`, `fact_${source.source_id}`, "{}", 0, `source_${source.source_id}`,
    `plan_${source.source_id}`, `rights_${source.source_id}`, 300, 30, 1, "descriptor",
    "/tmp/narralens-preview-selection-stage", "[]", "[]", "2026-01-01T00:00:00.000Z",
  );
}

function addPreview(db: DatabaseSync, preview: {
  readonly source_id: string; readonly job_id: string;
}): void {
  db.prepare("INSERT INTO job (job_id, project_id, kind, payload_digest, state, created_at, updated_at)"
    + " VALUES (?,?,?,?,?,?,?)").run(
    preview.job_id, "proj_a", "render", `digest_${preview.job_id}`, "succeeded",
    "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z",
  );
  db.prepare("INSERT INTO created_preview_input (prepared_source_id, job_id, principal_id)"
    + " VALUES (?,?,?)").run(preview.source_id, preview.job_id, "principal_a");
}

/** The round's own anchor: its task and its project. */
const ANCHOR: PreviewAnchor = { task_job_id: "task_new", project_id: "proj_a" };

describe("NL-011 the preview is selected from the round's OWN task", () => {
  it("does not take a same-project OLD task whose preview id sorts higher", () => {
    const db = ledger();
    // The old task of the same project, and a preview id that sorts LAST under the
    // unanchored read: `job_zzz_old` > `job_aaa_new`.
    addSource(db, { source_id: "src_old", project_id: "proj_a", job_id: "task_old" });
    addPreview(db, { source_id: "src_old", job_id: "job_zzz_old" });
    addSource(db, { source_id: "src_new", project_id: "proj_a", job_id: "task_new" });
    addPreview(db, { source_id: "src_new", job_id: "job_aaa_new" });

    // The old read really would have taken the OLD task's preview. This is the defect,
    // shown rather than described.
    const legacy = db.prepare(LEGACY_SELECTION_SQL).get("proj_a") as { job_id: string };
    expect(legacy.job_id).toBe("job_zzz_old");

    // The anchored read takes the round's OWN task's preview.
    expect(selectPreviewForTask(db, ANCHOR)).toEqual({
      status: "selected", job_id: "job_aaa_new", prepared_source_id: "src_new",
    });
    db.close();
  });

  it("takes the preview of a legitimate single source of the round's own task", () => {
    const db = ledger();
    addSource(db, { source_id: "src_new", project_id: "proj_a", job_id: "task_new" });
    addPreview(db, { source_id: "src_new", job_id: "job_aaa_new" });
    expect(selectPreviewForTask(db, ANCHOR)).toEqual({
      status: "selected", job_id: "job_aaa_new", prepared_source_id: "src_new",
    });
    db.close();
  });

  it("refuses a task with more than one source, even when only one of them has a preview", () => {
    const db = ledger();
    addSource(db, { source_id: "src_a", project_id: "proj_a", job_id: "task_new" });
    addSource(db, { source_id: "src_b", project_id: "proj_a", job_id: "task_new" });
    addPreview(db, { source_id: "src_b", job_id: "job_aaa_new" });

    // The inner join would have DROPPED the source that has no preview and left one row:
    // the ambiguity filtered away before anybody looked at it.
    const inner = db.prepare(INNER_SELECTION_SQL).all("task_new") as Array<{ job_id: string }>;
    expect(inner).toHaveLength(1);
    expect(inner[0]!.job_id).toBe("job_aaa_new");

    // The anchored read sees BOTH sources and refuses.
    expect(selectPreviewForTask(db, ANCHOR)).toEqual({
      status: "refused", reason: "multiple_sources",
    });
    db.close();
  });

  it("refuses a source that belongs to another project", () => {
    const db = ledger();
    addSource(db, { source_id: "src_new", project_id: "proj_other", job_id: "task_new" });
    addPreview(db, { source_id: "src_new", job_id: "job_aaa_new" });
    expect(selectPreviewForTask(db, ANCHOR)).toEqual({
      status: "refused", reason: "project_mismatch",
    });
    db.close();
  });

  it("waits when the round's own source has no preview yet", () => {
    const db = ledger();
    addSource(db, { source_id: "src_new", project_id: "proj_a", job_id: "task_new" });
    expect(selectPreviewForTask(db, ANCHOR)).toEqual({
      status: "pending", reason: "no_preview_yet",
    });
    db.close();
  });

  it("waits when the round's own task has no source yet", () => {
    const db = ledger();
    expect(selectPreviewForTask(db, ANCHOR)).toEqual({
      status: "pending", reason: "no_source_yet",
    });
    db.close();
  });

  it("does not take a preview of another task of the same project when the round's task has none", () => {
    const db = ledger();
    addSource(db, { source_id: "src_old", project_id: "proj_a", job_id: "task_old" });
    addPreview(db, { source_id: "src_old", job_id: "job_aaa_new" });
    // The old read would have taken it: it is the only preview of the project.
    const legacy = db.prepare(LEGACY_SELECTION_SQL).get("proj_a") as { job_id: string };
    expect(legacy.job_id).toBe("job_aaa_new");
    // The anchored read waits for the round's OWN task instead.
    expect(selectPreviewForTask(db, ANCHOR)).toEqual({
      status: "pending", reason: "no_source_yet",
    });
    db.close();
  });

  it("reports a ledger that cannot be read as unreadable, and not as an absence", () => {
    const db = ledger();
    addSource(db, { source_id: "src_new", project_id: "proj_a", job_id: "task_new" });
    addPreview(db, { source_id: "src_new", job_id: "job_aaa_new" });
    // The preview table is gone: the read fails, and a failed read is its own fact.
    db.exec("DROP TABLE created_preview_input");
    const selection = selectPreviewForTask(db, ANCHOR);
    expect(selection.status).toBe("unreadable");
    expect(selection.status === "unreadable" ? selection.error : "").not.toBe("");
    db.close();
  });
});
