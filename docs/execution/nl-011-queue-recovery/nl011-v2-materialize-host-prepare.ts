/**
 * NL-011 · the isolated v2 Host driver · the preparation and the cleanup entry.
 *
 * The driver itself only assembles a Host and drives it. This script builds the isolated
 * acceptance root it drives, and it is the resource/cleanup entry of the round: it knows
 * every path the round creates, it can prove afterwards that the original roots were not
 * touched, and it removes what it created.
 *
 *   prepare   copy the current checkout into <prep>/repo, MATERIALIZE the dependency
 *             tree into it (not a link into the shared tree of the working checkout),
 *             copy the classic example's materials into it, copy the classic ledger into
 *             <prep>/runtime, read the real facts out of that ledger and write the
 *             frozen acceptance input sheet <prep>/acceptance-inputs.json.
 *   plan      print what `prepare` would do; nothing is written.
 *   cleanup   write the "after" manifest of the original roots, diff it against the
 *             "before" one, and remove the acceptance root (unless NL011_KEEP_PREP=1).
 *
 * The materials come from the stopped classic example of the previous rounds — the same
 * migration, the same recorded comparison, the same physical SQLite — so the round starts
 * from facts that were really produced, and the copy keeps the originals untouched.
 *
 *   usage: node --import tsx nl011-v2-materialize-host-prepare.ts <plan|prepare|cleanup>
 *
 * The environment:
 *   NL011_BASE_ROOT     the stopped classic example      (default /tmp/nl011-v2run.iwXHIy)
 *   NL011_PREP_ROOT     the acceptance root               (default: a fresh mktemp)
 *   NL011_VENDOR_ROOT   the pinned OpenFilm vendor        (default: the workspace checkout)
 *   NL011_KEEP_PREP     1 keeps the acceptance root on cleanup
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { buildSheet, judgeClosureCoverage, judgeClosureIsolation } from "./nl011-v2-materialize-host-guards.js";
import {
  MATERIALIZE_FIX_CURRENT,
  MATERIALIZE_FIX_HISTORICAL,
  classifyMaterializeFixDigest,
  describeMaterializeFixState,
} from "./nl011-v2-materialize-fix-identity.js";
import { collectClosure, candidateIdentity, LANE_RUNTIME_FILES, REQUIRED_CLOSURE_FILES, REQUIRED_STATIC_PACKAGES } from "./nl011-v2-freeze.js";
import { replaceWithMaterializedCopy, type ReplacedModules } from "./nl011-v2-isolated-modules.mjs";
import { boundedIdempotencyKey } from "./nl011-v2-isolated-host.js";

const CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const BASE = resolve(process.env.NL011_BASE_ROOT ?? "/tmp/nl011-v2run.iwXHIy");
const VENDOR = resolve(process.env.NL011_VENDOR_ROOT ?? "/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm");
const MODE = process.argv[2] ?? "plan";

/** The checkout parts the round needs. The copied tree is the Host's own root: the
 *  migrated tree and the recorded comparisons are read from it, and the isolation of the
 *  round is the isolation of that copy. Only the frozen contract vectors are copied out
 *  of `docs/`: they are the one thing the round reads from there.
 *
 *  The round's own scripts are copied as well, because they must run INSIDE the copy:
 *  the Host's roots follow the module location, so a driver that ran against the original
 *  checkout would read and write the original roots and the round would prove nothing. */
const COPY_PATHS = [
  "src", "contracts", "tools", "fixtures", "tests/fixtures",
  "docs/agent-driven-v1/cp-a0",
  ...LANE_RUNTIME_FILES,
] as const;

/**
 * The bytes of the classic materialization fix: WHAT THE COPY MUST HOLD, and WHAT IT HELD.
 *
 * The expectation is the **reviewed current identity** (an external review pinned those
 * bytes and passed them); the historical round E bytes are kept as a **record**, because
 * a copy that still carries them is STALE and saying so is more useful than saying
 * "different". Both live in `nl011-v2-materialize-fix-identity.ts`, which the driver
 * imports too — one authority, so the preparation and the driver cannot drift apart and
 * refuse a round for a reason that has nothing to do with the round.
 *
 * These digests are NOT read from the tree: the preparation observes what the copy
 * actually holds and writes both numbers into the sheet, and the driver compares the
 * sheet against its own constant, so a sheet can never agree with itself.
 */

/** The paths of the two files of the classic fix, relative to the checkout. */
const MATERIALIZE_FIX_PATHS = {
  comparison_identity: "src/host/materialize/comparison-identity.ts",
  materialize_service: "src/host/materialize/materialize-service.ts",
} as const;

/**
 * The catalog fixture of the round.
 *
 * The default catalog of the Host resolves exactly one project, and its descriptor is a
 * fixture of the checkout. The v2 runtime hands its own Host an EMPTY catalog, so the
 * catalog of this round is a TEST composition and it is named here, byte for byte.
 */
const CATALOG_FIXTURE = { project_id: "d1-30s", descriptor: "fixtures/d1-30s/narralens.project.json" } as const;

