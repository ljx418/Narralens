/**
 * NL-011 · the isolated v2 Host driver · the runtime execution closure.
 *
 * A freeze is only a freeze if it covers the bytes that actually run AND if a change
 * after the preparation is caught. These are the controls of the second half: the round
 * runs inside a copy of the checkout, and that copy loads its own modules, a dependency
 * tree out of a shared `node_modules`, a runner shim and a fixture runner, under one Node.
 *
 * Each case is a control. The green case shows the collector sees the tree; its red twin
 * shows that a tree that changed — the driver, the fixture runner, a dependency, a file
 * that vanished, a file that appeared — is caught with the reason that names it. A rule
 * that cannot fail proves nothing, so every negative control states the reason it
 * expects, and a case that fails for a different reason is a failure of this test.
 *
 * The tree here is a FIXTURE, not the repository: a small tree with a driver file, a
 * fixture runner, one package under `node_modules` and a shim that execs the fixture.
 * The collector is the same collector the preparation and the driver use, so what these
 * cases prove about the fixture is what they prove about the real copy.
 */
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import {
  judgeClosureCoverage,
  judgeClosureIsolation,
  judgeExecutionClosure,
  parseClosure,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.js";
import {
  candidateIdentity,
  collectClosure,
  closureDigest,
  readShimFacts,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-freeze.js";
import { materializeModules } from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-isolated-modules.mjs";
import { auditModuleTree, replaceWithMaterializedCopy } from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-isolated-modules.mjs";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A small tree with the shape the round has: a driver, a fixture runner, one package
 *  and a shim that execs the fixture. */
function makeTree(): { root: string; driver: string; fixture: string; packageFile: string; shim: string } {
  const root = mkdtempSync(join(tmpdir(), "nl011-freeze-"));
  roots.push(root);
  const driver = join(root, "src", "driver.ts");
  const fixture = join(root, "tests", "fixtures", "fake-runner.mjs");
  const packageDir = join(root, "node_modules", "fake-pkg");
  const packageFile = join(packageDir, "index.js");
  const shim = join(root, "bin", "claude");
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "tests", "fixtures"), { recursive: true });
  mkdirSync(packageDir, { recursive: true });
  mkdirSync(join(root, "bin"), { recursive: true });
  writeFileSync(driver, "export const driver = 1;\n");
  writeFileSync(fixture, "process.stdout.write(\"{}\\n\");\n");
  writeFileSync(join(packageDir, "package.json"), JSON.stringify({ name: "fake-pkg", version: "1.0.0" }));
  writeFileSync(packageFile, "export const value = 1;\n");
  writeFileSync(shim, `#!/bin/sh\nexec node "${fixture}" "$@"\n`);
  return { root, driver, fixture, packageFile, shim };
}

function collect(root: string, shim: string) {
  return collectClosure({ root, paths: ["src", "tests/fixtures"], packages: ["fake-pkg"], shim: { path: shim } });
}

it("the closure of a tree is the same every time it is collected", () => {
  // GREEN: the collector is a pure function of the disk, so the list that is pinned and
  // the list that is observed can be compared byte for byte.
  const tree = makeTree();
  const first = collect(tree.root, tree.shim);
  const second = collect(tree.root, tree.shim);
  expect(second.text).toBe(first.text);
  expect(closureDigest(second.text)).toBe(closureDigest(first.text));
  // The text is the manifest: one entry per line, and it parses back into the entries.
  const parsed = parseClosure(first.text);
  expect(parsed.skipped).toBe(0);
  expect(parsed.entries.length).toBe(first.entries.length);
});

it("the closure carries the driver, the fixture runner, the package and the Node", () => {
  // GREEN: the closure names the round's own code, the file the runner shim executes,
  // the resolved package with the digest of every file inside it, and the Node.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const keys = closure.entries.map((entry) => `${entry.kind} ${entry.key}`);
  expect(keys).toContain("file src/driver.ts");
  expect(keys).toContain("file tests/fixtures/fake-runner.mjs");
  expect(keys).toContain("dep fake-pkg");
  expect(keys).toContain("depfile fake-pkg:index.js");
  expect(keys).toContain("shim bin/claude");
  expect(keys).toContain("runtime node");
  // The package is pinned with its version and the digest of its own tree.
  const dependency = closure.entries.find((entry) => entry.kind === "dep");
  expect(dependency?.value.startsWith("1.0.0\t")).toBe(true);
  // And the shim entry carries the digest of the file the shim executes.
  const shimEntry = closure.entries.find((entry) => entry.kind === "shim");
  expect(shimEntry?.value).toContain(tree.fixture);
  expect(shimEntry?.value.endsWith("MISSING")).toBe(false);
});

