import { cp, open, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Delivery } from "../../../src/contracts/agent-driven-types.js";
import { ProductError } from "../../../src/host/creative/trusted-context.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import { PublishedPackageStore, type PackageReceipt } from "../../../src/host/delivery/published-package-store.js";
import { buildDeliveryManifest } from "../../../src/host/delivery/manifest.js";
import { openDeliveryMedia, openVerifiedPackageFile, type PackageFileAnchor } from "../../../src/host/delivery/download.js";
import {
  ATTACHMENT_UNAVAILABLE_REASONS,
  DeliveryAttachmentService,
  DeliveryAuthorisationUnavailable,
  decodeAttachmentRef,
  encodeAttachmentRef,
  type DeliveryAuthorisation,
} from "../../../src/host/delivery/delivery-attachment.js";
import {
  PACKAGE_FILES,
  PACKAGE_ROLES,
  packageRefId,
  supplementFileName,
} from "../../../src/host/delivery/package-layout.js";
import { CreatedRenderProcessor } from "../../../src/host/agent-driven/created-render-processor.js";
import { removeDirectory, renderSpec, sha256Of, temporaryDirectory } from "./support.js";

/**
 * The attachments of a published delivery.
 *
 * The fixture is a package of the real published shape: the same names, the same
 * reference ids, the same supplement naming the render snapshot produces. Nothing is
 * rendered and no service is started — the store and the delivery record are the real
 * ones, and the delivery reader is a stand-in that behaves the way the production
 * reader behaves about ownership and the ready state.
 *
 * The browser acceptance is `NOT_RUN`.
 */

const dirs: string[] = [];
const PROJECT = "proj_media_01";
const OTHER_PROJECT = "proj_media_02";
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
  readonly objectDir: string;
  readonly delivery: Delivery;
  readonly manifest: Delivery["manifest"];
}

/** A published package with the real shape and one file of a forbidden type. */
async function publishedFixture(label: string, options: {
  readonly forbidden?: boolean;
  /** The first supplement is beyond the bound the workbench's own button reads. */
  readonly huge?: boolean;
  /** The store is made by the caller, so that it can be a store with a seam in it. */
  readonly store?: (root: string) => PublishedPackageStore;
} = {}): Promise<Fixture> {
  const root = await directory(label);
  const store = options.store?.(root) ?? new PublishedPackageStore({ root });
  const staging = await store.createStaging("attempt1", "00000000-0000-4000-8000-000000000003");

  const mediaPath = join(staging, PACKAGE_FILES.media);
  await writeFile(mediaPath, MEDIA, "utf8");
  const probePath = join(staging, PACKAGE_FILES.ffprobe);
  await writeFile(probePath, "{}", "utf8");
  const decodePath = join(staging, PACKAGE_FILES.fullDecode);
  await writeFile(decodePath, "", "utf8");

  // The names the render snapshot produces for the n-th supplement.
  const subtitleName = supplementFileName(0, ".vtt");
  const subtitlePath = join(staging, subtitleName);
  if (options.huge === true) {
    // A sparse file of the size that is one byte beyond the bound. The bytes are
    // zeros, so the digest is the digest of that many zeros.
    const handle = await open(subtitlePath, "w");
    await handle.truncate(HUGE_BYTES);
    await handle.close();
  } else {
    await writeFile(subtitlePath, SUBTITLES, "utf8");
  }
  const rightsName = options.forbidden === true ? supplementFileName(1, ".zip") : supplementFileName(1, ".txt");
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
  return { store, root, objectDir: join(root, "objects", outcome.object_id), delivery, manifest };
}

/** What the reader was asked, so that the test can see what the service proved. */
interface ReaderCalls {
  readonly calls: Array<{ project_id: string; job_id: string; principal_id: string }>;
}

/**
 * The identity of the Job receipt the fixture's authorisation is made from.
 *
 * The production reader hands this over with the projection: it is the digest of the
 * persistent Job receipt, so that the re-proof before the bytes are released can be
 * bound to the very receipt the first authorisation read.
 */
const JOB_RECEIPT_DIGEST = "j".repeat(64);

/**
 * The reader of a delivery, with the internal facts its read proved.
 *
 * It behaves the way the production reader behaves about ownership and the ready
 * state, and it hands over the receipt of the package the delivery was published as
 * — the very receipt the production reader verified when it read the Job receipt, and
 * the very object that receipt named.
 */
function authorisationOf(fixture: Fixture, seen: ReaderCalls, delivery: Delivery = fixture.delivery, owner: string = OWNER) {
  return async (project_id: string, job_id: string, principal_id: string): Promise<DeliveryAuthorisation> => {
    seen.calls.push({ project_id, job_id, principal_id });
    if (project_id !== delivery.project_id) throw new ProductError("NOT_FOUND", "No such Job");
    if (principal_id !== owner) throw new ProductError("NOT_FOUND", "No such Job");
    if (job_id !== delivery.job_id) throw new ProductError("NOT_FOUND", "No such Job");
    const receipt = await fixture.store.readReceipt(PACKAGE_ID);
    if (receipt === null) throw new DeliveryAuthorisationUnavailable("The published package is gone");
    return { delivery, receipt, job_receipt_digest: JOB_RECEIPT_DIGEST };
  };
}

