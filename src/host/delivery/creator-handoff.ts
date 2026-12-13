import { createHash } from "node:crypto";
import type { Delivery, DeliveryManifest, QCItem, Ref } from "../../contracts/agent-driven-types.js";
import { attachmentTooLargeText } from "../../contracts/delivery-attachment-limit.js";
import { validateAgentDefinition } from "../../contracts/agent-driven-validator.js";
import { canonicalJson } from "../engine/source-digest-v1.js";
import { canonicalDigest } from "../creative/digest.js";
import {
  ATTACHMENT_UNAVAILABLE_REASONS,
  type DeliveryAttachmentJudgement,
  type DeliveryAttachmentJudgementInput,
  type DeliveryAttachmentVerdict,
} from "./delivery-attachment.js";
import { recordMatchesManifest } from "./delivery-service.js";
import { validateDeliveryManifest } from "./manifest.js";

/**
 * The creator handoff: the release note and attachment list of one delivery.
 *
 * This is the first segment of the packaging, and it is deliberately a *reading* of a
 * delivery that already exists. It renders nothing, publishes nothing, opens no file and
 * talks to no service: it takes a `DeliveryManifest` — or the `Delivery` DTO that is the
 * contract's own validated projection of one — and says, in words a creator can act on,
 * what was delivered, what can actually be obtained, and what the quality control found.
 *
 * Three rules shape everything below, and each of them exists because of something that
 * goes wrong without it:
 *
 * - **Nothing is reported that the manifest does not carry.** The manifest's references
 *   are `Ref`s — an id, a version and a digest — and nothing else. A supplement reference
 *   does not say whether it is a subtitle file, a cover, an audio track or a licence, and
 *   it does not say whether anybody can fetch it. A handoff that named a role it cannot
 *   read would be inventing an attachment, and a creator who was told "subtitles are
 *   attached" would look for a file that is not there. So a supplement is reported with
 *   `role: null`, always.
 * - **Only what a route can actually serve is offered.** The film is served through the
 *   delivery's download reference, and the supplements of a ready published delivery are
 *   served through the published-attachment service. Whether a particular supplement can
 *   be obtained is therefore not a question this module answers on its own: it asks that
 *   same service, in the same session, against the same immutable ready manifest, and
 *   lists the supplement as obtainable only when the service says it can be. One that
 *   cannot be is listed under `not_obtainable` with the reason why — the type is not
 *   offered, the delivery is not ready, the delivery is not this session's — because
 *   "the file exists somewhere in an immutable directory" is not the same thing as "you
 *   can get it", and neither is "somebody could get it, but not you".
 * - **The public note carries no paths and no credentials.** Quality-control reasons are
 *   free text that came out of a media tool, and tool output carries the media path, the
 *   working directory and whatever the environment leaked. The note is what gets pasted
 *   into a message, so every free-text string in it goes through {@link redactPublicText}
 *   first. The download reference is a token and never enters the note at all, and
 *   neither does an attachment's reference: an attachment is obtained through the
 *   workbench's own button, and the note says so instead of carrying a fetch token.
 *
 * The title is derived or proven, never supplied. A caller-supplied title is the one place
 * a claim about the delivery could enter the handoff without a reference behind it, so
 * this module does not accept one. What it does accept is a title that a durable chain of
 * facts proved — the title the creator stated for the very run this delivery was made
 * from — and it uses that one only when the chain holds. Without such a proof the title
 * is derived from the delivery itself, exactly as before.
 */

/** A failure of the handoff itself, as opposed to a failure of the film. */
export class CreatorHandoffError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "CreatorHandoffError";
  }
}

/** What the handoff says about the delivery as a whole. */
export type CreatorHandoffStatus = "ready" | "blocked" | "failed" | "pending";

/** What the quality control found. */
export type CreatorHandoffQcConclusion =
  | "passed"
  | "passed_with_warnings"
  | "blocked"
  | "pending"
  | "not_recorded";

/** The film, as the manifest describes it. */
export interface CreatorHandoffMedia {
  readonly ref_id: string;
  readonly version: number;
  readonly sha256: string;
  readonly container: string;
  readonly video_codec: string;
  readonly audio_codec: string;
  readonly width: number;
  readonly height: number;
  readonly fps_numerator: number;
  readonly fps_denominator: number;
  /** The token that fetches the film. It is never rendered into the public note. */
  readonly download_ref: string;
}

/** One file of the package, and whether a creator can get it. */
export interface CreatorHandoffAttachment {
  readonly ref_id: string;
  readonly version: number;
  readonly sha256: string;
  readonly kind: "media" | "supplement" | "qc_evidence";
  /**
   * The role the file fills, when the manifest records one.
   *
   * `null` for every supplement: a `Ref` carries no role, so nothing here may guess.
   */
  readonly role: string | null;
  readonly obtainable: boolean;
  /** Why it is not offered. `null` when it is. */
  readonly withheld_reason: string | null;
  /** The token that fetches it. `null` when there is no route that serves it. */
  readonly download_ref: string | null;
  /**
   * Where this file sits among the delivery's supplements, counted from 1.
   *
   * It is the number the workbench's attachment button carries, so that a note can
   * point at the button a creator is meant to press. `null` for the film and for the
   * quality-control evidence, which have no button.
   */
  readonly ordinal: number | null;
}

