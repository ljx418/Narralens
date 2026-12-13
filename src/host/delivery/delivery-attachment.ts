import type { Delivery, DeliveryManifest } from '../../contracts/agent-driven-types.js';
import { ATTACHMENT_TOO_LARGE_REASON, MAX_INLINE_REVIEW_BYTES } from '../../contracts/delivery-attachment-limit.js';
import { canonicalDigest } from '../creative/digest.js';
import { ProductError } from '../creative/trusted-context.js';
import type { PackageReceipt, PublishedPackageStore } from './published-package-store.js';
import { openVerifiedPackageFile, type PackageFileAnchor, type VerifiedPackageFile } from './download.js';

/**
 * The attachments of a published delivery.
 *
 * A published package holds more than the film: the subtitles, the rights record and
 * the other files the render committed travel with it, and the manifest names them as
 * `supplement_refs`. They were published and verified, but nothing served them.
 *
 * This module is that one thing, and it is deliberately small:
 *
 * - **The manifest is the only index.** An attachment is a file the *verified* manifest
 *   of a *ready* delivery names. A file id that the manifest does not name is not an
 *   attachment, and neither is the film's own registered evidence: the probe and the
 *   decode log are the checks' own raw proof, and they are not offered as ordinary
 *   attachments.
 * - **The reader is the production one, and it hands over what it proved.** The
 *   delivery is read through the very reader `agent.v1/delivery.read` uses, so the
 *   project, the owner and the ready state are decided there and not a second time
 *   here. That read also proved the published package, the object the bytes live in
 *   and the file table of that object — and it hands those facts over with the
 *   projection. The attachment is therefore located from the same authority that
 *   authorised it, and not from a second reading of the published index: an index
 *   read by the download reference names a package, and a package names an object,
 *   but it cannot say that this object is the one that was authorised.
 * - **The reference is an identifier, not a credential.** It binds the Job and the
 *   attachment in a bounded, reversible, non-secret encoding, and every open proves the
 *   same project, the same owner, the same ready Job, the same manifest and the same
 *   immutable package again. Holding the reference grants nothing.
 * - **The opened file is the anchored one.** The identity the first authorisation
 *   proved — the package, the object, the manifest, the reference, the digest and the
 *   length — is handed to the reader that opens the file. A receipt that changed
 *   between the two reads is refused instead of being served, the file itself is
 *   opened inside the object that was authorised, and the Job scope is proved again
 *   after the open, before any byte is released — against the very Job receipt the
 *   first authorisation read.
 * - **One bound, one reason.** Whether the workbench can obtain a file is decided
 *   against the shared inline bound, and a file beyond it is refused with the reason
 *   that the delivery note and the workbench's button both say.
 * - **Nothing is taken from the caller.** The caller names a Job and an attachment id.
 *   The name and the type of the file come from the verified package, and the type is
 *   one of a closed set.
 *
 * The same service also *judges* attachments: it says whether one can be obtained, and
 * why not when it cannot. The judgement is the same code the delivery serves under, so
 * a note that lists an attachment as obtainable and the workbench that offers it cannot
 * drift apart.
 */

/** The namespace of an attachment reference. It is deliberately its own: a delivery
 * reference starts with `dl_`, a prepared review reference is something else again. */
export const ATTACHMENT_REF_PREFIX = "att_";

/** The longest reference the Gateway's media alias accepts. */
export const ATTACHMENT_REF_MAX_LENGTH = 200;

/** A Job id, as the contract's own identifiers are shaped. */
const JOB_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u;

/** A `Ref.id` of the manifest, as the frozen contract shapes it. */
const ATTACHMENT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u;

/**
 * The one character no identifier can hold.
 *
 * It separates the Job id from the attachment id, so that one pair of identifiers can
 * never be read as another pair.
 */
const SEPARATOR = String.fromCharCode(0);

/**
 * The public wording of a delivery whose package cannot be served.
 *
 * It is the production reader's own wording, and the attachment service keeps it: the
 * reader's refusal is passed on as it was before the reader had an internal refusal
 * of its own, so a caller of this interface sees the error it has always seen for a
 * delivery whose published receipt is not there or not readable.
 */
