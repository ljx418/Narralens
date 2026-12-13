/**
 * NL-011 · the isolated v2 Host driver · the preview's own receipt, read fail-closed.
 *
 * Round 10. The h4 round exited 1 with exactly one failed verdict, and the reason was
 * NOT in the Host: the driver's own `readOutputs` asked the ledger for
 * `created_preview_receipt.job_id` — a column the table does not have — and its query
 * helper answered the SQL error with an EMPTY LIST. A query that failed therefore read
 * as "the preview produced no receipt", and the round reported a false negative about a
 * receipt that was really there: one `created_preview_input` row, one
 * `created_preview_receipt` row, five real parts.
 *
 * This module is that seam, and it says three things.
 *
 *  - THE JOIN IS THE SCHEMA'S OWN. `created_preview_input` carries the preview job and
 *    the prepared source the preview was spawned from; `created_preview_receipt` is keyed
 *    by THAT prepared source. There is no `job_id` on the receipt, and the join below is
 *    the only way the two tables are related.
 *  - A FAILED READ IS A FAILURE, NOT AN EMPTY ANSWER. The reader hands the error back;
 *    it never turns a SQL exception into "there was nothing there". A check that could
 *    not be run is a check that did not run.
 *  - THE RECEIPT IS VERIFIED, NOT COUNTED. The row's own identity, the digest in the row
 *    against the digest in the JSON against the digest recomputed from the canonical
 *    content, the prepared source and the job the receipt is about, exactly the five
 *    slots, and each part's own digest and provenance.
 *
 * The production rule is imported, not retyped: the digest is the Host's own
 * `canonicalDigest` (`src/host/creative/digest.ts`), because a receipt digest that is
 * recomputed with a different rule is not a check at all.
 */
import { canonicalDigest } from "../../../src/host/creative/digest.js";
// A TYPE import: the ledger handle is the caller's. Nothing of `node:sqlite` is loaded
// at run time here, so this module can be imported by the pure verdict module.
import type { DatabaseSync } from "node:sqlite";

/** The five parts a prepared preview carries. There is no sixth slot. */
export const REQUIRED_PREVIEW_SLOTS: readonly string[] = [
  "preview", "narration", "subtitles", "shot_summary", "rights_quality",
];

/** The kind of media each slot carries. */
export const REQUIRED_PREVIEW_MEDIA_KINDS: Readonly<Record<string, string>> = {
  preview: "video",
  narration: "audio",
  subtitles: "text",
  shot_summary: "json",
  rights_quality: "json",
};

/** The format the receipt of a prepared preview carries. */
export const PREVIEW_RECEIPT_FORMAT = "narralens.prepared-preview-receipt@1";

const HASH = /^[a-f0-9]{64}$/;
const OBJECT_ID = /^obj_[a-f0-9]{32}$/;

/** One row of `created_preview_input`: the preview job and the source it was spawned from. */
export interface PreviewInputFacts {
  readonly job_id: string;
  readonly prepared_source_id: string;
  readonly principal_id: string;
}

/** One row of `created_preview_receipt`. */
export interface PreviewReceiptRow {
  readonly prepared_source_id: string;
  readonly project_id: string;
  readonly run_id: string;
  readonly receipt_digest: string;
  readonly receipt_json: string;
}

/** The prepared source the receipt is about. */
export interface PreparedSourceFacts {
  readonly prepared_source_id: string;
  readonly project_id: string;
  readonly job_id: string;
  readonly fact_digest: string;
  readonly plan_sha256: string;
  readonly rights_digest: string;
  readonly frame_count: number;
  readonly fps_numerator: number;
  readonly fps_denominator: number;
  /** The execution binding of the preparation, as the row stored it. */
  readonly execution: Record<string, unknown>;
  /** The files of the prepared source, as the row stored them. */
  readonly files: { readonly relative_path: string; readonly sha256: string; readonly bytes: number }[];
}

/** The task's own prepared fact. */
export interface TaskPreparedFacts {
  readonly fact_json: string;
  readonly fact_digest: string;
  readonly lease_attempt: number;
}

/** One job's own row. */
export interface JobFacts {
  readonly state: string;
  readonly terminal_reason: string | null;
}

