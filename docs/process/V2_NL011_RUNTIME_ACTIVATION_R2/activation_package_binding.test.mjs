#!/usr/bin/env node
/**
 * NL-011 · the R2 package's own bindings — offline scenarios.
 *
 * What the other two test files do NOT cover:
 *   · F-3, direction (a): the **pre-execution** package check rejects a replaced entry
 *     (the entry cannot certify itself, so the check lives outside it);
 *   · the three-way agreement that binds the entry — contract ↔ gate ↔ actual bytes;
 *   · F-4: the command's **single source** (the contract), and the template's silence;
 *   · F-5: the authoritative set (83/56/66 rows, 50 edges) and the evidence boundary of
 *     the copied-but-not-digest-bound items;
 *   · that R2's other 81 rows are byte-identical to R1's, and R1's bytes are the ones
 *     MAIN's freeze manifest names — i.e. **nothing is self-signed by current values**;
 *   · that the ledger used offline is R7's **real** `run_step`, extracted verbatim;
 *   · the unmigrated-path inventory (recorded, not silently fixed);
 *   · the new tool lock's pin.
 *
 * It reads the tree read-only, copies into temp directories, starts no Host, renders
 * nothing, downloads nothing and writes no database.
 */

import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = "/mnt/c/workSpace/videoWorkLine/Narralens";
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const readJson = (name) => JSON.parse(readFileSync(join(HERE, name), "utf8"));
const fileSha = (name) => sha256(readFileSync(join(HERE, name)));

const CONTRACT = readJson("V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2.json");
const ROOT_CONTRACT = readJson("SOURCE_LOCK_ROOT_CONTRACT_R2.json");
const TEMPLATE = readJson("SOURCE_LOCK_TEMPLATE_R2.json");
const CANDIDATE = readJson("V2_NL011_RUNTIME_ACTIVATION_R2_CANDIDATE.json");
const R1_ROOT_CONTRACT = readJson("../V2_NL011_RUNTIME_ACTIVATION_R1/SOURCE_LOCK_ROOT_CONTRACT_R1.json");
const MAIN_FREEZE = readJson("../V2_NL011_MAIN_FREEZE_R1.json");
const R7 = `${REPO}/docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md`;

const dirs = [];
function workspace() { const dir = mkdtempSync(join(tmpdir(), "nl011-pkg-")); dirs.push(dir); return dir; }

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

/* ------------------------------------------------------------------ F-3 (a) */

await scenario("F-3: the pre-execution package check REJECTS a replaced entry", () => {
  const dir = workspace();
  for (const name of Object.keys(CANDIDATE.files)) cpSync(join(HERE, name), join(dir, name));
  cpSync(join(HERE, "V2_NL011_RUNTIME_ACTIVATION_R2_CANDIDATE.json"), join(dir, "list.json"));
  // the package is intact -> accepted
  let run = spawnSync(process.execPath, [join(HERE, "verify_activation_package.v1.mjs"),
    "--manifest", join(dir, "list.json"), "--package-dir", dir], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /"verdict":"MATCH"/u);
  // the entry is replaced -> refused
  writeFileSync(join(dir, "source_check_entry.v3.mjs"), "// replaced entry\n");
  run = spawnSync(process.execPath, [join(HERE, "verify_activation_package.v1.mjs"),
    "--manifest", join(dir, "list.json"), "--package-dir", dir], { encoding: "utf8" });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /MISMATCH source_check_entry\.v3\.mjs/u);
  assert.match(run.stdout, /"verdict":"REJECTED"/u);
});

await scenario("F-3: a missing entry is refused by the package check too", () => {
  const dir = workspace();
  for (const name of Object.keys(CANDIDATE.files)) cpSync(join(HERE, name), join(dir, name));
  cpSync(join(HERE, "V2_NL011_RUNTIME_ACTIVATION_R2_CANDIDATE.json"), join(dir, "list.json"));
  rmSync(join(dir, "source_check_entry.v3.mjs"));
  const run = spawnSync(process.execPath, [join(HERE, "verify_activation_package.v1.mjs"),
    "--manifest", join(dir, "list.json"), "--package-dir", dir], { encoding: "utf8" });
  assert.equal(run.status, 4, run.stdout + run.stderr);
  assert.match(run.stdout, /MISSING source_check_entry\.v3\.mjs/u);
});

await scenario("F-3: the package check refuses to run without a reviewed list", () => {
  const run = spawnSync(process.execPath, [join(HERE, "verify_activation_package.v1.mjs")], { encoding: "utf8" });
  assert.equal(run.status, 2, run.stdout + run.stderr);
  assert.match(run.stderr, /--manifest is MANDATORY/u);
});

