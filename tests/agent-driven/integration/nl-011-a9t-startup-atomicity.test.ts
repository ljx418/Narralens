/**
 * NL-011-A9T · the start-up boundary: one decision, one transaction.
 *
 * The rules these cases pin:
 *
 *   · **the pure validation comes before the connection.** A declaration that cannot be
 *     used is refused while there is still nothing on disk: no file is created and no
 *     descriptor is left behind, because a refused start-up never was a Host;
 *   · **the schema is ONE write transaction.** The check for a missing column and the
 *     statement that adds it are one decision, and the write lock is what makes it one:
 *     two processes that cold-start the same file must not both see a missing column and
 *     both add it;
 *   · **a start-up that fails leaves the database exactly as it was** — the transaction is
 *     rolled back, the connection is closed, and the REAL error surfaces (a
 *     "duplicate column name" is never swallowed to hide a race);
 *   · and the budget of the database is still decided once: two processes that declare
 *     different budgets see exactly one refusal, and it is refused on its merits.
 *
 * The contention is real and FORCED: two Node subprocesses are ordered by a hook that
 * lives in the test process only (no production change), so both of them really read the
 * columns of the old database before either of them acts on the answer. The hook's second
 * rendezvous is skipped when the connection holds a write lock — a barrier inside the lock
 * would deadlock — which is exactly the difference between the two versions of the
 * start-up.
 *
 * Nothing renders and nothing calls a provider.
 */
import { expect, it } from "vitest";
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";

async function databasePath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "nl011-a9t-atomicity-"));
  return join(directory, "host.sqlite");
}

interface RacerAnswer {
  readonly ok?: boolean;
  readonly capacity?: number;
  readonly error?: string;
  readonly stderr: string;
}

interface Racer {
  /** Resolves once the process has said that the store is loaded. */
  readonly ready: Promise<void>;
  /** Resolves once the process has opened the database and printed its answer. */
  readonly finished: Promise<RacerAnswer>;
}

/**
 * Starts one process that can be ORDERED against the other one.
 *
 * The process prints `{"ready":true}` as soon as the store is loaded, waits for the gate
 * file, waits for the shared moment and only then opens the database — so the two
 * processes really do open the same file at the same time. The barrier prefix is the
 * rendezvous point of the forced race: both processes wait for each other there.
 */
function spawnRacer(path: string, declared: number, gatePath: string, openAt: number, barrierPrefix: string): Racer {
  const args = ["--import", "tsx", "tests/fixtures/startup-race-initializer.ts",
    path, String(declared), gatePath, String(openAt), barrierPrefix];
  const child = spawn(process.execPath, args, { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  let stderr = "";
  let announceReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => { announceReady = resolve; });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    output += chunk;
    if (output.includes("\"ready\":true")) announceReady();
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => { stderr += chunk; });
  const finished = new Promise<RacerAnswer>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", () => {
      const lines = output.trim().split("\n").filter((text) => text.trim() !== "");
      const last = lines[lines.length - 1];
      if (last === undefined) {
        reject(new Error(`the race initializer printed nothing. stderr: ${stderr}`));
        return;
      }
      resolve({ ...(JSON.parse(last) as Omit<RacerAnswer, "stderr">), stderr });
    });
  });
  return { ready, finished };
}

/** The one record the budget of this database lives in, and how many there are. */
function budget(revisions: RevisionStore): { readonly rows: number; readonly capacity: number | null } {
  const count = revisions.compose((db) => db.prepare(
    "SELECT COUNT(*) AS n FROM host_media_budget").get()) as { n: number };
  const row = revisions.compose((db) => db.prepare(
    "SELECT capacity FROM host_media_budget WHERE id=1").get()) as { capacity?: number } | undefined;
  return { rows: Number(count.n), capacity: row?.capacity === undefined ? null : Number(row.capacity) };
}

/** How many file descriptors this process holds. */
function openDescriptors(): number {
  return readdirSync("/proc/self/fd").length;
}

/** The tables of a database, without SQLite's own bookkeeping. */
function tableNames(path: string): string[] {
  const db = new DatabaseSync(path);
  const rows = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as Array<{ name: string }>;
  db.close();
  return rows.map((row) => row.name).filter((name) => !name.startsWith("sqlite_"));
}

/** The columns of a table, as SQLite reports them. */
function columnNames(path: string, table: string): string[] {
  const db = new DatabaseSync(path);
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  db.close();
  return rows.map((row) => row.name);
}

/** An old database: the columns that were added later are not there yet. */
const LEGACY_PROJECT_STATE = `
    CREATE TABLE project_state (
      project_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, visual_locked INTEGER NOT NULL DEFAULT 0,
      attention INTEGER NOT NULL DEFAULT 0,
      source_digest TEXT NOT NULL DEFAULT '',
      source_digest_observed TEXT NOT NULL DEFAULT '',
      source_digest_detected_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
`;

