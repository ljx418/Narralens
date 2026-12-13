/**
 * NL-011 · the preview's own receipt · the seam round 10 opened.
 *
 * Round 10's h4 round exited 1 with exactly one failed verdict: `created_preview` had
 * "no output". The receipt was there. The driver's own read asked the ledger for
 * `created_preview_receipt.job_id` — a column the table does not have — and its query
 * helper answered the SQL error with an EMPTY LIST, so a query that failed read as
 * "the preview produced nothing".
 *
 * These cases are about that seam, and they are written against a REAL SQLite file that
 * holds the production schema of the tables involved:
 *
 *   · `created_preview_input` (the preview job and the prepared source it was spawned
 *     from) and `created_preview_receipt` (keyed by that prepared source) are copied
 *     verbatim from `src/host/agent-driven/created-preview-worker.ts` and
 *     `src/host/agent-driven/created-preview-receipts.ts`;
 *   · `created_prepared_source` is copied from
 *     `src/host/agent-driven/created-prepared-source-store.ts`;
 *   · `created_task_prepared` is copied from `src/host/agent-driven/created-task-store.ts`;
 *   · `created_local_asset` is copied from `src/host/agent-driven/local-asset-registry.ts`;
 *   · `job` is the PRODUCTION table DDL, imported from
 *     `src/host/projects/job-kind-migration.ts`.
 *
 * The digest is the Host's own `canonicalDigest`, so the receipt these cases build is
 * digested by the rule the Host digests it by.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";

import { canonicalDigest, canonicalJson } from "../../../src/host/creative/digest.js";
import { JOB_TABLE_DDL } from "../../../src/host/projects/job-kind-migration.js";
import {
  readPreviewReceiptFacts,
  readPreviewReceipts,
  verifyPreviewReceipt,
  REQUIRED_PREVIEW_SLOTS,
  type PreviewReceiptFacts,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-preview-receipts.js";

/** The production schema of the preview's own input, copied from
 *  `src/host/agent-driven/created-preview-worker.ts`. */
const PREVIEW_INPUT_DDL = `CREATE TABLE created_preview_input(
 prepared_source_id TEXT PRIMARY KEY REFERENCES created_prepared_source(prepared_source_id),
 job_id TEXT NOT NULL UNIQUE REFERENCES job(job_id),principal_id TEXT NOT NULL);
 CREATE TRIGGER created_preview_input_no_update BEFORE UPDATE ON created_preview_input BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PREVIEW_INPUT'); END;
 CREATE TRIGGER created_preview_input_no_delete BEFORE DELETE ON created_preview_input BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PREVIEW_INPUT'); END;`;

/** The production schema of the receipt, copied from
 *  `src/host/agent-driven/created-preview-receipts.ts`. */
const PREVIEW_RECEIPT_DDL = `CREATE TABLE created_preview_receipt(
 prepared_source_id TEXT PRIMARY KEY REFERENCES created_prepared_source(prepared_source_id),
 project_id TEXT NOT NULL,run_id TEXT NOT NULL,receipt_digest TEXT NOT NULL UNIQUE,
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)));
 CREATE TRIGGER created_preview_receipt_no_update BEFORE UPDATE ON created_preview_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PREVIEW_RECEIPT'); END;
 CREATE TRIGGER created_preview_receipt_no_delete BEFORE DELETE ON created_preview_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PREVIEW_RECEIPT'); END;`;

/** The production schema of the prepared source, copied from
 *  `src/host/agent-driven/created-prepared-source-store.ts`. */
const PREPARED_SOURCE_DDL = `CREATE TABLE created_prepared_source (
  prepared_source_id TEXT PRIMARY KEY,
  full_hash TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  fact_digest TEXT NOT NULL,
  execution_json TEXT NOT NULL,
  base_revision INTEGER NOT NULL,
  source_digest TEXT NOT NULL,
  plan_sha256 TEXT NOT NULL,
  rights_digest TEXT NOT NULL,
  frame_count INTEGER NOT NULL,
  fps_numerator INTEGER NOT NULL,
  fps_denominator INTEGER NOT NULL,
  descriptor TEXT NOT NULL,
  stage_root TEXT NOT NULL,
  roots_json TEXT NOT NULL,
  files_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);`;