function serviceOf(fixture: Fixture, seen: ReaderCalls, delivery: Delivery = fixture.delivery, owner: string = OWNER): DeliveryAttachmentService {
  return new DeliveryAttachmentService({
    packages: fixture.store,
    readAuthorisation: authorisationOf(fixture, seen, delivery, owner),
  });
}

/**
 * A store with a seam in it: the receipt can be replaced at a chosen read, which is
 * the window between the first authorisation and the open.
 *
 * The open reads the receipt twice: once to authorise the delivery, and once more to
 * agree with that authorisation before the file is located. The second read is the
 * window, so the swap is armed for it.
 */
class SwappingStore extends PublishedPackageStore {
  swap: (() => Promise<void>) | null = null;
  /** The read, counted from the moment the swap is armed, that the swap happens at. */
  swapAt = 0;
  #reads = 0;

  /** Arm the swap for the read that is numbered `at`, counting from now. */
  arm(swap: () => Promise<void>, at: number): void {
    this.swap = swap;
    this.swapAt = at;
    this.#reads = 0;
  }

  override async readReceipt(packageId: string): Promise<PackageReceipt | null> {
    this.#reads += 1;
    const swap = this.swap;
    if (swap !== null && this.#reads === this.swapAt) {
      this.swap = null;
      await swap();
    }
    return await super.readReceipt(packageId);
  }
}

/**
 * Replace the published receipt with another one for the same package key.
 *
 * The other one is self-consistent: the supplement's bytes change and its digest
 * changes with them, and the manifest names the new digest. So the package verifies
 * under its new receipt, and only the identity the first authorisation proved tells
 * the two apart.
 */
async function swapReceipt(store: PublishedPackageStore, objectDir: string): Promise<void> {
  const receipt = JSON.parse(await readFile(store.receiptPath(PACKAGE_ID), "utf8")) as PackageReceipt;
  const body = "1\n00:00:00,000 --> 00:00:02,000\nworld\n";
  await writeFile(join(objectDir, supplementFileName(0, ".vtt")), body, "utf8");
  const digest = sha256Of(body);
  const files = receipt.files.map((file) => file.id === SUPPLEMENT_ZERO
    ? { ...file, sha256: digest, bytes: Buffer.byteLength(body) }
    : file);
  const manifest = {
    ...receipt.manifest,
    snapshot_id: "snap_other",
    supplement_refs: receipt.manifest.supplement_refs.map((ref) => ref.id === SUPPLEMENT_ZERO
      ? { ...ref, sha256: digest }
      : ref),
  };
  const swapped = { ...receipt, snapshot_id: manifest.snapshot_id, manifest, files };
  await writeFile(store.receiptPath(PACKAGE_ID), `${JSON.stringify(swapped, null, 2)}\n`, "utf8");
}

/**
 * A store that counts how often a package is verified as a whole.
 *
 * The verification hashes every file of the package against its receipt. The reader
 * that authorised the delivery has already done that, so an open that verifies the
 * package again hashes it a second time for nothing.
 */
class CountingStore extends PublishedPackageStore {
  verifications = 0;

  override async verifyPackage(
    packageId: string,
    options: { readonly except_ref_id?: string } = {},
  ): Promise<PackageReceipt | null> {
    this.verifications += 1;
    return await super.verifyPackage(packageId, options);
  }
}

/**
 * Replace the published receipt with one that names another object.
 *
 * Nothing else changes: the same files, the same digests, the same manifest. The
 * other object holds the very same bytes, so every digest still matches and the
 * package is still a good package — the only thing that is different is which object
 * the receipt points at.
 */
async function swapObject(store: PublishedPackageStore, objectId: string): Promise<void> {
  const receipt = JSON.parse(await readFile(store.receiptPath(PACKAGE_ID), "utf8")) as PackageReceipt;
  const swapped = { ...receipt, object_id: objectId };
  await writeFile(store.receiptPath(PACKAGE_ID), `${JSON.stringify(swapped, null, 2)}\n`, "utf8");
}

/**
 * Copy an object of the store, so that there is a second set of files that holds the
 * very same bytes under another name.
 */
async function copyObject(from: string, to: string): Promise<void> {
  await cp(from, to, { recursive: true });
}

/**
 * A store that counts how often the published index is read by a download reference.
 *
 * The index is a second way of finding a package, and the attachment chain is not
 * allowed to use it: the object the bytes come from has to be the object the
 * authorisation proved, and the index cannot say which object that is.
 */
class CountingLookupStore extends PublishedPackageStore {
  lookups = 0;

  override async resolveDownloadRef(
    downloadRef: string,
    projectId: string,
  ): Promise<{ package_id: string; receipt: PackageReceipt } | null> {
    this.lookups += 1;
    return await super.resolveDownloadRef(downloadRef, projectId);
  }
}

/** How many descriptors this process holds open. `-1` where the platform does not say. */
async function openDescriptors(): Promise<number> {
  try {
    return (await readdir("/proc/self/fd")).length;
  } catch {
    return -1;
  }
}

