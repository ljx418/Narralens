#!/usr/bin/env node
/**
 * NL-011 · the source-lock verifier, **per root** (v2).
 *
 * WHY A PER-ROOT VERIFIER
 *   One list bound to three roots does not work: the roots carry DIFFERENT content.
 *   The candidate carries 56 of the 82 reviewed sources, the prepared root carries 64
 *   (65 after the preview module, 66 after the shared identity module), and the
 *   checkout carries all of them. Binding the full list to the smaller roots would make
 *   SRC-01/SRC-02 report rows the roots were never supposed to carry — and the fix for
 *   that must NOT be "copy the tests into the run directories".
 *
 *   So the CONTRACT says, per root, WHICH of the reviewed sources that root is expected
 *   to carry. The subsets are WRITTEN DOWN (not "whatever is there"), the expected set
 *   is derived from the real copy definitions, and the full 82-row list stays the
 *   binding of the checkout root — the root that really carries all of it.
 *
 * WHAT IT DOES
 *   For one root:
 *     · every source the contract says that root carries must be there, with the
 *       reviewed digest (a missing or changed file is a failure);
 *     · a source the contract says that root does NOT carry is neither required nor
 *       reported missing — it keeps its own provenance and stays where it is;
 *     · every consumption relation whose BOTH ends are in that root's expected set must
 *       really be there (the evidence string is in the consumer's bytes);
 *     · a relation with one end outside the root is not checkable here, and is counted
 *       as such rather than silently skipped.
 *
 * FAIL CLOSED
 *   Missing fields, an empty expected set, a path that leaves the root, a normalized
 *   duplicate, a missing file, a changed file, an edge whose evidence is absent — all
 *   refused. Nothing is skipped and nothing is assumed.
 *
 * IT IS NOT
 *   A freeze, an authorization, or a product-flow mechanism. It reads files, hashes
 *   them and compares strings. It runs no command of the list and starts no Host.
 */