/** The production schema of the task's prepared fact, copied from
 *  `src/host/agent-driven/created-task-store.ts`. */
const TASK_PREPARED_DDL = `CREATE TABLE created_task_input (job_id TEXT PRIMARY KEY);
CREATE TABLE created_task_prepared (
 job_id TEXT PRIMARY KEY REFERENCES created_task_input(job_id),stage_token TEXT NOT NULL,
 fact_json TEXT NOT NULL,fact_digest TEXT NOT NULL,lease_owner TEXT NOT NULL,
 lease_attempt INTEGER NOT NULL CHECK(lease_attempt>=1),prepared_at TEXT NOT NULL
);`;

/** The production schema of the local material, copied from
 *  `src/host/agent-driven/local-asset-registry.ts`. */
const LOCAL_ASSET_DDL = `CREATE TABLE IF NOT EXISTS created_local_asset(
 project_id TEXT NOT NULL REFERENCES project_state(project_id),asset_id TEXT NOT NULL,
 registration_digest TEXT NOT NULL CHECK(length(registration_digest)=64),
 blob_token TEXT NOT NULL,fact_json TEXT NOT NULL CHECK(json_valid(fact_json)),fact_sha256 TEXT NOT NULL CHECK(length(fact_sha256)=64),
 PRIMARY KEY(project_id,asset_id),UNIQUE(project_id,registration_digest));`;

/** The project the local material belongs to. */
const PROJECT_STATE_DDL = `CREATE TABLE project_state (project_id TEXT PRIMARY KEY);`;

const PROJECT = "project_nl011_r10";
const TASK_JOB = "job_task_nl011_r10";
const PREVIEW_JOB = "job_preview_nl011_r10";
const PREPARED_SOURCE = "ps_nl011_r10";
const RUN = "run-nl011-r10";
const PLAN = "c".repeat(64);
const RIGHTS = "d".repeat(64);
const SOURCE = "e".repeat(64);
/** The digest of the narration the round registered, and of the file the prepared source
 *  carries — the same bytes, and the receipt's narration part is one of them. */
const NARRATION_SHA = "4".repeat(64);
const SUBTITLES_SHA = "5".repeat(64);
/** The signature of the query this seam guards: the join asked the receipt table for a
 *  column the table does not have, so the read of the receipt fails with THIS error.
 *
 *  It is the ONE read failure this lane catches, and it is caught so that it can be
 *  reported by a named assertion instead of travelling out of the test as an uncaught
 *  throw. Every other read failure — another database error, a TypeError, a collection
 *  error — keeps travelling out, so it cannot be passed off as this one. */
const THE_RECEIPT_TABLE_HAS_NO_JOB_ID = "no such column: r.job_id";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** The files of the prepared source. The narration and the subtitles are two of them. */
const files = [
  { bytes: 11, relative_path: ".film/settings.json", sha256: "7".repeat(64) },
  { bytes: 266, relative_path: "assets/vo/002-narration.vtt", sha256: SUBTITLES_SHA },
  { bytes: 288078, relative_path: "assets/vo/002-narration.wav", sha256: NARRATION_SHA },
];

/** The task's own prepared fact. */
const fact = {
  files,
  format: "narralens.created-task-prepared@1",
  plan_digest: PLAN,
  rights_digest: RIGHTS,
  roots: files.map((file) => file.relative_path),
  source_digest: SOURCE,
  stage_token: "stage_nl011_r10",
};

