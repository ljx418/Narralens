#!/usr/bin/env node
/**
 * NL-011 · the N-branch consumer of the three source-verification receipts.
 *
 * WHAT IT IS
 *   The source check runs three times (SRC-00 checkout, SRC-01 CAND, SRC-02 PREP) and
 *   each run leaves a triplet in the ledger. The **N branch** of the A-2 ledger reads
 *   those three results before the round proceeds to PLAN-BASE — and until there was a
 *   checker, that consumption was a rule written on paper.
 *
 *   This is that checker. It is READ ONLY and it is NOT a second state machine and NOT
 *   an authorization mechanism: it invents no gate and grants nothing. It says whether
 *   the three receipts are one round's worth of evidence, and the ledger decides.
 *
 * WHAT IT CHECKS — every one of them against the FROZEN authority, not against each other:
 *   · the triplet of each receipt is COMPLETE (stdout, stderr and exit all present);
 *   · each exit file is 0, and the binding's own `verifier_exit` is 0 — the inner and the
 *     outer exit code must agree;
 *   · each binding names the contract, the template and the verifier bytes of the
 *     FROZEN authority (not merely the same as the other two);
 *   · each binding names THIS evidence root, so three receipts copied out of an older
 *     round into a new root are refused (STALE_ROUND);
 *   · each binding names the expected set of its stage, with the expected size and
 *     digest, so a receipt made for a different scope is refused;
 *   · the stage and the root are the ones this round declares;
 *   · a passing receipt has an EMPTY stderr — a receipt that wrote to stderr and still
 *     exited 0 is not evidence of a clean run.
 *
 * USAGE
 *   node n_branch_gate.mjs --evid <EVID> --checkout <abs> --cand <abs> --prep <abs>
 *                          [--contract <contract.json>]
 *
 * EXIT CODES
 *   0 PASS (and the gate's own exit code agrees with its verdict)   1 STOP   2 usage error
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { FROZEN_INPUTS } from "./source_check_entry.v2.mjs";

const STAGE_IDS = Object.freeze({ checkout: "SRC-00", cand: "SRC-01", prep: "SRC-02" });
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

/** The binding line the entry prints: the last JSON line that names the entry. */
export function bindingLine(stdout) {
  const lines = stdout.split("\n").filter((line) => line.trim().startsWith("{"));
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      const parsed = JSON.parse(lines[index]);
      if (parsed && parsed.entry === "nl011-source-check") return parsed;
    } catch { /* not the binding line */ }
  }
  return null;
}

/** The digest of an expected set, the way the entry prints it. */
export function expectedSetDigest(paths) {
  return sha256([...paths].sort().join("\n"));
}

/**
 * Judge the three receipts.
 *
 * Returns the reasons it stops; an empty list is a PASS.
 */
