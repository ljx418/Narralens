import { describe, expect, it } from "vitest";
import {
  buildCreatorHandoff,
  CreatorHandoffError,
  HANDOFF_NOTE_MAX_BYTES,
  HANDOFF_WITHHELD_REASONS,
  readCreatorHandoffNote,
  redactPublicText,
  renderCreatorHandoffNote,
} from "../../../src/host/delivery/creator-handoff.js";
import { buildDelivery, buildDeliveryManifest } from "../../../src/host/delivery/manifest.js";
import type { Delivery, DeliveryManifest, QCItem } from "../../../src/contracts/agent-driven-types.js";
import { renderSpec } from "./support.js";

/**
 * The creator handoff.
 *
 * These are module checks against the frozen contract: the handoff is built from a
 * manifest or from the contract's own projection of one, and nothing here renders,
 * publishes or opens a file. The real acceptance — a real delivery read out of a real
 * published package through the real Host route — is MAIN's integration and is NOT_RUN
 * here.
 */

const DELIVERY_ID = "d_0123456789abcdef0123456789abcdef";
const DOWNLOAD_REF = "dl_0123456789abcdef0123456789abcdef";

const PASSING_QC: QCItem[] = [
  { id: "media_container", status: "pass", reason: "the container is mp4", evidence_ref: null },
  { id: "media_full_decode", status: "pass", reason: "the whole file decodes", evidence_ref: null },
];

function manifestOf(overrides: {
  readonly supplement_refs?: DeliveryManifest["supplement_refs"];
  readonly qc?: readonly QCItem[];
  readonly media_ref_id?: string;
} = {}): DeliveryManifest {
  return buildDeliveryManifest({
    delivery_id: DELIVERY_ID,
    project_id: "proj_media_01",
    snapshot_id: "snap_media_01",
    source_digest: "a".repeat(64),
    render_spec: renderSpec(),
    render_config_digest: "c".repeat(64),
    attempt: 3,
    media_ref: { id: overrides.media_ref_id ?? `${DELIVERY_ID}_media`, version: 1, sha256: "d".repeat(64) },
    ffprobe_ref: { id: `${DELIVERY_ID}_ffprobe`, version: 1, sha256: "e".repeat(64) },
    full_decode_ref: { id: `${DELIVERY_ID}_full_decode`, version: 1, sha256: "f".repeat(64) },
    supplement_refs: overrides.supplement_refs ?? [{ id: `${DELIVERY_ID}_sup0`, version: 1, sha256: "1".repeat(64) }],
    qc: overrides.qc ?? PASSING_QC,
    published_at: "2026-11-09T10:00:00.000Z",
    download_ref: DOWNLOAD_REF,
  });
}

function readyDeliveryOf(manifest: DeliveryManifest, overrides: { readonly artifact_ref_id?: string } = {}): Delivery {
  return buildDelivery({
    project_id: manifest.project_id,
    snapshot_id: manifest.snapshot_id,
    job_id: "job_media_01",
    state: "ready",
    artifact_ref: {
      id: overrides.artifact_ref_id ?? manifest.media_ref.id,
      version: manifest.media_ref.version,
      sha256: manifest.media_ref.sha256,
    },
    qc: "passed",
    download_ref: manifest.download_ref,
    manifest,
  });
}

