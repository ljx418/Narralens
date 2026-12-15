#!/usr/bin/env node
/**
 * NL-011 · the LEDGER CONSUMER (R2, single tree).
 *
 * WHY THIS FILE EXISTS
 *   R7's `run_step` **only returns rc**. It writes the triplet and hands the exit code
 *   back — it does NOT stop the ledger. So a contract that merely *declares* a guard is
 *   not enough: a consumer that ignores the guard keeps running the downstream steps
 *   after the gate has stopped the round, and a `echo` in the refusal branch can even
 *   mask the round's overall exit code with a 0.
 *
 *   This consumer is the part that makes the contract's `steps[]` real:
 *     · it reads the steps, their command lines and their `guard.requires` from the
 *       contract — the contract is the single source; nothing is repeated here;
 *     · it uses **R7's own `run_step`, extracted verbatim** from the R7 document
 *       (R7 itself is never modified);
 *     · before each step it evaluates the guard **at run time, from the exit files**;
 *       when a guard is not satisfied the step is **not executed and writes NO triplet**;
 *     · when a step runs and fails, the round is failed;
 *     · the consumer's own exit code is the **first failing step's code** — the STOP is
 *       propagated, never masked.
 *
 * THE SAME-DIRECTORY RULE
 *   `$PACKAGE_DIR` must be the directory that holds the entry, the gate, the contract,
 *   the template and the verifier. The entry loads its inputs by exact file name from
 *   its OWN directory and the gate loads the contract and the entry from its OWN
 *   directory — so the verifier covers **the very entry that is executed**, not a copy.
 *   The consumer refuses to run when that is not the case; it never re-points anything.
 *
 * IT IS NOT
 *   An authorization, a plan, a state machine or a second source of truth. It runs the
 *   contract's commands and nothing else. The PLAN step is a **controlled stand-in**:
 *   the real `plan_driver` is out of scope here, and the consumer REFUSES to run
 *   without an explicit stand-in script, so no real PLAN can be produced by accident.
 *
 * USAGE
 *   node activation_ledger_consumer.mjs --contract <contract.json> --plan-standin <script.sh>
 *        [--r7 <r7.md>] [--dry-run]
 *
 * The variables come from the environment: CHECKOUT, NODE_BIN, ENV_BIN, SHA256SUM_BIN,
 * EVID, ENTRY_FILE, GATE_FILE, PACKAGE_CHECKER, PACKAGE_DIR, REVIEWED_LIST, SOURCE_ROOT,
 * CAND, PREP, NL011_VENDOR_ROOT.
 *
 * EXIT CODES
 *   0 the whole chain passed   1 a step failed or a guard stopped the chain
 *   2 usage error
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

export function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) args[key] = true;
    else { args[key] = next; index += 1; }
  }
  return args;
}

/** R7's `run_step`, extracted VERBATIM from the R7 document. R7 is never modified. */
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

/** The variables the contract's commands use; they must be present in the environment. */
export const REQUIRED_VARIABLES = Object.freeze([
  "CHECKOUT", "NODE_BIN", "ENV_BIN", "SHA256SUM_BIN", "EVID",
  "ENTRY_FILE", "GATE_FILE", "PACKAGE_CHECKER", "PACKAGE_DIR", "REVIEWED_LIST",
  "SOURCE_ROOT", "CAND", "PREP",
]);

/** The exact file names of this package's reviewed files. */
export const REVIEWED_NAMES = Object.freeze({
  entry: "source_check_entry.v3.mjs",
  gate: "n_branch_gate.v4.mjs",
  package_checker: "verify_activation_package.v1.mjs",
  contract: "V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2.json",
});

/** The plan command that must be replaced by the controlled stand-in. */
const PLAN_COMMAND = "plan_driver PLAN-BASE";

/**
 * Build the bash program that runs the contract's steps.
 *
 * The guard is evaluated **at run time** from the exit files, so the decision is made by
 * the ledger, not by the builder of this script.
 */
