/**
 * NL-011 · the isolated v2 Host driver · the OWNED roots the round creates.
 *
 * Production owns a runtime root. `runtimeRoot()` in
 * `src/host/agent-driven/owned-runtime.ts` refuses any directory that somebody other
 * than this user can reach: it throws `RUNTIME_OWNERSHIP_UNVERIFIED` unless the mode
 * has no group bit and no other bit. The round creates some of those roots BEFORE the
 * Host starts, and a plain `mkdirSync` leaves them at 0755 under the ordinary umask —
 * so the Host refused the round at its very first constructor, with
 * `RUNTIME_OWNERSHIP_UNVERIFIED`, before any producer started.
 *
 * These cases are the control of that seam. The green case shows that a root the round
 * creates is accepted by PRODUCTION'S OWN verifier — not by a rule written here. Its
 * red twin shows that the verifier really does refuse a root that is not private, so a
 * green case cannot be green by accident.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createPrivateRoot, createRoundRoots, describeRootMode } from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-owned-roots.mjs";
import { runtimeRoot } from "../../../src/host/agent-driven/owned-runtime.js";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), "nl011-owned-roots-"));
  roots.push(root);
  return root;
}

it("the roots the round creates are private", () => {
  const root = scratch();
  const built = captureRefusal(() => createRoundRoots(root));
  expect(built.refusal?.message ?? "", "the round must create its roots private").not.toMatch(/is not private \(mode 755\)/);
  const facts = built.value!;
  expect(facts).toHaveLength(2);
  for (const fact of facts) {
    expect(fact.private).toBe(true);
    expect(fact.mode).toBe(0o700);
    expect(describeRootMode(fact.path).private).toBe(true);
  }
});

it("the root the round creates is private", () => {
  const root = scratch();
  const target = join(root, "local-assets", "storage");
  const built = captureRefusal(() => createPrivateRoot(target));
  expect(built.refusal?.message ?? "", "the root the round creates must be private").not.toMatch(/is not private \(mode 755\)/);
  const facts = built.value!;
  expect(facts.private).toBe(true);
  expect(facts.mode).toBe(0o700);
  expect(describeRootMode(target).private).toBe(true);
});

it("production's own runtime root accepts the root the round creates", () => {
  // THE seam: production's verifier, not a rule of this test. The roots are the ones
  // the round creates — the very call the driver makes.
  const root = scratch();
  const built = captureRefusal(() => createRoundRoots(root));
  expect(built.refusal?.message ?? "", "the round must create its roots private").not.toMatch(/is not private \(mode 755\)/);
  const target = join(root, "local-assets", "storage");
  expect(() => runtimeRoot(target)).not.toThrow();
});

it("production refuses a root that is not private", () => {
  // The red twin: the way the driver created the root before the fix.
  const root = scratch();
  const target = join(root, "local-assets", "storage");
  mkdirSync(target, { recursive: true });
  expect(describeRootMode(target).private).toBe(false);
  expect(() => runtimeRoot(target)).toThrow(/RUNTIME_OWNERSHIP_UNVERIFIED/);
});

it("a root that is already there is made private, not accepted as it is", () => {
  const root = scratch();
  const target = join(root, "local-assets", "storage");
  mkdirSync(target, { recursive: true });
  const built = captureRefusal(() => createPrivateRoot(target));
  expect(built.refusal?.message ?? "", "the root that is already there must be made private").not.toMatch(/is not private \(mode 755\)/);
  const facts = built.value!;
  expect(facts.existed_before).toBe(true);
  expect(facts.was_private_before).toBe(false);
  expect(facts.private).toBe(true);
  expect(() => runtimeRoot(target)).not.toThrow();
});

it("a link at the place of the root is refused, not followed", () => {
  const root = scratch();
  const elsewhere = join(root, "elsewhere");
  mkdirSync(elsewhere, { recursive: true });
  const before = describeRootMode(elsewhere).mode;
  const target = join(root, "local-assets", "storage");
  mkdirSync(join(root, "local-assets"), { recursive: true });
  symlinkSync(elsewhere, target, "dir");
  expect(() => createPrivateRoot(target)).toThrow(/is a link/);
  // The link was not followed: the tree it points at is untouched.
  expect(describeRootMode(elsewhere).mode).toBe(before);
  expect(describeRootMode(elsewhere).private).toBe(false);
  expect(describeRootMode(target).is_link).toBe(true);
});

/**
 * A call that must NOT refuse, and the refusal it made when it did.
 *
 * The module refuses on purpose when it cannot make a root private, and that refusal is
 * a failure of the RULE, not of the case. So the refusal is caught here and the case
 * asserts on it BY NAME: what the reporter shows is the expectation that did not hold —
 * with the refusal's own message in it — and not a case that threw.
 */
function captureRefusal<T>(run: () => T): { value?: T; refusal?: Error } {
  try {
    return { value: run() };
  } catch (error) {
    return { refusal: error instanceof Error ? error : new Error(String(error)) };
  }
}
