import { expect, it } from 'vitest';
import { appendFileSync, existsSync, linkSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { applyAgentSchema, enablePersonalTemplateSchema } from '../../../src/host/agent-driven/agent-schema.js';
import { sealBackup, verifySealedBackup } from '../../../src/host/projects/sealed-backup-authority.js';
import { executionProfile } from '../../../src/host/creative/execution-profile.js';

/**
 * The sealed backup authority, against a real legacy database.
 *
 * Everything here runs on a real SQLite file with the real shipped legacy DDL. Nothing is
 * stubbed: the copy is sealed by SQLite, opened by SQLite, and refused by SQLite when it
 * is damaged.
 */

const digestOf = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');

/** The legacy template row the shipped schema accepts before the personal widening. */
function insertLegacyTemplate(store: RevisionStore): void {
  const profile = executionProfile('local-short-film').workflow;
  store.compose((db) => db.prepare("INSERT INTO cp_a0_template_version(template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at) VALUES(?,1,NULL,?,'clip.prepare','1',?,'before')")
    .run('local-short-film', profile.execution_digest, JSON.stringify(profile)));
}

const receiptCount = (store: RevisionStore): number =>
  store.compose((db) => db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name='personal_template_schema_receipt'").get()?.n as number);

it('seals a real legacy database, keeps the sealed copy byte-identical, separate and read-only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sealed-backup-')), path = join(dir, 'host.sqlite');
  const store = new RevisionStore(path);
  try {
    store.compose((db) => applyAgentSchema(db));
    insertLegacyTemplate(store);
    const before = store.compose((db) => db.prepare('SELECT * FROM cp_a0_template_version').all());
    // The live database is still the legacy one: the migration has not happened.
    expect(receiptCount(store)).toBe(0);

    store.compose((db) => enablePersonalTemplateSchema(db, path));

    // Exactly one sealed copy, and the receipt names it.
    const copies = readdirSync(dir).filter((name) => name.includes('.pre-personal-v1-'));
    expect(copies).toHaveLength(1);
    const receipt = store.compose((db) => db.prepare('SELECT * FROM personal_template_schema_receipt').get()) as { backup_path: string; backup_sha256: string };
    const copy = String(receipt.backup_path);
    expect(existsSync(copy)).toBe(true);
    // The digest is of the copy's own bytes.
    expect(digestOf(copy)).toBe(receipt.backup_sha256);

    // The sealed copy is a separate file, not the live database.
    expect(statSync(copy).ino).not.toBe(statSync(path).ino);

    // The authority opens it read-only and query-only, and the copy still holds the OLD
    // schema and the OLD rows: it was sealed before the migration.
    let queryOnly: unknown, rows: unknown, writeRefused = false;
    verifySealedBackup({ path: copy, sha256: String(receipt.backup_sha256) }, path, 'SEALED_BACKUP_UNVERIFIABLE', (connection) => {
      queryOnly = connection.prepare('PRAGMA query_only').get()?.query_only;
      rows = connection.prepare('SELECT * FROM cp_a0_template_version').all();
      try { connection.exec('CREATE TABLE sealed_probe(x)'); } catch { writeRefused = true; }
      return true;
    });
    expect(queryOnly).toBe(1);
    expect(writeRefused).toBe(true);
    expect(rows).toEqual(before);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('refuses a damaged sealed copy and leaves the live legacy database unmigrated', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sealed-anomaly-')), path = join(dir, 'host.sqlite');
  const store = new RevisionStore(path);
  try {
    store.compose((db) => applyAgentSchema(db));
    insertLegacyTemplate(store);
    const before = store.compose((db) => db.prepare('SELECT * FROM cp_a0_template_version').all());

    // The copy is sealed the way the migration seals it, and then it is damaged.
    const sealed = store.compose((db) => sealBackup(db, path, 'pre-personal-v1'));
    expect(existsSync(sealed.path)).toBe(true);
    expect(digestOf(sealed.path)).toBe(sealed.sha256);
    appendFileSync(sealed.path, 'not a database at all');

    // The copy no longer matches its own digest, so it cannot be trusted.
    expect(() => verifySealedBackup(sealed, path, 'PERSONAL_SCHEMA_BACKUP_UNVERIFIABLE', () => true))
      .toThrow(/PERSONAL_SCHEMA_BACKUP_UNVERIFIABLE:the sealed copy changed after it was sealed/);
    // The live database is untouched: the refusal happened before anything was migrated.
    expect(receiptCount(store)).toBe(0);
    expect(store.compose((db) => db.prepare('SELECT * FROM cp_a0_template_version').all())).toEqual(before);

    // A copy whose recorded digest matches the damage is refused too: SQLite cannot read it.
    const damaged = join(dir, 'damaged.sqlite');
    writeFileSync(damaged, Buffer.from('this is not a sqlite file'));
    expect(() => verifySealedBackup({ path: damaged, sha256: digestOf(damaged) }, path, 'PERSONAL_SCHEMA_BACKUP_UNVERIFIABLE', () => true))
      .toThrow(/PERSONAL_SCHEMA_BACKUP_UNVERIFIABLE:the sealed copy cannot be/);
    expect(receiptCount(store)).toBe(0);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('refuses to open the live database, or any file that is the live database', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sealed-live-')), path = join(dir, 'host.sqlite');
  const store = new RevisionStore(path);
  try {
    store.compose((db) => applyAgentSchema(db));
    insertLegacyTemplate(store);
    const live = digestOf(path);

    // The live path itself is refused, even with a matching digest.
    expect(() => verifySealedBackup({ path, sha256: live }, path, 'SEALED_BACKUP_UNVERIFIABLE', () => true))
      .toThrow(/is the live database/);

    // So is a different path that is the same file: a hard link to the live database.
    const link = join(dir, 'link.sqlite');
    linkSync(path, link);
    expect(link).not.toBe(path);
    expect(statSync(link).ino).toBe(statSync(path).ino);
    expect(() => verifySealedBackup({ path: link, sha256: live }, path, 'SEALED_BACKUP_UNVERIFIABLE', () => true))
      .toThrow(/is the live database/);

    // And a sealed copy that no longer exists is refused as missing.
    expect(() => verifySealedBackup({ path: join(dir, 'absent.sqlite'), sha256: live }, path, 'SEALED_BACKUP_UNVERIFIABLE', () => true))
      .toThrow(/missing/);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