/**
 * The reproducible ways to rebuild the frozen source.
 *
 * The base root of the previous rounds was a temporary directory (`/tmp/nl011-v2run.iwXHIy`)
 * and it is GONE — a restart took it away. The preparation does not fall back to a
 * substitute and does not pretend: it refuses with a decidable error and names the ways to
 * rebuild the source, each with the steps that produce the facts the round needs.
 *
 * None of these options is "run the round anyway with whatever is there". The bytes the
 * round runs against have to be the bytes that were frozen, and the freeze is signed by an
 * independent acceptance — never by the implementation lane that builds the round.
 */
const SOURCE_OPTIONS = {
  lost: {
    base_root: "/tmp/nl011-v2run.iwXHIy",
    observed_at: "2026-12-10",
    how_it_was_lost: "the directory was under /tmp and the machine was restarted",
    evidence: "ls -d /tmp/nl011-v2run.iwXHIy -> No such file or directory; ls -d /tmp/nl011-* -> No such file or directory",
  },
  options: [
    {
      id: "rebuild-the-classic-base-root",
      what: "rebuild the same base root from this checkout, so the round reads a ledger that really holds the migration facts",
      steps: [
        "mkdir -p <base>/repo <base>/runtime <base>/bin <base>/scripts",
        "copy this checkout into <base>/repo (src, contracts, tests/fixtures, package.json, tsconfig.json)",
        "write <base>/bin/claude as a shim that execs <base>/repo/tests/fixtures/fake-runner.mjs — a local fixture, never a credential and never a network",
        "start the classic Host on it: NARRALENS_DB_PATH=<base>/runtime/host.sqlite NARRALENS_PORT=39417 PATH=<base>/bin:$PATH node --import tsx src/host/start.ts (nl011-re-e03-start-classic.sh)",
        "migrate the d1-30s fixture into an activated project — the `migration` row in state 'reported' is what the preparation reads",
        "settle ONE comparison at the migration baseline: a proposal job that really ran, so its comparison is in the ledger (nl011-re-e04-facts.mjs, nl011-re-e05-materialize.mjs)",
        "stop the Host (nl011-re-e07-stop.sh) and keep <base>/runtime/host.sqlite",
      ],
      then: "point the preparation at it: NL011_BASE_ROOT=<base> node --import tsx nl011-v2-materialize-host-prepare.ts prepare",
      facts_the_round_needs: [
        "a `migration` row in state 'reported' (migration_id, project_id, target_project_id, plan_json.source_revision)",
        "a settled `job` row of the source project whose provider_receipt_json carries the comparison at that source_revision",
        "the one `host_media_budget` row (capacity 1)",
      ],
    },
    {
      id: "use-another-ledger-that-really-holds-those-facts",
      what: "any other ledger that holds the same three facts may be the base — it does not have to be the same file",
      how_to_check: "the preparation reads them and refuses the ledger when they are not there: readMigrationFacts throws NO_TERMINAL_MIGRATION_IN_THE_LEDGER, findSourceComparison throws NO_SOURCE_COMPARISON_AT_THE_MIGRATION_BASELINE, readBudget finds no row",
      checked_and_refused: {
        ledger: "var/live-title-binding-check/host.sqlite",
        migration_rows: 0,
        host_media_budget: "the table does not exist",
        materialization_rows: 0,
        job_rows: 113,
        verdict: "NOT a substitute: it holds no migration facts and no budget row, so the round would have no migration to replay against",
      },
    },
  ],
  forbidden: [
    "reusing another lane's isolated root as a mutable source",
    "writing `independently_frozen: true` from the implementation lane — only an independent acceptance may sign it",
    "running the round against a ledger prepared with placeholder data and calling that a pass",
  ],
} as const;

/** The roots the round must not touch: the classic example's materials and ledger, and the
 *  source fixture the migration read. */
function originalRoots(): string[] {
  return [
    join(BASE, "repo", "var"),
    join(BASE, "runtime", "host.sqlite"),
    join(CHECKOUT, "fixtures", "d1-30s"),
  ];
}

/** A manifest of a tree: every file's path, size and content hash, sorted. The SQLite
 *  sidecars are reported apart — a read-only connection moves their mtime and they carry
 *  no durable content. */
