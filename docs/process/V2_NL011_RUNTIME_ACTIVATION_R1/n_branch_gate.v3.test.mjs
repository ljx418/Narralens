#!/usr/bin/env node
/**
 * NL-011 · the activated N-gate (v3) — offline scenarios.
 *
 * It proves the two MAJOR findings of the wiring review are closed:
 *   · the contract **cannot be omitted**: the gate loads it from its OWN directory and
 *     compares its bytes with the authorized digest — there is no argument to leave out
 *     and no argument to point elsewhere;
 *   · the contract's byte check and the two per-root expected-set checks therefore
 *     **can never be skipped**: with the contract swapped the gate does not answer at
 *     all (exit 3), and a receipt that names the wrong expected set is refused.
 *
 * Plus every check the gate keeps, and the downstream constraint it prints.
 *
 * It runs in temp directories, reads the implementation tree read-only, starts no Host,
 * renders nothing and writes no database.
 */

import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { judge, bindingLine, expectedSetDigest, loadContract, FROZEN_AUTHORITY } from "./n_branch_gate.v3.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE_ROOT = "/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration";
const CONTRACT = join(HERE, "SOURCE_LOCK_ROOT_CONTRACT_R1.json");
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const contract = JSON.parse(readFileSync(CONTRACT, "utf8"));
const CONTRACT_SHA = sha256(readFileSync(CONTRACT));

const dirs = [];
function workspace() { const dir = mkdtempSync(join(tmpdir(), "nl011-gate-v3-")); dirs.push(dir); return dir; }

const STAGES = { checkout: "SRC-00", cand: "SRC-01", prep: "SRC-02" };
const ROOTS = { checkout: "/tmp/root-checkout", cand: "/tmp/root-cand", prep: "/tmp/root-prep" };

/** An evidence root with three receipts, as the entry would have written them. */
function evidence({ evid, roots, mutate = () => ({}) }) {
  const target = evid ?? workspace();
  mkdirSync(join(target, "steps"), { recursive: true });
  for (const [stage, id] of Object.entries(STAGES)) {
    const binding = {
      entry: "nl011-source-check", version: 2, stage, root: roots[stage], evid: target,
      contract_sha256: CONTRACT_SHA,
      template_sha256: FROZEN_AUTHORITY.template.sha256,
      verifier_sha256: FROZEN_AUTHORITY.verifier.sha256,
      expected_set_size: contract.roots[stage].length,
      expected_set_sha256: expectedSetDigest(contract.roots[stage]),
      verifier_exit: 0,
    };
    const written = mutate({ stage, id, binding }) ?? {};
    writeFileSync(join(target, "steps", `${id}.stdout`), written.stdout ?? `${JSON.stringify(written.binding ?? binding)}\n`);
    if (written.stderr === undefined) writeFileSync(join(target, "steps", `${id}.stderr`), "");
    else writeFileSync(join(target, "steps", `${id}.stderr`), written.stderr);
    writeFileSync(join(target, "steps", `${id}.exit`), written.exit ?? "0\n");
  }
  return target;
}

function runGate(dir, args) {
  const result = spawnSync(process.execPath, [join(dir, "n_branch_gate.v3.mjs"), ...args], { encoding: "utf8" });
  return { code: result.status, out: result.stdout ?? "", err: result.stderr ?? "" };
}

/** A copy of the gate's own directory (so the contract beside it is the reviewed one). */
function gateCopy() {
  const dir = workspace();
  cpSync(join(HERE, "n_branch_gate.v3.mjs"), join(dir, "n_branch_gate.v3.mjs"));
  cpSync(CONTRACT, join(dir, "SOURCE_LOCK_ROOT_CONTRACT_R1.json"));
  return dir;
}

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