/** One quality-control check, as the manifest recorded it. */
export interface CreatorHandoffQcItem {
  readonly id: string;
  readonly status: QCItem["status"];
  /** The recorded reason. Free text — the public note redacts it, this field does not. */
  readonly reason: string;
  readonly evidence: { readonly ref_id: string; readonly version: number; readonly sha256: string } | null;
}

/** The quality control of the delivery. */
export interface CreatorHandoffQc {
  readonly conclusion: CreatorHandoffQcConclusion;
  readonly items: readonly CreatorHandoffQcItem[];
  /** The ids of the checks that block the delivery. */
  readonly blocked_by: readonly string[];
  /** The ids of the checks a person has to act on. */
  readonly warnings: readonly string[];
}

/**
 * A title that a durable chain of facts proved.
 *
 * This is not a title a caller may choose. It is the title the creator stated for one
 * brief version, read at the exact question and answer versions a run was bound to, and
 * it carries the run it came from so that a reader can tell which delivery it titles.
 * The chain that proves it lives outside this module; this one only uses it.
 */
export interface CreatorHandoffTitleBinding {
  /** The title the creator stated. */
  readonly title: string;
  /** How the creator stated it. */
  readonly source: "creator_choice" | "creator_text";
  /** The run the delivery was made from. */
  readonly run_id: string;
  /** The brief version the title belongs to. */
  readonly intake_id: string;
  readonly intake_version: number;
  /** The exact question version the title was read at. */
  readonly question_version: number;
  /** The exact answer version the title was read at. */
  readonly answer_version: number;
}

/**
 * Asks for the title a delivery's own run proves.
 *
 * The question is asked per delivery, and an answer of `null` means the proof does not
 * hold — not that the delivery has no title. The handoff then derives one from the
 * delivery itself.
 */
export interface CreatorHandoffTitleResolver {
  resolve(input: {
    project_id: string;
    job_id: string;
    principal_id: string;
    /**
     * The receipt of the delivery, when the reader handed one over.
     *
     * It is the receipt the delivery was read with, so the title that is read from it
     * is the title of that delivery and not of some other receipt of the same Job.
     */
    receipt?: unknown | null;
  }): Promise<CreatorHandoffTitleBinding | null>;
}

/** Where the title of the handoff came from. */
export type CreatorHandoffTitleSource = "creator" | "derived";

/** What a creator is handed. */
export interface CreatorHandoff {
  readonly kind: "narralens.creator_handoff@1.0";
  readonly status: CreatorHandoffStatus;
  readonly title: string;
  /** Whether the title was stated by the creator or derived from the delivery. */
  readonly title_source: CreatorHandoffTitleSource;
  readonly project_id: string;
  readonly snapshot_id: string;
  readonly job_id: string | null;
  readonly delivery_id: string | null;
  readonly attempt: number | null;
  readonly published_at: string | null;
  readonly source_digest: string | null;
  readonly render_config_digest: string | null;
  readonly engine: { readonly engine_id: string; readonly engine_version: string } | null;
  /** The film. `null` unless the delivery is ready: a blocked delivery has nothing to hand over. */
  readonly media: CreatorHandoffMedia | null;
  /** Everything a creator can actually obtain. The film is in here too. */
  readonly attachments: readonly CreatorHandoffAttachment[];
  /** What is in the package but cannot be obtained, and why. */
  readonly not_obtainable: readonly CreatorHandoffAttachment[];
  readonly qc: CreatorHandoffQc;
  readonly notes: readonly string[];
  /** SHA-256 of the canonical JSON of everything above. The same input gives the same digest. */
  readonly handoff_digest: string;
}

/** What the handoff is built from: the manifest, or the contract's projection of one. */
export type CreatorHandoffInput = DeliveryManifest | Delivery;

/** The reason strings the handoff uses. They are stable, so a caller may match on them. */
export const HANDOFF_WITHHELD_REASONS = Object.freeze({
  /** Quality-control evidence. It belongs to the checks, not to the creator's attachments. */
  qcEvidence: "QC_EVIDENCE_NOT_AN_ATTACHMENT",
  /** The delivery is not ready, so there is nothing to hand over at all. */
  deliveryNotReady: "DELIVERY_NOT_READY",
  /**
   * The supplement was never judged against the published package.
   *
   * This is what a handoff says when it is built from a bare manifest, with no session
   * and no package to judge against. It is not the same thing as a supplement the
   * published-attachment service refused, and it is not the same thing as a supplement
   * that no route serves.
   */
  attachmentNotJudged: "ATTACHMENT_NOT_JUDGED",
  /**
   * The reasons the published-attachment service gives.
   *
   * They are the service's own strings, spread in rather than copied, so the note and
   * the service that serves the attachment cannot drift apart.
   */
  ...ATTACHMENT_UNAVAILABLE_REASONS,
});

