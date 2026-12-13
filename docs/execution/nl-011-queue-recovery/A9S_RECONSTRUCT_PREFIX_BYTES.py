#!/usr/bin/env python3
"""Reconstruct the PRE-FIX bytes of src/host/projects/revision-store.ts.

The A9 receipt froze the sha256 of the file as the A9 candidate left it:

    c5ff2a5e42a3bd60a5cf548af76e800c0883965eefb2cf8905c4620f767ddc96

The start-up seam changed that file afterwards, and the file is NOT tracked in its
current state (the A9 work is uncommitted), so `git checkout` would destroy the user's
dirty work. The pre-fix bytes are therefore rebuilt by REVERSING the three edits of the
seam, and the rebuild is accepted only when its sha256 is exactly the one the A9
receipt froze. Nothing is written into src/ by this script.

Usage: python3 A9S_RECONSTRUCT_PREFIX_BYTES.py <current file> <output file>
"""

import hashlib
import sys

FORWARD_IMPORT = (
    'import { MigrationStore } from "./migration-store.js";\n'
    'import { prepareStartupConnection } from "./sqlite-startup-seam.js";\n'
)
PREFIX_IMPORT = 'import { MigrationStore } from "./migration-store.js";\n'

FORWARD_CONSTRUCTOR = '''    this.databasePath = path;
    // NL-011-A8: the declaration is settled before anything is written, so an unusable
    // number is refused before the database is touched at all.
    this.#mediaCapacityDeclaration = mediaCapacityDeclaration(options.mediaCapacity);
    this.#mediaResearchEnabled = options.mediaResearchEnabled ?? researchProfileEnabled();
    // NL-011-A9 · the start-up seam. Everything the schema needs may take a lock, so
    // the bounded busy timeout is configured FIRST: a connection that configures it last
    // has no protection while its first CREATE TABLE runs, and that is exactly the
    // window in which two processes cold-starting the same file collide. A start-up that
    // fails closes the connection it opened, so a refused start-up leaves no handle
    // behind on the database file.
    let initialized: { readonly migrations: MigrationStore; readonly mediaCapacity: number };
    try {
      initialized = this.#initializeSchema();
    } catch (error) {
      try { this.#db.close(); } catch { /* the database is already gone */ }
      throw error;
    }
    this.migrations = initialized.migrations;
    this.#mediaCapacity = initialized.mediaCapacity;
  }

  /**
   * The schema of this database, and the budget it settles.
   *
   * Everything in here may take a lock, so it runs behind the start-up seam: the bounded
   * busy timeout is already configured, and the journal mode has been made. The order
   * inside is the order of the facts — the tables first, the budget last, because the
   * budget of an old database is read from the history those tables carry.
   */
  #initializeSchema(): { readonly migrations: MigrationStore; readonly mediaCapacity: number } {
    prepareStartupConnection(this.#db);
    const migrations = new MigrationStore(this.#db);
    this.#db.exec(`
'''

PREFIX_CONSTRUCTOR = '''    this.databasePath = path;
    this.migrations = new MigrationStore(this.#db);
    // NL-011-A8: the declaration is settled before anything is written, so an unusable
    // number is refused before the database is touched at all.
    this.#mediaCapacityDeclaration = mediaCapacityDeclaration(options.mediaCapacity);
    this.#mediaCapacity = this.#mediaCapacityDeclaration.value;
    this.#mediaResearchEnabled = options.mediaResearchEnabled ?? researchProfileEnabled();
    this.#db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
    this.#db.exec(`
'''

FORWARD_TAIL = '''    migrateJobKind(this.#db, this.databasePath);
    // NL-011-A8: the budget of this database is settled last, so it can read the history
    // an old database carries and so a second process that opens the same file at the
    // same time finds one record instead of two.
    const mediaCapacity = this.#initializeMediaBudget(this.#mediaCapacityDeclaration);
    return { migrations, mediaCapacity };
  }
'''

PREFIX_TAIL = '''    migrateJobKind(this.#db, path);
    // NL-011-A8: the budget of this database is settled last, so it can read the history
    // an old database carries and so a second process that opens the same file at the
    // same time finds one record instead of two.
    try {
      this.#mediaCapacity = this.#initializeMediaBudget(this.#mediaCapacityDeclaration);
    } catch (error) {
      // The store was refused: the connection this constructor opened is closed again, so
      // a start-up that failed leaves no handle behind on the database file.
      try { this.#db.close(); } catch { /* the database is already gone */ }
      throw error;
    }
  }
'''

EXPECTED_SHA256 = "c5ff2a5e42a3bd60a5cf548af76e800c0883965eefb2cf8905c4620f767ddc96"


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    source, target = sys.argv[1], sys.argv[2]
    with open(source, "r", encoding="utf-8", newline="") as handle:
        text = handle.read()
    for forward, prefix in (
        (FORWARD_IMPORT, PREFIX_IMPORT),
        (FORWARD_CONSTRUCTOR, PREFIX_CONSTRUCTOR),
        (FORWARD_TAIL, PREFIX_TAIL),
    ):
        if text.count(forward) != 1:
            print(f"the reconstruction needs exactly one occurrence of:\n{forward[:120]}...")
            return 1
        text = text.replace(forward, prefix)
    with open(target, "w", encoding="utf-8", newline="") as handle:
        handle.write(text)
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    print(f"reconstructed sha256: {digest}")
    print(f"expected by the A9 receipt: {EXPECTED_SHA256}")
    if digest != EXPECTED_SHA256:
        print("MISMATCH: the rebuild is not the pre-fix file the A9 receipt froze")
        return 1
    print("MATCH: the rebuild is byte-for-byte the pre-fix file")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
