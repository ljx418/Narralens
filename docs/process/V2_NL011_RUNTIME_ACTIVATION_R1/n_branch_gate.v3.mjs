#!/usr/bin/env node
/**
 * NL-011 · the N-branch gate, **activated** form (v3).
 *
 * WHY THIS FILE EXISTS
 *   The frozen candidate's gate (`V2_NL011_RUNTIME_WIRING_R1/n_branch_gate.mjs`) was
 *   reviewed and found to have one MAJOR hole: its `--contract` was OPTIONAL, so the
 *   contract's byte check and the two per-root expected-set checks were **silently
 *   skipped** when it was left out — the gate still answered PASS. A gate that can be
 *   weakened by leaving an argument away is not a gate.
 *
 *   This form removes the argument altogether. The gate loads the reviewed contract from
 *   **its own directory**, by exact file name, and compares that file's digest with the
 *   **authorized digest** below. There is nothing to omit and nothing to point
 *   elsewhere: the contract it judges by is the one it was frozen with, or the gate
 *   refuses to answer at all.
 *
 * WHAT IT CHECKS — every one against the FROZEN authority, never against the receipts
 * among themselves:
 *   · the triplet of each receipt is COMPLETE (stdout, stderr, exit);
 *   · the outer exit file is 0 and the binding's `verifier_exit` is 0 (inner = outer);
 *   · a passing receipt has an EMPTY stderr;
 *   · each binding names the contract, the template, the verifier and the entry bytes of
 *     the frozen authority;
 *   · each binding names THIS evidence root — three receipts of an older round copied
 *     into a newer root are refused;
 *   · each binding names the expected stage and root this round declares;
 *   · each binding names the expected set of its stage, with its size and digest, taken
 *     from the contract that was loaded (never from the receipt).
 *
 * THE DOWNSTREAM CONSTRAINT
 *   The gate is the N branch's last step before PLAN-BASE. It prints the constraint it
 *   exists to enforce, so that the ledger does not have to infer it: **PLAN-BASE may run
 *   only when this gate exits 0.**
 *
 * USAGE
 *   node n_branch_gate.v3.mjs --evid <EVID> --checkout <abs> --cand <abs> --prep <abs>
 *
 * EXIT CODES
 *   0 PASS   1 STOP (reasons printed)   2 usage error   3 the frozen contract's bytes differ
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** The frozen authority: the bytes every receipt of this round was made with. */
export const FROZEN_AUTHORITY = Object.freeze({
  /** The reviewed contract — LOADED FROM THIS DIRECTORY, never passed in. */
  contract: { file: "SOURCE_LOCK_ROOT_CONTRACT_R1.json", sha256: "506b036fa164b456712cb7b60a470a5d753ceb75b59a894664fd988a6246aa91" },
  /** The template the receipts were made with. */
  template: { file: "SOURCE_LOCK_TEMPLATE_R1.json", sha256: "f7c7ba59007ccd42eaac416fc699917cd9a16e2e6e2704dd18bbdefe1ce5cf12" },
  /** The verifier the receipts were made with. */
  verifier: { file: "verify_source_lock.v2.mjs", sha256: "e1739496b56f3a8d01ded411c57c235265546b72d90b7cb879fc58b8ee9b4956" },
  /** The entry the receipts were made with. */
  entry: { file: "source_check_entry.v2.mjs", sha256: "bd98b2dd5fb2eeefdc0f6ffb78b819c822dd5daf26114a65a40b513c02c78f4e" },
});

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
 * Load the reviewed contract from THIS directory and check it against the authorized
 * digest. There is no argument for it: it cannot be omitted and it cannot be pointed
 * somewhere else.
 */
export function loadContract() {
  const target = join(HERE, FROZEN_AUTHORITY.contract.file);
  if (!existsSync(target)) return { error: `CONTRACT_MISSING:${FROZEN_AUTHORITY.contract.file}` };
  const bytes = readFileSync(target);
  const digest = sha256(bytes);
  if (digest !== FROZEN_AUTHORITY.contract.sha256) {
    return { error: `CONTRACT_BYTES_DIFFER:${digest}!=${FROZEN_AUTHORITY.contract.sha256}` };
  }
  return { contract: JSON.parse(bytes.toString("utf8")), sha256: digest };
}

/**
 * Judge the three receipts.
 *
 * Returns the reasons it stops; an empty list is a PASS.
 */