/** The five parts of a prepared preview. */
const parts = [
  {
    bytes: 86342,
    content_type: "video/mp4",
    media_facts: { fps: { den: 1, num: 30 }, frame_count: 90, kind: "video" },
    object_id: `obj_${"1".repeat(32)}`,
    sha256: "2".repeat(64),
    slot: "preview",
  },
  {
    bytes: 288078,
    content_type: "audio/wav",
    media_facts: { channels: 1, kind: "audio", sample_count: 144000, sample_rate: 48000 },
    object_id: `obj_${"3".repeat(32)}`,
    sha256: NARRATION_SHA,
    slot: "narration",
  },
  {
    bytes: 266,
    content_type: "text/vtt; charset=utf-8",
    media_facts: { kind: "text" },
    object_id: `obj_${"4".repeat(32)}`,
    sha256: SUBTITLES_SHA,
    slot: "subtitles",
  },
  {
    bytes: 392,
    content_type: "application/json; charset=utf-8",
    media_facts: { kind: "json" },
    object_id: `obj_${"5".repeat(32)}`,
    sha256: "8".repeat(64),
    slot: "shot_summary",
  },
  {
    bytes: 1767,
    content_type: "application/json; charset=utf-8",
    media_facts: { kind: "json" },
    object_id: `obj_${"6".repeat(32)}`,
    sha256: "9".repeat(64),
    slot: "rights_quality",
  },
];

/** The content the receipt's digest covers. */
const receiptContent = {
  execution_attempt: 1,
  format: "narralens.prepared-preview-receipt@1",
  fps: { den: 1, num: 30 },
  frame_count: 90,
  parts,
  plan_digest: PLAN,
  plan_version: 1,
  prepared_job_id: TASK_JOB,
  prepared_source_id: PREPARED_SOURCE,
  producer_attempt: 1,
  project_id: PROJECT,
  rights_digest: RIGHTS,
  run_id: RUN,
  source_digest: SOURCE,
  step_id: "sample",
};

/** The receipt, digested by the Host's own rule. */
const receipt = { ...receiptContent, receipt_digest: canonicalDigest(receiptContent) };

/** What a fixture may change. */
interface LedgerOptions {
  /** The parts the receipt carries. */
  readonly parts?: unknown[];
  /** The receipt's own JSON, when it is not the receipt itself. */
  readonly receipt_json?: string;
  /** The digest the row carries. */
  readonly row_digest?: string;
  /** The job the receipt names as the one it was prepared for. */
  readonly prepared_job_id?: string;
  /** The digest of the local AUDIO the round registered. */
  readonly registered_audio_sha256?: string;
  /** Whether the receipt table is there at all. */
  readonly without_receipt_table?: boolean;
}