it("a driver that changed after the preparation is detected", () => {
  // RED: the copy's own driver is one byte different. The closure has to say so, by
  // name, and the round has to refuse.
  const tree = makeTree();
  const pinned = collect(tree.root, tree.shim);
  writeFileSync(tree.driver, "export const driver = 2;\n");
  const observed = collect(tree.root, tree.shim);
  const verdict = judgeExecutionClosure(pinned.entries, observed.entries);
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure changed file src/driver.ts");
});

it("a fixture runner that changed after the preparation is detected", () => {
  // RED: the file the runner shim executes changed. Both the file entry and the shim
  // entry (which carries the digest of the file it execs) have to move.
  const tree = makeTree();
  const pinned = collect(tree.root, tree.shim);
  writeFileSync(tree.fixture, "process.stdout.write(\"changed\\n\");\n");
  const observed = collect(tree.root, tree.shim);
  const verdict = judgeExecutionClosure(pinned.entries, observed.entries);
  expect(verdict.ok).toBe(false);
  const reasons = verdict.reasons.join(" ");
  expect(reasons).toContain("the execution closure changed file tests/fixtures/fake-runner.mjs");
  expect(reasons).toContain("the execution closure changed shim bin/claude");
});

it("a dependency that changed after the preparation is detected", () => {
  // RED: the pin of the dependency moved. The package's own file digest is the fact
  // that catches it — the version alone would not.
  const tree = makeTree();
  const pinned = collect(tree.root, tree.shim);
  writeFileSync(tree.packageFile, "export const value = 2;\n");
  const observed = collect(tree.root, tree.shim);
  const verdict = judgeExecutionClosure(pinned.entries, observed.entries);
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure changed depfile fake-pkg:index.js");
});

it("a file that disappeared after the preparation is detected", () => {
  // RED: the copy lost a file the round was going to run.
  const tree = makeTree();
  const pinned = collect(tree.root, tree.shim);
  rmSync(tree.driver);
  const observed = collect(tree.root, tree.shim);
  const verdict = judgeExecutionClosure(pinned.entries, observed.entries);
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure lost file src/driver.ts");
});

it("a file that appeared after the preparation is detected", () => {
  // RED: the copy grew a file the round did not sign for. A closure that only compares
  // what it knows would not see it.
  const tree = makeTree();
  const pinned = collect(tree.root, tree.shim);
  writeFileSync(join(tree.root, "src", "extra.ts"), "export const extra = 1;\n");
  const observed = collect(tree.root, tree.shim);
  const verdict = judgeExecutionClosure(pinned.entries, observed.entries);
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure gained file src/extra.ts");
});

it("a pinned closure of nothing detects nothing", () => {
  // RED: an empty pin is a refusal. A round that pins nothing cannot detect anything,
  // and a closure that lost its content must not look like a closure about something
  // smaller.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const verdict = judgeExecutionClosure([], closure.entries);
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the pinned execution closure is empty");
});

it("a closure that carries everything the round runs is accepted", () => {
  // GREEN: the coverage rule accepts a closure that carries the round's own files, the
  // packages and the Node.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const verdict = judgeClosureCoverage({
    entries: closure.entries,
    required_files: ["src/driver.ts", "tests/fixtures/fake-runner.mjs"],
    required_packages: ["fake-pkg"],
    required_node_version: process.version,
  });
  expect(verdict.ok).toBe(true);
});