describe("the reference of an attachment", () => {
  it("reads back the Job and the attachment it names", () => {
    const reference = encodeAttachmentRef("job_01", "d_01_sup0");
    expect(reference.startsWith("att_")).toBe(true);
    expect(decodeAttachmentRef(reference)).toEqual({ job_id: "job_01", attachment_id: "d_01_sup0" });
  });

  it("is in its own namespace and stays inside the Gateway's 200 characters", () => {
    const long = "a".repeat(64);
    const reference = encodeAttachmentRef(long, long);
    expect(reference.length).toBeLessThanOrEqual(200);
    expect(reference.startsWith("att_")).toBe(true);
    expect(reference.startsWith("dl_")).toBe(false);
    expect(decodeAttachmentRef(reference)).toEqual({ job_id: long, attachment_id: long });
  });

  it("never reads one pair of identifiers as another pair", () => {
    const first = encodeAttachmentRef("ab", "c");
    const second = encodeAttachmentRef("a", "bc");
    expect(first).not.toBe(second);
    expect(decodeAttachmentRef(first)).toEqual({ job_id: "ab", attachment_id: "c" });
    expect(decodeAttachmentRef(second)).toEqual({ job_id: "a", attachment_id: "bc" });
  });

  it("refuses identifiers that are not shaped like identifiers", () => {
    expect(() => encodeAttachmentRef("", "sup0")).toThrow("ATTACHMENT_REF_REJECTED");
    expect(() => encodeAttachmentRef("job/01", "sup0")).toThrow("ATTACHMENT_REF_REJECTED");
    expect(() => encodeAttachmentRef("job_01", "a".repeat(65))).toThrow("ATTACHMENT_REF_REJECTED");
    expect(() => encodeAttachmentRef("job_01", "../secret")).toThrow("ATTACHMENT_REF_REJECTED");
  });

  it("refuses a reference that is not ours or that is not canonical", () => {
    for (const reference of [
      "",
      "dl_0123456789abcdef0123456789abcdef",
      "att_",
      "att_not+base64url",
      "att_YWJj",
      `att_${Buffer.from("job_01 sup0", "utf8").toString("base64url")}=`,
    ]) {
      expect(decodeAttachmentRef(reference)).toBeNull();
    }
  });
});

describe("describing an attachment", () => {
  it("describes a supplement from the verified package and from nothing else", async () => {
    const fixture = await publishedFixture("attachment-describe");
    const seen: ReaderCalls = { calls: [] };
    const descriptor = await serviceOf(fixture, seen).describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );

    expect(descriptor.format).toBe("narralens.delivery-attachment-descriptor@1");
    expect(descriptor.project_id).toBe(PROJECT);
    expect(descriptor.job_id).toBe(JOB_ID);
    expect(descriptor.attachment_id).toBe(SUPPLEMENT_ZERO);
    expect(descriptor.name).toBe(supplementFileName(0, ".vtt"));
    expect(descriptor.content_type).toBe("text/vtt");
    expect(descriptor.bytes).toBe(Buffer.byteLength(SUBTITLES));
    expect(descriptor.sha256).toBe(sha256Of(SUBTITLES));
    expect(descriptor.delivery_id).toBe(DELIVERY_ID);
    expect(descriptor.snapshot_id).toBe("snap_media_01");
    // The package records no role, so there is none. A `.vtt` is not a cover.
    expect(descriptor.role).toBeNull();
    // The reference names the Job and the attachment, and nothing else.
    expect(decodeAttachmentRef(descriptor.ref)).toEqual({ job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO });
    expect(descriptor.ref.length).toBeLessThanOrEqual(200);
    // No path and no address crossed over: the name is a plain file name and the
    // reference is an identifier.
    expect(Object.values(descriptor).join(" ")).not.toContain(fixture.objectDir);
    expect(descriptor.name.includes("/")).toBe(false);
    expect(descriptor.name.includes("\\")).toBe(false);
  });

  it("proves the project and the owner through the production reader", async () => {
    const fixture = await publishedFixture("attachment-reader");
    const seen: ReaderCalls = { calls: [] };
    await serviceOf(fixture, seen).describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    expect(seen.calls).toEqual([{ project_id: PROJECT, job_id: JOB_ID, principal_id: OWNER }]);
  });

  it("refuses another project's Job", async () => {
    const fixture = await publishedFixture("attachment-other-project");
    const seen: ReaderCalls = { calls: [] };
    await expect(
      serviceOf(fixture, seen).describe({ project_id: OTHER_PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO }, OWNER),
    ).rejects.toThrow("No such Job");
  });

  it("refuses another owner's Job", async () => {
    const fixture = await publishedFixture("attachment-other-owner");
    const seen: ReaderCalls = { calls: [] };
    await expect(
      serviceOf(fixture, seen).describe({ project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO }, OTHER_OWNER),
    ).rejects.toThrow("No such Job");
  });

  it("refuses a delivery that is not ready", async () => {
    const fixture = await publishedFixture("attachment-not-ready");
    const seen: ReaderCalls = { calls: [] };
    const notReady: Delivery = { ...fixture.delivery, state: "preparing" };
    const service = new DeliveryAttachmentService({
      packages: fixture.store,
      readAuthorisation: authorisationOf(fixture, seen, notReady),
    });
    await expect(
      service.describe({ project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO }, OWNER),
    ).rejects.toThrow("not ready");
  });

  it("refuses an id the manifest does not name", async () => {
    const fixture = await publishedFixture("attachment-fake-ref");
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    for (const attachment_id of ["sup0", `${DELIVERY_ID}_sup9`, "not_an_attachment", "supplement_0.vtt"]) {
      await expect(
        service.describe({ project_id: PROJECT, job_id: JOB_ID, attachment_id }, OWNER),
      ).rejects.toThrow("No such attachment");
    }
  });

  it("refuses the film's own registered evidence", async () => {
    const fixture = await publishedFixture("attachment-qc-evidence");
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const manifest = fixture.delivery.manifest;
    if (manifest === null) throw new Error("the fixture has no manifest");
    for (const evidence_id of [manifest.media_ref.id, manifest.ffprobe_ref.id, manifest.full_decode_ref.id]) {
      await expect(
        service.describe({ project_id: PROJECT, job_id: JOB_ID, attachment_id: evidence_id }, OWNER),
      ).rejects.toThrow("No such attachment");
    }
  });

  it("refuses a file whose type is not one of the offered ones", async () => {
    const fixture = await publishedFixture("attachment-forbidden-type", { forbidden: true });
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    await expect(
      service.describe({ project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ONE }, OWNER),
    ).rejects.toThrow("not offered");
    // The one that is offered is still offered.
    await expect(
      service.describe({ project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO }, OWNER),
    ).resolves.toMatchObject({ content_type: "text/vtt" });
  });
});

