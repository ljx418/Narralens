/**
 * NL-011-A9 · the start-up seam: two processes may open the same fresh database at the
 * same moment.
 *
 * The rules these cases pin:
 *
 *   · the connection configures its bounded busy timeout BEFORE the first statement that
 *     may take a lock — the `CREATE TABLE` of the migration store is that statement, and
 *     a connection that configures the timeout after it has no protection at all;
 *   · a change of the journal mode never runs SQLite's busy handler, so that one
 *     statement is retried inside a bound, and only while SQLite says "busy";
 *   · a start-up that fails leaves no handle behind on the database file;
 *   · and the retry never swallows a real error: a corrupt file, a read-only database or
 *     a schema that does not fit is raised at once, exactly as it was raised before.
 *
 * The contention is real: two Node subprocesses, each with the store already loaded, are
 * released by ONE gate and open the same empty file in the same millisecond. Nothing
 * renders and nothing calls a provider — the producers only contribute the durable rows
 * the admission reads.
 */
import { expect, it } from "vitest";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { withBusyOnlyRetry } from "../../../src/host/projects/sqlite-startup-seam.js";

async function databasePath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "nl011-a9-seam-"));
  return join(directory, "host.sqlite");
}

interface GatedAnswer {
  readonly ok?: boolean;
  readonly capacity?: number;
  readonly error?: string;
  readonly stderr: string;
}

interface GatedProcess {
  /** Resolves once the process has said that the store is loaded. */
  readonly ready: Promise<void>;
  /** Resolves once the process has opened the database and printed its answer. */
  readonly finished: Promise<GatedAnswer>;
}

/**
 * Starts one gated process.
 *
 * The process prints `{"ready":true}` as soon as the store is loaded, waits for the gate
 * file, waits for the shared moment and only then opens the database — so the two
 * processes really do open the same file at the same time.
 */
function spawnGated(path: string, declared: number, gatePath: string, openAt: number): GatedProcess {
  const args = ["--import", "tsx", "tests/fixtures/media-budget-gated-initializer.ts",
    path, String(declared), gatePath, String(openAt)];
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
  const finished = new Promise<GatedAnswer>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", () => {
      const lines = output.trim().split("\n").filter((text) => text.trim() !== "");
      const last = lines[lines.length - 1];
      if (last === undefined) {
        reject(new Error(`the gated initializer printed nothing. stderr: ${stderr}`));
        return;
      }
      resolve({ ...(JSON.parse(last) as Omit<GatedAnswer, "stderr">), stderr });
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

it("opens the same fresh database from two processes at the same moment, when both declare the same budget", async () => {
  const path = await databasePath();
  const gate = `${path}.gate`;
  // The shared moment: both processes are released into it, so the two openings land in
  // the same millisecond instead of merely following each other.
  const openAt = Date.now() + 800;
  const first = spawnGated(path, 2, gate, openAt);
  const second = spawnGated(path, 2, gate, openAt);
  await Promise.all([first.ready, second.ready]);
  await writeFile(gate, "go");

  const [a, b] = await Promise.all([first.finished, second.finished]);
  // Neither process was told that the database was locked: the seam waits for the other
  // one instead of failing.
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

it("refuses exactly one of two processes that declare different budgets at the same moment", async () => {
  const path = await databasePath();
  const gate = `${path}.gate`;
  const openAt = Date.now() + 800;
  const one = spawnGated(path, 1, gate, openAt);
  const two = spawnGated(path, 2, gate, openAt);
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

it("leaves no handle behind when the start-up fails", async () => {
  const path = await databasePath();
  // A database whose `migration_step` table does not have the columns the index needs:
  // the start-up fails at the first statement that may take a lock, which is exactly the
  // window the seam opens.
  const seed = new RevisionStore(path);
  seed.compose((db) => db.exec("DROP TABLE migration_step; CREATE TABLE migration_step (x TEXT);"));
  seed.close();

  const before = openDescriptors();
  let refusal: unknown;
  try { new RevisionStore(path); } catch (error) { refusal = error; }
  const after = openDescriptors();

  // The error is the real one — a schema that does not fit is not a contention.
  expect(String(refusal)).toMatch(/migration_step|no such column/i);
  expect(String(refusal)).not.toMatch(/locked/i);
  // And the connection the failed start-up opened is closed again.
  expect(after).toBe(before);
  await rm(dirname(path), { recursive: true, force: true });
}, 60_000);

it("retries a busy answer and raises every other error at once", async () => {
  const busy = Object.assign(new Error("database is locked"), { code: "ERR_SQLITE_ERROR", errcode: 5 });
  const real = Object.assign(new Error("no such table: budget"), { code: "ERR_SQLITE_ERROR", errcode: 1 });

  // A busy answer is retried, and the answer of the last attempt is the one raised.
  let busyAttempts = 0;
  expect(() => withBusyOnlyRetry(() => {
    busyAttempts += 1;
    throw busy;
  }, { attempts: 5, delayMs: 1 })).toThrow(/database is locked/);
  expect(busyAttempts).toBe(5);

  // And a busy answer that clears is waited for, not failed on.
  let clearingAttempts = 0;
  expect(withBusyOnlyRetry(() => {
    clearingAttempts += 1;
    if (clearingAttempts < 3) throw busy;
    return "settled";
  }, { attempts: 5, delayMs: 1 })).toBe("settled");
  expect(clearingAttempts).toBe(3);

  // Every other error is raised on the first attempt: it is not a contention, and it is
  // neither waited for nor swallowed.
  let realAttempts = 0;
  expect(() => withBusyOnlyRetry(() => {
    realAttempts += 1;
    throw real;
  }, { attempts: 5, delayMs: 1 })).toThrow(/no such table: budget/);
  expect(realAttempts).toBe(1);
}, 60_000);
