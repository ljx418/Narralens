/**
 * NL-011 round 8 · the read-back of a candidate's own ledger.
 *
 * The candidate is built and prepared, and then NOT executed: this script only READS
 * the isolated ledger, so the receipt can say what the candidate holds without anything
 * being started. It prints the identities the round needs (the migration, the
 * comparison, the proposals, the assets) and the row counts that show nothing was run:
 * no materialization, no extra job.
 *
 * WHERE THE COMPARISON LIVES: a SETTLED comparison is not in a table of its own — the
 * schema has no `proposal_comparison` table — it is the receipt of the job that
 * settled it (`job.provider_receipt_json`, kind `proposal_comparison`). Reading it from
 * a table that does not exist is not a fact about the round; it is a broken read-back.
 *
 *   usage: node readback.mjs <ledger path>
 */
import { DatabaseSync } from "node:sqlite";

const ledger = process.argv[2];
if (!ledger) {
  console.error("usage: node readback.mjs <ledger path>");
  process.exit(2);
}
const db = new DatabaseSync(ledger, { readOnly: true });
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()
  .map((row) => row.name);
console.log(`TABLES: ${tables.join(", ")}`);

const jobs = db.prepare("SELECT job_id, kind, state, comparison_id, proposal_id FROM job ORDER BY created_at").all();
console.log(`=== job rows: ${jobs.length} ===`);
for (const job of jobs) {
  console.log(`job ${job.job_id} kind=${job.kind} state=${job.state} comparison_id=${job.comparison_id ?? "-"}`);
}

// The settled comparison, read from the receipt of the job that settled it.
const settled = db.prepare(
  "SELECT job_id, provider_receipt_json FROM job WHERE kind='proposal_comparison' AND state='succeeded'",
).all();
for (const row of settled) {
  console.log("=== comparison (from the job's settled receipt) ===");
  const receipt = JSON.parse(row.provider_receipt_json ?? "{}");
  const comparison = receipt.comparison ?? {};
  console.log(`job_id: ${row.job_id}`);
  console.log(`comparison_id: ${comparison.comparison_id ?? "-"} project_id: ${comparison.project_id ?? "-"}`
    + ` base_revision: ${comparison.base_revision ?? "-"}`);
  console.log(`created_at: ${comparison.created_at ?? "-"} intent_sha256: ${comparison.intent_sha256 ?? "-"}`);
  console.log(`selection: ${JSON.stringify(comparison.selection ?? null)}`
    + ` proposal_count: ${(comparison.proposals ?? []).length}`);
  for (const proposal of comparison.proposals ?? []) {
    const segments = (proposal.segments ?? [])
      .map((segment) => `${segment.segment_id}:${segment.duration_frames}`).join(" | ");
    console.log(`  ${proposal.proposal_id} segments=${(proposal.segments ?? []).length} frames=${segments}`);
  }
}

const assets = db.prepare("SELECT asset_id, project_id, migration_id, target_sha256, duration_frames, media_type FROM migrated_asset ORDER BY asset_id").all();
console.log("=== migrated_asset ===");
for (const asset of assets) {
  console.log(JSON.stringify(asset));
}

console.log(`=== materialization rows: ${db.prepare("SELECT COUNT(*) AS n FROM materialization").get().n} ===`);
console.log(`=== job_event rows: ${db.prepare("SELECT COUNT(*) AS n FROM job_event").get().n} ===`);
try {
  console.log(`host_media_budget rows: ${JSON.stringify(db.prepare("SELECT * FROM host_media_budget").all())}`);
} catch (error) {
  console.log(`host_media_budget: ${error instanceof Error ? error.message : String(error)}`);
}
db.close();