describe("the creator handoff of a complete delivery", () => {
  it("keeps the snapshot and version sources", () => {
    const handoff = buildCreatorHandoff(manifestOf());
    expect(handoff.kind).toBe("narralens.creator_handoff@1.0");
    expect(handoff.status).toBe("ready");
    expect(handoff.project_id).toBe("proj_media_01");
    expect(handoff.snapshot_id).toBe("snap_media_01");
    expect(handoff.delivery_id).toBe(DELIVERY_ID);
    expect(handoff.attempt).toBe(3);
    expect(handoff.published_at).toBe("2026-11-09T10:00:00.000Z");
    expect(handoff.source_digest).toBe("a".repeat(64));
    expect(handoff.render_config_digest).toBe("c".repeat(64));
    expect(handoff.engine).toEqual({ engine_id: "openfilm", engine_version: "openfilm@0.1.7" });
  });

  it("describes the film from the manifest's own spec", () => {
    const handoff = buildCreatorHandoff(manifestOf());
    expect(handoff.media).toEqual({
      ref_id: `${DELIVERY_ID}_media`,
      version: 1,
      sha256: "d".repeat(64),
      container: "mp4",
      video_codec: "h264",
      audio_codec: "aac",
      width: 1920,
      height: 1080,
      fps_numerator: 30,
      fps_denominator: 1,
      download_ref: DOWNLOAD_REF,
    });
  });

  it("offers the film and holds the supplements back when nothing has judged them", () => {
    const handoff = buildCreatorHandoff(manifestOf());
    expect(handoff.attachments).toHaveLength(1);
    expect(handoff.attachments[0]?.kind).toBe("media");
    expect(handoff.attachments[0]?.obtainable).toBe(true);
    expect(handoff.attachments[0]?.download_ref).toBe(DOWNLOAD_REF);
    expect(handoff.attachments.every((entry) => entry.obtainable)).toBe(true);
  });

  it("withholds the supplements that were never judged, and records no role for them", () => {
    const handoff = buildCreatorHandoff(manifestOf());
    const supplements = handoff.not_obtainable.filter((entry) => entry.kind === "supplement");
    expect(supplements).toHaveLength(1);
    expect(supplements[0]?.role).toBeNull();
    expect(supplements[0]?.obtainable).toBe(false);
    expect(supplements[0]?.download_ref).toBeNull();
    expect(supplements[0]?.withheld_reason).toBe(HANDOFF_WITHHELD_REASONS.attachmentNotJudged);
  });

  it("keeps the probe and the decode log as evidence rather than as attachments", () => {
    const handoff = buildCreatorHandoff(manifestOf());
    const evidence = handoff.not_obtainable.filter((entry) => entry.kind === "qc_evidence");
    expect(evidence.map((entry) => entry.role)).toEqual(["ffprobe", "full_decode"]);
    expect(evidence.every((entry) => entry.withheld_reason === HANDOFF_WITHHELD_REASONS.qcEvidence)).toBe(true);
  });

  it("reports the quality control as passed", () => {
    const handoff = buildCreatorHandoff(manifestOf());
    expect(handoff.qc.conclusion).toBe("passed");
    expect(handoff.qc.blocked_by).toEqual([]);
    expect(handoff.qc.warnings).toEqual([]);
    expect(handoff.qc.items.map((item) => item.id)).toEqual(["media_container", "media_full_decode"]);
  });

  it("reads the same facts out of the contract's own delivery projection", () => {
    const manifest = manifestOf();
    const fromManifest = buildCreatorHandoff(manifest);
    const fromDelivery = buildCreatorHandoff(readyDeliveryOf(manifest));
    expect(fromDelivery.status).toBe("ready");
    expect(fromDelivery.job_id).toBe("job_media_01");
    expect(fromDelivery.delivery_id).toBe(fromManifest.delivery_id);
    expect(fromDelivery.media).toEqual(fromManifest.media);
    expect(fromDelivery.attachments).toEqual(fromManifest.attachments);
    expect(fromDelivery.handoff_digest).not.toBe(fromManifest.handoff_digest);
  });
});

describe("the creator handoff when optional attachments are missing", () => {
  it("claims no subtitle, cover or audio attachment", () => {
    const handoff = buildCreatorHandoff(manifestOf({ supplement_refs: [] }));
    expect(handoff.status).toBe("ready");
    expect(handoff.attachments).toHaveLength(1);
    expect(handoff.attachments[0]?.kind).toBe("media");
    expect(handoff.not_obtainable.filter((entry) => entry.kind === "supplement")).toEqual([]);
    const note = renderCreatorHandoffNote(handoff);
    expect(note).not.toMatch(/字幕|封面|音频|subtitle|cover|audio/iu);
  });

  it("says plainly that there is nothing else to obtain", () => {
    const note = renderCreatorHandoffNote(buildCreatorHandoff(manifestOf({ supplement_refs: [] })));
    expect(note).toContain("## 可取得的附件");
    expect(note).toContain("- 成片（");
    expect(note).not.toContain("未随本说明提供的补充文件");
  });
});

