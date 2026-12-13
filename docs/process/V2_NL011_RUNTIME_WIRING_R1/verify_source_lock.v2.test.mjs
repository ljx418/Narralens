#!/usr/bin/env node
/**
 * NL-011 · the per-root verifier (v2) — offline scenarios.
 *
 * What it proves:
 *   · each root is judged against ITS OWN written-down expected set (the B3 fix: the
 *     candidate and the prepared root carry different content, and the smaller roots are
 *     no longer reported as missing rows they were never supposed to carry);
 *   · a source-only test or record is neither required nor reported missing, and it is
 *     NOT copied into a run directory to make a check green;
 *   · every expected row must be there with the reviewed bytes; a missing or changed one
 *     is refused;
 *   · the eight anomaly regressions of the entry review (A1…A4 for this tool) are still
 *     refused.
 *
 * It runs in temp directories, reads the implementation tree read-only, starts no Host,
 * renders nothing and writes no database.
 */

import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { verifyRoot, main, contractContentDigest } from "./verify_source_lock.v2.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE_ROOT = "/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration";
const CONTRACT = join(HERE, "SOURCE_LOCK_ROOT_CONTRACT_R1.json");
const TEMPLATE = join(HERE, "SOURCE_LOCK_TEMPLATE_R1.json");

const dirs = [];
function workspace() { const dir = mkdtempSync(join(tmpdir(), "nl011-v2-")); dirs.push(dir); return dir; }

/** A root that carries exactly the contract's expected set for that root. */
function rootFor(contract, rootName, { tamper, drop, extra } = {}) {
  const root = workspace();
  for (const path of contract.roots[rootName]) {
    if (drop !== undefined && path === drop) continue;
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    const from = join(SOURCE_ROOT, path);
    if (!existsSync(from)) continue;
    cpSync(from, target);
    if (tamper !== undefined && path === tamper) writeFileSync(target, "tampered\n");
  }
  if (extra !== undefined) {
    const target = join(root, extra);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, "an extra file that no root was asked to carry\n");
  }
  return root;
}

function runVerifier(args) {
  const result = spawnSync(process.execPath, [join(HERE, "verify_source_lock.v2.mjs"), ...args], { encoding: "utf8" });
  return { code: result.status, out: result.stdout ?? "", err: result.stderr ?? "" };
}

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

const contract = JSON.parse(readFileSync(CONTRACT, "utf8"));

await scenario("the contract's expected sets are the real copy scopes (copy reconciliation)", () => {
  assert.equal(contract.root_sizes.checkout, contract.rows.length, "checkout carries every reviewed row");
  assert.equal(contract.root_sizes.cand, 56, "the candidate root carries 56 of the reviewed rows");
  assert.equal(contract.root_sizes.prep, 66, "the prepared root carries 66 (the old 64 plus the preview module and the shared identity module)");
  // The candidate root does NOT carry the lane modules nor the source-only tests.
  assert.equal(contract.roots.cand.includes("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts"), false);
  assert.equal(contract.roots.cand.includes("tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts"), false);
  // The prepared root DOES carry the two modules the driver statically imports.
  assert.equal(contract.roots.prep.includes("docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts"), true);
  assert.equal(contract.roots.prep.includes("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-fix-identity.ts"), true);
  // Every source-only row keeps a reason; none of them is quietly expected in a run root.
  assert.ok(contract.source_only.length > 0);
  for (const entry of contract.source_only) assert.ok(entry.reason.length > 0);
});

await scenario("checkout: the real tree passes against the full set", () => {
  const result = runVerifier(["--manifest", CONTRACT, "--template", TEMPLATE, "--root", SOURCE_ROOT, "--root-name", "checkout"]);
  assert.equal(result.code, 0, result.out + result.err);
  assert.match(result.out, /OK source lock verified/);
});

await scenario("cand: the candidate's OWN scope passes — the rows it does not carry are not demanded", () => {
  const root = rootFor(contract, "cand");
  const result = runVerifier(["--manifest", CONTRACT, "--template", TEMPLATE, "--root", root, "--root-name", "cand"]);
  assert.equal(result.code, 0, result.out + result.err);
  assert.doesNotMatch(result.out, /MISSING_ROW/);
});

