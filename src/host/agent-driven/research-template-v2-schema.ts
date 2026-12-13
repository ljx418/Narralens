import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { matchesFrozenAgentSchema, matchesFrozenSchemaNamespace } from './agent-schema-definition.js';
import { sealBackup, verifySealedBackup } from '../projects/sealed-backup-authority.js';
import { agentSchemaFingerprint, hasPersonalSchema, migratePersonalSchema, personalSchemaSql, PERSONAL_TEMPLATE_RECEIPT_DDL } from './personal-template-schema.js';
import { hasResearchSchema, migrateResearchSchema, researchSchemaSql } from './research-template-schema.js';
import { RevisionStore } from '../projects/revision-store.js';
import { canonicalJson } from '../creative/digest.js';
import {
  fileSystemV2SourceReader,
  isPublishedV2SourceIdentity,
  verifyV2SourceIdentity,
  v2SourceSqlDigest,
  type V2SourceIdentity,
  type V2SourceReader,
} from './research-template-v2-identity.js';
import {
  assertResearchV2Inputs,
  RESEARCH_PLAN_DIGEST_V1,
  RESEARCH_PLAN_V2_DIGEST,
  RESEARCH_V1_WORKFLOW_JSON,
  RESEARCH_V2_CAPABILITY_ID,
  RESEARCH_V2_CAPABILITY_VERSION,
  RESEARCH_V2_RECEIPT_ID,
  RESEARCH_V2_TEMPLATE_ID,
  RESEARCH_V2_WORKFLOW_JSON,
} from '../creative/research-plan-v2.js';

/**
 * NL-010 · personal-research-film v2 · the additive descendant schema migration.
 *
 * The v1 research template row is written lazily, the first time a research Run is
 * prepared. The v2 row names that row as its parent (`parent_version=1`), so a
 * database that never ran a research Run would carry a foreign key that points at
 * nothing. The approved resolution is option A: inside the same atomic migration the
 * exact v1 historical row is materialised when it is missing, and verified field by
 * field when it is there; only then is the unique v2 row and its receipt written.
 *
 * Everything else the contract asks for is here too:
 *
 *   - the v1 receipt, the v1 rows and the v1 namespace are never rewritten;
 *   - the expected v1 research receipt is read-only: when it is absent the
 *     migration refuses with `RESEARCH_V1_BASELINE_ABSENT` before the sealed
 *     backup and before the transaction is opened, so the receipt chain is never
 *     manufactured and the database stays byte-identical;
 *   - the rebuild happens in one `BEGIN IMMEDIATE` transaction, so an injected
 *     failure at any boundary leaves the database byte-identical to what it was;
 *   - the migration writes through the versioned source file
 *     `contracts/agent-driven-a.v2.migration.sql`, and the receipt's
 *     `migration_sha256` names the *source identity*: the complete control
 *     implementation plus the exact SQL bytes, not the SQL fragment alone - not the
 *     base migration either, whose bytes do not change when the v2 migration changes;
 *   - the receipt's own CHECK constraints reject a NUL byte inside a digest and a
 *     NULL primary key, which a length/GLOB test alone would accept.
 */

/** The SHA-256 of a UTF-8 string or of raw bytes. */
const sha = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex');

const COLUMNS = 'template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at';

/** The frozen digest of the v2 target schema (the whole CP-A0 target DDL). */
const V2_TARGET_SHA256 = '2fb3a15b2f19dad23d3d461a36b18c3c7090e5d510912740fcc6d121b8307e47';
/** The frozen digest of the v1 research target schema. */
const V1_RESEARCH_TARGET_SHA256 = '9f3da154226c6ec43d9bd568ad5e3717795aa78da6ba4d9c4d07c7ccbaef85a5';
/**
 * The frozen `to_fingerprint` of the v2 state.
 *
 * The rebuild recreates the table from the exact v2 target text, so the fingerprint is
 * reproducible offline from the frozen DDL alone. It is pinned here as well as compared
 * against the live schema, so a database that carries any other fingerprint is refused.
 */
const V2_TO_FINGERPRINT = 'b620b4cf7ea3b68dd61678a38a874a4c887fe5403c2606c6d2aea4749b5c0911';

/** The version constraint the v2 target widens. */
const V1_VERSION_CHECK = 'CHECK(version=1)';
const V2_VERSION_CHECK =
  "CHECK((template_id='personal-research-film' AND version IN(1,2)) OR (template_id IN('local-short-film','personal-short-film') AND version=1))";