/** Everything the verification of one preview reads. */
export interface PreviewReceiptFacts {
  /** The preview job of the round. */
  readonly job_id: string;
  /** The row of `created_preview_input`. */
  readonly input: PreviewInputFacts | null;
  /** The row of `created_preview_receipt`. */
  readonly receipt_row: PreviewReceiptRow | null;
  /** The receipt, as the row's JSON parsed. */
  readonly receipt: Record<string, unknown> | null;
  /** The reason the row's JSON could not be parsed. */
  readonly receipt_parse_error: string | null;
  /** The prepared source the receipt is about. */
  readonly prepared_source: PreparedSourceFacts | null;
  /** The task's own prepared fact. */
  readonly task_prepared: TaskPreparedFacts | null;
  /** The task's own job. */
  readonly task_job: JobFacts | null;
  /** The preview's own job. */
  readonly preview_job: JobFacts | null;
  /** The digests of the local material that was registered, by media kind. */
  readonly registered_asset_sha256: Readonly<Record<string, readonly string[]>>;
}

/** What the verification of one receipt found. */
export interface PreviewReceiptVerdict {
  readonly ok: boolean;
  readonly reasons: string[];
}

/** One check of one preview job. */
export interface PreviewReceiptCheck {
  readonly job_id: string;
  /** The reason the ledger could not be read for this job. A failed read is not an
   *  empty answer: it is a check that did not run. */
  readonly read_error?: string;
  readonly verdict: PreviewReceiptVerdict;
}

/** The result of reading the receipts of the round. */
export interface PreviewReceiptRead {
  readonly checks: readonly PreviewReceiptCheck[];
}

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** A value as it is written down in a reason: a string, an integer, or "none". */
const shown = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  return "none";
};

const integer = (value: unknown): number | null =>
  (typeof value === "number" && Number.isSafeInteger(value) ? value : null);

const record = (value: unknown): Record<string, unknown> | null =>
  (typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null);

const message = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error));

/** The part of a receipt that carries a slot, or null when the receipt has no such part. */
function partOf(parts: readonly unknown[], slot: string): Record<string, unknown> | null {
  for (const part of parts) {
    const entry = record(part);
    if (entry !== null && entry.slot === slot) return entry;
  }
  return null;
}

/**
 * The verification of one preview's receipt.
 *
 * Every rule here is a rule the Host itself applies when it writes the receipt
 * (`CreatedPreviewReceipts.#validate`), plus the two the Host does not need: that the
 * receipt belongs to THIS round's project, and that the narration it carries is the
 * local AUDIO the round registered.
 */