import { createHash } from "node:crypto";
import { readFileSync, existsSync, statSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Internal markers: not part of the content digest. */
const INTERNAL_KEYS = new Set(["__path", "__sha256", "__dir"]);

/** The fields a contract row must carry. */
const REQUIRED_ROW_FIELDS = ["path", "sha256", "role", "provenance_class", "verification_boundary"];
/** The fields a contract edge must carry. */
const REQUIRED_EDGE_FIELDS = ["consumer", "producer", "evidence"];
/** The roots a contract may name. */
export const ROOT_NAMES = Object.freeze(["checkout", "cand", "prep"]);

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const HEX64 = /^[0-9a-f]{64}$/;

/** Canonical JSON: sorted keys, no extra whitespace. */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

/**
 * The digest of the contract's CONTENT: the roots, the rows and the edges.
 *
 * Every field is covered, so changing a single expected path, digest or edge breaks the
 * binding — which is the whole point of the machine this candidate built.
 */
export function contractContentDigest(contract) {
  const strip = (entry) => {
    const picked = {};
    for (const key of Object.keys(entry).sort()) {
      if (INTERNAL_KEYS.has(key)) continue;
      picked[key] = entry[key];
    }
    return picked;
  };
  const roots = {};
  for (const name of Object.keys(contract.roots ?? {}).sort()) {
    roots[name] = [...(contract.roots[name] ?? [])].sort();
  }
  const rows = (contract.rows ?? []).map(strip).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const edges = (contract.edges ?? []).map(strip)
    .sort((a, b) => (canonicalJson(a) < canonicalJson(b) ? -1 : canonicalJson(a) > canonicalJson(b) ? 1 : 0));
  return sha256(canonicalJson({ roots, rows, edges }));
}

/** Normalize a relative path to the form the contract uses. */
export function normalizeRelativePath(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const slashed = trimmed.replace(/\\/g, "/");
  const windowsDrive = /^[A-Za-z]:[/\\]/.test(trimmed);
  const unc = /^\\\\/.test(trimmed);
  if (isAbsolute(trimmed) || slashed.startsWith("/") || windowsDrive || unc) return null;
  const parts = [];
  for (const part of slashed.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  if (parts.length === 0) return null;
  return parts.join("/");
}

/** Whether a relative path leaves the root. */
export function pathEscapes(root, relativePath) {
  const normalized = normalizeRelativePath(relativePath);
  if (normalized === null) return true;
  const target = resolve(root, normalized);
  const inside = relative(resolve(root), target);
  return inside.startsWith("..") || isAbsolute(inside);
}

/** Whether the REAL path of a file leaves the root (symlink escape), checked before reading. */
export function realPathEscapes(root, relativePath) {
  const normalized = normalizeRelativePath(relativePath);
  if (normalized === null) return true;
  const target = resolve(root, normalized);
  let real;
  try { real = realpathSync(target); } catch { return false; }
  const inside = relative(realpathSync(resolve(root)), real);
  return inside.startsWith("..") || isAbsolute(inside);
}

/**
 * Verify ONE root against the contract.
 *
 * `rootName` names which expected set applies. Nothing is inherited from another root.
 */
export function verifyRoot({ contract, template, root, rootName }) {
  const failures = [];
  const notes = [];
  const resolvedRoot = resolve(root);

  if (!contract || typeof contract !== "object") return { ok: false, failures: ["CONTRACT_MALFORMED"], notes };
  if (!Array.isArray(contract.rows) || contract.rows.length === 0) failures.push("CONTRACT_ROWS_MISSING");
  if (!Array.isArray(contract.edges) || contract.edges.length === 0) failures.push("CONTRACT_EDGES_MISSING");
  if (!contract.roots || typeof contract.roots !== "object") failures.push("CONTRACT_ROOTS_MISSING");
  if (typeof rootName !== "string" || !ROOT_NAMES.includes(rootName)) failures.push(`ROOT_NAME_UNKNOWN:${String(rootName)}`);

  // The template binding: path (resolved from the template's own directory), file SHA and
  // content digest — all three, and all of them before anything is judged.
  if (template && template.manifest) {
    const binding = template.manifest;
    for (const field of ["path", "sha256", "content_sha256"]) {
      if (typeof binding[field] !== "string" || binding[field].trim().length === 0) {
        failures.push(`TEMPLATE_BINDING_FIELD_MISSING:${field}`);
      }
    }
    if (typeof binding.path === "string" && binding.path.trim().length > 0) {
      const templateDir = template.__dir ?? "";
      const expected = templateDir === "" ? "" : resolve(templateDir, binding.path.trim());
      const actual = contract.__path ?? "";
      const samePath = expected !== "" && actual !== "" && resolve(actual) === expected;
      if (!samePath) failures.push(`TEMPLATE_MANIFEST_PATH_MISMATCH:${expected || binding.path}!=${actual || "?"}`);
    }
    if (typeof binding.sha256 === "string" && HEX64.test(binding.sha256) && binding.sha256 !== contract.__sha256) {
      failures.push(`TEMPLATE_MANIFEST_SHA_MISMATCH:${contract.__sha256 ?? "?"}!=${binding.sha256}`);
    }
    const content = contractContentDigest(contract);
    if (typeof binding.content_sha256 === "string" && HEX64.test(binding.content_sha256) && binding.content_sha256 !== content) {
      failures.push(`TEMPLATE_MANIFEST_CONTENT_MISMATCH:${content}!=${binding.content_sha256}`);
    }
    notes.push(`contract_content_sha256=${content}`);
  } else if (template !== null && template !== undefined) {
    failures.push("TEMPLATE_MANIFEST_BINDING_MISSING");
  }

  const rows = Array.isArray(contract.rows) ? contract.rows : [];
  const edges = Array.isArray(contract.edges) ? contract.edges : [];
  const byPath = new Map();
  const malformedRows = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") { malformedRows.push("row-not-an-object"); continue; }
    const absent = REQUIRED_ROW_FIELDS.filter((field) => typeof row[field] !== "string" || row[field].trim().length === 0);
    if (absent.length > 0) { malformedRows.push(`${row.path ?? "?"}:${absent.join("+")}`); continue; }
    if (!HEX64.test(row.sha256)) { malformedRows.push(`${row.path}:sha256-not-64-hex`); continue; }
    const normalized = normalizeRelativePath(row.path);
    if (normalized === null) { malformedRows.push(`${row.path}:path-not-relative`); continue; }
    if (!byPath.has(normalized)) byPath.set(normalized, row);
  }
  if (malformedRows.length > 0) failures.push(`MALFORMED_ROW:${malformedRows.join(",")}`);

  // The expected set of THIS root — written down, never derived from what is there.
  const expectedList = Array.isArray(contract.roots?.[rootName]) ? contract.roots[rootName] : [];
  if (expectedList.length === 0) failures.push(`ROOT_EXPECTED_SET_MISSING:${rootName}`);
  const expected = new Set();
  const duplicates = [];
  const escaped = [];
  for (const path of expectedList) {
    const normalized = normalizeRelativePath(path);
    if (normalized === null) { escaped.push(String(path)); continue; }
    if (expected.has(normalized)) duplicates.push(normalized);
    else expected.add(normalized);
  }
  if (duplicates.length > 0) failures.push(`DUPLICATE_PATH:${[...new Set(duplicates)].join(",")}`);
  if (escaped.length > 0) failures.push(`PATH_ESCAPE:${escaped.join(",")}`);

  // Every expected source must be a reviewed row: an expected path that is not in the
  // contract is a contract error, not a file error.
  const unknown = [...expected].filter((path) => !byPath.has(path));
  if (unknown.length > 0) failures.push(`EXPECTED_ROW_UNKNOWN:${unknown.join(",")}`);

  // Every expected source must be there, with the reviewed bytes.
  const missing = [];
  const mismatched = [];
  for (const path of expected) {
    if (escaped.includes(path)) continue;
    const row = byPath.get(path);
    if (row === undefined) continue;
    if (pathEscapes(resolvedRoot, path)) { escaped.push(path); continue; }
    const target = join(resolvedRoot, path);
    if (!existsSync(target) || !statSync(target).isFile()) { missing.push(path); continue; }
    if (realPathEscapes(resolvedRoot, path)) { escaped.push(path); continue; }
    const digest = sha256(readFileSync(target));
    if (digest !== row.sha256) mismatched.push(`${path}:${digest}!=${row.sha256}`);
  }
  if (escaped.length > 0) failures.push(`PATH_ESCAPE:${[...new Set(escaped)].join(",")}`);
  if (missing.length > 0) failures.push(`MISSING_ROW:${missing.join(",")}`);
  if (mismatched.length > 0) failures.push(`DIGEST_MISMATCH:${mismatched.join(",")}`);

  // The relations: checkable here only when BOTH ends are expected in this root.
  const edgeProblems = [];
  let checked = 0;
  let notCheckable = 0;
  for (const edge of edges) {
    if (!edge || typeof edge !== "object") { edgeProblems.push("EDGE_NOT_AN_OBJECT"); continue; }
    const absent = REQUIRED_EDGE_FIELDS.filter((field) => typeof edge[field] !== "string" || edge[field].trim().length === 0);
    if (absent.length > 0) { edgeProblems.push(`EDGE_FIELD_MISSING:${absent.join("+")}`); continue; }
    const consumer = normalizeRelativePath(edge.consumer);
    const producer = normalizeRelativePath(edge.producer);
    if (consumer === null || producer === null) {
      edgeProblems.push(`EDGE_PATH_MALFORMED:${edge.consumer}->${edge.producer}`); continue;
    }
    if (!byPath.has(consumer)) { edgeProblems.push(`EDGE_CONSUMER_NOT_LOCKED:${consumer}`); continue; }
    if (!byPath.has(producer)) { edgeProblems.push(`EDGE_PRODUCER_NOT_LOCKED:${producer}`); continue; }
    if (!expected.has(consumer) || !expected.has(producer)) { notCheckable += 1; continue; }
    const consumerPath = join(resolvedRoot, consumer);
    if (!existsSync(consumerPath) || !statSync(consumerPath).isFile()) {
      edgeProblems.push(`EDGE_CONSUMER_MISSING:${consumer}`); continue;
    }
    if (realPathEscapes(resolvedRoot, consumer)) { edgeProblems.push(`EDGE_CONSUMER_OUTSIDE_ROOT:${consumer}`); continue; }
    const text = readFileSync(consumerPath, "utf8");
    if (!text.includes(edge.evidence)) {
      edgeProblems.push(`EDGE_NOT_FOUND:${consumer}->${producer}:${edge.evidence}`);
    }
    checked += 1;
  }
  if (edgeProblems.length > 0) failures.push(...edgeProblems);

  notes.push(`root=${rootName} expected=${expected.size} rows=${rows.length} edges=${edges.length} checked_edges=${checked} edges_not_checkable_here=${notCheckable} root_path=${resolvedRoot}`);
  return { ok: failures.length === 0, failures, notes };
}

/** Command line entry: read only. */
export function main(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) args[key] = true;
    else { args[key] = next; index += 1; }
  }
  const unknown = Object.keys(args).filter((key) => !["manifest", "template", "root", "root-name"].includes(key));
  if (unknown.length > 0) {
    console.error(`usage: verify_source_lock.v2.mjs --manifest <contract.json> --template <template.json> --root <path> --root-name <${ROOT_NAMES.join("|")}>`);
    console.error(`unknown argument(s): ${unknown.join(",")}`);
    return 2;
  }
  if (!args.manifest || !args.root || !args.template || !args["root-name"]
    || args.template === true || args["root-name"] === true) {
    console.error("usage: verify_source_lock.v2.mjs --manifest <contract.json> --template <template.json> --root <path> --root-name <checkout|cand|prep>");
    console.error("the template binding and the root name are MANDATORY");
    return 2;
  }
  if (!ROOT_NAMES.includes(args["root-name"])) {
    console.error(`usage: verify_source_lock.v2.mjs --manifest <contract.json> --template <template.json> --root <path> --root-name <${ROOT_NAMES.join("|")}>`);
    console.error(`unknown root name: ${String(args["root-name"])}`);
    return 2;
  }
  const manifestBytes = readFileSync(args.manifest);
  const contract = JSON.parse(manifestBytes.toString("utf8"));
  contract.__path = args.manifest;
  contract.__sha256 = sha256(manifestBytes);
  const templatePath = resolve(args.template);
  const template = JSON.parse(readFileSync(templatePath, "utf8"));
  template.__dir = dirname(templatePath);
  template.__path = templatePath;
  const result = verifyRoot({ contract, template, root: resolve(args.root), rootName: args["root-name"] });
  for (const note of result.notes) console.log(`note ${note}`);
  for (const failure of result.failures) console.log(`FAIL ${failure}`);
  console.log(result.ok ? "OK source lock verified" : `NOT_OK ${result.failures.length} failure(s)`);
  return result.ok ? 0 : 1;
}

const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  process.exit(main(process.argv.slice(2)));
}