export function judge({ evid, roots, contractSha256, contract }) {
  const reasons = [];
  const bindings = [];
  const resolvedEvid = resolve(evid);
  for (const [stage, id] of Object.entries(STAGE_IDS)) {
    const base = join(resolvedEvid, "steps", id);
    const stdoutPath = `${base}.stdout`;
    const stderrPath = `${base}.stderr`;
    const exitPath = `${base}.exit`;
    // The triplet must be COMPLETE: a receipt with a missing stderr is not a receipt.
    for (const path of [stdoutPath, stderrPath, exitPath]) {
      if (!existsSync(path)) { reasons.push(`TRIPLET_INCOMPLETE:${stage}:${id}:${path.split("/").pop()}`); }
    }
    if (reasons.some((reason) => reason.startsWith(`TRIPLET_INCOMPLETE:${stage}:`))) continue;
    const exitText = readFileSync(exitPath, "utf8").trim();
    if (exitText !== "0") { reasons.push(`RECEIPT_NOT_PASSED:${stage}:${id}:exit=${exitText}`); continue; }
    const stderrText = readFileSync(stderrPath, "utf8");
    if (stderrText.trim().length > 0) { reasons.push(`RECEIPT_STDERR_NOT_EMPTY:${stage}:${id}`); continue; }
    const binding = bindingLine(readFileSync(stdoutPath, "utf8"));
    if (binding === null) { reasons.push(`BINDING_LINE_MISSING:${stage}:${id}`); continue; }
    // The stage and the root are the ones this round declares.
    if (binding.stage !== stage) reasons.push(`STAGE_MISMATCH:${id}:${binding.stage}!=${stage}`);
    if (typeof roots[stage] === "string" && resolve(String(binding.root ?? "")) !== resolve(roots[stage])) {
      reasons.push(`WRONG_ROOT:${stage}:${binding.root}!=${roots[stage]}`);
    }
    // The inner exit code must agree with the outer one.
    if (binding.verifier_exit !== 0) reasons.push(`INNER_EXIT_MISMATCH:${id}:verifier_exit=${binding.verifier_exit}`);
    // The receipt must belong to THIS evidence root: three receipts of an older round
    // copied into a new root are refused.
    if (binding.evid === undefined || binding.evid === null) {
      reasons.push(`EVID_NOT_DECLARED:${id}`);
    } else if (resolve(String(binding.evid)) !== resolvedEvid) {
      reasons.push(`STALE_ROUND:${id}:evid=${binding.evid}!=${resolvedEvid}`);
    }
    // The frozen authority, item by item.
    if (contractSha256 !== undefined && binding.contract_sha256 !== contractSha256) {
      reasons.push(`CONTRACT_BYTES_DIFFER:${id}:${binding.contract_sha256}!=${contractSha256}`);
    }
    if (binding.template_sha256 !== FROZEN_INPUTS["SOURCE_LOCK_TEMPLATE_R1.json"]) {
      reasons.push(`TEMPLATE_BYTES_DIFFER:${id}:${binding.template_sha256}`);
    }
    if (binding.verifier_sha256 !== FROZEN_INPUTS["verify_source_lock.v2.mjs"]) {
      reasons.push(`VERIFIER_BYTES_DIFFER:${id}:${binding.verifier_sha256}`);
    }
    // The expected set of this stage, with its size and digest.
    if (contract !== undefined) {
      const expectedPaths = contract.roots?.[stage] ?? [];
      if (binding.expected_set_size !== expectedPaths.length) {
        reasons.push(`EXPECTED_SET_SIZE_MISMATCH:${id}:${binding.expected_set_size}!=${expectedPaths.length}`);
      }
      if (binding.expected_set_sha256 !== expectedSetDigest(expectedPaths)) {
        reasons.push(`EXPECTED_SET_DIGEST_MISMATCH:${id}`);
      }
    }
    bindings.push({ stage, id, binding });
  }
  return { reasons, bindings };
}

export function run(argv) {
  const args = parseArgs(argv);
  const known = ["evid", "checkout", "cand", "prep", "contract"];
  const unknown = Object.keys(args).filter((key) => !known.includes(key));
  if (unknown.length > 0) {
    console.error("usage: n_branch_gate.mjs --evid <EVID> --checkout <abs> --cand <abs> --prep <abs> [--contract <file>]");
    console.error(`unknown argument(s): ${unknown.join(",")}`);
    return 2;
  }
  if (typeof args.evid !== "string" || !isAbsolute(args.evid)) {
    console.error("--evid must be an ABSOLUTE path");
    return 2;
  }
  const roots = { checkout: args.checkout, cand: args.cand, prep: args.prep };
  for (const [stage, value] of Object.entries(roots)) {
    if (typeof value !== "string" || !isAbsolute(value)) {
      console.error(`--${stage} must be an ABSOLUTE path`);
      return 2;
    }
  }
  let contract = undefined;
  let contractSha256 = undefined;
  if (typeof args.contract === "string") {
    const bytes = readFileSync(resolve(args.contract));
    contract = JSON.parse(bytes.toString("utf8"));
    contractSha256 = sha256(bytes);
  }
  const result = judge({ evid: resolve(args.evid), roots, contractSha256, contract });
  for (const reason of result.reasons) console.log(`STOP ${reason}`);
  const verdict = result.reasons.length === 0 ? "PASS" : "STOP";
  console.log(JSON.stringify({
    gate: "nl011-n-branch",
    evid: resolve(args.evid),
    receipts: result.bindings.map((entry) => ({ id: entry.id, stage: entry.stage, root: entry.binding.root })),
    contract_sha256: contractSha256 ?? null,
    verdict,
    exit_code: verdict === "PASS" ? 0 : 1,
  }));
  // The gate's own exit code agrees with its verdict: 0 ⇔ PASS, 1 ⇔ STOP.
  return verdict === "PASS" ? 0 : 1;
}

const invokedDirectly = process.argv[1] !== undefined
  && `file://${process.argv[1]}` === import.meta.url;
if (invokedDirectly) {
  process.exit(run(process.argv.slice(2)));
}