export function buildScript({ contract, runStepText, variables, standIn }) {
  const steps = contract.steps ?? [];
  const lines = [];
  lines.push("#!/usr/bin/env bash");
  lines.push(runStepText);
  lines.push("");
  lines.push("# The variables the contract's commands use — exported, not substituted.");
  for (const [name, value] of Object.entries(variables)) {
    lines.push(`export ${name}=${JSON.stringify(value)}`);
  }
  lines.push("");
  lines.push("# The round's own state. FAILED_RC is what this ledger hands back.");
  lines.push("FAILED_RC=0");
  lines.push("FAILED_STEP=''");
  lines.push("FAILED_GUARD=''");
  lines.push("guard_ok() {");
  lines.push("  local g");
  lines.push("  # This round's own state first: a step that already failed stops the chain,");
  lines.push("  # even if an old receipt of the same name is lying around with a 0 in it.");
  lines.push("  if [[ \"$FAILED_RC\" != \"0\" ]]; then return 1; fi");
  lines.push("  for g in \"$@\"; do");
  lines.push("    if [[ \"$(cat \"$EVID/steps/$g.exit\" 2>/dev/null || echo missing)\" != \"0\" ]]; then");
  lines.push("      echo \"the guard $g did not exit 0\"");
  lines.push("      FAILED_GUARD=\"$g\"");
  lines.push("      return 1");
  lines.push("    fi");
  lines.push("  done");
  lines.push("  return 0");
  lines.push("}");
  lines.push("record_failure() {");
  lines.push("  if [[ \"$FAILED_RC\" == \"0\" ]]; then FAILED_RC=\"$1\"; FAILED_STEP=\"$2\"; FAILED_GUARD=\"$2\"; fi");
  lines.push("}");
  lines.push("");
  for (const step of steps) {
    const id = step.id;
    const requires = step.guard?.requires ?? [];
    const command = step.command.includes(PLAN_COMMAND)
      ? step.command.replace(PLAN_COMMAND, `bash "$PLAN_STANDIN" PLAN-BASE`)
      : step.command;
    lines.push(`# ---- ${id}`);
    if (requires.length === 0) {
      lines.push(`run_step ${id} ${command.replace(/^run_step\s+[A-Za-z0-9.-]+\s+/u, "")}`);
      lines.push("rc=$?");
      lines.push(`if [[ "$rc" != "0" ]]; then record_failure "$rc" "${id}"; fi`);
    } else {
      lines.push(`if guard_ok ${requires.map((r) => `"${r}"`).join(" ")}; then`);
      lines.push(`  run_step ${id} ${command.replace(/^run_step\s+[A-Za-z0-9.-]+\s+/u, "")}`);
      lines.push("  rc=$?");
      lines.push(`  if [[ "$rc" != "0" ]]; then record_failure "$rc" "${id}"; fi`);
      lines.push("else");
      lines.push(`  echo "the guard $FAILED_GUARD did not exit 0: ${id} is not run"`);
      lines.push(`  record_failure 1 "${id}"`);
      lines.push("fi");
    }
    lines.push("");
  }
  lines.push("# The round's verdict: the FIRST failing step's code, never masked by an echo.");
  lines.push("if [[ \"$FAILED_RC\" != \"0\" ]]; then");
  lines.push("  echo \"ROUND STOPPED at $FAILED_STEP (exit $FAILED_RC)\"");
  lines.push("fi");
  lines.push("exit $FAILED_RC");
  lines.push("");
  return lines.join("\n");
}