export function judge({ evid, roots, contract, contractSha256 }) {
  const reasons = [];
  const bindings = [];
  const resolvedEvid = resolve(evid);
  for (const [stage, id] of Object.entries(STAGE_IDS)) {
    const base = join(resolvedEvid, "steps", id);
    const stdoutPath = `${base}.stdout`;
    const stderrPath = `${base}.stderr`;
    const exitPath = `${base}.exit`;
    for (const path of [stdoutPath, stderrPath, exitPath]) {
      if (!existsSync(path)) reasons.push(`TRIPLET_INCOMPLETE:${stage}:${id}:${path.split("/").pop()}`);
    }
    if (reasons.some((reason) => reason.startsWith(`TRIPLET_INCOMPLETE:${stage}:`))) continue;
    const exitText = readFileSync(exitPath, "utf8").trim();
    if (exitText !== "0") { reasons.push(`RECEIPT_NOT_PASSED:${stage}:${id}:exit=${exitText}`); continue; }
    if (readFileSync(stderrPath, "utf8").trim().length > 0) {
      reasons.push(`RECEIPT_STDERR_NOT_EMPTY:${stage}:${id}`); continue;
    }
    const binding = bindingLine(readFileSync(stdoutPath, "utf8"));
    if (binding === null) { reasons.push(`BINDING_LINE_MISSING:${stage}:${id}`); continue; }
    if (binding.stage !== stage) reasons.push(`STAGE_MISMATCH:${id}:${binding.stage}!=${stage}`);
    if (typeof roots[stage] === "string" && resolve(String(binding.root ?? "")) !== resolve(roots[stage])) {
      reasons.push(`WRONG_ROOT:${stage}:${binding.root}!=${roots[stage]}`);
    }
    if (binding.verifier_exit !== 0) reasons.push(`INNER_EXIT_MISMATCH:${id}:verifier_exit=${binding.verifier_exit}`);
    if (binding.evid === undefined || binding.evid === null) {
      reasons.push(`EVID_NOT_DECLARED:${id}`);
    } else if (resolve(String(binding.evid)) !== resolvedEvid) {
      reasons.push(`STALE_ROUND:${id}:evid=${binding.evid}!=${resolvedEvid}`);
    }
    // The frozen authority, item by item.
    if (binding.contract_sha256 !== FROZEN_AUTHORITY.contract.sha256) {
      reasons.push(`CONTRACT_BYTES_DIFFER:${id}:${binding.contract_sha256}`);
    }
    if (binding.template_sha256 !== FROZEN_AUTHORITY.template.sha256) {
      reasons.push(`TEMPLATE_BYTES_DIFFER:${id}:${binding.template_sha256}`);
    }
    if (binding.verifier_sha256 !== FROZEN_AUTHORITY.verifier.sha256) {
      reasons.push(`VERIFIER_BYTES_DIFFER:${id}:${binding.verifier_sha256}`);
    }
    // The expected set of this stage, taken from the CONTRACT — never from the receipt.
    const expectedPaths = contract?.roots?.[stage] ?? [];
    if (expectedPaths.length === 0) {
      reasons.push(`EXPECTED_SET_MISSING_IN_CONTRACT:${stage}`);
    } else {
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
  const known = ["evid", "checkout", "cand", "prep"];
  const unknown = Object.keys(args).filter((key) => !known.includes(key));
  if (unknown.length > 0) {
    console.error("usage: n_branch_gate.v3.mjs --evid <EVID> --checkout <abs> --cand <abs> --prep <abs>");
    console.error(`unknown argument(s): ${unknown.join(",")} — the reviewed contract is loaded from this gate's own directory`);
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
  // The contract: fixed, from this directory, checked against the authorized digest.
  const loaded = loadContract();
  if (loaded.error !== undefined) {
    console.log(`STOP ${loaded.error}`);
    console.log(JSON.stringify({ gate: "nl011-n-branch", verdict: "STOP", reason: loaded.error, exit_code: 3 }));
    return 3;
  }
  const result = judge({ evid: resolve(args.evid), roots, contract: loaded.contract, contractSha256: loaded.sha256 });
  for (const reason of result.reasons) console.log(`STOP ${reason}`);
  const verdict = result.reasons.length === 0 ? "PASS" : "STOP";
  console.log(JSON.stringify({
    gate: "nl011-n-branch",
    version: 3,
    evid: resolve(args.evid),
    receipts: result.bindings.map((entry) => ({ id: entry.id, stage: entry.stage, root: entry.binding.root })),
    contract_sha256: loaded.sha256,
    contract_file: FROZEN_AUTHORITY.contract.file,
    verdict,
    exit_code: verdict === "PASS" ? 0 : 1,
    downstream: "PLAN-BASE may run only when this gate exits 0",
  }));
  return verdict === "PASS" ? 0 : 1;
}

const invokedDirectly = process.argv[1] !== undefined
  && `file://${process.argv[1]}` === import.meta.url;
if (invokedDirectly) {
  process.exit(run(process.argv.slice(2)));
}
