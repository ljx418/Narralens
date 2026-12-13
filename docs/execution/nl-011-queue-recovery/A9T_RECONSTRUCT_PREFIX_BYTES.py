#!/usr/bin/env python3
"""Reconstruct the PRE-FIX bytes of the two files NL-011-A9T changed.

The A9S receipt froze the sha256 of both files as the A9S candidate left them:

    src/host/projects/revision-store.ts     b294e7f50a2bae62d6ce24351afd5d764d8e879fddbbe4fdd8ceb0aef47dfb8e
    src/host/projects/sqlite-startup-seam.ts 11e3e4927eb437316118a95c3c2722e0902b5c1fd9b357e61568da72ddf76427

Those bytes are UNCOMMITTED dirty work (the A9 and A9S candidates were never committed),
so `git checkout` is not an option and would destroy the user's dirty work. The pre-fix
bytes are therefore rebuilt by REVERSING exactly the edits of this ticket, and the rebuild
is accepted only when its sha256 is the one the A9S receipt froze. Nothing is written into
src/ by this script.

Every reversed edit is a (forward, backward) pair of exact strings, and the two pairs that
could not be expressed that way are expressed exactly:

  * the re-indentation the A9T edit applied to the two DDL blocks was a `sed` on the line
    ranges 399-450 and 455-510, and it is undone on the same ranges;
  * the failed edit of the A9T edit history is NOT part of the history (the tool reported
    "String to replace not found"), so it is not reversed.

Usage: python3 A9T_RECONSTRUCT_PREFIX_BYTES.py <repo root> <output directory>
"""

import hashlib
import os
import sys

REVISION_STORE_EXPECTED = "b294e7f50a2bae62d6ce24351afd5d764d8e879fddbbe4fdd8ceb0aef47dfb8e"
SEAM_EXPECTED = "11e3e4927eb437316118a95c3c2722e0902b5c1fd9b357e61568da72ddf76427"

