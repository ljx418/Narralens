/**
 * NL-011 · the isolated v2 Host driver · the closure mutations.
 *
 * The freeze is only a freeze if a change AFTER the preparation is caught. These are the
 * red mutations that prove it, run against the REAL prepared copy:
 *
 *   A  the driver of the copy changed,
 *   B  the fixture runner the runner shim executes changed,
 *   C  the dependency pin of the copy changed (the lockfile),
 *   D  a package INSIDE the materialized dependency tree of the copy changed, and
 *   E  the dependency tree of the copy points back at the shared tree of the checkout.
 *
 * Each mutation is applied to the copy, the driver's PLAN is run against it, and the
 * PLAN has to REFUSE with a reason that names what changed. Then the bytes are put back
 * — byte for byte, verified by digest — and the PLAN is run again: it has to be green
 * again, so a refusal that was really "the copy is broken" and not "the freeze caught
 * it" is told apart from a refusal that was the right one.
 *
 * Nothing outside the prepared copy is written. The copy's dependency tree is its own
 * materialized tree, so mutation D changes a file of THAT tree, and mutation E moves
 * the tree aside and points the copy at the shared tree of the checkout — the shared
 * tree itself is never written.
 *
 *   usage: node nl011-v2-closure-mutations.mjs --prep <prep root>
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync, existsSync, readFileSync, readlinkSync, realpathSync, renameSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { auditModuleTree } from "./nl011-v2-isolated-modules.mjs";

const LANE = dirname(fileURLToPath(import.meta.url));
const CHECKOUT = resolve(LANE, "../../..");

function argOf(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && index + 1 < process.argv.length ? resolve(process.argv[index + 1]) : fallback;
}

const PREP = argOf("--prep", process.env.NL011_PREP_ROOT ?? "");
if (PREP === "" || !existsSync(join(PREP, "acceptance-inputs.json"))) {
  console.error("nl011-v2-closure-mutations.mjs --prep <prep root>");
  process.exitCode = 2;
} else {
  const REPO = join(PREP, "repo");
  const DRIVER = join(REPO, "docs", "execution", "nl-011-queue-recovery", "nl011-v2-materialize-host-driver.ts");
  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

  /** The driver's PLAN against the copy. It starts nothing. */
  const plan = () => {
    const run = spawnSync(process.execPath, ["--import", "tsx", DRIVER], {
      cwd: REPO,
      env: { ...process.env, NL011_PREP_ROOT: PREP },
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    const text = `${run.stdout ?? ""}${run.stderr ?? ""}`;
    const closure = text.split("\n").filter((line) => line.includes("execution closure"));
    return { exit: run.status, closure, refused: /FAIL \[static\]/.test(text) };
  };

  const results = [];
  const record = (name, before, after, mutated, restored, refused, closure) => {
    results.push({ name, sha_before: before, sha_after_mutation: after, restored, refused, closure });
    console.log(`[${name}] mutated=${String(after !== before ? "yes" : "no")} restored=${String(restored)}`
      + ` refused=${String(refused)}`);
    for (const line of closure) console.log(`    ${line.trim()}`);
  };

  /** A file mutation: the bytes are changed, the PLAN is run, the bytes are put back. */
  const mutateFile = (name, relative, change) => {
    const path = join(REPO, relative);
    const original = readFileSync(path);
    const before = sha(original);
    writeFileSync(path, change(original));
    const after = sha(readFileSync(path));
    const run = plan();
    writeFileSync(path, original);
    const restored = sha(readFileSync(path)) === before;
    const green = plan();
    record(name, before, after, true, restored, run.refused, run.closure);
    if (!restored) console.error(`  THE BYTES OF ${relative} WERE NOT RESTORED`);
    if (green.refused) console.error("  THE PLAN IS STILL RED AFTER THE RESTORATION");
    results[results.length - 1].green_after_restore = !green.refused;
  };

  // A — the driver of the copy.
  mutateFile("the driver of the copy changed", "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts",
    (bytes) => Buffer.concat([bytes, Buffer.from("\n// a mutation after the preparation\n", "utf8")]));

  // B — the fixture runner the shim executes.
  mutateFile("the fixture runner changed", "tests/fixtures/fake-runner.mjs",
    (bytes) => Buffer.concat([bytes, Buffer.from("\n// a mutation after the preparation\n", "utf8")]));

  // C — the dependency pin: the lockfile that says which versions the tree loads.
  mutateFile("the dependency pin changed", "pnpm-lock.yaml",
    (bytes) => Buffer.concat([bytes, Buffer.from("\n# a mutation after the preparation\n", "utf8")]));

  // D — a package INSIDE the materialized dependency tree of the copy.
  //     The tree is the copy's own, so a change of a file inside it is a change of the
  //     bytes the round loads. The package that is changed is not on the driver's own
  //     import path, so its change cannot be mistaken for "the copy is broken".
  {
    const name = "a package of the materialized dependency tree changed";
    const modules = join(REPO, "node_modules");
    const privatePackage = "react";
    const packageDir = realpathSync(join(modules, privatePackage));
    const readme = join(packageDir, "README.md");
    if (!existsSync(readme)) {
      console.error(`  THE MUTATION NEEDS ${readme}, WHICH IS NOT THERE`);
      process.exitCode = 1;
    } else {
      const original = readFileSync(readme);
      const before = sha(original);
      appendFileSync(readme, "\n// a mutation after the preparation\n");
      const after = sha(readFileSync(readme));
      const run = plan();
      writeFileSync(readme, original);
      const restored = sha(readFileSync(readme)) === before;
      const green = plan();
      record(name, before, after, true, restored, run.refused, run.closure);
      results[results.length - 1].green_after_restore = !green.refused;
      if (!restored) console.error("  THE BYTES WERE NOT RESTORED");
      if (green.refused) console.error("  THE PLAN IS STILL RED AFTER THE RESTORATION");
    }
  }

  // E — the dependency tree of the copy points back at the shared tree of the checkout.
  //     The materialized tree is moved aside (it is not written, it is MOVED) and a link
  //     to the shared tree takes its place. The driver still starts — the shared tree has
  //     the packages — so the refusal has to come from the freeze, not from a broken
  //     copy. The shared tree itself is never written.
  {
    const name = "the dependency tree points back at the shared work tree";
    const modules = join(REPO, "node_modules");
    const aside = join(PREP, "node_modules.materialized");
    const shared = join(CHECKOUT, "node_modules");
    const before = auditModuleTree(REPO, modules).digest;
    rmSync(aside, { recursive: true, force: true });
    renameSync(modules, aside);
    symlinkSync(shared, modules, "dir");
    const target = readlinkSync(modules);
    const after = sha(Buffer.from(target));
    const run = plan();
    unlinkSync(modules);
    renameSync(aside, modules);
    const restored = auditModuleTree(REPO, modules).digest === before;
    const green = plan();
    record(name, before, after, true, restored, run.refused, run.closure);
    results[results.length - 1].link_target = target;
    results[results.length - 1].green_after_restore = !green.refused;
    if (!restored) console.error("  THE MATERIALIZED TREE WAS NOT RESTORED");
    if (green.refused) console.error("  THE PLAN IS STILL RED AFTER THE RESTORATION");
  }

  const out = join(LANE, "nl011-v2-closure-mutations.json");
  writeFileSync(out, JSON.stringify({
    prep_root: PREP,
    at: new Date().toISOString(),
    driver: DRIVER,
    note: "the PLAN starts nothing; a refusal is a static preflight failure",
    results,
  }, null, 1) + "\n");
  const allRefused = results.every((entry) => entry.refused && entry.restored && entry.green_after_restore === true);
  console.log("");
  console.log(allRefused
    ? "every mutation was caught, every byte was restored, and the PLAN is green again"
    : "AT LEAST ONE MUTATION WAS NOT CAUGHT (or was not restored)");
  if (!allRefused) process.exitCode = 1;
}