const DELIVERY_CHANGED_MESSAGE = "Delivery bytes or binding changed";

/**
 * The types an attachment may be served as.
 *
 * The type is derived from the *verified* package's own file name and from nothing
 * else, and a file whose type is not in this set is not offered at all. The set is
 * closed on purpose: an attachment is a small, inspectable file that travels with a
 * delivery, not an arbitrary document.
 */
const ATTACHMENT_CONTENT_TYPES: Readonly<Record<string, string>> = Object.freeze({
  ".vtt": "text/vtt",
  ".srt": "application/x-subrip",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
});

/**
 * Why an attachment is not offered.
 *
 * The reasons are stable, so a caller may match on them, and they are specific: a file
 * whose type is not offered is a different thing from a delivery that is not ready and
 * from a delivery that is not this session's. A note that says "not obtainable" without
 * saying which of the three it is has not told anybody anything they can act on.
 */
export const ATTACHMENT_UNAVAILABLE_REASONS = Object.freeze({
  /** The delivery is not a ready delivery. */
  notReady: "DELIVERY_NOT_READY",
  /** The delivery is not this session's, or not this project's. */
  ownershipMismatch: "ATTACHMENT_OWNERSHIP_MISMATCH",
  /** The file's type is not one of the offered types. */
  typeNotOffered: "ATTACHMENT_TYPE_NOT_OFFERED",
  /** The manifest does not name this file as a supplement. */
  notInManifest: "ATTACHMENT_NOT_IN_MANIFEST",
  /** The published package is gone. */
  packageUnavailable: "ATTACHMENT_PACKAGE_UNAVAILABLE",
  /** The package is not the one the delivery was published as. */
  packageChanged: "ATTACHMENT_PACKAGE_CHANGED",
  /**
   * The file is beyond the bound the workbench's own button can read.
   *
   * The bound is the shared one, and the reason is the shared one: the note that
   * withholds this file and the button that cannot fetch it say the same thing.
   */
  tooLarge: ATTACHMENT_TOO_LARGE_REASON,
});

/** One of the reasons above. */
export type AttachmentUnavailableReason =
  (typeof ATTACHMENT_UNAVAILABLE_REASONS)[keyof typeof ATTACHMENT_UNAVAILABLE_REASONS];

/**
 * The verdict on one attachment.
 *
 * An obtainable attachment carries the facts the workbench needs and the reference the
 * bytes are fetched under. One that is not obtainable carries the reason and nothing
 * else: no name, no type, no length, no reference.
 */
export type DeliveryAttachmentVerdict =
  | {
    readonly obtainable: true;
    readonly attachment_id: string;
    /** The reference the bytes are fetched under. An identifier, not a credential. */
    readonly ref: string;
    readonly name: string;
    readonly content_type: string;
    readonly bytes: number;
    readonly sha256: string;
  }
  | {
    readonly obtainable: false;
    readonly attachment_id: string;
    readonly reason: AttachmentUnavailableReason;
  };

/** What a judgement is made against. */
export interface DeliveryAttachmentJudgementInput {
  readonly project_id: string;
  readonly job_id: string;
  readonly principal_id: string;
  /** The attachment ids to judge. */
  readonly attachment_ids: readonly string[];
}

/** The verdicts on a set of attachments of one delivery. */
export interface DeliveryAttachmentJudgement {
  /**
   * The manifest the judgement was made against.
   *
   * `null` when the delivery could not be read at all. A judgement that has a manifest
   * is a judgement about *that* manifest: a caller that holds a different one is looking
   * at a delivery that has moved on.
   */
  readonly manifest: DeliveryManifest | null;
  /** The verdict on each attachment, by its id. */
  readonly verdicts: ReadonlyMap<string, DeliveryAttachmentVerdict>;
}

