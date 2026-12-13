import { describe, expect, it } from "vitest";
import { canonicalDigest, canonicalJson } from "../../../src/host/creative/digest.js";
import { ProjectCreationStore, type CreatedSourceFact } from "../../../src/host/projects/project-creation-store.js";
import { OperationIdempotencyStore } from "../../../src/host/projects/operation-idempotency-store.js";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { snapshotIdFor } from "../../../src/host/projects/snapshot-store.js";

const digest = (char: string) => char.repeat(64);
const sourceFact: CreatedSourceFact = {
  schema_version: 1, roots: ["film.html"], subtitles: [], frame_count: 90,
  fps: { num: 30, den: 1 }, assets: [],
};

function harness() {
  const revisions = new RevisionStore();
  const db = revisions.compose(value => value);
  new ProjectCreationStore(revisions);
  const idempotency = new OperationIdempotencyStore(db);
  revisions.ensureProject("project_cover", 3);
  db.prepare("UPDATE project_state SET source_digest=?,control_revision=7 WHERE project_id=?")
    .run(digest("a"), "project_cover");
  db.prepare("INSERT INTO snapshot VALUES(?,?,?,?,?)")
    .run("base_snapshot", "project_cover", digest("a"), "openfilm", new Date(0).toISOString());
  db.prepare("INSERT INTO active_commit VALUES(?,?,?,?,?,?,?)")
    .run("project_cover", 3, "base_snapshot", digest("a"), "openfilm", "txn_base", new Date(0).toISOString());
  const coverDocument = { project_id: "project_cover", run_id: "run_cover", confirmation_id: "confirmation_1" };
  const coverBinding = { format: "narralens.project-cover-binding@1", document: canonicalJson(coverDocument), digest: canonicalDigest(coverDocument) };
  const sourceDigestAfter = digest("b");
  const snapshotId = snapshotIdFor("project_cover", sourceDigestAfter);
  const body = {
    format: "narralens.cover-supplement-request@1", project_id: "project_cover", run_id: "run_cover",
    base_revision: 3, base_snapshot_id: "base_snapshot", base_source_digest: digest("a"),
    target_snapshot_id: snapshotId, target_source_digest: sourceDigestAfter,
    idempotency_key: "cover_supplement_key", cover_binding: coverBinding,
    producer_lineage_digest: digest("c"), source_fact: sourceFact,
  };
  const requestDigest = canonicalDigest(body);
  const request = { ...body, request_digest: requestDigest };
  revisions.beginTransaction({ transaction_id: "txn_cover", project_id: "project_cover", kind: "snapshot_publish",
    correlation_id: "corr_cover", request_json: canonicalJson(request), request_hash: requestDigest, base_revision: 3 });
  revisions.transition("txn_cover", "received", "preconditions_checked", { source_digest_before: digest("a") });
  revisions.transition("txn_cover", "preconditions_checked", "staged");
  revisions.transition("txn_cover", "staged", "validated");
  revisions.transition("txn_cover", "validated", "prepared", { snapshot_id: snapshotId, source_digest_after: sourceDigestAfter });
  return { revisions, db, idempotency, snapshotId, sourceDigestAfter, requestDigest };
}

function commit(f: ReturnType<typeof harness>, override: Record<string, unknown> = {}, fault?: (point: string) => void) {
  return f.revisions.commitCoverSupplement({
    transaction_id: "txn_cover", project_id: "project_cover", run_id: "run_cover",
    previous_revision: 3, expected_source_digest: digest("a"), expected_control_revision: 7,
    snapshot_id: f.snapshotId, source_digest_after: f.sourceDigestAfter, source_fact: sourceFact,
    idempotency_key: "cover_supplement_key", request_digest: f.requestDigest,
    ...(fault === undefined ? {} : { fault }),
    ...override,
  });
}