function manifest(roots: string[]): string {
  const lines: string[] = [];
  const walk = (root: string): void => {
    let stat;
    try { stat = lstatSync(root); } catch { lines.push(`${root}\tMISSING_ROOT`); return; }
    if (!stat.isDirectory()) {
      lines.push(`${root}\t${stat.size}\t${sha256(root)}`);
      return;
    }
    const entries = readdirSync(root, { withFileTypes: true }).sort((left, right) => left.name < right.name ? -1 : 1);
    for (const entry of entries) {
      if (entry.name.endsWith("-shm") || entry.name.endsWith("-wal")) continue;
      walk(join(root, entry.name));
    }
  };
  for (const root of roots) walk(root);
  return lines.sort().join("\n") + "\n";
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * The diagnostic material of the round, written into the round's own source root.
 *
 * Two files: a flat 320x180 colour picture at thirty frames a second and a 48 kHz tone,
 * both three seconds long. They are made with the same local tools the Host probes with,
 * so the Host's own probe accepts them, and their frame counts are MEASURED here with
 * ffprobe — the same way the Host measures them — so the sheet states the measured
 * numbers and not the numbers the writer expected.
 *
 * The audio is a PCM WAV: the registry's media validator accepts exactly one audio
 * stream, and a PCM stream is the one a WAV always carries.
 */
function writeDiagnosticMedia(sourceRoot: string): {
  display_name: string; kind: "video" | "audio"; bytes: number; sha256: string; duration_frames: number;
}[] {
  const seconds = 3;
  const frames = seconds * 30;
  const ff = (args: string[]): void => {
    const result = spawnSync("ffmpeg", ["-nostdin", "-hide_banner", "-v", "error", ...args], { encoding: "utf8" });
    if (result.status !== 0) {
      throw new Error(`PRECONDITION_MISSING:ffmpeg:${result.stderr ?? "the media tool refused the request"}`);
    }
  };
  const video = join(sourceRoot, "acceptance-video.mp4");
  const audio = join(sourceRoot, "acceptance-narration.wav");
  ff(["-f", "lavfi", "-i", `color=c=0x185a88:s=320x180:r=30:d=${seconds}`,
    "-threads", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", video]);
  ff(["-f", "lavfi", "-i", `sine=frequency=430:sample_rate=48000:duration=${seconds}`,
    "-threads", "1", "-c:a", "pcm_s16le", audio]);
  const measuredVideo = probeVideoFrames(video);
  const measuredAudio = probeAudioFrames(audio);
  if (measuredVideo !== frames || measuredAudio !== frames) {
    throw new Error(`PRECONDITION_MISSING:the diagnostic media carry ${measuredVideo}/${measuredAudio} frames,`
      + ` expected ${frames} of each`);
  }
  return [
    {
      display_name: "acceptance-video.mp4", kind: "video", bytes: statSync(video).size,
      sha256: sha256(video), duration_frames: measuredVideo,
    },
    {
      display_name: "acceptance-narration.wav", kind: "audio", bytes: statSync(audio).size,
      sha256: sha256(audio), duration_frames: measuredAudio,
    },
  ];
}

/** The frames of one video, measured with the Host's own tool. */
function probeVideoFrames(path: string): number {
  const result = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames",
    "-show_entries", "stream=nb_read_frames", "-of", "json", path], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`PRECONDITION_MISSING:ffprobe:${result.stderr ?? "the probe refused"}`);
  const parsed = JSON.parse(result.stdout) as { streams?: { nb_read_frames?: string }[] };
  return Number(parsed.streams?.[0]?.nb_read_frames ?? "0");
}

/** The frames of one audio file at thirty frames a second, measured with the Host's own tool. */
function probeAudioFrames(path: string): number {
  const result = spawnSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries",
    "stream=duration_ts,time_base", "-of", "json", path], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`PRECONDITION_MISSING:ffprobe:${result.stderr ?? "the probe refused"}`);
  const parsed = JSON.parse(result.stdout) as { streams?: { duration_ts?: string; time_base?: string }[] };
  const stream = parsed.streams?.[0];
  const duration = Number(stream?.duration_ts ?? "0");
  const [baseNum = 1, baseDen = 1] = String(stream?.time_base ?? "1/1").split("/").map(Number);
  // The Host's own rule: the frames of an audio file are its duration in the time base
  // of the stream, carried to thirty frames a second.
  return Math.ceil((duration * 30 * baseNum) / baseDen);
}

/**
 * The execution manifest of the source.
 *
 * One line per file: the path RELATIVE to the source root, the size and the content
 * hash. The paths are relative because the manifest travels: a list of absolute paths
 * would name the machine it was written on and nothing else.
 */
function sourceManifest(root: string, relatives: readonly string[]): string {
  const lines: string[] = [];
  const walk = (relative: string): void => {
    const absolute = join(root, relative);
    let stat;
    try { stat = lstatSync(absolute); } catch { return; }
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for (const entry of readdirSync(absolute).sort()) walk(join(relative, entry));
      return;
    }
    if (!stat.isFile()) return;
    lines.push(`${relative}\t${stat.size}\t${sha256(absolute)}`);
  };
  for (const relative of relatives) walk(relative);
  return lines.sort().join("\n") + "\n";
}

/** The migration facts, read out of the copied ledger. */
interface MigrationFacts {
  readonly migration_id: string;
  readonly source_project_id: string;
  readonly target_project_id: string;
  readonly source_revision: number;
}

function readMigrationFacts(dbPath: string): MigrationFacts {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db.prepare(
      "SELECT migration_id, project_id, target_project_id, state, plan_json FROM migration WHERE state = 'reported' ORDER BY created_at DESC LIMIT 1",
    ).get() as { migration_id: string; project_id: string; target_project_id: string; state: string; plan_json: string } | undefined;
    if (row === undefined) throw new Error("NO_TERMINAL_MIGRATION_IN_THE_LEDGER");
    const plan = JSON.parse(row.plan_json) as { source_revision: number };
    return {
      migration_id: row.migration_id,
      source_project_id: row.project_id,
      target_project_id: row.target_project_id,
      source_revision: plan.source_revision,
    };
  } finally { db.close(); }
}

