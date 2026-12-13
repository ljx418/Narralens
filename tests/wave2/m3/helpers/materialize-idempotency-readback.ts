import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { harness, releaseHarness, request } from "./materialize-idempotency-harness.js";

/**
 * Reads the durable state back after the concurrent materialization request.
 *
 * The test suite asserts that the two responses name the job the durable row is bound to.
 * This script is the other half of that claim: it prints the rows as SQLite holds them,
 * so the receipt can quote the actual ids rather than assert that they matched.
 *
 * Run it with: `npx tsx tests/wave2/m3/helpers/materialize-idempotency-readback.ts`
 */

const OUT = resolve(
  process.cwd(),
  "docs/execution/nl-011-queue-recovery/nl011-idem-job-binding-evidence/readback.json",
);

const h = await harness();
// Two requests, the same key and the same digest, held at the same write until both have
// arrived: the interleaving the ticket describes.
h.barrierAt(2);
const responses = await Promise.all([request(h), request(h)]);

const report = {
  scenario: "two concurrent materialize requests, same project, same idempotency key, same request digest",
  responses: responses.map((response) => ({
    job_id: response.job_id,
    materialization_id: response.materialization_id,
    replayed: response.replayed,
  })),
  job_rows: h.jobRows(),
  materialization_rows: h.materializationRows(),
};

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, `${JSON.stringify(report, null, 2)}\n`, "utf8");
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

await releaseHarness();
