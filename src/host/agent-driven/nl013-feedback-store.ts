import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { matchesFrozenAgentSchema, matchesFrozenSchemaNamespace } from './agent-schema-definition.js';
import { agentSchemaFingerprint, hasPersonalSchema, verifyPersonalSchema } from './personal-template-schema.js';
import { hasResearchSchema, verifyResearchSchema } from './research-template-schema.js';
import { hasResearchTemplateV2Schema, verifyResearchTemplateV2Schema } from './research-template-v2-schema.js';
import { agentSchemaMigrationSource, agentSchemaReceiptDdl } from './agent-schema.js';

/**
 * NL-013 D-06 · the feedback storage namespace of the EXISTING Host database.
 *
 * The facts live in the same SQLite connection the `RevisionStore` owns: there is no
 * second database, no second job store and no second timeline. The namespace is
 * additive and separate from the frozen `cp_a0_*` one, so the CP-A0 fingerprint does
 * not move and the base / personal / research receipts keep verifying.
 *
 * Three facts are stored, and they are immutable:
 *
 * - `nl013_feedback_fact` — the original feedback: what was said, where it was said
 *   (the stable target), the range that was observed when it was said, and the
 *   revision it was said against. It is never updated and never deleted.
 * - `nl013_feedback_resolution` — the separate, append-only resolution fact. The
 *   "resolved" state of a feedback is DERIVED from the presence of this row; there is
 *   no mutable status column anywhere.
 * - `nl013_feedback_schema_receipt` — the extension receipt: which namespace was
 *   added, over which frozen fingerprint, and which ancestor receipts were present.
 *   Its two fingerprint columns record the generation the extension was written over,
 *   which is the generation the receipt's ancestor chain names; a later known
 *   descendant of that chain — the research v2 generation, say — does not invalidate
 *   the receipt, because the receipt is immutable and stays true.
 *
 * The operation idempotency receipt is NOT a second store: it is the existing
 * `operation_idempotency` table, the one Wave 2 authority, written in the same
 * transaction as the fact it protects.
 */

/** The namespace prefix of every object this module owns. */
export const NL013_FEEDBACK_NAMESPACE = 'nl013_feedback';

/** The identity of the one extension receipt. */
export const NL013_FEEDBACK_RECEIPT_ID = 'nl013-feedback-v1';

