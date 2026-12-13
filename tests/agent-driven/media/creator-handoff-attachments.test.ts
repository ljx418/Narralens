import { open, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Delivery } from "../../../src/contracts/agent-driven-types.js";
import { attachmentTooLargeText } from "../../../src/contracts/delivery-attachment-limit.js";
import { ProductError } from "../../../src/host/creative/trusted-context.js";
import { PublishedPackageStore } from "../../../src/host/delivery/published-package-store.js";
import { buildDeliveryManifest } from "../../../src/host/delivery/manifest.js";
import {
  ATTACHMENT_UNAVAILABLE_REASONS,
  DeliveryAttachmentService,
  DeliveryAuthorisationUnavailable,
  decodeAttachmentRef,
  type DeliveryAttachmentJudgement,
  type DeliveryAuthorisation,
} from "../../../src/host/delivery/delivery-attachment.js";
import {
  buildCreatorHandoff,
  HANDOFF_WITHHELD_REASONS,
  readCreatorHandoffNote,
  renderCreatorHandoffNote,
} from "../../../src/host/delivery/creator-handoff.js";
import {
  PACKAGE_FILES,
  PACKAGE_ROLES,
  packageRefId,
  supplementFileName,
} from "../../../src/host/delivery/package-layout.js";
import { removeDirectory, renderSpec, sha256Of, temporaryDirectory } from "./support.js";

/**
 * The note of a delivery, and the published attachments it talks about.
 *
 * The fixture is a package of the real published shape — the same names, the same
 * reference ids, the same supplement naming the render snapshot produces — read through
 * a reader that behaves the way the production reader behaves about ownership and the
 * ready state. One supplement is of a type the Host serves and one is of a type it does
 * not, so that both outcomes are in the same delivery.
 *
 * The judgement under test is the published-attachment service's own: the note does not
 * decide anything about a supplement on its own, it asks that service in the same
 * session and lists what the service says.
 *
 * Nothing is rendered and no service is started. The browser acceptance is NOT_RUN.
 */

const dirs: string[] = [];
const PROJECT = "proj_media_01";
const OWNER = "user_owner_01";
const OTHER_OWNER = "user_other_01";
const JOB_ID = "job_media_01";
const DELIVERY_ID = "d_0123456789abcdef0123456789abcdef";
const PACKAGE_ID = "pkg_0123456789abcdef0123456789abcdef";
const DOWNLOAD_REF = "dl_0123456789abcdef0123456789abcdef";
const MEDIA = "the film bytes";
const SUBTITLES = "1\n00:00:00,000 --> 00:00:02,000\nhello\n";
const RIGHTS = "licence text";
const SUPPLEMENT_ZERO = packageRefId(DELIVERY_ID, "sup0");
const SUPPLEMENT_ONE = packageRefId(DELIVERY_ID, "sup1");
/** One byte beyond the bound the workbench's own button reads. */
const HUGE_BYTES = 64 * 1024 * 1024 + 1;

afterEach(async () => {
  while (dirs.length > 0) await removeDirectory(dirs.pop()!);
});

async function directory(label: string): Promise<string> {
  const path = await temporaryDirectory(label);
  dirs.push(path);
  return path;
}

interface Fixture {
  readonly store: PublishedPackageStore;
  readonly root: string;
  readonly delivery: Delivery;
}

interface Calls {
  readonly calls: Array<{ project_id: string; job_id: string; principal_id: string }>;
}

/**
 * A published package of the real shape: the film, the two raw proofs of the checks and
 * two supplements — one of a served type and one of a type the Host does not serve.
 */