it("a closure that misses the round's own file is refused", () => {
  // RED: the closure is complete about something else. The file is required BY NAME, so
  // the refusal names it.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const verdict = judgeClosureCoverage({
    entries: closure.entries,
    required_files: ["src/driver.ts", "src/verdicts.ts"],
    required_packages: ["fake-pkg"],
    required_node_version: process.version,
  });
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure does not carry src/verdicts.ts");
});

it("a closure that misses the package is refused", () => {
  // RED: the dependency tree is part of the closure, and a package that is not there is
  // a package the round would load from somewhere else.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const verdict = judgeClosureCoverage({
    entries: closure.entries,
    required_files: ["src/driver.ts"],
    required_packages: ["fake-pkg", "tsx"],
    required_node_version: process.version,
  });
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure does not carry the package tsx");
});

it("a closure without the Node runtime is refused", () => {
  // RED: the Node that loads the closure is part of the closure. A closure that does
  // not say which Node it is a closure about nothing.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const withoutRuntime = closure.entries.filter((entry) => entry.kind !== "runtime");
  const verdict = judgeClosureCoverage({
    entries: withoutRuntime,
    required_files: ["src/driver.ts"],
    required_packages: ["fake-pkg"],
    required_node_version: process.version,
  });
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure does not carry the Node runtime");
});

it("a closure that carries another Node version is refused", () => {
  // RED: the version is what has to match. The path of the Node is carried too, but
  // the version is the fact the round is planned against.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const verdict = judgeClosureCoverage({
    entries: closure.entries,
    required_files: ["src/driver.ts"],
    required_packages: ["fake-pkg"],
    required_node_version: "v0.0.0-not-a-node",
  });
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure carries the Node runtime as");
});

it("the shim's target is read out of the shim", () => {
  // GREEN: the shim says which program it runs, so nobody has to agree on a
  // convention for what the shim means.
  const tree = makeTree();
  const facts = readShimFacts(tree.shim);
  expect(facts.target).toBe(tree.fixture);
  expect(facts.path).toBe(tree.shim);
});

it("a shim that names no target is a MISSING target", () => {
  // RED: a shim that execs nothing cannot be pinned, so the entry says MISSING
  // instead of quietly pointing at nothing.
  const tree = makeTree();
  writeFileSync(tree.shim, "#!/bin/sh\nexec true\n");
  const closure = collect(tree.root, tree.shim);
  const shimEntry = closure.entries.find((entry) => entry.kind === "shim");
  expect(shimEntry?.value).toContain("MISSING");
});

it("the link that decides the dependency tree is part of the closure", () => {
  // GREEN: when the place of the dependency tree holds a LINK, the collector records
  // that link verbatim — the link is a fact, so a tree that is swapped is a different
  // closure. A real round REFUSES such a tree (the coverage gate wants a materialized
  // tree, the isolation gate wants every link to stay inside the copy); this test only
  // says what the collector records, so the refusal has something to read.
  const tree = makeTree();
  const shared = join(tree.root, "shared-modules");
  mkdirSync(shared, { recursive: true });
  rmSync(join(tree.root, "node_modules"), { recursive: true, force: true });
  symlinkSync(shared, join(tree.root, "node_modules"), "dir");
  const closure = collectClosure({
    root: tree.root,
    paths: ["src", "tests/fixtures"],
    packages: ["fake-pkg"],
    shim: { path: tree.shim },
  });
  const link = closure.entries.find((entry) => entry.kind === "link" && entry.key === "node_modules");
  expect(link).toBeDefined();
  expect(link?.value).toContain("shared-modules");
  // And collecting the same tree twice gives the same closure: the link's target is
  // read as it is written, the tree BEHIND the link is not followed here — the
  // packages are pinned by their own entries.
  const moved = collectClosure({
    root: tree.root,
    paths: ["src", "tests/fixtures"],
    packages: ["fake-pkg"],
    shim: { path: tree.shim },
  });
  expect(moved.text).toBe(closure.text);
});