/** The frozen DDL of the namespace. */
export const NL013_FEEDBACK_DDL = `CREATE TABLE IF NOT EXISTS nl013_feedback_fact(
 project_id TEXT NOT NULL, feedback_id TEXT NOT NULL, run_id TEXT NOT NULL,
 snapshot_id TEXT NOT NULL, source_digest TEXT NOT NULL CHECK(length(source_digest)=64),
 revision INTEGER NOT NULL CHECK(revision>=0),
 target_json TEXT NOT NULL CHECK(json_valid(target_json)),
 observed_start_frame INTEGER NOT NULL CHECK(observed_start_frame>=0),
 observed_end_frame_exclusive INTEGER NOT NULL CHECK(observed_end_frame_exclusive>=observed_start_frame),
 body TEXT NOT NULL CHECK(length(body)>0), body_sha256 TEXT NOT NULL CHECK(length(body_sha256)=64),
 request_digest TEXT NOT NULL CHECK(length(request_digest)=64),
 created_by TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(project_id,feedback_id),
 FOREIGN KEY(project_id,run_id) REFERENCES cp_a0_run(project_id,run_id));
CREATE TRIGGER IF NOT EXISTS nl013_feedback_fact_no_update BEFORE UPDATE ON nl013_feedback_fact BEGIN SELECT RAISE(ABORT,'IMMUTABLE_NL013_FEEDBACK_FACT'); END;
CREATE TRIGGER IF NOT EXISTS nl013_feedback_fact_no_delete BEFORE DELETE ON nl013_feedback_fact BEGIN SELECT RAISE(ABORT,'IMMUTABLE_NL013_FEEDBACK_FACT'); END;
CREATE TABLE IF NOT EXISTS nl013_feedback_resolution(
 project_id TEXT NOT NULL, resolution_id TEXT NOT NULL, feedback_id TEXT NOT NULL,
 resolved_by TEXT NOT NULL, resolved_at TEXT NOT NULL, note TEXT,
 PRIMARY KEY(project_id,resolution_id),
 UNIQUE(project_id,feedback_id),
 FOREIGN KEY(project_id,feedback_id) REFERENCES nl013_feedback_fact(project_id,feedback_id));
CREATE TRIGGER IF NOT EXISTS nl013_feedback_resolution_no_update BEFORE UPDATE ON nl013_feedback_resolution BEGIN SELECT RAISE(ABORT,'IMMUTABLE_NL013_FEEDBACK_RESOLUTION'); END;
CREATE TRIGGER IF NOT EXISTS nl013_feedback_resolution_no_delete BEFORE DELETE ON nl013_feedback_resolution BEGIN SELECT RAISE(ABORT,'IMMUTABLE_NL013_FEEDBACK_RESOLUTION'); END;
CREATE TABLE IF NOT EXISTS nl013_feedback_schema_receipt(
 id TEXT PRIMARY KEY CHECK(id='nl013-feedback-v1'), namespace TEXT NOT NULL CHECK(namespace='nl013_feedback'),
 ddl_sha256 TEXT NOT NULL CHECK(length(ddl_sha256)=64),
 from_fingerprint TEXT NOT NULL CHECK(length(from_fingerprint)=64),
 to_fingerprint TEXT NOT NULL CHECK(length(to_fingerprint)=64),
 ancestor_chain TEXT NOT NULL CHECK(json_valid(ancestor_chain)),
 ancestor_sha256 TEXT NOT NULL CHECK(length(ancestor_sha256)=64),
 created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS nl013_feedback_schema_receipt_no_update BEFORE UPDATE ON nl013_feedback_schema_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_NL013_FEEDBACK_SCHEMA_RECEIPT'); END;
CREATE TRIGGER IF NOT EXISTS nl013_feedback_schema_receipt_no_delete BEFORE DELETE ON nl013_feedback_schema_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_NL013_FEEDBACK_SCHEMA_RECEIPT'); END;`;

const sha = (value: string): string => createHash('sha256').update(value).digest('hex');

/** The failure of the namespace extension. */
export class Nl013FeedbackSchemaError extends Error {
  readonly code = 'NL013_FEEDBACK_SCHEMA_DRIFT';
  constructor() {
    super('The NL-013 feedback schema is unavailable or incompatible');
  }
}

/** One stored feedback fact. */
export interface Nl013FeedbackFactRow {
  readonly project_id: string;
  readonly feedback_id: string;
  readonly run_id: string;
  readonly snapshot_id: string;
  readonly source_digest: string;
  readonly revision: number;
  readonly target_json: string;
  readonly observed_start_frame: number;
  readonly observed_end_frame_exclusive: number;
  readonly body: string;
  readonly body_sha256: string;
  readonly request_digest: string;
  readonly created_by: string;
  readonly created_at: string;
}

/** One stored resolution fact. */
export interface Nl013FeedbackResolutionRow {
  readonly project_id: string;
  readonly resolution_id: string;
  readonly feedback_id: string;
  readonly resolved_by: string;
  readonly resolved_at: string;
  readonly note: string | null;
}

interface Ancestors {
  readonly chain: readonly string[];
  readonly digest: string;
}

/** The three ancestor chains the contract allows. */
const ALLOWED_CHAINS: readonly (readonly string[])[] = [
  [],
  ['personal-short-film@1'],
  ['personal-short-film@1', 'personal-research-film@1'],
];

function tableExists(db: DatabaseSync, name: string): boolean {
  return !!db.prepare('SELECT 1 FROM sqlite_schema WHERE type=? AND name=?').get('table', name);
}

interface ReceiptRows {
  readonly base: readonly Record<string, unknown>[];
  readonly personal: readonly Record<string, unknown>[];
  readonly research: readonly Record<string, unknown>[];
}

function readReceiptRows(db: DatabaseSync): ReceiptRows {
  const base = db.prepare('SELECT * FROM agent_driven_schema_receipt').all() as Record<string, unknown>[];
  const personal = tableExists(db, 'personal_template_schema_receipt')
    ? (db.prepare('SELECT * FROM personal_template_schema_receipt').all() as Record<string, unknown>[])
    : [];
  const research = tableExists(db, 'research_template_schema_receipt')
    ? (db.prepare('SELECT * FROM research_template_schema_receipt').all() as Record<string, unknown>[])
    : [];
  return { base, personal, research };
}