describe("opening the bytes of an attachment", () => {
  it("serves the bytes the package holds", async () => {
    const fixture = await publishedFixture("attachment-open");
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    const media = await service.open(PROJECT, descriptor.ref, OWNER);
    expect(media).not.toBeNull();
    try {
      expect(media?.content_type).toBe("text/vtt");
      expect(media?.bytes).toBe(Buffer.byteLength(SUBTITLES));
      expect(media?.sha256).toBe(sha256Of(SUBTITLES));
      expect(media?.etag).toBe(`"${sha256Of(SUBTITLES)}"`);
      const bytes = await media!.read({ offset: 0, length: media!.bytes });
      expect(Buffer.from(bytes).toString("utf8")).toBe(SUBTITLES);
    } finally {
      await media?.close();
    }
  });

  it("refuses bytes that were changed after the package was published", async () => {
    const fixture = await publishedFixture("attachment-tampered");
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    // The same number of bytes, different bytes: a size check alone would pass it.
    await writeFile(join(fixture.objectDir, supplementFileName(0, ".vtt")), "1\n00:00:00,000 --> 00:00:02,000\nworld\n", "utf8");

    expect(await service.open(PROJECT, descriptor.ref, OWNER)).toBeNull();
  });

  it("refuses with the error this path always answered with when the package is gone", async () => {
    const fixture = await publishedFixture("attachment-package-gone");
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    // The published receipt is not there: there is nothing to authorise against.
    await rm(join(fixture.store.publishedDir, PACKAGE_ID), { recursive: true, force: true });

    // The error is the one this path has always answered with: the production
    // reader's REVISION_CONFLICT, in the reader's own wording.
    const failure = await service
      .open(PROJECT, descriptor.ref, OWNER)
      .then(() => null, (error: unknown) => error);
    expect(failure).toBeInstanceOf(ProductError);
    expect((failure as ProductError).code).toBe("REVISION_CONFLICT");
    expect((failure as ProductError).message).toBe("Delivery bytes or binding changed");
  });

  it("refuses with the same error when the published receipt cannot be parsed", async () => {
    const fixture = await publishedFixture("attachment-package-unreadable");
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    // A receipt that is there but cannot be read. The store cannot say what package
    // it belongs to, so it reports a missing receipt — and the caller is told
    // exactly what it is told for a missing one.
    await writeFile(fixture.store.receiptPath(PACKAGE_ID), "{ this is not a receipt", "utf8");

    const failure = await service
      .open(PROJECT, descriptor.ref, OWNER)
      .then(() => null, (error: unknown) => error);
    expect(failure).toBeInstanceOf(ProductError);
    expect((failure as ProductError).code).toBe("REVISION_CONFLICT");
    expect((failure as ProductError).message).toBe("Delivery bytes or binding changed");
  });

  it("does not tell an unauthorised caller which side of the package boundary it fell on", async () => {
    const fixture = await publishedFixture("attachment-package-gone-other-owner");
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    // The published receipt is gone AND the caller is not the owner. The owner is
    // proved first, so the caller is told the one ownership answer and nothing about
    // the package.
    await rm(join(fixture.store.publishedDir, PACKAGE_ID), { recursive: true, force: true });

    const failure = await service
      .open(PROJECT, encodeAttachmentRef(JOB_ID, SUPPLEMENT_ZERO), OTHER_OWNER)
      .then(() => null, (error: unknown) => error);
    expect(failure).toBeInstanceOf(ProductError);
    expect((failure as ProductError).code).toBe("NOT_FOUND");
  });

  it("refuses when the delivery's manifest is not the package's manifest", async () => {
    const fixture = await publishedFixture("attachment-manifest-mismatch");
    const seen: ReaderCalls = { calls: [] };
    const manifest = fixture.delivery.manifest;
    if (manifest === null) throw new Error("the fixture has no manifest");
    // The delivery claims another snapshot. The package is the one the download
    // reference names, and the two have to agree.
    const other: Delivery = {
      ...fixture.delivery,
      manifest: { ...manifest, snapshot_id: "snap_other" },
    };
    const service = new DeliveryAttachmentService({
      packages: fixture.store,
      readAuthorisation: authorisationOf(fixture, seen, other),
    });

    await expect(
      service.describe({ project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO }, OWNER),
    ).rejects.toThrow("changed while it was read");
  });

  it("refuses a reference that names no attachment", async () => {
    const fixture = await publishedFixture("attachment-fake-reference");
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    expect(await service.open(PROJECT, "att_YWJj", OWNER)).toBeNull();
    expect(await service.open(PROJECT, "not-a-reference", OWNER)).toBeNull();
    // A reference that is ours but names an attachment the manifest does not name.
    const foreign = encodeAttachmentRef(JOB_ID, `${DELIVERY_ID}_sup9`);
    await expect(service.open(PROJECT, foreign, OWNER)).rejects.toThrow("No such attachment");
  });
});