await scenario("prep: the prepared root's OWN scope passes, with the preview module and the identity module in it", () => {
  const root = rootFor(contract, "prep");
  const result = runVerifier(["--manifest", CONTRACT, "--template", TEMPLATE, "--root", root, "--root-name", "prep"]);
  assert.equal(result.code, 0, result.out + result.err);
});

await scenario("cand: a row the root was supposed to carry but does not is refused", () => {
  const victim = contract.roots.cand[0];
  const root = rootFor(contract, "cand", { drop: victim });
  const result = runVerifier(["--manifest", CONTRACT, "--template", TEMPLATE, "--root", root, "--root-name", "cand"]);
  assert.equal(result.code, 1);
  assert.match(result.out, /MISSING_ROW/);
});

await scenario("cand: a row the root carries with changed bytes is refused", () => {
  const victim = contract.roots.cand[0];
  const root = rootFor(contract, "cand", { tamper: victim });
  const result = runVerifier(["--manifest", CONTRACT, "--template", TEMPLATE, "--root", root, "--root-name", "cand"]);
  assert.equal(result.code, 1);
  assert.match(result.out, /DIGEST_MISMATCH/);
});

await scenario("a source-only file that happens to be there is neither required nor refused", () => {
  const root = rootFor(contract, "cand", { extra: "tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts" });
  const result = runVerifier(["--manifest", CONTRACT, "--template", TEMPLATE, "--root", root, "--root-name", "cand"]);
  assert.equal(result.code, 0, result.out + result.err);
});

await scenario("the wrong root name is a usage error, not a silent pass", () => {
  const result = runVerifier(["--manifest", CONTRACT, "--template", TEMPLATE, "--root", SOURCE_ROOT, "--root-name", "nope"]);
  assert.equal(result.code, 2);
});

await scenario("A1: no --template is a usage error, never a silent pass", () => {
  const result = runVerifier(["--manifest", CONTRACT, "--root", SOURCE_ROOT, "--root-name", "checkout"]);
  assert.equal(result.code, 2);
  assert.doesNotMatch(result.out, /OK source lock verified/);
});

await scenario("A2: a --template whose value is swallowed by the next flag is a usage error", () => {
  const result = runVerifier(["--manifest", CONTRACT, "--template", "--root", SOURCE_ROOT, "--root-name", "checkout"]);
  assert.equal(result.code, 2);
  assert.doesNotMatch(result.out, /OK source lock verified/);
});

await scenario("A3: the old 28-row shape with a bound template is refused", () => {
  const dir = workspace();
  const old = { format: "narralens.nl011-r7-execution-source-lock@1", files: contract.rows.slice(0, 28) };
  const path = join(dir, "old.json");
  writeFileSync(path, JSON.stringify(old, null, 2));
  const result = runVerifier(["--manifest", path, "--template", TEMPLATE, "--root", SOURCE_ROOT, "--root-name", "checkout"]);
  assert.equal(result.code, 1);
});

await scenario("A4: an empty edge set is refused", () => {
  const dir = workspace();
  const empty = { ...contract, edges: [] };
  const path = join(dir, "no-edges.json");
  writeFileSync(path, JSON.stringify(empty, null, 2));
  const template = JSON.parse(readFileSync(TEMPLATE, "utf8"));
  template.manifest.path = "no-edges.json";
  template.manifest.sha256 = createHashHex(readFileSync(path));
  template.manifest.content_sha256 = contractContentDigest(empty);
  const templatePath = join(dir, "template.json");
  writeFileSync(templatePath, JSON.stringify(template, null, 2));
  const result = runVerifier(["--manifest", path, "--template", templatePath, "--root", SOURCE_ROOT, "--root-name", "checkout"]);
  assert.equal(result.code, 1);
  assert.match(result.out, /CONTRACT_EDGES_MISSING|MANIFEST_EDGES_MISSING|TEMPLATE_MANIFEST_CONTENT_MISMATCH/);
});

for (const dir of dirs) rmSync(dir, { recursive: true, force: true });

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);

function createHashHex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}