# The edits of this ticket, in the order they were applied, as (forward, backward) pairs.
REVISION_STORE_STEPS = [
    ("replace",
     "          actor TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL\n        );\n      `);\n      this.#addMissingColumns();",
     "          actor TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL\n        );\n    `);\n      this.#addMissingColumns();"),
    ("dedent", ((399, 450), (455, 510)), None),
    ("replace",
     "import { prepareStartupConnection, withStartupTransaction } from \"./sqlite-startup-seam.js\";",
     "import { prepareStartupConnection } from \"./sqlite-startup-seam.js\";"),
    ("replace",
     "      CREATE UNIQUE INDEX IF NOT EXISTS engine_binding_single_active\n        ON engine_binding (project_id) WHERE project_id IS NOT NULL;\n      `);\n      return store;\n    });\n    // W2.0's one permitted table migration runs *after* the tables exist, so a brand-new\n    // database is already at version 2 by construction and a legacy one is migrated in\n    // place. Running it before creation is what left fresh databases on the old CHECK.\n    // It throws rather than repairing itself if a recorded migration cannot be verified.\n    // It runs OUTSIDE the start-up transaction: it opens a transaction of its own, and a\n    // transaction inside a transaction is refused by SQLite.\n    migrateJobKind(this.#db, this.databasePath);\n    // NL-011-A8: the budget of this database is settled last, so it can read the history\n    // an old database carries and so a second process that opens the same file at the\n    // same time finds one record instead of two.\n    const mediaCapacity = this.#initializeMediaBudget(this.#mediaCapacityDeclaration);\n    return { migrations, mediaCapacity };\n  }\n\n  /**\n   * The columns an old database may not have.\n   *\n   * NL-011-A9T: this runs inside the start-up transaction, so the check and the `ALTER`\n   * that follows it are one decision. A process that finds the column already there\n   * does not add it again, and a process that adds it does so while it holds the write\n   * lock \u2014 so two processes that cold-start the same old file cannot both add the same\n   * column and one of them fail with \"duplicate column name\".\n   *\n   * The check compares the names as SQLite reports them, and the statement that acts on\n   * the answer is the same statement it always was. Nothing here swallows an error: a\n   * column that cannot be added is raised as it was raised before.\n   */\n  #addMissingColumns(): void {\n    const columns = this.#db.prepare(\"PRAGMA table_info(edit_journal)\").all() as Array<{ name: string }>;\n    if (!columns.some((column) => column.name === \"manifest_sha\")) {\n      this.#db.exec(\"ALTER TABLE edit_journal ADD COLUMN manifest_sha TEXT NOT NULL DEFAULT ''\");\n    }\n    const stateColumns = this.#db.prepare(\"PRAGMA table_info(project_state)\").all() as Array<{ name: string }>;\n    // Text columns and the counter are added separately: control_revision takes part in\n    // comparisons, so it must be INTEGER and must never be stored as TEXT (M2.2 plan \u00a72).\n    for (const column of [\"source_digest\", \"source_digest_observed\", \"source_digest_detected_at\",\n      \"attention_reason\"]) {\n      if (!stateColumns.some((existing) => existing.name === column)) {\n        this.#db.exec(`ALTER TABLE project_state ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);\n      }\n    }\n    if (!stateColumns.some((existing) => existing.name === \"control_revision\")) {\n      this.#db.exec(\"ALTER TABLE project_state ADD COLUMN control_revision INTEGER NOT NULL DEFAULT 0\");\n    }\n  }",
     "      CREATE UNIQUE INDEX IF NOT EXISTS engine_binding_single_active\n        ON engine_binding (project_id) WHERE project_id IS NOT NULL;\n    `);\n    // W2.0's one permitted table migration runs *after* the tables exist, so a brand-new\n    // database is already at version 2 by construction and a legacy one is migrated in\n    // place. Running it before creation is what left fresh databases on the old CHECK.\n    // It throws rather than repairing itself if a recorded migration cannot be verified.\n    migrateJobKind(this.#db, this.databasePath);\n    // NL-011-A8: the budget of this database is settled last, so it can read the history\n    // an old database carries and so a second process that opens the same file at the\n    // same time finds one record instead of two.\n    const mediaCapacity = this.#initializeMediaBudget(this.#mediaCapacityDeclaration);\n    return { migrations, mediaCapacity };\n  }"),
    ("replace",
     "      this.#addMissingColumns();\n      // M2.2 durable layer. One database, no second revision scale, no second timeline.\n      this.#db.exec(`",
     "    const columns = this.#db.prepare(\"PRAGMA table_info(edit_journal)\").all() as Array<{ name: string }>;\n    if (!columns.some((column) => column.name === \"manifest_sha\")) {\n      this.#db.exec(\"ALTER TABLE edit_journal ADD COLUMN manifest_sha TEXT NOT NULL DEFAULT ''\");\n    }\n    const stateColumns = this.#db.prepare(\"PRAGMA table_info(project_state)\").all() as Array<{ name: string }>;\n    // Text columns and the counter are added separately: control_revision takes part in\n    // comparisons, so it must be INTEGER and must never be stored as TEXT (M2.2 plan \u00a72).\n    for (const column of [\"source_digest\", \"source_digest_observed\", \"source_digest_detected_at\",\n      \"attention_reason\"]) {\n      if (!stateColumns.some((existing) => existing.name === column)) {\n        this.#db.exec(`ALTER TABLE project_state ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);\n      }\n    }\n    if (!stateColumns.some((existing) => existing.name === \"control_revision\")) {\n      this.#db.exec(\"ALTER TABLE project_state ADD COLUMN control_revision INTEGER NOT NULL DEFAULT 0\");\n    }\n    // M2.2 durable layer. One database, no second revision scale, no second timeline.\n    this.#db.exec(`"),
    ("replace",
     "  #initializeSchema(): { readonly migrations: MigrationStore; readonly mediaCapacity: number } {\n    prepareStartupConnection(this.#db);\n    // NL-011-A9T: the schema is ONE write transaction. The check for a missing column and\n    // the statement that adds it are one decision, and the write lock is what makes it\n    // one: two processes that cold-start the same file must not both see a missing\n    // column and both add it. The two statements that follow the schema each open a\n    // transaction of their own \u2014 the job-kind migration and the first initialization of\n    // the budget \u2014 so they run after this one has been closed, and no transaction is ever\n    // nested inside another.\n    const migrations = withStartupTransaction(this.#db, () => {\n      const store = new MigrationStore(this.#db);\n      this.#db.exec(`\n      CREATE TABLE IF NOT EXISTS project_state (",
     "  #initializeSchema(): { readonly migrations: MigrationStore; readonly mediaCapacity: number } {\n    prepareStartupConnection(this.#db);\n    const migrations = new MigrationStore(this.#db);\n    this.#db.exec(`\n      CREATE TABLE IF NOT EXISTS project_state ("),
    ("replace",
     "      CREATE TABLE IF NOT EXISTS project_state (\n        project_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, visual_locked INTEGER NOT NULL DEFAULT 0,\n        attention INTEGER NOT NULL DEFAULT 0,\n        source_digest TEXT NOT NULL DEFAULT '',\n        source_digest_observed TEXT NOT NULL DEFAULT '',\n        source_digest_detected_at TEXT NOT NULL DEFAULT '',\n        updated_at TEXT NOT NULL,\n        -- NL-011-A9T: the two columns an old database may not have are part of the\n        -- definition from now on, so a FRESH database needs no ALTER at all. Only a\n        -- database that predates them reaches the ALTER path \u2014 and that path runs under\n        -- the write lock, so two processes cannot both add the same column.\n        attention_reason TEXT NOT NULL DEFAULT '',\n        control_revision INTEGER NOT NULL DEFAULT 0\n      );",
     "      CREATE TABLE IF NOT EXISTS project_state (\n        project_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, visual_locked INTEGER NOT NULL DEFAULT 0,\n        attention INTEGER NOT NULL DEFAULT 0,\n        source_digest TEXT NOT NULL DEFAULT '',\n        source_digest_observed TEXT NOT NULL DEFAULT '',\n        source_digest_detected_at TEXT NOT NULL DEFAULT '',\n        updated_at TEXT NOT NULL\n      );"),
    ("replace",
     "    // NL-011-A8: the declaration is settled before anything is written, so an unusable\n    // number is refused before the database is touched at all. NL-011-A9T moved that\n    // settlement in front of the connection, so it happens before anything exists.\n    // NL-011-A9 \u00b7 the start-up seam. Everything the schema needs may take a lock, so",
     "    // NL-011-A8: the declaration is settled before anything is written, so an unusable\n    // number is refused before the database is touched at all.\n    this.#mediaCapacityDeclaration = mediaCapacityDeclaration(options.mediaCapacity);\n    this.#mediaResearchEnabled = options.mediaResearchEnabled ?? researchProfileEnabled();\n    // NL-011-A9 \u00b7 the start-up seam. Everything the schema needs may take a lock, so"),
    ("replace",
     "    // NL-011-A9T: the pure validation happens BEFORE the database is opened. A\n    // declaration that cannot be used is refused while there is still nothing on disk:\n    // opening the file first would create it, and a refusal after that would leave the\n    // handle of the connection it opened behind. The file and the descriptor are side\n    // effects of a start-up that was refused \u2014 they are not evidence of a Host.\n    this.#mediaCapacityDeclaration = mediaCapacityDeclaration(options.mediaCapacity);\n    this.#mediaResearchEnabled = options.mediaResearchEnabled ?? researchProfileEnabled();\n    this.#db = new DatabaseSync(path);\n    // The path this store was opened on, so a composition can derive its own storage from",
     "    this.#db = new DatabaseSync(path);\n    // The path this store was opened on, so a composition can derive its own storage from"),
]

