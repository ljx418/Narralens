import { RevisionStore } from "../../src/host/projects/revision-store.js";

/**
 * A second process that opens one database and settles its local-media budget.
 *
 * The budget belongs to the database, so the moment a second process opens the same file
 * it has to agree with the record the first one wrote. This fixture is that second
 * process: it opens the store the production way — with the budget it declares, or with
 * nothing at all — and prints what the database answered.
 *
 * It prints one JSON line and nothing else:
 *
 *   {"ok":true,"capacity":3}                 the record holds this budget
 *   {"ok":false,"error":"HOST_MEDIA_..."}     the declaration contradicted the record
 *
 * Usage: `media-budget-initializer.ts <database path> [declared capacity]`
 *
 * The declared capacity is left out to declare nothing, which is what a Host that was
 * started without a budget in its environment does.
 */

const [dbPath, declared] = process.argv.slice(2);
if (dbPath === undefined) {
  throw new Error("the initializer needs a database path");
}

try {
  const revisions = new RevisionStore(dbPath,
    declared === undefined ? {} : { mediaCapacity: Number(declared) });
  process.stdout.write(`${JSON.stringify({ ok: true, capacity: revisions.mediaCapacity })}\n`);
  revisions.close();
} catch (error) {
  process.stdout.write(`${JSON.stringify({ ok: false, error: String(error) })}\n`);
}
