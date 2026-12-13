import type {
  ChapterIndexRead,
  Context,
  Delivery,
  FeedbackAnchorTarget,
  FeedbackCreateOutput,
  FeedbackRead,
  FeedbackResolveOutput,
  HealthRead,
  Meta,
  ReviewDecision,
  WorkflowRun,
  RunAuthorization,
  ReviewPackage,
  ReviewPart,
  Workflow,
} from "../contracts/agent-driven-types.js";
// NL-013 D-06: the chapter feedback DTOs are not part of the nine static browser
// validators, so their shape is checked here, in the browser, before anything is shown.
import {
  readChapterIndexRead,
  readFeedbackCreateOutput,
  readFeedbackRead,
  readFeedbackResolveOutput,
} from "./feedback-contract.js";
// The frozen agent contract's own validator. The app does not keep a second copy of the
// DTO rules: it asks the contract, and an answer that does not satisfy the contract is
// refused instead of being cast into the shape the panel would like.
import { validateAgentDefinition } from "../contracts/agent-workbench-validator.js";
import {
  validateCoverCandidateDescriptor,
  validateCoverSupplementReceipt,
  type CoverCandidateDescriptorV1,
  type CoverSupplementReceiptV1,
} from "../contracts/cover-candidate.js";
import type {WorkflowRoutePorts, WorkflowRouteVersion} from "../contracts/workflow-route-contract.js";
// The public prepared-preview DTOs: one definition, owned by the contract.
import type {
  PreparedPreviewMediaFactsV1,
  PreviewMediaDescriptorV1,
} from "../contracts/prepared-preview.js";
// MEDIA owns the preview receipt, the media facts and the descriptor. They are consumed
// here as they are: this client does not define a second copy of that protocol.
import { GatewayApiError } from "./m5/GatewayApiClient.js";

/**
 * The workbench's client for the agent surface (CR-R1-001 §3).
 *
 * It speaks the *closed* workbench RPC: a surface, an operation and the original input
 * DTO. It never invents a request, never drops a field before the Host's own validator
 * sees it, and never treats a missing producer as an available one.
 *
 * Four rules shape it:
 *
 * - **The project is fixed.** Every call is made for one project, and the Host's own
 *   delegate checks it again. A body that names another project is refused before it
 *   leaves, and a package that names another project is refused before it is sent.
 * - **An answer is checked, not cast.** Every read is validated by the frozen contract's
 *   own validator (`validateAgentDefinition`), and the identity of the answer — project,
 *   run, package, version — is checked against what was asked for.
 * - **An unknown result stays unknown.** A 503 is a missing producer, not a failure and
 *   not a success, and the caller keeps its request key so it can reconcile the same
 *   key instead of issuing a new one.
 * - **A shape this app does not know is refused.** The adjunct asset protocol is read in
 *   its reviewed shape only; no alternative spelling is guessed.
 *
 * The local-asset runtime DTO and its validator belong to BRIDGE; this client sends the
 * registration fields exactly and returns what the Host answered, without copying that
 * protocol into a second one here.
 */

/** The three closed surfaces. */
export type AgentWorkbenchSurface = "agent.v1" | "local-assets.v1" | "workbench.v1";

/** The transport this client speaks over: one closed call. */
export interface WorkbenchUiTransport {
  call(surface: string, operation: string, input: unknown, signal?: AbortSignal): Promise<unknown>;
}

/**
 * The creator handoff note of one delivery, exactly as the Host rendered it.
 *
 * `markdown` is the public note: it carries no path, no credential and no download
 * reference, and it is what a creator receives.
 */
export interface DeliveryHandoffNote {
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
 * The descriptor of one attachment of a published delivery.
 *
 * It carries the file's own name, type, length and digest — the package's facts, never
 * a path — and the reference the bytes are fetched under. The reference is an
 * identifier and not a credential: the Host proves the delivery, the owner and the
 * package again when the bytes are opened.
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
  /** The role the package records, or null when it records none. */
  readonly role: string | null;
  readonly delivery_id: string;
  readonly snapshot_id: string;
}

/**
 * What one personal cover package request answers.
 *
 * It is the receipt of the request, not a commit: the Host published the package and
 * named the candidate set the package holds. The generation is the HOST's own fact —
 * it comes from the run's own review history, and the client never asks for a
 * generation and never names one — so a receipt that carries a generation is a fact
 * about the run, not about the request.
 */
export interface PersonalCoverPackageReceipt {
  readonly format: "narralens.personal-cover-package@1";
  readonly project_id: string;
  readonly run_id: string;
  readonly package_id: string;
  readonly package_version: number;
  readonly package_digest: string;
  readonly candidate_set_id: string;
  readonly candidate_set_digest: string;
  readonly candidate_set_version: number;
  readonly generation: number;
  readonly candidate_generation: number;
  readonly previous_package_id: string | null;
}

/**
 * One narration candidate of this project.
 *
 * A candidate is only a candidate: the bytes sit in the Host's reserved directory of
 * the configured local-material root, where the existing local-asset entry can
 * enumerate them and the operator confirms the import. The answer carries a relative
 * path, a duration, digests and the synthetic marker — never an absolute path, a
 * reference sample, a credential or an upstream message.
 */
export interface NarrationCandidate {
  readonly format: "narralens.narration-candidate@1";
  readonly project_id: string;
  readonly work_unit_id: string;
  readonly state: "ready" | "pending";
  readonly request_sha256: string;
  readonly replayed_submission: boolean | null;
  readonly human_voice_quality_accepted: false;
  readonly candidate: {
    readonly relative_path: string;
    readonly sha256: string;
    readonly bytes: number;
    readonly duration_seconds: number;
    readonly kind: "audio";
    readonly recording_origin: "synthetic";
  } | null;
  readonly next_action: "confirm_import" | "resume_same_work_unit";
}

/**
 * The read-only reconciliation of one narration work unit.
 *
 * `unrecorded` proves nothing was submitted for the key, `awaiting_receipt` is the window
 * in which a submission may or may not have been accepted upstream, and `accepted` means
 * an attributable task is recorded. The answer carries no narration content, no binding
 * and no upstream identifier.
 */
export interface NarrationCandidateStatus {
  readonly format: "narralens.narration-candidate-status@1";
  readonly project_id: string;
  readonly work_unit_id: string;
  readonly state: "unrecorded" | "awaiting_receipt" | "accepted";
  readonly next_action: "restart_same_work_unit" | "read_again" | "resume_same_work_unit";
  /** The short public digest of the Host's current narration binding, or `null` when the
   * Host has no narration configuration at all. A record that already exists stays
   * readable then, so reconciliation is never lost because the provider was switched off. */
  readonly configuration_generation: string | null;
}

/** The frozen source kinds that carry a URI. */
export type LocalAssetSourceKind = "owned" | "generated" | "licensed";

/** The frozen licence statuses. */
export type LocalAssetLicenseStatus = "cleared" | "restricted" | "unknown";

/**
 * The frozen recording origins.
 *
 * `null` is one of the values: the operator may decline to declare an origin, and the
 * Host records that fact. A free-text origin is not one of the values and is refused.
 */
export type LocalAssetRecordingOrigin = "human_recording" | "synthetic" | "unknown" | null;

/** A source that names where the bytes came from. */
export interface LocalAssetUriSource {
  readonly kind: LocalAssetSourceKind;
  readonly label: string;
  readonly uri: string | null;
}

/** A source that names the assets it was derived from. */
export interface LocalAssetDerivedSource {
  readonly kind: "derived";
  readonly label: string;
  readonly lineage: readonly string[];
}

/** The frozen source union. */
export type LocalAssetSource = LocalAssetUriSource | LocalAssetDerivedSource;

export interface LocalAssetLicense {
  readonly status: LocalAssetLicenseStatus;
  readonly label: string;
  readonly commercial_use: boolean;
}

/**
 * The declaration one local asset is registered with.
 *
 * Exactly the declaration: the project, the candidate, the source, the licence and the
 * recording origin. No relative path, no expected digest, no attestation reference —
 * and no request key either: the key is bound to this declaration by the client, so the
 * operator cannot accidentally send the same key for a different declaration.
 */
export interface LocalAssetRegistrationRequest {
  readonly project_id: string;
  readonly candidate_id: string;
  readonly source: LocalAssetSource;
  readonly license: LocalAssetLicense;
  readonly recording_origin: LocalAssetRecordingOrigin;
}