SEAM_STEPS = [
    ("replace",
     "export function prepareStartupConnection(db: DatabaseSync): void {\n  db.exec(`PRAGMA busy_timeout=${STARTUP_BUSY_TIMEOUT_MS};`);\n  withBusyOnlyRetry(() => { db.exec(\"PRAGMA journal_mode=WAL;\"); });\n  db.exec(\"PRAGMA foreign_keys=ON;\");\n}\n\n/**\n * Runs `work` inside the ONE write transaction of the start-up.\n *\n * The schema of a database is decided once, and two processes that open the same file at\n * the same moment must not decide it twice: the check for a missing column and the\n * statement that adds it have to be ONE decision, and the write lock is what makes it\n * one. A process that finds the column already there does not add it again.\n *\n * It is deliberately NOT the store's own `atomic()`:\n *\n *   \u00b7 `atomic()` is the **runtime** transaction of the store, and the first\n *     initialization of the media budget \u2014 the decision the A7/A9 cases race \u2014 has to\n *     stay the first call to it, so that the hook those cases install still fires\n *     there and nowhere earlier;\n *   \u00b7 the two statements that follow the schema each open a transaction of their own\n *     (the job-kind migration and the budget initialization), so they run AFTER this one\n *     has been closed. A transaction inside a transaction is refused by SQLite, and it\n *     would deadlock the two processes this seam exists to serialize.\n *\n * The transaction is rolled back when `work` throws, so a start-up that fails leaves the\n * database exactly as it found it, and the original error is raised unchanged.\n */\nexport function withStartupTransaction<T>(db: DatabaseSync, work: () => T): T {\n  db.exec(\"BEGIN IMMEDIATE\");\n  try {\n    const result = work();\n    db.exec(\"COMMIT\");\n    return result;\n  } catch (error) {\n    try { db.exec(\"ROLLBACK\"); } catch { /* the transaction is already gone */ }\n    throw error;\n  }\n}",
     "export function prepareStartupConnection(db: DatabaseSync): void {\n  db.exec(`PRAGMA busy_timeout=${STARTUP_BUSY_TIMEOUT_MS};`);\n  withBusyOnlyRetry(() => { db.exec(\"PRAGMA journal_mode=WAL;\"); });\n  db.exec(\"PRAGMA foreign_keys=ON;\");\n}"),
]


