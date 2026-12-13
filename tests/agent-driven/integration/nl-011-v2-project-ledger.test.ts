/**
 * NL-011 · the project's ledger, observed from a REAL database.
 *
 * The policy that refuses an unusable observation is a pure function, and it is decided
 * over fixtures. This file is where the fixtures are checked against the thing they
 * stand for: a real SQLite file that holds the PRODUCTION `project_state` schema, and
 * rows that the production writers would never write.
 *
 * Why that matters: SQLite's type affinity does not enforce the schema. A column
 * declared `INTEGER` keeps a value it cannot convert, and a negative number is a
 * perfectly good `INTEGER`. So the schema is what a WRITER promises, and a value that
 * comes back has to be checked before it is allowed to prove that a project did not
 * move. The evidence for that claim is here: the corrupt rows below are stored, read
 * back, and handed to the policy unchanged.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  projectLedgerObservationProblem,
  sameProjectLedger,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.js";
import {
  readCountValue,
  readProjectLedgerFacts,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-project-ledger.js";

/** The production schema of the row, copied from `src/host/projects/revision-store.ts`. */
const PROJECT_STATE_DDL = `
  CREATE TABLE project_state (
    project_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, visual_locked INTEGER NOT NULL DEFAULT 0,
    attention INTEGER NOT NULL DEFAULT 0,
    source_digest TEXT NOT NULL DEFAULT '',
    source_digest_observed TEXT NOT NULL DEFAULT '',
    source_digest_detected_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    attention_reason TEXT NOT NULL DEFAULT '',
    control_revision INTEGER NOT NULL DEFAULT 0
  );`;

/** The tables the reader counts, with the column it counts by. */
const COUNT_TABLES = [
  "CREATE TABLE project_transaction (transaction_id TEXT PRIMARY KEY, project_id TEXT NOT NULL);",
  "CREATE TABLE snapshot (snapshot_id TEXT PRIMARY KEY, project_id TEXT NOT NULL);",
  "CREATE TABLE materialization (materialization_id TEXT PRIMARY KEY, project_id TEXT NOT NULL);",
  "CREATE TABLE job (job_id TEXT PRIMARY KEY, project_id TEXT NOT NULL);",
];

let root = "";
let dbPath = "";

const digest = "a".repeat(64);

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "nl011-project-ledger-"));
  dbPath = join(root, "host.sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec(PROJECT_STATE_DDL);
  for (const ddl of COUNT_TABLES) db.exec(ddl);
  // A project the production writers would write: a counter, a digest, and a baseline.
  db.prepare(
    "INSERT INTO project_state(project_id, revision, source_digest, updated_at, control_revision)"
    + " VALUES(?,?,?,?,?)",
  ).run("legal", 3, digest, "2026-12-10T00:00:00.000Z", 1);
  // A project whose source has not been established yet: the column's own default.
  db.prepare(
    "INSERT INTO project_state(project_id, revision, source_digest, updated_at, control_revision)"
    + " VALUES(?,?,?,?,?)",
  ).run("empty_digest", 0, "", "2026-12-10T00:00:00.000Z", 0);
  // A corrupt row: a NEGATIVE revision. SQLite stores it, because the schema cannot
  // say "not negative" to an INTEGER column.
  db.prepare(
    "INSERT INTO project_state(project_id, revision, source_digest, updated_at, control_revision)"
    + " VALUES(?,?,?,?,?)",
  ).run("negative_revision", -1, digest, "2026-12-10T00:00:00.000Z", 0);
  // A corrupt row: a control revision that is TEXT. An INTEGER-affinity column keeps a
  // value it cannot convert, so this is what a corrupt row really looks like.
  db.prepare(
    "INSERT INTO project_state(project_id, revision, source_digest, updated_at, control_revision)"
    + " VALUES(?,?,?,?,?)",
  ).run("text_control_revision", 1, digest, "2026-12-10T00:00:00.000Z", "not-a-number");
  // A corrupt row: a source digest that is not a digest.
  db.prepare(
    "INSERT INTO project_state(project_id, revision, source_digest, updated_at, control_revision)"
    + " VALUES(?,?,?,?,?)",
  ).run("garbage_digest", 1, "not-a-digest", "2026-12-10T00:00:00.000Z", 0);
  db.close();
});

afterAll(() => {
  if (root.length > 0) rmSync(root, { recursive: true, force: true });
});