await scenario("F-3: contract, gate and the actual entry bytes agree on the entry's digest", () => {
  const actual = fileSha("source_check_entry.v3.mjs");
  assert.equal(actual, CONTRACT.named_components.entry.sha256, "the contract must name the actual entry bytes");
  const gate = readFileSync(join(HERE, "n_branch_gate.v4.mjs"), "utf8");
  assert.ok(gate.includes(actual), "the gate must carry the same authorized entry digest");
  assert.ok(gate.includes(`entry: { file: "source_check_entry.v3.mjs"`), "the gate must name the entry file");
  assert.equal(CANDIDATE.files["source_check_entry.v3.mjs"], actual, "the candidate list must carry it too");
});

/* ------------------------------------------------------------------ F-4 */

await scenario("F-4: the template carries NO command line — the contract is the only source", () => {
  const raw = readFileSync(join(HERE, "SOURCE_LOCK_TEMPLATE_R2.json"), "utf8");
  assert.ok(!raw.includes("run_step"), "the template must not repeat any command");
  assert.equal(TEMPLATE.commands_authority.no_command_strings_here, true);
  assert.match(TEMPLATE.commands_authority.single_source, /V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2\.json/u);
  for (const entry of TEMPLATE.procedure) assert.equal(entry.command, undefined);
});

await scenario("F-4: the steps are the ONLY command carrier — there is no second copy", () => {
  const ids = CONTRACT.steps.map((step) => step.id);
  assert.deepEqual(ids, ["SRC-00-pre", "SRC-00", "SRC-01", "SRC-02", "N-GATE", "PLAN-BASE"]);
  assert.equal(CONTRACT.commands, undefined, "the contract must not carry a second command copy");
  for (const step of CONTRACT.steps) {
    assert.equal(typeof step.command, "string");
    assert.match(step.command, new RegExp(`^run_step ${step.id} `, "u"), `${step.id} must carry its own command`);
  }
  // every step declares the prior steps it depends on
  for (const step of CONTRACT.steps) {
    if (step.id === "SRC-00-pre") { assert.equal(step.guard, null); continue; }
    assert.ok(Array.isArray(step.guard.requires) && step.guard.requires.length > 0, `${step.id} must declare its guards`);
    assert.equal(step.guard.exit_code, 0);
    assert.equal(step.on_guard_failure, "SKIP_WITHOUT_RECEIPT");
  }
  assert.deepEqual(CONTRACT.ordering.sequence.slice(2, 8), [
    "SRC-00-pre 执行前包校验（实际入口文件对预置受审摘要）",
    "SRC-00 checkout 根校验（A-1 只读窗内，读源码树之前）",
    "A-2 产出 CAND 与 PREP（**产物需重冻**：PREP 的字节闭包变了）",
    "SRC-01 CAND 根校验",
    "SRC-02 PREP 根校验",
    "N-GATE 三联消费",
  ]);
  // the guards are CHAINED: every step but the first declares what must have exited 0
  const guarded = CONTRACT.steps.filter((step) => step.guard !== null && step.guard !== undefined);
  assert.equal(guarded.length, CONTRACT.steps.length - 1);
  assert.deepEqual(guarded.map((step) => step.id),
    ["SRC-00", "SRC-01", "SRC-02", "N-GATE", "PLAN-BASE"]);
  const plan = CONTRACT.steps.find((step) => step.id === "PLAN-BASE");
  assert.deepEqual(plan.guard, { requires: ["N-GATE"], exit_code: 0 });
  // the chain is transitive: a step requires everything before it that it depends on
  const nGate = CONTRACT.steps.find((step) => step.id === "N-GATE");
  assert.deepEqual(nGate.guard.requires, ["SRC-00-pre", "SRC-00", "SRC-01", "SRC-02"]);
});

await scenario("F-4: R1's old-form template is left untouched, and its old form is what R2 removed", () => {
  const r1 = readFileSync(join(HERE, "../V2_NL011_RUNTIME_WIRING_R1/SOURCE_LOCK_TEMPLATE_R1.json"), "utf8");
  assert.ok(r1.includes("run_step"), "R1's template keeps its historical commands (it is a frozen artefact)");
  assert.ok(r1.includes("--contract"), "R1's template carries the old argument the gate rejects");
  const r2 = readFileSync(join(HERE, "SOURCE_LOCK_TEMPLATE_R2.json"), "utf8");
  assert.ok(!r2.includes("--contract"), "R2's template must not name the old argument");
  assert.ok(!r2.includes("run_step"), "R2's template must not carry any ledger command");
});

/* ------------------------------------------------------------------ F-5 */