/** A real ledger with the rows of one complete round in it. */
function makeLedger(options: LedgerOptions = {}): string {
  const root = mkdtempSync(join(tmpdir(), "nl011-preview-receipts-"));
  roots.push(root);
  const path = join(root, "host.sqlite");
  const db = new DatabaseSync(path);
  db.exec(JOB_TABLE_DDL);
  db.exec(PREPARED_SOURCE_DDL);
  db.exec(PREVIEW_INPUT_DDL);
  if (options.without_receipt_table !== true) db.exec(PREVIEW_RECEIPT_DDL);
  db.exec(TASK_PREPARED_DDL);
  db.exec(PROJECT_STATE_DDL);
  db.exec(LOCAL_ASSET_DDL);
  db.prepare("INSERT INTO project_state (project_id) VALUES (?)").run(PROJECT);

  const insertJob = (jobId: string, kind: string, state: string, terminal: string): void => {
    db.prepare(
      "INSERT INTO job (job_id, project_id, kind, payload_digest, state, attempt, max_attempts,"
      + " cost_status, created_at, updated_at, terminal_reason)"
      + " VALUES (?,?,?,?,?,1,1,'known','2026-12-10T00:00:00.000Z','2026-12-10T00:00:00.000Z',?)",
    ).run(jobId, PROJECT, kind, "a".repeat(64), state, terminal);
  };
  insertJob(TASK_JOB, "snapshot_publish", "succeeded", "SOURCE_ONLY");
  insertJob(PREVIEW_JOB, "render", "succeeded", "PREVIEW_READY");

  db.prepare(
    "INSERT INTO created_prepared_source (prepared_source_id, full_hash, project_id, job_id,"
    + " request_digest, fact_digest, execution_json, base_revision, source_digest, plan_sha256,"
    + " rights_digest, frame_count, fps_numerator, fps_denominator, descriptor, stage_root,"
    + " roots_json, files_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    PREPARED_SOURCE, "b".repeat(64), PROJECT, TASK_JOB, "1".repeat(64), canonicalDigest(fact),
    canonicalJson({ attempt: 1, plan_version: 1, run_id: RUN, step_id: "sample" }),
    1, "a".repeat(64), PLAN, RIGHTS, 90, 30, 1, "created-prepared-source@1",
    "/stage/nl011-r10",
    canonicalJson(files.map((file) => file.relative_path)),
    canonicalJson(files),
    "2026-12-10T00:00:00.000Z",
  );

  db.prepare("INSERT INTO created_task_input (job_id) VALUES (?)").run(TASK_JOB);
  db.prepare(
    "INSERT INTO created_task_prepared (job_id, stage_token, fact_json, fact_digest, lease_owner,"
    + " lease_attempt, prepared_at) VALUES (?,?,?,?,?,?,?)",
  ).run(
    TASK_JOB, "stage_nl011_r10", canonicalJson(fact), canonicalDigest(fact),
    "created_worker_nl011_r10", 1, "2026-12-10T00:00:00.000Z",
  );

  db.prepare(
    "INSERT INTO created_local_asset (project_id, asset_id, registration_digest, blob_token,"
    + " fact_json, fact_sha256) VALUES (?,?,?,?,?,?)",
  ).run(
    PROJECT, "asset_audio_nl011_r10", "c".repeat(64), `${options.registered_audio_sha256 ?? NARRATION_SHA}.wav`,
    canonicalJson({
      asset_id: "asset_audio_nl011_r10",
      bytes: 288078,
      media: { channels: 1, kind: "audio", sample_rate: 48000 },
      project_id: PROJECT,
      sha256: options.registered_audio_sha256 ?? NARRATION_SHA,
    }),
    "d".repeat(64),
  );

  db.prepare(
    "INSERT INTO created_preview_input (prepared_source_id, job_id, principal_id) VALUES (?,?,?)",
  ).run(PREPARED_SOURCE, PREVIEW_JOB, "local-owner");

  if (options.without_receipt_table !== true) {
    const body = options.parts === undefined
      ? receipt
      : { ...receipt, parts: options.parts };
    const json = options.receipt_json ?? canonicalJson(body);
    db.prepare(
      "INSERT INTO created_preview_receipt (prepared_source_id, project_id, run_id, receipt_digest,"
      + " receipt_json) VALUES (?,?,?,?,?)",
    ).run(
      PREPARED_SOURCE, PROJECT, RUN, options.row_digest ?? String(body.receipt_digest), json,
    );
  }
  db.close();
  return path;
}

/** The facts of one preview, read out of a real ledger. */
function readOne(path: string, jobIds: readonly string[] = [PREVIEW_JOB]): {
  checks: ReturnType<typeof readPreviewReceipts>["checks"];
} {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return readPreviewReceipts(db, jobIds, PROJECT);
  } finally {
    db.close();
  }
}

it("the receipt that IS there is found: the false negative of round 10 is gone", () => {
  // GREEN: the ledger holds one preview input and one receipt, and the reader finds
  // them through the schema's own join. In round 10 the reader asked for a `job_id` the
  // receipt table does not have, and its helper answered the SQL error with an empty
  // list — so a receipt that was really there read as a receipt that was not.
  const path = makeLedger();
  const { checks } = readOne(path);
  expect(checks.length).toBe(1);
  expect(checks[0]?.job_id).toBe(PREVIEW_JOB);
  expect(checks[0]?.read_error).toBeUndefined();
  expect(checks[0]?.verdict.ok).toBe(true);
  expect(checks[0]?.verdict.reasons).toEqual([]);
});

it("the receipt is verified, not counted: the digest, the identity and the five slots", () => {
  // GREEN: the reader checks the row's identity, the digest in the row against the
  // digest in the JSON against the digest recomputed from the canonical content, the
  // prepared source and the job the receipt is about, and the five slots.
  const path = makeLedger();
  const { checks } = readOne(path);
  const reasons = checks[0]?.verdict.reasons ?? [];
  expect(reasons).toEqual([]);
  // And the receipt it read carries exactly the five slots the Host produces.
  const facts = readFactsOf(path);
  expect(facts.receipt_row?.receipt_digest).toBe(receipt.receipt_digest);
  expect(facts.receipt?.prepared_source_id).toBe(PREPARED_SOURCE);
  expect(facts.receipt?.prepared_job_id).toBe(TASK_JOB);
  expect((facts.receipt?.parts as { slot: string }[]).map((part) => part.slot).sort())
    .toEqual([...REQUIRED_PREVIEW_SLOTS].sort());
});

