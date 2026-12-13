import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { NativePlanV1 } from "../../../src/contracts/wave2-types.js";
import { MaterializationStore } from "../../../src/host/materialize/materialization-store.js";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";

const roots: string[] = [];
const stores: RevisionStore[] = [];
afterEach(async () => {
  while (stores.length > 0) stores.pop()!.close();
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const TOOL = { profile_id: "wave2-proxy-720p30-v1", version: "ffmpeg version reopen-test", argv_is_fixed: true as const };
const PLAN: NativePlanV1 = {
  format: "narralens.native-plan@1.0",
  engine: "openfilm",
  fps: { num: 30, den: 1 },
  clips: [0, 1, 2].map((index) => ({
    clip_id: `shot-00${index + 1}`,
    segment_id: `seg-${index + 1}`,
    asset_id: `asset_${index}`,
    asset_sha256: SHA_A,
    timeline: { start_frame: index * 300, end_frame_exclusive: (index + 1) * 300 },
    source: { start_frame: 0, end_frame_exclusive: 300 },
    track_id: "track_visual",
  })),
  narration_policy: "preserve",
  duration_policy: "preserve",
  total_frames: 900,
  plan_sha256: SHA_A,
};

describe("NL-011 renderer provenance database reopen", () => {
  it("reads back the exact renderer identity after closing and reopening SQLite, and keeps the row ready", async () => {
    const root = await mkdtemp(join(tmpdir(), "narralens-tool-reopen-"));
    roots.push(root);
    const dbPath = join(root, "narralens.sqlite");
    let revisions = new RevisionStore(dbPath);
    stores.push(revisions);
    let materializations = new MaterializationStore(revisions);

    await materializations.create({
      materializationId: "mat_tool_reopen",
      projectId: "project_tool_reopen",
      comparisonId: "comparison_tool_reopen",
      proposalId: "proposal_tool_reopen",
      jobId: "job_tool_reopen",
      baseRevision: 1,
      sourceDigest: SHA_A,
      controlRevision: 0,
      proposalSha256: SHA_A,
      assetInventorySha256: SHA_B,
      rightsDigest: SHA_A,
      requestDigest: SHA_B,
      idempotencyKey: "key_tool_reopen",
      requestedBindings: [{
        segment_id: "seg-1", asset_id: "asset_0", source_start_frame: 0, source_end_frame_exclusive: 300,
      }],
    });
    materializations.transition("mat_tool_reopen", "queued", "running");
    materializations.transition("mat_tool_reopen", "running", "validating");
    materializations.setProvenFacts("mat_tool_reopen", {
      proposalSha256: SHA_A, assetInventorySha256: SHA_B, rightsDigest: SHA_A,
    });
    await materializations.setPlan("mat_tool_reopen", PLAN);
    await materializations.setProxyAndTool("mat_tool_reopen", {
      token: "proxy/tool-reopen", sha256: SHA_B, frame_count: 900, profile_id: TOOL.profile_id,
    }, TOOL);
    await materializations.setLineage("mat_tool_reopen", [{
      output_sha256: SHA_B,
      input_asset_id: "asset_0",
      input_sha256: SHA_A,
      source: { start_frame: 0, end_frame_exclusive: 900 },
      output: { start_frame: 0, end_frame_exclusive: 900 },
    }]);
    materializations.transition("mat_tool_reopen", "validating", "ready_for_adoption");

    revisions.compose((db) => {
      const row = db.prepare("SELECT tool_json FROM materialization WHERE materialization_id=?")
        .get("mat_tool_reopen") as { tool_json: string | null } | undefined;
      expect(row?.tool_json).not.toBeNull();
      expect(JSON.parse(row!.tool_json!)).toEqual(TOOL);
    });

    revisions.close();
    stores.splice(stores.indexOf(revisions), 1);
    revisions = new RevisionStore(dbPath);
    stores.push(revisions);
    materializations = new MaterializationStore(revisions);

    revisions.compose((db) => {
      const row = db.prepare("SELECT tool_json FROM materialization WHERE materialization_id=?")
        .get("mat_tool_reopen") as { tool_json: string | null } | undefined;
      expect(row?.tool_json).not.toBeNull();
      expect(JSON.parse(row!.tool_json!)).toEqual(TOOL);
    });
    expect(materializations.isComplete("mat_tool_reopen")).toBe(true);
    expect(materializations.resumeOrReset("mat_tool_reopen")).toBe("ready");
    expect(materializations.require("mat_tool_reopen")).toMatchObject({
      materialization_id: "mat_tool_reopen", state: "ready_for_adoption",
      proxy: { sha256: SHA_B, profile_id: TOOL.profile_id },
    });
  });
});