/**
 * An old database whose `attention_reason` is spelled in upper case.
 *
 * SQLite does not care about the case of an identifier, and it reports the spelling the
 * table was declared with — so a check that compares the names exactly does not see this
 * column, and the statement that follows it is refused with the REAL error:
 * "duplicate column name: attention_reason". That is a deterministic fault inside the
 * start-up transaction, and it is not a contention.
 */
const LEGACY_PROJECT_STATE_UPPER = `
    CREATE TABLE project_state (
      project_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, visual_locked INTEGER NOT NULL DEFAULT 0,
      attention INTEGER NOT NULL DEFAULT 0,
      source_digest TEXT NOT NULL DEFAULT '',
      source_digest_observed TEXT NOT NULL DEFAULT '',
      source_digest_detected_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      ATTENTION_REASON TEXT NOT NULL DEFAULT ''
    );
`;

/** An old `edit_journal`, without the `manifest_sha` column that was added later. */
const LEGACY_EDIT_JOURNAL = `
    CREATE TABLE edit_journal (
      transaction_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, correlation_id TEXT NOT NULL,
      state TEXT NOT NULL, request_json TEXT NOT NULL, request_hash TEXT NOT NULL,
      base_revision INTEGER NOT NULL, authoring_id TEXT NOT NULL, before_fit TEXT NOT NULL,
      target_fit TEXT NOT NULL, source_before TEXT NOT NULL, run_before TEXT NOT NULL,
      narration_before TEXT NOT NULL, semantic_before TEXT NOT NULL, source_path TEXT NOT NULL,
      source_expected TEXT NOT NULL, studio_revision_before INTEGER NOT NULL,
      compensation_attempt INTEGER NOT NULL DEFAULT 0, error_code TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
`;

/** Writes a database that predates the columns the start-up may have to add. */
function seedLegacyDatabase(path: string, upperCaseReason = false): void {
  const db = new DatabaseSync(path);
  db.exec(upperCaseReason ? LEGACY_PROJECT_STATE_UPPER : LEGACY_PROJECT_STATE);
  db.exec(LEGACY_EDIT_JOURNAL);
  db.close();
}

it("refuses an unusable capacity before the database is opened", async () => {
  const path = await databasePath();
  const before = openDescriptors();
  let refusal: unknown;
  try { new RevisionStore(path, { mediaCapacity: 0 }); } catch (error) { refusal = error; }

  // The refusal is the real one — the same MEDIA_CAPACITY_INVALID as before.
  expect(String(refusal)).toMatch(/MEDIA_CAPACITY_INVALID/);
  // Nothing was created: a refused start-up never was a Host, so it leaves no file.
  expect(existsSync(path)).toBe(false);
  // And nothing was left open: the validation runs before the connection is opened, so
  // there is no connection whose handle could be left behind.
  expect(openDescriptors()).toBe(before);

  // A negative number and a fraction are refused the same way, and they leave nothing
  // behind either.
  for (const capacity of [-1, 1.5]) {
    let other: unknown;
    try { new RevisionStore(path, { mediaCapacity: capacity }); } catch (error) { other = error; }
    expect(String(other)).toMatch(/MEDIA_CAPACITY_INVALID/);
    expect(existsSync(path)).toBe(false);
  }
  expect(openDescriptors()).toBe(before);
  await rm(dirname(path), { recursive: true, force: true });
}, 60_000);

it("lets two processes cold-start the same fresh database at the same moment, when both declare the same budget", async () => {
  const path = await databasePath();
  const gate = `${path}.gate`;
  const barrier = `${path}.barrier`;
  const openAt = Date.now() + 800;
  const first = spawnRacer(path, 2, gate, openAt, barrier);
  const second = spawnRacer(path, 2, gate, openAt, barrier);
  await Promise.all([first.ready, second.ready]);
  await writeFile(gate, "go");

  const [a, b] = await Promise.all([first.finished, second.finished]);
  // Neither of them was told that the column was already there, and neither was told
  // that the database was locked: the write lock is what serialises the two of them.
  expect(a.error ?? "", a.stderr).not.toMatch(/duplicate column/i);
  expect(b.error ?? "", b.stderr).not.toMatch(/duplicate column/i);
  expect(a.error ?? "", a.stderr).not.toMatch(/locked/i);
  expect(b.error ?? "", b.stderr).not.toMatch(/locked/i);
  expect(a.ok, a.stderr).toBe(true);
  expect(b.ok, b.stderr).toBe(true);
  expect(a.capacity).toBe(2);
  expect(b.capacity).toBe(2);

  // One record, and it is the one both of them agreed on.
  const reader = new RevisionStore(path);
  expect(budget(reader)).toMatchObject({ rows: 1, capacity: 2 });
  reader.close();
  await rm(dirname(path), { recursive: true, force: true });
}, 120_000);