describe("the creator handoff of a blocked delivery", () => {
  it("hands over no film and no attachment", () => {
    const delivery = buildDelivery({
      project_id: "proj_media_01",
      snapshot_id: "snap_media_01",
      job_id: "job_media_01",
      state: "blocked",
      artifact_ref: null,
      qc: "blocked",
      download_ref: null,
      manifest: null,
    });
    const handoff = buildCreatorHandoff(delivery);
    expect(handoff.status).toBe("blocked");
    expect(handoff.media).toBeNull();
    expect(handoff.attachments).toEqual([]);
    expect(handoff.qc.conclusion).toBe("blocked");
    expect(handoff.title).toBe("交付受阻 · proj_media_01");
  });

  it("refuses to hand over a manifest that carries a blocking check", () => {
    const blocked = manifestOf({
      qc: [
        { id: "media_container", status: "pass", reason: "the container is mp4", evidence_ref: null },
        { id: "media_full_decode", status: "block", reason: "the full decode failed", evidence_ref: null },
      ],
    });
    const handoff = buildCreatorHandoff(blocked);
    expect(handoff.status).toBe("blocked");
    expect(handoff.media).toBeNull();
    expect(handoff.attachments).toEqual([]);
    expect(handoff.qc.conclusion).toBe("blocked");
    expect(handoff.qc.blocked_by).toEqual(["media_full_decode"]);
    const film = handoff.not_obtainable.find((entry) => entry.kind === "media");
    expect(film?.withheld_reason).toBe(HANDOFF_WITHHELD_REASONS.deliveryNotReady);
    expect(film?.download_ref).toBeNull();
  });

  it("does not let a record that says ready overrule a manifest that carries a blocking check", () => {
    const blocked = manifestOf({
      qc: [{ id: "supplements", status: "block", reason: "the package is missing what was promised", evidence_ref: null }],
    });
    const handoff = buildCreatorHandoff(readyDeliveryOf(blocked));
    expect(handoff.status).toBe("blocked");
    expect(handoff.media).toBeNull();
    expect(handoff.attachments).toEqual([]);
  });

  it("does not hand over a delivery whose record and manifest describe different things", () => {
    const manifest = manifestOf();
    const handoff = buildCreatorHandoff(readyDeliveryOf(manifest, { artifact_ref_id: `${DELIVERY_ID}_other` }));
    expect(handoff.status).toBe("blocked");
    expect(handoff.media).toBeNull();
    expect(handoff.attachments).toEqual([]);
    expect(handoff.notes.join("\n")).toContain("不是同一份交付");
  });

  it("reports a pending delivery as pending rather than as ready", () => {
    const delivery = buildDelivery({
      project_id: "proj_media_01",
      snapshot_id: "snap_media_01",
      job_id: "job_media_01",
      state: "preparing",
      artifact_ref: null,
      qc: "pending",
      download_ref: null,
      manifest: null,
    });
    const handoff = buildCreatorHandoff(delivery);
    expect(handoff.status).toBe("pending");
    expect(handoff.qc.conclusion).toBe("pending");
    expect(handoff.media).toBeNull();
  });

  it("does not claim the film passed inspection when no check is recorded", () => {
    const handoff = buildCreatorHandoff(manifestOf({ qc: [] }));
    expect(handoff.qc.conclusion).toBe("not_recorded");
    expect(handoff.notes.join("\n")).toContain("不声称成片已通过检查");
  });

  it("keeps a warning visible without blocking the delivery", () => {
    const handoff = buildCreatorHandoff(manifestOf({
      qc: [
        { id: "media_container", status: "pass", reason: "the container is mp4", evidence_ref: null },
        { id: "rights", status: "warn", reason: "commercial permission is not certified", evidence_ref: null },
      ],
    }));
    expect(handoff.status).toBe("ready");
    expect(handoff.qc.conclusion).toBe("passed_with_warnings");
    expect(handoff.qc.warnings).toEqual(["rights"]);
  });
});

describe("the creator handoff is repeatable", () => {
  it("gives the same handoff and the same note for the same input", () => {
    const first = buildCreatorHandoff(manifestOf());
    const second = buildCreatorHandoff(manifestOf());
    expect(second).toEqual(first);
    expect(second.handoff_digest).toBe(first.handoff_digest);
    expect(renderCreatorHandoffNote(second)).toBe(renderCreatorHandoffNote(first));
  });

  it("gives a different digest for a different delivery", () => {
    const other = buildDeliveryManifest({
      delivery_id: DELIVERY_ID,
      project_id: "proj_media_01",
      snapshot_id: "snap_media_02",
      source_digest: "a".repeat(64),
      render_spec: renderSpec(),
      render_config_digest: "c".repeat(64),
      attempt: 3,
      media_ref: { id: `${DELIVERY_ID}_media`, version: 1, sha256: "d".repeat(64) },
      ffprobe_ref: { id: `${DELIVERY_ID}_ffprobe`, version: 1, sha256: "e".repeat(64) },
      full_decode_ref: { id: `${DELIVERY_ID}_full_decode`, version: 1, sha256: "f".repeat(64) },
      supplement_refs: [],
      qc: PASSING_QC,
      published_at: "2026-11-09T10:00:00.000Z",
      download_ref: DOWNLOAD_REF,
    });
    expect(buildCreatorHandoff(other).handoff_digest).not.toBe(buildCreatorHandoff(manifestOf()).handoff_digest);
  });

  it("carries a digest of the handoff itself", () => {
    expect(buildCreatorHandoff(manifestOf()).handoff_digest).toMatch(/^[a-f0-9]{64}$/u);
  });
});