it("a package that is resolved from two places is pinned by both of them", () => {
  // RED: a package can be resolved from the top level of the tree AND from the sibling
  // of a package that depends on it — the normal case in a pnpm tree with peer
  // dependencies. Both copies are loaded, so both have to be pinned, and a change in the
  // resolution that comes FIRST must not hide behind the one that comes last.
  const root = mkdtempSync(join(tmpdir(), "nl011-freeze-"));
  roots.push(root);
  const writePackage = (dir: string, manifest: unknown, body: string) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify(manifest));
    writeFileSync(join(dir, "index.js"), body);
  };
  writePackage(join(root, "shared", "fake-pkg"),
    { name: "fake-pkg", version: "1.0.0", dependencies: { other: "1.0.0" } },
    "export const value = 1;\n");
  writePackage(join(root, "vendor", "other"),
    { name: "other", version: "1.0.0", dependencies: { "fake-pkg": "1.0.0" } },
    "export const other = 1;\n");
  writePackage(join(root, "vendor", "fake-pkg"),
    { name: "fake-pkg", version: "1.0.1" },
    "export const value = 2;\n");
  mkdirSync(join(root, "node_modules"), { recursive: true });
  symlinkSync(join(root, "shared", "fake-pkg"), join(root, "node_modules", "fake-pkg"), "dir");
  symlinkSync(join(root, "vendor", "other"), join(root, "shared", "other"), "dir");

  const closure = collectClosure({ root, paths: [], packages: ["fake-pkg"], shim: { path: "" } });
  const dependency = closure.entries.find((entry) => entry.kind === "dep" && entry.key === "fake-pkg");
  // Both resolutions are in the one entry: the shared copy and the vendor copy.
  expect(dependency?.value.split(" | ").length).toBe(2);
  expect(dependency?.value).toContain("shared/fake-pkg");
  expect(dependency?.value).toContain("vendor/fake-pkg");
  const depfile = closure.entries.find((entry) => entry.kind === "depfile" && entry.key === "fake-pkg:index.js");
  expect(depfile?.value.split(" | ").length).toBe(2);

  // Now the FIRST resolution changes. The entry has to move, and the round has to
  // refuse — a resolution that hides behind another one is a hole in the freeze.
  writeFileSync(join(root, "shared", "fake-pkg", "index.js"), "export const value = 3;\n");
  const observed = collectClosure({ root, paths: [], packages: ["fake-pkg"], shim: { path: "" } });
  const verdict = judgeExecutionClosure(closure.entries, observed.entries);
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure changed depfile fake-pkg:index.js");
});

it("the closure carries the materialized dependency tree of the copy", () => {
  // GREEN: the dependency tree of the copy is its own tree, and the closure says so —
  // how many links it has, how many of them point out of the copy, and the digest of
  // its inventory. A tree that is a LINK into the tree of the working checkout is not
  // an isolated copy, and the closure says that too, as a link.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const modules = closure.entries.find((entry) => entry.kind === "modules" && entry.key === "node_modules");
  expect(modules).toBeDefined();
  expect(modules?.value.startsWith("materialized\t")).toBe(true);
  const parts = modules?.value.split("\t") ?? [];
  expect(parts[1]).toBe("0"); // the fixture tree has no links at all
  expect(parts[2]).toBe("0"); // and none of them points out of the copy
  expect(parts[4]).toMatch(/^[0-9a-f]{64}$/);
});

it("a closure that misses the materialized dependency tree is refused", () => {
  // RED: a closure without the tree of the copy is a closure about something else. The
  // tree is required BY NAME, so the refusal names it.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const withoutTree = closure.entries.filter((entry) => entry.kind !== "modules");
  const judged = captureRefusal(() => judgeClosureCoverage({
    entries: withoutTree,
    required_files: ["src/driver.ts"],
    required_packages: ["fake-pkg"],
    required_node_version: process.version,
  }));
  expect(judged.refusal?.message ?? "", "the closure must be refused by name, not crash the guard").toBe("");
  const verdict = judged.value!;
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure does not carry the materialized dependency tree");
});

it("a dependency tree whose links point out of the copy is refused", () => {
  // RED: a link that leaves the copy is a link another lane can move between the last
  // check and the load. The tree says how many of its links do that, and the guard
  // refuses the round when the number is not zero.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const escaping = closure.entries.map((entry) => entry.kind === "modules" && entry.key === "node_modules"
    // "materialized\t<links>\t<escaping>\t<broken>\t<digest>" — the third field is the
    // number of links that point out of the copy.
    ? { ...entry, value: `materialized\t3\t2\t0\t${"b".repeat(64)}` }
    : entry);
  const verdict = judgeClosureCoverage({
    entries: escaping,
    required_files: ["src/driver.ts"],
    required_packages: ["fake-pkg"],
    required_node_version: process.version,
  });
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the dependency tree of the copy has 2 link(s) that point out of the copy");
});

