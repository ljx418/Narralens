#!/usr/bin/env node
/**
 * NL-011 · the activation contract against the ORIGINAL ledger — offline integration.
 *
 * It does not write its own conditions: it **consumes the activation contract** — the
 * very commands and the very order that A-1/A-2 would be authorized against — and runs
 * them through **R7's own `run_step`, extracted verbatim from the R7 document**.
 *
 *   the contract's `ordering.sequence` decides WHICH steps run and in WHAT order;
 *   the contract's `commands` give the EXACT command line of each step;
 *   the contract's `variables` say what each placeholder is.
 *
 * Three branches are proven:
 *   · the positive one: the three receipts pass, the gate passes, and the downstream
 *     stand-in (PLAN-BASE) IS reached;
 *   · a tampered root: one receipt fails, the gate stops, and PLAN-BASE is **not**
 *     reached — its exit file is not even created;
 *   · a swapped contract beside the gate: the gate does not answer at all, and PLAN-BASE
 *     is not reached.
 *
 * The PLAN command is a CONTROLLED STAND-IN that only touches a marker file: no real PLAN
 * runs, nothing is planned, nothing is frozen. No Host, no rendering, no database write.
 */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const DOCS = "/mnt/c/workSpace/videoWorkLine/Narralens/docs";
const SOURCE_ROOT = "/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration";
const R7 = `${DOCS}/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md`;
const CONTRACT = JSON.parse(readFileSync(join(HERE, "V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R1.json"), "utf8"));
const sourceContract = JSON.parse(readFileSync(join(HERE, "SOURCE_LOCK_ROOT_CONTRACT_R1.json"), "utf8"));

/** R7's `run_step`, extracted verbatim. */
export function extractRunStep(markdown) {
  for (const block of markdown.match(/```bash\n[\s\S]*?```/gu) ?? []) {
    const body = block.replace(/^```bash\n/u, "").replace(/```$/u, "");
    const start = body.indexOf("run_step() {");
    if (start === -1) continue;
    const end = body.indexOf("\n}\n", start);
    if (end === -1) continue;
    return body.slice(start, end + 3);
  }
  throw new Error("run_step not found in the R7 document");
}

