#!/usr/bin/env node
/**
 * NL-011 · the PRE-EXECUTION package check (v1).
 *
 * WHY THIS FILE EXISTS — F-3, the part that cannot live inside the entry
 *   The entry's own bytes were bound by nothing: `SRC-00-pre` only ran `sha256sum` on
 *   it and its output was never compared, and the contract's `entry.sha256` was never
 *   read by any assertion. A rewritten entry therefore still produced a "passing"
 *   receipt (activation independent review R1, finding F-3).
 *
 *   A file cannot honestly certify itself, so the check lives OUTSIDE the thing it
 *   checks: this tool compares the ACTUAL files of a package against a **pre-placed
 *   reviewed digest list** that it does not own and does not compute. The list is
 *   supplied by the reviewer (MAIN's freeze manifest, or a stand-in during offline
 *   verification). If the entry file on disk is not the reviewed one, this tool says so
 *   and refuses — the replacement is rejected before a single step runs.
 *
 * WHAT IT DOES
 *   · reads the reviewed digest list (a JSON map of path → SHA-256);
 *   · re-computes the SHA-256 of every listed file that exists under the package root;
 *   · reports, per item, whether the bytes match;
 *   · refuses on ANY mismatch, on a missing file, and on a list it cannot read.
 *
 * WHAT IT IS NOT
 *   Not a freeze, not an authorization, not a second source of truth. It does not
 *   decide which digests are correct — it only compares the bytes on disk with the
 *   digests somebody else reviewed and put there.
 *
 * USAGE
 *   node verify_activation_package.v1.mjs --manifest <reviewed.json> [--package-dir <dir>]
 *
 * EXIT CODES
 *   0 every listed file matches   1 at least one mismatch   2 usage error
 *   3 the reviewed list is missing/unreadable/malformed   4 a listed file is missing
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const HEX64 = /^[0-9a-f]{64}$/;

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

/** The reviewed list: `files` or `sha256`, both a flat map of path → SHA-256. */
export function readReviewedList(manifestPath) {
  if (!existsSync(manifestPath) || !statSync(manifestPath).isFile()) {
    return { error: `REVIEWED_LIST_MISSING:${manifestPath}` };
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    return { error: `REVIEWED_LIST_MALFORMED:${String(error)}` };
  }
  const map = parsed?.files ?? parsed?.sha256;
  if (!map || typeof map !== "object" || Array.isArray(map)) {
    return { error: "REVIEWED_LIST_MALFORMED:no files/sha256 map" };
  }
  const entries = Object.entries(map);
  if (entries.length === 0) return { error: "REVIEWED_LIST_EMPTY" };
  for (const [path, digest] of entries) {
    if (typeof path !== "string" || path.length === 0) return { error: `REVIEWED_LIST_MALFORMED:bad path ${String(path)}` };
    if (typeof digest !== "string" || !HEX64.test(digest)) {
      return { error: `REVIEWED_LIST_MALFORMED:bad digest for ${path}` };
    }
  }
  return { entries };
}

export function run(argv) {
  const args = parseArgs(argv);
  const unknown = Object.keys(args).filter((key) => key !== "manifest" && key !== "package-dir");
  if (unknown.length > 0) {
    console.error("usage: verify_activation_package.v1.mjs --manifest <reviewed.json> [--package-dir <dir>]");
    console.error(`unknown argument(s): ${unknown.join(",")}`);
    return 2;
  }
  if (typeof args.manifest !== "string" || args.manifest === true) {
    console.error("usage: verify_activation_package.v1.mjs --manifest <reviewed.json> [--package-dir <dir>]");
    console.error("--manifest is MANDATORY: the reviewed digest list is the only thing this tool trusts");
    return 2;
  }
  const manifestPath = resolve(args.manifest);
  const packageDir = resolve(typeof args["package-dir"] === "string" ? args["package-dir"] : dirname(manifestPath));

  const listed = readReviewedList(manifestPath);
  if (listed.error !== undefined) {
    console.error(`REVIEW ${listed.error}`);
    return 3;
  }

  const mismatched = [];
  const missing = [];
  const checked = [];
  for (const [path, expected] of listed.entries) {
    const target = isAbsolute(path) ? path : resolve(packageDir, path);
    const inside = relative(packageDir, target);
    if (inside.startsWith("..") || isAbsolute(inside)) {
      mismatched.push(`${path}:OUTSIDE_PACKAGE_ROOT`);
      continue;
    }
    if (!existsSync(target) || !statSync(target).isFile()) { missing.push(path); continue; }
    const digest = sha256(readFileSync(target));
    if (digest !== expected) mismatched.push(`${path}:${digest}!=${expected}`);
    else checked.push(path);
  }

  for (const path of missing) console.log(`MISSING ${path}`);
  for (const item of mismatched) console.log(`MISMATCH ${item}`);
  const ok = missing.length === 0 && mismatched.length === 0;
  console.log(JSON.stringify({
    tool: "nl011-activation-package-check",
    version: 1,
    manifest: manifestPath,
    package_dir: packageDir,
    listed: listed.entries.length,
    matched: checked.length,
    missing: missing.length,
    mismatched: mismatched.length,
    verdict: ok ? "MATCH" : "REJECTED",
  }));
  if (missing.length > 0) return 4;
  if (mismatched.length > 0) return 1;
  return 0;
}

const invokedDirectly = process.argv[1] !== undefined
  && `file://${process.argv[1]}` === import.meta.url;
if (invokedDirectly) {
  process.exit(run(process.argv.slice(2)));
}