it("lets two processes cold-start the same old database at the same moment, and adds the missing columns once", async () => {
  const path = await databasePath();
  seedLegacyDatabase(path);
  const gate = `${path}.gate`;
  const barrier = `${path}.barrier`;
  const openAt = Date.now() + 800;
  const first = spawnRacer(path, 2, gate, openAt, barrier);
  const second = spawnRacer(path, 2, gate, openAt, barrier);
  await Promise.all([first.ready, second.ready]);
  await writeFile(gate, "go");

  const [a, b] = await Promise.all([first.finished, second.finished]);
  // This is the race the review found: both processes used to read the columns of the old
  // database, both used to see the same missing column, and one of them used to fail
  // with "duplicate column name".
  expect(a.error ?? "", a.stderr).not.toMatch(/duplicate column/i);
  expect(b.error ?? "", b.stderr).not.toMatch(/duplicate column/i);
  expect(a.error ?? "", a.stderr).not.toMatch(/locked/i);
  expect(b.error ?? "", b.stderr).not.toMatch(/locked/i);
  expect(a.ok, a.stderr).toBe(true);
  expect(b.ok, b.stderr).toBe(true);

  // The columns are there, and each of them exactly once.
  const state = columnNames(path, "project_state");
  expect(state.filter((name) => name === "attention_reason")).toHaveLength(1);
  expect(state.filter((name) => name === "control_revision")).toHaveLength(1);
  expect(columnNames(path, "edit_journal").filter((name) => name === "manifest_sha")).toHaveLength(1);

  // One budget row.
  const reader = new RevisionStore(path);
  expect(budget(reader)).toMatchObject({ rows: 1, capacity: 2 });
  reader.close();
  await rm(dirname(path), { recursive: true, force: true });
}, 120_000);

it("refuses exactly one of two processes that declare different budgets at the same moment", async () => {
  const path = await databasePath();
  const gate = `${path}.gate`;
  const barrier = `${path}.barrier`;
  const openAt = Date.now() + 800;
  const one = spawnRacer(path, 1, gate, openAt, barrier);
  const two = spawnRacer(path, 2, gate, openAt, barrier);
  await Promise.all([one.ready, two.ready]);
  await writeFile(gate, "go");

  const [a, b] = await Promise.all([one.finished, two.finished]);
  const refusals = [a, b]
    .filter((answer) => answer.ok !== true)
    .map((answer) => String(answer.error ?? ""));
  // Exactly one of them is refused, and it is refused ON ITS MERITS: the declaration
  // contradicts the record the winner wrote. A lock error would be a start-up that never
  // got to say anything about the budget.
  expect(refusals).toHaveLength(1);
  expect(refusals[0]).toMatch(/HOST_MEDIA_CAPACITY_MISMATCH/);
  expect(refusals[0]).not.toMatch(/locked/i);
  const accepted = [a, b].filter((answer) => answer.ok === true);
  expect(accepted).toHaveLength(1);
  expect([1, 2]).toContain(accepted[0]?.capacity);

  // One record, and a connection that declares nothing agrees with it.
  const reader = new RevisionStore(path);
  expect(budget(reader).rows).toBe(1);
  expect([1, 2]).toContain(budget(reader).capacity);
  reader.close();
  await rm(dirname(path), { recursive: true, force: true });
}, 120_000);

it("leaves the database exactly as it was when a start-up fails, and can start it again", async () => {
  const path = await databasePath();
  // An old database whose `attention_reason` is spelled in upper case: the check does not
  // see it, and the statement that follows it is refused by SQLite itself.
  seedLegacyDatabase(path, true);
  const tablesBefore = tableNames(path);
  const columnsBefore = columnNames(path, "project_state");

  const before = openDescriptors();
  let refusal: unknown;
  try { new RevisionStore(path); } catch (error) { refusal = error; }

  // The REAL error surfaces. A column that cannot be added is not a contention, and it is
  // never swallowed to make a race look like a success.
  expect(String(refusal)).toMatch(/duplicate column/i);
  expect(String(refusal)).not.toMatch(/locked/i);
  // The database is exactly as it was: the tables the failed start-up created are gone,
  // because the schema is one transaction and it was rolled back.
  expect(tableNames(path)).toEqual(tablesBefore);
  expect(columnNames(path, "project_state")).toEqual(columnsBefore);
  // And the connection the failed start-up opened is closed again.
  expect(openDescriptors()).toBe(before);

  // The same database can be started again once the fault is repaired.
  const repair = new DatabaseSync(path);
  repair.exec("ALTER TABLE project_state RENAME COLUMN ATTENTION_REASON TO attention_reason");
  repair.close();
  const reader = new RevisionStore(path);
  expect(columnNames(path, "project_state")).toContain("attention_reason");
  expect(columnNames(path, "project_state")).toContain("control_revision");
  reader.close();
  await rm(dirname(path), { recursive: true, force: true });
}, 60_000);
