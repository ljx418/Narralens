#!/usr/bin/env node
/**
 * NL-011 · the N branch under the **original** execution ledger — offline integration.
 *
 * It runs the whole N branch the way the ledger runs it:
 *
 *   run_step SRC-00 … --stage checkout   →  run_step SRC-01 … --stage cand
 *   run_step SRC-02 … --stage prep        →  run_step N-GATE …
 *   → (only if N-GATE passed) run_step PLAN-BASE …
 *
 * with **R7's own `run_step`, extracted verbatim from the R7 document** — not a
 * re-implementation of it. The PLAN command is a CONTROLLED STAND-IN that only touches
 * a marker file: no real PLAN runs, nothing is planned, nothing is frozen.
 *
 * It proves both branches:
 *   · the positive one: the three receipts pass, the gate passes, and the downstream
 *     stand-in IS reached;
 *   · the negative one: a tampered root makes one receipt fail, the gate STOPS, and the
 *     downstream stand-in is **NOT** reached — the gate failure does not call the
 *     downstream.
 *
 * It starts no Host, renders nothing, writes no database and touches no git state.
 */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE_ROOT = "/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration";
const R7 = "/mnt/c/workSpace/videoWorkLine/Narralens/docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md";
const CONTRACT = join(HERE, "SOURCE_LOCK_ROOT_CONTRACT_R1.json");
const contract = JSON.parse(readFileSync(CONTRACT, "utf8"));

const dirs = [];
function workspace() { const dir = mkdtempSync(join(tmpdir(), "nl011-nbranch-")); dirs.push(dir); return dir; }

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

/** A root that carries exactly the contract's expected set for that stage. */
function stageRoot(stage, { tamper } = {}) {
  const root = workspace();
  for (const path of contract.roots[stage]) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    const from = join(SOURCE_ROOT, path);
    if (!existsSync(from)) continue;
    cpSync(from, target);
    if (tamper === path) writeFileSync(target, "tampered\n");
  }
  return root;
}

/** Run the N branch through R7's run_step, with a controlled PLAN stand-in. */
function nBranch({ tamperCAND }) {
  const evid = workspace();
  mkdirSync(join(evid, "steps"), { recursive: true });
  const checkout = SOURCE_ROOT;
  const cand = stageRoot("cand", { tamper: tamperCAND });
  const prep = stageRoot("prep");
  const marker = join(evid, "PLAN-STANDIN-CALLED");
  const standIn = join(evid, "plan-standin.sh");
  writeFileSync(standIn, `#!/usr/bin/env bash\ntouch "${marker}"\necho "controlled stand-in: no plan was produced"\n`);
  const runStep = extractRunStep(readFileSync(R7, "utf8"));
  const script = `#!/usr/bin/env bash
${runStep}
export EVID="${evid}"
CHECKOUT="${checkout}"
NODE_BIN="${process.execPath}"
ENTRY_FILE="${HERE}/source_check_entry.v2.mjs"
GATE_FILE="${HERE}/n_branch_gate.mjs"
CONTRACT_FILE="${CONTRACT}"
SOURCE_ROOT="${checkout}"
CAND_ROOT="${cand}"
PREP_ROOT="${prep}"
PLAN_STANDIN="${standIn}"
run_step SRC-00 "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage checkout --root "$SOURCE_ROOT"
run_step SRC-01 "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage cand --root "$CAND_ROOT"
run_step SRC-02 "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage prep --root "$PREP_ROOT"
run_step N-GATE "$CHECKOUT" "$NODE_BIN" "$GATE_FILE" --evid "$EVID" --checkout "$SOURCE_ROOT" --cand "$CAND_ROOT" --prep "$PREP_ROOT" --contract "$CONTRACT_FILE"
gate_exit="$(cat "$EVID/steps/N-GATE.exit" 2>/dev/null || echo 99)"
if [[ "$gate_exit" == "0" ]]; then
  run_step PLAN-BASE "$PREP_ROOT" bash "$PLAN_STANDIN" PLAN-BASE
else
  echo "the N branch stopped the round; the downstream was not reached"
fi
`;
  const scriptPath = join(evid, "nbranch.sh");
  writeFileSync(scriptPath, script);
  const result = spawnSync("bash", [scriptPath], { encoding: "utf8" });
  const exitOf = (id) => {
    const path = join(evid, "steps", `${id}.exit`);
    return existsSync(path) ? readFileSync(path, "utf8").trim() : null;
  };
  return { evid, result, marker, exitOf };
}

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

await scenario("the N branch passes and the downstream stand-in IS reached", () => {
  const run = nBranch({});
  assert.equal(run.exitOf("SRC-00"), "0", run.result.stdout + run.result.stderr);
  assert.equal(run.exitOf("SRC-01"), "0", run.result.stdout + run.result.stderr);
  assert.equal(run.exitOf("SRC-02"), "0", run.result.stdout + run.result.stderr);
  assert.equal(run.exitOf("N-GATE"), "0", run.result.stdout + run.result.stderr);
  assert.equal(existsSync(run.marker), true, "the downstream stand-in must be reached when the gate passes");
  assert.equal(run.exitOf("PLAN-BASE"), "0");
});

await scenario("a tampered root: the gate STOPS and the downstream stand-in is NOT reached", () => {
  const victim = contract.roots.cand[0];
  const run = nBranch({ tamperCAND: victim });
  assert.equal(run.exitOf("SRC-01"), "1", "the tampered root must fail its own receipt");
  assert.equal(run.exitOf("N-GATE"), "1", "the gate must stop the round");
  assert.equal(existsSync(run.marker), false, "the downstream must NOT be reached after a gate failure");
  assert.equal(run.exitOf("PLAN-BASE"), null, "no downstream command may have run at all");
  assert.match(run.result.stdout, /the N branch stopped the round/u);
});

await scenario("the three receipts are one round: the gate sees one evidence root", () => {
  const run = nBranch({});
  const stdout = readFileSync(join(run.evid, "steps", "SRC-00.stdout"), "utf8");
  const binding = JSON.parse(stdout.trim().split("\n").filter((line) => line.startsWith("{")).pop());
  assert.equal(binding.evid, run.evid);
  assert.equal(binding.stage, "checkout");
  assert.equal(binding.verifier_exit, 0);
});

for (const dir of dirs) rmSync(dir, { recursive: true, force: true });

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
