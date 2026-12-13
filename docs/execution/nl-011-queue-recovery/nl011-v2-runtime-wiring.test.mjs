#!/usr/bin/env node
/**
 * NL-011 · the runtime wiring of the acceptance program — targeted offline test.
 *
 * It covers the three things that would have made the next window fail on arrival:
 *
 *   B1 · the driver statically imports a module that PREP does not copy
 *        ⇒ the copy cannot even load the driver. The check is GENERAL: every static
 *        relative import of the driver must be in the copy list (`REQUIRED_CLOSURE_FILES`,
 *        which PREP copies through `LANE_RUNTIME_FILES`).
 *   B2 · the expectation of the classic materialization fix is the OLD digest in two
 *        places ⇒ the execute stage is refused for a reason that has nothing to do with
 *        the round. The expectation must be the REVIEWED CURRENT identity, in ONE
 *        authority that both the preparation and the driver import; the historical
 *        round E bytes stay as a RECORD.
 *   B3 · the same 82-row source list is bound to three roots that carry DIFFERENT
 *        content ⇒ the per-root expected subsets have to be written down per root, and
 *        a source-only file must NOT be expected in a run directory.
 *
 * It reads the implementation tree and computes the expectations from the real copy
 * definitions. It starts no Host, renders nothing, writes no database and touches no
 * git state; it only reads.
 *
 * Run: node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-runtime-wiring.test.mjs
 *      (exit code 0 = every scenario behaved as expected)
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
const DOCS = "/mnt/c/workSpace/videoWorkLine/Narralens/docs";
const MANIFEST = join(DOCS, "process/V2_NL011_READINESS_CLOSURE_R1/CLOSURE_MANIFEST_CANDIDATE_R1.json");

const read = (relative) => readFileSync(join(ROOT, relative), "utf8");

/** The static relative imports of a module, resolved the way the repository does. */
export function staticRelativeImports(source) {
  const found = new Set();
  const patterns = [
    /from\s+["'](\.[^"']+)["']/gu,
    /import\s*\(\s*["'](\.[^"']+)["']\s*\)/gu,
    /new URL\(\s*["'](\.[^"']+)["']\s*,\s*import\.meta\.url\s*\)/gu,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1];
      // The ORIGINAL specifier is kept: the repository resolves a ".js" specifier to a
      // ".ts" source, but an explicit ".mjs" specifier names the ".mjs" file.
      found.add(specifier.replace(/^\.\//u, ""));
    }
  }
  return [...found];
}

/** The list literal `export const NAME: readonly string[] = [...]` of a module. */
export function stringList(source, name) {
  const match = new RegExp(`export const ${name}: readonly string\\[\\] = (\\[[\\s\\S]*?\\]|[A-Za-z0-9_]+);`, "u").exec(source);
  assert.ok(match !== null, `${name} not found`);
  const body = match[1];
  // A list may be an ALIAS of another list (LANE_RUNTIME_FILES = REQUIRED_CLOSURE_FILES):
  // resolve it instead of pretending it is a literal.
  if (!body.startsWith("[")) return stringList(source, body);
  return [...body.matchAll(/"([^"]+)"/gu)].map((entry) => entry[1]);
}

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

/* ------------------------------------------------------------------ B1 · the copy list */

await scenario("B1: every static relative import of the driver is in the copy list", () => {
  const driver = read("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts");
  const freeze = read("docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts");
  const closure = stringList(freeze, "REQUIRED_CLOSURE_FILES");
  const lane = stringList(freeze, "LANE_RUNTIME_FILES");
  const scan = stringList(freeze, "IMPORT_SCAN_PATHS");
  // The repository resolves a ".js" specifier to a ".ts" or an ".mjs" source.
  const candidates = (specifier) => {
    const bare = specifier.replace(/\.(m?js)$/u, "");
    return [`${bare}.ts`, `${bare}.mjs`, `${bare}.tsx`, specifier];
  };
  const missing = [];
  for (const specifier of staticRelativeImports(driver)) {
    // A specifier that leaves the lane directory lands in `src/`, which every root
    // copies as a whole directory.
    if (specifier.startsWith("../../../src/")) continue;
    const relative = `docs/execution/nl-011-queue-recovery/${specifier}`;
    const resolved = candidates(specifier).some((candidate) =>
      closure.includes(`docs/execution/nl-011-queue-recovery/${candidate}`));
    if (!resolved) missing.push(relative);
  }
  assert.deepEqual(missing, [], `the driver statically imports files PREP does not copy: ${missing.join(", ")}`);
  // PREP copies exactly this list.
  assert.deepEqual(lane, closure);
  // The import scan must read the round's own modules, so a new one is scanned too.
  assert.ok(scan.includes("docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts"));
  assert.ok(scan.includes("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-fix-identity.ts"));
  assert.ok(closure.includes("docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts"));
  assert.ok(closure.includes("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-fix-identity.ts"));
});