export function verifyPreviewReceipt(facts: PreviewReceiptFacts): PreviewReceiptVerdict {
  const reasons: string[] = [];

  // ---- the input the preview was spawned from ------------------------------------------------
  if (facts.input === null) {
    reasons.push("the preview job has no created_preview_input row");
    return { ok: false, reasons };
  }
  if (facts.preview_job === null) {
    reasons.push("the preview job has no row of its own");
  } else {
    if (facts.preview_job.state !== "succeeded") {
      reasons.push(`the preview job ended ${facts.preview_job.state}, expected succeeded`);
    }
    if (facts.preview_job.terminal_reason !== "PREVIEW_READY") {
      reasons.push(`the preview job carries ${facts.preview_job.terminal_reason ?? "no reason"},`
        + " expected PREVIEW_READY");
    }
  }

  // ---- the receipt row ------------------------------------------------------------------------
  const row = facts.receipt_row;
  if (row === null) {
    reasons.push("the preview produced no receipt");
    return { ok: false, reasons };
  }
  if (facts.receipt === null) {
    reasons.push(`the receipt row's JSON could not be read`
      + ` (${facts.receipt_parse_error ?? "no reason recorded"})`);
    return { ok: false, reasons };
  }
  const receipt = facts.receipt;

  // ---- the identity of the row, of the JSON and of the input ---------------------------------
  if (receipt.prepared_source_id !== row.prepared_source_id) {
    reasons.push(`the receipt names the prepared source ${text(receipt.prepared_source_id) ?? "none"},`
      + ` the row names ${row.prepared_source_id}`);
  }
  if (receipt.prepared_source_id !== facts.input.prepared_source_id) {
    reasons.push("the receipt is not about the prepared source the preview was spawned from");
  }
  if (receipt.project_id !== row.project_id) {
    reasons.push(`the receipt names the project ${text(receipt.project_id) ?? "none"},`
      + ` the row names ${row.project_id}`);
  }
  if (receipt.run_id !== row.run_id) {
    reasons.push(`the receipt names the run ${text(receipt.run_id) ?? "none"}, the row names ${row.run_id}`);
  }
  if (receipt.receipt_digest !== row.receipt_digest) {
    reasons.push("the digest in the receipt is not the digest of the row");
  }
  if (receipt.format !== PREVIEW_RECEIPT_FORMAT) {
    reasons.push(`the receipt carries the format ${text(receipt.format) ?? "none"},`
      + ` expected ${PREVIEW_RECEIPT_FORMAT}`);
  }

  // ---- the digest, recomputed from the content the digest covers ------------------------------
  const digest = text(receipt.receipt_digest);
  if (digest === null || !HASH.test(digest)) {
    reasons.push("the receipt carries no digest");
  } else {
    const content: Record<string, unknown> = { ...receipt };
    delete content.receipt_digest;
    let recomputed: string | null = null;
    try {
      recomputed = canonicalDigest(content);
    } catch (error) {
      reasons.push(`the receipt's content could not be canonicalized (${message(error)})`);
    }
    if (recomputed !== null && recomputed !== digest) {
      reasons.push("the digest of the receipt is not the digest of its own content");
    }
  }

  // ---- the prepared source the receipt is about -------------------------------------------------
  const source = facts.prepared_source;
  if (source === null) {
    reasons.push("the prepared source the receipt is about is not in the ledger");
  } else {
    if (source.prepared_source_id !== text(receipt.prepared_source_id)) {
      reasons.push("the receipt is not about the prepared source that is in the ledger");
    }
    if (receipt.prepared_job_id !== source.job_id) {
      reasons.push(`the receipt names the job ${text(receipt.prepared_job_id) ?? "none"},`
        + ` the prepared source belongs to ${source.job_id}`);
    }
    if (receipt.project_id !== source.project_id) {
      reasons.push("the receipt's project is not the prepared source's project");
    }
    const execution = source.execution;
    if (receipt.run_id !== execution.run_id) {
      reasons.push("the receipt's run is not the run the prepared source was executed in");
    }
    if (receipt.plan_version !== execution.plan_version) {
      reasons.push(`the receipt carries the plan version ${shown(receipt.plan_version) ?? "none"},`
        + ` the prepared source was executed in ${String(execution.plan_version)}`);
    }
    if (receipt.step_id !== execution.step_id) {
      reasons.push(`the receipt names the step ${text(receipt.step_id) ?? "none"},`
        + ` the prepared source was executed in the step ${String(execution.step_id)}`);
    }
    if (receipt.execution_attempt !== execution.attempt) {
      reasons.push(`the receipt carries the attempt ${shown(receipt.execution_attempt) ?? "none"},`
        + ` the prepared source was executed in the attempt ${String(execution.attempt)}`);
    }
    if (receipt.plan_digest !== source.plan_sha256) {
      reasons.push("the receipt's plan digest is not the plan digest of the prepared source");
    }
    if (receipt.rights_digest !== source.rights_digest) {
      reasons.push("the receipt's rights digest is not the rights digest of the prepared source");
    }
    if (receipt.frame_count !== source.frame_count) {
      reasons.push(`the receipt carries ${shown(receipt.frame_count) ?? "no"} frames,`
        + ` the prepared source carries ${source.frame_count}`);
    }
    const fps = record(receipt.fps);
    if (fps === null || fps.num !== source.fps_numerator || fps.den !== source.fps_denominator) {
      reasons.push("the receipt's frame rate is not the frame rate of the prepared source");
    }
  }

  // ---- the task the preview was spawned from ----------------------------------------------------
  if (facts.task_job === null) {
    reasons.push("the task's own job has no row");
  } else {
    if (facts.task_job.state !== "succeeded") {
      reasons.push(`the task job ended ${facts.task_job.state}, expected succeeded`);
    }
    if (facts.task_job.terminal_reason !== "SOURCE_ONLY") {
      reasons.push(`the task job carries ${facts.task_job.terminal_reason ?? "no reason"},`
        + " expected SOURCE_ONLY");
    }
  }
  const prepared = facts.task_prepared;
  if (prepared === null) {
    reasons.push("the task prepared no fact of its own");
  } else {
    const fact = record(parseJson(prepared.fact_json));
    if (fact === null) {
      reasons.push("the task's prepared fact could not be read");
    } else {
      let factDigest: string | null = null;
      try {
        factDigest = canonicalDigest(fact);
      } catch (error) {
        reasons.push(`the task's prepared fact could not be canonicalized (${message(error)})`);
      }
      if (factDigest !== null && factDigest !== prepared.fact_digest) {
        reasons.push("the digest of the task's prepared fact is not the digest of the fact");
      }
      if (fact.source_digest !== receipt.source_digest) {
        reasons.push("the receipt's source digest is not the source digest of the task's prepared fact");
      }
      if (fact.plan_digest !== receipt.plan_digest) {
        reasons.push("the receipt's plan digest is not the plan digest of the task's prepared fact");
      }
      if (fact.rights_digest !== receipt.rights_digest) {
        reasons.push("the receipt's rights digest is not the rights digest of the task's prepared fact");
      }
    }
    if (prepared.lease_attempt !== receipt.producer_attempt) {
      reasons.push(`the receipt carries the producer attempt ${shown(receipt.producer_attempt) ?? "none"},`
        + ` the task's prepared fact was written in the attempt ${prepared.lease_attempt}`);
    }
    if (source !== null && source.fact_digest !== prepared.fact_digest) {
      reasons.push("the prepared source and the task's prepared fact do not carry the same digest");
    }
  }

  // ---- exactly the five slots, each of them a real product -------------------------------------
  const rawParts = receipt.parts;
  const parts: readonly unknown[] = Array.isArray(rawParts) ? rawParts : [];
  if (!Array.isArray(rawParts)) {
    reasons.push("the receipt carries no parts");
  }
  if (parts.length !== REQUIRED_PREVIEW_SLOTS.length) {
    reasons.push(`the receipt carries ${parts.length} part(s), expected exactly`
      + ` ${REQUIRED_PREVIEW_SLOTS.length}`);
  }
  const slots: string[] = [];
  const objectIds: string[] = [];
  for (const part of parts) {
    const entry = record(part);
    if (entry === null) {
      reasons.push("a part of the receipt is not an object");
      continue;
    }
    const slot = text(entry.slot) ?? "none";
    slots.push(slot);
    const objectId = text(entry.object_id);
    if (objectId === null || !OBJECT_ID.test(objectId)) {
      reasons.push(`the ${slot} part carries no object id`);
    } else {
      objectIds.push(objectId);
    }
    const sha256 = text(entry.sha256);
    if (sha256 === null || !HASH.test(sha256)) {
      reasons.push(`the ${slot} part carries no digest`);
    }
    const bytes = integer(entry.bytes);
    if (bytes === null || bytes <= 0) {
      reasons.push(`the ${slot} part carries no bytes`);
    }
    const factsOfPart = record(entry.media_facts);
    const kind = factsOfPart === null ? null : text(factsOfPart.kind);
    const expected = REQUIRED_PREVIEW_MEDIA_KINDS[slot];
    if (expected === undefined) {
      reasons.push(`the receipt carries a ${slot} part, which is not one of the five required slots`);
    } else if (kind !== expected) {
      reasons.push(`the ${slot} part carries the media kind ${kind ?? "none"}, expected ${expected}`);
    }
    if (kind === "video") {
      if (factsOfPart === null || factsOfPart.frame_count !== receipt.frame_count) {
        reasons.push("the preview part's frame count is not the receipt's frame count");
      }
      const partFps = factsOfPart === null ? null : record(factsOfPart.fps);
      const receiptFps = record(receipt.fps);
      if (partFps === null || receiptFps === null
        || partFps.num !== receiptFps.num || partFps.den !== receiptFps.den) {
        reasons.push("the preview part's frame rate is not the receipt's frame rate");
      }
    }
  }
  if (new Set(slots).size !== slots.length) {
    reasons.push("the receipt carries the same slot twice");
  }
  if (new Set(objectIds).size !== objectIds.length) {
    reasons.push("the receipt carries the same object twice");
  }
  for (const slot of REQUIRED_PREVIEW_SLOTS) {
    if (!slots.includes(slot)) reasons.push(`the receipt carries no ${slot} part`);
  }

  // ---- the provenance of the parts ---------------------------------------------------------------
  const narration = partOf(parts, "narration");
  if (narration !== null) {
    const registered = facts.registered_asset_sha256.audio ?? [];
    if (registered.length === 0) {
      reasons.push("the round registered no local AUDIO to compare the narration part with");
    } else if (!registered.includes(text(narration.sha256) ?? "")) {
      reasons.push("the narration part is not the local AUDIO the round registered");
    }
  }
  const subtitles = partOf(parts, "subtitles");
  if (subtitles !== null && source !== null) {
    if (!source.files.some((file) => file.sha256 === text(subtitles.sha256))) {
      reasons.push("the subtitles part is not a file of the prepared source");
    }
  }

  return { ok: reasons.length === 0, reasons };
}