async function publishedFixture(label: string, options: {
  /** The first slot is of a type the Host does not serve; the second one is. */
  readonly forbiddenFirst?: boolean;
  /** The first slot is beyond the bound the workbench's own button reads. */
  readonly huge?: boolean;
} = {}): Promise<Fixture> {
  const root = await directory(label);
  const store = new PublishedPackageStore({ root });
  const staging = await store.createStaging("attempt1", "00000000-0000-4000-8000-000000000003");

  const mediaPath = join(staging, PACKAGE_FILES.media);
  await writeFile(mediaPath, MEDIA, "utf8");
  const probePath = join(staging, PACKAGE_FILES.ffprobe);
  await writeFile(probePath, "{}", "utf8");
  const decodePath = join(staging, PACKAGE_FILES.fullDecode);
  await writeFile(decodePath, "", "utf8");
  const subtitleName = supplementFileName(0, options.forbiddenFirst === true ? ".zip" : ".vtt");
  const subtitlePath = join(staging, subtitleName);
  if (options.huge === true) {
    // A sparse file of the size that is one byte beyond the bound.
    const handle = await open(subtitlePath, "w");
    await handle.truncate(HUGE_BYTES);
    await handle.close();
  } else {
    await writeFile(subtitlePath, SUBTITLES, "utf8");
  }
  const rightsName = supplementFileName(1, options.forbiddenFirst === true ? ".txt" : ".zip");
  const rightsPath = join(staging, rightsName);
  await writeFile(rightsPath, RIGHTS, "utf8");

  const manifest = buildDeliveryManifest({
    delivery_id: DELIVERY_ID,
    project_id: PROJECT,
    snapshot_id: "snap_media_01",
    source_digest: "a".repeat(64),
    render_spec: renderSpec(),
    render_config_digest: "c".repeat(64),
    attempt: 1,
    media_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.media), version: 1, sha256: sha256Of(MEDIA) },
    ffprobe_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.ffprobe), version: 1, sha256: sha256Of("{}") },
    full_decode_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.fullDecode), version: 1, sha256: sha256Of("") },
    supplement_refs: [
      { id: SUPPLEMENT_ZERO, version: 1, sha256: options.huge === true ? sha256Of(Buffer.alloc(HUGE_BYTES)) : sha256Of(SUBTITLES) },
      { id: SUPPLEMENT_ONE, version: 1, sha256: sha256Of(RIGHTS) },
    ],
    qc: [{ id: "media_full_decode", status: "pass", reason: "the whole file decodes", evidence_ref: null }],
    published_at: "2026-11-09T10:00:00.000Z",
    download_ref: DOWNLOAD_REF,
  });

  const outcome = await store.publish({
    package_id: PACKAGE_ID,
    staging_dir: staging,
    files: [
      { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.media), name: PACKAGE_FILES.media, source_path: mediaPath },
      { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.ffprobe), name: PACKAGE_FILES.ffprobe, source_path: probePath },
      { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.fullDecode), name: PACKAGE_FILES.fullDecode, source_path: decodePath },
      { id: SUPPLEMENT_ZERO, name: subtitleName, source_path: subtitlePath },
      { id: SUPPLEMENT_ONE, name: rightsName, source_path: rightsPath },
    ],
    manifest,
    published_at: "2026-11-09T10:00:00.000Z",
  });

  const delivery: Delivery = {
    project_id: PROJECT,
    snapshot_id: "snap_media_01",
    job_id: JOB_ID,
    state: "ready",
    artifact_ref: manifest?.media_ref ?? null,
    qc: "passed",
    download_ref: DOWNLOAD_REF,
    manifest,
  };
  return { store, root, delivery };
}

/** A reader that behaves the way the production reader behaves about ownership. */
function readerOf(delivery: Delivery, seen: Calls, owner: string = OWNER) {
  return async (project_id: string, job_id: string, principal_id: string): Promise<Delivery> => {
    seen.calls.push({ project_id, job_id, principal_id });
    if (project_id !== delivery.project_id) throw new ProductError("NOT_FOUND", "No such Job");
    if (principal_id !== owner) throw new ProductError("NOT_FOUND", "No such Job");
    if (job_id !== delivery.job_id) throw new ProductError("NOT_FOUND", "No such Job");
    return delivery;
  };
}

/**
 * A reader that behaves the way the production reader behaves about ownership, and
 * hands over the internal facts its read proved: the receipt of the package the
 * delivery was published as, and the identity of the Job receipt it was read from.
 */