await scenario("a complete round passes, and the gate states the downstream constraint", () => {
  const evid = evidence({ roots: ROOTS });
  const result = judge({ evid, roots: ROOTS, contract, contractSha256: CONTRACT_SHA });
  assert.deepEqual(result.reasons, []);
  const dir = gateCopy();
  const run = runGate(dir, ["--evid", evid, "--checkout", ROOTS.checkout, "--cand", ROOTS.cand, "--prep", ROOTS.prep]);
  assert.equal(run.code, 0, run.out + run.err);
  assert.match(run.out, /"verdict":"PASS"/);
  assert.match(run.out, /PLAN-BASE may run only when this gate exits 0/);
});

await scenario("the contract is loaded from the gate's OWN directory and checked against the authorized digest", () => {
  const loaded = loadContract();
  assert.equal(loaded.error, undefined);
  assert.equal(loaded.sha256, FROZEN_AUTHORITY.contract.sha256);
});

await scenario("a SWAPPED contract beside the gate stops it — it does not answer at all", () => {
  const dir = gateCopy();
  writeFileSync(join(dir, "SOURCE_LOCK_ROOT_CONTRACT_R1.json"), "{}\n");
  const evid = evidence({ roots: ROOTS });
  const run = runGate(dir, ["--evid", evid, "--checkout", ROOTS.checkout, "--cand", ROOTS.cand, "--prep", ROOTS.prep]);
  assert.equal(run.code, 3, run.out + run.err);
  assert.match(run.out, /CONTRACT_BYTES_DIFFER/);
  assert.doesNotMatch(run.out, /"verdict":"PASS"/);
});

await scenario("a MISSING contract beside the gate stops it", () => {
  const dir = gateCopy();
  rmSync(join(dir, "SOURCE_LOCK_ROOT_CONTRACT_R1.json"));
  const evid = evidence({ roots: ROOTS });
  const run = runGate(dir, ["--evid", evid, "--checkout", ROOTS.checkout, "--cand", ROOTS.cand, "--prep", ROOTS.prep]);
  assert.equal(run.code, 3, run.out + run.err);
  assert.match(run.out, /CONTRACT_MISSING/);
});

await scenario("the gate accepts no --contract argument: it cannot be pointed elsewhere", () => {
  const dir = gateCopy();
  const evid = evidence({ roots: ROOTS });
  const run = runGate(dir, ["--evid", evid, "--checkout", ROOTS.checkout, "--cand", ROOTS.cand, "--prep", ROOTS.prep,
    "--contract", "/tmp/some-other-contract.json"]);
  assert.equal(run.code, 2, run.out + run.err);
  assert.match(run.err, /unknown argument\(s\): contract/);
  assert.doesNotMatch(run.out, /"verdict":"PASS"/);
});

await scenario("the per-root expected-set checks always run: a receipt naming the wrong set is refused", () => {
  const evid = evidence({ roots: ROOTS, mutate: ({ id, binding }) => (id === "SRC-01"
    ? { binding: { ...binding, expected_set_size: 28, expected_set_sha256: "3".repeat(64) } } : {}) });
  const result = judge({ evid, roots: ROOTS, contract, contractSha256: CONTRACT_SHA });
  assert.ok(result.reasons.some((reason) => reason.startsWith("EXPECTED_SET_SIZE_MISMATCH:SRC-01")));
  assert.ok(result.reasons.some((reason) => reason.startsWith("EXPECTED_SET_DIGEST_MISMATCH:SRC-01")));
});

await scenario("the receipt bytes must match the frozen authority item by item", () => {
  for (const [field, value, prefix] of [
    ["template_sha256", "1".repeat(64), "TEMPLATE_BYTES_DIFFER"],
    ["verifier_sha256", "2".repeat(64), "VERIFIER_BYTES_DIFFER"],
    ["contract_sha256", "3".repeat(64), "CONTRACT_BYTES_DIFFER"],
  ]) {
    const evid = evidence({ roots: ROOTS, mutate: ({ id, binding }) => (id === "SRC-02"
      ? { binding: { ...binding, [field]: value } } : {}) });
    const result = judge({ evid, roots: ROOTS, contract, contractSha256: CONTRACT_SHA });
    assert.ok(result.reasons.some((reason) => reason.startsWith(`${prefix}:SRC-02`)), `${prefix} not reported`);
  }
});

