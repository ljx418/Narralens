import { it, expect } from 'vitest';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import {
  agentSchemaMigrationSource,
  agentSchemaReceiptDdl,
  applyAgentSchema,
  enablePersonalTemplateSchema,
  enableResearchTemplateSchema,
  enableResearchTemplateV2Schema,
} from '../../../src/host/agent-driven/agent-schema.js';
import {
  hasResearchTemplateV2Schema,
  migrateResearchTemplateV2Schema,
  researchTemplateV2SchemaChecks,
  researchTemplateV2Source,
  researchTemplateV2TargetSql,
  verifyResearchTemplateV2Schema,
} from '../../../src/host/agent-driven/research-template-v2-schema.js';
import { verifyResearchSchema } from '../../../src/host/agent-driven/research-template-schema.js';
import { executionProfile } from '../../../src/host/creative/execution-profile.js';
import {
  RESEARCH_PLAN_V2,
  RESEARCH_PLAN_V2_DIGEST,
  RESEARCH_V1_WORKFLOW_JSON,
  RESEARCH_V2_GATES,
  RESEARCH_V2_GATES_DIGEST,
  RESEARCH_V2_WORKFLOW_JSON,
  assertResearchV2Inputs,
  planGateList,
} from '../../../src/host/creative/research-plan-v2.js';
import { canonicalDigest, canonicalJson } from '../../../src/host/creative/digest.js';
import {
  V2_PUBLISHED_CURRENT_IDENTITY_DIGEST,
  V2_PUBLISHED_HISTORICAL_IDENTITY_DIGEST,
  V2_SOURCE_IDENTITY_DIGEST,
  fileSystemV2SourceReader,
  isPublishedV2SourceIdentity,
  publishedHistoricalV2SourceIdentities,
  v2SourceManifestBodyDigest,
  type V2SourceReader,
} from '../../../src/host/agent-driven/research-template-v2-identity.js';

const MIGRATION_SOURCE = readFileSync(
  new URL('../../../contracts/agent-driven-a.v2.migration.sql', import.meta.url),
  'utf8',
);
const sha = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');
const BASE_MIGRATION_SHA = '5572530b5036728e414a0653fc36fd43958874a3a89cc8223e3984194c4a1fa4';

const insertRow = (
  store: RevisionStore,
  templateId: string,
  definition: unknown,
  createdAt = '2026-12-02',
): void => {
  store
    .compose((db) =>
      db
        .prepare('INSERT INTO cp_a0_template_version VALUES(?,?,?,?,?,?,?,?)')
        .run(
          templateId,
          1,
          null,
          executionProfile(templateId).workflow.execution_digest,
          'clip.prepare',
          '1',
          typeof definition === 'string' ? definition : JSON.stringify(definition),
          createdAt,
        ),
    );
};

/** A database at the research-v1 state, with the three lazy template rows absent. */
const researchV1Database = (store: RevisionStore, path: string): void => {
  store.compose((db) => applyAgentSchema(db));
  insertRow(store, 'local-short-film', executionProfile('local-short-film').workflow);
  store.compose((db) => enablePersonalTemplateSchema(db, path));
  insertRow(store, 'personal-short-film', executionProfile('personal-short-film').workflow);
  store.compose((db) => enableResearchTemplateSchema(db, path));
};

/** Everything the database holds, so a rollback can be compared with its origin. */
const logicalSnapshot = (db: DatabaseSync): string => {
  const objects = db
    .prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name")
    .all();
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as { name: string }[];
  const data: Record<string, unknown[]> = {};
  for (const table of tables) data[table.name] = db.prepare(`SELECT * FROM "${table.name}"`).all();
  return JSON.stringify({ objects, data });
};

const templateRows = (db: DatabaseSync): Record<string, unknown>[] =>
  db
    .prepare(
      'SELECT template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at FROM cp_a0_template_version ORDER BY template_id,version',
    )
    .all() as unknown as Record<string, unknown>[];

/**
 * Removes the v1 research receipt row from a research-v1 database.
 *
 * The receipt table refuses deletion on its own, so the fixture drops the guard
 * trigger, deletes the row and restores that trigger from its own stored text. The
 * schema therefore stays byte-identical to what the shipped v1 migration left
 * behind - only the receipt row is gone, which is the broken chain the contract
 * describes.
 */
