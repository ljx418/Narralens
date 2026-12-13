/**
 * NL-011 · the isolated v2 Host driver · building a NEW candidate.
 *
 * The frozen source of the earlier rounds (`/tmp/nl011-v2run.iwXHIy`) is gone: it was
 * under /tmp and the machine was restarted. This script builds a NEW candidate — a base
 * root with a ledger that really holds the three facts the round needs:
 *
 *   1. a `migration` row in state `reported`,
 *   2. a settled `job` row of the source project whose receipt carries the comparison at
 *      the migration's own baseline,
 *   3. the one `host_media_budget` row.
 *
 * It does NOT recover the deleted bytes and it does NOT pretend the deleted bytes are
 * back: the candidate is new, with a new identity, and the old round E evidence is not
 * touched. The facts are produced by really running the classic Host on a copy of this
 * checkout:
 *
 *   - the copy gets its own MATERIALIZED `node_modules` (the tree is copied into the
 *     candidate, not linked from the working checkout),
 *   - a `claude` shim on the PATH that execs the repository's own fixture runner — a
 *     local, deterministic program, never a credential and never a network,
 *   - `POST /api/migration/v1/projects/d1-30s/migrate-copy` produces the migration,
 *   - `POST /api/projects/d1-30s/proposals` really runs the comparison and settles it.
 *
 * Nothing outside the candidate root is written. The formal database and the formal
 * delivery root are not touched: the Host runs with its own NARRALENS_DB_PATH, in its own
 * directory, and it is stopped again before this script ends.
 *
 *   usage: node nl011-v2-candidate-build.mjs [--root <candidate root>] [--port <port>]
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { replaceWithMaterializedCopy } from "./nl011-v2-isolated-modules.mjs";

const LANE = dirname(fileURLToPath(import.meta.url));
const CHECKOUT = resolve(LANE, "../../..");
const VENDOR_PARENT = process.env.NL011_VENDOR_PARENT ?? "/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b";
const VENDOR = join(VENDOR_PARENT, "vendor/openfilm");

/** The parts of the checkout the classic Host runs. */
const COPY_PATHS = [
  "src", "contracts", "tools", "fixtures", "tests/fixtures",
  "docs/agent-driven-v1/cp-a0",
  "package.json", "tsconfig.json", "pnpm-lock.yaml",
];

function argOf(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : fallback;
}

const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
const ROOT = resolve(argOf("--root", `/tmp/nl011-v2cand.${stamp}`));
const PORT = Number(argOf("--port", "39423"));
const EVIDENCE = join(ROOT, "evidence");

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const shaFile = (path) => sha(readFileSync(path));
const out = { root: ROOT, port: PORT, started_at: new Date().toISOString(), steps: [] };

function step(name, detail) {
  out.steps.push({ name, detail, at: new Date().toISOString() });
  console.log(`[${name}] ${detail}`);
}

/** The ledger facts, read out of the candidate's own SQLite. */
function readFacts(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const migration = db.prepare(
      "SELECT migration_id, project_id, target_project_id, state, plan_json FROM migration WHERE state = 'reported' ORDER BY created_at DESC LIMIT 1",
    ).get();
    const jobs = db.prepare(
      "SELECT job_id, kind, state, comparison_id, provider_receipt_json FROM job WHERE comparison_id IS NOT NULL",
    ).all();
    const budget = db.prepare("SELECT id, capacity, source FROM host_media_budget").all();
    return { migration, jobs, budget };
  } finally { db.close(); }
}