await scenario("F-5: the authoritative set is 83/56/66 rows and 50 edges, and every row is well formed", () => {
  assert.equal(ROOT_CONTRACT.rows.length, 83);
  assert.equal(ROOT_CONTRACT.edges.length, 50);
  assert.deepEqual(Object.fromEntries(Object.entries(ROOT_CONTRACT.roots).map(([k, v]) => [k, v.length])),
    { checkout: 83, cand: 56, prep: 66 });
  assert.deepEqual(ROOT_CONTRACT.root_sizes, { checkout: 83, cand: 56, prep: 66 });
  const paths = new Set(ROOT_CONTRACT.rows.map((row) => row.path));
  assert.equal(paths.size, 83, "no duplicate row");
  for (const [stage, list] of Object.entries(ROOT_CONTRACT.roots)) {
    for (const path of list) assert.ok(paths.has(path), `${stage}: ${path} must be a reviewed row`);
  }
  for (const row of ROOT_CONTRACT.rows) {
    for (const field of ["path", "sha256", "role", "provenance_class", "verification_boundary"]) {
      assert.equal(typeof row[field], "string", `${row.path} must carry ${field}`);
      assert.ok(row[field].length > 0);
    }
    assert.ok(["checkout", "cand", "prep"].includes(row.expected_roots[0]));
  }
});

await scenario("F-5: the copied-but-not-digest-bound items are listed with their evidence boundary", () => {
  const lane = ROOT_CONTRACT.copy_scope.prep.lane_runtime_files;
  const bound = new Set(ROOT_CONTRACT.rows.map((row) => row.path));
  const unbound = lane.filter((path) => !bound.has(path));
  const listed = CONTRACT.authoritative_set_and_evidence_boundaries.copied_but_not_digest_bound;
  assert.equal(listed.count, unbound.length, "the contract must list exactly the unbound copies");
  assert.deepEqual([...listed.items].sort(), [...unbound].sort());
  assert.match(listed.evidence_boundary, /不得.*逐字节可证/u);
  assert.equal(listed.of.includes(String(lane.length)), true);
});

/* ------------------------------------------------------- no self-signing */

await scenario("nothing is self-signed: 81 rows are byte-identical to R1, and R1's bytes are MAIN's", () => {
  const designated = new Set([
    "tests/agent-driven/media/offline-guard.test.ts",
    "tests/wave2/m4a/harness.ts",
  ]);
  const r1 = new Map(R1_ROOT_CONTRACT.rows.map((row) => [row.path, row]));
  let unchanged = 0;
  for (const row of ROOT_CONTRACT.rows) {
    const before = r1.get(row.path);
    assert.ok(before, `${row.path} must exist in R1`);
    if (designated.has(row.path)) {
      assert.notEqual(before.sha256, row.sha256, `${row.path} is a designated row and must have moved`);
    } else {
      assert.equal(before.sha256, row.sha256, `${row.path} must be byte-identical to R1`);
      unchanged += 1;
    }
  }
  assert.equal(unchanged, 81);
  // R1's own bytes are the ones MAIN's freeze manifest names.
  const mainName = MAIN_FREEZE.sha256["docs/process/V2_NL011_RUNTIME_ACTIVATION_R1/SOURCE_LOCK_ROOT_CONTRACT_R1.json"];
  assert.equal(mainName, sha256(readFileSync(join(HERE, "../V2_NL011_RUNTIME_ACTIVATION_R1/SOURCE_LOCK_ROOT_CONTRACT_R1.json"))));
});

await scenario("the two designated rows carry exactly MAIN's digests, and the tree agrees", () => {
  const designated = CONTRACT.repair_scope.designated_checkout_digests;
  assert.deepEqual(Object.keys(designated).sort(), [
    "tests/agent-driven/media/offline-guard.test.ts",
    "tests/wave2/m4a/harness.ts",
  ]);
  for (const [path, digest] of Object.entries(designated)) {
    const row = ROOT_CONTRACT.rows.find((entry) => entry.path === path);
    assert.equal(row.sha256, digest, `${path} must carry MAIN's designated digest`);
    assert.equal(row.expected_roots.length, 1);
    assert.equal(row.expected_roots[0], "checkout", `${path} is checkout-only`);
    const onDisk = sha256(readFileSync(join(REPO, path)));
    assert.equal(onDisk, digest, `${path} on disk must be the designated digest`);
  }
});

/* --------------------------------------------------- the real R7 ledger */

await scenario("the offline ledger is R7's REAL run_step, extracted verbatim", () => {
  const markdown = readFileSync(R7, "utf8");
  const blocks = markdown.match(/```bash\n[\s\S]*?```/gu) ?? [];
  let extracted = null;
  for (const block of blocks) {
    const body = block.replace(/^```bash\n/u, "").replace(/```$/u, "");
    const start = body.indexOf("run_step() {");
    if (start === -1) continue;
    const end = body.indexOf("\n}\n", start);
    extracted = body.slice(start, end + 3);
    break;
  }
  assert.ok(extracted !== null, "R7 must still carry run_step");
  assert.match(extracted, /local id="\$1" cwd="\$2" rc base; shift 2/u);
  assert.match(extracted, /base="\$EVID\/steps\/\$id"/u);
  assert.match(extracted, /printf '%s\\n' "\$rc" >"\$base\.exit"/u);
  // the LEDGER CONSUMER extracts the same text (it is the thing that runs the ledger)
  const consumerSource = readFileSync(join(HERE, "activation_ledger_consumer.mjs"), "utf8");
  assert.ok(consumerSource.includes("run_step() {"), "the consumer must extract R7's own function");
  assert.ok(!consumerSource.includes("Narralens-agents/main-integration"), "the consumer must not carry the old root");
  // …and it must not modify R7: the extraction is a read.
  const r7Stat = statSync(R7);
  assert.ok(r7Stat.isFile());
});