function authorisationOf(fixture: Fixture, seen: Calls, delivery: Delivery = fixture.delivery, owner: string = OWNER) {
  return async (project_id: string, job_id: string, principal_id: string): Promise<DeliveryAuthorisation> => {
    seen.calls.push({ project_id, job_id, principal_id });
    if (project_id !== delivery.project_id) throw new ProductError("NOT_FOUND", "No such Job");
    if (principal_id !== owner) throw new ProductError("NOT_FOUND", "No such Job");
    if (job_id !== delivery.job_id) throw new ProductError("NOT_FOUND", "No such Job");
    const receipt = await fixture.store.readReceipt(PACKAGE_ID);
    if (receipt === null) throw new DeliveryAuthorisationUnavailable("The published package is gone");
    return { delivery, receipt, job_receipt_digest: "j".repeat(64) };
  };
}

function serviceOf(fixture: Fixture, seen: Calls, delivery: Delivery = fixture.delivery, owner: string = OWNER): DeliveryAttachmentService {
  return new DeliveryAttachmentService({
    packages: fixture.store,
    readAuthorisation: authorisationOf(fixture, seen, delivery, owner),
  });
}

describe("the judgement of the published attachments", () => {
  it("says a supplement of a served type can be obtained, and describes it from the package", async () => {
    const fixture = await publishedFixture("handoff-judge-obtainable");
    const seen: Calls = { calls: [] };
    const judgement = await serviceOf(fixture, seen).judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: [SUPPLEMENT_ZERO],
    });

    const verdict = judgement.verdicts.get(SUPPLEMENT_ZERO);
    expect(verdict?.obtainable).toBe(true);
    if (verdict?.obtainable !== true) throw new Error("the verdict is not an obtainable one");
    expect(verdict.name).toBe(supplementFileName(0, ".vtt"));
    expect(verdict.content_type).toBe("text/vtt");
    expect(verdict.bytes).toBe(Buffer.byteLength(SUBTITLES));
    expect(verdict.sha256).toBe(sha256Of(SUBTITLES));
    expect(decodeAttachmentRef(verdict.ref)).toEqual({ job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO });
    // The judgement was made against the very manifest the note will show.
    expect(judgement.manifest).toEqual(fixture.delivery.manifest);
  });

  it("says a file whose type is not served cannot be obtained, and says why", async () => {
    const fixture = await publishedFixture("handoff-judge-type");
    const seen: Calls = { calls: [] };
    const judgement = await serviceOf(fixture, seen).judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: [SUPPLEMENT_ZERO, SUPPLEMENT_ONE],
    });

    expect(judgement.verdicts.get(SUPPLEMENT_ZERO)?.obtainable).toBe(true);
    const refused = judgement.verdicts.get(SUPPLEMENT_ONE);
    expect(refused?.obtainable).toBe(false);
    if (refused?.obtainable !== false) throw new Error("the verdict is not a refused one");
    expect(refused.reason).toBe(ATTACHMENT_UNAVAILABLE_REASONS.typeNotOffered);
    // A refused file is described by its reason and nothing else.
    expect(Object.keys(refused).sort()).toEqual(["attachment_id", "obtainable", "reason"]);
  });

  it("reads the delivery once for the whole set, so the film is not hashed once per reference", async () => {
    const fixture = await publishedFixture("handoff-judge-one-read");
    const seen: Calls = { calls: [] };
    await serviceOf(fixture, seen).judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: [SUPPLEMENT_ZERO, SUPPLEMENT_ONE],
    });
    expect(seen.calls).toHaveLength(1);
    expect(seen.calls[0]).toEqual({ project_id: PROJECT, job_id: JOB_ID, principal_id: OWNER });
  });

  it("does not offer the film's own registered evidence", async () => {
    const fixture = await publishedFixture("handoff-judge-evidence");
    const seen: Calls = { calls: [] };
    const manifest = fixture.delivery.manifest;
    if (manifest === null) throw new Error("the fixture has no manifest");
    const judgement = await serviceOf(fixture, seen).judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: [manifest.media_ref.id, manifest.ffprobe_ref.id, manifest.full_decode_ref.id],
    });
    for (const id of [manifest.media_ref.id, manifest.ffprobe_ref.id, manifest.full_decode_ref.id]) {
      const verdict = judgement.verdicts.get(id);
      expect(verdict?.obtainable).toBe(false);
      if (verdict?.obtainable !== false) throw new Error("the verdict is not a refused one");
      expect(verdict.reason).toBe(ATTACHMENT_UNAVAILABLE_REASONS.notInManifest);
    }
  });

  it("does not offer an id the manifest does not name", async () => {
    const fixture = await publishedFixture("handoff-judge-unknown");
    const seen: Calls = { calls: [] };
    const judgement = await serviceOf(fixture, seen).judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: ["sup0", `${DELIVERY_ID}_sup9`],
    });
    for (const id of ["sup0", `${DELIVERY_ID}_sup9`]) {
      const verdict = judgement.verdicts.get(id);
      expect(verdict?.obtainable).toBe(false);
      if (verdict?.obtainable !== false) throw new Error("the verdict is not a refused one");
      expect(verdict.reason).toBe(ATTACHMENT_UNAVAILABLE_REASONS.notInManifest);
    }
  });

  it("says the delivery is not ready", async () => {
    const fixture = await publishedFixture("handoff-judge-not-ready");
    const seen: Calls = { calls: [] };
    const preparing: Delivery = { ...fixture.delivery, state: "preparing" };
    const judgement = await serviceOf(fixture, seen, preparing).judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: [SUPPLEMENT_ZERO],
    });
    const verdict = judgement.verdicts.get(SUPPLEMENT_ZERO);
    expect(verdict?.obtainable).toBe(false);
    if (verdict?.obtainable !== false) throw new Error("the verdict is not a refused one");
    expect(verdict.reason).toBe(ATTACHMENT_UNAVAILABLE_REASONS.notReady);
  });

  it("says the delivery is not this session's", async () => {
    const fixture = await publishedFixture("handoff-judge-ownership");
    const seen: Calls = { calls: [] };
    // The reader serves the owner, and nobody else. The judgement asks as somebody else.
    const judgement = await serviceOf(fixture, seen).judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OTHER_OWNER,
      attachment_ids: [SUPPLEMENT_ZERO],
    });
    const verdict = judgement.verdicts.get(SUPPLEMENT_ZERO);
    expect(verdict?.obtainable).toBe(false);
    if (verdict?.obtainable !== false) throw new Error("the verdict is not a refused one");
    expect(verdict.reason).toBe(ATTACHMENT_UNAVAILABLE_REASONS.ownershipMismatch);
  });

  it("says the package and the delivery disagree when the published receipt is gone", async () => {
    const fixture = await publishedFixture("handoff-judge-package-gone");
    const seen: Calls = { calls: [] };
    await rm(join(fixture.store.publishedDir, PACKAGE_ID), { recursive: true, force: true });
    const judgement = await serviceOf(fixture, seen).judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: [SUPPLEMENT_ZERO],
    });
    const verdict = judgement.verdicts.get(SUPPLEMENT_ZERO);
    expect(verdict?.obtainable).toBe(false);
    if (verdict?.obtainable !== false) throw new Error("the verdict is not a refused one");
    // The reason this path has always carried: a delivery whose published package is
    // not there is the delivery that cannot be served from the package it was
    // published as. The note says so with the words it has always used, and it does
    // not tell a creator which side of the package boundary it fell on.
    expect(verdict.reason).toBe(ATTACHMENT_UNAVAILABLE_REASONS.packageChanged);
  });

  it("does not tell an unauthorised caller which side of the package boundary it fell on", async () => {
    const fixture = await publishedFixture("handoff-judge-package-gone-other-owner");
    const seen: Calls = { calls: [] };
    await rm(join(fixture.store.publishedDir, PACKAGE_ID), { recursive: true, force: true });
    const judgement = await serviceOf(fixture, seen).judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OTHER_OWNER,
      attachment_ids: [SUPPLEMENT_ZERO],
    });
    const verdict = judgement.verdicts.get(SUPPLEMENT_ZERO);
    expect(verdict?.obtainable).toBe(false);
    if (verdict?.obtainable !== false) throw new Error("the verdict is not a refused one");
    // The package is gone and the caller is not the owner. The ownership answer is
    // the only answer: the note does not say that the package is missing, and it does
    // not say that the package changed.
    expect(verdict.reason).toBe(ATTACHMENT_UNAVAILABLE_REASONS.ownershipMismatch);
  });

  it("says the package and the delivery disagree", async () => {
    const fixture = await publishedFixture("handoff-judge-package-changed");
    const seen: Calls = { calls: [] };
    const manifest = fixture.delivery.manifest;
    if (manifest === null) throw new Error("the fixture has no manifest");
    const moved: Delivery = { ...fixture.delivery, manifest: { ...manifest, snapshot_id: "snap_other" } };
    const judgement = await serviceOf(fixture, seen, moved).judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: [SUPPLEMENT_ZERO],
    });
    const verdict = judgement.verdicts.get(SUPPLEMENT_ZERO);
    expect(verdict?.obtainable).toBe(false);
    if (verdict?.obtainable !== false) throw new Error("the verdict is not a refused one");
    expect(verdict.reason).toBe(ATTACHMENT_UNAVAILABLE_REASONS.packageChanged);
  });
});