/** The five part kinds of a review package: the frozen contract's own union. */
export type ReviewPartKind = ReviewPart["kind"];

/** The exact input of `workbench.v1/review.part.describe`. */
export interface ReviewPartDescribeInput {
  readonly run_id: string;
  readonly package_id: string;
  readonly package_version: number;
  readonly part_kind: ReviewPartKind;
  readonly artifact_ref: { readonly id: string; readonly version: number; readonly sha256: string };
}

/* -------------------------------------------------------------------------------------- */
/* -------------------------------------------------------------------------------------- */
/* The preview descriptor, as this app sees it on the wire                                    */
/* -------------------------------------------------------------------------------------- */

/**
 * The prepared-preview DTOs are the *public* contract's own.
 *
 * MAIN published `src/contracts/prepared-preview.ts` (CR-R1-002) with the authoritative
 * descriptor, timeline, fact and receipt types, because the app may not depend on
 * `src/host/**` (the frozen dependency-direction rule of
 * `tests/architecture/m2.1-fitness.test.ts`, fitness 1) and MEDIA's own module lives
 * there. The app therefore consumes that one public definition — it does not keep a
 * second copy of the protocol, and it does not check the bytes against a shape of its
 * own.
 */
export type {
  PreparedPreviewMediaFactsV1,
  PreparedPreviewTimelineV1,
  PreviewMediaDescriptorV1,
} from "../contracts/prepared-preview.js";

/** A failure that is not a failure of the call, but a missing producer. */
export function isUnavailable(reason: unknown): boolean {
  return reason instanceof GatewayApiError && reason.status === 503;
}

/** The reason a call could not be made, told truthfully. */
export function unavailableReason(reason: unknown): string {
  if (reason instanceof GatewayApiError) return reason.message;
  if (reason instanceof Error) return reason.message;
  return "工作台观察暂不可用。";
}

/* -------------------------------------------------------------------------------------- */
/* The adjunct asset-inventory protocol, in its reviewed shape only                          */
/* -------------------------------------------------------------------------------------- */

/**
 * The adjunct `asset-inventory@1` protocol.
 *
 * The runtime DTO and its validator belong to BRIDGE (`contracts/agent-workbench-ui-v1.registry.json`
 * and the Host's own dispatcher) and they are not in this checkout. So what follows
 * checks the *reviewed* adjunct schema
 * (`docs/execution/A/relaunch-20261111/contracts/asset-inventory-v1.schema.json`) exactly:
 * the field names are `items` for both listings, the candidate carries `display_name`,
 * the inventory item carries `source_label` and `license`, and no alternative spelling
 * is accepted.
 *
 * A shape that is not the reviewed one is a refusal — never an empty list that would
 * look like "there is nothing there".
 */

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
/** A media type: a bounded, printable string. The schema does not narrow it further. */
const MEDIA_TYPE_PATTERN = /^[^\u0000-\u001F]{1,128}$/;
const CURSOR_PATTERN = /^[\S\s]{1,2048}$/;
const MEDIA_EXTENSIONS = ["mp4", "wav", "m4a", "mp3", "flac", "ogg"] as const;
const RECORDING_ORIGINS = ["human_recording", "synthetic", "unknown"] as const;
const LICENSE_STATUSES = ["cleared", "restricted", "unknown"] as const;

/**
 * The read input of the adjunct listing routes (CR-R1-002).
 *
 * The input has exactly three optional keys and no others: the project (which must be
 * the delegate's own project), the page size and the cursor. There is no filter, no
 * path, no root and no extra field: a request that carries anything else is refused by
 * the Host's own validator.
 */
export interface LocalAssetsPageRequest {
  /** The cursor of the page to read. Without one, the first page is read. */
  readonly cursor?: string | null;
  /** How many items the page may hold: 1 to 64. The Host's own default is 32. */
  readonly limit?: number;
}

/** One controlled candidate the panel may offer. */
export interface LocalAssetCandidate {
  readonly candidate_id: string;
  readonly display_name: string;
  readonly kind: "video" | "audio";
  readonly bytes: number;
  readonly expires_at: string;
}

/** The reviewed `SourceFileListing`. */
export interface SourceFileListing {
  readonly project_id: string;
  readonly candidates: readonly LocalAssetCandidate[];
  readonly cursor_next: string | null;
}

/** The measured media facts of one registered asset. */
export interface LocalAssetMediaFacts {
  readonly kind: "video" | "audio";
  readonly media_type: string;
  readonly extension: string;
  readonly duration_frames: number;
  readonly duration_ms: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly sample_rate: number | null;
  readonly channels: number | null;
  readonly codec: string;
}

/** One registered asset, in the reviewed `InventoryItem` shape. */
export interface LocalAssetInventoryItem {
  readonly asset_id: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly registration_digest: string;
  readonly media: LocalAssetMediaFacts;
  readonly rights_ref: { readonly id: string; readonly version: number; readonly sha256: string };
  readonly source_label: string;
  readonly license: LocalAssetLicense;
  readonly recording_origin: LocalAssetRecordingOrigin;
}

/** The reviewed `Inventory`. */
export interface AssetInventory {
  readonly project_id: string;
  readonly items: readonly LocalAssetInventoryItem[];
  readonly cursor_next: string | null;
}

/**
 * The controlled candidates, in the reviewed `SourceFileListing` shape.
 *
 * The listing carries `items`, not `candidates` and not `files`, and a candidate is
 * named by `display_name`. A listing in any other shape is refused: a wrong shape must
 * not look like an empty shelf.
 */
export function readSourceFileListing(value: unknown): SourceFileListing {
  const record = requireRecord(value, "INVALID_SOURCE_FILE_LISTING");
  requireExactKeys(record, ["format", "project_id", "items", "cursor_next"], "INVALID_SOURCE_FILE_LISTING");
  if (record.format !== "narralens.local-source-files@1") throw new Error("INVALID_SOURCE_FILE_LISTING");
  if (typeof record.project_id !== "string" || !ID_PATTERN.test(record.project_id)) {
    throw new Error("INVALID_SOURCE_FILE_LISTING");
  }
  const items = requireArray(record.items, "INVALID_SOURCE_FILE_LISTING");
  if (items.length > 64) throw new Error("INVALID_SOURCE_FILE_LISTING");
  const candidates = items.map((item) => readSourceCandidate(item));
  return { project_id: record.project_id, candidates, cursor_next: readCursor(record.cursor_next) };
}

/** The registered assets, in the reviewed `Inventory` shape. */
export function readAssetInventory(value: unknown): AssetInventory {
  const record = requireRecord(value, "INVALID_ASSET_INVENTORY");
  requireExactKeys(record, ["format", "project_id", "items", "cursor_next"], "INVALID_ASSET_INVENTORY");
  if (record.format !== "narralens.asset-inventory@1") throw new Error("INVALID_ASSET_INVENTORY");
  if (typeof record.project_id !== "string" || !ID_PATTERN.test(record.project_id)) {
    throw new Error("INVALID_ASSET_INVENTORY");
  }
  const items = requireArray(record.items, "INVALID_ASSET_INVENTORY");
  if (items.length > 64) throw new Error("INVALID_ASSET_INVENTORY");
  return {
    project_id: record.project_id,
    items: items.map((item) => readInventoryItem(item)),
    cursor_next: readCursor(record.cursor_next),
  };
}

/**
 * The candidates of one listing.
 *
 * A thin wrapper over {@link readSourceFileListing}, kept because the panel only needs
 * the candidates themselves.
 */
export function readCandidates(value: unknown): readonly LocalAssetCandidate[] {
  return readSourceFileListing(value).candidates;
}

/**
 * The items of one inventory.
 *
 * A thin wrapper over {@link readAssetInventory}, kept because the panel only needs the
 * items themselves.
 */
export function readInventoryItems(value: unknown): readonly LocalAssetInventoryItem[] {
  return readAssetInventory(value).items;
}

