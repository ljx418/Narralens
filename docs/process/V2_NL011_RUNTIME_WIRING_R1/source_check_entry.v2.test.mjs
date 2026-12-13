#!/usr/bin/env node
/**
 * NL-011 · the source-check entry (v2) — offline scenarios.
 *
 * It re-runs the eight anomaly regressions of the entry review against the NEW entry
 * (A1…A4 belong to the verifier and are covered by its own test file):
 *
 *   A5 · the verifier in the entry's directory is REPLACED  → exit 3, before loading
 *   A6 · the contract in the entry's directory is REPLACED → exit 3, before loading
 *   A7 · the entry is pointed at ANOTHER contract          → exit 2, no such argument
 *   A8 · the entry runs the REAL integration tree           → exit 0 + the binding line
 *
 * and it adds the per-root behaviour: each stage is judged against its OWN expected set,
 * and a stage root that is missing is a refusal, not a pass.
 *
 * It runs in temp directories, reads the implementation tree read-only, starts no Host,
 * renders nothing and writes no database.
 */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE_ROOT = "/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration";
const INPUTS = ["SOURCE_LOCK_ROOT_CONTRACT_R1.json", "SOURCE_LOCK_TEMPLATE_R1.json",
  "verify_source_lock.v2.mjs", "source_check_entry.v2.mjs"];
const contract = JSON.parse(readFileSync(join(HERE, "SOURCE_LOCK_ROOT_CONTRACT_R1.json"), "utf8"));

const dirs = [];
function workspace() { const dir = mkdtempSync(join(tmpdir(), "nl011-entry-v2-")); dirs.push(dir); return dir; }

/** A copy of the entry's own directory (so the frozen table is the same). */
function entryCopy() {
  const dir = workspace();
  for (const name of INPUTS) cpSync(join(HERE, name), join(dir, name));
  return dir;
}

/** A root that carries exactly the contract's expected set for that stage. */
function stageRoot(stage) {
  const root = workspace();
  for (const path of contract.roots[stage]) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    const from = join(SOURCE_ROOT, path);
    if (!existsSync(from)) continue;
    cpSync(from, target);
  }
  return root;
}

function runEntry(dir, args) {
  const result = spawnSync(process.execPath, [join(dir, "source_check_entry.v2.mjs"), ...args], { encoding: "utf8" });
  return { code: result.status, out: result.stdout ?? "", err: result.stderr ?? "" };
}

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

await scenario("A8: the entry runs the REAL integration tree and prints its binding line", () => {
  const dir = entryCopy();
  const result = runEntry(dir, ["--stage", "checkout", "--root", SOURCE_ROOT]);
  assert.equal(result.code, 0, result.out + result.err);
  assert.match(result.out, /OK source lock verified/);
  const binding = JSON.parse(result.out.trim().split("\n").filter((line) => line.startsWith("{")).pop());
  assert.equal(binding.entry, "nl011-source-check");
  assert.equal(binding.stage, "checkout");
  assert.equal(binding.verifier_exit, 0);
  assert.equal(binding.expected_set_size, contract.roots.checkout.length);
});

await scenario("A5: the verifier in the entry's directory is replaced — refused before loading", () => {
  const dir = entryCopy();
  writeFileSync(join(dir, "verify_source_lock.v2.mjs"), "// replaced\n");
  const result = runEntry(dir, ["--stage", "checkout", "--root", SOURCE_ROOT]);
  assert.equal(result.code, 3, result.out + result.err);
  assert.match(result.err, /FROZEN_INPUT_SHA_MISMATCH:verify_source_lock\.v2\.mjs/);
  assert.doesNotMatch(result.out, /OK source lock verified/);
});

await scenario("A6: the contract in the entry's directory is replaced — refused before loading", () => {
  const dir = entryCopy();
  writeFileSync(join(dir, "SOURCE_LOCK_ROOT_CONTRACT_R1.json"), "{}\n");
  const result = runEntry(dir, ["--stage", "checkout", "--root", SOURCE_ROOT]);
  assert.equal(result.code, 3, result.out + result.err);
  assert.match(result.err, /FROZEN_INPUT_SHA_MISMATCH:SOURCE_LOCK_ROOT_CONTRACT_R1\.json/);
});

await scenario("A7: the entry cannot be pointed at another contract", () => {
  const dir = entryCopy();
  const other = join(workspace(), "other-contract.json");
  writeFileSync(other, "{}\n");
  const result = runEntry(dir, ["--stage", "checkout", "--root", SOURCE_ROOT, "--manifest", other]);
  assert.equal(result.code, 2, result.out + result.err);
  assert.doesNotMatch(result.out, /OK source lock verified/);
});

await scenario("each stage is judged against ITS OWN expected set", () => {
  const dir = entryCopy();
  for (const stage of ["cand", "prep"]) {
    const root = stageRoot(stage);
    const result = runEntry(dir, ["--stage", stage, "--root", root]);
    assert.equal(result.code, 0, `${stage}: ${result.out}${result.err}`);
    assert.doesNotMatch(result.out, /MISSING_ROW/);
  }
});

await scenario("a stage root that does not exist is a refusal", () => {
  const dir = entryCopy();
  const result = runEntry(dir, ["--stage", "prep", "--root", join(workspace(), "nowhere")]);
  assert.equal(result.code, 5, result.out + result.err);
  assert.match(result.err, /STAGE_ROOT_MISSING/);
});

await scenario("an unknown stage is a usage error", () => {
  const dir = entryCopy();
  const result = runEntry(dir, ["--stage", "nope", "--root", SOURCE_ROOT]);
  assert.equal(result.code, 2);
  assert.doesNotMatch(result.out, /OK source lock verified/);
});

await scenario("the binding line names the evidence root when the ledger provides it", () => {
  const dir = entryCopy();
  const evid = workspace();
  const result = spawnSync(process.execPath, [join(dir, "source_check_entry.v2.mjs"),
    "--stage", "checkout", "--root", SOURCE_ROOT], { encoding: "utf8", env: { ...process.env, EVID: evid } });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const binding = JSON.parse(result.stdout.trim().split("\n").filter((line) => line.startsWith("{")).pop());
  assert.equal(binding.evid, evid);
});

for (const dir of dirs) rmSync(dir, { recursive: true, force: true });

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