/** The N-branch steps, in the order THE CONTRACT declares. */
function branchSteps() {
  const ids = [];
  for (const entry of CONTRACT.ordering.sequence) {
    for (const id of Object.keys(CONTRACT.commands)) {
      if (id === "note") continue;
      if (entry.includes(id) && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

/** A root that carries exactly the contract's expected set for that stage. */
function stageRoot(stage, { tamper } = {}) {
  const root = mkdtempSync(join(tmpdir(), "nl011-act-"));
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

/** Run the contract's steps, in the contract's order, through R7's run_step. */
function activation({ tamperStage, tamperFile, swapContract }) {
  const evid = mkdtempSync(join(tmpdir(), "nl011-act-evid-"));
  mkdirSync(join(evid, "steps"), { recursive: true });
  const candRoot = stageRoot("cand", { tamper: tamperStage === "cand" ? tamperFile : undefined });
  const prepRoot = stageRoot("prep", { tamper: tamperStage === "prep" ? tamperFile : undefined });
  const marker = join(evid, "PLAN-STANDIN-CALLED");
  const standIn = join(evid, "plan-standin.sh");
  writeFileSync(standIn, `#!/usr/bin/env bash\ntouch "${marker}"\necho "controlled stand-in: no plan was produced"\n`);

  // The gate runs from ITS OWN directory, where the reviewed contract sits beside it.
  const gateDir = mkdtempSync(join(tmpdir(), "nl011-act-gate-"));
  cpSync(join(HERE, "n_branch_gate.v3.mjs"), join(gateDir, "n_branch_gate.v3.mjs"));
  cpSync(join(HERE, "SOURCE_LOCK_ROOT_CONTRACT_R1.json"), join(gateDir, "SOURCE_LOCK_ROOT_CONTRACT_R1.json"));
  if (swapContract) writeFileSync(join(gateDir, "SOURCE_LOCK_ROOT_CONTRACT_R1.json"), "{}\n");

  const entryFile = join(DOCS, CONTRACT.named_components.entry.path.replace(/^docs\//u, ""));
  const variables = {
    CHECKOUT: SOURCE_ROOT,
    NODE_BIN: process.execPath,
    SHA256SUM_BIN: "/usr/bin/sha256sum",
    EVID: evid,
    ENTRY_FILE: entryFile,
    GATE_FILE: join(gateDir, "n_branch_gate.v3.mjs"),
    SOURCE_ROOT,
    CAND: dirname(candRoot),
    PREP: dirname(prepRoot),
    PLAN_STANDIN: standIn,
  };
  // The contract's command lines, with the variables substituted.
  const lines = branchSteps().map((id) => {
    const command = CONTRACT.commands[id];
    assert.equal(typeof command, "string", `the contract must define the command of ${id}`);
    let expanded = command;
    for (const [name, value] of Object.entries(variables)) {
      expanded = expanded.replaceAll(`$${name}`, value);
    }
    return expanded;
  });
  // PLAN-BASE is the controlled stand-in: the contract names `plan_driver`, the stand-in
  // only touches a marker.
  const script = `#!/usr/bin/env bash
${extractRunStep(readFileSync(R7, "utf8"))}
${Object.entries(variables).map(([name, value]) => `${name}="${value}"`).join("\n")}
${lines.map((line) => line.replace("plan_driver PLAN-BASE", `bash "$PLAN_STANDIN" PLAN-BASE`)).join("\n")}
`;
  const scriptPath = join(evid, "activation.sh");
  writeFileSync(scriptPath, script);
  const result = spawnSync("bash", [scriptPath], { encoding: "utf8" });
  const exitOf = (id) => {
    const path = join(evid, "steps", `${id}.exit`);
    return existsSync(path) ? readFileSync(path, "utf8").trim() : null;
  };
  return { evid, result, marker, exitOf, steps: branchSteps(), lines };
}

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

await scenario("the contract's own order and commands are what the ledger runs", () => {
  const steps = branchSteps();
  assert.deepEqual(steps, ["SRC-00-pre", "SRC-00", "SRC-01", "SRC-02", "N-GATE", "PLAN-BASE"],
    `the contract's sequence must yield the N branch in order, got ${steps.join(",")}`);
  // The commands are the contract's, with the placeholders the contract declares.
  assert.match(CONTRACT.commands["N-GATE"], /--evid "\$EVID"/u);
  assert.match(CONTRACT.commands["SRC-00"], /--stage checkout --root "\$SOURCE_ROOT"/u);
  assert.match(CONTRACT.commands["SRC-01"], /--stage cand --root "\$CAND\/repo"/u);
  assert.match(CONTRACT.commands["SRC-02"], /--stage prep --root "\$PREP\/repo"/u);
});

await scenario("the positive branch: the gate passes and the downstream stand-in IS reached", () => {
  const run = activation({});
  assert.equal(run.exitOf("SRC-00"), "0", run.result.stdout + run.result.stderr);
  assert.equal(run.exitOf("SRC-01"), "0", run.result.stdout + run.result.stderr);
  assert.equal(run.exitOf("SRC-02"), "0", run.result.stdout + run.result.stderr);
  assert.equal(run.exitOf("N-GATE"), "0", run.result.stdout + run.result.stderr);
  assert.equal(existsSync(run.marker), true, "the downstream stand-in must be reached when the gate passes");
  assert.equal(run.exitOf("PLAN-BASE"), "0");
});

await scenario("a tampered root: the gate is non-zero and PLAN-BASE is NEVER entered", () => {
  const victim = sourceContract.roots.cand[0];
  const run = activation({ tamperStage: "cand", tamperFile: victim });
  assert.equal(run.exitOf("SRC-01"), "1", "the tampered root must fail its own receipt");
  assert.equal(run.exitOf("N-GATE"), "1", "the gate must stop the round");
  assert.equal(existsSync(run.marker), false, "the downstream must NOT be reached after a gate failure");
  assert.equal(run.exitOf("PLAN-BASE"), null, "no downstream command may have run at all");
});

await scenario("a swapped contract beside the gate: the gate does not answer and PLAN-BASE is NEVER entered", () => {
  const run = activation({ swapContract: true });
  assert.equal(run.exitOf("N-GATE"), "3", "the gate must refuse to answer with the wrong contract bytes");
  assert.equal(existsSync(run.marker), false, "the downstream must NOT be reached");
  assert.equal(run.exitOf("PLAN-BASE"), null, "no downstream command may have run at all");
});

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