/** The text of one section of the note. */
function sectionOf(markdown: string, title: string): string {
  const start = markdown.indexOf(`## ${title}`);
  if (start < 0) return "";
  const rest = markdown.slice(start + title.length + 3);
  const end = rest.indexOf("\n## ");
  return end < 0 ? rest : rest.slice(0, end);
}

describe("the note of a delivery whose attachments were judged", () => {
  async function noteOf(fixture: Fixture): Promise<{ readonly markdown: string; readonly handoff: ReturnType<typeof buildCreatorHandoff> }> {
    const seen: Calls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const noteReader = { read: readerOf(fixture.delivery, { calls: [] }) };
    const note = await readCreatorHandoffNote(noteReader, PROJECT, JOB_ID, OWNER, service);
    const judgement = await service.judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: fixture.delivery.manifest?.supplement_refs.map((row) => row.id) ?? [],
    });
    return { markdown: note.markdown, handoff: buildCreatorHandoff(fixture.delivery, judgement) };
  }

  it("lists the supplement the service says can be obtained, and points at the workbench button", async () => {
    const fixture = await publishedFixture("handoff-note-obtainable");
    const { markdown, handoff } = await noteOf(fixture);

    const supplement = handoff.attachments.find((entry) => entry.kind === "supplement");
    expect(supplement?.obtainable).toBe(true);
    expect(supplement?.ordinal).toBe(1);
    // The package records no role, so the note names no role either.
    expect(supplement?.role).toBeNull();

    expect(markdown).toContain("## 可取得的附件");
    expect(markdown).toContain(`- 附件 1（${SUPPLEMENT_ZERO} v1，${sha256Of(SUBTITLES)}）`);
    expect(markdown).toContain("在工作台「成片与导出」区点「附件 1」按钮取得");
    // The one that cannot be obtained is not in the obtainable section.
    const obtainable = sectionOf(markdown, "可取得的附件");
    expect(obtainable).toContain("附件 1");
    expect(obtainable).not.toContain("附件 2");
  });

  it("carries no reference, no path and no guessed role", async () => {
    const fixture = await publishedFixture("handoff-note-quiet");
    const seen: Calls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const note = await readCreatorHandoffNote(
      { read: readerOf(fixture.delivery, { calls: [] }) },
      PROJECT,
      JOB_ID,
      OWNER,
      service,
    );
    const judgement = await service.judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: [SUPPLEMENT_ZERO, SUPPLEMENT_ONE],
    });
    const obtained = judgement.verdicts.get(SUPPLEMENT_ZERO);
    if (obtained?.obtainable !== true) throw new Error("the verdict is not an obtainable one");

    // The fetch token of the attachment is not in the note: the button is.
    expect(note.markdown).not.toContain(obtained.ref);
    // Neither is the film's own download reference.
    expect(note.markdown).not.toContain(DOWNLOAD_REF);
    // Nor a path of the package the bytes live in.
    expect(note.markdown).not.toContain(fixture.root);
    // Nor a role the manifest does not record.
    expect(note.markdown).not.toMatch(/字幕|封面|音频|subtitle|cover|audio/iu);
  });

  it("lists the supplement that cannot be obtained under the withheld section, with its reason", async () => {
    const fixture = await publishedFixture("handoff-note-refused");
    const { markdown, handoff } = await noteOf(fixture);

    const refused = handoff.not_obtainable.find((entry) => entry.kind === "supplement" && entry.ordinal === 2);
    expect(refused?.obtainable).toBe(false);
    expect(refused?.withheld_reason).toBe(HANDOFF_WITHHELD_REASONS.typeNotOffered);
    // A refused supplement carries no fetch token and no role.
    expect(refused?.download_ref).toBeNull();
    expect(refused?.role).toBeNull();

    expect(markdown).toContain("## 未随本说明提供的补充文件");
    // The count is the package's own: two supplements, one of which is not obtainable.
    expect(markdown).toContain("交付包内有 2 份补充文件，其中 1 份当前不可取：");
    expect(markdown).toContain(`- 附件 2（${SUPPLEMENT_ONE} v1，${sha256Of(RIGHTS)}）`);
    expect(markdown).toContain("该文件类型不在 Host 提供范围内");
    // The note does not claim the file is nowhere to be found: it says why it is not
    // offered, which is a different statement.
    expect(markdown).not.toContain("Host 也没有单独提供下载");
  });

  it("keeps the number of the supplement that is offered when the first one is not", async () => {
    const fixture = await publishedFixture("handoff-note-forbidden-first", { forbiddenFirst: true });
    const { markdown, handoff } = await noteOf(fixture);

    // The first slot is of a type the Host does not serve; the second one is served.
    const offered = handoff.attachments.find((entry) => entry.kind === "supplement");
    expect(offered?.obtainable).toBe(true);
    expect(offered?.ordinal).toBe(2);
    // The note names it by the number the workbench's button carries, and the button
    // numbers the supplements the same way: the second one is 附件 2.
    expect(markdown).toContain("- 附件 2（");
    expect(markdown).toContain("在工作台「成片与导出」区点「附件 2」按钮取得");
    // The first slot is not renumbered into the second one.
    const obtainable = sectionOf(markdown, "可取得的附件");
    expect(obtainable).not.toContain("附件 1");
    expect(obtainable).toContain("附件 2");
    // And the one that is not offered says why.
    expect(markdown).toContain("- 附件 1（");
    expect(markdown).toContain("该文件类型不在 Host 提供范围内");
  });

  it("withholds a file that is beyond the bound, and says what the workbench says", async () => {
    const fixture = await publishedFixture("handoff-note-too-large", { huge: true });
    const { markdown, handoff } = await noteOf(fixture);

    const refused = handoff.not_obtainable.find((entry) => entry.kind === "supplement" && entry.ordinal === 1);
    expect(refused?.obtainable).toBe(false);
    expect(refused?.withheld_reason).toBe(HANDOFF_WITHHELD_REASONS.tooLarge);
    // The note does not offer it, and it does not point at a button that would refuse.
    expect(sectionOf(markdown, "可取得的附件")).not.toContain("附件 1");
    // The reason is the shared one: the workbench's button says these words too.
    expect(markdown).toContain(attachmentTooLargeText());
  });

  it("keeps the quality-control evidence out of the attachments", async () => {
    const fixture = await publishedFixture("handoff-note-evidence");
    const { markdown, handoff } = await noteOf(fixture);

    expect(handoff.attachments.every((entry) => entry.kind !== "qc_evidence")).toBe(true);
    expect(handoff.not_obtainable.filter((entry) => entry.kind === "qc_evidence")).toHaveLength(2);
    // The raw proofs of the checks are never offered as attachments: their references
    // are nowhere in the note.
    expect(markdown).not.toContain(packageRefId(DELIVERY_ID, PACKAGE_ROLES.ffprobe));
    expect(markdown).not.toContain(packageRefId(DELIVERY_ID, PACKAGE_ROLES.fullDecode));
  });

  it("keeps a delivery without supplements exactly as it was", async () => {
    const fixture = await publishedFixture("handoff-note-plain");
    const manifest = fixture.delivery.manifest;
    if (manifest === null) throw new Error("the fixture has no manifest");
    const plain = buildCreatorHandoff({ ...fixture.delivery, manifest: { ...manifest, supplement_refs: [] } });
    const note = renderCreatorHandoffNote(plain);

    expect(note).toContain("## 可取得的附件");
    expect(note).toContain("- 成片（");
    expect(note).not.toContain("- 附件");
    expect(note).not.toContain("未随本说明提供的补充文件");
  });

  it("tells the reasons apart, so that a creator knows which situation they are in", () => {
    const manifest = buildDeliveryManifest({
      delivery_id: DELIVERY_ID,
      project_id: PROJECT,
      snapshot_id: "snap_media_01",
      source_digest: "a".repeat(64),
      render_spec: renderSpec(),
      render_config_digest: "c".repeat(64),
      attempt: 1,
      media_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.media), version: 1, sha256: "d".repeat(64) },
      ffprobe_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.ffprobe), version: 1, sha256: "e".repeat(64) },
      full_decode_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.fullDecode), version: 1, sha256: "f".repeat(64) },
      supplement_refs: [
        { id: SUPPLEMENT_ZERO, version: 1, sha256: "1".repeat(64) },
        { id: SUPPLEMENT_ONE, version: 1, sha256: "2".repeat(64) },
      ],
      qc: [],
      published_at: "2026-11-09T10:00:00.000Z",
      download_ref: DOWNLOAD_REF,
    });
    const delivery: Delivery = {
      project_id: PROJECT,
      snapshot_id: "snap_media_01",
      job_id: JOB_ID,
      state: "ready",
      artifact_ref: manifest?.media_ref ?? null,
      qc: "passed",
      download_ref: DOWNLOAD_REF,
      manifest,
    };
    const judgement: DeliveryAttachmentJudgement = {
      manifest,
      verdicts: new Map([
        [SUPPLEMENT_ZERO, { obtainable: false, attachment_id: SUPPLEMENT_ZERO, reason: ATTACHMENT_UNAVAILABLE_REASONS.notReady }],
        [SUPPLEMENT_ONE, { obtainable: false, attachment_id: SUPPLEMENT_ONE, reason: ATTACHMENT_UNAVAILABLE_REASONS.ownershipMismatch }],
      ]),
    };
    const note = renderCreatorHandoffNote(buildCreatorHandoff(delivery, judgement));

    expect(note).toContain("交付当前不是就绪的交付，无法取得。");
    expect(note).toContain("该交付不属于当前会话，无法取得。");
    // Neither of them is the "the type is not served" one.
    expect(note).not.toContain("该文件类型不在 Host 提供范围内");
  });

  it("says the package and the delivery disagree, in the words it has always used", () => {
    const manifest = buildDeliveryManifest({
      delivery_id: DELIVERY_ID,
      project_id: PROJECT,
      snapshot_id: "snap_media_01",
      source_digest: "a".repeat(64),
      render_spec: renderSpec(),
      render_config_digest: "c".repeat(64),
      attempt: 1,
      media_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.media), version: 1, sha256: "d".repeat(64) },
      ffprobe_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.ffprobe), version: 1, sha256: "e".repeat(64) },
      full_decode_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.fullDecode), version: 1, sha256: "f".repeat(64) },
      supplement_refs: [{ id: SUPPLEMENT_ZERO, version: 1, sha256: "1".repeat(64) }],
      qc: [],
      published_at: "2026-11-09T10:00:00.000Z",
      download_ref: DOWNLOAD_REF,
    });
    const delivery: Delivery = {
      project_id: PROJECT,
      snapshot_id: "snap_media_01",
      job_id: JOB_ID,
      state: "ready",
      artifact_ref: manifest?.media_ref ?? null,
      qc: "passed",
      download_ref: DOWNLOAD_REF,
      manifest,
    };
    // The reason a delivery whose published package is not there carries: the same
    // one it carried before, said with the words the note has always used for it.
    const judgement: DeliveryAttachmentJudgement = {
      manifest,
      verdicts: new Map([
        [SUPPLEMENT_ZERO, { obtainable: false, attachment_id: SUPPLEMENT_ZERO, reason: ATTACHMENT_UNAVAILABLE_REASONS.packageChanged }],
      ]),
    };
    const note = renderCreatorHandoffNote(buildCreatorHandoff(delivery, judgement));

    expect(note).toContain("交付包与交付清单已不一致。");
    expect(note).not.toContain("已发布的交付包当前不可用。");
  });

  it("refuses a judgement that was made against another manifest", () => {
    const manifest = buildDeliveryManifest({
      delivery_id: DELIVERY_ID,
      project_id: PROJECT,
      snapshot_id: "snap_media_01",
      source_digest: "a".repeat(64),
      render_spec: renderSpec(),
      render_config_digest: "c".repeat(64),
      attempt: 1,
      media_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.media), version: 1, sha256: "d".repeat(64) },
      ffprobe_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.ffprobe), version: 1, sha256: "e".repeat(64) },
      full_decode_ref: { id: packageRefId(DELIVERY_ID, PACKAGE_ROLES.fullDecode), version: 1, sha256: "f".repeat(64) },
      supplement_refs: [{ id: SUPPLEMENT_ZERO, version: 1, sha256: "1".repeat(64) }],
      qc: [],
      published_at: "2026-11-09T10:00:00.000Z",
      download_ref: DOWNLOAD_REF,
    });
    const delivery: Delivery = {
      project_id: PROJECT,
      snapshot_id: "snap_media_01",
      job_id: JOB_ID,
      state: "ready",
      artifact_ref: manifest?.media_ref ?? null,
      qc: "passed",
      download_ref: DOWNLOAD_REF,
      manifest,
    };
    // The judgement is about a delivery that has moved on.
    const judgement: DeliveryAttachmentJudgement = {
      manifest: { ...manifest, snapshot_id: "snap_other" },
      verdicts: new Map([
        [SUPPLEMENT_ZERO, {
          obtainable: true,
          attachment_id: SUPPLEMENT_ZERO,
          ref: "att_whatever",
          name: "supplement_0.vtt",
          content_type: "text/vtt",
          bytes: 1,
          sha256: "1".repeat(64),
        }],
      ]),
    };
    const handoff = buildCreatorHandoff(delivery, judgement);

    expect(handoff.attachments.filter((entry) => entry.kind === "supplement")).toEqual([]);
    const supplement = handoff.not_obtainable.find((entry) => entry.kind === "supplement");
    expect(supplement?.obtainable).toBe(false);
    expect(supplement?.withheld_reason).toBe(HANDOFF_WITHHELD_REASONS.packageChanged);
  });

  it("asks the judge once, for the whole delivery, in this session", async () => {
    const fixture = await publishedFixture("handoff-note-one-judgement");
    const asked: Array<{ project_id: string; job_id: string; principal_id: string; attachment_ids: readonly string[] }> = [];
    const service = serviceOf(fixture, { calls: [] });
    const judge = {
      judge: async (input: { project_id: string; job_id: string; principal_id: string; attachment_ids: readonly string[] }) => {
        asked.push(input);
        return service.judge(input);
      },
    };
    await readCreatorHandoffNote(
      { read: readerOf(fixture.delivery, { calls: [] }) },
      PROJECT,
      JOB_ID,
      OWNER,
      judge,
    );

    expect(asked).toHaveLength(1);
    expect(asked[0]?.project_id).toBe(PROJECT);
    expect(asked[0]?.job_id).toBe(JOB_ID);
    expect(asked[0]?.principal_id).toBe(OWNER);
    expect(asked[0]?.attachment_ids).toEqual([SUPPLEMENT_ZERO, SUPPLEMENT_ONE]);
  });

  it("offers no supplement when the judge cannot answer", async () => {
    const fixture = await publishedFixture("handoff-note-judge-fails");
    const note = await readCreatorHandoffNote(
      { read: readerOf(fixture.delivery, { calls: [] }) },
      PROJECT,
      JOB_ID,
      OWNER,
      { judge: async () => { throw new Error("the judge is down"); } },
    );

    // The supplement is not offered, and the note says that it was never judged rather
    // than pretending that a reason is known.
    expect(sectionOf(note.markdown, "可取得的附件")).not.toContain("附件 1");
    expect(note.markdown).toContain("## 未随本说明提供的补充文件");
    expect(note.markdown).toContain("本说明未核验它当前是否可取。");
  });
});