def apply_steps(text, steps):
    """Reverses the edits: every forward text is replaced by its backward text."""
    for step in steps:
        kind = step[0]
        if kind == "replace":
            forward, backward = step[1], step[2]
            count = text.count(forward)
            if count != 1:
                print(f"the reverse step needs exactly one occurrence of:\n{forward[:200]}")
                return None
            text = text.replace(forward, backward)
        else:
            lines = text.split("\n")
            for first, last in step[1]:
                for index in range(first - 1, last):
                    if not lines[index].startswith("  "):
                        print(f"line {index + 1} does not start with two spaces: {lines[index]!r}")
                        return None
                    lines[index] = lines[index][2:]
            text = "\n".join(lines)
    return text


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    root, target = sys.argv[1], sys.argv[2]
    os.makedirs(target, exist_ok=True)
    failed = False
    for name, steps, expected in (
        ("src/host/projects/revision-store.ts", REVISION_STORE_STEPS, REVISION_STORE_EXPECTED),
        ("src/host/projects/sqlite-startup-seam.ts", SEAM_STEPS, SEAM_EXPECTED),
    ):
        with open(os.path.join(root, name), "r", encoding="utf-8", newline="") as handle:
            current = handle.read()
        rebuilt = apply_steps(current, steps)
        if rebuilt is None:
            failed = True
            continue
        digest = hashlib.sha256(rebuilt.encode("utf-8")).hexdigest()
        out = os.path.join(target, os.path.basename(name))
        with open(out, "w", encoding="utf-8", newline="") as handle:
            handle.write(rebuilt)
        print(f"{name}")
        print(f"  reconstructed sha256: {digest}")
        print(f"  expected by the A9S receipt: {expected}")
        if digest != expected:
            print("  MISMATCH: the rebuild is not the pre-fix file the A9S receipt froze")
            failed = True
        else:
            print("  MATCH: the rebuild is byte-for-byte the pre-fix file")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