describe("the public note leaks neither a path nor a credential", () => {
  const LEAKY_REASON = [
    "the full decode failed: /mnt/c/workspace/videoworkline/media/out.mp4: Invalid data",
    "also C:\\workSpace\\out.mp4 and \\\\fileserver\\share\\out.mp4",
    "token=hunter2 Bearer abc.def.ghi",
    `see https://example.invalid/x and ${DOWNLOAD_REF}`,
  ].join("; ");

  it("redacts the reason before it reaches the note", () => {
    const handoff = buildCreatorHandoff(manifestOf({
      qc: [{ id: "media_full_decode", status: "block", reason: LEAKY_REASON, evidence_ref: null }],
    }));
    const note = renderCreatorHandoffNote(handoff);
    expect(note).not.toContain("/mnt/c/workspace");
    expect(note).not.toContain("C:\\workSpace");
    expect(note).not.toContain("fileserver");
    expect(note).not.toContain("hunter2");
    expect(note).not.toContain("abc.def.ghi");
    expect(note).not.toContain("example.invalid");
    expect(note).not.toContain(DOWNLOAD_REF);
    expect(note).toContain("[path]");
    expect(note).toContain("[credential]");
  });

  it("keeps the recorded reason on the handoff itself for the owner", () => {
    const handoff = buildCreatorHandoff(manifestOf({
      qc: [{ id: "media_full_decode", status: "block", reason: LEAKY_REASON, evidence_ref: null }],
    }));
    expect(handoff.qc.items[0]?.reason).toBe(LEAKY_REASON);
  });

  it("never writes the download reference into a note, ready or blocked", () => {
    const ready = renderCreatorHandoffNote(buildCreatorHandoff(manifestOf()));
    const blocked = renderCreatorHandoffNote(buildCreatorHandoff(manifestOf({
      qc: [{ id: "supplements", status: "block", reason: `missing; ${DOWNLOAD_REF}`, evidence_ref: null }],
    })));
    expect(ready).not.toContain(DOWNLOAD_REF);
    expect(blocked).not.toContain(DOWNLOAD_REF);
  });

  it("leaves the identifiers a note exists to carry alone", () => {
    expect(redactPublicText("1920×1080 at 30/1 fps, mp4（h264 + aac）")).toBe("1920×1080 at 30/1 fps, mp4（h264 + aac）");
    expect(redactPublicText("snapshot snap_media_01 of proj_media_01")).toBe("snapshot snap_media_01 of proj_media_01");
  });
});

describe("the creator handoff refuses what the contract refuses", () => {
  it("refuses a value that is neither a manifest nor a delivery", () => {
    expect(() => buildCreatorHandoff(null as never)).toThrow(CreatorHandoffError);
    expect(() => buildCreatorHandoff("delivery" as never)).toThrow(CreatorHandoffError);
    expect(() => buildCreatorHandoff([] as never)).toThrow(CreatorHandoffError);
  });

  it("refuses a manifest with an unknown field", () => {
    expect(() => buildCreatorHandoff({ ...manifestOf(), extra: "no" } as unknown as DeliveryManifest)).toThrow(CreatorHandoffError);
  });

  it("refuses a delivery projection the schema refuses", () => {
    const delivery = { ...readyDeliveryOf(manifestOf()), state: "ready", qc: "pending" };
    expect(() => buildCreatorHandoff(delivery as unknown as Delivery)).toThrow(CreatorHandoffError);
  });
});