/**
 * The ancestor chain the database is really in, and the digest of its receipts.
 *
 * The ancestors are not read and believed: every one of them is proved by the SAME
 * verifier the Host's own schema layer uses for it — the frozen base schema, the
 * personal schema, the research schema and the research v2 schema. Only the three
 * chains the contract allows can come out of this: base-only, base+personal and
 * base+personal+research. A research receipt without its personal ancestor, a
 * duplicated receipt, a receipt of a foreign id, a receipt whose fingerprint does not
 * bind to its own parent and a receipt that the real verifier refuses are all a
 * refusal — the extension never repairs an ancestry it cannot prove.
 */
function readAncestors(db: DatabaseSync): Ancestors {
  const rows = readReceiptRows(db);
  if (rows.base.length !== 1) throw new Nl013FeedbackSchemaError();
  const base = rows.base[0]!;
  if (base.id !== 'cp-a0-r4') throw new Nl013FeedbackSchemaError();
  if (rows.personal.length > 1 || rows.research.length > 1) throw new Nl013FeedbackSchemaError();
  const migration = agentSchemaMigrationSource();
  const baseDDL = agentSchemaReceiptDdl();
  const chain: string[] = [];
  if (hasResearchTemplateV2Schema(db)) {
    if (!verifyResearchTemplateV2Schema(db, migration, baseDDL)) throw new Nl013FeedbackSchemaError();
    chain.push('personal-short-film@1', 'personal-research-film@1');
  } else if (hasResearchSchema(db)) {
    if (!verifyResearchSchema(db, migration, baseDDL)) throw new Nl013FeedbackSchemaError();
    chain.push('personal-short-film@1', 'personal-research-film@1');
  } else if (hasPersonalSchema(db)) {
    if (!verifyPersonalSchema(db, migration, baseDDL)) throw new Nl013FeedbackSchemaError();
    chain.push('personal-short-film@1');
  } else {
    if (!matchesFrozenAgentSchema(db, migration, baseDDL)) throw new Nl013FeedbackSchemaError();
    if (base.schema_fingerprint !== agentSchemaFingerprint(db)) throw new Nl013FeedbackSchemaError();
  }
  // The parent binding of every ancestor in the chain, read from the receipts
  // themselves: the personal receipt starts at the base fingerprint, and the research
  // receipt starts at the personal one and binds the two ancestors it descends from.
  if (chain.includes('personal-short-film@1')) {
    const personal = rows.personal[0]!;
    if (personal.id !== 'personal-short-film@1') throw new Nl013FeedbackSchemaError();
    if (personal.from_fingerprint !== base.schema_fingerprint) throw new Nl013FeedbackSchemaError();
  }
  if (chain.includes('personal-research-film@1')) {
    const research = rows.research[0]!;
    const personal = rows.personal[0]!;
    if (research.id !== 'personal-research-film@1') throw new Nl013FeedbackSchemaError();
    if (research.from_fingerprint !== personal.to_fingerprint) throw new Nl013FeedbackSchemaError();
    if (research.ancestor_sha256 !== sha(JSON.stringify({ base: rows.base, personal: rows.personal }))) {
      throw new Nl013FeedbackSchemaError();
    }
  }
  return { chain, digest: chainDigest(rows, chain) };
}

/**
 * The fingerprint of the frozen namespace in the state one chain names.
 *
 * It is the fingerprint that ancestor's OWN receipt recorded, so a receipt that claims
 * a chain it was not written over cannot borrow the fingerprint of another state.
 */
function fingerprintOfChain(rows: ReceiptRows, chain: readonly string[]): string | null {
  if (chain.length === 0) {
    const base = rows.base[0];
    return base === undefined ? null : String(base.schema_fingerprint);
  }
  if (chain.length === 1) {
    const personal = rows.personal[0];
    return personal === undefined ? null : String(personal.to_fingerprint);
  }
  const research = rows.research[0];
  return research === undefined ? null : String(research.to_fingerprint);
}