/**
 * The production reader, over the real published package.
 *
 * The Job row really carries the receipt of the published package — the same shape the
 * render writes — and the reader really verifies the whole package, compares the
 * object it names with the Job receipt's, and reads the Job row a second time before
 * it answers. Only the surrounding Host is a stand-in; the authority is not.
 *
 * `onRead` is called with the number of the authorisation read that is about to
 * happen: the first is a description, the second is the one the open starts with, and
 * the third is the re-proof before the bytes are released.
 */
function productionReaderOf(
  fixture: Fixture,
  jobReceipt: { value: unknown },
  onRead?: (read: number) => void,
) {
  let authorisations = 0;
  const db = {
    prepare: (sql: string) => ({
      get: () => {
        if (!sql.includes("state,provider_receipt_json")) {
          authorisations += 1;
          onRead?.(authorisations);
        }
        const receiptJson = JSON.stringify(jobReceipt.value);
        return sql.includes("state,provider_receipt_json")
          ? { state: "succeeded", provider_receipt_json: receiptJson }
          : { provider_receipt_json: receiptJson };
      },
    }),
  };
  const task = {
    job_id: JOB_ID,
    principal_id: OWNER,
    request: {
      project_id: PROJECT,
      kind: "render_snapshot",
      snapshot_id: "snap_media_01",
      source_digest: "a".repeat(64),
      render_spec: renderSpec(),
    },
  };
  const options = {
    host: {
      revisions: {
        databasePath: ":memory:",
        activeCommit: () => ({ transaction_id: "commit-1" }),
        readJob: () => ({ state: "succeeded" }),
        compose: (work: (db: unknown) => unknown) => work(db),
      },
    },
    tasks: { read: () => task },
    authority: { assertOwner: () => undefined },
    packageRoot: fixture.root,
    width: 1280,
    height: 720,
    settlement: {},
    reconcilePollMs: 0,
  };
  return {
    processor: new CreatedRenderProcessor(
      options as unknown as ConstructorParameters<typeof CreatedRenderProcessor>[0],
    ),
    authorisations: () => authorisations,
  };
}

/** The Job receipt the render really writes for a published package. */
function jobReceiptOf(fixture: Fixture): {
  kind: string;
  package_id: string;
  object_id: string;
  manifest: unknown;
  published_at?: string;
} {
  const manifest = fixture.delivery.manifest;
  if (manifest === null) throw new Error("the fixture has no manifest");
  return {
    kind: "local.snapshot-delivery@1",
    package_id: PACKAGE_ID,
    object_id: basename(fixture.objectDir),
    manifest,
  };
}

/** The attachment service wired the way the application wires it. */
function productionServiceOf(processor: CreatedRenderProcessor): DeliveryAttachmentService {
  return new DeliveryAttachmentService({
    packages: processor.packages,
    readAuthorisation: (project_id, job_id, principal_id) => processor.readAuthorised(project_id, job_id, principal_id),
  });
}