describe("NL-010 RevisionStore.commitCoverSupplement", () => {
  it("commits the supplement source fact and pointer without Run/Job or step state", () => {
    const f = harness();
    const receipt = commit(f);
    expect(receipt).toMatchObject({ format: "narralens.cover-supplement-receipt@1", status: "committed",
      project_id: "project_cover", run_id: "run_cover", previous_revision: 3, project_revision: 4,
      snapshot_id: f.snapshotId, source_digest: f.sourceDigestAfter });
    expect(f.revisions.activeCommit("project_cover")).toMatchObject({ revision: 4, snapshot_id: f.snapshotId,
      source_digest: f.sourceDigestAfter, transaction_id: "txn_cover" });
    expect(f.revisions.projectTransaction("txn_cover")?.state).toBe("committed");
    expect(f.idempotency.recall("project_cover", "controlled_write.cover_supplement", "cover_supplement_key")?.response_json)
      .toBe(JSON.stringify(receipt));
    expect(f.db.prepare("SELECT fact_sha256 FROM created_source_fact WHERE project_id=? AND snapshot_id=?")
      .get("project_cover", f.snapshotId)).toBeDefined();
    expect(f.db.prepare("SELECT COUNT(*) AS n FROM job").get()).toMatchObject({ n: 0 });
    expect(f.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='step_attempt'").get()).toBeUndefined();
    expect(f.revisions.coverSupplementIdempotency("project_cover", "cover_supplement_key")).toEqual({
      request_digest: f.requestDigest, response: receipt, transaction_id: "txn_cover",
      transaction: { state: "committed", request_json: canonicalJson({
        format: "narralens.cover-supplement-request@1", project_id: "project_cover", run_id: "run_cover",
        base_revision: 3, base_snapshot_id: "base_snapshot", base_source_digest: digest("a"),
        target_snapshot_id: f.snapshotId, target_source_digest: f.sourceDigestAfter,
        idempotency_key: "cover_supplement_key",
        cover_binding: { format: "narralens.project-cover-binding@1",
          document: canonicalJson({ project_id: "project_cover", run_id: "run_cover", confirmation_id: "confirmation_1" }),
          digest: canonicalDigest({ project_id: "project_cover", run_id: "run_cover", confirmation_id: "confirmation_1" }) },
        producer_lineage_digest: digest("c"), source_fact: sourceFact,
        request_digest: f.requestDigest,
      }), snapshot_id: f.snapshotId, source_digest_after: f.sourceDigestAfter },
    });
  });

  it.each(["after_project_state", "after_snapshot", "after_source_fact", "after_active_commit",
    "after_outbox_and_idempotency", "after_transaction_commit"]) (
    "rolls back every row when a failure is injected at %s", point => {
      const f = harness();
      expect(() => commit(f, {}, reached => { if (reached === point) throw new Error(`fault:${point}`); }))
        .toThrow(`fault:${point}`);
      expect(f.revisions.state("project_cover", 0).revision).toBe(3);
      expect(f.revisions.activeCommit("project_cover")?.snapshot_id).toBe("base_snapshot");
      expect(f.revisions.projectTransaction("txn_cover")?.state).toBe("prepared");
      expect(f.idempotency.recall("project_cover", "controlled_write.cover_supplement", "cover_supplement_key"))
        .toBeUndefined();
      expect(f.db.prepare("SELECT 1 FROM snapshot WHERE snapshot_id=?").get(f.snapshotId)).toBeUndefined();
      expect(f.db.prepare("SELECT 1 FROM created_source_fact WHERE snapshot_id=?").get(f.snapshotId)).toBeUndefined();
      expect(f.revisions.pendingOutboxCount()).toBe(0);
    });

  it("refuses a stale base without changing any commit state", () => {
    const f = harness();
    expect(() => commit(f, { expected_source_digest: digest("9") })).toThrow();
    expect(f.revisions.activeCommit("project_cover")?.snapshot_id).toBe("base_snapshot");
    expect(f.revisions.projectTransaction("txn_cover")?.state).toBe("prepared");
    expect(f.revisions.pendingOutboxCount()).toBe(0);
  });
});