/** The recorded comparison of the source project, at the migration's own baseline.
 *
 * It is read out of the LEDGER, not out of `var/proposal-comparisons`: a comparison this
 * Host settled is answered by its job row, and the files hold only the comparisons that
 * predate that settlement. The source comparison of this round was settled by a real
 * proposal job, so the job row is where it is.
 */
function findSourceComparison(dbPath: string, facts: MigrationFacts): string {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db.prepare(
      "SELECT comparison_id, provider_receipt_json FROM job WHERE project_id = ? AND comparison_id IS NOT NULL AND state = 'succeeded' ORDER BY updated_at DESC",
    ).all(facts.source_project_id) as { comparison_id: string; provider_receipt_json: string }[];
    for (const row of rows) {
      let receipt: { comparison?: { project_id?: unknown; base_revision?: unknown } };
      try { receipt = JSON.parse(row.provider_receipt_json); } catch { continue; }
      const comparison = receipt.comparison;
      if (comparison === undefined) continue;
      if (comparison.project_id !== facts.source_project_id) continue;
      if (comparison.base_revision !== facts.source_revision) continue;
      return row.comparison_id;
    }
    throw new Error("NO_SOURCE_COMPARISON_AT_THE_MIGRATION_BASELINE");
  } finally { db.close(); }
}

/** The one media budget of the ledger: the row that is the authority. */
function readBudget(dbPath: string): { id: number; capacity: number; source: string }[] {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare("SELECT id, capacity, source FROM host_media_budget").all() as
      { id: number; capacity: number; source: string }[];
  } finally { db.close(); }
}

/**
 * Where the loader of the copy resolves to.
 *
 * The copy is isolated only if the packages it loads are the packages of the copy. The
 * audit of the links says the links stay inside; this asks the resolver itself, from the
 * copy's own `package.json`, where the loader the round starts with really is. A path
 * outside the copy would mean the copy still reaches the tree it was copied from.
 */
function probeResolution(repo: string): { package: string; resolved: string; inside: boolean; error: string } {
  const probe = spawnSync(process.execPath, ["--input-type=module", "-e",
    "import { createRequire } from 'node:module';"
    + "const require = createRequire(process.argv[1]);"
    + "console.log(require.resolve('tsx'));",
    join(repo, "package.json")], { cwd: repo, encoding: "utf8" });
  const text = (probe.stdout ?? "").trim();
  if (probe.status !== 0 || text.length === 0) {
    return { package: "tsx", resolved: "", inside: false, error: (probe.stderr ?? "").trim().slice(0, 400) };
  }
  return {
    package: "tsx",
    resolved: text,
    inside: text.startsWith(`${repo}/`),
    error: "",
  };
}

/** How many job rows the ledger already holds. The round's own jobs are the ones after it. */
function countJobs(dbPath: string): number {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db.prepare("SELECT COUNT(*) AS n FROM job").get() as { n?: number } | undefined;
    return Number(row?.n ?? 0);
  } finally { db.close(); }
}