export function run(argv, { spawn = spawnSync } = {}) {
  const args = parseArgs(argv);
  const known = ["contract", "r7", "plan-standin", "dry-run"];
  const unknown = Object.keys(args).filter((key) => !known.includes(key));
  if (unknown.length > 0) {
    console.error(`usage: activation_ledger_consumer.mjs --contract <contract.json> --plan-standin <script.sh> [--r7 <r7.md>] [--dry-run]`);
    console.error(`unknown argument(s): ${unknown.join(",")}`);
    return 2;
  }
  if (typeof args.contract !== "string" || typeof args["plan-standin"] !== "string") {
    console.error("usage: activation_ledger_consumer.mjs --contract <contract.json> --plan-standin <script.sh> [--r7 <r7.md>] [--dry-run]");
    console.error("--contract and --plan-standin are MANDATORY: without a stand-in the consumer refuses to run, so no real PLAN can happen by accident");
    return 2;
  }
  const contractPath = resolve(args.contract);
  if (!existsSync(contractPath) || !statSync(contractPath).isFile()) {
    console.error(`CONTRACT_MISSING:${contractPath}`);
    return 2;
  }
  const contract = JSON.parse(readFileSync(contractPath, "utf8"));
  const steps = contract.steps ?? [];
  if (steps.length === 0) { console.error("CONTRACT_HAS_NO_STEPS"); return 2; }
  // One source of commands: the contract's steps. There is no second copy anywhere.
  if (contract.commands !== undefined) {
    console.error("CONTRACT_HAS_A_SECOND_COMMAND_COPY: the steps[] are the single source; remove commands[]");
    return 2;
  }
  for (const step of steps) {
    if (typeof step.command !== "string" || step.command.length === 0) {
      console.error(`STEP_WITHOUT_COMMAND:${step.id}`);
      return 2;
    }
    if (!step.command.startsWith("run_step ")) {
      console.error(`STEP_COMMAND_NOT_A_RUN_STEP:${step.id}`);
      return 2;
    }
  }

  const r7Path = resolve(typeof args.r7 === "string" ? args.r7 : join(HERE, "../../execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md"));
  if (!existsSync(r7Path) || !statSync(r7Path).isFile()) {
    console.error(`R7_DOCUMENT_MISSING:${r7Path}`);
    return 2;
  }
  const standIn = resolve(args["plan-standin"]);
  if (!existsSync(standIn) || !statSync(standIn).isFile()) {
    console.error(`PLAN_STANDIN_MISSING:${standIn}`);
    return 2;
  }

  // The variables come from the environment; the consumer does not invent them.
  const variables = {};
  for (const name of REQUIRED_VARIABLES) {
    const value = process.env[name];
    if (typeof value !== "string" || value.length === 0) {
      console.error(`VARIABLE_NOT_DECLARED:${name}`);
      return 2;
    }
    variables[name] = value;
  }
  variables.PLAN_STANDIN = standIn;

  // The same-directory rule: the package dir must be where the entry and the gate live,
  // so the verifier covers the entry that is actually executed.
  const packageDir = resolve(variables.PACKAGE_DIR);
  const entryDir = dirname(resolve(variables.ENTRY_FILE));
  const gateDir = dirname(resolve(variables.GATE_FILE));
  if (packageDir !== entryDir || packageDir !== gateDir) {
    console.error(`SAME_DIRECTORY_RULE_VIOLATED:package=${packageDir} entry=${entryDir} gate=${gateDir}`);
    return 2;
  }
  // …and they must be the REVIEWED files of this package, by their exact names. Same
  // directory alone does not make a file the reviewed one.
  for (const [label, path, expectedName] of [
    ["ENTRY_FILE", variables.ENTRY_FILE, REVIEWED_NAMES.entry],
    ["GATE_FILE", variables.GATE_FILE, REVIEWED_NAMES.gate],
    ["PACKAGE_CHECKER", variables.PACKAGE_CHECKER, REVIEWED_NAMES.package_checker],
  ]) {
    if (basename(resolve(path)) !== expectedName) {
      console.error(`REVIEWED_FILE_NAME_VIOLATED:${label}:${basename(resolve(path))}!=${expectedName}`);
      return 2;
    }
    if (dirname(resolve(path)) !== packageDir) {
      console.error(`REVIEWED_FILE_LOCATION_VIOLATED:${label}:${dirname(resolve(path))}!=${packageDir}`);
      return 2;
    }
  }
  if (basename(contractPath) !== REVIEWED_NAMES.contract) {
    console.error(`REVIEWED_FILE_NAME_VIOLATED:CONTRACT:${basename(contractPath)}!=${REVIEWED_NAMES.contract}`);
    return 2;
  }
  if (!isAbsolute(variables.EVID)) { console.error("EVID must be an ABSOLUTE path"); return 2; }
  const stepsDir = join(variables.EVID, "steps");
  if (!existsSync(stepsDir)) {
    console.error(`EVID_STEPS_MISSING:${stepsDir}`);
    return 2;
  }
  // R7's rule: the evidence root of this round must be NEW and EMPTY. A leftover
  // `.exit` from an older round would let a guard read a stale 0 and carry on.
  const leftovers = readdirSync(stepsDir);
  if (leftovers.length > 0) {
    console.error(`EVID_STEPS_NOT_EMPTY:${stepsDir}:${leftovers.slice(0, 5).join(",")}`);
    return 2;
  }

  const script = buildScript({
    contract,
    runStepText: extractRunStep(readFileSync(r7Path, "utf8")),
    variables,
    standIn,
  });
  const scriptPath = join(variables.EVID, "activation-consumer.sh");
  writeFileSync(scriptPath, script);
  if (args["dry-run"] === true) {
    console.log(script);
    return 0;
  }
  const result = spawn("bash", [scriptPath], { encoding: "utf8" });
  if (typeof result.stdout === "string" && result.stdout.length > 0) process.stdout.write(result.stdout);
  if (typeof result.stderr === "string" && result.stderr.length > 0) process.stderr.write(result.stderr);
  const code = typeof result.status === "number" ? result.status : 1;
  console.log(JSON.stringify({
    consumer: "nl011-activation-ledger-consumer",
    version: 1,
    contract: contractPath,
    contract_sha256: sha256(readFileSync(contractPath)),
    r7_document: r7Path,
    evid: variables.EVID,
    plan_standin: standIn,
    ledger_exit: code,
  }));
  return code;
}

const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  process.exit(run(process.argv.slice(2)));
}