function readSourceCandidate(value: unknown): LocalAssetCandidate {
  const record = requireRecord(value, "INVALID_SOURCE_FILE_LISTING");
  requireExactKeys(record, ["candidate_id", "display_name", "kind", "bytes", "expires_at"], "INVALID_SOURCE_FILE_LISTING");
  if (typeof record.candidate_id !== "string" || !ID_PATTERN.test(record.candidate_id)) {
    throw new Error("INVALID_SOURCE_FILE_LISTING");
  }
  if (typeof record.display_name !== "string" || record.display_name.length < 1 || record.display_name.length > 256) {
    throw new Error("INVALID_SOURCE_FILE_LISTING");
  }
  if (record.kind !== "video" && record.kind !== "audio") throw new Error("INVALID_SOURCE_FILE_LISTING");
  if (!Number.isSafeInteger(record.bytes) || (record.bytes as number) < 0) throw new Error("INVALID_SOURCE_FILE_LISTING");
  if (typeof record.expires_at !== "string" || !isDateTime(record.expires_at)) {
    throw new Error("INVALID_SOURCE_FILE_LISTING");
  }
  return {
    candidate_id: record.candidate_id,
    display_name: record.display_name,
    kind: record.kind,
    bytes: record.bytes as number,
    expires_at: record.expires_at,
  };
}

function readInventoryItem(value: unknown): LocalAssetInventoryItem {
  const record = requireRecord(value, "INVALID_ASSET_INVENTORY");
  requireExactKeys(record, [
    "asset_id", "sha256", "bytes", "registration_digest", "media", "rights_ref",
    "source_label", "license", "recording_origin",
  ], "INVALID_ASSET_INVENTORY");
  if (typeof record.asset_id !== "string" || !ID_PATTERN.test(record.asset_id)) throw new Error("INVALID_ASSET_INVENTORY");
  if (typeof record.sha256 !== "string" || !SHA256_PATTERN.test(record.sha256)) throw new Error("INVALID_ASSET_INVENTORY");
  if (!Number.isSafeInteger(record.bytes) || (record.bytes as number) < 0) throw new Error("INVALID_ASSET_INVENTORY");
  if (typeof record.registration_digest !== "string" || !SHA256_PATTERN.test(record.registration_digest)) {
    throw new Error("INVALID_ASSET_INVENTORY");
  }
  if (typeof record.source_label !== "string" || record.source_label.length > 2000) {
    throw new Error("INVALID_ASSET_INVENTORY");
  }
  const license = requireRecord(record.license, "INVALID_ASSET_INVENTORY");
  requireExactKeys(license, ["status", "label", "commercial_use"], "INVALID_ASSET_INVENTORY");
  if (typeof license.status !== "string" || !(LICENSE_STATUSES as readonly string[]).includes(license.status)) {
    throw new Error("INVALID_ASSET_INVENTORY");
  }
  if (typeof license.label !== "string" || license.label.length < 1 || license.label.length > 2000) {
    throw new Error("INVALID_ASSET_INVENTORY");
  }
  if (typeof license.commercial_use !== "boolean") throw new Error("INVALID_ASSET_INVENTORY");
  const origin = record.recording_origin;
  if (origin !== null && !(typeof origin === "string" && (RECORDING_ORIGINS as readonly string[]).includes(origin))) {
    throw new Error("INVALID_ASSET_INVENTORY");
  }
  const rights = requireRecord(record.rights_ref, "INVALID_ASSET_INVENTORY");
  requireExactKeys(rights, ["id", "version", "sha256"], "INVALID_ASSET_INVENTORY");
  if (typeof rights.id !== "string" || !ID_PATTERN.test(rights.id)) throw new Error("INVALID_ASSET_INVENTORY");
  if (rights.version !== 1) throw new Error("INVALID_ASSET_INVENTORY");
  if (typeof rights.sha256 !== "string" || !SHA256_PATTERN.test(rights.sha256)) throw new Error("INVALID_ASSET_INVENTORY");
  return {
    asset_id: record.asset_id,
    sha256: record.sha256,
    bytes: record.bytes as number,
    registration_digest: record.registration_digest,
    media: readMediaFacts(record.media),
    rights_ref: { id: rights.id, version: 1, sha256: rights.sha256 },
    source_label: record.source_label,
    license: {
      status: license.status as LocalAssetLicenseStatus,
      label: license.label,
      commercial_use: license.commercial_use,
    },
    recording_origin: origin as LocalAssetRecordingOrigin,
  };
}

function readMediaFacts(value: unknown): LocalAssetMediaFacts {
  const record = requireRecord(value, "INVALID_ASSET_INVENTORY");
  requireExactKeys(record, [
    "kind", "media_type", "extension", "duration_frames", "duration_ms",
    "width", "height", "sample_rate", "channels", "codec",
  ], "INVALID_ASSET_INVENTORY");
  if (record.kind !== "video" && record.kind !== "audio") throw new Error("INVALID_ASSET_INVENTORY");
  if (typeof record.media_type !== "string" || !MEDIA_TYPE_PATTERN.test(record.media_type)) {
    throw new Error("INVALID_ASSET_INVENTORY");
  }
  if (typeof record.extension !== "string" || !(MEDIA_EXTENSIONS as readonly string[]).includes(record.extension)) {
    throw new Error("INVALID_ASSET_INVENTORY");
  }
  for (const key of ["duration_frames", "duration_ms"] as const) {
    if (!Number.isSafeInteger(record[key]) || (record[key] as number) < 0) throw new Error("INVALID_ASSET_INVENTORY");
  }
  for (const key of ["width", "height", "sample_rate", "channels"] as const) {
    const entry = record[key];
    if (entry !== null && (!Number.isSafeInteger(entry) || (entry as number) < 0)) {
      throw new Error("INVALID_ASSET_INVENTORY");
    }
  }
  if (typeof record.codec !== "string" || record.codec.length > 128) throw new Error("INVALID_ASSET_INVENTORY");
  return {
    kind: record.kind,
    media_type: record.media_type,
    extension: record.extension,
    duration_frames: record.duration_frames as number,
    duration_ms: record.duration_ms as number,
    width: record.width as number | null,
    height: record.height as number | null,
    sample_rate: record.sample_rate as number | null,
    channels: record.channels as number | null,
    codec: record.codec,
  };
}

function readCursor(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !CURSOR_PATTERN.test(value)) throw new Error("INVALID_CURSOR");
  return value;
}

function requireRecord(value: unknown, code: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error(code);
  return value as Record<string, unknown>;
}

function requireArray(value: unknown, code: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(code);
  return value;
}

/** The reviewed shapes do not carry unknown fields: an extra field is a refusal. */
function requireExactKeys(record: Record<string, unknown>, keys: readonly string[], code: string): void {
  for (const key of Object.keys(record)) {
    if (!keys.includes(key)) throw new Error(code);
  }
  for (const key of keys) {
    if (!Object.hasOwn(record, key)) throw new Error(code);
  }
}

function isDateTime(value: string): boolean {
  return value.length > 0 && !Number.isNaN(Date.parse(value));
}

/* -------------------------------------------------------------------------------------- */
/* The preview descriptor, in the shape CR-R1-001 §8 froze                                     */
/* -------------------------------------------------------------------------------------- */

/**
 * The preview descriptor, checked field by field.
 *
 * CR-R1-001 §8 froze the descriptor's fields exactly, and the media facts are a
 * discriminated union: a video carries its measured frame rate and frame count, an audio
 * carries its sample facts, and a text or JSON product carries neither. An answer whose
 * `format` matches but whose body does not is refused — the format alone proves
 * nothing.
 */