it("a link that points out of the copy is refused", () => {
  // RED: the closure has to stay inside the copy. A link whose target is the tree of
  // the working checkout is a link out of the copy, and it is named.
  const verdict = judgeClosureIsolation({
    entries: [{ kind: "link", key: "node_modules", value: "/mnt/c/workspace/shared/node_modules" }],
    root: "/prep/repo",
  });
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure links node_modules out of the copy");
});

it("a package that is resolved out of the copy is refused", () => {
  // RED: a package that resolves to a path outside the copy is a package the round does
  // not own. The resolution is the second field of the entry.
  const verdict = judgeClosureIsolation({
    entries: [{ kind: "dep", key: "fake-pkg", value: "1.0.0\t../shared/fake-pkg\t" + "a".repeat(64) + "\t1" }],
    root: "/prep/repo",
  });
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("the execution closure resolves the package fake-pkg out of the copy");
});

it("a closure that stays inside the copy is accepted", () => {
  // GREEN: the links of the tree are relative and land inside the copy, and every
  // package is resolved inside it.
  const tree = makeTree();
  const closure = collect(tree.root, tree.shim);
  const verdict = judgeClosureIsolation({ entries: closure.entries, root: tree.root });
  expect(verdict.ok).toBe(true);
});

it("the copy of a dependency tree keeps its links inside it", () => {
  // GREEN: the copy of a pnpm-shaped tree keeps its RELATIVE links, they still resolve
  // inside the copy, and the inventory of the copy is the inventory of the source — so
  // the copy is the same tree, in a place of its own.
  const source = mkdtempSync(join(tmpdir(), "nl011-modules-source-"));
  roots.push(source);
  const store = join(source, "node_modules", ".pnpm", "fake-pkg@1.0.0", "node_modules", "fake-pkg");
  mkdirSync(store, { recursive: true });
  writeFileSync(join(store, "package.json"), JSON.stringify({ name: "fake-pkg", version: "1.0.0" }));
  writeFileSync(join(store, "index.js"), "export const value = 1;\n");
  symlinkSync(".pnpm/fake-pkg@1.0.0/node_modules/fake-pkg", join(source, "node_modules", "fake-pkg"), "dir");

  const root = mkdtempSync(join(tmpdir(), "nl011-modules-copy-"));
  roots.push(root);
  const target = join(root, "repo", "node_modules");
  const materialized = materializeModules(join(source, "node_modules"), target);

  expect(materialized.verified).toBe(true);
  expect(materialized.escaping).toBe(0);
  expect(materialized.broken).toBe(0);
  expect(materialized.links).toBe(1);
  // The link of the copy is still RELATIVE — an absolute one would point back at the
  // tree the copy came from.
  expect(readlinkSync(join(target, "fake-pkg"))).toBe(".pnpm/fake-pkg@1.0.0/node_modules/fake-pkg");
  // And it resolves to a file that is really there, inside the copy.
  expect(existsSync(join(target, "fake-pkg", "index.js"))).toBe(true);
  // The inventory of the copy is the inventory of the source: the same tree, elsewhere.
  const sourceAudit = auditModuleTree(source, join(source, "node_modules"));
  expect(materialized.digest).toBe(sourceAudit.digest);
});