const removeV1ResearchReceipt = (store: RevisionStore): void => {
  store.compose((db) => {
    const trigger = db
      .prepare(
        "SELECT sql FROM sqlite_schema WHERE type='trigger' AND name='research_template_schema_receipt_no_delete'",
      )
      .get() as { sql: string } | undefined;
    if (!trigger?.sql) throw new Error('TEST_FIXTURE_RECEIPT_GUARD_MISSING');
    db.exec('DROP TRIGGER research_template_schema_receipt_no_delete');
    db.exec('DELETE FROM research_template_schema_receipt');
    db.exec(trigger.sql);
  });
};

it('materialises the exact v1 historical row and the unique v2 row on a fresh database', () => {
  const dir = mkdtempSync(join(tmpdir(), 'narralens-research-v2-'));
  const path = join(dir, 'host.sqlite');
  let store = new RevisionStore(path);
  try {
    researchV1Database(store, path);
    // The lazy baseline is missing: no research row was ever written.
    expect(
      store
        .compose((db) =>
          db
            .prepare("SELECT count(*) AS n FROM cp_a0_template_version WHERE template_id='personal-research-film'")
            .get()?.n,
        ),
    ).toBe(0);
    store.compose((db) => enableResearchTemplateV2Schema(db, path));
    const rows = store.compose((db) => templateRows(db));
    const v1 = rows.find((row) => row.version === 1 && row.template_id === 'personal-research-film');
    const v2 = rows.find((row) => row.version === 2 && row.template_id === 'personal-research-film');
    expect(v1).toBeDefined();
    expect(v1?.parent_version).toBeNull();
    expect(v1?.execution_digest).toBe('1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c');
    expect(v1?.capability_id).toBe('clip.prepare');
    expect(v1?.capability_version).toBe('1');
    expect(v1?.definition_json).toBe(RESEARCH_V1_WORKFLOW_JSON);
    expect(v2).toBeDefined();
    expect(v2?.parent_version).toBe(1);
    expect(v2?.execution_digest).toBe(RESEARCH_PLAN_V2_DIGEST);
    expect(v2?.definition_json).toBe(RESEARCH_V2_WORKFLOW_JSON);
    // The foreign key of the v2 row is satisfied by the materialised baseline.
    expect(store.compose((db) => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]);
    expect(store.compose((db) => hasResearchTemplateV2Schema(db))).toBe(true);
    expect(store.compose((db) => verifyResearchTemplateV2Schema(db, '', ''))).toBe(false);
    const receipt = store
      .compose((db) => db.prepare('SELECT * FROM research_template_v2_schema_receipt').get()) as
      | Record<string, unknown>
      | undefined;
    expect(receipt?.id).toBe('personal-research-film@2');
    // The receipt names the source identity: the complete control implementation
    // plus the exact SQL bytes.
    expect(receipt?.migration_sha256).toBe(V2_SOURCE_IDENTITY_DIGEST);
    // The v2 migration names its own source, not the base migration, and not the
    // SQL fragment alone.
    expect(receipt?.migration_sha256).not.toBe(BASE_MIGRATION_SHA);
    expect(receipt?.migration_sha256).not.toBe(sha(MIGRATION_SOURCE));
    expect(receipt?.target_schema_sha256).toBe(
      '2fb3a15b2f19dad23d3d461a36b18c3c7090e5d510912740fcc6d121b8307e47',
    );
    expect(receipt?.to_fingerprint).toBe(
      'b620b4cf7ea3b68dd61678a38a874a4c887fe5403c2606c6d2aea4749b5c0911',
    );
    // The sealed pre-migration copy exists and is the pair the receipt names.
    const backups = readdirSync(dir).filter((name) => name.includes('.pre-research-v2-'));
    expect(backups).toHaveLength(1);
    expect(sha(readFileSync(join(dir, backups[0]!)))).toBe(receipt?.backup_sha256);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('is idempotent on an existing database: the second run writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'narralens-research-v2-'));
  const path = join(dir, 'host.sqlite');
  let store = new RevisionStore(path);
  try {
    researchV1Database(store, path);
    store.compose((db) => enableResearchTemplateV2Schema(db, path));
    const before = store.compose((db) => logicalSnapshot(db));
    const backups = readdirSync(dir).filter((name) => name.includes('.pre-research-v2-'));
    store.compose((db) => enableResearchTemplateV2Schema(db, path));
    expect(store.compose((db) => logicalSnapshot(db))).toBe(before);
    // A second run seals no second backup: it verified and returned.
    expect(readdirSync(dir).filter((name) => name.includes('.pre-research-v2-'))).toEqual(backups);
    // The startup path reopens the migrated database and accepts it.
    store.close();
    store = new RevisionStore(path);
    expect(() => store.compose((db) => applyAgentSchema(db))).not.toThrow();
    expect(() => store.compose((db) => enableResearchTemplateSchema(db, path))).not.toThrow();
    expect(store.compose((db) => logicalSnapshot(db))).toBe(before);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('verifies an existing v1 baseline instead of overwriting it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'narralens-research-v2-'));
  const path = join(dir, 'host.sqlite');
  const store = new RevisionStore(path);
  try {
    researchV1Database(store, path);
    insertRow(
      store,
      'personal-research-film',
      executionProfile('personal-research-film').workflow,
      '2026-01-01T00:00:00.000Z',
    );
    const before = store.compose((db) => templateRows(db));
    store.compose((db) => enableResearchTemplateV2Schema(db, path));
    const after = store.compose((db) => templateRows(db));
    const v1 = after.find((row) => row.version === 1 && row.template_id === 'personal-research-film');
    const original = before.find(
      (row) => row.version === 1 && row.template_id === 'personal-research-film',
    );
    // The historical row keeps its own timestamp: it was not rewritten.
    expect(v1?.created_at).toBe('2026-01-01T00:00:00.000Z');
    expect(v1).toEqual(original);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('refuses a drifted v1 baseline with zero writes', () => {
  for (const drift of [
    // a definition that is valid JSON but not the shipped v1 definition
    '{"template_id":"personal-research-film","template_version":1}',
    // a capability the v1 row never carried
    'snapshot.render',
  ]) {
    const dir = mkdtempSync(join(tmpdir(), 'narralens-research-v2-'));
    const path = join(dir, 'host.sqlite');
    const store = new RevisionStore(path);
    try {
      researchV1Database(store, path);
      store.compose((db) =>
        db
          .prepare('INSERT INTO cp_a0_template_version VALUES(?,?,?,?,?,?,?,?)')
          .run(
            'personal-research-film',
            1,
            null,
            '1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c',
            drift === 'snapshot.render' ? 'snapshot.render' : 'clip.prepare',
            '1',
            drift === 'snapshot.render'
              ? RESEARCH_V1_WORKFLOW_JSON
              : '{"template_id":"personal-research-film","template_version":1}',
            '2026-01-01T00:00:00.000Z',
          ),
      );
      const before = store.compose((db) => logicalSnapshot(db));
      expect(() => store.compose((db) => enableResearchTemplateV2Schema(db, path))).toThrow(
        /RESEARCH_V1_BASELINE_DRIFT/,
      );
      expect(store.compose((db) => logicalSnapshot(db))).toBe(before);
      expect(store.compose((db) => hasResearchTemplateV2Schema(db))).toBe(false);
      expect(
        store.compose((db) =>
          db.prepare("SELECT count(*) AS n FROM cp_a0_template_version WHERE version=2").get()?.n,
        ),
      ).toBe(0);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

it('refuses a missing v1 research receipt with zero writes and never manufactures it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'narralens-research-v2-'));
  const path = join(dir, 'host.sqlite');
  const store = new RevisionStore(path);
  try {
    researchV1Database(store, path);
    // The v1 receipt chain is real and complete before the fixture breaks it.
    expect(
      store.compose((db) =>
        db.prepare('SELECT count(*) AS n FROM research_template_schema_receipt').get()?.n,
      ),
    ).toBe(1);
    removeV1ResearchReceipt(store);
    const before = store.compose((db) => logicalSnapshot(db));
    const filesBefore = readdirSync(dir).sort();
    // The exact rejection code, not a message that happens to contain it.
    let code: string | undefined;
    try {
      store.compose((db) =>
        migrateResearchTemplateV2Schema(
          db,
          path,
          agentSchemaMigrationSource(),
          agentSchemaReceiptDdl(),
        ),
      );
    } catch (error) {
      code = (error as Error).message;
    }
    expect(code).toBe('RESEARCH_V1_BASELINE_ABSENT');
    // The database is byte-identical: the refusal happened before any write.
    expect(store.compose((db) => logicalSnapshot(db))).toBe(before);
    // No sealed backup was taken either.
    expect(readdirSync(dir).filter((name) => name.includes('.pre-research-v2-'))).toEqual([]);
    expect(readdirSync(dir).sort()).toEqual(filesBefore);
    // The v1 receipt was not rewritten, and no v2 receipt, schema or row exists.
    expect(
      store.compose((db) =>
        db.prepare('SELECT count(*) AS n FROM research_template_schema_receipt').get()?.n,
      ),
    ).toBe(0);
    expect(store.compose((db) => hasResearchTemplateV2Schema(db))).toBe(false);
    expect(
      store.compose((db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM sqlite_schema WHERE name GLOB 'research_template_v2_schema_receipt*'",
          )
          .get()?.n,
      ),
    ).toBe(0);
    // Neither the v2 row nor the v1 baseline row was materialised.
    expect(
      store.compose((db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM cp_a0_template_version WHERE template_id='personal-research-film'",
          )
          .get()?.n,
      ),
    ).toBe(0);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('rolls back completely when the migration is interrupted at any boundary', () => {
  for (const boundary of ['afterCopy', 'afterSwap', 'beforeReceipt'] as const) {
    const dir = mkdtempSync(join(tmpdir(), 'narralens-research-v2-'));
    const path = join(dir, 'host.sqlite');
    let store = new RevisionStore(path);
    try {
      researchV1Database(store, path);
      const before = store.compose((db) => logicalSnapshot(db));
      expect(() =>
        store.compose((db) =>
          migrateResearchTemplateV2Schema(db, path, agentSchemaMigrationSource(), agentSchemaReceiptDdl(), {
            [boundary]: () => {
              throw new Error('INJECTED_' + boundary);
            },
          }),
        ),
      ).toThrow(/INJECTED_/);
      expect(store.compose((db) => logicalSnapshot(db))).toBe(before);
      expect(store.compose((db) => hasResearchTemplateV2Schema(db))).toBe(false);
      expect(store.compose((db) => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]);
      expect(store.compose((db) => db.prepare('PRAGMA foreign_keys').get()?.foreign_keys)).toBe(1);
      // The database reopens and the migration can be retried.
      store.close();
      store = new RevisionStore(path);
      expect(() => store.compose((db) => applyAgentSchema(db))).not.toThrow();
      expect(() => store.compose((db) => enableResearchTemplateV2Schema(db, path))).not.toThrow();
      expect(
        store.compose((db) =>
          db.prepare("SELECT count(*) AS n FROM cp_a0_template_version WHERE version=2").get()?.n,
        ),
      ).toBe(1);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

it('preserves the historical receipts byte for byte and retires the single-state verifier', () => {
  const dir = mkdtempSync(join(tmpdir(), 'narralens-research-v2-'));
  const path = join(dir, 'host.sqlite');
  const store = new RevisionStore(path);
  try {
    researchV1Database(store, path);
    const ancestors = store.compose((db) => ({
      base: db.prepare('SELECT * FROM agent_driven_schema_receipt').all(),
      personal: db.prepare('SELECT * FROM personal_template_schema_receipt').all(),
      research: db.prepare('SELECT * FROM research_template_schema_receipt').all(),
    }));
    store.compose((db) => enableResearchTemplateV2Schema(db, path));
    const after = store.compose((db) => ({
      base: db.prepare('SELECT * FROM agent_driven_schema_receipt').all(),
      personal: db.prepare('SELECT * FROM personal_template_schema_receipt').all(),
      research: db.prepare('SELECT * FROM research_template_schema_receipt').all(),
    }));
    expect(after.base).toEqual(ancestors.base);
    expect(after.personal).toEqual(ancestors.personal);
    expect(after.research).toEqual(ancestors.research);
    // The old single-state verifier cannot accept a descendant schema; the versioned
    // chain verifier is what replaces it.
    expect(verifyResearchSchema(store.compose((db) => db), '', '')).toBe(false);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('rejects a NUL byte, a NULL identity and a second row in the v2 receipt', () => {
  const store = new RevisionStore();
  try {
    const source = researchTemplateV2Source();
    const hex = 'a'.repeat(64);
    const insert = (values: {
      id?: string | null;
      parent?: string;
      from?: string;
      to?: string;
      target?: string;
      migration?: string;
      path?: string;
      backup?: string;
    }): void => {
      store.compose((db) =>
        db
          .prepare(
            'INSERT INTO research_template_v2_schema_receipt(id,parent_receipt_sha256,from_fingerprint,to_fingerprint,target_schema_sha256,migration_sha256,backup_path,backup_sha256) VALUES(?,?,?,?,?,?,?,?)',
          )
          .run(
            'id' in values ? values.id! : 'personal-research-film@2',
            values.parent ?? hex,
            values.from ?? hex,
            values.to ?? hex,
            values.target ?? hex,
            values.migration ?? hex,
            values.path ?? '',
            values.backup ?? '',
          ),
      );
    };
    store.compose((db) => db.exec(source.receiptDdl));
    // A digest with a NUL byte after 64 valid characters passes a length/GLOB test
    // on its own; the blob length rejects it.
    expect(() => insert({ parent: hex + '\u0000' + 'x'.repeat(8) })).toThrow(/CHECK/);
    expect(() => insert({ from: hex + '\u0000' })).toThrow(/CHECK/);
    expect(() => insert({ to: hex.slice(0, 63) })).toThrow(/CHECK/);
    expect(() => insert({ target: hex.toUpperCase() })).toThrow(/CHECK/);
    expect(() => insert({ migration: 'g'.repeat(64) })).toThrow(/CHECK/);
    // A rowid table lets a TEXT PRIMARY KEY hold NULL, so the identity is NOT NULL.
    expect(() => insert({ id: null })).toThrow(/NOT NULL/);
    expect(() => insert({ id: 'personal-research-film@3' })).toThrow(/CHECK/);
    // The backup pair is either empty or a real path with a real digest.
    expect(() => insert({ path: '', backup: hex })).toThrow(/CHECK/);
    expect(() => insert({ path: '/tmp/backup.sqlite', backup: '' })).toThrow(/CHECK/);
    // One legal row, and only one.
    expect(() => insert({})).not.toThrow();
    expect(() => insert({})).toThrow(/UNIQUE/);
    expect(store.compose((db) => db.prepare('SELECT count(*) AS n FROM research_template_v2_schema_receipt').get()?.n)).toBe(1);
    // The receipt is immutable.
    expect(() =>
      store.compose((db) => db.exec("UPDATE research_template_v2_schema_receipt SET backup_path='x'")),
    ).toThrow(/IMMUTABLE/);
    expect(() => store.compose((db) => db.exec('DELETE FROM research_template_v2_schema_receipt'))).toThrow(
      /IMMUTABLE/,
    );
  } finally {
    store.close();
  }
});

it('binds the v2 gate list to the plan digest and keeps the shipped v1 lists bound too', () => {
  assertResearchV2Inputs();
  expect(canonicalDigest(RESEARCH_PLAN_V2)).toBe(RESEARCH_PLAN_V2_DIGEST);
  expect(canonicalDigest(RESEARCH_V2_GATES)).toBe(RESEARCH_V2_GATES_DIGEST);
  expect([...planGateList(RESEARCH_PLAN_V2)]).toEqual([...RESEARCH_V2_GATES]);
  // The historical v1 bytes are the bytes the product writes lazily.
  expect(canonicalJson(executionProfile('personal-research-film').workflow)).toBe(
    RESEARCH_V1_WORKFLOW_JSON,
  );
  // The shipped v1 profiles derive exactly the gate lists they ship.
  for (const template of ['local-short-film', 'personal-short-film', 'personal-research-film']) {
    const profile = executionProfile(template);
    expect([...planGateList(profile.plan)]).toEqual([...profile.gates]);
  }
});

it('pins the v2 target schema and the migration source to their frozen bytes', () => {
  const source = researchTemplateV2Source();
  expect(source.sha256).toBe(sha(MIGRATION_SOURCE));
  expect(source.sha256).not.toBe(BASE_MIGRATION_SHA);
  // The identity the receipt names covers the implementation and the SQL.
  expect(V2_SOURCE_IDENTITY_DIGEST).toMatch(/^[0-9a-f]{64}$/);
  expect(V2_SOURCE_IDENTITY_DIGEST).not.toBe(sha(MIGRATION_SOURCE));
  expect(sha(researchTemplateV2TargetSql(agentSchemaMigrationSource()))).toBe(
    '2fb3a15b2f19dad23d3d461a36b18c3c7090e5d510912740fcc6d121b8307e47',
  );
  // Every check of the versioned chain verifier is green on a migrated database.
  const store = new RevisionStore();
  try {
    store.compose((db) => enableResearchTemplateSchema(db, ':memory:'));
    store.compose((db) => enableResearchTemplateV2Schema(db, ':memory:'));
    const checks = store.compose((db) =>
      researchTemplateV2SchemaChecks(db, agentSchemaMigrationSource(), agentSchemaReceiptDdl()),
    );
    expect(Object.entries(checks).filter(([, ok]) => !ok)).toEqual([]);
  } finally {
    store.close();
  }
});

/**
 * A receipt that names a given source identity.
 *
 * The receipt table refuses to be updated, so the fixture drops the guard, sets the
 * digest and restores the guard from its own stored text. That is how an OLD database
 * is built: the row is exactly what the implementation of the day wrote. The PRODUCT
 * never rewrites a receipt, and this fixture does not pretend to - it builds the past,
 * it does not simulate a rewrite of the present.
 */
const stampReceiptIdentity = (store: RevisionStore, digest: string): void => {
  store.compose((db) => {
    const trigger = db
      .prepare(
        "SELECT sql FROM sqlite_schema WHERE type='trigger' AND name='research_template_v2_schema_receipt_no_update'",
      )
      .get() as { sql: string } | undefined;
    if (!trigger?.sql) throw new Error('TEST_FIXTURE_V2_RECEIPT_GUARD_MISSING');
    db.exec('DROP TRIGGER research_template_v2_schema_receipt_no_update');
    db.prepare('UPDATE research_template_v2_schema_receipt SET migration_sha256=? WHERE id=?').run(
      digest,
      'personal-research-film@2',
    );
    db.exec(trigger.sql);
  });
};

/** A reader over the shipped tree with one covered file's bytes changed. */
const readerOverTampered = (relativePath: string): V2SourceReader => ({
  read: (path) => {
    const text = fileSystemV2SourceReader.read(path);
    if (text === null) return null;
    return path === relativePath ? `${text}\n// tampered by the identity test\n` : text;
  },
});

it('still verifies an old v2 database and reads its historical receipt back as it is', () => {
  const dir = mkdtempSync(join(tmpdir(), 'narralens-research-v2-'));
  const path = join(dir, 'host.sqlite');
  let store = new RevisionStore(path);
  try {
    researchV1Database(store, path);
    store.compose((db) => enableResearchTemplateV2Schema(db, path));
    // The receipt the implementation of the day wrote: the published historical identity.
    stampReceiptIdentity(store, V2_PUBLISHED_HISTORICAL_IDENTITY_DIGEST);
    const before = store.compose((db) => logicalSnapshot(db));
    const receiptBefore = store.compose((db) =>
      db.prepare('SELECT * FROM research_template_v2_schema_receipt').all(),
    );
    const backups = readdirSync(dir).filter((name) => name.includes('.pre-research-v2-'));

    // The whole chain verifies against the historical identity.
    const checks = store.compose((db) =>
      researchTemplateV2SchemaChecks(db, agentSchemaMigrationSource(), agentSchemaReceiptDdl()),
    );
    expect(Object.entries(checks).filter(([, ok]) => !ok)).toEqual([]);
    expect(checks.v2_migration).toBe(true);
    // The receipt is still checked item by item: identity, parent chain, fingerprints,
    // target schema, backup shape and the version rows.
    expect(checks.v2_identity).toBe(true);
    expect(checks.v2_parent).toBe(true);
    expect(checks.v2_from).toBe(true);
    expect(checks.v2_to).toBe(true);
    expect(checks.v2_target).toBe(true);
    expect(checks.v2_source_identity).toBe(true);
    expect(checks.v2_backup).toBe(true);
    expect(checks.v2_row_cardinality).toBe(true);
    expect(checks.v2_row_fields).toBe(true);
    expect(store.compose((db) => verifyResearchTemplateV2Schema(
      db, agentSchemaMigrationSource(), agentSchemaReceiptDdl(),
    ))).toBe(true);

    // The historical receipt is read back EXACTLY as it was: nothing is rewritten.
    expect(store.compose((db) => logicalSnapshot(db))).toBe(before);
    expect(store.compose((db) => db.prepare('SELECT * FROM research_template_v2_schema_receipt').all()))
      .toEqual(receiptBefore);
    // No extra migration ran and no second backup was sealed.
    expect(readdirSync(dir).filter((name) => name.includes('.pre-research-v2-'))).toEqual(backups);
    expect(store.compose((db) => db.prepare(
      "SELECT count(*) AS n FROM research_template_v2_schema_receipt",
    ).get()?.n)).toBe(1);

    // The PRODUCT's own idempotent entry point, on the same database: the already
    // migrated branch verifies the historical receipt and writes nothing. This is the
    // path a Host takes when it opens an existing database, so it is the compatibility
    // that matters, not the checks in isolation.
    expect(() => store.compose((db) => enableResearchTemplateV2Schema(db, path))).not.toThrow();
    expect(store.compose((db) => logicalSnapshot(db))).toBe(before);
    expect(store.compose((db) => db.prepare('SELECT * FROM research_template_v2_schema_receipt').all()))
      .toEqual(receiptBefore);
    expect(readdirSync(dir).filter((name) => name.includes('.pre-research-v2-'))).toEqual(backups);

    // The read-back is not a property of one open handle: a Host that stops and starts
    // again sees the same historical receipt, and it still verifies.
    store.close();
    store = new RevisionStore(path);
    expect(store.compose((db) => verifyResearchTemplateV2Schema(
      db, agentSchemaMigrationSource(), agentSchemaReceiptDdl(),
    ))).toBe(true);
    expect(store.compose((db) => db.prepare('SELECT * FROM research_template_v2_schema_receipt').all()))
      .toEqual(receiptBefore);
    expect(readdirSync(dir).filter((name) => name.includes('.pre-research-v2-'))).toEqual(backups);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('records the current source identity in a NEW v2 database and in the published set', () => {
  const store = new RevisionStore();
  try {
    store.compose((db) => enableResearchTemplateSchema(db, ':memory:'));
    store.compose((db) => enableResearchTemplateV2Schema(db, ':memory:'));
    const receipt = store.compose((db) =>
      db.prepare('SELECT * FROM research_template_v2_schema_receipt').get(),
    ) as Record<string, unknown> | undefined;
    // A new database records the CURRENT source digest, and nothing else.
    expect(receipt?.migration_sha256).toBe(V2_SOURCE_IDENTITY_DIGEST);
    expect(isPublishedV2SourceIdentity(receipt?.migration_sha256)).toBe(true);
    // The current pin is the tree's own, so it is not the historical one.
    expect(V2_SOURCE_IDENTITY_DIGEST).not.toBe(V2_PUBLISHED_HISTORICAL_IDENTITY_DIGEST);
  } finally {
    store.close();
  }
});

it('refuses a receipt that names an identity nobody published', () => {
  const store = new RevisionStore();
  try {
    store.compose((db) => enableResearchTemplateSchema(db, ':memory:'));
    store.compose((db) => enableResearchTemplateV2Schema(db, ':memory:'));
    stampReceiptIdentity(store, 'f'.repeat(64));
    const checks = store.compose((db) =>
      researchTemplateV2SchemaChecks(db, agentSchemaMigrationSource(), agentSchemaReceiptDdl()),
    );
    // The one comparison that changed is the one that fails; everything else still holds.
    expect(checks.v2_migration).toBe(false);
    expect(checks.v2_identity).toBe(true);
    expect(checks.v2_parent).toBe(true);
    expect(checks.v2_target).toBe(true);
    expect(store.compose((db) => verifyResearchTemplateV2Schema(
      db, agentSchemaMigrationSource(), agentSchemaReceiptDdl(),
    ))).toBe(false);
    // And the published set does not contain it.
    expect(isPublishedV2SourceIdentity('f'.repeat(64))).toBe(false);
  } finally {
    store.close();
  }
});

it('publishes the historical identities with the manifests that were reviewed, and only those', () => {
  const published = publishedHistoricalV2SourceIdentities();
  expect(published).toHaveLength(4);
  expect(published[0]!.digest).toBe(V2_PUBLISHED_HISTORICAL_IDENTITY_DIGEST);
  expect(published[0]!.digest).toBe(
    'aaab316f7308064ab94d3534c185fcd90881550852033236951b10dea35be4e5',
  );
  expect(published[1]!.digest).toBe(V2_PUBLISHED_CURRENT_IDENTITY_DIGEST);
  expect(published[1]!.digest).toBe(
    '3e337a93e6613ef5ac1bdf63ef50c870231e847c69bed168c47393c2051c05c4',
  );
  expect(published[2]!.digest).toBe('ee6cd04f4d2c06874a8e6937e81b60364a06abdb066b23a262fdea4f231b8dd9');
  expect(published[3]!.digest).toBe('b3c65b4364c8d547ce9e6be51e57bb133f0d0025bb0d532d79f826c30d85f160');
  // The manifests are not trusted: each is recomputed, and it has to hash to the digest
  // the entry publishes.
  for (const entry of published) {
    const body = {
      format: entry.manifest.format,
      version: entry.manifest.version,
      closure: entry.manifest.closure,
      files: entry.manifest.files,
    };
    expect(v2SourceManifestBodyDigest(body)).toBe(entry.digest);
    // It covers the same control implementation and the same SQL bytes, which are
    // unchanged by the implementation that moved on.
    expect(entry.manifest.files).toHaveLength(77);
    expect(entry.manifest.files.find((file) => file.role === 'sql')?.sha256).toBe(
      'f4c91f839f5200aed9deb9c128bdc174e0e57ed0e50d4f9ddc7cacd1f50ce12d',
    );
  }
  // The published set accepts those digests and nothing else.
  expect(isPublishedV2SourceIdentity(V2_PUBLISHED_HISTORICAL_IDENTITY_DIGEST)).toBe(true);
  expect(isPublishedV2SourceIdentity(V2_PUBLISHED_CURRENT_IDENTITY_DIGEST)).toBe(true);
  expect(isPublishedV2SourceIdentity('0'.repeat(64))).toBe(false);
  expect(isPublishedV2SourceIdentity(undefined)).toBe(false);
  expect(isPublishedV2SourceIdentity(null)).toBe(false);
  expect(isPublishedV2SourceIdentity('NOT-A-DIGEST')).toBe(false);
});

it('a receipt written by the release this tree moved on from still verifies', () => {
  const store = new RevisionStore();
  try {
    store.compose((db) => enableResearchTemplateSchema(db, ':memory:'));
    store.compose((db) => enableResearchTemplateV2Schema(db, ':memory:'));
    // A receipt that names the identity of the release that was published before this
    // one is a receipt of a published implementation, not of an unknown one.
    for (const { digest } of publishedHistoricalV2SourceIdentities()) {
      stampReceiptIdentity(store, digest);
      const checks = store.compose((db) =>
        researchTemplateV2SchemaChecks(db, agentSchemaMigrationSource(), agentSchemaReceiptDdl()),
      );
      expect(checks.v2_migration).toBe(true);
    }
    // The same receipt, with an identity nobody published, is refused.
    stampReceiptIdentity(store, 'f'.repeat(64));
    const unknown = store.compose((db) =>
      researchTemplateV2SchemaChecks(db, agentSchemaMigrationSource(), agentSchemaReceiptDdl()),
    );
    expect(unknown.v2_migration).toBe(false);
    expect(store.compose((db) => verifyResearchTemplateV2Schema(
      db, agentSchemaMigrationSource(), agentSchemaReceiptDdl(),
    ))).toBe(false);
  } finally {
    store.close();
  }
});

it('refuses a tampered source: the current tree still answers strictly to its pin', () => {
  const store = new RevisionStore();
  try {
    store.compose((db) => enableResearchTemplateSchema(db, ':memory:'));
    store.compose((db) => enableResearchTemplateV2Schema(db, ':memory:'));
    // One covered file's bytes are changed. The pin no longer describes the tree, so
    // the CURRENT identity does not verify - and the receipt cannot be accepted on the
    // strength of a published historical identity either, because the tree itself is
    // not the tree that was pinned.
    const checks = store.compose((db) =>
      researchTemplateV2SchemaChecks(
        db,
        agentSchemaMigrationSource(),
        agentSchemaReceiptDdl(),
        readerOverTampered('src/host/agent-driven/research-template-v2-schema.ts'),
      ),
    );
    expect(checks.v2_migration).toBe(false);
    expect(store.compose((db) => verifyResearchTemplateV2Schema(
      db,
      agentSchemaMigrationSource(),
      agentSchemaReceiptDdl(),
      readerOverTampered('src/host/agent-driven/research-template-v2-schema.ts'),
    ))).toBe(false);
  } finally {
    store.close();
  }
});