it("a digest in the row that is not the digest of the receipt is refused", () => {
  // RED: the row and the JSON have to agree. The row's digest is UNIQUE, so a row that
  // carries another digest is a row about another receipt.
  const path = makeLedger({ row_digest: "f".repeat(64) });
  const { checks } = readOne(path);
  expect(checks[0]?.verdict.ok).toBe(false);
  expect(checks[0]?.verdict.reasons.join(" ")).toContain("the digest in the receipt is not the digest of the row");
});

it("a digest that is not the digest of its own content is refused", () => {
  // RED: the digest covers the canonical content. A receipt whose content was changed
  // after it was digested does not verify.
  const tampered = { ...receipt, frame_count: 91 };
  const path = makeLedger({ receipt_json: canonicalJson(tampered) });
  const { checks } = readOne(path);
  expect(checks[0]?.verdict.ok).toBe(false);
  expect(checks[0]?.verdict.reasons.join(" "))
    .toContain("the digest of the receipt is not the digest of its own content");
});

it("a receipt that is about another prepared source is refused", () => {
  // RED: the receipt has to belong to the prepared source the preview was spawned from.
  const path = makeLedger();
  const db = new DatabaseSync(path, { readOnly: true });
  const facts = readFactsOf(path);
  db.close();
  expect(facts.receipt).not.toBeNull();
  const other = verifyPreviewReceipt({
    ...facts,
    receipt: { ...facts.receipt, prepared_source_id: "ps_another" },
  });
  expect(other.ok).toBe(false);
  expect(other.reasons.join(" ")).toContain("the receipt is not about the prepared source the preview was spawned from");
});

it("a receipt that names another job is refused", () => {
  // RED: the receipt names the job the preparation ran in. A receipt about another job
  // is a receipt about another round.
  const path = makeLedger();
  const facts = readFactsOf(path);
  expect(facts.receipt).not.toBeNull();
  const other = verifyPreviewReceipt({
    ...facts,
    receipt: { ...facts.receipt, prepared_job_id: "job_another" },
  });
  expect(other.ok).toBe(false);
  expect(other.reasons.join(" ")).toContain("the receipt names the job job_another");
});

it("a receipt that carries fewer than the five slots is refused", () => {
  // RED: the Host produces five parts. A receipt with three of them left two products
  // out, and a receipt that is missing a product is not a preview anybody can review.
  const path = makeLedger({
    parts: parts.filter((part) => part.slot === "preview" || part.slot === "narration"),
  });
  const { checks } = readOne(path);
  expect(checks[0]?.verdict.ok).toBe(false);
  const reasons = checks[0]?.verdict.reasons.join(" ") ?? "";
  expect(reasons).toContain("the receipt carries 2 part(s), expected exactly 5");
  expect(reasons).toContain("the receipt carries no subtitles part");
});

it("a receipt that carries a sixth slot is refused", () => {
  // RED: there is no sixth slot. A receipt that carries one is not a receipt of a
  // prepared preview.
  const path = makeLedger({
    parts: [...parts, {
      bytes: 10,
      content_type: "application/json; charset=utf-8",
      media_facts: { kind: "json" },
      object_id: `obj_${"a".repeat(32)}`,
      sha256: "b".repeat(64),
      slot: "extra",
    }],
  });
  const { checks } = readOne(path);
  expect(checks[0]?.verdict.ok).toBe(false);
  const reasons = checks[0]?.verdict.reasons.join(" ") ?? "";
  expect(reasons).toContain("the receipt carries 6 part(s), expected exactly 5");
  expect(reasons).toContain("the receipt carries a extra part, which is not one of the five required slots");
});