/** The digest constraint the v2 target widens. */
const V2_DIGEST_CHECK =
  "CHECK(length(execution_digest)=64 AND ((template_id='local-short-film' AND execution_digest='b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32') OR (template_id='personal-short-film' AND execution_digest='4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f') OR (template_id='personal-research-film' AND version=1 AND execution_digest='1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c') OR (template_id='personal-research-film' AND version=2 AND execution_digest='43770358375e06b378909f1fe5668aaf5fb345f3619c5f6d063e0ebc607f7edc')))";

/** The ordered column tuple the parent receipt digest is taken over. */
const PARENT_TUPLE_COLUMNS = [
  'id',
  'from_fingerprint',
  'to_fingerprint',
  'target_schema_sha256',
  'ancestor_sha256',
  'backup_path',
  'backup_sha256',
] as const;

// --------------------------------------------------------------------------- //
// The versioned v2 migration source
// --------------------------------------------------------------------------- //

interface V2Source {
  /** The SHA-256 of the SQL source file's exact bytes. */
  readonly sha256: string;
  /** The v2 `cp_a0_template_version` DDL, byte-equal to the derived target. */
  readonly tableDdl: string;
  /** The two immutability triggers of the rebuilt table. */
  readonly triggers: readonly string[];
  /** The v2 receipt namespace: the table and its two triggers. */
  readonly receiptDdl: string;
  /** The statement that materialises the exact v1 historical row. */
  readonly baselineInsert: string;
  /** The statement that writes the unique v2 row. */
  readonly v2Insert: string;
  /** The statement that writes the v2 receipt. */
  readonly receiptInsert: string;
}

/** Splits a SQL text into statements, ignoring a `;` inside a quoted literal. */
function splitStatements(text: string): string[] {
  const statements: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      current += character;
      if (character === "'") {
        if (text[index + 1] === "'") {
          current += text[index + 1];
          index += 1;
        } else {
          quoted = false;
        }
      }
      continue;
    }
    if (character === "'") {
      quoted = true;
      current += character;
      continue;
    }
    if (character === ';') {
      // A trigger body is `BEGIN <statement>; ... END`: the `;` inside it does not
      // end the statement, so the block depth decides whether this `;` closes one.
      if (blockDepth(current) > 0) {
        current += character;
        continue;
      }
      if (current.trim() !== '') statements.push(`${current.trim()};`);
      current = '';
      continue;
    }
    current += character;
  }
  if (current.trim() !== '') statements.push(`${current.trim()};`);
  return statements;
}

/** How many trigger bodies (`BEGIN` without its `END`) the text still holds open. */
function blockDepth(text: string): number {
  const opens = (text.match(/\bBEGIN\b/gi) ?? []).length;
  const closes = (text.match(/\bEND\b/gi) ?? []).length;
  return opens - closes;
}

/** Reads the `-- @section` blocks of the migration source file. */
function parseSections(text: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('-- @section ')) {
      current = [];
      sections.set(trimmed.slice('-- @section '.length).trim(), current);
      continue;
    }
    if (current === null) continue;
    if (trimmed.startsWith('--')) continue;
    current.push(line);
  }
  return sections;
}

const V2_SOURCE_TEXT = readFileSync(
  new URL('../../../contracts/agent-driven-a.v2.migration.sql', import.meta.url),
  'utf8',
);

let cachedSource: V2Source | null = null;

/** The parsed v2 migration source. */
export function researchTemplateV2Source(): V2Source {
  if (cachedSource) return cachedSource;
  const sections = parseSections(V2_SOURCE_TEXT);
  const statementsOf = (name: string): string[] => {
    const body = sections.get(name);
    if (!body) throw new Error('RESEARCH_V2_SOURCE_SECTION_MISSING');
    return splitStatements(body.join('\n'));
  };
  const table = statementsOf('template-version-table');
  const triggers = statementsOf('template-version-triggers');
  const receipt = statementsOf('receipt');
  const baseline = statementsOf('baseline-row');
  const v2Row = statementsOf('v2-row');
  const receiptRow = statementsOf('receipt-row');
  if (table.length !== 1 || triggers.length !== 2 || receipt.length !== 3) {
    throw new Error('RESEARCH_V2_SOURCE_SHAPE_DRIFT');
  }
  if (baseline.length !== 1 || v2Row.length !== 1 || receiptRow.length !== 1) {
    throw new Error('RESEARCH_V2_SOURCE_ROW_SHAPE_DRIFT');
  }
  cachedSource = {
    sha256: sha(V2_SOURCE_TEXT),
    tableDdl: table[0]!,
    triggers,
    receiptDdl: receipt.join('\n'),
    baselineInsert: baseline[0]!,
    v2Insert: v2Row[0]!,
    receiptInsert: receiptRow[0]!,
  };
  return cachedSource;
}