/**
 * The frozen fingerprints a receipt of one chain may legitimately carry.
 *
 * `from_fingerprint` and `to_fingerprint` record the generation at which the extension
 * was written: the frozen fingerprint of the schema generation the receipt's ancestor
 * chain names. The chain names the ANCESTORS and not the generation, and the research
 * v1 and the research v2 generation share the very same ancestor chain — so a receipt
 * of that chain carries the research v1 fingerprint when it was written before the v2
 * upgrade and the research v2 fingerprint when it was written after it. Both are the
 * fingerprint of a state this database has really passed through, and verifying a
 * later known descendant must never invalidate the immutable receipt.
 *
 * Both members are derived from trusted sources, never from the receipt's own claim:
 *
 *   - the historical one is the fingerprint the receipt of the named generation
 *     recorded, and that receipt is proved by the production ancestor verifiers
 *     (`readAncestors`), which rebuild the historical states from the shipped
 *     migration sources and compare the live receipts against them;
 *   - the live one is the fingerprint of the frozen namespace as it is now, and it is
 *     admitted only when the declared chain IS the live chain — the same labels and
 *     the same length — which the live chain's own verifier has proved.
 *
 * The set is therefore closed: the fingerprint of another chain, an arbitrary value
 * and any prefix or range of fingerprints are all outside it.
 */
function acceptedFingerprints(
  db: DatabaseSync,
  receipts: ReceiptRows,
  chain: readonly string[],
  ancestors: Ancestors,
): ReadonlySet<string> {
  const accepted = new Set<string>();
  const named = fingerprintOfChain(receipts, chain);
  if (named !== null) accepted.add(named);
  // The live generation is one of the generations this chain names only when the
  // declared chain is the live chain itself: the chain is already known to be a
  // prefix of the live one, so the same length means the same chain.
  if (chain.length === ancestors.chain.length) accepted.add(agentSchemaFingerprint(db));
  return accepted;
}

/** The digest of the receipts of one chain. The same shape the research receipt uses. */
function chainDigest(rows: ReceiptRows, chain: readonly string[]): string {
  const shape: Record<string, unknown> = { base: rows.base };
  if (chain.includes('personal-short-film@1')) shape.personal = rows.personal;
  if (chain.includes('personal-research-film@1')) shape.research = rows.research;
  return sha(JSON.stringify(shape));
}

/** Whether one chain is the beginning of another one. */
function isPrefix(prefix: readonly string[], chain: readonly string[]): boolean {
  if (prefix.length > chain.length) return false;
  return prefix.every((id, index) => chain[index] === id);
}

/**
 * Whether the namespace and its receipt are exactly the frozen ones.
 *
 * Every check is boolean: a namespace that drifted, a receipt that was forged, an
 * ancestry that changed or a CP-A0 fingerprint that moved all fail closed, and none of
 * them says why in the answer.
 *
 * The fingerprint of the receipt is BOUND to the ancestor chain the receipt names: it
 * is the frozen fingerprint of the schema generation that chain names — the
 * generation the extension was written over. The chain names the ancestors and not
 * the generation, so two generations may share it, and the accepted fingerprints are
 * then the ones of those two generations and of nothing else. Two receipts that
 * differ only in those two hex columns are therefore told apart, and a receipt that
 * borrows the fingerprint of another state is refused.
 *
 * The receipt is immutable, so a receipt written over a generation that the database
 * has since left behind stays valid: verifying a later known descendant must not
 * invalidate it.
 */