function prepare(): void {
  const missingPaths = [join(BASE, "repo"), join(BASE, "runtime", "host.sqlite"),
    join(BASE, "repo", "var", "migrations"), VENDOR].filter((path) => !existsSync(path));
  if (missingPaths.length > 0) {
    // The frozen source is not there. The preparation refuses — a decidable failure with
    // its own reason — and it names the ways to rebuild the source instead of running
    // the round against whatever happens to be around.
    console.error(`PRECONDITION_MISSING: ${missingPaths.join(", ")}`);
    console.error("");
    console.error("The frozen source of the round is not there. The preparation refuses: it does");
    console.error("not substitute another ledger, it does not prepare placeholders, and it does");
    console.error("not sign the source freeze — only an independent acceptance may do that.");
    console.error("");
    console.error("the reproducible options, with their evidence:");
    console.log(JSON.stringify(SOURCE_OPTIONS, null, 1));
    writeFileSync(join(CHECKOUT, "docs", "execution", "nl-011-queue-recovery", "nl011-v2-source-options.json"),
      JSON.stringify(SOURCE_OPTIONS, null, 1) + "\n");
    process.exitCode = 2;
    return;
  }
  const prep = process.env.NL011_PREP_ROOT === undefined
    ? mkdtempSync(join(tmpdir(), "nl011-v2host."))
    : resolve(process.env.NL011_PREP_ROOT);
  mkdirSync(prep, { recursive: true, mode: 0o700 });
  const repo = join(prep, "repo");
  const runtime = join(prep, "runtime");
  mkdirSync(repo, { recursive: true });
  mkdirSync(runtime, { recursive: true });

  for (const path of COPY_PATHS) {
    const from = join(CHECKOUT, path);
    if (!existsSync(from)) continue;
    const to = join(repo, path);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to, { recursive: true, dereference: false, preserveTimestamps: true });
  }
  // The dependencies are COPIED, not shared.
  //
  // A link into the shared tree of this checkout is not an isolated copy: that tree is
  // writable by every lane on the machine, and a digest of its files can only DETECT a
  // change of it — it cannot make it immutable, and it cannot close the window between
  // the last check and the moment a module is loaded. So the tree is materialized here:
  // pnpm's layout is copied with its links VERBATIM, so the relative links still resolve
  // inside the copy, and the audit that follows says whether every one of them does.
  //
  // Whatever is at the place is REPLACED, never accepted. A preparation that is run
  // again over the same root finds the tree of the previous run there — and a root
  // that was prepared by an older version of this script finds a LINK to the shared
  // tree. Neither is silently kept: `lstat` tells the two apart, the link is removed
  // (the tree it points at is not touched), and the copy is made again.
  const modules = join(CHECKOUT, "node_modules");
  let dependencyTree: ReplacedModules | null = null;
  if (existsSync(modules)) {
    dependencyTree = replaceWithMaterializedCopy(modules, join(repo, "node_modules"));
    if (!dependencyTree.verified) {
      console.error(`PRECONDITION_MISSING: the materialized dependency tree is not independent`
        + ` (${dependencyTree.escaping} escaping link(s), ${dependencyTree.broken} broken link(s))`);
      process.exitCode = 2;
      return;
    }
  }
  // The proof that the copy resolves its OWN packages: the loader the round starts with
  // has to be found inside the copy, and not in the tree it was copied from. This is
  // asked EVERY time, whether the tree was there already or not.
  const resolution = probeResolution(repo);
  if (!resolution.inside) {
    console.error(`PRECONDITION_MISSING: the copy resolves ${resolution.package} outside of itself`
      + ` (${resolution.resolved.length > 0 ? resolution.resolved : resolution.error})`);
    process.exitCode = 2;
    return;
  }
  // The materials of the stopped classic example: the migrated tree, the recorded
  // comparisons and the snapshots.
  cpSync(join(BASE, "repo", "var"), join(repo, "var"), { recursive: true, dereference: false, preserveTimestamps: true });
  // The one physical SQLite: the classic ledger that already holds the migration facts.
  cpSync(join(BASE, "runtime", "host.sqlite"), join(runtime, "host.sqlite"), { preserveTimestamps: true });

  // The deterministic runner shim.
  //
  // The classic example put a `claude` on its PATH that is really the repository's own
  // fixture runner (`tests/fixtures/fake-runner.mjs`): a local, deterministic program that
  // answers with the frozen fixtures and never reaches a network. The round needs the same
  // thing — a leg that does reach the agent CLI must reach a local fixture and not a paid
  // service — so the shim is written here, pointing at the COPY's own fixture.
  const shim = join(prep, "bin", "claude");
  mkdirSync(dirname(shim), { recursive: true });
  writeFileSync(shim, `#!/bin/sh\nexec node "${join(repo, "tests", "fixtures", "fake-runner.mjs")}" "$@"\n`, { mode: 0o755 });
  chmodSync(shim, 0o755);

  // The runtime execution closure of the copy.
  //
  // The manifest of `src/` and `contracts/` says which SOURCE the round was built from.
  // It does not say what the round EXECUTES: the copy runs its own modules, loads a
  // dependency tree out of a shared `node_modules`, spawns the runner shim, and runs under
  // one Node. So the closure is collected from the copy itself — every file of it, the
  // links that decide which packages it gets, the resolved package closure with the digest
  // of every file inside it, the shim and the fixture it executes, and the Node.
  //
  // The collector only reads. What it finds is written to a file, and the sheet pins that
  // file's digest — so the driver can recompute the closure later and refuse a copy that
  // changed after the preparation.
  const closure = collectClosure({ root: repo, shim: { path: shim } });
  // The copy has to be ISOLATED before it is pinned. The closure is asked the same
  // questions the driver asks it with, so a copy that the driver would refuse later is
  // refused HERE — and it is not pinned at all.
  const isolationVerdict = judgeClosureIsolation({ entries: closure.entries, root: repo });
  const coverageVerdict = judgeClosureCoverage({
    entries: closure.entries,
    required_files: REQUIRED_CLOSURE_FILES,
    required_packages: REQUIRED_STATIC_PACKAGES,
    required_node_version: process.version,
  });
  if (!isolationVerdict.ok || !coverageVerdict.ok) {
    console.error("PRECONDITION_MISSING: the copy is not isolated: "
      + [...isolationVerdict.reasons, ...coverageVerdict.reasons].join("; "));
    process.exitCode = 2;
    return;
  }
  const closurePath = join(prep, "execution-closure.txt");
  writeFileSync(closurePath, closure.text);

  const facts = readMigrationFacts(join(runtime, "host.sqlite"));
  const sourceComparisonId = findSourceComparison(join(runtime, "host.sqlite"), facts);
  const stamp = Date.now();

  // ---- the composition of the round, stated explicitly -----------------------------------
  //
  // The round is a TEST composition and the sheet says so: the catalog fixture it uses,
  // the budget of the ledger it reads, the runner it is allowed to spawn, the local
  // assets it registers (none) and the classic fix bytes it needs. Every one of them is
  // written down, so the driver can check the bytes and refuse a round that would not be
  // the round it was planned to be.
  const ledger = join(runtime, "host.sqlite");
  const budgetRows = readBudget(ledger);
  const preExistingJobs = countJobs(ledger);
  const catalogDescriptor = join(repo, CATALOG_FIXTURE.descriptor);
  if (!existsSync(catalogDescriptor)) throw new Error(`PRECONDITION_MISSING:${catalogDescriptor}`);
  const observedFix = {
    comparison_identity: sha256(join(repo, MATERIALIZE_FIX_PATHS.comparison_identity)),
    materialize_service: sha256(join(repo, MATERIALIZE_FIX_PATHS.materialize_service)),
  };
  // The delivery root of the round: it is named here, inside the acceptance root, and
  // the driver uses the sheet's value — never a leftover configuration of an earlier
  // round, and never the formal delivery root.
  const deliveryRoot = join(runtime, "deliveries");
  mkdirSync(deliveryRoot, { recursive: true });
  // The diagnostic material of the round.
  //
  // The created-task and the created-preview chains are chains of REAL assets: the
  // storyboard's picture shots have to name a registered VIDEO, and a preview without a
  // registered narration has no subtitles to show. The round therefore registers two
  // files that are made HERE, in the round's own source root, and the sheet names them —
  // the driver registers exactly what the sheet names, and the Host's own registry
  // hashes, probes and stores them.
  //
  // The media are the smallest honest ones: a flat 320x180 colour picture at 30 fps and
  // a 48 kHz tone, both three seconds long, so the narration and the picture carry the
  // same ninety frames at thirty frames a second. The frame counts are MEASURED here with
  // the same tools the Host probes with, and the measured numbers are what the sheet
  // states.
  const localAssetSource = join(runtime, "local-assets", "source");
  const localAssetStorage = join(runtime, "local-assets", "storage");
  mkdirSync(localAssetSource, { recursive: true, mode: 0o700 });
  mkdirSync(localAssetStorage, { recursive: true, mode: 0o700 });
  chmodSync(localAssetSource, 0o700);
  chmodSync(localAssetStorage, 0o700);
  const diagnosticMedia = writeDiagnosticMedia(localAssetSource);
  // The execution manifest of the source: a FILE, so that the driver can hash the very
  // bytes it later reads and can refuse a manifest that was swapped after the fact.
  const manifestPath = join(prep, "execution-manifest.txt");
  writeFileSync(manifestPath, sourceManifest(CHECKOUT, [
    "src", "contracts", "docs/agent-driven-v1/cp-a0", "fixtures/d1-30s",
  ]));
  const sheet = buildSheet({
    shared_db: ledger,
    acceptance_root: runtime,
    source_project_id: facts.source_project_id,
    target_project_id: facts.target_project_id,
    source_comparison_id: sourceComparisonId,
    replay_idempotency_key: boundedIdempotencyKey("replay", `replay|${stamp}`),
    materialize_idempotency_key: boundedIdempotencyKey("materialize", `materialize|${stamp}`),
    proposal_id: null,
    vendor_root: VENDOR,
    // The pin of the source the acceptance root was built from. `independently_frozen`
    // is FALSE on purpose: the bytes are waiting for an independent acceptance, and a
    // round that writes may not carry an unfrozen source.
    source_pin: {
      // The base root is the CANDIDATE: the base root whose ledger holds the facts the
      // round replays against. It is not this checkout — the checkout is where the code
      // comes from, and the code is pinned by the closure below.
      base_root: BASE,
      manifest_path: manifestPath,
      manifest_sha256: sha256(manifestPath),
      independently_frozen: false,
      frozen_by: null,
      // The identity of the candidate, derived from its root and its ledger: the same
      // bytes are the same candidate, and a rebuild with other bytes is another one.
      candidate_id: candidateIdentity(BASE, sha256(ledger)),
      // The runtime execution closure of the isolated copy: the bytes the round runs.
      closure_root: repo,
      closure_manifest_path: closurePath,
      closure_manifest_sha256: sha256(closurePath),
    },
    composition: {
      catalog: [{
        project_id: CATALOG_FIXTURE.project_id,
        descriptor: catalogDescriptor,
        descriptor_sha256: sha256(catalogDescriptor),
      }],
      budget: { rows: budgetRows.length, capacity: budgetRows[0]?.capacity ?? 0, source: budgetRows[0]?.source ?? "none" },
      local_assets: {
        source_root: join(runtime, "local-assets", "source"),
        storage_root: join(runtime, "local-assets", "storage"),
        registered: diagnosticMedia.length,
        diagnostic_media: diagnosticMedia,
      },
      runner_shim: { path: shim, sha256: sha256(shim) },
      delivery_root: deliveryRoot,
      materialize_fix: {
        comparison_identity_sha256: observedFix.comparison_identity,
        materialize_service_sha256: observedFix.materialize_service,
        expected_comparison_identity_sha256: MATERIALIZE_FIX_CURRENT["src/host/materialize/comparison-identity.ts"],
        expected_materialize_service_sha256: MATERIALIZE_FIX_CURRENT["src/host/materialize/materialize-service.ts"],
      },
      ledger_sha256: sha256(ledger),
      pre_existing_jobs: preExistingJobs,
    },
  });
  writeFileSync(join(prep, "acceptance-inputs.json"), JSON.stringify(sheet, null, 1) + "\n");

  // The "before" manifest of the roots the round must not touch.
  const evidence = join(prep, "evidence");
  mkdirSync(evidence, { recursive: true });
  writeFileSync(join(evidence, "original-roots.before.txt"), manifest(originalRoots()));
  writeFileSync(join(evidence, "preparation.json"), JSON.stringify({
    prep_root: prep, repo, runtime, vendor_root: VENDOR, base_root: BASE,
    copied: COPY_PATHS, materials: ["var/", "runtime/host.sqlite"],
    sheet, facts, source_comparison_id: sourceComparisonId,
    // The frozen ledger: the copy's own hash, so that a later comparison against the
    // original tells "the copy drifted" from "the original moved".
    ledger_sha256: sha256(join(runtime, "host.sqlite")),
    // The deterministic runner: a local fixture, never a credential and never a network.
    runner_shim: { path: shim, sha256: sha256(shim), runner: join(repo, "tests", "fixtures", "fake-runner.mjs") },
    // The pin of the source, and the fact that nobody has frozen it yet.
    source_pin: sheet.source_pin,
    source_manifest_sha256: sheet.source_pin.manifest_sha256,
    execution_manifest: { path: manifestPath, sha256: sheet.source_pin.manifest_sha256 },
    // The runtime execution closure of the copy: the bytes the round really executes.
    execution_closure: {
      path: closurePath,
      sha256: sheet.source_pin.closure_manifest_sha256,
      root: repo,
      entries: closure.entries.length,
      files: closure.files,
      packages: closure.packages.length,
      node: process.version,
      // The packages the closure resolved, with the version each one was loaded at.
      resolved_packages: closure.packages.map((entry) => `${entry.name}@${entry.version}`),
    },
    // The dependency tree of the copy: MATERIALIZED, not shared. The source is named so
    // that a reader can see where the copy came from, and the audit says that every link
    // of the copy stays inside it.
    dependency_tree: dependencyTree === null ? null : {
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
      // What was at the place before the copy: a leftover tree of an earlier
      // preparation, or a link into the shared tree. It was REPLACED, not accepted.
      replaced: dependencyTree.replaced,
      // The resolver's own answer: where the loader of the round really is.
      resolution,
      // The two verdicts the preparation asked the closure with, before it pinned it.
      isolation_verdict: { ok: isolationVerdict.ok, reasons: isolationVerdict.reasons },
      coverage_verdict: { ok: coverageVerdict.ok, reasons: coverageVerdict.reasons },
    },
    // The candidate this preparation read: its identity, its root and the ledger it
    // read. These are the bytes the round replays against.
    candidate: {
      id: sheet.source_pin.candidate_id,
      base_root: BASE,
      ledger: ledger,
      ledger_sha256: sha256(ledger),
      migration_id: facts.migration_id,
      source_comparison_id: sourceComparisonId,
    },
    delivery_root: deliveryRoot,
    // The composition the sheet states. It is a TEST composition.
    composition: sheet.composition,
    // The classic fix bytes: what the copy holds and what round E froze.
    materialize_fix: {
      observed: observedFix,
      // The historical round E bytes stay in the record; the expectation is the
      // reviewed current identity.
      frozen_by_round_e: MATERIALIZE_FIX_HISTORICAL,
      expected_current: MATERIALIZE_FIX_CURRENT,
      observed_state: {
        comparison_identity: classifyMaterializeFixDigest(
          "src/host/materialize/comparison-identity.ts", observedFix.comparison_identity),
        materialize_service: classifyMaterializeFixDigest(
          "src/host/materialize/materialize-service.ts", observedFix.materialize_service),
      },
      matches: observedFix.comparison_identity === MATERIALIZE_FIX_CURRENT["src/host/materialize/comparison-identity.ts"]
        && observedFix.materialize_service === MATERIALIZE_FIX_CURRENT["src/host/materialize/materialize-service.ts"],
    },
    pre_existing_jobs: preExistingJobs,
    at: new Date().toISOString(),
  }, null, 1) + "\n");

  console.log(`the acceptance root is prepared: ${prep}`);
  console.log(`  sheet      : ${join(prep, "acceptance-inputs.json")}`);
  console.log(`  migration  : ${facts.migration_id} (${facts.source_project_id} -> ${facts.target_project_id})`);
  console.log(`  comparison : ${sourceComparisonId}`);
  console.log(`  composition: catalog ${sheet.composition.catalog.map((entry) => entry.project_id).join(", ")}`
    + `, budget ${sheet.composition.budget.rows} row(s) of capacity ${sheet.composition.budget.capacity}`
    + `, ${sheet.composition.pre_existing_jobs} pre-existing job row(s)`);
  console.log(`  source pin : ${sheet.source_pin.base_root} (frozen: ${String(sheet.source_pin.independently_frozen)})`);
  console.log(`  candidate  : ${sheet.source_pin.candidate_id}`);
  console.log(`  closure    : ${closurePath} (${closure.entries.length} entries, ${closure.packages.length} packages, node ${process.version})`);
  console.log(`  dep tree   : ${dependencyTree === null ? "NOT MATERIALIZED"
    : `${dependencyTree.target} (${dependencyTree.files} files, ${dependencyTree.links} links, ${dependencyTree.escaping} escaping)`}`);
  console.log(`  resolution : ${resolution.package} → ${resolution.resolved.length > 0 ? resolution.resolved : resolution.error}`
    + ` (inside the copy: ${String(resolution.inside)})`);
  console.log(`  fix bytes  : ${observedFix.comparison_identity === MATERIALIZE_FIX_CURRENT["src/host/materialize/comparison-identity.ts"]
    && observedFix.materialize_service === MATERIALIZE_FIX_CURRENT["src/host/materialize/materialize-service.ts"]
    ? "the reviewed current identity" : "NOT the reviewed current identity — "
      + describeMaterializeFixState("src/host/materialize/materialize-service.ts", observedFix.materialize_service)}`);
  console.log("");
  console.log("run the round with:");
  console.log(`  cd ${repo} && NL011_PREP_ROOT=${prep} NL011_ACCEPTANCE_EXECUTE=1 \\`);
  console.log("    node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts");
}