/** The SHA-256 of the v2 SQL source file's exact bytes. */
export const researchTemplateV2SourceSqlSha256 = (): string => researchTemplateV2Source().sha256;

/**
 * The source identity of the v2 migration: the receipt's `migration_sha256`.
 *
 * It covers the complete control implementation plus the exact SQL bytes, so a change
 * in either invalidates the receipt instead of travelling with it.
 */
export const researchTemplateV2SourceIdentityDigest = (
  identityReader?: V2SourceReader,
): string => verifyV2SourceIdentity(identityReader ?? fileSystemV2SourceReader).digest;

// --------------------------------------------------------------------------- //
// The v2 target schema
// --------------------------------------------------------------------------- //

/**
 * The v2 target DDL: the shipped research target with exactly two widenings.
 *
 * Everything outside `cp_a0_template_version` stays byte-equal to the shipped base
 * source, which is why the target is derived and not re-typed.
 */
export function researchTemplateV2TargetSql(migration: string): string {
  const research = researchSchemaSql(migration);
  if (sha(research) !== V1_RESEARCH_TARGET_SHA256) throw new Error('RESEARCH_V1_TARGET_HASH_DRIFT');
  const digest = research.match(
    /CHECK\(length\(execution_digest\)=64 AND \(\(template_id='local-short-film'[\s\S]*?'[0-9a-f]{64}'\)\)\)/,
  );
  const versionOccurrences = research.split(V1_VERSION_CHECK).length - 1;
  if (versionOccurrences !== 1 || !digest) throw new Error('RESEARCH_V2_TARGET_SOURCE_DRIFT');
  const target = research.replace(V1_VERSION_CHECK, V2_VERSION_CHECK).replace(digest[0], V2_DIGEST_CHECK);
  if (sha(target) !== V2_TARGET_SHA256) throw new Error('RESEARCH_V2_TARGET_HASH_DRIFT');
  // The migration source file carries the same table DDL, so the hashed source and
  // the derived target cannot drift apart.
  const derived = target.match(/CREATE TABLE IF NOT EXISTS cp_a0_template_version\([\s\S]*?;\n/);
  if (!derived) throw new Error('RESEARCH_V2_TARGET_TABLE_MISSING');
  if (derived[0].trim() !== researchTemplateV2Source().tableDdl) {
    throw new Error('RESEARCH_V2_SOURCE_TABLE_DRIFT');
  }
  return target;
}

// --------------------------------------------------------------------------- //
// The trusted historical chain
// --------------------------------------------------------------------------- //

interface TrustedChain {
  readonly base: string;
  readonly personal: string;
  readonly research: string;
}

const trustedChains = new Map<string, TrustedChain>();

/**
 * The historical fingerprints, rebuilt from the shipped sources in a scratch database.
 *
 * The v1 receipts describe states this database has left behind, so their fingerprints
 * cannot be read from the live database any more. They are reconstructed instead, from
 * the shipped migration source alone, and the live receipts are checked against them.
 */
function trustedV1Chain(migration: string, baseDDL: string): TrustedChain {
  const key = sha(migration + baseDDL);
  const cached = trustedChains.get(key);
  if (cached) return cached;
  const store = new RevisionStore();
  try {
    const scratch = store.compose((db) => db);
    scratch.exec(baseDDL);
    scratch.exec(migration);
    const base = agentSchemaFingerprint(scratch);
    scratch
      .prepare('INSERT INTO agent_driven_schema_receipt VALUES(?,?,?)')
      .run('cp-a0-r4', sha(migration), base);
    migratePersonalSchema(scratch, ':memory:', migration, baseDDL);
    const personal = agentSchemaFingerprint(scratch);
    migrateResearchSchema(scratch, ':memory:', migration, baseDDL);
    const research = agentSchemaFingerprint(scratch);
    const value: TrustedChain = { base, personal, research };
    trustedChains.set(key, value);
    return value;
  } finally {
    store.close();
  }
}

interface AncestorReceipts {
  readonly base: Record<string, unknown>[];
  readonly personal: Record<string, unknown>[];
}

const ancestorReceipts = (db: DatabaseSync): AncestorReceipts => ({
  base: db.prepare('SELECT * FROM agent_driven_schema_receipt').all() as Record<string, unknown>[],
  personal: db.prepare('SELECT * FROM personal_template_schema_receipt').all() as Record<string, unknown>[],
});

// --------------------------------------------------------------------------- //
// Row helpers
// --------------------------------------------------------------------------- //

interface TemplateRow {
  readonly template_id: string;
  readonly version: number;
  readonly parent_version: number | null;
  readonly execution_digest: string;
  readonly capability_id: string;
  readonly capability_version: string;
  readonly definition_json: string;
  readonly created_at: string;
}

const templateRows = (db: DatabaseSync): TemplateRow[] =>
  db
    .prepare(`SELECT ${COLUMNS} FROM cp_a0_template_version ORDER BY template_id,version`)
    .all() as unknown as TemplateRow[];

/** The canonical text of a stored definition document, or a refusal. */
function canonicalDefinition(text: unknown): string {
  if (typeof text !== 'string') throw new Error('RESEARCH_V2_DEFINITION_NOT_TEXT');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('RESEARCH_V2_DEFINITION_NOT_JSON');
  }
  try {
    return canonicalJson(parsed);
  } catch {
    throw new Error('RESEARCH_V2_DEFINITION_NOT_CANONICAL');
  }
}

