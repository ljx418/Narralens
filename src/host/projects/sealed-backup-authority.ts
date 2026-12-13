import { DatabaseSync } from 'node:sqlite';
import { chmodSync, existsSync, readFileSync, statSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

/**
 * The one authority for a sealed backup copy.
 *
 * The online project database keeps exactly one active connection, and the revision store
 * owns it. A schema migration still has to prove "what this database looked like before",
 * and reading that proof needs a second connection. This module owns that second
 * connection, and it owns it under four rules:
 *
 *   1. the copy is sealed by SQLite itself (`VACUUM INTO`), never assembled by hand, and
 *      it is sealed before the live database is touched;
 *   2. the copy is opened read-only, and `PRAGMA query_only` is set on the handle, so the
 *      copy cannot be written even by a mistake;
 *   3. the copy is provably not the live instance: a different path, a different inode,
 *      and the live path is refused outright;
 *   4. the copy is closed as soon as it has been checked, and a failed check throws before
 *      the caller can open its own transaction.
 *
 * Every other module that builds a second connection is a defect, not a style: the fitness
 * function in `tests/architecture/m2.2-fitness.test.ts` allows exactly this file and no
 * other, and it resolves the imported name, so an aliased import cannot hide one.
 */

/** A sealed copy of the live database: where it is, and the digest of its bytes. */
export interface SealedBackup {
  /** Where the sealed copy lives. It is never the live database's own path. */
  readonly path: string;
  /** The SHA-256 of the sealed copy's bytes, exactly as SQLite wrote them. */
  readonly sha256: string;
}

/**
 * A sealed copy that cannot be trusted.
 *
 * `code` is the caller's own refusal identity, so a caller keeps its diagnostic; `reason`
 * says which of the four rules above was not met.
 */
export class SealedBackupUnverifiable extends Error {
  constructor(readonly code: string, readonly reason: string, readonly backupPath: string, cause?: unknown) {
    super(`${code}:${reason}`);
    this.name = 'SealedBackupUnverifiable';
    if (cause !== undefined) this.cause = cause;
  }
}

const digestOf = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

/**
 * Whether two paths name the same file.
 *
 * The path comparison catches the plain mistake; the device/inode comparison catches a
 * hard link or a symbolic link that points back at the live database, which a path
 * comparison alone would not see.
 */
function namesTheSameFile(left: string, right: string): boolean {
  if (resolve(left) === resolve(right)) return true;
  try {
    const first = statSync(left), second = statSync(right);
    return first.dev === second.dev && first.ino === second.ino;
  } catch {
    return false;
  }
}

/**
 * Seals a copy of the live database next to it.
 *
 * @param db the live connection; it is only read, and only to produce the copy
 * @param livePath the live database's own path, which the copy may never be
 * @param label the copy's name stem, e.g. `pre-research-v1`
 * @returns the copy's path and the digest of its bytes
 * @throws SealedBackupUnverifiable when the live database has no file, or the copy would
 * be the live database itself
 */
export function sealBackup(db: DatabaseSync, livePath: string, label: string): SealedBackup {
  if (livePath === ':memory:') {
    throw new SealedBackupUnverifiable('SEALED_BACKUP_NO_INSTANCE', 'the live database has no file to copy', livePath);
  }
  const path = `${livePath}.${label}-${randomUUID()}.sqlite`;
  if (namesTheSameFile(livePath, path)) {
    throw new SealedBackupUnverifiable('SEALED_BACKUP_IS_LIVE', 'the sealed copy must not be the live database', path);
  }
  db.exec(`VACUUM INTO '${path.replaceAll("'", "''")}'`);
  chmodSync(path, 0o600);
  return { path, sha256: digestOf(path) };
}

/**
 * Verifies a sealed copy, and only a sealed copy.
 *
 * The copy is opened read-only, checked for integrity, and handed to the caller's
 * verifier. The live database is not touched here at all: the caller runs this before it
 * opens its own transaction, so a refusal leaves the live database exactly as it was.
 *
 * @param sealed the copy as `sealBackup` returned it
 * @param livePath the live database's own path, which may never be opened here
 * @param code the caller's refusal identity, e.g. `RESEARCH_BACKUP_UNVERIFIABLE`
 * @param verify the caller's own check of the copy's contents
 * @throws SealedBackupUnverifiable when the copy is missing, is the live database, was
 * changed after it was sealed, fails `quick_check`, or does not satisfy the caller
 */
export function verifySealedBackup(
  sealed: SealedBackup,
  livePath: string,
  code: string,
  verify: (copy: DatabaseSync) => boolean,
): void {
  if (!existsSync(sealed.path)) {
    throw new SealedBackupUnverifiable(code, 'the sealed copy is missing', sealed.path);
  }
  if (namesTheSameFile(livePath, sealed.path)) {
    throw new SealedBackupUnverifiable(code, 'the sealed copy is the live database', sealed.path);
  }
  if (digestOf(sealed.path) !== sealed.sha256) {
    throw new SealedBackupUnverifiable(code, 'the sealed copy changed after it was sealed', sealed.path);
  }
  const copy = openSealedCopy(sealed, code);
  try {
    try {
      copy.exec('PRAGMA query_only=ON');
      if (copy.prepare('PRAGMA query_only').get()?.query_only !== 1) {
        throw new SealedBackupUnverifiable(code, 'the sealed copy is not read-only', sealed.path);
      }
      if (copy.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') {
        throw new SealedBackupUnverifiable(code, 'quick_check_failed', sealed.path);
      }
    } catch (error) {
      if (error instanceof SealedBackupUnverifiable) throw error;
      throw new SealedBackupUnverifiable(code, 'the sealed copy cannot be read', sealed.path, error);
    }
    if (!verify(copy)) {
      throw new SealedBackupUnverifiable(code, 'the sealed copy does not match the live database', sealed.path);
    }
  } finally {
    copy.close();
  }
}

/**
 * Opens the sealed copy, read-only.
 *
 * A copy that SQLite cannot open at all is still a refusal, not a crash: the caller sees
 * its own refusal identity and the reason the copy is not usable.
 */
function openSealedCopy(sealed: SealedBackup, code: string): DatabaseSync {
  try {
    return new DatabaseSync(sealed.path, { readOnly: true });
  } catch (cause) {
    throw new SealedBackupUnverifiable(code, 'the sealed copy cannot be opened', sealed.path, cause);
  }
}