export function readPreviewMediaDescriptor(value: unknown): PreviewMediaDescriptorV1 {
  const record = requireRecord(value, "INVALID_MEDIA_DESCRIPTOR");
  requireExactKeys(record, [
    "format", "project_id", "run_id", "package_id", "package_version", "package_digest",
    "part", "receipt_digest", "object_id", "content_type", "bytes", "sha256", "timeline",
    "media_facts",
  ], "INVALID_MEDIA_DESCRIPTOR");
  if (record.format !== "narralens.review-media-descriptor@1") throw new Error("INVALID_MEDIA_DESCRIPTOR");
  for (const key of ["project_id", "run_id", "package_id"] as const) {
    if (typeof record[key] !== "string" || !ID_PATTERN.test(record[key] as string)) {
      throw new Error("INVALID_MEDIA_DESCRIPTOR");
    }
  }
  if (!Number.isSafeInteger(record.package_version) || (record.package_version as number) < 1) {
    throw new Error("INVALID_MEDIA_DESCRIPTOR");
  }
  for (const key of ["package_digest", "receipt_digest", "sha256"] as const) {
    if (typeof record[key] !== "string" || !SHA256_PATTERN.test(record[key] as string)) {
      throw new Error("INVALID_MEDIA_DESCRIPTOR");
    }
  }
  if (typeof record.object_id !== "string" || !ID_PATTERN.test(record.object_id)) {
    throw new Error("INVALID_MEDIA_DESCRIPTOR");
  }
  if (typeof record.content_type !== "string" || !MEDIA_TYPE_PATTERN.test(record.content_type)) {
    throw new Error("INVALID_MEDIA_DESCRIPTOR");
  }
  if (!Number.isSafeInteger(record.bytes) || (record.bytes as number) < 0) throw new Error("INVALID_MEDIA_DESCRIPTOR");
  const part = readDescriptorPart(record.part);
  const timeline = readTimeline(record.timeline);
  const facts = readMediaFactsUnion(record.media_facts);
  return {
    format: "narralens.review-media-descriptor@1",
    project_id: record.project_id as string,
    run_id: record.run_id as string,
    package_id: record.package_id as string,
    package_version: record.package_version as number,
    package_digest: record.package_digest as string,
    part,
    receipt_digest: record.receipt_digest as string,
    object_id: record.object_id as string,
    content_type: record.content_type as string,
    bytes: record.bytes as number,
    sha256: record.sha256 as string,
    timeline,
    media_facts: facts,
  };
}

function readDescriptorPart(value: unknown): ReviewPart {
  const record = requireRecord(value, "INVALID_MEDIA_DESCRIPTOR");
  requireExactKeys(record, ["kind", "artifact_ref", "download_ref"], "INVALID_MEDIA_DESCRIPTOR");
  const kinds = ["preview", "narration", "subtitles", "shot_summary", "rights_quality"];
  if (typeof record.kind !== "string" || !kinds.includes(record.kind)) throw new Error("INVALID_MEDIA_DESCRIPTOR");
  const ref = requireRecord(record.artifact_ref, "INVALID_MEDIA_DESCRIPTOR");
  requireExactKeys(ref, ["id", "version", "sha256"], "INVALID_MEDIA_DESCRIPTOR");
  if (typeof ref.id !== "string" || !ID_PATTERN.test(ref.id)) throw new Error("INVALID_MEDIA_DESCRIPTOR");
  if (!Number.isSafeInteger(ref.version) || (ref.version as number) < 1) throw new Error("INVALID_MEDIA_DESCRIPTOR");
  if (typeof ref.sha256 !== "string" || !SHA256_PATTERN.test(ref.sha256)) throw new Error("INVALID_MEDIA_DESCRIPTOR");
  const download = record.download_ref;
  if (download !== null && (typeof download !== "string" || !ID_PATTERN.test(download))) {
    throw new Error("INVALID_MEDIA_DESCRIPTOR");
  }
  return {
    kind: record.kind as ReviewPart["kind"],
    artifact_ref: { id: ref.id, version: ref.version as number, sha256: ref.sha256 },
    download_ref: download as string | null,
  };
}

function readTimeline(value: unknown): { readonly fps: { readonly num: number; readonly den: number }; readonly frame_count: number } {
  const record = requireRecord(value, "INVALID_MEDIA_DESCRIPTOR");
  requireExactKeys(record, ["fps", "frame_count"], "INVALID_MEDIA_DESCRIPTOR");
  const fps = requireRecord(record.fps, "INVALID_MEDIA_DESCRIPTOR");
  requireExactKeys(fps, ["num", "den"], "INVALID_MEDIA_DESCRIPTOR");
  for (const key of ["num", "den"] as const) {
    if (!Number.isSafeInteger(fps[key]) || (fps[key] as number) <= 0) throw new Error("INVALID_MEDIA_DESCRIPTOR");
  }
  if (!Number.isSafeInteger(record.frame_count) || (record.frame_count as number) < 0) {
    throw new Error("INVALID_MEDIA_DESCRIPTOR");
  }
  return { fps: { num: fps.num as number, den: fps.den as number }, frame_count: record.frame_count as number };
}

function readMediaFactsUnion(value: unknown): PreparedPreviewMediaFactsV1 {
  const record = requireRecord(value, "INVALID_MEDIA_DESCRIPTOR");
  if (record.kind === "video") {
    requireExactKeys(record, ["kind", "fps", "frame_count"], "INVALID_MEDIA_DESCRIPTOR");
    const fps = requireRecord(record.fps, "INVALID_MEDIA_DESCRIPTOR");
    requireExactKeys(fps, ["num", "den"], "INVALID_MEDIA_DESCRIPTOR");
    for (const key of ["num", "den"] as const) {
      if (!Number.isSafeInteger(fps[key]) || (fps[key] as number) <= 0) throw new Error("INVALID_MEDIA_DESCRIPTOR");
    }
    if (!Number.isSafeInteger(record.frame_count) || (record.frame_count as number) <= 0) {
      throw new Error("INVALID_MEDIA_DESCRIPTOR");
    }
    return { kind: "video", fps: { num: fps.num as number, den: fps.den as number }, frame_count: record.frame_count as number };
  }
  if (record.kind === "audio") {
    requireExactKeys(record, ["kind", "sample_rate", "sample_count", "channels"], "INVALID_MEDIA_DESCRIPTOR");
    for (const key of ["sample_rate", "sample_count", "channels"] as const) {
      if (!Number.isSafeInteger(record[key]) || (record[key] as number) <= 0) throw new Error("INVALID_MEDIA_DESCRIPTOR");
    }
    return {
      kind: "audio",
      sample_rate: record.sample_rate as number,
      sample_count: record.sample_count as number,
      channels: record.channels as number,
    };
  }
  if (record.kind === "text") {
    requireExactKeys(record, ["kind"], "INVALID_MEDIA_DESCRIPTOR");
    return { kind: "text" };
  }
  if (record.kind === "json") {
    requireExactKeys(record, ["kind"], "INVALID_MEDIA_DESCRIPTOR");
    return { kind: "json" };
  }
  throw new Error("INVALID_MEDIA_DESCRIPTOR");
}

/* -------------------------------------------------------------------------------------- */
/* The client                                                                                */
/* -------------------------------------------------------------------------------------- */

export class AgentWorkbenchClient {
  /**
   * The request keys of the local-asset declarations this client has sent.
   *
   * A key is bound to the *complete* declaration: the same declaration always reuses
   * the same key — so an unknown result is reconciled with the same key — and a changed
   * declaration is a different request and gets a different key.
   */
  readonly #registrationKeys = new Map<string, string>();

