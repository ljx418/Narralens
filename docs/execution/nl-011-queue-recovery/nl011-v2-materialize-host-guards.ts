/**
 * NL-011 · the isolated v2 Host driver · the guards, as pure functions.
 *
 * The driver may only start a round that is safe to start: a pinned local runner, an
 * isolated root that owns everything the round writes, a catalog fixture that is the one
 * it says it is, a port nobody is using, and a source whose bytes an independent
 * acceptance has frozen. Every one of those is a refusal, and a refusal has to be
 * decidable without a Host, a database, a renderer or a network — otherwise the only way
 * to learn that a guard works is to run the thing it guards, which is exactly what the
 * guard is there to prevent.
 *
 * So the guards live here, over plain facts, and the driver observes the facts and asks.
 * The rules are the same rules the driver used to carry inline; what changed is that they
 * can be failed on purpose. Every rule below has a red twin in
 * `tests/agent-driven/integration/nl-011-v2-host-guards.test.ts`: a rule that cannot fail
 * proves nothing, and the ticket for this round is about proving that the round really
 * competes for the slot, not about assuming it.
 *
 * The rules here are the driver's own. The production rules they mirror are named where
 * they are mirrored: the media occupancy is `RevisionStore.#mediaOccupancy`, and the
 * admission's refusal is `RevisionStore.claimMediaJob`.
 */
import { dirname, resolve } from "node:path";

/** One verdict: ok, or the reasons why not. */
export interface GuardVerdict {
  readonly ok: boolean;
  readonly reasons: readonly string[];
}

const ok = (): GuardVerdict => ({ ok: true, reasons: [] });
const refused = (...reasons: string[]): GuardVerdict => ({ ok: false, reasons });

/**
 * Whether a value is a sha256 digest: sixty-four lowercase hexadecimal characters.
 *
 * A pin that is empty, that says `false`, that is a placeholder like sixty-four zeros or
 * that is a truncated digest is not a pin at all. A guard that compares two such strings
 * would compare garbage with garbage and call it a match, so the shape of the pin is
 * checked before the pin is used.
 */