await scenario("the triplet, the exit codes, the stderr, the round and the root are all checked", () => {
  // missing triplet
  const missing = evidence({ roots: ROOTS });
  rmSync(join(missing, "steps", "SRC-00.stderr"));
  assert.ok(judge({ evid: missing, roots: ROOTS, contract, contractSha256: CONTRACT_SHA }).reasons
    .some((reason) => reason.startsWith("TRIPLET_INCOMPLETE:checkout:")));
  // incomplete triplet
  const incomplete = evidence({ roots: ROOTS });
  rmSync(join(incomplete, "steps", "SRC-01.exit"));
  assert.ok(judge({ evid: incomplete, roots: ROOTS, contract, contractSha256: CONTRACT_SHA }).reasons
    .some((reason) => reason.startsWith("TRIPLET_INCOMPLETE:cand:")));
  // outer exit not zero
  const failed = evidence({ roots: ROOTS, mutate: ({ id }) => (id === "SRC-02" ? { exit: "1\n" } : {}) });
  assert.ok(judge({ evid: failed, roots: ROOTS, contract, contractSha256: CONTRACT_SHA }).reasons
    .some((reason) => reason.startsWith("RECEIPT_NOT_PASSED:prep:")));
  // stderr not empty
  const noisy = evidence({ roots: ROOTS, mutate: ({ id }) => (id === "SRC-00" ? { stderr: "noise\n" } : {}) });
  assert.ok(judge({ evid: noisy, roots: ROOTS, contract, contractSha256: CONTRACT_SHA }).reasons
    .some((reason) => reason.startsWith("RECEIPT_STDERR_NOT_EMPTY:checkout:")));
  // inner exit disagrees with the outer one
  const inner = evidence({ roots: ROOTS, mutate: ({ id, binding }) => (id === "SRC-01"
    ? { binding: { ...binding, verifier_exit: 1 } } : {}) });
  assert.ok(judge({ evid: inner, roots: ROOTS, contract, contractSha256: CONTRACT_SHA }).reasons
    .some((reason) => reason.startsWith("INNER_EXIT_MISMATCH:SRC-01")));
  // another round's receipts copied in
  const other = workspace();
  const stale = evidence({ roots: ROOTS, mutate: ({ stage, binding }) => ({ binding: { ...binding, evid: other } }) });
  assert.ok(judge({ evid: stale, roots: ROOTS, contract, contractSha256: CONTRACT_SHA }).reasons
    .some((reason) => reason.startsWith("STALE_ROUND:")));
  // wrong root / wrong stage
  const wrongRoot = evidence({ roots: ROOTS, mutate: ({ id, binding }) => (id === "SRC-02"
    ? { binding: { ...binding, root: "/tmp/somewhere-else" } } : {}) });
  assert.ok(judge({ evid: wrongRoot, roots: ROOTS, contract, contractSha256: CONTRACT_SHA }).reasons
    .some((reason) => reason.startsWith("WRONG_ROOT:prep:")));
  const wrongStage = evidence({ roots: ROOTS, mutate: ({ id, binding }) => (id === "SRC-00"
    ? { binding: { ...binding, stage: "prep" } } : {}) });
  assert.ok(judge({ evid: wrongStage, roots: ROOTS, contract, contractSha256: CONTRACT_SHA }).reasons
    .some((reason) => reason.startsWith("STAGE_MISMATCH:SRC-00")));
});

await scenario("the binding line is found among other output", () => {
  const line = bindingLine("note something\n{\"entry\":\"nl011-source-check\",\"stage\":\"cand\"}\n");
  assert.equal(line.stage, "cand");
  assert.equal(bindingLine("nothing here"), null);
});

for (const dir of dirs) rmSync(dir, { recursive: true, force: true });

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