  constructor(private readonly transport: WorkbenchUiTransport, readonly projectId: string) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(projectId)) throw new Error("INVALID_PROJECT_ID");
  }

  async #call<T>(
    surface: AgentWorkbenchSurface,
    operation: string,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const body = await this.transport.call(surface, operation, input, signal);
    return body as T;
  }

  /** The project's current context. */
  async readContext(signal?: AbortSignal): Promise<Context> {
    const value = await this.#call<unknown>("agent.v1", "context.read", { project_id: this.projectId }, signal);
    const context = validateDefinition<Context>("Context", value, "INVALID_CONTEXT");
    if (context.project_id !== this.projectId) throw new Error("INVALID_CONTEXT");
    return context;
  }

  async readDelivery(jobId:string,signal?:AbortSignal):Promise<Delivery>{
    if(!ID_PATTERN.test(jobId))throw new Error('INVALID_JOB_ID');
    const body=await this.#call<unknown>('agent.v1','delivery.read',{project_id:this.projectId,job_id:jobId},signal);
    const delivery=validateDefinition<Delivery>('Delivery',body,'INVALID_DELIVERY');
    if(delivery.project_id!==this.projectId||delivery.job_id!==jobId)throw new Error('INVALID_DELIVERY');return delivery;
  }
  /**
   * The creator handoff note of one ready delivery.
   *
   * The browser sends the Job id and nothing else: no path, no manifest, no digest. The
   * Host reads the delivery through the reader `delivery.read` already uses, so a
   * delivery that is not ready — or not this job's — answers NOT_FOUND and the note is
   * never produced. The answer is checked here as well: a note for another project or
   * another job, or one that is not the reviewed shape, is refused rather than downloaded.
   */
  async readDeliveryHandoff(jobId:string,signal?:AbortSignal):Promise<DeliveryHandoffNote>{
    if(!ID_PATTERN.test(jobId))throw new Error('INVALID_JOB_ID');
    const body=await this.#call<unknown>('workbench.v1','delivery.handoff.read',{job_id:jobId},signal);
    if(body===null||typeof body!=='object'||Array.isArray(body))throw new Error('INVALID_DELIVERY_HANDOFF');
    const note=body as Record<string,unknown>;
    if(Object.keys(note).sort().join(',')!=='delivery_id,filename,format,handoff_digest,job_id,markdown,project_id,snapshot_id')throw new Error('INVALID_DELIVERY_HANDOFF');
    if(note['format']!=='narralens.delivery-handoff-note@1'||typeof note['markdown']!=='string'||note['markdown'].length===0
      ||typeof note['filename']!=='string'||typeof note['snapshot_id']!=='string'
      ||(note['delivery_id']!==null&&typeof note['delivery_id']!=='string')
      ||typeof note['handoff_digest']!=='string'||!/^[a-f0-9]{64}$/.test(note['handoff_digest']))throw new Error('INVALID_DELIVERY_HANDOFF');
    if(note['project_id']!==this.projectId||note['job_id']!==jobId)throw new Error('INVALID_DELIVERY_HANDOFF');
    return note as unknown as DeliveryHandoffNote;
  }
  /**
   * Describe one attachment of a ready delivery.
   *
   * The browser sends the Job id and the attachment id and nothing else: no file name,
   * no path, no type. The answer is checked field by field — an answer that is not the
   * reviewed shape, that names another project or another Job, or that carries a name
   * that could be a path, is refused rather than shown.
   */
  async readDeliveryAttachment(jobId:string,attachmentId:string,signal?:AbortSignal):Promise<DeliveryAttachmentDescriptor>{
   if(!ID_PATTERN.test(jobId))throw new Error('INVALID_JOB_ID');
   if(!ID_PATTERN.test(attachmentId))throw new Error('INVALID_ATTACHMENT_ID');
   const body=await this.#call<unknown>('workbench.v1','delivery.attachment.describe',{job_id:jobId,attachment_id:attachmentId},signal);
   if(body===null||typeof body!=='object'||Array.isArray(body))throw new Error('INVALID_DELIVERY_ATTACHMENT');
   const value=body as Record<string,unknown>;
   if(Object.keys(value).sort().join(',')!=='attachment_id,bytes,content_type,delivery_id,format,job_id,name,project_id,ref,role,sha256,snapshot_id')throw new Error('INVALID_DELIVERY_ATTACHMENT');
   const name=value['name'];
   if(value['format']!=='narralens.delivery-attachment-descriptor@1'||value['project_id']!==this.projectId||value['job_id']!==jobId
     ||value['attachment_id']!==attachmentId||typeof name!=='string'||name.length===0||name.length>128
     ||name.includes('/')||name.includes('\\')||name==='.'||name==='..'
     ||typeof value['content_type']!=='string'||value['content_type'].length===0
     ||!Number.isSafeInteger(value['bytes'])||(value['bytes'] as number)<0
     ||typeof value['sha256']!=='string'||!/^[a-f0-9]{64}$/.test(value['sha256'] as string)
     ||typeof value['ref']!=='string'||!/^att_[A-Za-z0-9_-]{1,200}$/.test(value['ref'] as string)
     ||(value['role']!==null&&typeof value['role']!=='string')
     ||typeof value['delivery_id']!=='string'||typeof value['snapshot_id']!=='string')throw new Error('INVALID_DELIVERY_ATTACHMENT');
   return value as unknown as DeliveryAttachmentDescriptor;
  }
  /**
   * Prepare one narration candidate for this project.
   *
   * The browser sends the work unit and the narration text and nothing else: no project,
   * no service address, no voice, no path. The Host checks ownership and its own
   * configuration, and answers either a candidate the operator may confirm through the
   * existing local-material entry, or `pending` for a task that is still running — in
   * which case the SAME work unit is resumed and nothing is submitted twice.
   */
  async prepareNarrationCandidate(workUnitId: string, text: string, signal?: AbortSignal): Promise<NarrationCandidate> {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(workUnitId) || typeof text !== "string" || text.length < 1 || text.length > 6000) {
      throw new Error("INVALID_NARRATION_CANDIDATE_REQUEST");
    }
    const body = await this.#call<unknown>("workbench.v1", "narration.candidate.prepare", { work_unit_id: workUnitId, text }, signal);
    if (body === null || typeof body !== "object" || Array.isArray(body)) throw new Error("INVALID_NARRATION_CANDIDATE");
    const value = body as Record<string, unknown>;
    if (Object.keys(value).sort().join(",") !== "candidate,format,human_voice_quality_accepted,next_action,project_id,replayed_submission,request_sha256,state,work_unit_id") {
      throw new Error("INVALID_NARRATION_CANDIDATE");
    }
    const state = value["state"];
    if (value["format"] !== "narralens.narration-candidate@1" || (state !== "ready" && state !== "pending")
      || value["project_id"] !== this.projectId || value["work_unit_id"] !== workUnitId
      || typeof value["request_sha256"] !== "string" || !/^[a-f0-9]{64}$/.test(value["request_sha256"])
      || value["human_voice_quality_accepted"] !== false
      || (value["replayed_submission"] !== null && typeof value["replayed_submission"] !== "boolean")
      || value["next_action"] !== (state === "ready" ? "confirm_import" : "resume_same_work_unit")) {
      throw new Error("INVALID_NARRATION_CANDIDATE");
    }
    const candidate = value["candidate"];
    if (state === "pending") {
      if (candidate !== null) throw new Error("INVALID_NARRATION_CANDIDATE");
    } else {
      if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) throw new Error("INVALID_NARRATION_CANDIDATE");
      const item = candidate as Record<string, unknown>;
      const path = item["relative_path"];
      if (Object.keys(item).sort().join(",") !== "bytes,duration_seconds,kind,recording_origin,relative_path,sha256"
        || typeof path !== "string" || path.length === 0 || path.startsWith("/") || path.includes("\\") || path.split("/").some((part) => part === "" || part === "." || part === "..")
        || typeof item["sha256"] !== "string" || !/^[a-f0-9]{64}$/.test(item["sha256"])
        || !Number.isSafeInteger(item["bytes"]) || (item["bytes"] as number) < 1
        || typeof item["duration_seconds"] !== "number" || !Number.isFinite(item["duration_seconds"]) || (item["duration_seconds"] as number) <= 0
        || item["kind"] !== "audio" || item["recording_origin"] !== "synthetic") {
        throw new Error("INVALID_NARRATION_CANDIDATE");
      }
    }
    return value as unknown as NarrationCandidate;
  }

  /**
   * Read the Host's own record of one narration work unit.
   *
   * The browser sends the work unit and nothing else. The Host reads its durable ledger
   * and answers `unrecorded`, `awaiting_receipt` or `accepted`: no voice-service request,
   * no write and no repair happen on this path, so it is safe to call as often as needed
   * after a lost answer.
   */
  async readNarrationCandidateStatus(workUnitId: string, signal?: AbortSignal): Promise<NarrationCandidateStatus> {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(workUnitId)) {
      throw new Error("INVALID_NARRATION_CANDIDATE_REQUEST");
    }
    const body = await this.#call<unknown>("workbench.v1", "narration.candidate.read", { work_unit_id: workUnitId }, signal);
    if (body === null || typeof body !== "object" || Array.isArray(body)) throw new Error("INVALID_NARRATION_CANDIDATE_STATUS");
    const value = body as Record<string, unknown>;
    if (Object.keys(value).sort().join(",") !== "configuration_generation,format,next_action,project_id,state,work_unit_id") {
      throw new Error("INVALID_NARRATION_CANDIDATE_STATUS");
    }
    const state = value["state"];
    if (value["format"] !== "narralens.narration-candidate-status@1" || value["project_id"] !== this.projectId
      || value["work_unit_id"] !== workUnitId
      || (state !== "unrecorded" && state !== "awaiting_receipt" && state !== "accepted")
      || value["next_action"] !== (state === "unrecorded" ? "restart_same_work_unit" : state === "awaiting_receipt" ? "read_again" : "resume_same_work_unit")
      || (value["configuration_generation"] !== null
        && (typeof value["configuration_generation"] !== "string" || !/^[a-f0-9]{16}$/.test(value["configuration_generation"])))) {
      throw new Error("INVALID_NARRATION_CANDIDATE_STATUS");
    }
    return value as unknown as NarrationCandidateStatus;
  }

  /** The project's workflow. */
  async readWorkflow(signal?: AbortSignal): Promise<Workflow> {
    const value = await this.#call<unknown>("agent.v1", "workflow.read", { project_id: this.projectId }, signal);
    const workflow = validateDefinition<Workflow>("Workflow", value, "INVALID_WORKFLOW");
    if (workflow.project_id !== this.projectId) throw new Error("INVALID_WORKFLOW");
    return workflow;
  }

  /**
   * One review package of the project's current run.
   *
   * The package is checked against the run and the package that were asked for: an
   * answer that names another run, another package or another project is refused.
   */
  async readReview(runId: string, packageId: string, signal?: AbortSignal): Promise<ReviewPackage> {
    const value = await this.#call<unknown>("agent.v1", "review.read", {
      project_id: this.projectId, run_id: runId, package_id: packageId,
    }, signal);
    const document_ = validateDefinition<ReviewPackage>("ReviewPackage", value, "INVALID_REVIEW_PACKAGE");
    if (document_.project_id !== this.projectId) throw new Error("INVALID_REVIEW_PACKAGE");
    if (document_.run_id !== runId) throw new Error("INVALID_REVIEW_PACKAGE");
    if (document_.package_id !== packageId) throw new Error("INVALID_REVIEW_PACKAGE");
    return document_;
  }

  /**
   * The cover candidates of the cover package under review.
   *
   * The caller names the package and its version and nothing else: the project, the
   * principal and the owner session come from the trusted UI delegate on the Host side,
   * and the candidate set is the one the PACKAGE named. The answer is checked against
   * the frozen public shape, so an answer this app does not know is refused rather
   * than shown.
   */
  async readCoverCandidates(input: {
    readonly run_id: string;
    readonly package_id: string;
    readonly package_version: number;
  }, signal?: AbortSignal): Promise<CoverCandidateDescriptorV1> {
    const value = await this.#call<unknown>("workbench.v1", "cover.candidate.read", {
      run_id: input.run_id,
      package_id: input.package_id,
      package_version: input.package_version,
    }, signal);
    return validateCoverCandidateDescriptor(value);
  }

  /**
   * Ask the Host for the cover package of one run.
   *
   * The caller names the RUN and nothing else: no path, no candidate, no digest, no
   * binding, no generation and no idempotency key. The project, the principal and the
   * owner session come from the Host's own delegate, and every fact of the request —
   * the run, the trusted sample, the accepted adoption, the committed source — is read
   * by the Host itself. The Host refuses when the run is not the personal profile, when
   * the sample was not accepted on the trusted surface, or when the run is over.
   *
   * The answer is checked field by field: an answer that is not the published shape, or
   * that names another project or another run, is refused rather than shown.
   *
   * The transport is the panel's own: the closed UI RPC over the Gateway, same-origin,
   * with the independent UI proof. No second credential and no second route.
   */
  async requestCoverPackage(runId: string, signal?: AbortSignal): Promise<PersonalCoverPackageReceipt> {
    if (!ID_PATTERN.test(runId)) throw new Error("INVALID_RUN_ID");
    const value = await this.#call<unknown>("workbench.v1", "cover.packaging.request", {
      run_id: runId,
    }, signal);
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    const receipt = value as Record<string, unknown>;
    if (Object.keys(receipt).sort().join(",") !== [
      "candidate_generation", "candidate_set_digest", "candidate_set_id", "candidate_set_version",
      "format", "generation", "package_digest", "package_id", "package_version",
      "previous_package_id", "project_id", "run_id",
    ].join(",")) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    if (receipt["format"] !== "narralens.personal-cover-package@1") throw new Error("INVALID_COVER_PACKAGE");
    // The receipt is about THIS project and THIS run: an answer that names another one
    // is not the answer to this question.
    if (receipt["project_id"] !== this.projectId) throw new Error("INVALID_COVER_PACKAGE");
    if (receipt["run_id"] !== runId) throw new Error("INVALID_COVER_PACKAGE");
    if (typeof receipt["package_id"] !== "string" || !ID_PATTERN.test(receipt["package_id"])) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    if (!Number.isSafeInteger(receipt["package_version"]) || (receipt["package_version"] as number) < 1) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    if (typeof receipt["package_digest"] !== "string" || !/^[a-f0-9]{64}$/.test(receipt["package_digest"])) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    if (typeof receipt["candidate_set_id"] !== "string" || !/^[a-f0-9]{32}$/.test(receipt["candidate_set_id"])) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    if (typeof receipt["candidate_set_digest"] !== "string" || !/^[a-f0-9]{64}$/.test(receipt["candidate_set_digest"])) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    if (!Number.isSafeInteger(receipt["candidate_set_version"]) || (receipt["candidate_set_version"] as number) < 1) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    if (!Number.isSafeInteger(receipt["generation"]) || (receipt["generation"] as number) < 0) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    if (!Number.isSafeInteger(receipt["candidate_generation"]) || (receipt["candidate_generation"] as number) < 0) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    const previous = receipt["previous_package_id"];
    if (previous !== null && (typeof previous !== "string" || !ID_PATTERN.test(previous))) {
      throw new Error("INVALID_COVER_PACKAGE");
    }
    return receipt as unknown as PersonalCoverPackageReceipt;
  }

  /** Explicitly publish the already accepted personal cover as an immutable project
   * snapshot supplement. This is intentionally separate from decideReview(): a review
   * decision never advances the active snapshot or delivery. */
  async publishCoverSupplement(runId: string, signal?: AbortSignal): Promise<CoverSupplementReceiptV1> {
    if (!ID_PATTERN.test(runId)) throw new Error("INVALID_RUN_ID");
    const receipt = validateCoverSupplementReceipt(await this.#call<unknown>(
      "workbench.v1", "cover.supplement.publish", { run_id: runId }, signal,
    ));
    if (receipt.project_id !== this.projectId || receipt.run_id !== runId) {
      throw new Error("COVER_SUPPLEMENT_SCOPE_MISMATCH");
    }
    return receipt;
  }

  /**
   * Record one decision about a package.
   *
   * The decision is a *decision*. It is not a commit and not a native acknowledgement:
   * the answer says the decision was recorded, and nothing more.
   *
   * The package decides the project: a package that belongs to another project is
   * refused here, before the call is made, so a decision can never be recorded against
   * a foreign project.
   */
  async decideReview(input: {
    readonly meta: Meta;
    readonly package: ReviewPackage;
    readonly choice: "accept" | "changes_requested" | "reject" | "accept_and_adopt";
    readonly impact_id?: string | null;
    readonly plan_sha256?: string | null;
  }): Promise<ReviewDecision> {
    const document = input.package;
    if (document.project_id !== this.projectId) throw new Error("PROJECT_MISMATCH");
    if (!isMeta(input.meta)) throw new Error("INVALID_META");
    const impact_id = input.impact_id ?? document.impact?.impact_id ?? null;
    const plan_sha256 = input.plan_sha256 ?? document.impact?.plan_sha256 ?? null;
    // An adoption needs the impact it adopts. A choice that asks for one without an
    // impact is refused here, before the call, so it can never be recorded as a
    // decision that adopted something.
    if (input.choice === "accept_and_adopt" && (impact_id === null || plan_sha256 === null)) {
      throw new Error("INVALID_ADOPTION_IMPACT");
    }
    const value = await this.#call<unknown>("agent.v1", "review.decide", {
      meta: input.meta,
      project_id: this.projectId,
      run_id: document.run_id,
      package_id: document.package_id,
      package_version: document.version,
      plan_version: document.plan_version,
      input_digest: document.input_digest,
      output_digest: document.output_digest,
      quality_digest: document.quality_digest,
      choice: input.choice,
      impact_id,
      plan_sha256,
    });
    const decision = validateDefinition<ReviewDecision>("ReviewDecision", value, "INVALID_REVIEW_DECISION");
    if (decision.project_id !== this.projectId) throw new Error("INVALID_REVIEW_DECISION");
    if (decision.package_id !== document.package_id) throw new Error("INVALID_REVIEW_DECISION");
    if (decision.package_version !== document.version) throw new Error("INVALID_REVIEW_DECISION");
    if (decision.run_id !== document.run_id) throw new Error("INVALID_REVIEW_DECISION");
    return decision;
  }

  /* ------------------------------------------------------------------------------------ */
  /* NL-013 D-06 · the chapter feedback loop                                                 */
  /* ------------------------------------------------------------------------------------ */

  /**
   * The chapter index of the CURRENT committed snapshot.
   *
   * The index is the Host's own reading of the committed bytes: the caller names the
   * run and nothing else. A refusal is a refusal with a named reason, not an empty
   * directory, and the answer is checked against the run it was asked for.
   */
  async readChapterIndex(runId: string, signal?: AbortSignal): Promise<ChapterIndexRead> {
    const value = await this.#call<unknown>("agent.v1", "chapter.index.read", {
      project_id: this.projectId,
      run_id: runId,
    }, signal);
    const read = readChapterIndexRead(value);
    if (read.project_id !== this.projectId || read.run_id !== runId) {
      throw new Error("CHAPTER_INDEX_MISMATCH");
    }
    return read;
  }

  /**
   * The stored feedback facts of this project, with the current projection of each one.
   *
   * The facts are the persistent ones — the original text, the original version and the
   * original target — and the projection is what the CURRENT committed snapshot says
   * about them now. A fact whose target no longer resolves is still returned, with the
   * reason it is stale; it is never replaced by a nearby one.
   */
  async readFeedback(
    input: {
      readonly run_id?: string | null;
      readonly after_feedback_id?: string | null;
      readonly limit?: number | null;
    } = {},
    signal?: AbortSignal,
  ): Promise<FeedbackRead> {
    const value = await this.#call<unknown>("agent.v1", "feedback.read", {
      project_id: this.projectId,
      ...(input.run_id === undefined ? {} : { run_id: input.run_id }),
      ...(input.after_feedback_id === undefined ? {} : { after_feedback_id: input.after_feedback_id }),
      ...(input.limit === undefined ? {} : { limit: input.limit }),
    }, signal);
    const read = readFeedbackRead(value);
    const wanted = input.run_id ?? null;
    for (const item of read.items) {
      if (item.item.feedback.project_id !== this.projectId) throw new Error("FEEDBACK_PROJECT_MISMATCH");
      /* A read that was asked for one run never answers with another run's feedback:
         the answer of a previous run must not land on this one. */
      if (wanted !== null && item.item.feedback.run_id !== wanted) throw new Error("FEEDBACK_RUN_MISMATCH");
    }
    return read;
  }

  /**
   * Leave one anchored opinion on the current revision.
   *
   * The request carries the version it was written against — the snapshot id, the source
   * digest and the revision — so the Host can refuse it when the project has moved on.
   * Nothing here decides the outcome of the opinion: it is written, and it stays written.
   */
  async createFeedback(input: {
    readonly meta: Meta;
    readonly run_id: string;
    readonly snapshot_id: string;
    readonly source_digest: string;
    readonly revision: number;
    readonly target: FeedbackAnchorTarget;
    readonly body: string;
  }): Promise<FeedbackCreateOutput> {
    if (!isMeta(input.meta)) throw new Error("INVALID_META");
    const value = await this.#call<unknown>("agent.v1", "feedback.create", {
      meta: input.meta,
      project_id: this.projectId,
      run_id: input.run_id,
      snapshot_id: input.snapshot_id,
      source_digest: input.source_digest,
      revision: input.revision,
      target: input.target,
      body: input.body,
    });
    const created = readFeedbackCreateOutput(value);
    const fact = created.item.feedback;
    /* The answer must be the fact that was asked for: the same project, the same run
       and the same version. An answer of another version is not a version of this
       answer, and showing it would hide the fact that the project has moved on. */
    if (fact.project_id !== this.projectId) throw new Error("FEEDBACK_PROJECT_MISMATCH");
    if (fact.run_id !== input.run_id) throw new Error("FEEDBACK_RUN_MISMATCH");
    if (fact.snapshot_id !== input.snapshot_id) throw new Error("FEEDBACK_SNAPSHOT_MISMATCH");
    if (fact.source_digest !== input.source_digest) throw new Error("FEEDBACK_SOURCE_MISMATCH");
    if (fact.revision !== input.revision) throw new Error("FEEDBACK_REVISION_MISMATCH");
    return created;
  }

  /**
   * Confirm that one opinion has been handled.
   *
   * This is an append-only fact, not a status change: the original opinion is untouched,
   * and a second resolution of the same opinion is refused by the Host.
   */
  async resolveFeedback(input: {
    readonly meta: Meta;
    readonly feedback_id: string;
    readonly resolution_note?: string | null;
  }): Promise<FeedbackResolveOutput> {
    if (!isMeta(input.meta)) throw new Error("INVALID_META");
    const value = await this.#call<unknown>("agent.v1", "feedback.resolve", {
      meta: input.meta,
      project_id: this.projectId,
      feedback_id: input.feedback_id,
      ...(input.resolution_note === undefined ? {} : { resolution_note: input.resolution_note }),
    });
    const resolved = readFeedbackResolveOutput(value);
    if (resolved.item.feedback.project_id !== this.projectId) throw new Error("FEEDBACK_PROJECT_MISMATCH");
    if (resolved.item.feedback.feedback_id !== input.feedback_id) throw new Error("FEEDBACK_ID_MISMATCH");
    return resolved;
  }

  async authorizeRun(run:WorkflowRun,meta:Meta):Promise<RunAuthorization>{
    if(run.project_id!==this.projectId||!['personal-short-film','personal-research-film'].includes(run.workflow.template_id)||!isMeta(meta))throw Error('INVALID_RUN_AUTHORIZATION');
    const value=await this.#call<unknown>('agent.v1','workflow.run.authorize',{meta,project_id:this.projectId,run_id:run.run_id,scope_digest:run.scope_digest,choice:'authorize'});
    const grant=validateDefinition<RunAuthorization>('RunAuthorization',value,'INVALID_RUN_AUTHORIZATION');
    if(grant.scope.project_id!==this.projectId||grant.scope.run_id!==run.run_id||grant.scope_digest!==run.scope_digest||grant.state!=='active'||Date.parse(grant.expires_at)<=Date.now())throw Error('RUN_AUTHORIZATION_MISMATCH');
    return grant;
  }

  async listWorkflowRoutes(signal?: AbortSignal): Promise<WorkflowRouteVersion[]> {
    const value = await this.#call<unknown>('workbench.v1', 'workflow.route.list', {}, signal);
    return validateDefinition<{routes:WorkflowRouteVersion[]}>('WorkflowRouteList', value, 'INVALID_WORKFLOW_ROUTE_LIST').routes;
  }

  async readWorkflowRoute(templateId: string, version: number): Promise<WorkflowRouteVersion> {
    const value = await this.#call<unknown>('workbench.v1', 'workflow.route.read', {template_id:templateId,version});
    const route = validateDefinition<WorkflowRouteVersion>('WorkflowRouteVersion', value, 'INVALID_WORKFLOW_ROUTE');
    if (route.template_id !== templateId || route.version !== version) throw new Error('WORKFLOW_ROUTE_VERSION_MISMATCH');
    return route;
  }

  async saveWorkflowRoute(input: Parameters<WorkflowRoutePorts['workflow.route.save']>[0]): Promise<WorkflowRouteVersion> {
    const value = await this.#call<unknown>('workbench.v1', 'workflow.route.save', input);
    const route = validateDefinition<WorkflowRouteVersion>('WorkflowRouteVersion', value, 'INVALID_WORKFLOW_ROUTE');
    if ((input.template_id !== null && route.template_id !== input.template_id) || route.version !== input.expected_version + 1 || route.published) {
      throw new Error('WORKFLOW_ROUTE_VERSION_MISMATCH');
    }
    return route;
  }

  async publishWorkflowRoute(input: Parameters<WorkflowRoutePorts['workflow.route.publish']>[0]): Promise<WorkflowRouteVersion> {
    const value = await this.#call<unknown>('workbench.v1', 'workflow.route.publish', input);
    const route = validateDefinition<WorkflowRouteVersion>('WorkflowRouteVersion', value, 'INVALID_WORKFLOW_ROUTE');
    if (route.template_id !== input.template_id || route.version !== input.expected_version ||
        route.definition_sha256 !== input.definition_sha256 || !route.published) throw new Error('WORKFLOW_ROUTE_VERSION_MISMATCH');
    return route;
  }

  /** The service health. A stale or missing sample is unknown, not ready. */
  async readHealth(signal?: AbortSignal): Promise<HealthRead> {
    const value = await this.#call<unknown>("agent.v1", "health.read", null, signal);
    return validateDefinition<HealthRead>("HealthRead", value, "INVALID_HEALTH");
  }

  /** The controlled local-source candidates the operator may declare. */
  async readLocalSourceFiles(
    request: LocalAssetsPageRequest = {},
    signal?: AbortSignal,
  ): Promise<SourceFileListing> {
    const value = await this.#call<unknown>(
      "local-assets.v1", "local-source-files.read", pageInput(this.projectId, request), signal,
    );
    const listing = readSourceFileListing(value);
    // A listing of another project is not this project's shelf.
    if (listing.project_id !== this.projectId) throw new Error("PROJECT_MISMATCH");
    return listing;
  }

  /**
   * Register one declared local asset.
   *
   * The request carries exactly the declaration — plus the request key that is bound to
   * that declaration. It never carries a relative path, an expected digest or an
   * attestation reference: the Host owns those.
   */
  async importLocalAsset(request: LocalAssetRegistrationRequest): Promise<LocalAssetInventoryItem> {
    if (request.project_id !== this.projectId) throw new Error("PROJECT_MISMATCH");
    if (!ID_PATTERN.test(request.candidate_id)) throw new Error("INVALID_CANDIDATE_ID");
    if (!isSourceDeclaration(request.source)) throw new Error("INVALID_SOURCE");
    if (!isLicense(request.license)) throw new Error("INVALID_LICENSE");
    if (!isRecordingOrigin(request.recording_origin)) throw new Error("INVALID_RECORDING_ORIGIN");
    const declaration = canonicalDeclaration(request);
    const meta = this.#registrationMeta(declaration);
    const value = await this.#call<unknown>("local-assets.v1", "local-assets.import", {
      meta,
      project_id: request.project_id,
      candidate_id: request.candidate_id,
      source: request.source,
      license: {
        status: request.license.status,
        label: request.license.label,
        commercial_use: request.license.commercial_use,
      },
      recording_origin: request.recording_origin,
    });
    return readInventoryItem(value);
  }

  /**
   * The request key of a declaration, when this client has sent it.
   *
   * It is the key to reconcile an unknown result with: the same declaration reuses it,
   * and a changed declaration is a different request with a different key.
   */
  registrationKeyFor(request: LocalAssetRegistrationRequest): string | undefined {
    return this.#registrationKeys.get(canonicalDeclaration(request));
  }

  /** The registered local assets of this project. */
  async readLocalAssets(
    request: LocalAssetsPageRequest = {},
    signal?: AbortSignal,
  ): Promise<AssetInventory> {
    const value = await this.#call<unknown>(
      "local-assets.v1", "local-assets.read.ui", pageInput(this.projectId, request), signal,
    );
    const inventory = readAssetInventory(value);
    if (inventory.project_id !== this.projectId) throw new Error("PROJECT_MISMATCH");
    return inventory;
  }

  /** The asset inventory the Agent sees — the same inventory, read by id. */
  async readAssetInventory(
    request: LocalAssetsPageRequest = {},
    signal?: AbortSignal,
  ): Promise<AssetInventory> {
    const value = await this.#call<unknown>(
      "local-assets.v1", "asset-inventory.read", pageInput(this.projectId, request), signal,
    );
    const inventory = readAssetInventory(value);
    if (inventory.project_id !== this.projectId) throw new Error("PROJECT_MISMATCH");
    return inventory;
  }

  /**
   * Re-open the native view for this project.
   *
   * The input is exactly empty: the project comes from the delegate, and the call
   * returns the Host's own validated native entry. It grants no native write.
   */
  async reopenNative(signal?: AbortSignal): Promise<unknown> {
    return await this.#call<unknown>("workbench.v1", "native.reopen", {}, signal);
  }

  /**
   * Describe one prepared part.
   *
   * The input is exact, and the answer is the descriptor that may authorize a preview.
   * The descriptor is checked field by field: its format alone authorizes nothing.
   */
  async describePart(input: ReviewPartDescribeInput, signal?: AbortSignal): Promise<PreviewMediaDescriptorV1> {
    const value = await this.#call<unknown>("workbench.v1", "review.part.describe", {
      run_id: input.run_id,
      package_id: input.package_id,
      package_version: input.package_version,
      part_kind: input.part_kind,
      artifact_ref: {
        id: input.artifact_ref.id,
        version: input.artifact_ref.version,
        sha256: input.artifact_ref.sha256,
      },
    }, signal);
    return readPreviewMediaDescriptor(value);
  }

  /** The request key of a declaration, and the key is bound to the whole declaration. */
  #registrationMeta(declaration: string): Meta {
    const existing = this.#registrationKeys.get(declaration);
    const idempotency_key = existing ?? `nl-${crypto.randomUUID()}`;
    this.#registrationKeys.set(declaration, idempotency_key);
    return { idempotency_key, correlation_id: crypto.randomUUID() };
  }
}