/**
 * Encode the reference of one attachment.
 *
 * The encoding is base64url over the Job id, the separator and the attachment id. It
 * is bounded (both ids are at most 64 characters, so the whole reference stays well
 * inside the Gateway's 200) and reversible, and it is not a secret: it names a Job and
 * a file that the caller could read out of the manifest anyway. It is an identifier,
 * not a credential — every open proves the project, the owner and the package again.
 */
export function encodeAttachmentRef(jobId: string, attachmentId: string): string {
  if (!JOB_ID.test(jobId) || !ATTACHMENT_ID.test(attachmentId)) throw new Error("ATTACHMENT_REF_REJECTED");
  const payload = Buffer.from(`${jobId}${SEPARATOR}${attachmentId}`, "utf8");
  const reference = `${ATTACHMENT_REF_PREFIX}${payload.toString("base64url")}`;
  if (reference.length > ATTACHMENT_REF_MAX_LENGTH) throw new Error("ATTACHMENT_REF_REJECTED");
  return reference;
}

/**
 * Read the reference of one attachment.
 *
 * `null` means the reference is not one of ours, or does not decode into a Job and an
 * attachment id. The decoding is strict: the text has to re-encode to itself, so a
 * reference that was shortened or padded in some other way is refused rather than
 * quietly read as something else.
 */
export function decodeAttachmentRef(reference: string): { readonly job_id: string; readonly attachment_id: string } | null {
  if (typeof reference !== "string" || !reference.startsWith(ATTACHMENT_REF_PREFIX)) return null;
  const encoded = reference.slice(ATTACHMENT_REF_PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/u.test(encoded)) return null;
  let payload: Buffer;
  try { payload = Buffer.from(encoded, "base64url"); } catch { return null; }
  if (payload.toString("base64url") !== encoded) return null;
  const parts = payload.toString("utf8").split(SEPARATOR);
  if (parts.length !== 2) return null;
  const [jobId, attachmentId] = parts as [string, string];
  if (!JOB_ID.test(jobId) || !ATTACHMENT_ID.test(attachmentId)) return null;
  return { job_id: jobId, attachment_id: attachmentId };
}

/**
 * The descriptor of one attachment.
 *
 * It is what the workbench shows and what it checks the bytes against: the name and
 * the type come from the verified package, the length and the digest are the package's
 * own facts, and the reference is the identifier the bytes are fetched under.
 */
export interface DeliveryAttachmentDescriptor {
  readonly format: "narralens.delivery-attachment-descriptor@1";
  readonly project_id: string;
  readonly job_id: string;
  readonly attachment_id: string;
  readonly ref: string;
  readonly name: string;
  readonly content_type: string;
  readonly bytes: number;
  readonly sha256: string;
  /**
   * The role of the file, as the authoritative package records it.
   *
   * The published package records a file's id, name, digest and size; it does not
   * record what the file is *for*. The closure's own roles never reach the manifest,
   * so this answer is `null` today and the workbench shows a generic attachment. The
   * name is never used to invent one: a `.jpg` is not a cover because it ends in
   * `.jpg`.
   */
  readonly role: string | null;
  readonly delivery_id: string;
  readonly snapshot_id: string;
}

/**
 * The internal facts one authorisation of a published delivery proved.
 *
 * The public `Delivery` is a projection: it names the manifest and the download
 * reference, and that is all a caller ever sees. It does not name the package, the
 * object the bytes live in, the file table of that object, or the identity of the Job
 * receipt the read was made from — and those are exactly the facts an attachment has
 * to be located by.
 *
 * So the production reader hands the attachment service both halves of the *same*
 * read: the projection, and the internal record of what that read proved. One
 * authority, one read, one object — and no second way of finding the object.
 */
export interface DeliveryAuthorisation {
  /** The public projection of the delivery. Its shape does not change. */
  readonly delivery: Delivery;
  /**
   * The published receipt this read verified.
   *
   * `null` when the delivery is not ready: there is no receipt to hand over then, and
   * a delivery that is not ready has no attachment either.
   */
  readonly receipt: PackageReceipt | null;
  /**
   * The identity of the Job receipt that authorised this read.
   *
   * It is the digest of the persistent Job receipt the reader read, so that the
   * re-proof before the bytes are released can be bound to the very receipt the first
   * authorisation proved — and not merely to a manifest that happens to be equal.
   * `null` when the delivery is not ready.
   */
  readonly job_receipt_digest: string | null;
}