await scenario("B2: the expectation is the reviewed current identity, in one authority", () => {
  const identity = read("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-fix-identity.ts");
  const prepare = read("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts");
  const driver = read("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts");
  const CURRENT = "4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248";
  const HISTORICAL = "239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a";
  const COMPARISON = "87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775";
  // The authority carries the reviewed current identity AND the historical record.
  assert.ok(identity.includes(CURRENT), "the authority must carry the reviewed current identity");
  assert.ok(identity.includes(HISTORICAL), "the authority must keep the historical record");
  assert.ok(identity.includes(COMPARISON), "the comparison identity digest must not change");
  // Both consumers import the authority and carry no expectation of their own.
  for (const [name, source] of [["prepare", prepare], ["driver", driver]]) {
    assert.ok(source.includes('from "./nl011-v2-materialize-fix-identity.js"'), `${name} must import the shared authority`);
    assert.equal(source.includes(`materialize_service: "${HISTORICAL}"`), false, `${name} must not keep the old digest as its own expectation`);
    assert.equal(source.includes(`"${HISTORICAL}"`), false, `${name} must not carry the old digest as an expectation at all`);
  }
  // The tree's current bytes ARE the reviewed ones (the pin the review passed).
  const observed = readFileSync(join(ROOT, "src/host/materialize/materialize-service.ts"));
  assert.equal(createHashHex(observed), CURRENT);
});

function createHashHex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/* ------------------------------------------------------------------ B2 · the classification */

await scenario("B2: the observed bytes are named CURRENT, STALE, TAMPERED or MISSING", async () => {
  const module = await import("./nl011-v2-materialize-fix-identity.js");
  const path = "src/host/materialize/materialize-service.ts";
  assert.equal(module.classifyMaterializeFixDigest(path, module.MATERIALIZE_FIX_CURRENT[path]), "CURRENT");
  assert.equal(module.classifyMaterializeFixDigest(path, module.MATERIALIZE_FIX_HISTORICAL[path]), "STALE");
  assert.equal(module.classifyMaterializeFixDigest(path, "0".repeat(64)), "TAMPERED");
  assert.equal(module.classifyMaterializeFixDigest(path, null), "MISSING");
  // The comparison identity is the same in both records.
  assert.equal(module.MATERIALIZE_FIX_CURRENT["src/host/materialize/comparison-identity.ts"],
    module.MATERIALIZE_FIX_HISTORICAL["src/host/materialize/comparison-identity.ts"]);
  // The reason a reader acts on says WHICH of the two it is.
  assert.match(module.describeMaterializeFixState(path, module.MATERIALIZE_FIX_HISTORICAL[path]), /STALE/u);
  assert.match(module.describeMaterializeFixState(path, "0".repeat(64)), /TAMPERED/u);
});

/* ------------------------------------------------------------------ B3 · per-root expected sets */

await scenario("B3: each root's expected subset is computed from the real copy definitions", () => {
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
  const rows = manifest.rows.map((row) => row.path);
  const candidateBuild = read("docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs");
  const prepare = read("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts");
  const freeze = read("docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts");
  const lane = stringList(freeze, "LANE_RUNTIME_FILES");
  // CAND copies the candidate build's own list; PREP copies the preparation's list.
  const candRoots = ["src", "contracts", "tools", "fixtures", "tests/fixtures", "docs/agent-driven-v1/cp-a0",
    "package.json", "tsconfig.json", "pnpm-lock.yaml"];
  assert.ok(candidateBuild.includes("const COPY_PATHS = ["), "the candidate build's copy list must be readable");
  for (const root of candRoots) assert.ok(candidateBuild.includes(`"${root}"`), `the candidate build must copy ${root}`);
  const prepRoots = ["src", "contracts", "tools", "fixtures", "tests/fixtures", "docs/agent-driven-v1/cp-a0"];
  for (const root of prepRoots) assert.ok(prepare.includes(`"${root}"`), `the preparation must copy ${root}`);
  const covers = (path, roots) => roots.some((root) => path === root || path.startsWith(`${root}/`));
  // The dependency tree is materialized into both roots, so the resolved README is there.
  const materialized = ["node_modules/react/README.md"];
  const expectedCand = rows.filter((path) => covers(path, candRoots) || materialized.includes(path));
  const expectedPrep = rows.filter((path) => covers(path, prepRoots) || materialized.includes(path) || lane.includes(path));
  assert.equal(expectedCand.length, 56, `CAND must expect 56 of the 82 rows, got ${expectedCand.length}`);
  assert.equal(expectedPrep.length, 65, `PREP must expect 65 of the 82 rows, got ${expectedPrep.length}`);
  // The source-only rows are NOT expected in a run directory — they are not spread in
  // to make a check green; they keep their own provenance.
  const sourceOnly = rows.filter((path) => !expectedPrep.includes(path));
  assert.ok(sourceOnly.length > 0, "some rows are source-only");
  for (const path of sourceOnly) {
    assert.ok(path.startsWith("tests/") || path.includes("round9-evidence") || path.includes("round11-evidence")
      || path.includes("closure-mutations") || path.includes("original-roots-guard") || path.includes("prep-coherence"),
    `unexpected source-only row: ${path}`);
  }
  // The preview-selection module IS expected in PREP after the fix (it is a real dependency).
  assert.ok(expectedPrep.includes("docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts"));
});

await scenario("B2b: the driver and the preparation agree on the expectation", () => {
  const prepare = read("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts");
  const driver = read("docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts");
  const CURRENT = "4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248";
  // Neither consumer may carry the expectation as its own literal: the value lives in the
  // shared authority, so the two cannot drift apart.
  for (const [name, source] of [["prepare", prepare], ["driver", driver]]) {
    assert.equal(source.includes(CURRENT), false, `${name} must take the expectation from the shared authority`);
  }
});

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
