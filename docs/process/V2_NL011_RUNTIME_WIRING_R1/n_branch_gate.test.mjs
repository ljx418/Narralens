#!/usr/bin/env node
/**
 * NL-011 · the N-branch gate — offline scenarios.
 *
 * It proves that the gate reads the three receipts as ONE round's evidence:
 *   · a complete round passes, and the gate's own exit code agrees with its verdict;
 *   · a missing receipt, an INCOMPLETE triplet (no stderr), a non-zero exit, a receipt
 *     that wrote to stderr, a receipt whose bytes differ from the frozen authority, a
 *     receipt of ANOTHER evidence root (an old round copied into a new one), a wrong
 *     stage or root, and an inner/outer exit-code mismatch each STOP it.
 *
 * It runs in temp directories and reads the implementation tree read-only.
 */

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { judge, bindingLine, expectedSetDigest } from "./n_branch_gate.mjs";
import { FROZEN_INPUTS } from "./source_check_entry.v2.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CONTRACT = join(HERE, "SOURCE_LOCK_ROOT_CONTRACT_R1.json");
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const contractBytes = readFileSync(CONTRACT);
const contract = JSON.parse(contractBytes.toString("utf8"));
const CONTRACT_SHA = sha256(contractBytes);

const dirs = [];
function workspace() { const dir = mkdtempSync(join(tmpdir(), "nl011-gate-")); dirs.push(dir); return dir; }

const STAGES = { checkout: "SRC-00", cand: "SRC-01", prep: "SRC-02" };

/** Build an evidence root with three receipts. */
function evidence({ roots, mutate = () => ({}) }) {
  const evid = workspace();
  mkdirSync(join(evid, "steps"), { recursive: true });
  for (const [stage, id] of Object.entries(STAGES)) {
    const binding = {
      entry: "nl011-source-check", version: 2, stage, root: roots[stage], evid,
      contract_sha256: CONTRACT_SHA,
      template_sha256: FROZEN_INPUTS["SOURCE_LOCK_TEMPLATE_R1.json"],
      verifier_sha256: FROZEN_INPUTS["verify_source_lock.v2.mjs"],
      expected_set_size: contract.roots[stage].length,
      expected_set_sha256: expectedSetDigest(contract.roots[stage]),
      verifier_exit: 0,
    };
    const written = mutate({ stage, id, binding }) ?? {};
    const stdout = join(evid, "steps", `${id}.stdout`);
    const stderr = join(evid, "steps", `${id}.stderr`);
    const exit = join(evid, "steps", `${id}.exit`);
    writeFileSync(stdout, written.stdout ?? `${JSON.stringify(written.binding ?? binding)}\n`);
    if (written.stderr !== undefined) writeFileSync(stderr, written.stderr);
    else writeFileSync(stderr, "");
    writeFileSync(exit, written.exit ?? "0\n");
  }
  return evid;
}

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

const ROOTS = { checkout: "/tmp/root-checkout", cand: "/tmp/root-cand", prep: "/tmp/root-prep" };