/**
 * The judgement of the published attachments of one delivery.
 *
 * It is the verdict of the published-attachment service — the same service the
 * workbench's attachment button goes through — and it is the only thing that decides
 * whether a supplement is offered. A handoff built without one says so, rather than
 * guessing.
 */
export type CreatorHandoffAttachmentJudgement = DeliveryAttachmentJudgement;

/**
 * The published-attachment service, as the handoff uses it.
 *
 * The service is asked once for the whole delivery, not once per supplement: the
 * delivery is read once, through the production reader, and every supplement is judged
 * against that one verified result — so the film is never hashed once per reference.
 */
export interface CreatorHandoffAttachmentJudge {
  judge(input: DeliveryAttachmentJudgementInput): Promise<DeliveryAttachmentJudgement>;
}

/**
 * Whether a value is the contract's `Delivery` projection rather than a bare manifest.
 *
 * The two shapes are told apart by the fields only the projection has. Anything else —
 * a manifest with a stray field, a `null`, a string — is refused rather than guessed at.
 */
function isDeliveryProjection(value: unknown): value is Delivery {
  return typeof value === "object"
    && value !== null
    && Object.hasOwn(value, "state")
    && Object.hasOwn(value, "job_id");
}

/**
 * Remove absolute paths and credentials from a string.
 *
 * The patterns are ordered, and each one is deliberately narrow: over-redaction would
 * eat the identifiers the note exists to carry — a frame rate is `30/1`, a resolution is
 * `1920×1080`, and neither is a path. What is removed is what a public note must not
 * carry: drive and UNC paths, absolute POSIX paths, `scheme://host` locations, labelled
 * credentials, bearer tokens, and this Host's own download and package tokens.
 */