/**
 * The reader of a delivery, with the internal facts its read proved.
 *
 * It is the production reader: the same one `agent.v1/delivery.read` uses, so the
 * project, the owner and the ready state are decided there and nowhere else.
 */
export type DeliveryAuthorisationReader = (
  project_id: string,
  job_id: string,
  principal_id: string,
) => Promise<DeliveryAuthorisation>;

/**
 * A refusal of the authorisation read that says the published package is not there.
 *
 * The public code a caller sees does not change: the production reader turns this back
 * into the REVISION_CONFLICT it always threw, and the attachment service answers with
 * the same code and the same reason the path had before this refusal existed. What the
 * type carries is the *internal* fact — a package that is gone rather than one that
 * changed — and it says it in a type, never in a message that would have to be parsed
 * to tell the two apart.
 *
 * It stays internal on purpose: a caller of the attachment interface is given one of
 * the existing reasons and nothing more, and a caller who is not authorised for the
 * delivery never reaches this refusal at all.
 */
export class DeliveryAuthorisationUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeliveryAuthorisationUnavailable";
  }
}

export interface DeliveryAttachmentOptions {
  /** The store of the published packages. There is no second store. */
  readonly packages: PublishedPackageStore;
  /** The production reader, with the internal facts its read proved. */
  readonly readAuthorisation: DeliveryAuthorisationReader;
}

/** What the service found about one attachment, before it is described or opened. */
interface FoundAttachment {
  readonly manifest: DeliveryManifest;
  readonly package_id: string;
  readonly entry: PackageReceipt["files"][number];
  readonly content_type: string;
  /** The identity this authorisation proved. The file that is opened has to be this one. */
  readonly anchor: PackageFileAnchor;
  /** The identity of the Job receipt this authorisation was made from. */
  readonly job_receipt_digest: string;
}

/** The package and the manifest a judgement is made against. */
interface ResolvedDelivery {
  readonly manifest: DeliveryManifest;
  readonly package_id: string;
  /** The object the verified receipt names. The bytes live here and nowhere else. */
  readonly object_id: string;
  readonly files: readonly PackageReceipt["files"][number][];
  /** The digest of the manifest the verified receipt carries. */
  readonly manifest_digest: string;
  /** The identity of the Job receipt that authorised this read. */
  readonly job_receipt_digest: string;
}

/**
 * A refusal with a reason.
 *
 * It carries the reader's own error as its cause when the refusal came from the
 * reader, so that the reader's refusal reaches the caller untouched — the same object
 * it threw — while the judgement still knows which of the reasons it is.
 */
class AttachmentUnavailable extends Error {
  constructor(readonly reason: AttachmentUnavailableReason, message: string, readonly cause?: unknown) {
    super(message);
    this.name = "AttachmentUnavailable";
  }
}

/**
 * The reason a reader's refusal is.
 *
 * The internal refusal — the production reader's own "the published package is not
 * there" — stands for the very situation this path has always answered with: the
 * delivery cannot be served from the package it was published as. Its public reason
 * is therefore the one it had before that internal refusal existed, so a caller
 * sees what it saw then.
 *
 * The finer distinction the internal type carries — a package that is not there
 * rather than one that changed — stays inside the Host. It is not widened to a
 * caller: the reason a caller is given is one of the existing ones, and a caller
 * who is not authorised for the delivery still gets the one ownership answer,
 * never which side of the package boundary it fell on.
 */