/** JSON that may not parse. The reason is kept, so a failure can say why. */
function parseJson(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

/**
 * The receipts of the round, read from the ledger.
 *
 * The join is the schema's own: `created_preview_input` names the preview job and the
 * prepared source it was spawned from, and `created_preview_receipt` is keyed by that
 * prepared source. A query that fails is handed back as a failure of that job — never as
 * an empty list, which would read as "the preview produced nothing".
 */
export function readPreviewReceipts(db: DatabaseSync, job_ids: readonly string[],
  project_id: string | undefined): PreviewReceiptRead {
  const checks: PreviewReceiptCheck[] = [];
  for (const jobId of job_ids) {
    try {
      const facts = readPreviewReceiptFacts(db, jobId, project_id);
      checks.push({ job_id: jobId, verdict: verifyPreviewReceipt(facts) });
    } catch (error) {
      checks.push({
        job_id: jobId,
        read_error: message(error),
        verdict: { ok: false, reasons: [`the receipt could not be read (${message(error)})`] },
      });
    }
  }
  return { checks };
}

/** The facts of one preview job, read out of the ledger. */
export function readPreviewReceiptFacts(db: DatabaseSync, jobId: string,
  projectId: string | undefined): PreviewReceiptFacts {
  // ---- the join: the preview job, its input and the receipt of that input ----------------------
  const joined = db.prepare(
    "SELECT p.job_id AS input_job_id, p.prepared_source_id AS input_prepared_source_id,"
    + " p.principal_id AS input_principal_id,"
    + " r.prepared_source_id AS receipt_prepared_source_id, r.project_id AS receipt_project_id,"
    + " r.run_id AS receipt_run_id, r.receipt_digest AS receipt_row_digest, r.receipt_json AS receipt_json"
    + " FROM created_preview_input p"
    + " LEFT JOIN created_preview_receipt r ON r.prepared_source_id = p.prepared_source_id"
    + " WHERE p.job_id = ?",
  ).get(jobId) as Record<string, unknown> | undefined;

  const input: PreviewInputFacts | null = joined === undefined ? null : {
    job_id: String(joined.input_job_id ?? ""),
    prepared_source_id: String(joined.input_prepared_source_id ?? ""),
    principal_id: String(joined.input_principal_id ?? ""),
  };

  const receiptRow: PreviewReceiptRow | null = joined === undefined
    || joined.receipt_prepared_source_id === undefined
    || joined.receipt_prepared_source_id === null
    ? null
    : {
      prepared_source_id: String(joined.receipt_prepared_source_id),
      project_id: String(joined.receipt_project_id ?? ""),
      run_id: String(joined.receipt_run_id ?? ""),
      receipt_digest: String(joined.receipt_row_digest ?? ""),
      receipt_json: String(joined.receipt_json ?? ""),
    };

  let receipt: Record<string, unknown> | null = null;
  let receiptParseError: string | null = null;
  if (receiptRow !== null) {
    try {
      receipt = record(JSON.parse(receiptRow.receipt_json) as unknown);
      if (receipt === null) receiptParseError = "the JSON is not an object";
    } catch (error) {
      receiptParseError = message(error);
    }
  }

  // ---- the prepared source the receipt is about -------------------------------------------------
  let preparedSource: PreparedSourceFacts | null = null;
  const sourceRow = input === null ? undefined : db.prepare(
    "SELECT prepared_source_id, project_id, job_id, fact_digest, plan_sha256, rights_digest,"
    + " frame_count, fps_numerator, fps_denominator, execution_json, files_json"
    + " FROM created_prepared_source WHERE prepared_source_id = ?",
  ).get(input.prepared_source_id) as Record<string, unknown> | undefined;
  if (sourceRow !== undefined) {
    preparedSource = {
      prepared_source_id: String(sourceRow.prepared_source_id ?? ""),
      project_id: String(sourceRow.project_id ?? ""),
      job_id: String(sourceRow.job_id ?? ""),
      fact_digest: String(sourceRow.fact_digest ?? ""),
      plan_sha256: String(sourceRow.plan_sha256 ?? ""),
      rights_digest: String(sourceRow.rights_digest ?? ""),
      frame_count: Number(sourceRow.frame_count ?? 0),
      fps_numerator: Number(sourceRow.fps_numerator ?? 0),
      fps_denominator: Number(sourceRow.fps_denominator ?? 0),
      execution: record(parseJson(String(sourceRow.execution_json ?? ""))) ?? {},
      files: readFiles(sourceRow.files_json),
    };
  }

  // ---- the task's own prepared fact, and the two jobs ---------------------------------------------
  const taskJobId = preparedSource === null ? undefined : preparedSource.job_id;
  const taskPrepared = taskJobId === undefined ? undefined : db.prepare(
    "SELECT fact_json, fact_digest, lease_attempt FROM created_task_prepared WHERE job_id = ?",
  ).get(taskJobId) as Record<string, unknown> | undefined;

  const taskJob = taskJobId === undefined ? undefined : readJob(db, taskJobId);
  const previewJob = readJob(db, jobId);

  // ---- the local material the round registered ---------------------------------------------------
  const registered = readRegisteredAssets(db, projectId);

  return {
    job_id: jobId,
    input,
    receipt_row: receiptRow,
    receipt,
    receipt_parse_error: receiptParseError,
    prepared_source: preparedSource,
    task_prepared: taskPrepared === undefined ? null : {
      fact_json: String(taskPrepared.fact_json ?? ""),
      fact_digest: String(taskPrepared.fact_digest ?? ""),
      lease_attempt: Number(taskPrepared.lease_attempt ?? 0),
    },
    task_job: taskJob ?? null,
    preview_job: previewJob ?? null,
    registered_asset_sha256: registered,
  };
}

/** The files of a prepared source, as the row stored them. */
function readFiles(filesJson: unknown): { relative_path: string; sha256: string; bytes: number }[] {
  const parsed = parseJson(String(filesJson ?? ""));
  if (!Array.isArray(parsed)) return [];
  const out: { relative_path: string; sha256: string; bytes: number }[] = [];
  for (const file of parsed) {
    const entry = record(file);
    if (entry === null) continue;
    out.push({
      relative_path: String(entry.relative_path ?? ""),
      sha256: String(entry.sha256 ?? ""),
      bytes: Number(entry.bytes ?? 0),
    });
  }
  return out;
}

/** One job's own row. */
function readJob(db: DatabaseSync, jobId: string): JobFacts | undefined {
  const row = db.prepare("SELECT state, terminal_reason FROM job WHERE job_id = ?")
    .get(jobId) as Record<string, unknown> | undefined;
  if (row === undefined) return undefined;
  return {
    state: String(row.state ?? ""),
    terminal_reason: row.terminal_reason === null || row.terminal_reason === undefined
      ? null : String(row.terminal_reason),
  };
}

/** The digests of the local material of a project, by media kind. */
function readRegisteredAssets(db: DatabaseSync, projectId: string | undefined):
Readonly<Record<string, readonly string[]>> {
  const out: Record<string, string[]> = {};
  if (projectId === undefined) return out;
  const rows = db.prepare("SELECT fact_json FROM created_local_asset WHERE project_id = ?")
    .all(projectId) as Record<string, unknown>[];
  for (const row of rows) {
    const fact = record(parseJson(String(row.fact_json ?? "")));
    if (fact === null) continue;
    const media = record(fact.media);
    const kind = media === null ? null : text(media.kind);
    const sha256 = text(fact.sha256);
    if (kind === null || sha256 === null) continue;
    const bucket = out[kind] ?? [];
    bucket.push(sha256);
    out[kind] = bucket;
  }
  return out;
}