const isLowerHex = (value: unknown): boolean =>
  typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** The exact field tuple of the v1 historical row. */
function v1BaselineFields(row: TemplateRow): boolean {
  return (
    row.template_id === RESEARCH_V2_TEMPLATE_ID &&
    row.version === 1 &&
    row.parent_version === null &&
    row.execution_digest === RESEARCH_PLAN_DIGEST_V1 &&
    row.capability_id === RESEARCH_V2_CAPABILITY_ID &&
    row.capability_version === RESEARCH_V2_CAPABILITY_VERSION &&
    canonicalDefinition(row.definition_json) === RESEARCH_V1_WORKFLOW_JSON &&
    typeof row.created_at === 'string' &&
    row.created_at !== ''
  );
}

/** The exact field tuple of the v2 row. */
function v2RowFields(row: TemplateRow): boolean {
  return (
    row.template_id === RESEARCH_V2_TEMPLATE_ID &&
    row.version === 2 &&
    row.parent_version === 1 &&
    row.execution_digest === RESEARCH_PLAN_V2_DIGEST &&
    row.capability_id === RESEARCH_V2_CAPABILITY_ID &&
    row.capability_version === RESEARCH_V2_CAPABILITY_VERSION &&
    canonicalDefinition(row.definition_json) === RESEARCH_V2_WORKFLOW_JSON &&
    typeof row.created_at === 'string' &&
    row.created_at !== ''
  );
}

/**
 * The parent receipt digest: the SHA-256 over the v1 receipt's fixed ordered column
 * tuple, serialised by the repository's canonical JSON function.
 *
 * The tuple is an array, so the column order survives the serialisation. A JSON
 * object would sort its keys and lose exactly the order the contract names.
 */
function parentReceiptDigest(receipt: Record<string, unknown> | undefined): string {
  if (!receipt) throw new Error('RESEARCH_V1_RECEIPT_ABSENT');
  const tuple = PARENT_TUPLE_COLUMNS.map((column) => {
    const value = receipt[column];
    if (typeof value !== 'string') throw new Error('RESEARCH_V1_RECEIPT_FIELD_TYPE');
    return value;
  });
  return sha(canonicalJson(tuple));
}

/**
 * Verifies the preserved personal receipt against the trusted historical chain.
 *
 * The live schema has left the personal state behind, so the personal receipt cannot
 * be verified against the live database the way the single-state verifier does it. It
 * is verified against the state it actually describes instead.
 */
function verifyPersonalReceipt(
  receipt: Record<string, unknown>,
  chain: TrustedChain,
  migration: string,
): void {
  if (receipt.id !== 'personal-short-film@1') throw new Error('RESEARCH_V2_PERSONAL_IDENTITY');
  if (receipt.from_fingerprint !== chain.base) throw new Error('RESEARCH_V2_PERSONAL_FROM');
  if (receipt.to_fingerprint !== chain.personal) throw new Error('RESEARCH_V2_PERSONAL_TO');
  if (receipt.target_schema_sha256 !== sha(personalSchemaSql(migration))) {
    throw new Error('RESEARCH_V2_PERSONAL_TARGET');
  }
}