describe("the production reader hands its verified facts to the attachment chain", () => {
  it("hands over the package, the object, the manifest and the entries of the Job receipt it verified", async () => {
    const fixture = await publishedFixture("attachment-production-facts");
    const jobReceipt = jobReceiptOf(fixture);
    const { processor } = productionReaderOf(fixture, { value: jobReceipt });

    const authorisation = await processor.readAuthorised(PROJECT, JOB_ID, OWNER);

    // The internal facts of the very read that verified the Job receipt: the package,
    // the object that receipt authorised, its manifest and its file table.
    expect(authorisation.receipt?.package_id).toBe(jobReceipt.package_id);
    expect(authorisation.receipt?.object_id).toBe(jobReceipt.object_id);
    expect(canonicalDigest(authorisation.receipt?.manifest)).toBe(canonicalDigest(authorisation.delivery.manifest));
    expect(authorisation.receipt?.files.find((file) => file.id === SUPPLEMENT_ZERO)?.sha256).toBe(sha256Of(SUBTITLES));
    // The identity of the Job receipt the read was made from.
    expect(authorisation.job_receipt_digest).toBe(canonicalDigest(jobReceipt));
    // And the public projection is the public Delivery, unchanged: it names the
    // manifest and the download reference, and it says nothing about the object.
    expect(authorisation.delivery.state).toBe("ready");
    expect(Object.keys(authorisation.delivery).sort()).toEqual([
      "artifact_ref", "download_ref", "job_id", "manifest", "project_id", "qc", "snapshot_id", "state",
    ]);
    expect(JSON.stringify(authorisation.delivery)).not.toContain(jobReceipt.object_id);
  });

  it("opens the attachment from the object the Job receipt authorised", async () => {
    const fixture = await publishedFixture("attachment-production-open");
    const jobReceipt = jobReceiptOf(fixture);
    const { processor } = productionReaderOf(fixture, { value: jobReceipt });
    const service = productionServiceOf(processor);

    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    expect(descriptor.sha256).toBe(sha256Of(SUBTITLES));
    const media = await service.open(PROJECT, descriptor.ref, OWNER);
    expect(media).not.toBeNull();
    try {
      expect(Buffer.from(await media!.read({ offset: 0, length: media!.bytes })).toString("utf8")).toBe(SUBTITLES);
    } finally {
      await media?.close();
    }
  });

  it("refuses with the error this path always answered with when the published receipt is not there", async () => {
    const fixture = await publishedFixture("attachment-production-receipt-gone");
    const jobReceipt = jobReceiptOf(fixture);
    const { processor } = productionReaderOf(fixture, { value: jobReceipt });
    const service = productionServiceOf(processor);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    // The published receipt is gone: the real reader cannot verify the package the
    // Job receipt names, so there is no authorisation to hand over at all.
    await rm(join(fixture.store.publishedDir, PACKAGE_ID), { force: true });

    // The public delivery read is the one it has always been.
    await expect(processor.read(PROJECT, JOB_ID, OWNER)).rejects.toThrow("Delivery bytes or binding changed");

    // And the attachment interface answers with that same error, and with no other.
    const failure = await service
      .open(PROJECT, descriptor.ref, OWNER)
      .then(() => null, (error: unknown) => error);
    expect(failure).toBeInstanceOf(ProductError);
    expect((failure as ProductError).code).toBe("REVISION_CONFLICT");
    expect((failure as ProductError).message).toBe("Delivery bytes or binding changed");
  });

  it("refuses when the published receipt names another object than the Job receipt", async () => {
    const fixture = await publishedFixture("attachment-production-object");
    const jobReceipt = jobReceiptOf(fixture);
    const { processor } = productionReaderOf(fixture, { value: jobReceipt });
    const service = productionServiceOf(processor);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    // A second object of the store that holds the very same bytes: the package is
    // still a good package under the receipt that names it, and only the object the
    // Job receipt authorised tells the two apart.
    const otherId = "obj_other_0000000000000000000000000000";
    const other = join(dirname(fixture.objectDir), otherId);
    await cp(fixture.objectDir, other, { recursive: true });
    const receipt = await fixture.store.readReceipt(PACKAGE_ID);
    expect(receipt).not.toBeNull();
    await writeFile(fixture.store.receiptPath(PACKAGE_ID), JSON.stringify({ ...receipt!, object_id: otherId }), "utf8");
    expect(await fixture.store.verifyPackage(PACKAGE_ID)).not.toBeNull();

    // The production reader refuses it: the object it verified is not the object the
    // Job receipt authorised, so nothing is served at all.
    const failure = await service
      .open(PROJECT, descriptor.ref, OWNER)
      .then(() => null, (error: unknown) => error);
    expect(failure).toBeInstanceOf(ProductError);
    expect((failure as ProductError).code).toBe("REVISION_CONFLICT");
    expect((failure as ProductError).message).toBe("Delivery bytes or binding changed");
  });

  it("refuses when the Job receipt is not the receipt the open was authorised by", async () => {
    const fixture = await publishedFixture("attachment-production-job-receipt");
    const holder = { value: jobReceiptOf(fixture) };
    // The third authorisation read is the re-proof before the bytes are released.
    const { processor } = productionReaderOf(fixture, holder, (read) => {
      if (read === 3) holder.value = { ...holder.value, published_at: "2026-12-08T00:00:00.000Z" };
    });
    const service = productionServiceOf(processor);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );

    // The re-proof sees a different Job receipt: the same package, the same object
    // and the same manifest, but not the receipt the open was authorised by. The
    // bytes are not released under an authorisation nobody proved.
    expect(await service.open(PROJECT, descriptor.ref, OWNER)).toBeNull();
  });
});

describe("the object comes from the authorisation and not from a second reading of the index", () => {
  it("never looks the published package up by its download reference", async () => {
    let store: CountingLookupStore | null = null;
    const fixture = await publishedFixture("attachment-no-second-lookup", {
      store: (root) => {
        store = new CountingLookupStore({ root });
        return store;
      },
    });
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    const media = await service.open(PROJECT, descriptor.ref, OWNER);
    expect(media).not.toBeNull();
    try {
      expect(Buffer.from(await media!.read({ offset: 0, length: media!.bytes })).toString("utf8")).toBe(SUBTITLES);
    } finally {
      await media?.close();
    }
    // The published index was not read by the download reference at all. The index
    // names a package, and the package names an object — but it cannot say that this
    // object is the one the authorisation proved, so the attachment chain must not
    // go through it to find the bytes.
    expect(store!.lookups).toBe(0);
  });
});