describe("the project's ledger, observed from a real database", () => {
  it("reads the facts of a project the production writers would write", () => {
    const facts = readProjectLedgerFacts(dbPath, "legal");
    expect(facts.state_present).toBe(true);
    expect(facts.state_error).toBe(null);
    expect(facts.revision).toBe(3);
    expect(facts.control_revision).toBe(1);
    expect(facts.source_digest).toBe(digest);
    expect(facts.transactions).toBe(0);
    expect(facts.snapshots).toBe(0);
    expect(facts.materializations).toBe(0);
    expect(facts.jobs).toBe(0);
    expect(projectLedgerObservationProblem(facts)).toBe(null);
    expect(sameProjectLedger(facts, facts)).toBe(true);
  });

  it("reads a project with no source digest as the column's own default, not as null", () => {
    // The empty digest is legal: it means the Host has not established a committed
    // baseline yet. A value that is legitimately absent is not a missing observation.
    const facts = readProjectLedgerFacts(dbPath, "empty_digest");
    expect(facts.source_digest).toBe("");
    expect(projectLedgerObservationProblem(facts)).toBe(null);
    expect(sameProjectLedger(facts, facts)).toBe(true);
  });

  it("reads a missing project as a row that is not there", () => {
    const facts = readProjectLedgerFacts(dbPath, "no_such_project");
    expect(facts.state_present).toBe(false);
    expect(facts.state_error).toBe(null);
    expect(projectLedgerObservationProblem(facts)).toBe("the project_state row is missing");
    expect(sameProjectLedger(facts, facts)).toBe(null);
  });

  it("a negative revision really is stored, and it cannot prove that the project did not move", () => {
    // The first assertion is the EVIDENCE: SQLite stored -1 in an INTEGER NOT NULL
    // column, and the reader hands it on unchanged. The second is the consequence:
    // two readings that both carry -1 do not say that nothing changed.
    const facts = readProjectLedgerFacts(dbPath, "negative_revision");
    expect(facts.revision).toBe(-1);
    expect(projectLedgerObservationProblem(facts)).toBe("the project_state row has no usable revision");
    expect(sameProjectLedger(facts, facts)).toBe(null);
    expect(sameProjectLedger(facts, readProjectLedgerFacts(dbPath, "legal"))).toBe(null);
  });

  it("a control revision that is not a revision cannot prove that the project did not move", () => {
    const facts = readProjectLedgerFacts(dbPath, "text_control_revision");
    // The evidence: the TEXT really came back as TEXT, in an INTEGER NOT NULL column.
    expect(typeof facts.control_revision).toBe("string");
    expect(projectLedgerObservationProblem(facts)).toBe("the control revision of the project is not a valid revision");
    expect(sameProjectLedger(facts, facts)).toBe(null);
  });

  it("a source digest that is not a digest cannot prove that the project did not move", () => {
    const facts = readProjectLedgerFacts(dbPath, "garbage_digest");
    expect(facts.source_digest).toBe("not-a-digest");
    expect(projectLedgerObservationProblem(facts)).toBe("the source digest of the project is not a digest");
    expect(sameProjectLedger(facts, facts)).toBe(null);
  });

  it("a count in SQLite is a whole number, and the reader passes on what it gets", () => {
    // The executed fact about the malformed-count path: `COUNT(*)` is always an
    // INTEGER in SQLite, so the four counts of this reader cannot be malformed while
    // the queries stay as they are. The reader still does not MASK a value that is not
    // a number — `null` means the query failed and nothing else — and the case beside
    // this one in the policy's own file proves that a malformed value is refused as
    // invalid rather than as unavailable.
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      // The storage class is asked of SQL itself, which is where the claim belongs:
      // `typeof(n)` is SQLite's own answer, and JavaScript's "number" is only how the
      // value travels out of the driver.
      const row = db.prepare("SELECT COUNT(*) AS n, typeof(COUNT(*)) AS t FROM job").get() as
        { n: unknown; t: string };
      expect(row.t).toBe("integer");
      expect(typeof row.n).toBe("number");
      expect(Number.isInteger(row.n)).toBe(true);
    } finally { db.close(); }
    const facts = readProjectLedgerFacts(dbPath, "legal");
    expect(facts.jobs).toBe(0);
    expect(typeof facts.jobs).toBe("number");
  });

  it("a malformed count is preserved by the reader, and a query that fails is not one", () => {
    // The reader's own helper, against a real database: a value that came back and is
    // not a count is passed on AS IT IS, and `null` means the query failed. The two
    // are different failures of the round, and a reader that folded the first into the
    // second would hide which of the two it was.
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      expect(readCountValue(db, "SELECT COUNT(*) AS n FROM job")).toBe(0);
      expect(readCountValue(db, "SELECT 'abc' AS n")).toBe("abc");
      expect(readCountValue(db, "SELECT 1.5 AS n")).toBe(1.5);
      expect(readCountValue(db, "SELECT NULL AS n")).toBe(null);
      expect(readCountValue(db, "SELECT n FROM a_table_that_is_not_there")).toBe(null);
      expect(readCountValue(db, "SELECT n FROM a_table_that_is_not_there")).not.toBe("abc");
    } finally { db.close(); }
    // And the policy refuses the malformed one as INVALID, not as unavailable.
    const malformed = { ...readProjectLedgerFacts(dbPath, "legal"), snapshots: "abc" };
    expect(projectLedgerObservationProblem(malformed)).toBe("the count of snapshots is not a valid count");
    const unavailable = { ...readProjectLedgerFacts(dbPath, "legal"), snapshots: null };
    expect(projectLedgerObservationProblem(unavailable)).toBe("the count of snapshots could not be read");
  });

  it("a ledger that cannot be read is not a ledger that did not move", () => {
    // A database without the table: the SELECT fails, and the failure is reported as
    // itself rather than as a row that is not there.
    const emptyRoot = mkdtempSync(join(tmpdir(), "nl011-project-ledger-empty-"));
    try {
      const emptyPath = join(emptyRoot, "empty.sqlite");
      const db = new DatabaseSync(emptyPath);
      db.exec("CREATE TABLE unrelated_rows (id TEXT PRIMARY KEY);");
      db.close();
      const facts = readProjectLedgerFacts(emptyPath, "p1");
      expect(facts.state_present).toBe(false);
      expect(facts.state_error).not.toBe(null);
      expect(projectLedgerObservationProblem(facts)).toContain("could not be read");
      expect(sameProjectLedger(facts, facts)).toBe(null);
    } finally {
      rmSync(emptyRoot, { recursive: true, force: true });
    }
  });

  it("a ledger that is not there at all is refused loudly", () => {
    // The reader opens the database read-only, so a file that is not there is an
    // exception and not an empty observation.
    expect(() => readProjectLedgerFacts(join(root, "no-such-file.sqlite"), "legal")).toThrow();
  });
});