export function redactPublicText(text: string): string {
  let redacted = text;
  // A drive path or a UNC path. The drive letter has to start a word, so `1920x1080`
  // and a ratio like `30/1` are not touched.
  redacted = redacted.replace(/\b[A-Za-z]:[\\/][^\s"'<>|)]*/gu, "[path]");
  redacted = redacted.replace(/\\\\[^\s\\]+(?:\\[^\s"'<>|)]*)+/gu, "[path]");
  // A URL: a scheme, `://`, and the location that follows it.
  redacted = redacted.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>|)]*/giu, "[location]");
  // An absolute POSIX path. The leading slash has to follow a boundary or start the
  // string, and at least one segment has to follow it, so `mp4 / h264` and `30/1` stay.
  redacted = redacted.replace(/(^|[\s"'=(\[])\/[A-Za-z0-9._-]+(?:\/[^\s"'<>|)]*)*/gu, "$1[path]");
  // Credentials that are labelled, and bearer tokens that are not.
  redacted = redacted.replace(/\b(?:bearer|basic)\s+[A-Za-z0-9._~+/=-]{4,}/giu, "[credential]");
  redacted = redacted.replace(
    /\b(?:token|secret|password|passwd|api[_-]?key|access[_-]?key|authorization|credential)\b\s*[:=]\s*[^\s,;)"']+/giu,
    "[credential]",
  );
  redacted = redacted.replace(/\bsk-[A-Za-z0-9_-]{8,}/gu, "[credential]");
  // This Host's own tokens. They are not paths and not labelled, so they are named here.
  redacted = redacted.replace(/\bdl_[A-Za-z0-9_-]{1,60}\b/gu, "[download-reference]");
  redacted = redacted.replace(/\bpkg_[A-Za-z0-9_-]{1,60}\b/gu, "[package-reference]");
  return redacted;
}

function isBlocked(item: QCItem): boolean {
  return item.status === "block";
}

function isWarning(item: QCItem): boolean {
  return item.status === "warn";
}

/** The quality control of a manifest. */
function qcOf(items: readonly QCItem[]): CreatorHandoffQc {
  const blockedBy = items.filter(isBlocked).map((item) => item.id);
  const warnings = items.filter(isWarning).map((item) => item.id);
  let conclusion: CreatorHandoffQcConclusion;
  if (blockedBy.length > 0) conclusion = "blocked";
  else if (items.length === 0) conclusion = "not_recorded";
  else if (warnings.length > 0) conclusion = "passed_with_warnings";
  else conclusion = "passed";
  return {
    conclusion,
    items: items.map((item) => ({
      id: item.id,
      status: item.status,
      reason: item.reason,
      evidence: item.evidence_ref === null
        ? null
        : { ref_id: item.evidence_ref.id, version: item.evidence_ref.version, sha256: item.evidence_ref.sha256 },
    })),
    blocked_by: blockedBy,
    warnings,
  };
}

function attachmentOf(
  ref: Ref,
  kind: CreatorHandoffAttachment["kind"],
  role: string | null,
  obtainable: boolean,
  withheldReason: string | null,
  downloadRef: string | null,
  ordinal: number | null = null,
): CreatorHandoffAttachment {
  return {
    ref_id: ref.id,
    version: ref.version,
    sha256: ref.sha256,
    kind,
    role,
    obtainable,
    withheld_reason: withheldReason,
    download_ref: downloadRef,
    ordinal,
  };
}

function fpsText(numerator: number, denominator: number): string {
  return denominator === 1 ? `${numerator} fps` : `${numerator}/${denominator} fps`;
}

function titleOf(status: CreatorHandoffStatus, projectId: string, manifest: DeliveryManifest | null): string {
  if (status === "ready" && manifest !== null) {
    const spec = manifest.render_spec;
    return `成片交付说明 · ${projectId} · ${spec.width}×${spec.height} · ${fpsText(spec.fps_numerator, spec.fps_denominator)}`;
  }
  if (status === "blocked") return `交付受阻 · ${projectId}`;
  if (status === "failed") return `交付失败 · ${projectId}`;
  return `交付进行中 · ${projectId}`;
}

/**
 * The title the creator stated, when this delivery may carry one.
 *
 * A delivery that was made has a title: the creator's own statement, read at the exact
 * question and answer versions its own run was bound to. A delivery that did not happen —
 * blocked, failed, still running — has no title to state, so it keeps the title that
 * says what did happen.
 */
function creatorTitleOf(
  status: CreatorHandoffStatus,
  binding: CreatorHandoffTitleBinding | null,
): string | null {
  if (status !== "ready" || binding === null) return null;
  const title = binding.title.trim();
  return title.length === 0 ? null : title;
}

/**
 * Build the handoff of one delivery.
 *
 * The input is checked against the frozen contract before anything is read out of it: a
 * value that is neither a `DeliveryManifest` nor a `Delivery` is refused, and so is one
 * that the schema refuses. Nothing here opens a file or asks a service anything, so the
 * handoff can be produced for a delivery whose package has since been moved — and it
 * says, in its notes, that it did not verify the package.
 *
 * The judgement is the verdict of the published-attachment service, and it is optional:
 * without one, no supplement is offered, because nothing has been proven about it.
 * With one, a supplement is offered only when that service says it can be obtained, and
 * a judgement made against a different manifest is refused in full — a delivery that has
 * moved on is not one whose attachments may be promised.
 *
 * The title binding is optional in the same way: it is the title a durable chain of
 * facts proved for this delivery's own run, and without one the title is derived from
 * the delivery. It is not a title the caller may choose — a caller that has no proof has
 * no title to give.
 */
export function buildCreatorHandoff(
  input: CreatorHandoffInput,
  judgement?: CreatorHandoffAttachmentJudgement | null,
  title?: CreatorHandoffTitleBinding | null,
): CreatorHandoff {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new CreatorHandoffError("HANDOFF_INPUT_UNRECOGNIZED", "the handoff is built from a delivery manifest or a delivery, and this is neither");
  }

  let delivery: Delivery | null = null;
  let manifest: DeliveryManifest | null;
  try {
    if (isDeliveryProjection(input)) {
      delivery = validateAgentDefinition<Delivery>("Delivery", input);
      manifest = delivery.manifest;
    } else {
      manifest = validateDeliveryManifest(input);
    }
  } catch (error) {
    throw new CreatorHandoffError("HANDOFF_CONTRACT_REFUSED", `the delivery does not satisfy the contract: ${String((error as Error).message)}`);
  }

  const projectId = delivery !== null ? delivery.project_id : (manifest as DeliveryManifest).project_id;
  const snapshotId = delivery !== null ? delivery.snapshot_id : (manifest as DeliveryManifest).snapshot_id;
  let qc = qcOf(manifest === null ? [] : manifest.qc);
  const notes: string[] = [];

  // The record's own verdict is a fact too. A record that says the quality control is
  // blocked is not made passable by a manifest that happens to carry no blocking item,
  // and a record that says it has not finished is not "not recorded".
  if (delivery !== null && delivery.qc === "blocked" && qc.conclusion !== "blocked") {
    qc = { ...qc, conclusion: "blocked" };
    notes.push("交付记录将质检标为受阻。");
  } else if (delivery !== null && delivery.qc === "pending" && qc.conclusion === "not_recorded") {
    qc = { ...qc, conclusion: "pending" };
  }

  let status: CreatorHandoffStatus;
  if (delivery === null) {
    // A manifest on its own says what was published and what was checked; it does not say
    // that the package is still on the disk, so the handoff says so rather than implying it.
    status = qc.conclusion === "blocked" ? "blocked" : "ready";
    notes.push("本说明只依据交付清单生成，未核验交付包是否仍已发布。");
  } else if (delivery.state === "preparing") {
    status = "pending";
  } else if (delivery.state === "failed") {
    status = "failed";
  } else if (delivery.state === "blocked") {
    status = "blocked";
  } else {
    status = "ready";
  }

  // A manifest that carries a blocking check is never handed over, whatever the record
  // says about the delivery's state. The two disagreeing is itself a fact worth reporting.
  if (qc.conclusion === "blocked" && status === "ready") {
    status = "blocked";
    notes.push(`交付清单带有阻塞质检项（${qc.blocked_by.join("、")}），本说明不提供成片。`);
  }

  // A ready delivery whose record and manifest do not describe the same delivery is not
  // a delivery: the existing gate decides, and the handoff does not second-guess it.
  if (delivery !== null && status === "ready" && manifest !== null && !recordMatchesManifest(delivery, manifest)) {
    status = "blocked";
    notes.push("交付记录与其清单描述的不是同一份交付，本说明不提供成片。");
  }

  if (delivery !== null && delivery.state !== "ready" && delivery.state !== "preparing" && manifest === null) {
    notes.push(`交付状态为 ${delivery.state}，没有可提供的成片。`);
  }
  if (qc.conclusion === "not_recorded") {
    notes.push("清单未记录质检项，本说明不声称成片已通过检查。");
  }
  if (qc.conclusion === "pending") {
    notes.push("质检尚未完成。");
  }

  const media: CreatorHandoffMedia | null = status === "ready" && manifest !== null
    ? {
      ref_id: manifest.media_ref.id,
      version: manifest.media_ref.version,
      sha256: manifest.media_ref.sha256,
      container: manifest.render_spec.container,
      video_codec: manifest.render_spec.video_codec,
      audio_codec: manifest.render_spec.audio_codec,
      width: manifest.render_spec.width,
      height: manifest.render_spec.height,
      fps_numerator: manifest.render_spec.fps_numerator,
      fps_denominator: manifest.render_spec.fps_denominator,
      download_ref: manifest.download_ref,
    }
    : null;

  const attachments: CreatorHandoffAttachment[] = [];
  const notObtainable: CreatorHandoffAttachment[] = [];
  if (manifest !== null) {
    if (media !== null) {
      // The film is the one thing a route serves, through the delivery's download reference.
      attachments.push(attachmentOf(manifest.media_ref, "media", "media", true, null, manifest.download_ref));
    } else {
      notObtainable.push(attachmentOf(manifest.media_ref, "media", "media", false, HANDOFF_WITHHELD_REASONS.deliveryNotReady, null));
    }
    // A supplement reference carries no role, so the role stays null. What decides
    // whether it is offered is the published-attachment service's verdict, taken in this
    // session against this very manifest and this immutable package. The verdict is one
    // for the whole delivery, so the film is not hashed once per supplement.
    const judged = judgement ?? null;
    // A judgement made against another manifest is a judgement of a delivery that has
    // moved on. Nothing it says may be promised about this one.
    const stale = judged !== null
      && judged.manifest !== null
      && canonicalDigest(judged.manifest) !== canonicalDigest(manifest);
    manifest.supplement_refs.forEach((supplement, index) => {
      const ordinal = index + 1;
      const verdict: DeliveryAttachmentVerdict | null = stale ? null : judged?.verdicts.get(supplement.id) ?? null;
      if (verdict !== null && verdict.obtainable) {
        attachments.push(attachmentOf(supplement, "supplement", null, true, null, verdict.ref, ordinal));
        return;
      }
      const reason = verdict !== null && !verdict.obtainable
        ? verdict.reason
        : stale
          ? HANDOFF_WITHHELD_REASONS.packageChanged
          : HANDOFF_WITHHELD_REASONS.attachmentNotJudged;
      notObtainable.push(attachmentOf(supplement, "supplement", null, false, reason, null, ordinal));
    });
    // The probe and the decode log are the evidence of the checks, not attachments.
    notObtainable.push(attachmentOf(manifest.ffprobe_ref, "qc_evidence", "ffprobe", false, HANDOFF_WITHHELD_REASONS.qcEvidence, null));
    notObtainable.push(attachmentOf(manifest.full_decode_ref, "qc_evidence", "full_decode", false, HANDOFF_WITHHELD_REASONS.qcEvidence, null));
  }

  const creatorTitle = creatorTitleOf(status, title ?? null);
  const body = {
    kind: "narralens.creator_handoff@1.0" as const,
    status,
    title: creatorTitle ?? titleOf(status, projectId, manifest),
    title_source: creatorTitle === null ? ("derived" as const) : ("creator" as const),
    project_id: projectId,
    snapshot_id: snapshotId,
    job_id: delivery === null ? null : delivery.job_id,
    delivery_id: manifest === null ? null : manifest.delivery_id,
    attempt: manifest === null ? null : manifest.attempt,
    published_at: manifest === null ? null : manifest.published_at,
    source_digest: manifest === null ? null : manifest.source_digest,
    render_config_digest: manifest === null ? null : manifest.render_config_digest,
    engine: manifest === null
      ? null
      : { engine_id: manifest.render_spec.engine_id, engine_version: manifest.render_spec.engine_version },
    media,
    attachments,
    not_obtainable: notObtainable,
    qc,
    notes,
  };

  const handoffDigest = createHash("sha256").update(canonicalJson(body), "utf8").digest("hex");
  return { ...body, handoff_digest: handoffDigest };
}

const STATUS_TEXT: Readonly<Record<CreatorHandoffStatus, string>> = Object.freeze({
  ready: "可交付",
  blocked: "受阻",
  failed: "失败",
  pending: "进行中",
});

const CONCLUSION_TEXT: Readonly<Record<CreatorHandoffQcConclusion, string>> = Object.freeze({
  passed: "通过",
  passed_with_warnings: "通过，但有需要人工确认的提示",
  blocked: "未通过：存在阻塞项",
  pending: "尚未完成",
  not_recorded: "清单未记录质检项",
});

/**
 * What a supplement is called in the note.
 *
 * It is the number it holds among the delivery's supplements, which is the number the
 * workbench's attachment button carries. It is never a role: the manifest does not
 * record one, and a note that invented "字幕" or "封面" from a file name would be
 * promising a file that is not there.
 */
function supplementLabel(attachment: CreatorHandoffAttachment): string {
  return attachment.ordinal === null ? "附件" : `附件 ${attachment.ordinal}`;
}

/**
 * Why a supplement is not offered, in words a creator can act on.
 *
 * The reasons are told apart on purpose. A file whose type the Host does not serve, a
 * delivery that is not ready and a delivery that is not the reader's are three different
 * situations, and a creator who is told only "not available" cannot tell which one they
 * are in.
 */
const WITHHELD_REASON_TEXT: Readonly<Record<string, string>> = Object.freeze({
  [HANDOFF_WITHHELD_REASONS.attachmentNotJudged]: "本说明未核验它当前是否可取。",
  [HANDOFF_WITHHELD_REASONS.notReady]: "交付当前不是就绪的交付，无法取得。",
  [HANDOFF_WITHHELD_REASONS.ownershipMismatch]: "该交付不属于当前会话，无法取得。",
  [HANDOFF_WITHHELD_REASONS.typeNotOffered]: "该文件类型不在 Host 提供范围内，工作台的附件按钮也不会提供它。",
  [HANDOFF_WITHHELD_REASONS.notInManifest]: "交付清单没有把它列为补充文件。",
  [HANDOFF_WITHHELD_REASONS.packageUnavailable]: "已发布的交付包当前不可用。",
  [HANDOFF_WITHHELD_REASONS.packageChanged]: "交付包与交付清单已不一致。",
  // The same words the workbench's own button says about the same file: one bound and
  // one reason, so that this note cannot promise a file the button cannot fetch.
  [HANDOFF_WITHHELD_REASONS.tooLarge]: attachmentTooLargeText(),
  [HANDOFF_WITHHELD_REASONS.qcEvidence]: "这是质检的原始证明，不是附件。",
});

function withheldReasonText(reason: string | null): string {
  if (reason === null) return "本说明不说明原因。";
  return WITHHELD_REASON_TEXT[reason] ?? "本说明不说明原因。";
}

/**
 * Render the public note of a handoff.
 *
 * This is the text that leaves the Host, so it is the text the redaction exists for: the
 * download reference is not written into it at all, and every free-text string — the
 * quality-control reasons above all — is redacted on the way out. The note is a pure
 * function of the handoff, so the same delivery always produces the same note.
 */
export function renderCreatorHandoffNote(handoff: CreatorHandoff): string {
  const lines: string[] = [];
  const safe = (text: string): string => redactPublicText(text);

  lines.push(`# ${safe(handoff.title)}`);
  lines.push("");
  lines.push(
    handoff.title_source === "creator"
      ? "标题来源：创作者自述。"
      : "标题来源：由交付信息派生。",
  );
  lines.push("");
  lines.push(`状态：${STATUS_TEXT[handoff.status]}`);
  lines.push(`项目：${handoff.project_id}`);
  lines.push(`快照：${handoff.snapshot_id}`);
  if (handoff.delivery_id !== null) {
    lines.push(`交付：${handoff.delivery_id}（第 ${handoff.attempt} 次尝试）`);
  }
  if (handoff.job_id !== null) lines.push(`任务：${handoff.job_id}`);
  if (handoff.published_at !== null) lines.push(`发布于：${handoff.published_at}`);
  if (handoff.source_digest !== null) lines.push(`来源摘要：${handoff.source_digest}`);
  if (handoff.render_config_digest !== null) lines.push(`渲染配置摘要：${handoff.render_config_digest}`);
  if (handoff.engine !== null) lines.push(`引擎：${safe(handoff.engine.engine_id)} ${safe(handoff.engine.engine_version)}`);
  lines.push("");

  lines.push("## 成片");
  if (handoff.media === null) {
    lines.push("本次交付没有可提供的成片。");
  } else {
    const media = handoff.media;
    lines.push(`${media.width}×${media.height} · ${fpsText(media.fps_numerator, media.fps_denominator)} · ${media.container}（${media.video_codec} + ${media.audio_codec}）`);
    lines.push(`文件摘要：${media.sha256}`);
  }
  lines.push("");

  lines.push("## 可取得的附件");
  if (handoff.attachments.length === 0) {
    lines.push("没有可取得的附件。");
  } else {
    for (const attachment of handoff.attachments) {
      if (attachment.kind === "media") {
        lines.push(`- 成片（${attachment.ref_id} v${attachment.version}，${attachment.sha256}）`);
      } else {
        // A supplement is named by its number among the delivery's supplements, which is
        // the number the workbench's attachment button carries. The note points at that
        // button and carries no reference of its own.
        const label = supplementLabel(attachment);
        lines.push(`- ${label}（${attachment.ref_id} v${attachment.version}，${attachment.sha256}）：在工作台「成片与导出」区点「${label}」按钮取得。`);
      }
    }
    lines.push("");
    lines.push("取得方式：向本机 Host 请求下载；下载凭据不写在本说明中。");
  }
  lines.push("");

  const withheld = handoff.not_obtainable.filter((entry) => entry.kind === "supplement");
  if (withheld.length > 0) {
    lines.push("## 未随本说明提供的补充文件");
    const refused = withheld.filter((entry) => entry.withheld_reason !== HANDOFF_WITHHELD_REASONS.attachmentNotJudged);
    // The package's own count of supplements: the ones that are offered are in the
    // attachments above, the ones that are not are here.
    const supplements = handoff.attachments.filter((entry) => entry.kind === "supplement").length + withheld.length;
    if (refused.length > 0) {
      lines.push(`交付包内有 ${supplements} 份补充文件，其中 ${refused.length} 份当前不可取：`);
      lines.push("本说明不描述它们的内容。");
    } else {
      lines.push(`交付包内有 ${supplements} 份补充文件，清单没有记录它们的用途，本说明未核验它们当前是否可取。`);
      lines.push("本说明不描述它们的内容，也不把它们列为附件。");
    }
    for (const entry of withheld) {
      lines.push(`- ${supplementLabel(entry)}（${entry.ref_id} v${entry.version}，${entry.sha256}）：${withheldReasonText(entry.withheld_reason)}`);
    }
    lines.push("");
  }

  lines.push("## 质检结论");
  lines.push(`结论：${CONCLUSION_TEXT[handoff.qc.conclusion]}`);
  if (handoff.qc.blocked_by.length > 0) lines.push(`阻塞项：${handoff.qc.blocked_by.join("、")}`);
  if (handoff.qc.warnings.length > 0) lines.push(`需人工确认：${handoff.qc.warnings.join("、")}`);
  for (const item of handoff.qc.items) {
    lines.push(`- ${item.id}：${item.status} — ${safe(item.reason)}`);
  }
  lines.push("");

  if (handoff.notes.length > 0) {
    lines.push("## 说明");
    for (const note of handoff.notes) lines.push(`- ${safe(note)}`);
    lines.push("");
  }

  lines.push(`本说明摘要：${handoff.handoff_digest}`);
  return `${lines.join("\n")}\n`;
}

/**
 * A delivery read that carried the receipt it was read from.
 *
 * The receipt is the delivery's own body, and it is where the title the delivery froze
 * at its settlement is written. A reader that hands it over is read **once**: the
 * handoff then has the delivery and the facts of that one read, and it never looks the
 * receipt up again in the Job ledger — where a second lookup could by then name
 * another receipt than the one the delivery was authorised with.
 */
export interface CreatorHandoffDeliveryRead {
  readonly delivery: Delivery;
  /** The Job receipt the read was made from. */
  readonly job_receipt?: unknown | null;
}

/** Whether a read handed over the receipt it was made from. */
function isDeliveryRead(value: Delivery | CreatorHandoffDeliveryRead): value is CreatorHandoffDeliveryRead {
  return typeof value === "object" && value !== null && "delivery" in value;
}

/** The reader the Host already uses for `delivery.read`. */
export interface CreatorHandoffDeliveryReader {
  read(projectId: string, jobId: string, principalId: string): Promise<Delivery | CreatorHandoffDeliveryRead>;
}

/**
 * The bound on one note.
 *
 * The note is refused rather than truncated: a cut-off note would drop quality-control
 * facts and then look complete, which is the one thing a release note must never do.
 */
export const HANDOFF_NOTE_MAX_BYTES = 64 * 1024;

/** What the read-only handoff operation answers with. */
export interface CreatorHandoffNote {
  readonly format: "narralens.delivery-handoff-note@1";
  readonly project_id: string;
  readonly job_id: string;
  readonly snapshot_id: string;
  readonly delivery_id: string | null;
  readonly filename: string;
  readonly markdown: string;
  readonly handoff_digest: string;
}

/**
 * Read the public note of one delivery, through the Host's own delivery reader.
 *
 * This is the whole of the read-only handoff operation, and it adds no second authority:
 * the reader decides ownership — a job of another principal or another project is refused
 * there, and that refusal is passed through untouched — and this function only decides
 * whether there is a note to give.
 *
 * When a judge is given, it is the published-attachment service, and it is asked once
 * for the whole delivery: the delivery is read once and every supplement is judged
 * against that one verified result, so the film is never hashed once per supplement.
 * The judge is asked in the same session as the note — the same principal, the same
 * project, the same Job — so a supplement the note calls obtainable is one this session
 * can actually obtain. A judge that fails is treated as a judge that was never asked:
 * no supplement is offered rather than one that cannot be promised.
 *
 * The errors carry the frozen `agent.v1` codes on purpose, so the Host answers with the
 * semantics it already answers with everywhere else: a delivery that is not ready, or
 * that is not this job's, is `NOT_FOUND`; a record whose manifest the handoff refuses is
 * `REVISION_CONFLICT`; a note over the bound is `PAYLOAD_TOO_LARGE`.
 *
 * The title resolver is optional and is asked about this Job only. It answers with the
 * title the delivery's own run proves, or with nothing; a resolver that cannot answer
 * has proven nothing, so the note keeps the title derived from the delivery. The note
 * never carries a title that was not proven.
 *
 * When the reader hands over the receipt of its read, that receipt is passed on to the
 * resolver: the title is read from the very receipt the delivery was authorised with,
 * and not from a second lookup of the Job ledger.
 */
export async function readCreatorHandoffNote(
  reader: CreatorHandoffDeliveryReader,
  projectId: string,
  jobId: string,
  principalId: string,
  judge?: CreatorHandoffAttachmentJudge | null,
  titles?: CreatorHandoffTitleResolver | null,
): Promise<CreatorHandoffNote> {
  const read = await reader.read(projectId, jobId, principalId);
  // A reader that hands over the receipt of its read is read once, and that receipt is
  // the one the title is read from. A reader that hands over only the delivery is read
  // the way it always was.
  const delivery = isDeliveryRead(read) ? read.delivery : read;
  const receipt = isDeliveryRead(read) ? read.job_receipt ?? null : null;
  if (delivery.project_id !== projectId || delivery.job_id !== jobId) {
    throw new CreatorHandoffError("NOT_FOUND", "The delivery is not this job's");
  }
  // A delivery that is not ready gets no note at all, so no answer can carry an
  // attachment for it.
  if (delivery.state !== "ready") {
    throw new CreatorHandoffError("NOT_FOUND", "The delivery is not ready");
  }
  // The judgement of the published attachments, asked for the whole delivery at once.
  let judgement: CreatorHandoffAttachmentJudgement | null = null;
  if (judge != null && delivery.manifest !== null) {
    try {
      judgement = await judge.judge({
        project_id: projectId,
        job_id: jobId,
        principal_id: principalId,
        attachment_ids: delivery.manifest.supplement_refs.map((row) => row.id),
      });
    } catch {
      // A judge that could not answer has proven nothing, so no supplement is offered.
      judgement = null;
    }
  }
  // The title this delivery's own run proves, asked once about this Job.
  let bound: CreatorHandoffTitleBinding | null = null;
  if (titles != null) {
    try {
      bound = await titles.resolve({
        project_id: projectId,
        job_id: jobId,
        principal_id: principalId,
        receipt,
      });
    } catch {
      // A resolver that could not answer has proven nothing, so the delivery keeps the
      // title it derives from its own manifest.
      bound = null;
    }
  }
  let handoff: CreatorHandoff;
  try {
    handoff = buildCreatorHandoff(delivery, judgement, bound);
  } catch (error) {
    // The reader accepted a record the frozen contract refuses to describe. That is a
    // disagreement about what was delivered, never a note worth handing over.
    if (error instanceof CreatorHandoffError) {
      throw new CreatorHandoffError("REVISION_CONFLICT", error.message);
    }
    throw error;
  }
  // The same rule the note itself follows: nothing is offered that cannot be obtained.
  if (handoff.status !== "ready" || handoff.attachments.length === 0) {
    throw new CreatorHandoffError("NOT_FOUND", "The delivery has nothing to hand over");
  }
  const markdown = renderCreatorHandoffNote(handoff);
  if (Buffer.byteLength(markdown, "utf8") > HANDOFF_NOTE_MAX_BYTES) {
    throw new CreatorHandoffError("PAYLOAD_TOO_LARGE", "The note exceeds its bound");
  }
  return {
    format: "narralens.delivery-handoff-note@1",
    project_id: projectId,
    job_id: jobId,
    snapshot_id: handoff.snapshot_id,
    delivery_id: handoff.delivery_id,
    filename: `delivery-handoff-${jobId}.md`,
    markdown,
    handoff_digest: handoff.handoff_digest,
  };
}