export function verifyNl013FeedbackSchema(db: DatabaseSync): boolean {
  try {
    if (!matchesFrozenSchemaNamespace(db, NL013_FEEDBACK_DDL, NL013_FEEDBACK_NAMESPACE)) return false;
    const rows = db.prepare('SELECT * FROM nl013_feedback_schema_receipt').all() as Record<string, unknown>[];
    if (rows.length !== 1) return false;
    const row = rows[0]!;
    if (row.id !== NL013_FEEDBACK_RECEIPT_ID || row.namespace !== NL013_FEEDBACK_NAMESPACE) return false;
    if (row.ddl_sha256 !== sha(NL013_FEEDBACK_DDL)) return false;
    const chain = JSON.parse(String(row.ancestor_chain)) as string[];
    if (!ALLOWED_CHAINS.some((allowed) => allowed.length === chain.length && allowed.every((id, index) => chain[index] === id))) {
      return false;
    }
    // The ancestors are proved by the real verifiers, not by their own receipts.
    const ancestors = readAncestors(db);
    // The chain this receipt was written over is still an ancestor of the state the
    // database is in now: no receipt was dropped and no order was changed.
    if (!isPrefix(chain, ancestors.chain)) return false;
    const receipts = readReceiptRows(db);
    const digest = chainDigest(receipts, chain);
    if (row.ancestor_sha256 !== digest) return false;
    // The fingerprint the receipt carries is the frozen fingerprint of the generation
    // the extension was written over, and that generation is the one the receipt's
    // ancestor chain names. The chain names the ancestors and not the generation, so
    // the research v1 and the research v2 generation share it: a receipt written
    // before the v2 upgrade keeps the research v1 fingerprint and stays valid after
    // it, and a receipt written after the upgrade carries the research v2 one. The
    // accepted set is the proved fingerprints of those generations and of nothing
    // else. The extension moved the frozen namespace not at all, so both columns
    // carry that one value.
    const accepted = acceptedFingerprints(db, receipts, chain, ancestors);
    if (accepted.size === 0) return false;
    const from = String(row.from_fingerprint);
    const to = String(row.to_fingerprint);
    if (from !== to) return false;
    if (!accepted.has(to)) return false;
    if (!isHex64(from) || !isHex64(to)) return false;
    return true;
  } catch {
    return false;
  }
}

const isHex64 = (value: string): boolean => /^[0-9a-f]{64}$/.test(value);

/**
 * The extension of the namespace, on the connection the Host already owns.
 *
 * It is idempotent: a database that already carries the namespace and a verifiable
 * receipt is left exactly as it is. A database that carries the namespace WITHOUT a
 * verifiable receipt is refused — the extension never repairs a state it cannot prove.
 *
 * The whole namespace and its receipt are verified BEFORE the commit. A refusal rolls
 * the transaction back, so the database keeps exactly the state it had: the frozen
 * namespace, the ancestor receipts and the project facts are all untouched.
 */
