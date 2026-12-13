/**
 * NL-011 · the isolated v2 Host driver · the runtime execution closure.
 *
 * A freeze is only a freeze if it covers the bytes that actually run. The round runs
 * INSIDE a copy of this checkout, and that copy loads modules, fixtures, a runner shim,
 * a dependency tree out of a shared `node_modules`, and a Node binary. A manifest that
 * lists `src/` and `contracts/` covers none of that: it names the parts of the round
 * that are easiest to freeze and says nothing about the parts that decide what the round
 * really executes.
 *
 * So this module collects the CLOSURE: every file of the copied tree the round runs, the
 * links that decide which copy of a package it gets, the resolved package closure with
 * the digest of every file inside it, the runner shim and the file it executes, and the
 * Node that loads it all. The collection is a pure function of the disk, and the driver
 * and the preparation both use it — so the list that is pinned and the list that is
 * observed come from ONE collector, and a difference between them is a real difference.
 *
 * The collector never writes. It reads bytes and hashes them.
 */
import { createHash } from "node:crypto";
import {
  existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { auditModuleTree } from "./nl011-v2-isolated-modules.mjs";
import type { ClosureEntry } from "./nl011-v2-materialize-host-guards.js";

/** The paths of the copied tree that the closure covers, relative to the copy's root.
 *
 *  The round's own modules are here because the round RUNS them: the driver, the
 *  preparation, the guards, the verdicts, the isolated Host helper and this collector.
 *  The lane's scripts are here because the preparation copies them and the round's
 *  evidence quotes them. The fixture runner is here because the runner shim executes it,
 *  and the lockfile is here because the lockfile is what says which packages the tree
 *  loads. */
export const CLOSURE_PATHS: readonly string[] = [
  "src",
  "contracts",
  "fixtures/d1-30s",
  "tests/fixtures",
  "docs/agent-driven-v1/cp-a0",
  "docs/execution/nl-011-queue-recovery",
  "package.json",
  "pnpm-lock.yaml",
  "tsconfig.json",
];

/**
 * The files the closure has to carry, by name.
 *
 * The list is the minimum, not the whole closure: the whole closure is every file of the
 * copied tree. These are the files that a reader would point at to say "the round's own
 * code, the scripts it copies, the runner it spawns and the lockfile that pins the
 * packages it loads" — so a closure that missed one of them is refused by name.
 */
export const REQUIRED_CLOSURE_FILES: readonly string[] = [
  "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-preview-receipts.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-fix-identity.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-project-ledger.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-isolated-modules.mjs",
  "docs/execution/nl-011-queue-recovery/nl011-v2-isolated-modules.d.mts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-owned-roots.mjs",
  "docs/execution/nl-011-queue-recovery/nl011-v2-owned-roots.d.mts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs",
  "docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs",
  "docs/execution/nl-011-queue-recovery/tsconfig.driver.json",
  "docs/execution/nl-011-queue-recovery/nl011-re-e03-start-classic.sh",
  "docs/execution/nl-011-queue-recovery/nl011-re-e04-facts.mjs",
  "docs/execution/nl-011-queue-recovery/nl011-re-e05-materialize.mjs",
  "docs/execution/nl-011-queue-recovery/nl011-re-e07-stop.sh",
  "docs/execution/nl-011-queue-recovery/nl011-v2run-start-classic-host.sh",
  "docs/execution/nl-011-queue-recovery/nl011-v2run-start-v2-runtime.sh",
  "tests/fixtures/fake-runner.mjs",
  "package.json",
  "pnpm-lock.yaml",
  "tsconfig.json",
];

/**
 * The same list, named for what the preparation does with it.
 *
 * The preparation copies these files into the isolated tree and the closure has to carry
 * them: "the copy is missing a file" and "the closure does not mention a file" are the
 * same fact, said twice.
 */
export const LANE_RUNTIME_FILES: readonly string[] = REQUIRED_CLOSURE_FILES;

/**
 * The packages the closure has to carry whatever the import scan says.
 *
 * `tsx` is the loader the round is started with (`node --import tsx`): it is part of the
 * execution closure even though no source file imports it by name.
 */
export const REQUIRED_STATIC_PACKAGES: readonly string[] = ["tsx"];

/**
 * The paths the IMPORT SCAN reads.
 *
 * The closure covers the whole copied tree, but the packages the round loads are the
 * ones the SOURCE imports: the Host's own modules and the round's own modules. The
 * scripts of the lane are helpers that run outside the round, and the receipts are
 * prose; neither decides what the round executes.
 */
export const IMPORT_SCAN_PATHS: readonly string[] = [
  "src",
  "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-preview-receipts.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-fix-identity.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-project-ledger.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.ts",
  "docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts",
];

export interface ShimFacts {
  /** The shim itself: the file the PATH answers `claude` with. */
  readonly path: string;
  /** The file the shim executes. Read out of the shim when it is not given. */
  readonly target?: string;
}

/**
 * The file a runner shim executes, read out of the shim itself.
 *
 * The shim is a two-line program: it execs one program. Naming the target by reading the
 * shim means the closure does not depend on the collector and the preparation agreeing on
 * a convention — they read the same file.
 */
export function readShimFacts(shimPath: string): { readonly path: string; readonly target: string } {
  let text = "";
  try { text = readFileSync(shimPath, "utf8"); } catch { text = ""; }
  const match = /exec\s+node\s+"([^"]+)"/.exec(text);
  return { path: shimPath, target: match?.[1] ?? "" };
}