/** Verifies the preserved v1 research receipt against the trusted historical chain. */
function verifyResearchReceipt(
  receipt: Record<string, unknown>,
  chain: TrustedChain,
  ancestors: AncestorReceipts,
  migration: string,
): void {
  if (receipt.id !== 'personal-research-film@1') throw new Error('RESEARCH_V1_RECEIPT_IDENTITY');
  if (receipt.from_fingerprint !== chain.personal) throw new Error('RESEARCH_V1_RECEIPT_FROM');
  if (receipt.to_fingerprint !== chain.research) throw new Error('RESEARCH_V1_RECEIPT_TO');
  if (receipt.target_schema_sha256 !== sha(researchSchemaSql(migration))) {
    throw new Error('RESEARCH_V1_RECEIPT_TARGET');
  }
  if (receipt.ancestor_sha256 !== sha(JSON.stringify(ancestors))) {
    throw new Error('RESEARCH_V1_RECEIPT_ANCESTOR');
  }
}

// --------------------------------------------------------------------------- //
// Public surface
// --------------------------------------------------------------------------- //

/** Whether this database already carries the v2 receipt namespace. */
export const hasResearchTemplateV2Schema = (db: DatabaseSync): boolean =>
  !!db
    .prepare("SELECT 1 FROM sqlite_schema WHERE name GLOB 'research_template_v2_schema_receipt*' LIMIT 1")
    .get();

/** The boolean-only inspection of the whole v2 chain. */
export function researchTemplateV2SchemaChecks(
  db: DatabaseSync,
  migration: string,
  baseDDL: string,
  identityReader?: V2SourceReader,
): Readonly<Record<string, boolean>> {
  const checks: Record<string, boolean> = {};
  // The source identity is verified on its own, so a drift is named instead of being
  // folded into the unreadable diagnostic.
  let identity: V2SourceIdentity | null = null;
  try {
    identity = verifyV2SourceIdentity(identityReader ?? fileSystemV2SourceReader);
  } catch {
    identity = null;
  }
  try {
    assertResearchV2Inputs();
    const source = researchTemplateV2Source();
    const target = researchTemplateV2TargetSql(migration);
    const chain = trustedV1Chain(migration, baseDDL);
    const ancestors = ancestorReceipts(db);
    checks.receipt_namespace = matchesFrozenSchemaNamespace(
      db,
      source.receiptDdl,
      'research_template_v2_schema_receipt',
    );
    const base = ancestors.base[0];
    const personal = ancestors.personal[0];
    checks.base_identity =
      ancestors.base.length === 1 && base?.id === 'cp-a0-r4' && base.schema_sha256 === sha(migration);
    checks.base_fingerprint = base?.schema_fingerprint === chain.base;
    checks.personal_identity = ancestors.personal.length === 1 && personal?.id === 'personal-short-film@1';
    checks.personal_from = personal?.from_fingerprint === chain.base;
    checks.personal_to = personal?.to_fingerprint === chain.personal;
    checks.personal_target = personal?.target_schema_sha256 === sha(personalSchemaSql(migration));
    const research = db.prepare('SELECT * FROM research_template_schema_receipt').all() as Record<
      string,
      unknown
    >[];
    checks.research_identity = research.length === 1 && research[0]?.id === 'personal-research-film@1';
    checks.research_from = research[0]?.from_fingerprint === chain.personal;
    checks.research_to = research[0]?.to_fingerprint === chain.research;
    checks.research_target = research[0]?.target_schema_sha256 === V1_RESEARCH_TARGET_SHA256;
    checks.research_ancestor = research[0]?.ancestor_sha256 === sha(JSON.stringify(ancestors));
    const v2 = db.prepare('SELECT * FROM research_template_v2_schema_receipt').all() as Record<
      string,
      unknown
    >[];
    checks.v2_identity = v2.length === 1 && v2[0]?.id === RESEARCH_V2_RECEIPT_ID;
    checks.v2_parent = v2.length === 1 && v2[0]?.parent_receipt_sha256 === parentReceiptDigest(research[0]);
    checks.v2_from = v2[0]?.from_fingerprint === chain.research;
    checks.v2_to =
      v2[0]?.to_fingerprint === agentSchemaFingerprint(db) &&
      v2[0]?.to_fingerprint === V2_TO_FINGERPRINT;
    checks.v2_target = v2[0]?.target_schema_sha256 === sha(target);
    // The receipt names the source identity, and the identity has to be the one the
    // bytes on disk produce and the SQL this migration actually executes.
    checks.v2_source_identity =
      identity !== null && v2SourceSqlDigest(identity) === source.sha256;
    // The receipt's identity has to be a PUBLISHED one.
    //
    // It used to have to be exactly the identity the current bytes produce, and that is
    // what breaks an existing database: a receipt written by the implementation that
    // was current at the time names THAT identity, and today's implementation names a
    // different one. A receipt that says "I was made by this identity" is not forgery
    // just because the tree has moved on.
    //
    // So the receipt is compared against the PUBLISHED identity set: the current pin,
    // which the tree still answers to strictly, and the identities that were published
    // and reviewed before the tree moved. A digest that is in neither set is refused.
    // Everything else about the receipt is still checked item by item - the schema
    // fingerprint, the parent chain, the backup shape and the version rows - so
    // widening this one comparison does not widen the receipt's meaning.
    checks.v2_migration = identity !== null && isPublishedV2SourceIdentity(v2[0]?.migration_sha256);
    checks.v2_backup =
      v2.length === 1 &&
      ((v2[0]?.backup_path === '' && v2[0]?.backup_sha256 === '') ||
        (typeof v2[0]?.backup_path === 'string' &&
          v2[0].backup_path !== '' &&
          isLowerHex(v2[0]?.backup_sha256)));
    const rows = templateRows(db);
    const v1 = rows.filter((row) => row.template_id === RESEARCH_V2_TEMPLATE_ID && row.version === 1);
    const v2Rows = rows.filter((row) => row.template_id === RESEARCH_V2_TEMPLATE_ID && row.version === 2);
    checks.v1_baseline_cardinality = v1.length === 1;
    checks.v1_baseline_fields = v1.length === 1 && v1BaselineFields(v1[0]!);
    checks.v2_row_cardinality = v2Rows.length === 1;
    checks.v2_row_fields = v2Rows.length === 1 && v2RowFields(v2Rows[0]!);
    checks.target_schema = matchesFrozenAgentSchema(db, target, baseDDL);
    checks.foreign_keys = db.prepare('PRAGMA foreign_key_check').all().length === 0;
  } catch {
    checks.diagnostic_unreadable = false;
  }
  return checks;
}

