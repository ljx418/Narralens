/**
 * NL-011 · the isolated v2 Host driver · how the project's ledger is OBSERVED.
 *
 * The verdict logic decides what an observation means; this module is the observation
 * itself: it opens the ledger read-only and reports the facts it finds, AS THEY ARE.
 *
 * Nothing here decides anything. A value that is not a count stays a value that is not a
 * count, a row that could not be read stays a row that could not be read, and a negative
 * revision stays a negative revision — the policy in
 * `nl011-v2-materialize-host-verdicts.js` is where all three are refused. The split is
 * deliberate: this module can be pointed at a real SQLite file, which is how the legal
 * domain of the columns is PROVED instead of assumed, and the policy stays a pure
 * function that can be decided without a database.
 */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/**
 * A value as it came back from SQLite.
 *
 * The reader passes the raw value on, and SQLite's type affinity keeps a value it
 * cannot convert: a column declared INTEGER can come back as TEXT, and a count can be
 * a REAL. The type says what the reader really hands back, so that a writer cannot
 * rely on a promise the reader does not keep — and the policy, which is where the
 * domain is decided, checks every one of these values at run time.
 */
export type ObservedValue = number | null | string | bigint | boolean | Uint8Array | undefined;

/**
 * The value of a row count, as it came back.
 *
 * `null` is reserved for ONE thing: the query failed, so there is no value at all.
 * Every other value is passed on as it is — a number, a TEXT, a REAL, a BLOB — because
 * "the count is not a count" and "the count could not be read" are two different
 * failures of the round, and the round has to be able to tell them apart. A reader that
 * turned every non-number into `null` would hide the first behind the second.
 */
export type RowCount = ObservedValue;

/**
 * The project's own ledger facts, as they were OBSERVED.
 *
 * A fact that could not be observed is not a fact. Four different things can go wrong
 * with the observation — the `project_state` row is not there, the row could not be read,
 * a row count could not be read — and a fifth thing can go wrong with the value itself:
 * a count that is not a count (a negative number, a fraction, a NaN). All five are ways
 * of saying "we do not know", and "we do not know" is NOT "nothing changed".
 *
 * So the observation carries its own validity. A missing row is `state_present: false`,
 * not a row of nulls: the previous shape mapped "the row is missing" onto three nulls
 * and a failed count onto `-1`, and then compared them — and `null === null` and
 * `-1 === -1` said "the project did not move" about two observations that were never
 * made. `null === null` on a VALUE that is legitimately absent in both readings (a
 * project that has no source digest yet) is a different thing and is still allowed
 * below; what is not allowed is a missing observation reading as an absent value.
 *
 * The three columns of the row carry their own legal domains, and SQLite does NOT
 * enforce them (the schema in `src/host/projects/revision-store.ts` is what a WRITER
 * promises; a corrupt row can carry anything the type affinity cannot convert):
 *
 *   revision         INTEGER NOT NULL           a counter that starts at zero
 *   control_revision INTEGER NOT NULL DEFAULT 0 a counter that starts at zero
 *   source_digest    TEXT NOT NULL DEFAULT ''    the empty string, or a sha256 in hex
 *
 * The reader below passes every value on AS IT IS, so the policy is the place where the
 * domain is checked; a value that is outside the domain never reaches the comparison.
 */
export interface ProjectLedgerFacts {
  /** Whether the `project_state` row was there at all. */
  readonly state_present: boolean;
  /** Why the `project_state` row could not be read, when it could not be read. */
  readonly state_error: string | null;
  readonly revision: ObservedValue;
  readonly source_digest: ObservedValue;
  readonly control_revision: ObservedValue;
  /** The row counts of the project. `null` means the query failed — not "zero". */
  readonly transactions: RowCount;
  readonly snapshots: RowCount;
  readonly materializations: RowCount;
  readonly jobs: RowCount;
}

/**
 * One row count, read from a query that is expected to return one.
 *
 * `null` is reserved for ONE thing: the query failed, so there is no value at all.
 * Every other value is passed on as it is — a number, a TEXT, a REAL, a BLOB — because
 * "the count is not a count" and "the count could not be read" are two different
 * failures of the round, and the round has to be able to tell them apart. A reader that
 * turned every non-number into `null` would hide the first behind the second.
 *
 * The function is exported so that the preservation can be PROVED against a real
 * database rather than inferred from the type: `SELECT COUNT(*)` always answers with an
 * INTEGER, so the reader's own four queries cannot hand back a malformed value, and
 * the proof has to use a query that does.
 */
export function readCountValue(db: DatabaseSync, sql: string, ...args: SQLInputValue[]): RowCount {
  try {
    const row = db.prepare(sql).get(...args) as { n?: unknown } | undefined;
    if (row === undefined) return null;
    // The value is passed on AS IT IS. `null` is reserved for the query failing:
    // a value that came back and is not a count reaches the policy, which is where
    // the round refuses it. Masking it here would turn "the count is not a count"
    // into "the count could not be read" and hide which of the two it was.
    return (row.n ?? null) as RowCount;
  } catch { return null; }
}

/**
 * The ledger of one project, read from the real database.
 *
 * The database is opened read-only: the round observes the ledger, it never writes to it
 * here. Every failure of the read is reported as itself — a row that is not there
 * (`state_present: false`), a row that could not be READ (`state_error`), a count whose
 * query failed (`null`) — and no failure is turned into a value.
 */
export function readProjectLedgerFacts(dbPath: string, projectId: string): ProjectLedgerFacts {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    // The row's columns are read as `ObservedValue`, NOT as `number`/`string`: SQLite's
    // affinity keeps a value it cannot convert, so a column declared INTEGER can come
    // back as TEXT. The cast says what the reader really receives; the policy is the
    // place where the legal domain is decided.
    let state:
      | { revision?: ObservedValue; source_digest?: ObservedValue; control_revision?: ObservedValue }
      | undefined;
    let stateError: string | null = null;
    try {
      state = db.prepare(
        "SELECT revision, source_digest, control_revision FROM project_state WHERE project_id=?",
      ).get(projectId) as
        | { revision?: ObservedValue; source_digest?: ObservedValue; control_revision?: ObservedValue }
        | undefined;
    } catch (error) {
      // The row could not be READ. That is not the same as the row not being there, and
      // it is not the same as an empty project either.
      state = undefined;
      stateError = error instanceof Error ? error.message : String(error);
    }
    return {
      state_present: state !== undefined,
      state_error: stateError,
      // `?? null` replaces a value that is NOT THERE (null or undefined) and nothing
      // else: a negative revision stays negative and a text control revision stays text,
      // so the policy is the one that refuses them.
      revision: state?.revision ?? null,
      source_digest: state?.source_digest ?? null,
      control_revision: state?.control_revision ?? null,
      transactions: readCountValue(db, "SELECT COUNT(*) AS n FROM project_transaction WHERE project_id=?", projectId),
      snapshots: readCountValue(db, "SELECT COUNT(*) AS n FROM snapshot WHERE project_id=?", projectId),
      materializations: readCountValue(db, "SELECT COUNT(*) AS n FROM materialization WHERE project_id=?", projectId),
      jobs: readCountValue(db, "SELECT COUNT(*) AS n FROM job WHERE project_id=?", projectId),
    };
  } finally { db.close(); }
}