export function enableNl013FeedbackSchema(
  db: DatabaseSync,
  now: () => Date = () => new Date(),
  hooks: { readonly afterNamespace?: () => void } = {},
): void {
  const existing = db.prepare('SELECT 1 FROM sqlite_schema WHERE name GLOB ? LIMIT 1').get(NL013_FEEDBACK_NAMESPACE + '*');
  if (existing !== undefined) {
    if (!verifyNl013FeedbackSchema(db)) throw new Nl013FeedbackSchemaError();
    return;
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const ancestors = readAncestors(db);
    const before = agentSchemaFingerprint(db);
    db.exec(NL013_FEEDBACK_DDL);
    // The window the rollback proof uses: the namespace is there, the receipt is not,
    // and the transaction has not been committed.
    hooks.afterNamespace?.();
    const after = agentSchemaFingerprint(db);
    // The frozen namespace did not move: only the new namespace was added.
    if (before !== after) throw new Nl013FeedbackSchemaError();
    db.prepare('INSERT INTO nl013_feedback_schema_receipt VALUES(?,?,?,?,?,?,?,?)').run(
      NL013_FEEDBACK_RECEIPT_ID,
      NL013_FEEDBACK_NAMESPACE,
      sha(NL013_FEEDBACK_DDL),
      before,
      after,
      JSON.stringify(ancestors.chain),
      ancestors.digest,
      now().toISOString(),
    );
    // The namespace and its receipt are checked while the transaction is still open:
    // a failure here is a rollback, not a half-extended database.
    if (!verifyNl013FeedbackSchema(db)) throw new Nl013FeedbackSchemaError();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** Writes one feedback fact. It is never updated and never deleted. */
export function insertFeedbackFact(db: DatabaseSync, row: Nl013FeedbackFactRow): void {
  db.prepare(`INSERT INTO nl013_feedback_fact(project_id,feedback_id,run_id,snapshot_id,source_digest,revision,
    target_json,observed_start_frame,observed_end_frame_exclusive,body,body_sha256,request_digest,created_by,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    row.project_id, row.feedback_id, row.run_id, row.snapshot_id, row.source_digest, row.revision,
    row.target_json, row.observed_start_frame, row.observed_end_frame_exclusive, row.body, row.body_sha256,
    row.request_digest, row.created_by, row.created_at,
  );
}

/** One feedback fact, or null. */
export function readFeedbackFact(db: DatabaseSync, projectId: string, feedbackId: string): Nl013FeedbackFactRow | null {
  const row = db.prepare('SELECT * FROM nl013_feedback_fact WHERE project_id=? AND feedback_id=?').get(projectId, feedbackId) as Record<string, unknown> | undefined;
  if (row === undefined) return null;
  return {
    project_id: String(row.project_id),
    feedback_id: String(row.feedback_id),
    run_id: String(row.run_id),
    snapshot_id: String(row.snapshot_id),
    source_digest: String(row.source_digest),
    revision: Number(row.revision),
    target_json: String(row.target_json),
    observed_start_frame: Number(row.observed_start_frame),
    observed_end_frame_exclusive: Number(row.observed_end_frame_exclusive),
    body: String(row.body),
    body_sha256: String(row.body_sha256),
    request_digest: String(row.request_digest),
    created_by: String(row.created_by),
    created_at: String(row.created_at),
  };
}

/** Every feedback fact of a project, in the stable `(created_at, feedback_id)` order. */
export function listFeedbackFacts(db: DatabaseSync, projectId: string, runId?: string | null): Nl013FeedbackFactRow[] {
  const rows = (runId === undefined || runId === null
    ? db.prepare('SELECT * FROM nl013_feedback_fact WHERE project_id=? ORDER BY created_at, feedback_id').all(projectId)
    : db.prepare('SELECT * FROM nl013_feedback_fact WHERE project_id=? AND run_id=? ORDER BY created_at, feedback_id').all(projectId, runId)) as Record<string, unknown>[];
  return rows.map((row) => ({
    project_id: String(row.project_id),
    feedback_id: String(row.feedback_id),
    run_id: String(row.run_id),
    snapshot_id: String(row.snapshot_id),
    source_digest: String(row.source_digest),
    revision: Number(row.revision),
    target_json: String(row.target_json),
    observed_start_frame: Number(row.observed_start_frame),
    observed_end_frame_exclusive: Number(row.observed_end_frame_exclusive),
    body: String(row.body),
    body_sha256: String(row.body_sha256),
    request_digest: String(row.request_digest),
    created_by: String(row.created_by),
    created_at: String(row.created_at),
  }));
}

/** How many feedback facts a project holds. The zero-write proofs read this. */
export function countFeedbackFacts(db: DatabaseSync, projectId: string): number {
  return Number(db.prepare('SELECT count(*) AS n FROM nl013_feedback_fact WHERE project_id=?').get(projectId)?.n ?? 0);
}

/** Writes one resolution fact. There is at most one per feedback. */
export function insertFeedbackResolution(db: DatabaseSync, row: Nl013FeedbackResolutionRow): void {
  db.prepare(`INSERT INTO nl013_feedback_resolution(project_id,resolution_id,feedback_id,resolved_by,resolved_at,note)
    VALUES(?,?,?,?,?,?)`).run(
    row.project_id, row.resolution_id, row.feedback_id, row.resolved_by, row.resolved_at, row.note,
  );
}

/** The resolution of one feedback, or null. */
export function readFeedbackResolution(db: DatabaseSync, projectId: string, feedbackId: string): Nl013FeedbackResolutionRow | null {
  const row = db.prepare('SELECT * FROM nl013_feedback_resolution WHERE project_id=? AND feedback_id=?').get(projectId, feedbackId) as Record<string, unknown> | undefined;
  if (row === undefined) return null;
  return {
    project_id: String(row.project_id),
    resolution_id: String(row.resolution_id),
    feedback_id: String(row.feedback_id),
    resolved_by: String(row.resolved_by),
    resolved_at: String(row.resolved_at),
    note: row.note === null || row.note === undefined ? null : String(row.note),
  };
}

/** How many resolution facts a project holds. The zero-write proofs read this. */
export function countFeedbackResolutions(db: DatabaseSync, projectId: string): number {
  return Number(db.prepare('SELECT count(*) AS n FROM nl013_feedback_resolution WHERE project_id=?').get(projectId)?.n ?? 0);
}
