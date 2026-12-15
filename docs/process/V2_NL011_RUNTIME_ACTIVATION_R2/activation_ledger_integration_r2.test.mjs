#!/usr/bin/env node
/**
 * NL-011 · the activation contract R2 against the ledger — offline integration,
 * **single tree**, with a **real ledger consumer**.
 *
 * LINEAGE
 *   The R1 integration test is reused, scenario for scenario: the contract's own order
 *   and command lines are what the ledger runs, and the three branches are proven — the
 *   positive one, a tampered root, and a swapped contract.
 *
 * WHAT R2 ADDS — the consumer, and the stops it actually enforces
 *   R7's `run_step` only RETURNS rc; it does not stop the ledger. R1's test therefore
 *   proved a contract, not a ledger. R2 ships the consumer
 *   (`activation_ledger_consumer.mjs`) and runs the contract through it:
 *     · the guards are evaluated at run time from the exit files;
 *     · a step whose guard is not satisfied is NOT executed and writes NO triplet;
 *     · the round's overall exit code is the first failing step's code — never masked;
 *     · the PLAN step is a controlled stand-in; no real PLAN can happen by accident.
 *
 *   The negative branches are therefore real now:
 *     · a REPLACED entry in the pre-check directory ⇒ SRC-00-pre fails ⇒ **no** later
 *       triplet exists, the shell exits non-zero, and the PLAN stand-in never runs;
 *     · a tampered root ⇒ its own receipt fails ⇒ the gate stops ⇒ the round stops.
 */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = "/mnt/c/workSpace/videoWorkLine/Narralens";
const SOURCE_ROOT = REPO;
const R7 = `${REPO}/docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md`;
const CONTRACT = JSON.parse(readFileSync(join(HERE, "V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2.json"), "utf8"));
const sourceContract = JSON.parse(readFileSync(join(HERE, "SOURCE_LOCK_ROOT_CONTRACT_R2.json"), "utf8"));

const PACKAGE_FILES = [
  "SOURCE_LOCK_ROOT_CONTRACT_R2.json",
  "SOURCE_LOCK_TEMPLATE_R2.json",
  "verify_source_lock.v2.mjs",
  "source_check_entry.v3.mjs",
  "n_branch_gate.v4.mjs",
  "verify_activation_package.v1.mjs",
  "activation_ledger_consumer.mjs",
  "V2_NL011_RUNTIME_ACTIVATION_R2_CANDIDATE.json",
  "V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2.json",
];

/**
 * A root that carries exactly the contract's expected set for that stage.
 *
 * It is laid out as `<base>/<name>/repo`, because the contract's commands address it as
 * `"$CAND/repo"` and `"$PREP/repo"`: the *parent* is the variable, `repo` is the tree.
 */
function stageRoot(stage, { name, tamper } = {}) {
  const base = mkdtempSync(join(tmpdir(), "nl011-act2-"));
  const root = join(base, name, "repo");
  for (const path of sourceContract.roots[stage]) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    const from = join(SOURCE_ROOT, path);
    if (!existsSync(from)) continue;
    cpSync(from, target);
    if (tamper === path) writeFileSync(target, "tampered\n");
  }
  return root;
}

/** A copy of the whole package — used by the negative branches. */
function packageCopy() {
  const dir = mkdtempSync(join(tmpdir(), "nl011-act2-pkg-"));
  for (const name of PACKAGE_FILES) cpSync(join(HERE, name), join(dir, name));
  return dir;
}