describe("the file that is opened is the one that was authorised", () => {
  it("serves the very file the first authorisation proved, and proves the Job scope again", async () => {
    const fixture = await publishedFixture("attachment-anchor-control");
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    const before = seen.calls.length;
    const media = await service.open(PROJECT, descriptor.ref, OWNER);
    expect(media).not.toBeNull();
    try {
      expect(Buffer.from(await media!.read({ offset: 0, length: media!.bytes })).toString("utf8")).toBe(SUBTITLES);
    } finally {
      await media?.close();
    }
    // The scope is proved again after the file was opened: the open reads the delivery
    // once to find the file and once more before any byte is released.
    expect(seen.calls.length - before).toBe(2);
  });

  it("refuses a package whose receipt changed between the authorisation and the open", async () => {
    let swapper: SwappingStore | null = null;
    const fixture = await publishedFixture("attachment-anchor-swap", {
      store: (root) => {
        swapper = new SwappingStore({ root });
        return swapper;
      },
    });
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    // The receipt is replaced in the window between the two reads: the first
    // authorisation has already read it, and the open is about to read it again.
    swapper!.arm(async () => { await swapReceipt(fixture.store, fixture.objectDir); }, 2);

    expect(await service.open(PROJECT, descriptor.ref, OWNER)).toBeNull();

    // The package is still a good package under its new receipt: what refused the
    // open is the identity the first authorisation proved, not a broken package.
    expect(await fixture.store.verifyPackage(PACKAGE_ID)).not.toBeNull();
    // And the gap this closes is real: the very same read without the anchor serves
    // the bytes of a receipt that was never authorised.
    const unanchored = await openVerifiedPackageFile(fixture.store, PACKAGE_ID, SUPPLEMENT_ZERO, "text/vtt");
    expect(unanchored).not.toBeNull();
    try {
      const bytes = Buffer.from(await unanchored!.read({ offset: 0, length: unanchored!.bytes })).toString("utf8");
      expect(bytes).not.toBe(SUBTITLES);
    } finally {
      await unanchored?.close();
    }
  });

  it("refuses a receipt that names another object, even when the bytes are the same ones", async () => {
    let swapper: SwappingStore | null = null;
    const fixture = await publishedFixture("attachment-object-swap", {
      store: (root) => {
        swapper = new SwappingStore({ root });
        return swapper;
      },
    });
    // A second object of the store that holds the very same bytes under another name.
    const other = join(dirname(fixture.objectDir), "obj_other");
    await copyObject(fixture.objectDir, other);
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    // The receipt is replaced in the window between the authorisation and the open,
    // and what it names now is the other object. The bytes are the same ones, so
    // every digest still matches and nothing about the package is broken.
    swapper!.arm(async () => { await swapObject(fixture.store, "obj_other"); }, 2);

    expect(await service.open(PROJECT, descriptor.ref, OWNER)).toBeNull();

    // The package is still a good package under its new receipt: what refused the
    // open is the object the authorisation proved, not a broken package.
    expect(await fixture.store.verifyPackage(PACKAGE_ID)).not.toBeNull();
    // The two objects are really two sets of files: the same bytes, other inodes.
    // Nothing but the object the bytes come from tells them apart.
    const first = await stat(join(fixture.objectDir, supplementFileName(0, ".vtt")));
    const second = await stat(join(other, supplementFileName(0, ".vtt")));
    expect(second.ino).not.toBe(first.ino);
    expect(second.size).toBe(first.size);
    // And the very same read without the anchor serves the bytes of the object the
    // new receipt names: the gap this closes is real.
    const unanchored = await openVerifiedPackageFile(fixture.store, PACKAGE_ID, SUPPLEMENT_ZERO, "text/vtt");
    expect(unanchored).not.toBeNull();
    try {
      const bytes = Buffer.from(await unanchored!.read({ offset: 0, length: unanchored!.bytes })).toString("utf8");
      expect(bytes).toBe(SUBTITLES);
    } finally {
      await unanchored?.close();
    }
  });

  it("opens the file of the object the authorisation named, and refuses every other", async () => {
    const fixture = await publishedFixture("attachment-object-anchor");
    const receipt = await fixture.store.readReceipt(PACKAGE_ID);
    if (receipt === null) throw new Error("the fixture has no receipt");
    const entry = receipt.files.find((file) => file.id === SUPPLEMENT_ZERO);
    if (entry === undefined) throw new Error("the fixture has no supplement");
    // A second object of the store that holds the very same bytes under another name.
    const other = join(dirname(fixture.objectDir), "obj_other");
    await copyObject(fixture.objectDir, other);
    const anchor: PackageFileAnchor = {
      package_id: PACKAGE_ID,
      manifest_digest: canonicalDigest(receipt.manifest),
      ref_id: SUPPLEMENT_ZERO,
      sha256: entry.sha256,
      bytes: entry.bytes,
      object_id: receipt.object_id,
      file: entry.file,
    };

    // The authorised object: the file is opened inside it.
    const opened = await openVerifiedPackageFile(fixture.store, PACKAGE_ID, SUPPLEMENT_ZERO, "text/vtt", anchor);
    expect(opened).not.toBeNull();
    try {
      expect(Buffer.from(await opened!.read({ offset: 0, length: opened!.bytes })).toString("utf8")).toBe(SUBTITLES);
    } finally {
      await opened?.close();
    }

    // Another object, another file name, another digest, another length: none of them
    // is the file the authorisation proved, and none of them is served. The other
    // object holds the very same bytes, so only the object identity tells them apart.
    for (const wrong of [
      { ...anchor, object_id: "obj_other" },
      { ...anchor, file: "other.vtt" },
      { ...anchor, sha256: sha256Of("other bytes") },
      { ...anchor, bytes: anchor.bytes + 1 },
    ]) {
      expect(await openVerifiedPackageFile(fixture.store, PACKAGE_ID, SUPPLEMENT_ZERO, "text/vtt", wrong)).toBeNull();
    }

    // The package itself is still good: the refusals are the anchor's doing, not a
    // broken package.
    expect(await fixture.store.verifyPackage(PACKAGE_ID)).not.toBeNull();
  });

  it("still opens a package that was published before this change", async () => {
    let counter: CountingStore | null = null;
    const fixture = await publishedFixture("attachment-old-package", {
      store: (root) => {
        counter = new CountingStore({ root });
        return counter;
      },
    });
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    // The receipt that was published is still a receipt this Host may act on: its
    // shape did not change, so an existing package needs nothing.
    const receipt = await fixture.store.readReceipt(PACKAGE_ID);
    expect(receipt?.object_id).toBe(basename(fixture.objectDir));
    expect(await fixture.store.verifyPackage(PACKAGE_ID)).not.toBeNull();
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    expect(descriptor.sha256).toBe(sha256Of(SUBTITLES));

    const before = counter!.verifications;
    const media = await service.open(PROJECT, descriptor.ref, OWNER);
    expect(media).not.toBeNull();
    try {
      expect(media?.bytes).toBe(Buffer.byteLength(SUBTITLES));
      expect(media?.sha256).toBe(sha256Of(SUBTITLES));
      expect(Buffer.from(await media!.read({ offset: 0, length: media!.bytes })).toString("utf8")).toBe(SUBTITLES);
    } finally {
      await media?.close();
    }
    // The package was not hashed a second time: the reader that authorised it has
    // already verified it, and the only file that is hashed again is the one that is
    // served, through the descriptor it is served from.
    expect(counter!.verifications).toBe(before);
  });

  it("refuses when the Job ended while the file was being opened, and serves nothing", async () => {
    const fixture = await publishedFixture("attachment-job-ended");
    const seen: ReaderCalls = { calls: [] };
    const descriptor = await serviceOf(fixture, seen).describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    let calls = 0;
    const ending = new DeliveryAttachmentService({
      packages: fixture.store,
      readAuthorisation: async (project_id: string, job_id: string, principal_id: string): Promise<DeliveryAuthorisation> => {
        seen.calls.push({ project_id, job_id, principal_id });
        calls += 1;
        // The first read finds the file; the second one is the re-proof, and the Job
        // is gone by then.
        if (calls > 1) throw new ProductError("NOT_FOUND", "No such Job");
        const receipt = await fixture.store.readReceipt(PACKAGE_ID);
        if (receipt === null) throw new DeliveryAuthorisationUnavailable("The published package is gone");
        return { delivery: fixture.delivery, receipt, job_receipt_digest: JOB_RECEIPT_DIGEST };
      },
    });
    const descriptors = await openDescriptors();
    expect(await ending.open(PROJECT, descriptor.ref, OWNER)).toBeNull();
    const after = await openDescriptors();
    // Nothing was served, and the handle that was opened was released.
    if (descriptors >= 0) expect(after).toBeLessThanOrEqual(descriptors);
  });

  it("refuses a file that is beyond the bound the workbench's own button reads", async () => {
    const fixture = await publishedFixture("attachment-too-large", { huge: true });
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const judgement = await service.judge({
      project_id: PROJECT,
      job_id: JOB_ID,
      principal_id: OWNER,
      attachment_ids: [SUPPLEMENT_ZERO, SUPPLEMENT_ONE],
    });
    const huge = judgement.verdicts.get(SUPPLEMENT_ZERO);
    expect(huge?.obtainable).toBe(false);
    if (huge?.obtainable !== false) throw new Error("the verdict is not a refused one");
    expect(huge.reason).toBe(ATTACHMENT_UNAVAILABLE_REASONS.tooLarge);
    // The bound is about this file: the other one is still offered.
    expect(judgement.verdicts.get(SUPPLEMENT_ONE)?.obtainable).toBe(true);

    // The facts are still the facts: the workbench has to be able to say which file
    // this is and how long it is before it says that it cannot fetch it.
    const descriptor = await service.describe(
      { project_id: PROJECT, job_id: JOB_ID, attachment_id: SUPPLEMENT_ZERO },
      OWNER,
    );
    expect(descriptor.bytes).toBe(HUGE_BYTES);
    // And the bytes are not served.
    expect(await service.open(PROJECT, descriptor.ref, OWNER)).toBeNull();
  });
});

describe("the film stays the film", () => {
  it("serves the film's own ranges as before", async () => {
    const fixture = await publishedFixture("attachment-media-regression");
    const media = await openDeliveryMedia(fixture.store, PROJECT, DOWNLOAD_REF);
    expect(media).not.toBeNull();
    try {
      expect(Buffer.from(await media!.read({ offset: 4, length: 4 })).toString()).toBe(MEDIA.slice(4, 8));
      await expect(media!.read({ offset: -1, length: 4 })).rejects.toThrow("INVALID_MEDIA_RANGE");
      expect(media?.content_type).toBe("video/mp4");
    } finally {
      await media?.close();
    }
  });

  it("does not serve the film as an attachment", async () => {
    const fixture = await publishedFixture("attachment-not-the-film");
    const seen: ReaderCalls = { calls: [] };
    const service = serviceOf(fixture, seen);
    const manifest = fixture.delivery.manifest;
    if (manifest === null) throw new Error("the fixture has no manifest");
    await expect(
      service.describe({ project_id: PROJECT, job_id: JOB_ID, attachment_id: manifest.media_ref.id }, OWNER),
    ).rejects.toThrow("No such attachment");
  });
});