/**
 * The versioned chain verifier.
 *
 * It replaces the single-state research verifier: the historical base, personal and
 * research-v1 receipts are checked against the states they actually describe, and the
 * current schema and the v2 receipt are checked against the exact v2 target.
 */
export function verifyResearchTemplateV2Schema(
  db: DatabaseSync,
  migration: string,
  baseDDL: string,
  identityReader?: V2SourceReader,
): boolean {
  const checks = researchTemplateV2SchemaChecks(db, migration, baseDDL, identityReader);
  return Object.keys(checks).length === 26 && Object.values(checks).every(Boolean);
}

export interface ResearchV2MigrationHooks {
  /** After the rows were copied into the replacement table. */
  readonly afterCopy?: () => void;
  /** After the replacement table became the live table. */
  readonly afterSwap?: () => void;
  /** After the receipt namespace exists, before the receipt row is written. */
  readonly beforeReceipt?: () => void;
}

/**
 * The v2 additive migration.
 *
 * It is one transaction: the table is rebuilt with the v2 target DDL, the exact v1
 * historical row is materialised when the lazy baseline is missing, the unique v2 row
 * is written, and the v2 receipt is written last. A failure at any boundary rolls the
 * whole thing back, and the pre-migration database stays byte-identical.
 */
export function migrateResearchTemplateV2Schema(
  db: DatabaseSync,
  path: string,
  migration: string,
  baseDDL: string,
  hooks: ResearchV2MigrationHooks = {},
  identityReader?: V2SourceReader,
): void {
  if (db.isTransaction) throw new Error('RESEARCH_V2_MIGRATION_INSIDE_TRANSACTION');
  assertResearchV2Inputs();
  const source = researchTemplateV2Source();
  // The source identity is verified before anything is written: the receipt names the
  // complete control implementation plus the exact SQL bytes, and a migration whose
  // bytes do not match the pin is refused with the database untouched.
  const identity = verifyV2SourceIdentity(identityReader ?? fileSystemV2SourceReader);
  if (v2SourceSqlDigest(identity) !== source.sha256) {
    throw new Error('RESEARCH_V2_SOURCE_SQL_IDENTITY_DRIFT');
  }
  if (hasResearchTemplateV2Schema(db)) {
    if (!verifyResearchTemplateV2Schema(db, migration, baseDDL, identityReader)) {
      throw new Error('RESEARCH_V2_SCHEMA_UNVERIFIABLE');
    }
    return;
  }
  if (!hasPersonalSchema(db)) throw new Error('RESEARCH_V2_PARENT_MISSING');
  if (!matchesFrozenSchemaNamespace(db, PERSONAL_TEMPLATE_RECEIPT_DDL, 'personal_template_schema_receipt')) {
    throw new Error('RESEARCH_V2_PARENT_NAMESPACE');
  }
  const personalReceipts = db.prepare('SELECT * FROM personal_template_schema_receipt').all() as Record<
    string,
    unknown
  >[];
  if (personalReceipts.length !== 1) throw new Error('RESEARCH_V2_PARENT_CARDINALITY');
  if (!hasResearchSchema(db)) throw new Error('RESEARCH_V1_BASELINE_MISSING');
  const target = researchTemplateV2TargetSql(migration);
  // The expected v1 research receipt is read-only here. It is never written, rebuilt
  // or backfilled: a chain without it is refused right here, before the sealed backup
  // is taken and before the transaction is opened, so the live database stays
  // byte-identical and the receipt chain is never manufactured.
  const researchReceipts = db.prepare('SELECT * FROM research_template_schema_receipt').all() as Record<
    string,
    unknown
  >[];
  if (researchReceipts.length > 1) throw new Error('RESEARCH_V1_RECEIPT_DUPLICATE');
  if (researchReceipts.length !== 1) throw new Error('RESEARCH_V1_BASELINE_ABSENT');
  const present = researchReceipts[0]!;
  const chain = trustedV1Chain(migration, baseDDL);
  verifyPersonalReceipt(personalReceipts[0]!, chain, migration);
  const ancestors = ancestorReceipts(db);
  verifyResearchReceipt(present, chain, ancestors, migration);
  const before = JSON.stringify(templateRows(db));
  let backup = '';
  let backupHash = '';
  if (path !== ':memory:') {
    // The sealed copy is verified before the live database is touched: a refusal here
    // leaves the live database exactly as it was, because the transaction below has
    // not been opened yet.
    const sealed = sealBackup(db, path, 'pre-research-v2');
    backup = sealed.path;
    verifySealedBackup(sealed, path, 'RESEARCH_V2_BACKUP_UNVERIFIABLE', (copy) => {
      const copyRows = JSON.stringify(templateRows(copy));
      const copyReceipt = JSON.stringify(
        copy.prepare('SELECT * FROM research_template_schema_receipt').all(),
      );
      const liveReceipt = JSON.stringify(researchReceipts);
      if (copyRows !== before || copyReceipt !== liveReceipt) return false;
      return verifyResearchSchemaCopy(copy, migration, baseDDL);
    });
    backupHash = sealed.sha256;
  }
  const createdAt = new Date().toISOString();
  db.exec('PRAGMA foreign_keys=OFF');
  if (db.prepare('PRAGMA foreign_keys').get()?.foreign_keys !== 0) {
    throw new Error('RESEARCH_V2_MIGRATION_INSIDE_TRANSACTION');
  }
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (JSON.stringify(ancestorReceipts(db)) !== JSON.stringify(ancestors)) {
        throw new Error('RESEARCH_V2_PARENT_MOVED');
      }
      try {
        verifyPersonalReceipt(
          db.prepare('SELECT * FROM personal_template_schema_receipt').all()[0] as Record<
            string,
            unknown
          >,
          chain,
          migration,
        );
      } catch {
        throw new Error('RESEARCH_V2_PARENT_MOVED');
      }
      // 1. Rebuild the template table with the exact v2 target DDL. The replacement
      //    table carries the target constraints, the rows are copied byte for byte,
      //    and the live table is recreated from the target text itself, so the stored
      //    schema is the frozen target rather than a renamed copy of it.
      db.exec(source.tableDdl.replace('cp_a0_template_version(', 'research_template_v2_next('));
      db.exec(
        `INSERT INTO research_template_v2_next(${COLUMNS}) SELECT ${COLUMNS} FROM cp_a0_template_version`,
      );
      hooks.afterCopy?.();
      if (
        JSON.stringify(
          db
            .prepare(
              `SELECT ${COLUMNS} FROM research_template_v2_next ORDER BY template_id,version`,
            )
            .all(),
        ) !== before
      ) {
        throw new Error('RESEARCH_V2_COPY_MISMATCH');
      }
      db.exec('DROP TABLE cp_a0_template_version;');
      db.exec(source.tableDdl);
      db.exec(
        `INSERT INTO cp_a0_template_version(${COLUMNS}) SELECT ${COLUMNS} FROM research_template_v2_next`,
      );
      db.exec('DROP TABLE research_template_v2_next;');
      for (const trigger of source.triggers) db.exec(trigger);
      hooks.afterSwap?.();
      // 2. The v1 historical row: materialised when the lazy baseline is missing,
      //    verified field by field when it is already there. Never overwritten.
      const baseline = db
        .prepare(`SELECT ${COLUMNS} FROM cp_a0_template_version WHERE template_id=? AND version=1`)
        .all(RESEARCH_V2_TEMPLATE_ID) as unknown as TemplateRow[];
      if (baseline.length > 1) throw new Error('RESEARCH_V1_BASELINE_DUPLICATE');
      if (baseline.length === 1) {
        if (!v1BaselineFields(baseline[0]!)) throw new Error('RESEARCH_V1_BASELINE_DRIFT');
      } else {
        db.prepare(source.baselineInsert).run(createdAt);
      }
      // 3. The unique v2 row.
      const existing = db
        .prepare(`SELECT ${COLUMNS} FROM cp_a0_template_version WHERE template_id=? AND version=2`)
        .all(RESEARCH_V2_TEMPLATE_ID) as unknown as TemplateRow[];
      if (existing.length > 0) throw new Error('RESEARCH_V2_ROW_ALREADY_PRESENT');
      db.prepare(source.v2Insert).run(createdAt);
      // 4. The v2 namespace and the v2 receipt row. The v1 receipt is read-only
      //    here: this transaction never writes into the v1 receipt namespace, and it
      //    never manufactures a v1 receipt that is missing.
      db.exec(source.receiptDdl);
      hooks.beforeReceipt?.();
      // The parent digest is taken over the v1 receipt as it now stands in the
      // database, so the two receipts can never disagree about their ancestry.
      const researchRow = db.prepare('SELECT * FROM research_template_schema_receipt').all()[0] as
        | Record<string, unknown>
        | undefined;
      db.prepare(source.receiptInsert).run(
        parentReceiptDigest(researchRow),
        chain.research,
        agentSchemaFingerprint(db),
        sha(target),
        identity.digest,
        backup,
        backupHash,
      );
      // 5. The whole chain has to verify before the commit.
      if (db.prepare('PRAGMA foreign_key_check').all().length) {
        throw new Error('RESEARCH_V2_FOREIGN_KEY_FAILURE');
      }
      if (!matchesFrozenAgentSchema(db, target, baseDDL)) throw new Error('RESEARCH_V2_TARGET_DRIFT');
      if (!verifyResearchTemplateV2Schema(db, migration, baseDDL, identityReader)) {
        const failed = Object.entries(
          researchTemplateV2SchemaChecks(db, migration, baseDDL, identityReader),
        )
          .filter(([, ok]) => !ok)
          .map(([name]) => name)
          .join(',');
        throw new Error('RESEARCH_V2_RECEIPT_FAILURE:' + failed);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.exec('PRAGMA foreign_keys=ON');
  }
  if (db.prepare('PRAGMA foreign_keys').get()?.foreign_keys !== 1) {
    throw new Error('RESEARCH_V2_FOREIGN_KEYS_DISABLED');
  }
}

/** Whether a sealed copy still is the research-v1 state it was sealed from. */
function verifyResearchSchemaCopy(
  copy: DatabaseSync,
  migration: string,
  baseDDL: string,
): boolean {
  try {
    const target = researchSchemaSql(migration);
    if (!matchesFrozenAgentSchema(copy, target, baseDDL)) return false;
    const rows = copy.prepare('SELECT * FROM research_template_schema_receipt').all();
    return rows.length === 1 && rows[0]?.to_fingerprint === agentSchemaFingerprint(copy);
  } catch {
    return false;
  }
}