/** Run the contract's steps, in the contract's order, through the real consumer. */
function activation({ tamperStage, tamperFile, swapContract, replaceEntry, useCopy = false } = {}) {
  const evid = mkdtempSync(join(tmpdir(), "nl011-act2-evid-"));
  mkdirSync(join(evid, "steps"), { recursive: true });
  const candRoot = stageRoot("cand", { name: "cand", tamper: tamperStage === "cand" ? tamperFile : undefined });
  const prepRoot = stageRoot("prep", { name: "prep", tamper: tamperStage === "prep" ? tamperFile : undefined });
  const marker = join(evid, "PLAN-STANDIN-CALLED");
  const standIn = join(evid, "plan-standin.sh");
  writeFileSync(standIn, `#!/usr/bin/env bash\ntouch "${marker}"\necho "controlled stand-in: no plan was produced"\n`);

  // The package the consumer runs against: the real one, or a tampered copy.
  const packageDir = useCopy ? packageCopy() : HERE;
  if (swapContract) writeFileSync(join(packageDir, "SOURCE_LOCK_ROOT_CONTRACT_R2.json"), "{}\n");
  if (replaceEntry) writeFileSync(join(packageDir, "source_check_entry.v3.mjs"), "// replaced entry\n");

  const env = {
    ...process.env,
    CHECKOUT: SOURCE_ROOT,
    NODE_BIN: process.execPath,
    ENV_BIN: "/usr/bin/env",
    SHA256SUM_BIN: "/usr/bin/sha256sum",
    EVID: evid,
    ENTRY_FILE: join(packageDir, "source_check_entry.v3.mjs"),
    GATE_FILE: join(packageDir, "n_branch_gate.v4.mjs"),
    PACKAGE_CHECKER: join(packageDir, "verify_activation_package.v1.mjs"),
    PACKAGE_DIR: packageDir,
    REVIEWED_LIST: join(packageDir, "V2_NL011_RUNTIME_ACTIVATION_R2_CANDIDATE.json"),
    SOURCE_ROOT,
    CAND: dirname(candRoot),
    PREP: dirname(prepRoot),
  };
  const result = spawnSync(process.execPath, [
    join(packageDir, "activation_ledger_consumer.mjs"),
    "--contract", join(packageDir, "V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2.json"),
    "--plan-standin", standIn,
    "--r7", R7,
  ], { encoding: "utf8", env });
  const exitOf = (id) => {
    const path = join(evid, "steps", `${id}.exit`);
    return existsSync(path) ? readFileSync(path, "utf8").trim() : null;
  };
  const hasTriplet = (id) => ["stdout", "stderr", "exit"].every((part) => existsSync(join(evid, "steps", `${id}.${part}`)));
  return { evid, result, marker, exitOf, hasTriplet, packageDir, env };
}

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

await scenario("the contract's own order and commands are what the ledger runs", () => {
  const ids = CONTRACT.steps.map((step) => step.id);
  assert.deepEqual(ids, ["SRC-00-pre", "SRC-00", "SRC-01", "SRC-02", "N-GATE", "PLAN-BASE"],
    `the contract's sequence must yield the N branch in order, got ${ids.join(",")}`);
  // ONE source of commands: the contract carries no second copy.
  assert.equal(CONTRACT.commands, undefined, "the contract must not carry a second command copy");
  for (const step of CONTRACT.steps) {
    assert.match(step.command, new RegExp(`^run_step ${step.id} `, "u"), `${step.id} must carry its own command`);
  }
  assert.match(CONTRACT.steps[0].command, /--manifest "\$REVIEWED_LIST"/u);
  assert.match(CONTRACT.steps[0].command, /--package-dir "\$PACKAGE_DIR"/u);
  assert.match(CONTRACT.named_components.package_checker.path, /verify_activation_package\.v1\.mjs$/u);
});

await scenario("the positive branch: the real checkout root passes, the gate passes, and the downstream stand-in IS reached", () => {
  const run = activation({});
  assert.equal(run.exitOf("SRC-00-pre"), "0", run.result.stdout + run.result.stderr);
  assert.equal(run.exitOf("SRC-00"), "0", run.result.stdout + run.result.stderr);
  assert.equal(run.exitOf("SRC-01"), "0", run.result.stdout + run.result.stderr);
  assert.equal(run.exitOf("SRC-02"), "0", run.result.stdout + run.result.stderr);
  assert.equal(run.exitOf("N-GATE"), "0", run.result.stdout + run.result.stderr);
  assert.equal(existsSync(run.marker), true, "the downstream stand-in must be reached when the gate passes");
  assert.equal(run.exitOf("PLAN-BASE"), "0");
  assert.equal(run.result.status, 0, "the ledger's own exit code must be 0 on a clean round");
});

await scenario("the real checkout root verifies 83/83 rows and 50/50 edges against the single tree", () => {
  const run = activation({});
  const stdout = readFileSync(join(run.evid, "steps", "SRC-00.stdout"), "utf8");
  assert.match(stdout, /OK source lock verified/u);
  assert.match(stdout, /expected=83 rows=83 edges=50 checked_edges=50/u);
});

await scenario("the entry and the gate that ran are the ones the package covers (same directory)", () => {
  const run = activation({});
  const binding = JSON.parse(readFileSync(join(run.evid, "steps", "SRC-00.stdout"), "utf8")
    .trim().split("\n").filter((line) => line.startsWith("{")).pop());
  assert.equal(binding.entry_sha256, CONTRACT.named_components.entry.sha256);
  assert.equal(binding.contract_sha256, CONTRACT.named_components.contract.sha256);
  assert.equal(dirname(run.env.ENTRY_FILE), dirname(run.env.GATE_FILE));
  assert.equal(dirname(run.env.ENTRY_FILE), run.env.PACKAGE_DIR);
});