function reasonOfRefusal(error: unknown): AttachmentUnavailableReason {
  if (error instanceof DeliveryAuthorisationUnavailable) return ATTACHMENT_UNAVAILABLE_REASONS.packageChanged;
  const code = (error as { readonly code?: unknown } | null | undefined)?.code;
  if (code === "REVISION_CONFLICT") return ATTACHMENT_UNAVAILABLE_REASONS.packageChanged;
  if (code === "NOT_FOUND") return ATTACHMENT_UNAVAILABLE_REASONS.ownershipMismatch;
  return ATTACHMENT_UNAVAILABLE_REASONS.packageUnavailable;
}

/** The `ProductError` a reason is refused with. */
function productErrorOf(reason: AttachmentUnavailableReason, message: string): ProductError {
  return new ProductError(
    reason === ATTACHMENT_UNAVAILABLE_REASONS.packageChanged ? "REVISION_CONFLICT" : "NOT_FOUND",
    message,
  );
}

export class DeliveryAttachmentService {
  readonly #packages: PublishedPackageStore;
  readonly #readAuthorisation: DeliveryAuthorisationReader;

  constructor(options: DeliveryAttachmentOptions) {
    this.#packages = options.packages;
    this.#readAuthorisation = options.readAuthorisation;
  }

  /**
   * Read the delivery and the package it was published as.
   *
   * Everything that could have changed is proved here, in this order: the delivery
   * (which proves the project, the owner, the ready Job and the manifest) and the
   * package receipt the very same read verified (which proves the immutable bytes and
   * names the object they live in). The manifest's own references then prove that this
   * id really is an attachment of this delivery.
   *
   * Nothing here hashes a file, and nothing here reads the published index a second
   * time: the delivery reader has already verified the package, and the receipt it
   * hands over is the receipt it verified — the one whose `object_id` is the object
   * the Job's own receipt authorised. The object the attachment is opened in is that
   * object, and the download reference is never used to find it.
   */
  async #resolve(project_id: string, job_id: string, principal_id: string): Promise<ResolvedDelivery> {
    let authorisation: DeliveryAuthorisation;
    try {
      authorisation = await this.#readAuthorisation(project_id, job_id, principal_id);
    } catch (error) {
      // A refusal of the reader reaches the caller as the reader threw it, except the
      // internal "the package is not there" refusal: that one has no public shape of
      // its own, and it stands for the error this path has always answered with — the
      // production reader's REVISION_CONFLICT, in the reader's own wording.
      const internal = error instanceof DeliveryAuthorisationUnavailable;
      throw new AttachmentUnavailable(
        reasonOfRefusal(error),
        internal ? DELIVERY_CHANGED_MESSAGE : "The delivery could not be read",
        internal ? undefined : error,
      );
    }
    const delivery = authorisation.delivery;
    if (delivery.project_id !== project_id || delivery.job_id !== job_id) {
      throw new AttachmentUnavailable(ATTACHMENT_UNAVAILABLE_REASONS.ownershipMismatch, "The delivery is not this job's");
    }
    if (delivery.state !== "ready" || delivery.manifest === null || delivery.download_ref === null) {
      throw new AttachmentUnavailable(ATTACHMENT_UNAVAILABLE_REASONS.notReady, "The delivery is not ready");
    }
    const receipt = authorisation.receipt;
    const job_receipt_digest = authorisation.job_receipt_digest;
    if (receipt === null || job_receipt_digest === null) {
      throw new AttachmentUnavailable(ATTACHMENT_UNAVAILABLE_REASONS.notReady, "The delivery is not ready");
    }
    // The receipt is the one this read verified, so its manifest is the delivery's
    // manifest and its download reference is the delivery's. A receipt that is not
    // that one is a package this caller was never authorised for.
    if (
      canonicalDigest(receipt.manifest) !== canonicalDigest(delivery.manifest) ||
      receipt.download_ref !== delivery.download_ref ||
      receipt.project_id !== project_id
    ) {
      throw new AttachmentUnavailable(ATTACHMENT_UNAVAILABLE_REASONS.packageChanged, "The published package changed while it was read");
    }
    return {
      manifest: delivery.manifest,
      package_id: receipt.package_id,
      object_id: receipt.object_id,
      files: receipt.files,
      manifest_digest: canonicalDigest(receipt.manifest),
      job_receipt_digest,
    };
  }

  /**
   * The facts of one attachment of a resolved delivery.
   *
   * The order is the order of the trust: the id has to be one the manifest names as a
   * supplement (the film's own registered evidence never is), the package has to hold
   * that very file under that very digest, and the file's type has to be one of the
   * offered ones.
   *
   * These are the facts of the file and nothing else. Whether the workbench's own
   * button can obtain them is the verdict's business, and the two are told apart on
   * purpose: a file that is beyond the inline bound is still a file, and the workbench
   * has to be able to say that it is this file and this long before it says that it
   * cannot fetch it.
   */
  #factsOf(resolved: ResolvedDelivery, attachment_id: string):
    | { readonly entry: PackageReceipt["files"][number]; readonly content_type: string }
    | { readonly reason: AttachmentUnavailableReason } {
    const manifest = resolved.manifest;
    if (!ATTACHMENT_ID.test(attachment_id)) return { reason: ATTACHMENT_UNAVAILABLE_REASONS.notInManifest };
    // The film's own registered evidence is the checks' raw proof. It is named by its
    // own references in the manifest and is never an ordinary attachment.
    const registered = new Set<string>([manifest.media_ref.id, manifest.ffprobe_ref.id, manifest.full_decode_ref.id]);
    if (registered.has(attachment_id)) return { reason: ATTACHMENT_UNAVAILABLE_REASONS.notInManifest };
    const reference = manifest.supplement_refs.find((row) => row.id === attachment_id);
    if (reference === undefined) return { reason: ATTACHMENT_UNAVAILABLE_REASONS.notInManifest };
    const entry = resolved.files.find((file) => file.id === attachment_id);
    if (entry === undefined || entry.sha256 !== reference.sha256) {
      return { reason: ATTACHMENT_UNAVAILABLE_REASONS.packageChanged };
    }
    const content_type = attachmentContentType(entry.file);
    if (content_type === null) return { reason: ATTACHMENT_UNAVAILABLE_REASONS.typeNotOffered };
    return { entry, content_type };
  }

  /**
   * The verdict on one attachment of a resolved delivery.
   *
   * The facts come first, and then one more rule: the file has to be within the bound
   * the workbench's own button reads. A file beyond it is not offered, and the reason
   * is the one the note and the button both say — the same bound and the same words,
   * so that a note cannot promise a file the button refuses to fetch.
   */
  #judgeOne(resolved: ResolvedDelivery, job_id: string, attachment_id: string): DeliveryAttachmentVerdict {
    const facts = this.#factsOf(resolved, attachment_id);
    if ("reason" in facts) return { obtainable: false, attachment_id, reason: facts.reason };
    if (facts.entry.bytes > MAX_INLINE_REVIEW_BYTES) {
      return { obtainable: false, attachment_id, reason: ATTACHMENT_UNAVAILABLE_REASONS.tooLarge };
    }
    return {
      obtainable: true,
      attachment_id,
      ref: encodeAttachmentRef(job_id, attachment_id),
      name: facts.entry.file,
      content_type: facts.content_type,
      bytes: facts.entry.bytes,
      sha256: facts.entry.sha256,
    };
  }

  /**
   * Judge several attachments of one delivery, in one read.
   *
   * The delivery is read **once**, through the production reader, with the same
   * principal the caller has: the project, the owner and the ready state are decided
   * there and nowhere else. Every reference is then judged against that one verified
   * result, so the film is hashed once for the whole set and never once per
   * reference.
   *
   * A refusal is a verdict, not an error: every id gets its own reason, and the
   * reasons are specific — a file whose type is not offered is not a file of a
   * delivery that is not ready, and the two are told apart.
   */
  async judge(input: DeliveryAttachmentJudgementInput): Promise<DeliveryAttachmentJudgement> {
    const verdicts = new Map<string, DeliveryAttachmentVerdict>();
    let resolved: ResolvedDelivery;
    try {
      resolved = await this.#resolve(input.project_id, input.job_id, input.principal_id);
    } catch (error) {
      if (error instanceof AttachmentUnavailable) {
        for (const attachment_id of input.attachment_ids) {
          verdicts.set(attachment_id, { obtainable: false, attachment_id, reason: error.reason });
        }
        return { manifest: null, verdicts };
      }
      throw error;
    }
    if (!JOB_ID.test(input.job_id)) {
      for (const attachment_id of input.attachment_ids) {
        verdicts.set(attachment_id, {
          obtainable: false,
          attachment_id,
          reason: ATTACHMENT_UNAVAILABLE_REASONS.ownershipMismatch,
        });
      }
      return { manifest: resolved.manifest, verdicts };
    }
    for (const attachment_id of input.attachment_ids) {
      verdicts.set(attachment_id, this.#judgeOne(resolved, input.job_id, attachment_id));
    }
    return { manifest: resolved.manifest, verdicts };
  }

  /**
   * The one place an attachment is resolved.
   *
   * Everything that could have changed is proved here, in this order: the delivery
   * (which proves the project, the owner, the ready Job and the manifest), the
   * published package receipt that the very same read verified (which proves the
   * immutable bytes and names the object they live in), the manifest's own references
   * (which prove that this id really is an attachment of this delivery), and the file
   * entry (which proves the name, the length and the digest).
   *
   * What comes back is also the *anchor*: the identity this authorisation proved.
   * The file that is opened later has to be this very file of this very object under
   * this very manifest, and the anchor is what that later read is checked against.
   */
  async #find(project_id: string, job_id: string, attachment_id: string, principal_id: string): Promise<FoundAttachment> {
    if (!JOB_ID.test(job_id) || !ATTACHMENT_ID.test(attachment_id)) throw new ProductError("NOT_FOUND", "No such attachment");
    let resolved: ResolvedDelivery;
    try {
      resolved = await this.#resolve(project_id, job_id, principal_id);
    } catch (error) {
      // A refusal of the reader reaches the caller exactly as the reader threw it.
      if (error instanceof AttachmentUnavailable) {
        if (error.cause !== undefined) throw error.cause;
        throw productErrorOf(error.reason, error.message);
      }
      throw error;
    }
    const facts = this.#factsOf(resolved, attachment_id);
    if ("reason" in facts) {
      if (facts.reason === ATTACHMENT_UNAVAILABLE_REASONS.packageChanged) {
        throw new ProductError("REVISION_CONFLICT", "The published package changed while it was read");
      }
      if (facts.reason === ATTACHMENT_UNAVAILABLE_REASONS.typeNotOffered) {
        throw new ProductError("NOT_FOUND", "This attachment is not offered");
      }
      throw new ProductError("NOT_FOUND", "No such attachment");
    }
    const entry = facts.entry;
    const anchor: PackageFileAnchor = {
      package_id: resolved.package_id,
      manifest_digest: resolved.manifest_digest,
      ref_id: entry.id,
      sha256: entry.sha256,
      bytes: entry.bytes,
      // The object the verified receipt named, and the name the file has inside it.
      // These two are what the file is opened by: the bytes that are served come
      // from the object this authorisation proved, and from nowhere else.
      object_id: resolved.object_id,
      file: entry.file,
    };
    return {
      manifest: resolved.manifest,
      package_id: resolved.package_id,
      entry,
      content_type: facts.content_type,
      anchor,
      job_receipt_digest: resolved.job_receipt_digest,
    };
  }

  /** The descriptor of one attachment of a ready delivery. */
  async describe(input: { readonly project_id: string; readonly job_id: string; readonly attachment_id: string }, principal_id: string): Promise<DeliveryAttachmentDescriptor> {
    const found = await this.#find(input.project_id, input.job_id, input.attachment_id, principal_id);
    return {
      format: "narralens.delivery-attachment-descriptor@1",
      project_id: input.project_id,
      job_id: input.job_id,
      attachment_id: input.attachment_id,
      ref: encodeAttachmentRef(input.job_id, input.attachment_id),
      name: found.entry.file,
      content_type: found.content_type,
      bytes: found.entry.bytes,
      sha256: found.entry.sha256,
      role: null,
      delivery_id: found.manifest.delivery_id,
      snapshot_id: found.manifest.snapshot_id,
    };
  }

  /**
   * Open the bytes of one attachment.
   *
   * The reference is decoded, and the Job and the attachment it names are proved all
   * over again — the same project, the same owner, the same ready Job, the same
   * manifest and the same immutable package. The bytes themselves come from the
   * verified descriptor, so a file that changed after it was opened fails instead of
   * being served under a digest that no longer describes it.
   *
   * Two things close the loop with the *first* authorisation, and both of them happen
   * around the open rather than before it:
   *
   * - **The file is the anchored one.** The package, the object, the manifest, the
   *   reference, the digest and the length the first authorisation proved are handed
   *   to the shared reader, and a receipt that changed between the two reads is
   *   refused instead of being served. A package that is self-consistent under a
   *   receipt this caller never saw is not the package it was authorised for — and the
   *   file is opened inside the object the authorisation named, so a receipt that
   *   names another object cannot have its bytes served under this one.
   * - **The Job scope is proved again before the bytes are released.** A session or a
   *   Job that ended while the file was being opened closes the handle: the reader
   *   that proved the owner and the Job is asked once more, and what it says has to
   *   be the *same* authorisation — the same Job receipt, the same package, the same
   *   object, the same manifest and the same entry. A refusal there ends the open
   *   with nothing served.
   */
  async open(project_id: string, reference: string, principal_id: string): Promise<VerifiedPackageFile | null> {
    const decoded = decodeAttachmentRef(reference);
    if (decoded === null) return null;
    const found = await this.#find(project_id, decoded.job_id, decoded.attachment_id, principal_id);
    // The bound is the one the note is written against: a file beyond it is not
    // obtained through the workbench, and it is the same bound the note and the
    // button share.
    if (found.entry.bytes > MAX_INLINE_REVIEW_BYTES) return null;
    const file = await openVerifiedPackageFile(
      this.#packages,
      found.package_id,
      found.entry.id,
      found.content_type,
      found.anchor,
    );
    if (file === null) return null;
    // The Job scope is proved again, after the file is open and before its bytes are
    // released to the caller. A refusal here closes the handle: nothing is served,
    // and the descriptor is released. What has to come back is the very same
    // authorisation: the same Job receipt, and the same package, object, manifest
    // and entry it named.
    try {
      const again = await this.#readAuthorisation(project_id, decoded.job_id, principal_id);
      const receipt = again.receipt;
      if (receipt === null || again.job_receipt_digest !== found.job_receipt_digest) {
        throw new ProductError("REVISION_CONFLICT", "The delivery changed while it was read");
      }
      if (receipt.package_id !== found.anchor.package_id || receipt.object_id !== found.anchor.object_id) {
        throw new ProductError("REVISION_CONFLICT", "The delivery changed while it was read");
      }
      if (canonicalDigest(receipt.manifest) !== found.anchor.manifest_digest) {
        throw new ProductError("REVISION_CONFLICT", "The delivery changed while it was read");
      }
      const entry = receipt.files.find((file) => file.id === found.anchor.ref_id);
      if (entry === undefined || entry.file !== found.anchor.file || entry.sha256 !== found.anchor.sha256 || entry.bytes !== found.anchor.bytes) {
        throw new ProductError("REVISION_CONFLICT", "The delivery changed while it was read");
      }
    } catch {
      await file.close();
      return null;
    }
    return file;
  }
}

/**
 * The type of one packaged file, from its own name.
 *
 * The name comes from the verified receipt, and only a closed set of types is served.
 * `null` means the file's type is not one of them, and the file is not offered.
 */
export function attachmentContentType(name: string): string | null {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const type = ATTACHMENT_CONTENT_TYPES[name.slice(dot).toLowerCase()];
  return type === undefined ? null : type;
}