it("a part whose media kind is not the one of its slot is refused", () => {
  // RED: the narration is audio. A part that claims to be something else is not the
  // product the Host produced.
  const path = makeLedger({
    parts: parts.map((part) => part.slot === "narration"
      ? { ...part, media_facts: { kind: "video" } }
      : part),
  });
  const { checks } = readOne(path);
  expect(checks[0]?.verdict.ok).toBe(false);
  expect(checks[0]?.verdict.reasons.join(" "))
    .toContain("the narration part carries the media kind video, expected audio");
});

it("a narration that is not the local AUDIO the round registered is refused", () => {
  // RED: the provenance of the part. The narration the preview carries has to be the
  // material the round registered — byte for byte — or the round is reviewing something
  // it did not put there.
  const path = makeLedger({ registered_audio_sha256: "0".repeat(64) });
  const { checks } = readOne(path);
  expect(checks[0]?.verdict.ok).toBe(false);
  expect(checks[0]?.verdict.reasons.join(" "))
    .toContain("the narration part is not the local AUDIO the round registered");
});

it("a read that FAILED is a failure, and never an empty answer", () => {
  // RED: the table is not there, so the query fails. The old helper answered the SQL
  // error with an empty list, and an empty list read as "the preview produced nothing".
  // A failed read is now reported as a failure of that job.
  const path = makeLedger({ without_receipt_table: true });
  const { checks } = readOne(path);
  expect(checks.length).toBe(1);
  expect(checks[0]?.read_error).toBeDefined();
  expect(checks[0]?.verdict.ok).toBe(false);
  expect(checks[0]?.verdict.reasons.join(" ")).toContain("the receipt could not be read");
});

it("the old query — the receipt table asked for a job_id — is not the query any more", () => {
  // GREEN: the receipt is joined through the prepared source, which is how the schema
  // relates the two tables. The old query asked for a column the table does not have.
  const path = makeLedger();
  const db = new DatabaseSync(path, { readOnly: true });
  let old: string | undefined;
  try {
    db.prepare("SELECT job_id FROM created_preview_receipt WHERE job_id IN (?)").all(PREVIEW_JOB);
  } catch (error) {
    old = error instanceof Error ? error.message : String(error);
  }
  const joined = db.prepare(
    "SELECT r.prepared_source_id FROM created_preview_input p"
    + " JOIN created_preview_receipt r ON r.prepared_source_id = p.prepared_source_id"
    + " WHERE p.job_id = ?",
  ).all(PREVIEW_JOB);
  db.close();
  expect(old).toBeDefined();
  expect(old).toContain("no such column");
  expect(joined.length).toBe(1);
});

it("the driver reads the receipt through this module, and records a failed read", () => {
  // GREEN: the driver of the round does not ask the receipt table for a job_id, and a
  // read that failed is a diagnostic of the round rather than a silent empty answer.
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)),
      "../../../docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts"),
    "utf8",
  );
  expect(source).not.toMatch(/SELECT job_id FROM created_preview_receipt/);
  expect(source).toContain("readPreviewReceipts(db, jobs, projectId)");
  expect(source).toContain('what: "the producer\'s output could not be read"');
  expect(source).toContain('missing("outputs", failure.what');
});

/** The facts of the one preview of a ledger, read through the module's own reader.
 *
 * The receipt has to be READABLE: a read that failed is not a set of facts, and the
 * cases below assert on the facts. The ONE read failure this lane catches is the one
 * the mutation of this seam produces — the join asked the receipt table for a column it
 * does not have — and it is reported by a named assertion, so the case goes red at that
 * assertion and not by an uncaught throw out of the test. Every other failure (another
 * database error, a TypeError, a collection error) keeps travelling out, so it cannot be
 * passed off as the expected one.
 */
function readFactsOf(path: string): PreviewReceiptFacts {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return readPreviewReceiptFacts(db, PREVIEW_JOB, PROJECT);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (!text.includes(THE_RECEIPT_TABLE_HAS_NO_JOB_ID)) throw error;
    // THE named assertion of this lane: the preview receipt must be readable, and the
    // read failed. The refusal is named here, so the case goes red at this assertion.
    expect.fail(`the preview receipt must be readable, and the read failed: ${text}`);
  } finally {
    db.close();
  }
}