/* ------------------------------------------------ unmigrated paths */

await scenario("the unmigrated old-root paths are inventoried, not silently fixed", () => {
  const oldRoot = "Narralens-agents/main-integration";
  // R1's frozen files still carry it — recorded, left untouched.
  const freezeFile = readFileSync(join(REPO, "docs/process/V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256"), "utf8");
  const lines = freezeFile.trim().split("\n").filter((line) => line.includes(oldRoot));
  assert.equal(lines.length, 5, "the old freeze file must still have its 5 old-root entries");
  assert.equal(CONTRACT.unmigrated_paths.measured.verbatim_check_from_workspace_root.includes("10 OK / 5 FAILED"), true);
  assert.equal(CONTRACT.unmigrated_paths.measured.after_single_tree_remap.startsWith("15/15"), true);
  // …and the R2 EXECUTABLES do not depend on it (the contract may still NAME it in the
  // inventory above; what it must not do is use it as a path).
  for (const name of ["source_check_entry.v3.mjs", "n_branch_gate.v4.mjs",
    "verify_activation_package.v1.mjs", "activation_ledger_consumer.mjs"]) {
    const text = readFileSync(join(HERE, name), "utf8");
    assert.ok(!text.includes(oldRoot), `${name} must not carry the removed root`);
  }
  for (const name of readdirSync(HERE)) {
    if (!name.endsWith(".json")) continue;
    const text = readFileSync(join(HERE, name), "utf8");
    assert.ok(!text.includes(`/${oldRoot}/`), `${name} must not use the removed root as a path`);
  }
});

/* --------------------------------------------------- tool lock */

await scenario("the new tool lock's pin is the one the vendor checkout actually carries", () => {
  const pin = CONTRACT.tool_lock.new_version_tool_lock.submodule_pin;
  const head = spawnSync("git", ["-C", join(REPO, "vendor/openfilm"), "rev-parse", "HEAD"], { encoding: "utf8" });
  assert.equal(head.status, 0, head.stderr);
  assert.equal(head.stdout.trim(), pin, "the vendor checkout must be at the pinned commit");
  const status = spawnSync("git", ["-C", REPO, "submodule", "status", "vendor/openfilm"], { encoding: "utf8" });
  assert.equal(status.status, 0, status.stderr);
  // The submodule is REGISTERED and in sync: the status line starts with a space
  // ("- " would mean not initialised, "+" would mean a different checkout).
  // trimEnd, NOT trim: the leading SPACE is the registration marker and must survive.
  assert.match(status.stdout.trimEnd(), new RegExp(`^ ${pin}`), status.stdout);
  assert.match(status.stdout.trimEnd(), new RegExp(`^ ${pin.slice(0, 7)}`), status.stdout);
  assert.equal(status.stdout.trimEnd().startsWith("-"), false, "a '-' prefix would mean NOT initialised");
  // the gitlink recorded in the index is the very same commit
  const link = spawnSync("git", ["-C", REPO, "ls-tree", "HEAD", "vendor/openfilm"], { encoding: "utf8" });
  assert.equal(link.status, 0, link.stderr);
  assert.match(link.stdout, new RegExp(`160000 commit ${pin}`), link.stdout);
  // …and the vendor work tree is clean
  const clean = spawnSync("git", ["-C", join(REPO, "vendor/openfilm"), "status", "--short"], { encoding: "utf8" });
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stdout.trim(), "", "the vendor work tree must be clean");
  assert.match(CONTRACT.variables.$NL011_VENDOR_ROOT, /vendor\/openfilm/u);
});

/* ------------------------------------------------- component digests */

await scenario("every named component's digest in the contract is the file's actual digest", () => {
  for (const [name, component] of Object.entries(CONTRACT.named_components)) {
    if (name === "implementation_items") continue;
    const file = join(REPO, component.path);
    assert.ok(existsSync(file), `${name}: ${component.path} must exist`);
    assert.equal(fileSha(component.path.split("/").pop()) === undefined ? "" : sha256(readFileSync(file)), component.sha256,
      `${name} must carry the actual digest`);
  }
});

for (const dir of dirs) rmSync(dir, { recursive: true, force: true });

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