await scenario("a complete round passes and the exit code agrees with the verdict", () => {
  const evid = evidence({ roots: ROOTS });
  const result = judge({ evid, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
  assert.deepEqual(result.reasons, []);
  const run = spawnSync(process.execPath, [join(HERE, "n_branch_gate.mjs"), "--evid", evid,
    "--checkout", ROOTS.checkout, "--cand", ROOTS.cand, "--prep", ROOTS.prep, "--contract", CONTRACT], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /"verdict":"PASS"/);
  assert.match(run.stdout, /"exit_code":0/);
});

await scenario("a missing receipt stops it", () => {
  const evid = evidence({ roots: ROOTS });
  rmSync(join(evid, "steps", "SRC-01.stdout"));
  const result = judge({ evid, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
  assert.ok(result.reasons.some((reason) => reason.startsWith("TRIPLET_INCOMPLETE:cand:")));
});

await scenario("an incomplete triplet (no stderr) stops it", () => {
  const evid = evidence({ roots: ROOTS, mutate: ({ id }) => (id === "SRC-02" ? { stderr: undefined } : {}) });
  rmSync(join(evid, "steps", "SRC-02.stderr"));
  const result = judge({ evid, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
  assert.ok(result.reasons.some((reason) => reason.startsWith("TRIPLET_INCOMPLETE:prep:")));
});

await scenario("a receipt that did not pass stops it", () => {
  const evid = evidence({ roots: ROOTS, mutate: ({ id }) => (id === "SRC-01" ? { exit: "1\n" } : {}) });
  const result = judge({ evid, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
  assert.ok(result.reasons.some((reason) => reason.startsWith("RECEIPT_NOT_PASSED:cand:")));
});

await scenario("a receipt that wrote to stderr and still exited 0 stops it", () => {
  const evid = evidence({ roots: ROOTS, mutate: ({ id }) => (id === "SRC-00" ? { stderr: "something went wrong\n" } : {}) });
  const result = judge({ evid, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
  assert.ok(result.reasons.some((reason) => reason.startsWith("RECEIPT_STDERR_NOT_EMPTY:checkout:")));
});

await scenario("receipts whose bytes differ from the frozen authority stop it", () => {
  for (const [field, value, prefix] of [
    ["contract_sha256", "0".repeat(64), "CONTRACT_BYTES_DIFFER"],
    ["template_sha256", "1".repeat(64), "TEMPLATE_BYTES_DIFFER"],
    ["verifier_sha256", "2".repeat(64), "VERIFIER_BYTES_DIFFER"],
  ]) {
    const evid = evidence({ roots: ROOTS, mutate: ({ id }) => (id === "SRC-01" ? { binding: { ...bindingFor("cand", ROOTS), [field]: value } } : {}) });
    const result = judge({ evid, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
    assert.ok(result.reasons.some((reason) => reason.startsWith(`${prefix}:SRC-01`)), `${prefix} not reported: ${result.reasons.join("; ")}`);
  }
});

function bindingFor(stage, roots) {
  return {
    entry: "nl011-source-check", version: 2, stage, root: roots[stage], evid: "<per-evid>",
    contract_sha256: CONTRACT_SHA,
    template_sha256: FROZEN_INPUTS["SOURCE_LOCK_TEMPLATE_R1.json"],
    verifier_sha256: FROZEN_INPUTS["verify_source_lock.v2.mjs"],
    expected_set_size: contract.roots[stage].length,
    expected_set_sha256: expectedSetDigest(contract.roots[stage]),
    verifier_exit: 0,
  };
}

await scenario("three receipts of ANOTHER evidence root (an old round copied in) stop it", () => {
  const other = workspace();
  const evid = evidence({ roots: ROOTS, mutate: ({ stage }) => ({ binding: { ...bindingFor(stage, ROOTS), evid: other } }) });
  const result = judge({ evid, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
  assert.ok(result.reasons.some((reason) => reason.startsWith("STALE_ROUND:")));
});

await scenario("a receipt of the wrong stage or the wrong root stops it", () => {
  const evid = evidence({ roots: ROOTS, mutate: ({ id, binding }) => (id === "SRC-01"
    ? { binding: { ...binding, stage: "prep" } } : {}) });
  const result = judge({ evid, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
  assert.ok(result.reasons.some((reason) => reason.startsWith("STAGE_MISMATCH:SRC-01")));
  const other = evidence({ roots: ROOTS, mutate: ({ id, binding }) => (id === "SRC-02"
    ? { binding: { ...binding, root: "/tmp/somewhere-else" } } : {}) });
  const result2 = judge({ evid: other, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
  assert.ok(result2.reasons.some((reason) => reason.startsWith("WRONG_ROOT:prep:")));
});

await scenario("an inner exit code that disagrees with the outer one stops it", () => {
  const evid = evidence({ roots: ROOTS, mutate: ({ id, binding }) => (id === "SRC-00"
    ? { binding: { ...binding, verifier_exit: 1 } } : {}) });
  const result = judge({ evid, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
  assert.ok(result.reasons.some((reason) => reason.startsWith("INNER_EXIT_MISMATCH:SRC-00")));
});

await scenario("a receipt made for a different expected set stops it", () => {
  const evid = evidence({ roots: ROOTS, mutate: ({ id, binding }) => (id === "SRC-01"
    ? { binding: { ...binding, expected_set_size: 28, expected_set_sha256: "3".repeat(64) } } : {}) });
  const result = judge({ evid, roots: ROOTS, contractSha256: CONTRACT_SHA, contract });
  assert.ok(result.reasons.some((reason) => reason.startsWith("EXPECTED_SET_SIZE_MISMATCH:SRC-01")));
  assert.ok(result.reasons.some((reason) => reason.startsWith("EXPECTED_SET_DIGEST_MISMATCH:SRC-01")));
});

await scenario("the binding line is found among other output", () => {
  const line = bindingLine("note something\nnot json\n{\"entry\":\"nl011-source-check\",\"stage\":\"cand\"}\n");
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