export interface ClosureOptions {
  /** The root of the tree the round runs in. */
  readonly root: string;
  /** The relative paths the closure covers. */
  readonly paths?: readonly string[];
  /** The runner shim and the file it executes, or null when the round has none. */
  readonly shim?: ShimFacts | null;
  /** The Node that runs the round. */
  readonly node?: { readonly version: string; readonly exec_path: string };
  /** The packages the closure starts from; the collector adds their dependencies. */
  readonly packages?: readonly string[];
}

export interface CollectedClosure {
  /** The entries, sorted, ready to be written as a manifest. */
  readonly entries: readonly ClosureEntry[];
  /** The manifest text: one entry per line, tab separated. */
  readonly text: string;
  /** The resolved packages of the runtime closure. */
  readonly packages: readonly { readonly name: string; readonly version: string; readonly resolved: string; readonly files: number }[];
  /** The files of the tree the closure covers. */
  readonly files: number;
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function sha256Text(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** The path of a file relative to the root, with `/` separators, so that a manifest
 *  written on one machine reads the same on another. A path that is OUTSIDE the root keeps
 *  its absolute form: the runner shim lives beside the copy, not inside it, and a
 *  `../..`-style key would depend on how deep the copy sits. */
function relativeTo(root: string, path: string): string {
  const rel = relative(root, path).split(sep).join("/");
  if (rel.length === 0 || rel.startsWith("../")) return path;
  return rel;
}

interface Walked {
  readonly files: string[];
  readonly links: string[];
}

/** Every file of a tree, sorted, with the symlinks reported apart. */
function walkFiles(root: string, relativePath: string, out: Walked): void {
  const absolute = join(root, relativePath);
  let stat;
  try { stat = lstatSync(absolute); } catch { return; }
  if (stat.isSymbolicLink()) {
    out.links.push(absolute);
    return;
  }
  if (stat.isFile()) {
    out.files.push(absolute);
    return;
  }
  if (!stat.isDirectory()) return;
  for (const entry of readdirSync(absolute).sort()) {
    walkFiles(root, join(relativePath, entry), out);
  }
}

/**
 * The packages the tree imports, by name.
 *
 * The scan is over the SOURCE files of the round, and it looks at bare specifiers only
 * — a relative import is a file of the closure already, and a `node:` import is the
 * runtime's own business. A bare specifier only counts when it RESOLVES: a sentence in
 * a message that happens to read `from "the original moved"` is not a package, and a
 * closure that chased it would drag a whole test tree into the runtime closure.
 */
export function importedPackages(root: string, paths: readonly string[]): string[] {
  const found = new Set<string>();
  const modulesRoot = join(root, "node_modules");
  const pattern = /(?:from|import|require)\s*\(?\s*["']([^"']+)["']/g;
  for (const relativePath of paths) {
    const collected: Walked = { files: [], links: [] };
    walkFiles(root, relativePath, collected);
    for (const item of collected.files) {
      if (!/\.(ts|tsx|mts|cts|mjs|cjs|js|jsx)$/.test(item)) continue;
      let text: string;
      try { text = readFileSync(item, "utf8"); } catch { continue; }
      pattern.lastIndex = 0;
      let match = pattern.exec(text);
      while (match !== null) {
        const specifier = match[1] ?? "";
        if (!specifier.startsWith(".") && !specifier.startsWith("/") && !specifier.startsWith("node:")) {
          const parts = specifier.split("/");
          const name = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0] ?? "";
          if (name.length > 0 && existsSync(join(modulesRoot, name))) found.add(name);
        }
        match = pattern.exec(text);
      }
    }
  }
  return [...found].sort();
}

/** The package name of a resolved package directory, out of its own package.json. */
function packageFacts(directory: string): { name: string; version: string; dependencies: string[] } {
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")); } catch { return { name: "", version: "", dependencies: [] }; }
  const value = (raw ?? {}) as Record<string, unknown>;
  const dependencies = new Set<string>();
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    const block = value[field];
    if (typeof block !== "object" || block === null) continue;
    for (const name of Object.keys(block as Record<string, unknown>)) dependencies.add(name);
  }
  return {
    name: typeof value.name === "string" ? value.name : "",
    version: typeof value.version === "string" ? value.version : "",
    dependencies: [...dependencies].sort(),
  };
}

/**
 * The dependency closure of the round.
 *
 * `node_modules` of the copy is a MATERIALIZED tree of its own — a copy of the shared
 * tree, with its relative links intact — so the packages it loads are the packages of
 * the copy. The closure is not "the node_modules directory": it is the RESOLVED
 * packages, with the digest of every file inside them, plus the links that decided
 * which copy of each package is used. A change inside the tree changes one of those
 * digests; a change of a link changes the link record.
 *
 * A package can be resolved from more than one place — the top level of the tree and
 * the sibling of a package that depends on it, which is the normal case in a pnpm tree
 * with peer dependencies. Every one of those resolutions is loaded, so every one of them
 * is pinned: the entry of a name carries ALL of its resolutions. One entry per name and
 * per resolution would let a resolution hide behind another one, because two entries
 * with the same key are one key.
 */
export function collectDependencies(root: string, seeds: readonly string[]): {
  entries: ClosureEntry[];
  packages: { name: string; version: string; resolved: string; files: number }[];
} {
  const entries: ClosureEntry[] = [];
  const packages: { name: string; version: string; resolved: string; files: number }[] = [];
  const modulesRoot = join(root, "node_modules");
  if (!existsSync(modulesRoot)) return { entries, packages };
  const modulesReal = safeRealpath(modulesRoot);
  const seen = new Set<string>();
  /** Every resolution of every package, by name. */
  const resolutions = new Map<string, Resolution[]>();
  const queue: { name: string; from: string }[] = seeds.map((name) => ({ name, from: modulesRoot }));
  while (queue.length > 0) {
    const item = queue.shift();
    if (item === undefined) break;
    const linkPath = join(item.from, item.name);
    if (!existsSync(linkPath)) continue;
    // The link is part of the closure: it decides WHICH copy of the package is loaded.
    const linkStat = lstatSync(linkPath);
    if (linkStat.isSymbolicLink()) {
      entries.push({ kind: "link", key: relativeTo(root, linkPath), value: readlinkSync(linkPath) });
    }
    const real = safeRealpath(linkPath);
    if (real === "") continue;
    if (seen.has(real)) continue;
    seen.add(real);
    const facts = packageFacts(real);
    const name = facts.name.length > 0 ? facts.name : item.name;
    const files: PackageFile[] = [];
    collectPackageFiles(real, files);
    const treeSha = sha256Text(files.map((file) => `${file.path}\t${file.size}\t${file.sha256}`).join("\n"));
    const resolved = modulesReal.length > 0 ? relativeTo(modulesReal, real) : real;
    const resolution: Resolution = { version: facts.version, resolved, treeSha, files };
    const list = resolutions.get(name) ?? [];
    list.push(resolution);
    resolutions.set(name, list);
    packages.push({ name, version: facts.version, resolved, files: files.length });
    // Where the dependencies of this package are looked up: next to the package itself.
    // A scoped package sits one directory deeper, so its siblings live one level up.
    const siblings = name.startsWith("@") ? dirname(dirname(real)) : dirname(real);
    for (const dependency of facts.dependencies) {
      queue.push({ name: dependency, from: siblings });
    }
  }

  // The entries: ONE per name, carrying every resolution of that name. The files are
  // merged the same way — the value of a file is the value it has in every resolution,
  // so a file that changed in the resolution that happens to come last is still a
  // change of the entry.
  for (const name of [...resolutions.keys()].sort()) {
    const list = resolutions.get(name) ?? [];
    const depValue = list
      .map((resolution) => `${resolution.version}\t${resolution.resolved}\t${resolution.treeSha}\t${resolution.files.length}`)
      .join(" | ");
    entries.push({ kind: "dep", key: name, value: depValue });
    const paths = [...new Set(list.flatMap((resolution) => resolution.files.map((file) => file.path)))].sort();
    for (const path of paths) {
      const value = list
        .map((resolution) => {
          const file = resolution.files.find((candidate) => candidate.path === path);
          return file === undefined ? "ABSENT" : `${file.size}\t${file.sha256}`;
        })
        .join(" | ");
      entries.push({ kind: "depfile", key: `${name}:${path}`, value });
    }
  }
  return { entries, packages };
}

/** One resolution of a package: where it was found, and the digest of its own tree. */
interface Resolution {
  readonly version: string;
  readonly resolved: string;
  readonly treeSha: string;
  readonly files: readonly PackageFile[];
}

/** One file of a package, with its digest. The digest is computed ONCE: the closure
 *  carries it twice — once inside the package's tree digest and once as its own entry —
 *  and hashing every file twice is what made the collection take half a minute. */
interface PackageFile {
  readonly path: string;
  readonly size: number;
  readonly sha256: string;
}

/** The files of a package, relative to the package root; the package's own
 *  `node_modules` is not part of it — those are the dependencies, pinned by themselves. */
function collectPackageFiles(root: string, files: PackageFile[]): void {
  const walk = (relativePath: string): void => {
    const absolute = join(root, relativePath);
    let stat;
    try { stat = lstatSync(absolute); } catch { return; }
    if (stat.isSymbolicLink()) return;
    if (stat.isFile()) {
      files.push({ path: relativePath.split(sep).join("/"), size: stat.size, sha256: sha256File(absolute) });
      return;
    }
    if (!stat.isDirectory()) return;
    if (relativePath === "node_modules") return;
    for (const entry of readdirSync(absolute).sort()) walk(join(relativePath, entry));
  };
  walk(".");
}

function statSize(path: string): number {
  try { return lstatSync(path).size; } catch { return 0; }
}

function safeRealpath(path: string): string {
  try { return realpathSync(path); } catch { return ""; }
}

/**
 * The closure of a tree.
 *
 * The result is sorted, so two closures of the same tree are byte for byte the same
 * text — which is what makes "the closure changed" a statement about the disk and not
 * about the order the collector happened to walk in.
 */
export function collectClosure(options: ClosureOptions): CollectedClosure {
  const root = resolve(options.root);
  const paths = options.paths ?? CLOSURE_PATHS;
  const entries: ClosureEntry[] = [];
  const node = options.node ?? { version: process.version, exec_path: process.execPath };

  // The runtime: the Node that loads everything else.
  entries.push({ kind: "runtime", key: "node", value: `${node.version}\t${node.exec_path}` });

  // The dependency tree of the copy.
  //
  // The copy is isolated only if its `node_modules` is a MATERIALIZED tree of its own:
  // a link into the tree of the working checkout is a tree every lane on the machine may
  // write to, and pinning its files can only DETECT a change of it — it cannot make the
  // tree immutable and it cannot close the window between the last check and the load.
  //
  // So the closure says which of the two it is. A materialized tree is carried as a
  // `modules` entry with the inventory of its links: how many there are, how many of
  // them point OUT of the copy, how many are broken, and the digest of the inventory.
  // A tree that is a link is carried as a `link` entry — and the guards refuse it.
  const modulesPath = join(root, "node_modules");
  try {
    const modulesStat = lstatSync(modulesPath);
    if (modulesStat.isSymbolicLink()) {
      entries.push({ kind: "link", key: "node_modules", value: readlinkSync(modulesPath) });
    } else if (modulesStat.isDirectory()) {
      const audit = auditModuleTree(root, modulesPath);
      entries.push({
        kind: "modules",
        key: "node_modules",
        value: `materialized\t${audit.links}\t${audit.escaping}\t${audit.broken}\t${audit.digest}`,
      });
    }
  } catch { /* there is no node_modules in this tree */ }

  // The files of the tree.
  for (const relativePath of paths) {
    const collected: Walked = { files: [], links: [] };
    walkFiles(root, relativePath, collected);
    for (const file of collected.files) {
      entries.push({ kind: "file", key: relativeTo(root, file), value: `${statSize(file)}\t${sha256File(file)}` });
    }
    for (const link of collected.links) {
      entries.push({ kind: "link", key: relativeTo(root, link), value: readlinkSync(link) });
    }
  }

  // The packages: the ones the tree imports, plus the loader, plus their dependencies.
  const seeds = [...new Set([...(options.packages ?? importedPackages(root, IMPORT_SCAN_PATHS)), ...REQUIRED_STATIC_PACKAGES])].sort();
  const dependencies = collectDependencies(root, seeds);
  entries.push(...dependencies.entries);

  // The runner shim and the file it executes: the shim is what the PATH answers with,
  // and the target is what really runs. The target is read out of the shim, so both the
  // preparation and the driver name the same file without agreeing on a convention.
  const shim = options.shim ?? null;
  if (shim !== null) {
    const facts = readShimFacts(shim.path);
    const given = shim.target ?? "";
    const target = given.length > 0 ? given : facts.target;
    const shimExists = existsSync(shim.path);
    const targetExists = target.length > 0 && existsSync(target);
    entries.push({
      kind: "shim",
      key: relativeTo(root, shim.path),
      value: `${shimExists ? sha256File(shim.path) : "MISSING"}\t${target}\t${targetExists ? sha256File(target) : "MISSING"}`,
    });
  }

  const sorted = [...entries].sort((left, right) => {
    const byKind = left.kind.localeCompare(right.kind);
    return byKind !== 0 ? byKind : left.key.localeCompare(right.key);
  });
  const text = sorted.map((entry) => `${entry.kind}\t${entry.key}\t${entry.value}`).join("\n") + "\n";
  return {
    entries: sorted,
    text,
    packages: dependencies.packages,
    files: sorted.filter((entry) => entry.kind === "file").length,
  };
}

/** The digest of the manifest text: the pin of the closure itself. */
export function closureDigest(text: string): string {
  return sha256Text(text);
}

/**
 * The identity of a candidate.
 *
 * A candidate is a base root plus the one ledger that holds the round's facts. Its
 * identity is derived from those two, so the candidate capture and the preparation say
 * the same thing about the same bytes — and a candidate that was rebuilt with different
 * bytes is a different candidate, not the same one with a new name.
 */
export function candidateIdentity(baseRoot: string, ledgerSha256: string): string {
  return `nl011-v2-candidate-${sha256Text(`${baseRoot}\n${ledgerSha256}`).slice(0, 16)}`;
}

/** The files of the closure, as the manifest entries the guards speak about. */
export function closureFileDigests(entries: readonly ClosureEntry[]): { path: string; size: number; sha256: string }[] {
  const files: { path: string; size: number; sha256: string }[] = [];
  for (const entry of entries) {
    if (entry.kind !== "file") continue;
    const parts = entry.value.split("\t");
    files.push({ path: entry.key, size: Number(parts[0] ?? "0"), sha256: parts[1] ?? "" });
  }
  return files;
}
