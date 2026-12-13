#!/usr/bin/env node
/**
 * NL-011 · the source-check entry, **per root** (v2).
 *
 * It is the successor of `V2_NL011_EXECUTION_ENTRY_R1/source_check_entry.mjs`, and it
 * exists for ONE reason: the three roots carry DIFFERENT content, so one list bound to
 * all three reports rows the smaller roots were never supposed to carry. This entry
 * therefore asks the contract which set applies to the stage it is checking, and the
 * verifier judges that root against THAT set.
 *
 * It keeps everything that made the first entry trustworthy:
 *   · the template binding is MANDATORY (a missing or swallowed value is a usage error,
 *     never a silent pass);
 *   · the frozen bytes of the contract, the template and the verifier are checked BEFORE
 *     anything is loaded or executed;
 *   · the inputs are resolved by exact file names inside this entry's own directory;
 *   · the stage root must exist;
 *   · it starts no Host, renders nothing, writes no database and executes nothing of the
 *     contract — it runs the verifier and reports its exit code.
 *
 * Usage:
 *   node source_check_entry.v2.mjs --stage <checkout|cand|prep> --root <absolute path>
 *
 * Exit codes:
 *   0 the stage passed   1 the verifier refused the root
 *   2 usage error        3 frozen bytes differ   4 an input is missing   5 the root is missing
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

/** MAIN's frozen bytes: the three inputs, by their exact names in this directory. */
export const FROZEN_INPUTS = Object.freeze({
  "SOURCE_LOCK_ROOT_CONTRACT_R1.json": "506b036fa164b456712cb7b60a470a5d753ceb75b59a894664fd988a6246aa91",
  "SOURCE_LOCK_TEMPLATE_R1.json": "f7c7ba59007ccd42eaac416fc699917cd9a16e2e6e2704dd18bbdefe1ce5cf12",
  "verify_source_lock.v2.mjs": "e1739496b56f3a8d01ded411c57c235265546b72d90b7cb879fc58b8ee9b4956",
});

export const STAGES = Object.freeze(["checkout", "cand", "prep"]);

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

/** An input is resolved by its exact name inside this entry's own directory. */
function resolveInput(name) {
  if (name.includes("/") || name.includes("\\") || name === "." || name === "..") return null;
  const target = resolve(HERE, name);
  const inside = relative(resolve(HERE), target);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) return null;
  return target;
}

export function run(argv, { spawn = spawnSync } = {}) {
  const args = parseArgs(argv);
  const unknown = Object.keys(args).filter((key) => key !== "stage" && key !== "root");
  if (unknown.length > 0) {
    console.error(`usage: source_check_entry.v2.mjs --stage <${STAGES.join("|")}> --root <absolute path>`);
    console.error(`unknown argument(s): ${unknown.join(",")} — the contract and the template are fixed inside this entry's own directory`);
    return 2;
  }
  const stage = args.stage;
  const root = args.root;
  if (typeof stage !== "string" || !STAGES.includes(stage)) {
    console.error(`usage: source_check_entry.v2.mjs --stage <${STAGES.join("|")}> --root <absolute path>`);
    return 2;
  }
  if (typeof root !== "string" || root.length === 0 || !isAbsolute(root)) {
    console.error("the stage root must be given as an ABSOLUTE path");
    return 2;
  }

  // (1) The frozen bytes, BEFORE anything is loaded.
  const resolved = {};
  for (const [name, expected] of Object.entries(FROZEN_INPUTS)) {
    const target = resolveInput(name);
    if (target === null) { console.error(`FROZEN_INPUT_PATH_INVALID:${name}`); return 3; }
    if (!existsSync(target) || !statSync(target).isFile()) { console.error(`FROZEN_INPUT_MISSING:${name}`); return 4; }
    const digest = sha256(readFileSync(target));
    if (digest !== expected) { console.error(`FROZEN_INPUT_SHA_MISMATCH:${name}:${digest}!=${expected}`); return 3; }
    resolved[name] = target;
  }

  // (2) The stage root must exist.
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    console.error(`STAGE_ROOT_MISSING:${stage}:${root}`);
    return 5;
  }

  // (3) The verifier judges THIS root against THIS root's expected set.
  const result = spawn(process.execPath, [
    resolved["verify_source_lock.v2.mjs"],
    "--manifest", resolved["SOURCE_LOCK_ROOT_CONTRACT_R1.json"],
    "--template", resolved["SOURCE_LOCK_TEMPLATE_R1.json"],
    "--root", root,
    "--root-name", stage,
  ], { encoding: "utf8" });
  if (result.error) { console.error(`VERIFIER_SPAWN_FAILED:${String(result.error)}`); return 4; }
  if (typeof result.stdout === "string" && result.stdout.length > 0) process.stdout.write(result.stdout);
  if (typeof result.stderr === "string" && result.stderr.length > 0) process.stderr.write(result.stderr);
  const code = typeof result.status === "number" ? result.status : 4;

  const contract = JSON.parse(readFileSync(resolved["SOURCE_LOCK_ROOT_CONTRACT_R1.json"], "utf8"));
  const expectedSet = contract.roots?.[stage] ?? [];
  // The evidence root this receipt belongs to. The ledger knows it; the entry is told
  // through the environment the ledger runs in. It is part of the binding, because a
  // receipt copied out of an older round into a newer evidence root must be refused.
  const evid = process.env.NL011_EVIDENCE_DIR ?? process.env.EVID ?? null;
  console.log(JSON.stringify({
    entry: "nl011-source-check",
    version: 2,
    stage,
    root,
    evid,
    contract_sha256: FROZEN_INPUTS["SOURCE_LOCK_ROOT_CONTRACT_R1.json"],
    template_sha256: FROZEN_INPUTS["SOURCE_LOCK_TEMPLATE_R1.json"],
    verifier_sha256: FROZEN_INPUTS["verify_source_lock.v2.mjs"],
    expected_set_size: expectedSet.length,
    expected_set_sha256: sha256(expectedSet.join("\n")),
    verifier_exit: code,
  }));
  return code;
}

const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  process.exit(run(process.argv.slice(2)));
}
