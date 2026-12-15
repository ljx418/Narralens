#!/usr/bin/env node
/**
 * NL-011 · the N-branch gate, **activated** form, **single tree** (v4).
 *
 * LINEAGE
 *   v3 (`docs/process/V2_NL011_RUNTIME_ACTIVATION_R1/n_branch_gate.v3.mjs`) is reused
 *   behaviour-for-behaviour: it loads the reviewed contract from its OWN directory by
 *   exact file name, refuses `--contract` (there is nothing to omit and nothing to point
 *   elsewhere), judges the three receipts against the FROZEN authority and prints the
 *   downstream constraint. All of that is kept unchanged.
 *
 * WHAT v4 ADDS — the F-3 hole, closed
 *   v3 carried `FROZEN_AUTHORITY.entry.sha256` and **never used it**: the entry's own
 *   bytes were bound by nothing. The entry cannot bind itself, and nothing else checked
 *   it, so a rewritten entry still produced a "passing" receipt.
 *
 *   v4 closes it from two directions, both of them outside the entry:
 *     (a) PRE-ANSWER, THE FILE: before this gate answers anything, it reads the entry
 *         file in its own directory and compares its bytes with the authorized digest.
 *         A replaced entry ⇒ the gate **refuses to answer** (exit 3), exactly as it does
 *         for a replaced contract.
 *     (b) AT RUNTIME, THE RUNNING ENTRY: every binding line now carries the digest of
 *         the entry that produced it (`entry_sha256`). The gate compares that with the
 *         authorized digest, so a receipt made by a different entry is refused even if
 *         the file has been put back.
 *
 * WHAT IT CHECKS — every one against the FROZEN authority, never against the receipts
 *   among themselves:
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
 *   node n_branch_gate.v4.mjs --evid <EVID> --checkout <abs> --cand <abs> --prep <abs>
 *
 * EXIT CODES
 *   0 PASS   1 STOP (reasons printed)   2 usage error   3 the frozen bytes differ
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** The frozen authority: the bytes every receipt of this round was made with. */
export const FROZEN_AUTHORITY = Object.freeze({
  /** The reviewed contract — LOADED FROM THIS DIRECTORY, never passed in. */
  contract: { file: "SOURCE_LOCK_ROOT_CONTRACT_R2.json", sha256: "22b8144f73d51e9acf105576184d38c9cdb11689ba0590370e08af6176df9f18" },
  /** The template the receipts were made with. */
  template: { file: "SOURCE_LOCK_TEMPLATE_R2.json", sha256: "44f8f7345964c6e4fdbb5f3df3bb8c4e15ffe7c6e5a16b8af7c336343c72c411" },
  /** The verifier the receipts were made with. */
  verifier: { file: "verify_source_lock.v2.mjs", sha256: "e1739496b56f3a8d01ded411c57c235265546b72d90b7cb879fc58b8ee9b4956" },
  /** The entry the receipts were made with. NOW ENFORCED (v3 carried it as dead code). */
  entry: { file: "source_check_entry.v3.mjs", sha256: "6e9d8e9de91d64021bb22fe6c4769a2b09f024077d0314b6d2bb6b641bc79d00" },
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
 * F-3, direction (a): the ENTRY FILE this gate sits beside must be the authorized one.
 *
 * A replaced entry means the receipts may have been made by code nobody reviewed, so the
 * gate refuses to answer — the same way it refuses a replaced contract.
 */
export function verifyEntryBytes() {
  const target = join(HERE, FROZEN_AUTHORITY.entry.file);
  if (!existsSync(target)) return { error: `ENTRY_MISSING:${FROZEN_AUTHORITY.entry.file}` };
  const digest = sha256(readFileSync(target));
  if (digest !== FROZEN_AUTHORITY.entry.sha256) {
    return { error: `ENTRY_BYTES_DIFFER:${digest}!=${FROZEN_AUTHORITY.entry.sha256}` };
  }
  return { sha256: digest };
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
    // F-3, direction (b): the RUNNING entry that produced this receipt.
    if (binding.entry_sha256 === undefined || binding.entry_sha256 === null) {
      reasons.push(`ENTRY_DIGEST_NOT_DECLARED:${id}`);
    } else if (binding.entry_sha256 !== FROZEN_AUTHORITY.entry.sha256) {
      reasons.push(`ENTRY_BYTES_DIFFER:${id}:${binding.entry_sha256}`);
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
    console.error("usage: n_branch_gate.v4.mjs --evid <EVID> --checkout <abs> --cand <abs> --prep <abs>");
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
    console.log(JSON.stringify({ gate: "nl011-n-branch", version: 4, verdict: "STOP", reason: loaded.error, exit_code: 3 }));
    return 3;
  }
  // F-3: the entry file beside this gate must be the authorized one.
  const entry = verifyEntryBytes();
  if (entry.error !== undefined) {
    console.log(`STOP ${entry.error}`);
    console.log(JSON.stringify({ gate: "nl011-n-branch", version: 4, verdict: "STOP", reason: entry.error, exit_code: 3 }));
    return 3;
  }
  const result = judge({ evid: resolve(args.evid), roots, contract: loaded.contract, contractSha256: loaded.sha256 });
  for (const reason of result.reasons) console.log(`STOP ${reason}`);
  const verdict = result.reasons.length === 0 ? "PASS" : "STOP";
  console.log(JSON.stringify({
    gate: "nl011-n-branch",
    version: 4,
    evid: resolve(args.evid),
    receipts: result.bindings.map((entry_) => ({ id: entry_.id, stage: entry_.stage, root: entry_.binding.root })),
    contract_sha256: loaded.sha256,
    contract_file: FROZEN_AUTHORITY.contract.file,
    entry_sha256: entry.sha256,
    entry_file: FROZEN_AUTHORITY.entry.file,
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