/**
 * The read input of a listing route (CR-R1-002).
 *
 * Exactly the three optional keys the approved contract names, and nothing else: the
 * project, the page size and the cursor. A cursor that is not a string, or a page size
 * that is not between 1 and 64, is refused here rather than sent.
 */
function pageInput(projectId: string, request: LocalAssetsPageRequest): Record<string, unknown> {
  if (request.limit !== undefined
    && (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 64)) {
    throw new Error("INVALID_PAGE_LIMIT");
  }
  if (request.cursor !== undefined && request.cursor !== null && typeof request.cursor !== "string") {
    throw new Error("INVALID_CURSOR");
  }
  return {
    project_id: projectId,
    ...(request.limit === undefined ? {} : { limit: request.limit }),
    ...(request.cursor === undefined || request.cursor === null ? {} : { cursor: request.cursor }),
  };
}

/**
 * The canonical text of a declaration.
 *
 * The key is bound to *all* of it: the project, the candidate, the source, the licence
 * and the recording origin. Changing the source therefore changes the declaration, and
 * a changed declaration is a new request — never the same key with different content.
 */
function canonicalDeclaration(request: LocalAssetRegistrationRequest): string {
  return JSON.stringify([
    request.project_id,
    request.candidate_id,
    request.source.kind,
    request.source.kind === "derived" ? request.source.lineage : request.source.uri,
    request.source.label,
    request.license.status,
    request.license.label,
    request.license.commercial_use,
    request.recording_origin,
  ]);
}