async function main() {
  const missing = [VENDOR, join(CHECKOUT, "node_modules"), join(CHECKOUT, "tests/fixtures/fake-runner.mjs")]
    .filter((path) => !existsSync(path));
  if (missing.length > 0) {
    console.error(`PRECONDITION_MISSING: ${missing.join(", ")}`);
    process.exitCode = 2;
    return;
  }

  // ---- the base root ------------------------------------------------------------------------
  if (existsSync(ROOT)) rmSync(ROOT, { recursive: true, force: true });
  const repo = join(ROOT, "repo");
  const runtime = join(ROOT, "runtime");
  const bin = join(ROOT, "bin");
  for (const dir of [repo, runtime, bin, EVIDENCE]) mkdirSync(dir, { recursive: true });

  for (const path of COPY_PATHS) {
    const from = join(CHECKOUT, path);
    if (!existsSync(from)) continue;
    const to = join(repo, path);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to, { recursive: true, dereference: false, preserveTimestamps: true });
  }
  // The dependency tree is COPIED, not shared.
  //
  // The candidate runs the classic Host out of its own copy, so the packages that Host
  // loads have to be the packages of the copy. A link into the tree of the working
  // checkout would make the candidate depend on a tree every lane on the machine may
  // write to. So the tree is materialized here, with its relative links intact, and the
  // audit says whether every one of them still resolves inside the copy.
  const dependencyTree = replaceWithMaterializedCopy(join(CHECKOUT, "node_modules"), join(repo, "node_modules"));
  if (!dependencyTree.verified) {
    console.error(`PRECONDITION_MISSING: the materialized dependency tree is not independent`
      + ` (${dependencyTree.escaping} escaping link(s), ${dependencyTree.broken} broken link(s))`);
    process.exitCode = 2;
    return;
  }
  step("dependency-tree", `${dependencyTree.files} files, ${dependencyTree.links} links, ${dependencyTree.escaping} escaping`);

  // The runner shim: a local fixture, never a credential and never a network.
  const shim = join(bin, "claude");
  writeFileSync(shim, `#!/bin/sh\nexec node "${join(repo, "tests", "fixtures", "fake-runner.mjs")}" "$@"\n`, { mode: 0o755 });

  step("prepared", `${ROOT} (repo copy + shim + own runtime)`);

  // ---- the classic Host ---------------------------------------------------------------------
  const log = join(EVIDENCE, "classic-host.log");
  const child = spawn(process.execPath, ["--import", "tsx", "src/host/start.ts"], {
    cwd: repo,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      NARRALENS_DB_PATH: join(runtime, "host.sqlite"),
      NARRALENS_PORT: String(PORT),
      NARRALENS_OPENFILM_VENDOR: VENDOR_PARENT,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  writeFileSync(log, "");
  let logText = "";
  child.stdout.on("data", (chunk) => { logText += chunk.toString(); appendFileSync(log, chunk); });
  child.stderr.on("data", (chunk) => { logText += chunk.toString(); appendFileSync(log, chunk); });

  const deadline = Date.now() + 120_000;
  while (!logText.includes("Narralens listening") && Date.now() < deadline) {
    if (child.exitCode !== null) break;
    await new Promise((done) => setTimeout(done, 200));
  }
  if (!logText.includes("Narralens listening")) {
    console.error("the classic Host did not report listening");
    console.error(logText.slice(-4000));
    child.kill("SIGTERM");
    process.exitCode = 2;
    return;
  }
  step("host", `listening on 127.0.0.1:${PORT} (pid ${child.pid})`);

  const origin = `http://127.0.0.1:${PORT}`;
  const call = async (name, path, body, record = true) => {
    const headers = { Origin: origin, "Content-Type": "application/json", Authorization: `Bearer ${token}` };
    const res = await fetch(`${origin}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { /* not json */ }
    const result = { name, path, http_status: res.status, body: parsed ?? text.slice(0, 600) };
    if (record) writeFileSync(join(EVIDENCE, `probe-${name}.json`), JSON.stringify(result, null, 1));
    step(name, `HTTP ${res.status}`);
    return result;
  };

  const session = await fetch(`${origin}/api/session`, { headers: { Origin: origin } });
  const sessionBody = await session.json();
  const token = sessionBody.token;
  step("session", `HTTP ${session.status}, token of ${String(token).length} characters`);

  // ---- the migration ------------------------------------------------------------------------
  const migrate = await call("migrate-copy", "/api/migration/v1/projects/d1-30s/migrate-copy", {
    idempotency_key: `nl011-v2-candidate-${stamp}-migrate-copy`,
  });
  if (migrate.http_status !== 200) {
    console.error("the migration did not complete");
    console.error(JSON.stringify(migrate.body).slice(0, 2000));
    child.kill("SIGTERM");
    process.exitCode = 2;
    return;
  }
  const migrationId = migrate.body?.migration_id;
  const targetProjectId = migrate.body?.plan?.target_project_id;
  step("migration", `${migrationId} (d1-30s -> ${targetProjectId}), source revision ${migrate.body?.plan?.source_revision}`);

  // ---- one settled comparison at the migration's own baseline --------------------------------
  //
  // The comparison has to be on the SOURCE project and at the source revision the
  // migration reported — that is the pair the round replays against.
  const sourceRevision = migrate.body?.plan?.source_revision;
  const proposal = await call("proposals", "/api/projects/d1-30s/proposals", {
    base_revision: sourceRevision,
    selection: { shot_id: "shot-001", start_frame: 0, end_frame_exclusive: 300 },
    intent: "为 d1-30s 的第一个镜头提出三种剪辑方案",
    preserve: ["narration"],
    proposal_count: 3,
  });
  if (proposal.http_status !== 202) {
    console.error("the proposal was refused");
    console.error(JSON.stringify(proposal.body).slice(0, 2000));
    child.kill("SIGTERM");
    process.exitCode = 2;
    return;
  }
  const jobId = proposal.body?.job_id;
  let job = null;
  const jobDeadline = Date.now() + 180_000;
  while (Date.now() < jobDeadline) {
    const read = await call("job-read", `/api/jobs/${jobId}`, undefined, false);
    job = read.body;
    if (["succeeded", "failed", "cancelled", "attention"].includes(job?.state)) break;
    await new Promise((done) => setTimeout(done, 500));
  }
  step("comparison", `job ${jobId} settled as ${job?.state}`);
  if (job?.state !== "succeeded") {
    console.error("the comparison did not settle");
    console.error(JSON.stringify(job).slice(0, 2000));
    child.kill("SIGTERM");
    process.exitCode = 2;
    return;
  }

  // ---- stop the Host, keep the ledger ---------------------------------------------------------
  child.kill("SIGTERM");
  const stopDeadline = Date.now() + 30_000;
  while (child.exitCode === null && Date.now() < stopDeadline) {
    await new Promise((done) => setTimeout(done, 200));
  }
  if (child.exitCode === null) child.kill("SIGKILL");
  step("host-stopped", `exit ${child.exitCode}`);

  // ---- the facts, read back from the candidate's own ledger ----------------------------------
  const ledger = join(runtime, "host.sqlite");
  const facts = readFacts(ledger);
  const settled = facts.jobs.find((job) => job.state === "succeeded");
  const receipt = settled ? JSON.parse(settled.provider_receipt_json ?? "{}") : {};
  const comparison = receipt.comparison ?? {};
  const capture = {
    candidate_root: ROOT,
    built_at: out.started_at,
    port: PORT,
    ledger: {
      path: ledger,
      sha256: shaFile(ledger),
    },
    migration: facts.migration
      ? {
        migration_id: facts.migration.migration_id,
        project_id: facts.migration.project_id,
        target_project_id: facts.migration.target_project_id,
        state: facts.migration.state,
        source_revision: JSON.parse(facts.migration.plan_json).source_revision,
      }
      : null,
    comparison: {
      job_id: settled?.job_id ?? null,
      comparison_id: settled?.comparison_id ?? null,
      project_id: comparison.project_id ?? null,
      base_revision: comparison.base_revision ?? null,
      total_cost_usd: comparison.generation_audit?.total_cost_usd ?? null,
    },
    budget: facts.budget,
    job_rows: facts.jobs.length,
    shim: { path: shim, sha256: shaFile(shim), target: join(repo, "tests", "fixtures", "fake-runner.mjs") },
    // The dependency tree of the candidate: materialized, audited, and inside the
    // candidate root. It is not a link into the tree of the working checkout.
    dependency_tree: {
      path: dependencyTree.target,
      source: dependencyTree.source,
      materialized: true,
      is_a_link: false,
      files: dependencyTree.files,
      bytes: dependencyTree.bytes,
      links: dependencyTree.links,
      escaping_links: dependencyTree.escaping,
      broken_links: dependencyTree.broken,
      link_inventory_sha256: dependencyTree.digest,
      verified: dependencyTree.verified,
      replaced: dependencyTree.replaced,
    },
    vendor_root: VENDOR,
    delivery_root: join(repo, "var", "deliveries"),
    production_roots_untouched: [
      "/home/administrator/.local/state/narralens-v1-personal-film-001",
      "/home/administrator/.local/state/nl010-live-d43749afa54e",
    ],
    steps: out.steps,
  };
  writeFileSync(join(EVIDENCE, "candidate.json"), JSON.stringify(capture, null, 1) + "\n");
  step("candidate", `ledger ${capture.ledger.sha256.slice(0, 12)} , migration ${capture.migration?.migration_id ?? "none"}`
    + `, comparison ${capture.comparison.comparison_id ?? "none"} at revision ${capture.comparison.base_revision ?? "none"}`);
  console.log("");
  console.log(`the candidate is at ${ROOT}`);
  console.log(`  its evidence: ${join(EVIDENCE, "candidate.json")}`);
}

await main();