it("a leftover tree at the place of the dependency tree is replaced, not accepted", () => {
  // RED: the preparation may be run again over the same root, and then the tree of the
  // previous run is already there. A leftover tree is REPLACED — and a link into the
  // shared tree of the working checkout is replaced too, because that is exactly the
  // thing the materialization exists to remove. The shared tree is not touched.
  const source = mkdtempSync(join(tmpdir(), "nl011-modules-source-"));
  roots.push(source);
  const store = join(source, "node_modules", ".pnpm", "fake-pkg@1.0.0", "node_modules", "fake-pkg");
  mkdirSync(store, { recursive: true });
  writeFileSync(join(store, "package.json"), JSON.stringify({ name: "fake-pkg", version: "1.0.0" }));
  writeFileSync(join(store, "index.js"), "export const value = 1;\n");
  symlinkSync(".pnpm/fake-pkg@1.0.0/node_modules/fake-pkg", join(source, "node_modules", "fake-pkg"), "dir");

  // The shared tree: the place the copy must NOT point at.
  const shared = mkdtempSync(join(tmpdir(), "nl011-modules-shared-"));
  roots.push(shared);
  writeFileSync(join(shared, "marker.txt"), "the shared tree\n");
  const sharedBefore = readFileSync(join(shared, "marker.txt"), "utf8");

  const root = mkdtempSync(join(tmpdir(), "nl011-modules-copy-"));
  roots.push(root);
  const target = join(root, "repo", "node_modules");
  mkdirSync(dirname(target), { recursive: true });
  // A pre-existing LINK where the tree has to be — the hole a reused root leaves open.
  symlinkSync(shared, target, "dir");

  const replaced = replaceWithMaterializedCopy(join(source, "node_modules"), target);
  expect(replaced.replaced.exists).toBe(true);
  expect(replaced.replaced.is_link).toBe(true);
  expect(replaced.replaced.target).toBe(shared);
  // What is there now is a real directory of the copy, not a link any more.
  expect(lstatSync(target).isSymbolicLink()).toBe(false);
  expect(lstatSync(target).isDirectory()).toBe(true);
  expect(replaced.verified).toBe(true);
  expect(replaced.escaping).toBe(0);
  // And the shared tree was not written: the link was removed, the tree was not.
  expect(readFileSync(join(shared, "marker.txt"), "utf8")).toBe(sharedBefore);
  expect(existsSync(join(shared, "marker.txt"))).toBe(true);

  // Running it AGAIN over the same place replaces the tree of the previous run too.
  const again = replaceWithMaterializedCopy(join(source, "node_modules"), target);
  expect(again.replaced.exists).toBe(true);
  expect(again.replaced.is_link).toBe(false);
  expect(again.replaced.is_dir).toBe(true);
  expect(again.verified).toBe(true);
  expect(again.digest).toBe(replaced.digest);
});

it("the identity of a candidate is the identity of its bytes", () => {
  // GREEN: the same root and the same ledger are the same candidate; another ledger is
  // another candidate.
  const ledger = "a".repeat(64);
  expect(candidateIdentity("/base", ledger)).toBe(candidateIdentity("/base", ledger));
  expect(candidateIdentity("/base", ledger)).not.toBe(candidateIdentity("/base", "b".repeat(64)));
  expect(candidateIdentity("/base", ledger)).not.toBe(candidateIdentity("/other", ledger));
  expect(candidateIdentity("/base", ledger).startsWith("nl011-v2-candidate-")).toBe(true);
});

it("the collector never writes to the tree it collects", () => {
  // GREEN: the collector only reads. The bytes of the tree are the same before and
  // after, which is what makes the closure a fact about the disk.
  const tree = makeTree();
  const before = readFileSync(tree.driver, "utf8");
  const closure = collect(tree.root, tree.shim);
  expect(closure.entries.length).toBeGreaterThan(0);
  expect(readFileSync(tree.driver, "utf8")).toBe(before);
  expect(existsSync(join(tree.root, "src", "driver.ts"))).toBe(true);
});

/**
 * A call that must NOT crash, and the failure it made when it did.
 *
 * The guard has to REFUSE a closure that misses the materialized dependency tree, and it
 * has to say so by name. A guard that throws instead of refusing has not refused
 * anything, so the throw is caught here and the case asserts on it BY NAME: what the
 * reporter shows is the expectation that did not hold — with the failure's own message
 * in it — and not a case that crashed.
 */
function captureRefusal<T>(run: () => T): { value?: T; refusal?: Error } {
  try {
    return { value: run() };
  } catch (error) {
    return { refusal: error instanceof Error ? error : new Error(String(error)) };
  }
}