export function isSha256Hex(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/**
 * The PATH the round runs under.
 *
 * The shim's own directory comes first and the ordinary system directories follow it, so
 * a child process that spawns `claude` runs the pinned shim. The system directories are
 * still there because the round needs ordinary tools; what they may NOT provide is the
 * runner, and that is checked separately — by asking the PATH which file would answer for
 * `claude` and refusing the round when it is not the pinned one.
 */
export const SANITIZED_PATH_TAIL = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

export function sanitizedPath(shimDirectory: string): string {
  return `${shimDirectory}:${SANITIZED_PATH_TAIL}`;
}

/** The facts about the runner shim, observed by the driver. */
export interface RunnerShimFacts {
  /** The path the sheet pins. Empty when the sheet names none. */
  readonly pinned_path: string;
  /** The digest the sheet pins. */
  readonly pinned_sha256: string;
  /** The digest of the file that is there, or null when there is no file. */
  readonly observed_sha256: string | null;
  /** Whether the file may be executed. */
  readonly executable: boolean;
  /** The file the PATH would run for `claude`, or null when nothing answers. */
  readonly resolved_on_path: string | null;
}

/**
 * The runner shim.
 *
 * A missing shim STOPS the round. It never falls back to a provider on the PATH: a leg
 * that reached a paid service would be a fact about the service and not about this Host,
 * and a missing shim is exactly the situation in which a fallback would quietly happen.
 *
 * The rule has four parts, and each of them can fail on its own: the sheet has to name a
 * shim, the file has to be there, it has to be the pinned bytes, it has to be runnable,
 * and the PATH has to answer for `claude` with THAT file.
 */
export function judgeRunnerShim(facts: RunnerShimFacts): GuardVerdict {
  const reasons: string[] = [];
  if (facts.pinned_path.length === 0) {
    return refused("the sheet names no runner shim");
  }
  if (!isSha256Hex(facts.pinned_sha256)) {
    reasons.push(`the pinned digest of the runner shim is not a sha256 (${facts.pinned_sha256})`);
  }
  if (facts.observed_sha256 === null) {
    reasons.push(`the runner shim is not there: ${facts.pinned_path}`);
  } else if (facts.observed_sha256 !== facts.pinned_sha256) {
    reasons.push(`the runner shim is not the pinned one: ${facts.observed_sha256} != ${facts.pinned_sha256}`);
  }
  if (!facts.executable) {
    reasons.push("the runner shim is not executable");
  }
  if (facts.resolved_on_path === null) {
    reasons.push("nothing on the PATH answers for claude");
  } else if (facts.resolved_on_path !== facts.pinned_path) {
    reasons.push(`claude resolves to ${facts.resolved_on_path}, not to the pinned shim`);
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/**
 * Whether a path is inside a root, after both have been resolved.
 *
 * The comparison is on the resolved paths and with a separator, so `/a/bc` is not inside
 * `/a/b` and a path that only shares a prefix is not inside the root.
 */
export function isInside(root: string, path: string): boolean {
  if (root.length === 0) return false;
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(path);
  return resolvedPath === resolvedRoot || resolvedPath.startsWith(`${resolvedRoot}/`);
}

/** One root the round writes, and the root it has to be inside. */
export interface RootContainment {
  readonly name: string;
  readonly path: string;
  readonly root: string;
}

/**
 * Whether a root is one of the production roots.
 *
 * A root is a production root when it IS inside one of them (it is a production path) or
 * when it CONTAINS one of them (it is the tree the production writes into). An isolated
 * root is neither: it is somewhere else entirely.
 */
export function isProductionRoot(candidate: string, productionRoots: readonly string[]): boolean {
  return productionRoots.some((root) => root.length > 0 && (isInside(root, candidate) || isInside(candidate, root)));
}

/**
 * The roots the round writes.
 *
 * Every one of them has to be inside the place it was given: the acceptance root for the
 * Host's own roots, the preparation root for the evidence. A root that is not named, or a
 * path that escaped it, is a refusal — that is the whole point of the isolated root.
 */
export function judgeRootContainment(pairs: readonly RootContainment[]): GuardVerdict {
  const reasons: string[] = [];
  if (pairs.length === 0) reasons.push("the round declares no root it writes");
  for (const pair of pairs) {
    if (pair.root.length === 0) {
      reasons.push(`${pair.name}: it has no root to be inside`);
      continue;
    }
    if (!isInside(pair.root, pair.path)) {
      reasons.push(`${pair.name}: ${pair.path} is not inside ${pair.root}`);
    }
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/** One entry of the catalog fixture, as observed. */
export interface CatalogEntryFacts {
  readonly project_id: string;
  readonly descriptor: string;
  readonly descriptor_sha256: string;
  /** Whether the descriptor file is there. */
  readonly exists: boolean;
  /** The digest of the descriptor that is there, or null when it is not. */
  readonly observed_sha256: string | null;
}

/**
 * The catalog fixture.
 *
 * The round's composition is a TEST composition and has to say so: the catalog it uses is
 * the fixture it names, byte for byte. An empty catalog would let the round claim it
 * resolved a project it never read, and a drifted descriptor would make the replay's
 * mapping proof a proof about different bytes.
 */
export function judgeCatalogFixture(entries: readonly CatalogEntryFacts[]): GuardVerdict {
  const reasons: string[] = [];
  if (entries.length === 0) reasons.push("the catalog fixture is empty");
  for (const entry of entries) {
    if (!isSha256Hex(entry.descriptor_sha256)) {
      reasons.push(`${entry.project_id}: the pinned digest of the descriptor is not a sha256 (${entry.descriptor_sha256})`);
      continue;
    }
    if (!entry.exists) {
      reasons.push(`${entry.project_id}: the descriptor is not there (${entry.descriptor})`);
      continue;
    }
    if (entry.observed_sha256 !== entry.descriptor_sha256) {
      reasons.push(`${entry.project_id}: the descriptor is not the pinned one (${entry.observed_sha256} != ${entry.descriptor_sha256})`);
    }
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/**
 * The trusted secret in the evidence.
 *
 * The operator secret and the agent token are written to the Host's own runtime root and
 * must never reach a file of the evidence, because the evidence is read by other people.
 */
export function judgeSecretScan(hits: readonly string[]): GuardVerdict {
  return hits.length === 0 ? ok() : refused(...hits.map((hit) => `a trusted secret reached ${hit}`));
}

/** One file the round pins by its bytes. */
export interface PinnedFileFacts {
  /** The name the sheet calls it by. */
  readonly name: string;
  /** The path it is at. */
  readonly path: string;
  /** The digest the sheet pins. */
  readonly pinned_sha256: string;
  /** The digest of the file that is there, or null when there is no file. */
  readonly observed_sha256: string | null;
}

/**
 * The pinned files, verified from their ACTUAL bytes.
 *
 * The rule is deliberately not "the sheet's two fields agree": that comparison is a
 * round's own sheet against itself, and a sheet that was written from a wrong or
 * placeholder file agrees with itself perfectly. What has to hold is that the file that
 * is really there hashes to the digest that was PINNED — and that the pin is a digest at
 * all. An empty pin, a pin that says `false`, a pin of sixty-four zeros and a pin of the
 * wrong file are all refused, each with its own reason.
 */
export function judgePinnedFiles(files: readonly PinnedFileFacts[]): GuardVerdict {
  const reasons: string[] = [];
  if (files.length === 0) reasons.push("the round pins no file at all");
  for (const file of files) {
    if (!isSha256Hex(file.pinned_sha256)) {
      reasons.push(`${file.name}: the pinned digest is not a sha256 (${file.pinned_sha256})`);
      continue;
    }
    if (file.observed_sha256 === null) {
      reasons.push(`${file.name}: the file is not there (${file.path})`);
      continue;
    }
    if (file.observed_sha256 !== file.pinned_sha256) {
      reasons.push(`${file.name}: the bytes are not the pinned ones (${file.observed_sha256} != ${file.pinned_sha256})`);
    }
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/** The isolated ledger of the round. */
export interface IsolatedLedgerFacts {
  /** The path of the ledger. */
  readonly path: string;
  /** The digest the sheet pins. */
  readonly pinned_sha256: string;
  /** The digest of the ledger that is there, or null when there is none. */
  readonly observed_sha256: string | null;
  /** Whether the ledger is inside the acceptance root it was given. */
  readonly inside_acceptance_root: boolean;
  /** Whether the acceptance root is a PRODUCTION root of this checkout. */
  readonly acceptance_root_is_production: boolean;
}

/**
 * The isolated ledger.
 *
 * The round reads one physical SQLite and writes to it, so the ledger has to be the copy
 * the preparation made and not the formal one. Two things prove that: the bytes are the
 * pinned ones, and the file is inside the acceptance root. A third thing refuses the
 * round outright: an acceptance root that IS a production root — the formal delivery
 * root, the formal database directory — is not an isolated root whatever its name says.
 */
export function judgeIsolatedLedger(facts: IsolatedLedgerFacts): GuardVerdict {
  const reasons: string[] = [];
  if (!isSha256Hex(facts.pinned_sha256)) {
    reasons.push(`the pinned digest of the ledger is not a sha256 (${facts.pinned_sha256})`);
  } else if (facts.observed_sha256 === null) {
    reasons.push(`the ledger is not there (${facts.path})`);
  } else if (facts.observed_sha256 !== facts.pinned_sha256) {
    reasons.push(`the ledger is not the pinned copy (${facts.observed_sha256} != ${facts.pinned_sha256})`);
  }
  if (!facts.inside_acceptance_root) {
    reasons.push(`the ledger is not inside the acceptance root (${facts.path})`);
  }
  if (facts.acceptance_root_is_production) {
    reasons.push("the acceptance root is a production root of this checkout");
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/** One entry of the execution manifest of the source. */
export interface ManifestEntry {
  /** The path, relative to the source root. */
  readonly path: string;
  readonly size: number;
  readonly sha256: string;
}

/** The execution manifest of the source, as observed. */
export interface ExecutionManifestFacts {
  /** The path of the manifest file. */
  readonly path: string;
  /** The digest the sheet pins for the manifest file. */
  readonly pinned_sha256: string;
  /** The digest of the manifest file that is there, or null when there is none. */
  readonly observed_sha256: string | null;
  /** The entries the manifest holds, as read from the file. */
  readonly entries: readonly ManifestEntry[];
  /** The files whose digests the manifest has to carry, and the digest each one has. */
  readonly required: readonly { readonly path: string; readonly sha256: string }[];
}

/**
 * The execution manifest.
 *
 * The manifest is the list of the source the round was built from. It is verified twice:
 * the manifest FILE has to be the pinned bytes (so the list cannot be swapped after the
 * preparation), and the list has to carry the digest of every file the round depends on
 * (so the list cannot be a list of something else).
 */
export function judgeExecutionManifest(facts: ExecutionManifestFacts): GuardVerdict {
  const reasons: string[] = [];
  if (!isSha256Hex(facts.pinned_sha256)) {
    reasons.push(`the pinned digest of the execution manifest is not a sha256 (${facts.pinned_sha256})`);
  } else if (facts.observed_sha256 === null) {
    reasons.push(`the execution manifest is not there (${facts.path})`);
  } else if (facts.observed_sha256 !== facts.pinned_sha256) {
    reasons.push(`the execution manifest is not the pinned one (${facts.observed_sha256} != ${facts.pinned_sha256})`);
  }
  const byPath = new Map(facts.entries.map((entry) => [entry.path, entry]));
  for (const required of facts.required) {
    const entry = byPath.get(required.path);
    if (entry === undefined) {
      reasons.push(`the execution manifest does not list ${required.path}`);
      continue;
    }
    if (!isSha256Hex(entry.sha256)) {
      reasons.push(`the execution manifest's digest of ${required.path} is not a sha256 (${entry.sha256})`);
      continue;
    }
    if (entry.sha256 !== required.sha256) {
      reasons.push(`the execution manifest carries ${required.path} as ${entry.sha256}, not ${required.sha256}`);
    }
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/** The delivery root of the round. */
export interface DeliveryRootFacts {
  /** The configured value, or null when nothing was configured. */
  readonly configured: string | null;
  /** The root the round will actually use. */
  readonly effective: string;
  /** The root the round is allowed to write in. */
  readonly acceptance_root: string;
  /** Whether the effective root is inside the acceptance root. */
  readonly inside_acceptance_root: boolean;
}

/**
 * The delivery root.
 *
 * The delivery root is where finished packages are written, and a leftover configuration
 * — the `NARRALENS_DELIVERY_ROOT` of an earlier round, pointing at a directory that no
 * longer exists or at the formal delivery root — would send this round's packages
 * somewhere the round does not own. So a configured root has to be inside the acceptance
 * root, and the root the round uses is always named by the round itself.
 */
export function judgeDeliveryRoot(facts: DeliveryRootFacts): GuardVerdict {
  const reasons: string[] = [];
  if (facts.configured !== null && facts.configured.length > 0 && !isInside(facts.acceptance_root, facts.configured)) {
    reasons.push(`a leftover delivery configuration points outside the isolated root (${facts.configured})`);
  }
  if (!facts.inside_acceptance_root) {
    reasons.push(`the delivery root is not inside the acceptance root (${facts.effective})`);
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/** The pin of the source. */
export interface SourcePinFacts {
  /** The root the source was taken from. */
  readonly base_root: string;
  /** The digest of the source manifest. */
  readonly manifest_sha256: string;
  /** Whether an independent acceptance has frozen the bytes of the source. */
  readonly independently_frozen: boolean;
  /** Who froze them, when they were frozen. */
  readonly frozen_by: string | null;
}

/**
 * The source pin.
 *
 * A pin that is not frozen may not carry a round that writes, and a pin that claims to
 * be frozen has to name who froze it: an unsigned freeze is not a freeze. The manifest
 * digest has to be a digest as well — the manifest is checked separately, against its
 * actual bytes.
 */
export function judgeSourcePin(facts: SourcePinFacts): GuardVerdict {
  const reasons: string[] = [];
  if (!isSha256Hex(facts.manifest_sha256)) {
    reasons.push(`the manifest digest of the source pin is not a sha256 (${facts.manifest_sha256})`);
  }
  if (!facts.independently_frozen) {
    reasons.push("the bytes of the source are not frozen by an independent acceptance");
  } else if (typeof facts.frozen_by !== "string" || facts.frozen_by.length === 0) {
    reasons.push("the source pin claims to be frozen but names nobody who froze it");
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/**
 * One entry of the runtime execution closure.
 *
 * The closure is the list of the bytes the round actually executes: the modules it
 * imports, the files it copies, the fixture runner it spawns, the dependency packages it
 * loads, the links that decide which copy of them it gets, and the Node that loads it
 * all. An entry names itself by KIND and KEY, and carries the rest of the line as its
 * VALUE — so two closures can be compared entry by entry, and a difference can be said
 * in words instead of in "the file changed".
 */
export interface ClosureEntry {
  readonly kind: "runtime" | "file" | "link" | "dep" | "depfile" | "shim" | "modules";
  readonly key: string;
  readonly value: string;
}

/**
 * The closure, read from a manifest.
 *
 * The format is one entry per line: `kind`, `key`, and the value, separated by tabs.
 * A line that does not have a kind and a key is not an entry and is skipped — but the
 * count of the skipped lines is not hidden, because a manifest that lost its content
 * would otherwise look like a manifest about something smaller.
 */
export function parseClosure(text: string): { entries: readonly ClosureEntry[]; skipped: number } {
  const entries: ClosureEntry[] = [];
  let skipped = 0;
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const parts = line.split("\t");
    const kind = parts[0] ?? "";
    const key = parts[1] ?? "";
    if (!["runtime", "file", "link", "dep", "depfile", "shim", "modules"].includes(kind) || key.length === 0) {
      skipped += 1;
      continue;
    }
    entries.push({ kind: kind as ClosureEntry["kind"], key, value: parts.slice(2).join("\t") });
  }
  return { entries, skipped };
}

/**
 * The closure of the round against the closure that was pinned.
 *
 * The freeze is only a freeze if a change AFTER the preparation is caught. So the pinned
 * closure and the closure that is on the disk now are compared entry by entry: an entry
 * that is gone, an entry that changed and an entry that appeared are three different
 * facts, and each of them is a refusal with its own reason.
 *
 * An empty pinned closure is a refusal too: a round that pins nothing cannot detect
 * anything.
 */
export function judgeExecutionClosure(
  pinned: readonly ClosureEntry[],
  observed: readonly ClosureEntry[],
): GuardVerdict {
  const reasons: string[] = [];
  if (pinned.length === 0) {
    return refused("the pinned execution closure is empty: nothing could be detected");
  }
  const keyOf = (entry: ClosureEntry): string => `${entry.kind} ${entry.key}`;
  const pinnedByKey = new Map(pinned.map((entry) => [keyOf(entry), entry]));
  const observedByKey = new Map(observed.map((entry) => [keyOf(entry), entry]));
  for (const [key, entry] of pinnedByKey) {
    const now = observedByKey.get(key);
    if (now === undefined) {
      reasons.push(`the execution closure lost ${key}`);
      continue;
    }
    if (now.value !== entry.value) {
      reasons.push(`the execution closure changed ${key}: ${entry.value} != ${now.value}`);
    }
  }
  for (const [key, entry] of observedByKey) {
    if (!pinnedByKey.has(key)) {
      reasons.push(`the execution closure gained ${key} (${entry.value})`);
    }
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/**
 * What the closure has to cover.
 *
 * A closure that is complete but narrow is still a hole: the round's own modules, the
 * scripts it copies, the fixture runner it spawns, the lockfile that says which
 * packages it loads and the packages themselves, and the Node that loads them. Each of
 * these is required by name, so a closure that forgot one is a refusal and not a
 * smaller closure.
 */
export interface ClosureCoverageFacts {
  readonly entries: readonly ClosureEntry[];
  /** The files the closure has to carry, by their path in the tree. */
  readonly required_files: readonly string[];
  /** The packages the closure has to carry. */
  readonly required_packages: readonly string[];
  /** The Node version the closure has to carry. */
  readonly required_node_version: string;
}

export function judgeClosureCoverage(facts: ClosureCoverageFacts): GuardVerdict {
  const reasons: string[] = [];
  const fileKeys = new Set(facts.entries.filter((entry) => entry.kind === "file").map((entry) => entry.key));
  for (const required of facts.required_files) {
    if (!fileKeys.has(required)) reasons.push(`the execution closure does not carry ${required}`);
  }
  const depKeys = new Set(facts.entries.filter((entry) => entry.kind === "dep").map((entry) => entry.key));
  for (const required of facts.required_packages) {
    if (!depKeys.has(required)) reasons.push(`the execution closure does not carry the package ${required}`);
  }
  // The dependency tree of the copy has to be a MATERIALIZED tree of the copy. A tree
  // that is a link into the tree of the working checkout is not isolated: every lane on
  // the machine may write to it, and a digest of its files can only detect a change of
  // it — it cannot make it immutable.
  const modules = facts.entries.find((entry) => entry.kind === "modules" && entry.key === "node_modules");
  if (modules === undefined) {
    reasons.push("the execution closure does not carry the materialized dependency tree of the copy");
  } else if (!modules.value.startsWith("materialized\t")) {
    reasons.push(`the dependency tree of the copy is not a materialized copy (${modules.value})`);
  } else {
    const escaping = modules.value.split("\t")[2] ?? "";
    if (!/^[0-9]+$/.test(escaping)) {
      reasons.push(`the dependency tree of the copy does not say how many of its links point out of the copy (${modules.value})`);
    } else if (Number(escaping) > 0) {
      reasons.push(`the dependency tree of the copy has ${escaping} link(s) that point out of the copy`);
    }
  }
  const runtime = facts.entries.find((entry) => entry.kind === "runtime");
  if (runtime === undefined) {
    reasons.push("the execution closure does not carry the Node runtime");
  } else {
    // The runtime entry carries the version and the path of the Node that loads the
    // closure. The version is what has to match the version the round was planned for.
    const version = runtime.value.split("\t")[0] ?? "";
    if (version !== facts.required_node_version) {
      reasons.push(`the execution closure carries the Node runtime as ${runtime.value}, not ${facts.required_node_version}`);
    }
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/**
 * What the closure has to stay inside.
 *
 * The copy runs its own modules and loads its own packages, and the closure has to say
 * so: every link it carries has to land inside the copy, and every package it resolved
 * has to be a package of the copy. A link that points at the tree of the working
 * checkout is a link that another lane can move between the last check and the load —
 * so it is a refusal, and it is named by the link.
 */
export interface ClosureIsolationFacts {
  readonly entries: readonly ClosureEntry[];
  /** The root of the copy the closure was collected from. */
  readonly root: string;
}

export function judgeClosureIsolation(facts: ClosureIsolationFacts): GuardVerdict {
  const reasons: string[] = [];
  const root = facts.root;
  if (root.length === 0) {
    return refused("the execution closure has no root to stay inside");
  }
  for (const entry of facts.entries) {
    if (entry.kind !== "link") continue;
    const target = entry.value;
    if (target.length === 0) {
      reasons.push(`the execution closure carries the link ${entry.key} without a target`);
      continue;
    }
    const resolved = target.startsWith("/")
      ? resolve(target)
      : resolve(resolve(root, dirname(entry.key)), target);
    if (!isInside(root, resolved)) {
      reasons.push(`the execution closure links ${entry.key} out of the copy (${target})`);
    }
  }
  for (const entry of facts.entries) {
    if (entry.kind !== "dep") continue;
    for (const resolution of entry.value.split(" | ")) {
      const parts = resolution.split("\t");
      const resolved = parts[1] ?? "";
      if (resolved.length === 0) {
        reasons.push(`the execution closure resolves the package ${entry.key} without a path`);
        continue;
      }
      if (resolved.startsWith("/") || resolved.split("/").includes("..")) {
        reasons.push(`the execution closure resolves the package ${entry.key} out of the copy (${resolved})`);
      }
    }
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/** One check of the preflight. */
export interface PreflightCheck {
  readonly name: string;
  readonly ok: boolean;
  /** When the check matters: a static check has to hold before the plan is printed, an
   *  execute check has to hold before anything is started. */
  readonly stage: "static" | "execute";
  readonly detail: string;
}

/**
 * The preflight, as a refusal.
 *
 * In plan mode only the static checks refuse: the plan is printed so that the execute
 * checks can be READ. In execute mode every failed check refuses, and the round does not
 * start. A check that could not be run is a failed check.
 */
export function judgePreflight(checks: readonly PreflightCheck[], execute: boolean): GuardVerdict {
  const reasons: string[] = [];
  for (const check of checks) {
    if (check.ok) continue;
    if (check.stage === "static" || execute) {
      reasons.push(`${check.name}: ${check.detail}`);
    }
  }
  return reasons.length === 0 ? ok() : refused(...reasons);
}

/**
 * The bounded close.
 *
 * The round's cleanup may not hang: a worker that will not stop must not keep the round
 * alive. The close is raced against a deadline and the answer is whether it settled in
 * time — a close that timed out is a fact the receipt carries, not a silence.
 */
export async function boundedClose(close: () => Promise<void>, ms: number): Promise<boolean> {
  let handle: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<"expired">((done) => {
    handle = setTimeout(() => done("expired"), ms);
  });
  try {
    const result = await Promise.race([
      close().then(() => "closed" as const).catch(() => "failed" as const),
      expiry,
    ]);
    return result === "closed";
  } finally {
    if (handle !== undefined) clearTimeout(handle);
  }
}

/**
 * The acceptance input sheet.
 *
 * Everything the round needs that is not a fact the Host can prove for itself is named
 * here. The sheet is read strictly: a field that is absent or of the wrong shape stops
 * the round before anything is started, because a half-read sheet is not a frozen input.
 */
export interface AcceptanceSheet {
  readonly format: "narralens.nl011-v2-acceptance-inputs@1";
  /** The one physical SQLite: the classic ledger that already holds the migration facts. */
  readonly shared_db: string;
  /** The directory that holds `shared_db`; the ledger is read from here, read-only. */
  readonly acceptance_root: string;
  readonly source_project_id: string;
  readonly target_project_id: string;
  readonly source_comparison_id: string;
  readonly replay_idempotency_key: string;
  readonly materialize_idempotency_key: string;
  /** Optional: the proposal of the replayed comparison. Absent means the first one. */
  readonly proposal_id: string | null;
  readonly vendor_root: string;
  /** The pin of the source the acceptance root was built from. */
  readonly source_pin: {
    readonly base_root: string;
    /** The path of the execution manifest of the source: the runtime execution closure. */
    readonly manifest_path: string;
    /** The digest of that manifest file. */
    readonly manifest_sha256: string;
    /** Whether an independent acceptance has frozen the bytes of the source. */
    readonly independently_frozen: boolean;
    readonly frozen_by: string | null;
    /** The identity of the candidate this sheet was prepared from. */
    readonly candidate_id: string;
    /** The tree the runtime execution closure was collected from: the isolated copy. */
    readonly closure_root: string;
    /** The runtime execution closure manifest: the bytes an independent reviewer signs. */
    readonly closure_manifest_path: string;
    readonly closure_manifest_sha256: string;
  };
  /** The composition of the round, stated explicitly. It is a TEST composition. */
  readonly composition: {
    readonly catalog: readonly { readonly project_id: string; readonly descriptor: string; readonly descriptor_sha256: string }[];
    readonly budget: { readonly rows: number; readonly capacity: number; readonly source: string };
    readonly local_assets: {
      readonly source_root: string;
      readonly storage_root: string;
      readonly registered: number;
      /**
       * The diagnostic material the round registers over the real local-material routes.
       *
       * The created-task and the created-preview chains are chains of REAL assets: a
       * storyboard that names no video and a brief that names no narration cannot be
       * prepared, and a preview without a narration has no subtitles to show. The sheet
       * names the files the round puts in the source root, and the round registers
       * exactly these.
       */
      readonly diagnostic_media: readonly {
        readonly display_name: string;
        readonly kind: "video" | "audio";
        readonly bytes: number;
        readonly sha256: string;
        readonly duration_frames: number;
      }[];
    };
    readonly runner_shim: { readonly path: string; readonly sha256: string };
    /** The delivery root of the round: it has to be inside the acceptance root. */
    readonly delivery_root: string;
    readonly materialize_fix: {
      readonly comparison_identity_sha256: string;
      readonly materialize_service_sha256: string;
      readonly expected_comparison_identity_sha256: string;
      readonly expected_materialize_service_sha256: string;
    };
    readonly ledger_sha256: string;
    readonly pre_existing_jobs: number;
  };
}

/** The result of reading a sheet. */
export interface SheetRead {
  readonly sheet: AcceptanceSheet | undefined;
  readonly errors: readonly string[];
}

/**
 * The strict reader of the sheet.
 *
 * It is a function over a parsed value, so the rule can be failed on purpose: a sheet
 * without the composition, or with a catalog that is not an array, is refused with the
 * name of the field that is wrong.
 */
export function readSheet(raw: unknown): SheetRead {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { sheet: undefined, errors: ["ACCEPTANCE_INPUT_SHEET_INVALID"] };
  }
  const value = raw as Record<string, unknown>;
  const errors: string[] = [];
  const text = (name: string): string => {
    const field = value[name];
    if (typeof field !== "string" || field.length === 0) {
      errors.push(`FIELD_INVALID:${name}`);
      return "";
    }
    return field;
  };
  const proposal = value.proposal_id;
  if (proposal !== undefined && proposal !== null && (typeof proposal !== "string" || proposal.length === 0)) {
    errors.push("FIELD_INVALID:proposal_id");
  }
  const object = <T>(name: string): T => {
    const field = value[name];
    if (typeof field !== "object" || field === null || Array.isArray(field)) {
      errors.push(`FIELD_INVALID:${name}`);
      return {} as T;
    }
    return field as T;
  };
  if (value.format !== "narralens.nl011-v2-acceptance-inputs@1") errors.push("FIELD_INVALID:format");
  const sheet: AcceptanceSheet = {
    format: "narralens.nl011-v2-acceptance-inputs@1",
    shared_db: text("shared_db"),
    acceptance_root: text("acceptance_root"),
    source_project_id: text("source_project_id"),
    target_project_id: text("target_project_id"),
    source_comparison_id: text("source_comparison_id"),
    replay_idempotency_key: text("replay_idempotency_key"),
    materialize_idempotency_key: text("materialize_idempotency_key"),
    proposal_id: typeof proposal === "string" ? proposal : null,
    vendor_root: text("vendor_root"),
    source_pin: object<AcceptanceSheet["source_pin"]>("source_pin"),
    composition: object<AcceptanceSheet["composition"]>("composition"),
  };
  const sourcePin = sheet.source_pin;
  if (typeof sourcePin?.manifest_path !== "string") errors.push("FIELD_INVALID:source_pin.manifest_path");
  if (typeof sourcePin?.manifest_sha256 !== "string") errors.push("FIELD_INVALID:source_pin.manifest_sha256");
  if (typeof sourcePin?.independently_frozen !== "boolean") errors.push("FIELD_INVALID:source_pin.independently_frozen");
  if (typeof sourcePin?.candidate_id !== "string" || sourcePin.candidate_id.length === 0) {
    errors.push("FIELD_INVALID:source_pin.candidate_id");
  }
  if (typeof sourcePin?.closure_root !== "string" || sourcePin.closure_root.length === 0) {
    errors.push("FIELD_INVALID:source_pin.closure_root");
  }
  if (typeof sourcePin?.closure_manifest_path !== "string") {
    errors.push("FIELD_INVALID:source_pin.closure_manifest_path");
  }
  if (typeof sourcePin?.closure_manifest_sha256 !== "string") {
    errors.push("FIELD_INVALID:source_pin.closure_manifest_sha256");
  }
  if (!Array.isArray(sheet.composition?.catalog)) errors.push("FIELD_INVALID:composition.catalog");
  if (typeof sheet.composition?.runner_shim?.sha256 !== "string") {
    errors.push("FIELD_INVALID:composition.runner_shim.sha256");
  }
  if (typeof sheet.composition?.delivery_root !== "string") {
    errors.push("FIELD_INVALID:composition.delivery_root");
  }
  if (typeof sheet.composition?.ledger_sha256 !== "string") {
    errors.push("FIELD_INVALID:composition.ledger_sha256");
  }
  if (typeof sheet.composition?.materialize_fix?.expected_comparison_identity_sha256 !== "string") {
    errors.push("FIELD_INVALID:composition.materialize_fix.expected_comparison_identity_sha256");
  }
  // The diagnostic material is read strictly: the round registers the files the sheet
  // names, so a sheet that names none, or names a file of the wrong kind, is refused
  // before the round starts.
  const media = sheet.composition?.local_assets?.diagnostic_media;
  if (!Array.isArray(media) || media.length === 0) {
    errors.push("FIELD_INVALID:composition.local_assets.diagnostic_media");
  } else {
    for (const entry of media as {
      display_name?: unknown; kind?: unknown; bytes?: unknown; sha256?: unknown; duration_frames?: unknown;
    }[]) {
      if (typeof entry.display_name !== "string" || entry.display_name.length === 0) {
        errors.push("FIELD_INVALID:composition.local_assets.diagnostic_media.display_name");
      }
      if (entry.kind !== "video" && entry.kind !== "audio") {
        errors.push("FIELD_INVALID:composition.local_assets.diagnostic_media.kind");
      }
      if (typeof entry.bytes !== "number" || !Number.isSafeInteger(entry.bytes) || entry.bytes < 1) {
        errors.push("FIELD_INVALID:composition.local_assets.diagnostic_media.bytes");
      }
      if (typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
        errors.push("FIELD_INVALID:composition.local_assets.diagnostic_media.sha256");
      }
      if (typeof entry.duration_frames !== "number" || !Number.isSafeInteger(entry.duration_frames)
        || entry.duration_frames < 1) {
        errors.push("FIELD_INVALID:composition.local_assets.diagnostic_media.duration_frames");
      }
    }
    const kinds = new Set((media as { kind: string }[]).map((entry) => entry.kind));
    if (!kinds.has("video")) errors.push("FIELD_INVALID:composition.local_assets.diagnostic_media.video");
    if (!kinds.has("audio")) errors.push("FIELD_INVALID:composition.local_assets.diagnostic_media.audio");
  }
  return errors.length === 0 ? { sheet, errors } : { sheet: undefined, errors };
}

/** What the preparation has to state to write a sheet. */
export interface SheetFacts {
  readonly shared_db: string;
  readonly acceptance_root: string;
  readonly source_project_id: string;
  readonly target_project_id: string;
  readonly source_comparison_id: string;
  readonly replay_idempotency_key: string;
  readonly materialize_idempotency_key: string;
  readonly proposal_id: string | null;
  readonly vendor_root: string;
  readonly source_pin: AcceptanceSheet["source_pin"];
  readonly composition: AcceptanceSheet["composition"];
}

/**
 * The sheet the preparation writes.
 *
 * It is built here and not in the preparation script, so that the thing that writes the
 * sheet and the thing that reads it are the same shape by construction — a round that
 * refused its own sheet would be a round that never starts.
 */
export function buildSheet(facts: SheetFacts): AcceptanceSheet {
  return {
    format: "narralens.nl011-v2-acceptance-inputs@1",
    shared_db: facts.shared_db,
    acceptance_root: facts.acceptance_root,
    source_project_id: facts.source_project_id,
    target_project_id: facts.target_project_id,
    source_comparison_id: facts.source_comparison_id,
    replay_idempotency_key: facts.replay_idempotency_key,
    materialize_idempotency_key: facts.materialize_idempotency_key,
    proposal_id: facts.proposal_id,
    vendor_root: facts.vendor_root,
    source_pin: facts.source_pin,
    composition: facts.composition,
  };
}