describe("the read-only handoff note over the Host's own delivery reader", () => {
  interface Call { readonly project_id: string; readonly job_id: string; readonly principal_id: string }

  function readerOf(delivery: Delivery, calls: Call[] = []) {
    return {
      read: async (project_id: string, job_id: string, principal_id: string): Promise<Delivery> => {
        calls.push({ project_id, job_id, principal_id });
        return delivery;
      },
    };
  }

  const read = (delivery: Delivery, calls: Call[] = []) =>
    readCreatorHandoffNote(readerOf(delivery, calls), "proj_media_01", "job_media_01", "owner-1");

  it("answers the note of a ready delivery, and nothing beyond the note", async () => {
    const manifest = manifestOf();
    const note = await read(readyDeliveryOf(manifest));
    expect(note.format).toBe("narralens.delivery-handoff-note@1");
    expect(note.project_id).toBe("proj_media_01");
    expect(note.job_id).toBe("job_media_01");
    expect(note.snapshot_id).toBe("snap_media_01");
    expect(note.delivery_id).toBe(DELIVERY_ID);
    expect(note.filename).toBe("delivery-handoff-job_media_01.md");
    expect(note.handoff_digest).toBe(buildCreatorHandoff(readyDeliveryOf(manifest)).handoff_digest);
    expect(note.markdown).toBe(renderCreatorHandoffNote(buildCreatorHandoff(readyDeliveryOf(manifest))));
    // The answer is the note and its identity — not the handoff body, and so not the
    // download reference that body carries.
    expect(Object.keys(note).sort()).toEqual([
      "delivery_id", "filename", "format", "handoff_digest", "job_id", "markdown", "project_id", "snapshot_id",
    ]);
    expect(JSON.stringify(note)).not.toContain(DOWNLOAD_REF);
  });

  it("is written in Chinese and carries the facts a creator acts on", async () => {
    const note = await read(readyDeliveryOf(manifestOf()));
    expect(note.markdown).toContain("## 可取得的附件");
    expect(note.markdown).toContain("## 质检结论");
    expect(note.markdown).toContain("1920×1080");
    expect(note.markdown).toContain("未随本说明提供的补充文件");
  });

  it("asks the reader for exactly the project, the job and the principal it was given", async () => {
    const calls: Call[] = [];
    await read(readyDeliveryOf(manifestOf()), calls);
    expect(calls).toEqual([{ project_id: "proj_media_01", job_id: "job_media_01", principal_id: "owner-1" }]);
  });

  it("passes the reader's own refusal through untouched", async () => {
    const refusal = Object.assign(new Error("No owned committed project"), { code: "NOT_FOUND" });
    await expect(
      readCreatorHandoffNote({ read: async () => { throw refusal; } }, "proj_media_01", "job_media_01", "owner-1"),
    ).rejects.toBe(refusal);
  });

  it("hands over nothing for a delivery that is not ready", async () => {
    for (const state of ["preparing", "blocked", "failed"] as const) {
      const delivery = buildDelivery({
        project_id: "proj_media_01", snapshot_id: "snap_media_01", job_id: "job_media_01",
        state, artifact_ref: null, qc: state === "blocked" ? "blocked" : "pending", download_ref: null, manifest: null,
      });
      const calls: Call[] = [];
      const error = await read(delivery, calls).then(() => null, (thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(CreatorHandoffError);
      expect((error as CreatorHandoffError).code).toBe("NOT_FOUND");
      expect(calls).toHaveLength(1);
    }
  });

  it("refuses a delivery that is not this job's or this project's", async () => {
    const other = { ...readyDeliveryOf(manifestOf()), job_id: "job_other" };
    await expect(read(other as Delivery)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const foreign = { ...readyDeliveryOf(manifestOf()), project_id: "proj_other" };
    await expect(read(foreign as Delivery)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("hands over nothing when the record and its manifest describe different deliveries", async () => {
    const delivery = readyDeliveryOf(manifestOf(), { artifact_ref_id: `${DELIVERY_ID}_other` });
    await expect(read(delivery)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("turns a refusal of the contract into a conflict rather than into a note", async () => {
    const delivery = { ...readyDeliveryOf(manifestOf()), state: "ready", qc: "pending" };
    await expect(read(delivery as unknown as Delivery)).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
  });

  it("refuses a note over its bound instead of cutting quality-control facts out of it", async () => {
    const qc: QCItem[] = Array.from({ length: 40 }, (_unused, index) => ({
      id: `check_${index}`, status: "pass" as const, reason: "x".repeat(4000), evidence_ref: null,
    }));
    const delivery = readyDeliveryOf(manifestOf({ qc }));
    // The manifest is contract-valid, so this is a bound and not a malformed input.
    expect(HANDOFF_NOTE_MAX_BYTES).toBe(65536);
    await expect(read(delivery)).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  });
});