function cleanup(): void {
  const prep = process.env.NL011_PREP_ROOT === undefined ? "" : resolve(process.env.NL011_PREP_ROOT);
  if (prep === "") { console.error("NL011_PREP_ROOT is not set: there is nothing to clean."); process.exitCode = 2; return; }
  const evidence = join(prep, "evidence");
  mkdirSync(evidence, { recursive: true });
  const before = join(evidence, "original-roots.before.txt");
  const after = join(evidence, "original-roots.after.txt");
  writeFileSync(after, manifest(originalRoots()));
  const unchanged = existsSync(before) && readFileSync(before, "utf8") === readFileSync(after, "utf8");
  writeFileSync(join(evidence, "cleanup.json"), JSON.stringify({
    prep_root: prep, original_roots_unchanged: unchanged,
    original_roots: originalRoots(), at: new Date().toISOString(),
  }, null, 1) + "\n");
  console.log(unchanged ? "the original roots are unchanged" : "THE ORIGINAL ROOTS CHANGED");
  if (process.env.NL011_KEEP_PREP === "1") {
    console.log(`the acceptance root is kept: ${prep}`);
    return;
  }
  rmSync(prep, { recursive: true, force: true });
  console.log(`the acceptance root is removed: ${prep}`);
}

if (MODE === "prepare") {
  prepare();
} else if (MODE === "cleanup") {
  cleanup();
} else {
  console.log("NL-011 · the isolated v2 Host driver · PREPARATION PLAN (nothing was written)");
  console.log("");
  console.log(`  base example : ${BASE}`);
  console.log(`  checkout     : ${CHECKOUT}`);
  console.log(`  vendor root  : ${VENDOR}`);
  console.log(`  prep root    : ${process.env.NL011_PREP_ROOT ?? "(a fresh mktemp)"}`);
  console.log("");
  console.log("  prepare would copy the checkout into <prep>/repo, MATERIALIZE the");
  console.log("  dependency tree into it — a link into the shared tree of the working");
  console.log("  checkout is not an isolated copy — copy the classic example's");
  console.log("  var/ into it and its ledger into <prep>/runtime, read the migration facts");
  console.log("  out of that ledger and write <prep>/acceptance-inputs.json.");
  console.log("");
  console.log("  the sheet it would write states the composition of the round explicitly —");
  console.log("  it is a TEST composition, not a product default:");
  console.log(`    catalog     : ${CATALOG_FIXTURE.project_id} → ${CATALOG_FIXTURE.descriptor}`);
  console.log(`    budget      : the one host_media_budget row of the copied ledger`);
  console.log(`    local assets: registered 2 (the round's own diagnostic picture and narration)`);
  console.log("                <prep>/runtime/local-assets/source, written and measured here");
  console.log("    runner      : a local fixture runner, never a credential and never a network");
  console.log("    delivery    : <prep>/runtime/deliveries, named by the sheet and inside the");
  console.log("                  acceptance root — never a leftover configuration");
  console.log("    fix bytes   : the two files round E froze, observed and expected");
  console.log("    source pin  : the execution manifest of the checkout, `independently_frozen`");
  console.log("                  FALSE until an independent acceptance has frozen those bytes");
  console.log("");
  const baseMissing = [join(BASE, "repo"), join(BASE, "runtime", "host.sqlite"),
    join(BASE, "repo", "var", "migrations"), VENDOR].filter((path) => !existsSync(path));
  if (baseMissing.length > 0) {
    console.log("  PRECONDITION_MISSING — the frozen source is not there:");
    for (const path of baseMissing) console.log(`    ${path}`);
    console.log("");
    console.log("  prepare would REFUSE. The reproducible options, with their evidence:");
    console.log(JSON.stringify(SOURCE_OPTIONS, null, 1));
  }
}