function validateDefinition<T>(definition: string, value: unknown, code: string): T {
  try {
    return validateAgentDefinition<T>(definition, value);
  } catch (reason) {
    throw new Error(code, { cause: reason });
  }
}

function isMeta(value: unknown): value is Meta {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.idempotency_key === "string" && ID_PATTERN.test(record.idempotency_key)
    && typeof record.correlation_id === "string" && ID_PATTERN.test(record.correlation_id);
}

/** The recording origin is one of the reviewed values, or `null`. Never free text. */
function isRecordingOrigin(value: unknown): value is LocalAssetRecordingOrigin {
  if (value === null) return true;
  return typeof value === "string" && (RECORDING_ORIGINS as readonly string[]).includes(value);
}

/** The licence is the reviewed triple. */
function isLicense(value: unknown): value is LocalAssetLicense {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.status === "string" && (LICENSE_STATUSES as readonly string[]).includes(record.status)
    && typeof record.label === "string" && record.label.length >= 1 && record.label.length <= 2000
    && typeof record.commercial_use === "boolean";
}

/** The source is one of the two reviewed variants. */
function isSourceDeclaration(value: unknown): value is LocalAssetSource {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.kind !== "string" || typeof record.label !== "string") return false;
  if (record.label.length < 1 || record.label.length > 2000) return false;
  if (record.kind === "derived") {
    return Array.isArray(record.lineage) && record.lineage.length >= 1 && record.lineage.length <= 256
      && record.lineage.every((entry) => typeof entry === "string" && ID_PATTERN.test(entry));
  }
  if (record.kind !== "owned" && record.kind !== "generated" && record.kind !== "licensed") return false;
  return record.uri === null || (typeof record.uri === "string" && record.uri.length <= 2048);
}