await scenario("a tampered root: its own receipt fails, the CHAIN stops there, and PLAN-BASE is NEVER entered", () => {
  const victim = sourceContract.roots.cand[0];
  const run = activation({ tamperStage: "cand", tamperFile: victim });
  assert.equal(run.exitOf("SRC-01"), "1", "the tampered root must fail its own receipt");
  // The chained guards stop the round at the failing step: no later step has a triplet.
  assert.equal(run.hasTriplet("SRC-02"), false, "SRC-02 must not run after a failed receipt");
  assert.equal(run.hasTriplet("N-GATE"), false, "the gate must not run after a failed receipt");
  assert.equal(run.hasTriplet("PLAN-BASE"), false, "no downstream command may have run at all");
  assert.equal(existsSync(run.marker), false, "the downstream must NOT be reached after a failure");
  assert.match(run.result.stdout, /the guard SRC-01 did not exit 0: SRC-02 is not run/u);
  assert.match(run.result.stdout, /ROUND STOPPED at SRC-01/u);
  assert.notEqual(run.result.status, 0, "the ledger's exit code must carry the STOP");
});

await scenario("a swapped contract: the entry refuses to load it, the chain stops, and PLAN-BASE is NEVER entered", () => {
  const run = activation({ swapContract: true, useCopy: true });
  // In the single tree the entry and the gate read the SAME file, so the swapped
  // contract is caught by the entry first (the gate's own check is the second line of
  // defence and is covered by the gate unit test).
  assert.equal(run.exitOf("SRC-00-pre"), "1", "the package check must reject a swapped contract");
  assert.equal(run.hasTriplet("SRC-00"), false, "SRC-00 must not run after a failed pre-check");
  assert.equal(run.hasTriplet("SRC-01"), false, "SRC-01 must not run after a failed pre-check");
  assert.equal(run.hasTriplet("N-GATE"), false, "the gate must not run after a failed pre-check");
  assert.equal(run.hasTriplet("PLAN-BASE"), false, "no downstream command may have run at all");
  assert.equal(existsSync(run.marker), false, "the downstream must NOT be reached");
  assert.match(run.result.stdout, /the guard SRC-00-pre did not exit 0: SRC-00 is not run/u);
  assert.notEqual(run.result.status, 0, "the ledger's exit code must carry the STOP");
});

await scenario("a REPLACED entry in the pre-check directory: the pre-check fails, NOTHING after it runs, the shell exits non-zero, and the PLAN stand-in never runs (F-3)", () => {
  const run = activation({ replaceEntry: true, useCopy: true });
  // (1) the pre-check itself refuses
  assert.equal(run.exitOf("SRC-00-pre"), "1", "the package check must reject the replaced entry");
  // (2) no later triplet exists at all
  for (const id of ["SRC-00", "SRC-01", "SRC-02", "N-GATE", "PLAN-BASE"]) {
    assert.equal(run.hasTriplet(id), false, `${id} must have NO triplet after a failed pre-check`);
    assert.equal(run.exitOf(id), null, `${id} must not have an exit file`);
  }
  // (3) the refusal reaches the shell and the round's exit code is NOT 0
  assert.match(run.result.stdout, /the guard SRC-00-pre did not exit 0: SRC-00 is not run/u);
  assert.match(run.result.stdout, /ROUND STOPPED at SRC-00/u);
  assert.notEqual(run.result.status, 0, "the ledger's exit code must be non-zero");
  // (4) the PLAN stand-in never ran
  assert.equal(existsSync(run.marker), false, "no plan stand-in may run after a failed pre-check");
});

await scenario("the ledger refuses to run without a plan stand-in: no real PLAN can happen by accident", () => {
  const result = spawnSync(process.execPath, [join(HERE, "activation_ledger_consumer.mjs"),
    "--contract", join(HERE, "V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2.json")], { encoding: "utf8" });
  assert.equal(result.status, 2, result.stdout + result.stderr);
  assert.match(result.stderr, /--contract and --plan-standin are MANDATORY/u);
});

await scenario("the EVID reaches the entry explicitly, and the receipts name this round's root", () => {
  const run = activation({});
  for (const id of ["SRC-00", "SRC-01", "SRC-02"]) {
    const stdout = readFileSync(join(run.evid, "steps", `${id}.stdout`), "utf8");
    const binding = JSON.parse(stdout.trim().split("\n").filter((line) => line.startsWith("{")).pop());
    assert.equal(binding.evid, run.evid, `${id} must carry the evidence root it ran in`);
    assert.equal(binding.entry_sha256, CONTRACT.named_components.entry.sha256,
      `${id} must declare the running entry's own digest`);
  }
});

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
