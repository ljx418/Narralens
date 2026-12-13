#!/usr/bin/env python3
"""The negative-control mutations of the driver's own cases.

Every guard of the acceptance driver is a decision that has to be able to say NO. A rule
that cannot fail proves nothing, so this script mutates each rule into its permissive
form, runs the cases that cover it, and records that they went RED — and then restores the
exact bytes and proves the restore by sha256.

HOW "IT WENT RED" IS DECIDED (this is the part that was wrong before):

The script used to look for the NAME of an expected case in the text of the Vitest
output. That is not a red — Vitest prints the name of every case it ran, passing ones
included, and it prints the name of a case that failed for an unrelated reason as well.
On top of that, the check was "at least one expected name was in the output", so a
mutation whose own case stayed green was satisfied by some other failure.

Now the verdict comes from the REPORTER: the cases are run with the JSON reporter, and
the set of assertions the reporter says FAILED is compared with the set of cases the
mutation is expected to break. The two sets have to be EXACTLY equal:

  - a case that stayed green is a failure of the mutation, even when the run failed;
  - a failure that was not expected is a failure of the mutation, even when the run
    failed and the expected case did go red;
  - a file that could not even be collected is a broken build, not a red case.

A mutation may also name the cases that have to STAY GREEN (the ones that must not be
counted as red for it), and the script checks that they did.

The script writes one evidence file per mutation and restores every file it touches, even
when a run fails: the restore is in a `finally`, and the script exits non-zero when any
mutation did not make its cases red, when any observed failure did not match the
expected set, or when any restore did not give the bytes back.
"""
from __future__ import annotations

import argparse
import signal
import hashlib
import importlib.util
import json
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

# The lane names its files with dashes, so the attribution module is loaded by its path.
_ATTRIBUTION_SPEC = importlib.util.spec_from_file_location(
    "nl011_v2_mutation_attribution",
    Path(__file__).resolve().parent / "nl011-v2-mutation-attribution.py",
)
assert _ATTRIBUTION_SPEC is not None and _ATTRIBUTION_SPEC.loader is not None
_attribution = importlib.util.module_from_spec(_ATTRIBUTION_SPEC)
sys.modules[_ATTRIBUTION_SPEC.name] = _attribution
_ATTRIBUTION_SPEC.loader.exec_module(_attribution)
compare_red_sets = _attribution.compare_red_sets
extract_failures = _attribution.extract_failures
extract_suite_errors = _attribution.extract_suite_errors
failure_messages = _attribution.failure_messages
read_payload = _attribution.read_payload
attribute = _attribution.attribute
load_expectations = _attribution.load_expectations
source_line = _attribution.source_line
CATEGORY_COLLECTION = _attribution.CATEGORY_COLLECTION

REPO = Path(__file__).resolve().parents[3]
GUARDS = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.ts"
VERDICTS = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts"
GUARD_TEST = "tests/agent-driven/integration/nl-011-v2-host-guards.test.ts"
VERDICT_TEST = "tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts"
LEDGER = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-project-ledger.ts"
LEDGER_TEST = "tests/agent-driven/integration/nl-011-v2-project-ledger.test.ts"
FREEZE = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts"
FREEZE_TEST = "tests/agent-driven/integration/nl-011-v2-freeze.test.ts"
OWNED_ROOTS = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-owned-roots.mjs"
OWNED_ROOTS_TEST = "tests/agent-driven/integration/nl-011-v2-owned-roots.test.ts"
ISOLATED_HOST = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.ts"
DRIVER = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts"
PREVIEW_RECEIPTS = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-preview-receipts.ts"
PREVIEW_RECEIPT_TEST = "tests/agent-driven/integration/nl-011-v2-preview-receipts.test.ts"
REVISION_STORE = REPO / "src/host/projects/revision-store.ts"
KEY_TEST = "tests/agent-driven/integration/nl-011-v2-idempotency-key.test.ts"
LEASE_TEST = "tests/agent-driven/integration/nl-011-terminal-job-lease.test.ts"
BINDINGS_TEST = "tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts"
OUT = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.json"

# The declaration table: what every mutation says about the failures it expects.
#
# The MUTATIONS list below says WHICH cases have to go red. The table says what each of
# those failures has to BE: the class of the failure, the file it comes from, the
# assertion it has to be at, and — when the lane refuses on purpose — the stable code
# and the boundary of that refusal. A mutation without a declaration cannot be
# attributed to a rule, so the harness refuses to call one exact.
EXPECTATIONS = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-mutation-expectations.json"

# (name, file, old, new, test file, expected failing test names)
MUTATIONS = [
    ("runner-shim-always-ok", GUARDS,
     "  const reasons: string[] = [];\n  if (facts.pinned_path.length === 0) {",
     "  const reasons: string[] = [];\n  if (true) { return ok(); }\n  if (facts.pinned_path.length === 0) {",
     GUARD_TEST, ["a missing runner shim refuses the round, and the PATH is never a fallback"]),
    ("runner-shim-ignores-the-path", GUARDS,
     "  } else if (facts.resolved_on_path !== facts.pinned_path) {",
     "  } else if (false) {",
     GUARD_TEST, ["a missing runner shim refuses the round, and the PATH is never a fallback"]),
    ("root-containment-always-ok", GUARDS,
     "export function judgeRootContainment(pairs: readonly RootContainment[]): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgeRootContainment(pairs: readonly RootContainment[]): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     GUARD_TEST, ["every root the round writes has to be inside the root it was given"]),
    ("is-inside-always-true", GUARDS,
     "  if (root.length === 0) return false;",
     "  if (root.length === 0) return true;\n  return true;",
     GUARD_TEST, ["a path is inside a root only when it really is",
                    "every root the round writes has to be inside the root it was given",
                    "a production root is recognised in both directions",
                    "the delivery root is the round's own, and a leftover configuration is a decidable failure"]),
    ("catalog-fixture-always-ok", GUARDS,
     "export function judgeCatalogFixture(entries: readonly CatalogEntryFacts[]): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgeCatalogFixture(entries: readonly CatalogEntryFacts[]): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     GUARD_TEST, ["the catalog fixture is the one the sheet names, byte for byte"]),
    ("secret-scan-always-ok", GUARDS,
     "export function judgeSecretScan(hits: readonly string[]): GuardVerdict {",
     "export function judgeSecretScan(hits: readonly string[]): GuardVerdict {\n  return ok();",
     GUARD_TEST, ["a trusted secret in the evidence is a failed round"]),
    ("preflight-always-ok", GUARDS,
     "export function judgePreflight(checks: readonly PreflightCheck[], execute: boolean): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgePreflight(checks: readonly PreflightCheck[], execute: boolean): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     GUARD_TEST, ["the preflight refuses the round, and the plan still reads the execute checks"]),
    ("sheet-reader-never-refuses", GUARDS,
     "  return errors.length === 0 ? { sheet, errors } : { sheet: undefined, errors };",
     "  return { sheet, errors: [] };",
     GUARD_TEST, ["the sheet is read strictly: a field that is missing stops the round",
                    "the sheet names the diagnostic material the round registers, and it names it strictly",
                    "the sheet without the execution manifest or the delivery root is refused"]),
    ("bounded-close-always-true", GUARDS,
     "    const result = await Promise.race([",
     "    const result: \"closed\" = \"closed\";\n    if (result) return true;\n    const ignored = await Promise.race([",
     GUARD_TEST, ["the cleanup is bounded: a close that never settles is a fact, not a hang"]),
    ("budget-verdict-always-ok", VERDICTS,
     "export function judgeBudget(rows: readonly BudgetRow[]): BudgetVerdict {\n  const reasons: string[] = [];",
     "export function judgeBudget(rows: readonly BudgetRow[]): BudgetVerdict {\n  return { ok: true, reasons: [] };\n  const reasons: string[] = [];",
     VERDICT_TEST, ["the budget is one row that says one, and nothing else",
                    "the round's verdicts are all named, and a check that did not run is not green"]),
    ("peak-verdict-always-ok", VERDICTS,
     "export function judgePeak(samples: readonly OccupancySample[], options: { readonly limit?: number; readonly interval_ms?: number } = {}): PeakVerdict {\n  const limit = options.limit ?? 1;",
     "export function judgePeak(samples: readonly OccupancySample[], options: { readonly limit?: number; readonly interval_ms?: number } = {}): PeakVerdict {\n  return { ok: true, peak: 0, samples: 0, interval_ms: 0, statement: \"\", reasons: [] };\n  const limit = options.limit ?? 1;",
     VERDICT_TEST, ["the peak verdict refuses a peak above the limit and refuses an unobserved peak",
                    "the peak states that it is a SAMPLED peak, and what that limit is",
                    "the round's verdicts are all named, and a check that did not run is not green"]),
    ("contention-verdict-always-ok", VERDICTS,
     "export function judgeContention(holder: HolderObservation, waiting: readonly WaitingObservation[],\n  observation: ContentionObservation): ContentionVerdict {\n  const reasons: string[] = [];",
     "export function judgeContention(holder: HolderObservation, waiting: readonly WaitingObservation[],\n  observation: ContentionObservation): ContentionVerdict {\n  return { ok: true, reasons: [] };\n  const reasons: string[] = [];",
     VERDICT_TEST, ["the contention verdict refuses every shape that does not prove a real wait",
                    "the contention has to be ACROSS producers, not inside one producer's own queue",
                    "an observation that did not come back whole is a refusal, not an observation that found nothing",
                    "a waiter that spent an attempt or holds a lease was not waiting, it was competing",
                    "the round's verdicts are all named, and a check that did not run is not green"]),
    ("contention-ignores-an-incomplete-observation", VERDICTS,
     "  if (!observation.complete) {\n    reasons.push(`the contention observation did not come back whole (${observation.error ?? \"unknown reason\"})`);\n  }",
     "  if (false) {\n    reasons.push(`the contention observation did not come back whole (${observation.error ?? \"unknown reason\"})`);\n  }",
     VERDICT_TEST, ["an observation that did not come back whole is a refusal, not an observation that found nothing"]),
    ("materialization-outcome-always-ok", VERDICTS,
     "export function judgeMaterializationOutcome(facts: MaterializationOutcomeFacts): OutputVerdict {\n  const reasons: string[] = [];",
     "export function judgeMaterializationOutcome(facts: MaterializationOutcomeFacts): OutputVerdict {\n  return { ok: true, reasons: [] };\n  const reasons: string[] = [];",
     VERDICT_TEST, ["the materialization has to be ready, with its proxy, its lineage and the slot given back",
                    "the round's verdicts are all named, and a check that did not run is not green"]),
    ("cleanup-verdict-always-ok", VERDICTS,
     "export function judgeCleanup(closedInTime: boolean, detail: string): OutputVerdict {\n  return closedInTime",
     "export function judgeCleanup(closedInTime: boolean, detail: string): OutputVerdict {\n  return true ? { ok: true, reasons: [] } : closedInTime",
     VERDICT_TEST, ["a Host that did not close in time is not a cleanup and not a stopped round",
                    "the round's verdicts are all named, and a check that did not run is not green"]),
    ("producer-verdict-always-ok", VERDICTS,
     "export function judgeProducers(\n  observations: readonly ProducerObservation[],\n  newJobs: readonly LedgerJobRow[],\n  events: readonly JobEventRow[],\n): ProducerVerdict[] {",
     "export function judgeProducers(\n  observations: readonly ProducerObservation[],\n  newJobs: readonly LedgerJobRow[],\n  events: readonly JobEventRow[],\n): ProducerVerdict[] {\n  return observations.map((entry) => ({ producer: entry.producer, ok: true, reasons: [] }));",
     VERDICT_TEST, ["a producer's job has to be a job of this round, taken once, ending where it should"]),
    ("output-verdict-always-ok", VERDICTS,
     "export function judgeOutputs(observations: readonly OutputObservation[]): OutputVerdict {\n  const reasons: string[] = [];",
     "export function judgeOutputs(observations: readonly OutputObservation[]): OutputVerdict {\n  return { ok: true, reasons: [] };\n  const reasons: string[] = [];",
     VERDICT_TEST, ["the outputs have to be there for every producer",
                    "the round's verdicts are all named, and a check that did not run is not green"]),
    ("pinned-files-always-ok", GUARDS,
     "export function judgePinnedFiles(files: readonly PinnedFileFacts[]): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgePinnedFiles(files: readonly PinnedFileFacts[]): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     GUARD_TEST, ["the pinned files are verified from their ACTUAL bytes, not against the sheet"]),
    ("isolated-ledger-always-ok", GUARDS,
     "export function judgeIsolatedLedger(facts: IsolatedLedgerFacts): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgeIsolatedLedger(facts: IsolatedLedgerFacts): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     GUARD_TEST, ["the isolated ledger is the pinned copy, inside an isolated root"]),
    ("execution-manifest-always-ok", GUARDS,
     "export function judgeExecutionManifest(facts: ExecutionManifestFacts): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgeExecutionManifest(facts: ExecutionManifestFacts): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     GUARD_TEST, ["the execution manifest is the pinned file AND carries the digests the round needs"]),
    ("delivery-root-always-ok", GUARDS,
     "export function judgeDeliveryRoot(facts: DeliveryRootFacts): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgeDeliveryRoot(facts: DeliveryRootFacts): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     GUARD_TEST, ["the delivery root is the round's own, and a leftover configuration is a decidable failure"]),
    ("source-pin-always-ok", GUARDS,
     "export function judgeSourcePin(facts: SourcePinFacts): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgeSourcePin(facts: SourcePinFacts): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     GUARD_TEST, ["the source pin carries a freeze, and the freeze names who signed it"]),
    ("production-root-always-false", GUARDS,
     "export function isProductionRoot(candidate: string, productionRoots: readonly string[]): boolean {\n  return productionRoots.some((root) => root.length > 0 && (isInside(root, candidate) || isInside(candidate, root)));",
     "export function isProductionRoot(candidate: string, productionRoots: readonly string[]): boolean {\n  return false;",
     GUARD_TEST, ["a production root is recognised in both directions"]),
    # --- the rules of the runtime execution closure ---------------------------------------
    ("execution-closure-always-ok", GUARDS,
     "export function judgeExecutionClosure(\n  pinned: readonly ClosureEntry[],\n  observed: readonly ClosureEntry[],\n): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgeExecutionClosure(\n  pinned: readonly ClosureEntry[],\n  observed: readonly ClosureEntry[],\n): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     FREEZE_TEST, ["a driver that changed after the preparation is detected",
                    "a fixture runner that changed after the preparation is detected",
                    "a dependency that changed after the preparation is detected",
                    "a file that disappeared after the preparation is detected",
                    "a file that appeared after the preparation is detected",
                    "a pinned closure of nothing detects nothing",
                    "a package that is resolved from two places is pinned by both of them"]),
    ("execution-closure-ignores-a-lost-entry", GUARDS,
     "    if (now === undefined) {\n      reasons.push(`the execution closure lost ${key}`);\n      continue;\n    }",
     "    if (now === undefined) {\n      continue;\n    }",
     FREEZE_TEST, ["a file that disappeared after the preparation is detected"]),
    ("closure-coverage-always-ok", GUARDS,
     "export function judgeClosureCoverage(facts: ClosureCoverageFacts): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgeClosureCoverage(facts: ClosureCoverageFacts): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     FREEZE_TEST, ["a closure that misses the round's own file is refused",
                    "a closure that misses the package is refused",
                    "a closure without the Node runtime is refused",
                    "a closure that carries another Node version is refused",
                    "a closure that misses the materialized dependency tree is refused",
                    "a dependency tree whose links point out of the copy is refused"]),
    ("closure-coverage-ignores-the-node-version", GUARDS,
     "    if (version !== facts.required_node_version) {",
     "    if (false) {",
     FREEZE_TEST, ["a closure that carries another Node version is refused"]),
    ("closure-drops-the-resolutions-of-a-package", FREEZE,
     r'''    const depValue = list
      .map((resolution) => `${resolution.version}\t${resolution.resolved}\t${resolution.treeSha}\t${resolution.files.length}`)
      .join(" | ");
    entries.push({ kind: "dep", key: name, value: depValue });''',
     r'''    for (const resolution of list) {
      entries.push({ kind: "dep", key: name, value: `${resolution.version}\t${resolution.resolved}\t${resolution.treeSha}\t${resolution.files.length}` });
    }''',
     FREEZE_TEST, ["a package that is resolved from two places is pinned by both of them"]),
    ("closure-drops-the-resolution-of-a-file", FREEZE,
     r'''      const value = list
        .map((resolution) => {
          const file = resolution.files.find((candidate) => candidate.path === path);
          return file === undefined ? "ABSENT" : `${file.size}\t${file.sha256}`;
        })
        .join(" | ");
      entries.push({ kind: "depfile", key: `${name}:${path}`, value });''',
     r'''      for (const resolution of list) {
        const file = resolution.files.find((candidate) => candidate.path === path);
        entries.push({ kind: "depfile", key: `${name}:${path}`, value: file === undefined ? "ABSENT" : `${file.size}\t${file.sha256}` });
      }''',
     FREEZE_TEST, ["a package that is resolved from two places is pinned by both of them"]),
    # --- the rules of the ISOLATED dependency tree ------------------------------------------
    ("closure-isolation-always-ok", GUARDS,
     "export function judgeClosureIsolation(facts: ClosureIsolationFacts): GuardVerdict {\n  const reasons: string[] = [];",
     "export function judgeClosureIsolation(facts: ClosureIsolationFacts): GuardVerdict {\n  return ok();\n  const reasons: string[] = [];",
     FREEZE_TEST, ["a link that points out of the copy is refused",
                   "a package that is resolved out of the copy is refused"]),
    ("closure-coverage-ignores-the-materialized-tree", GUARDS,
     '  const modules = facts.entries.find((entry) => entry.kind === "modules" && entry.key === "node_modules");\n  if (modules === undefined) {',
     '  const modules = facts.entries.find((entry) => entry.kind === "modules" && entry.key === "node_modules");\n  if (false) {',
     FREEZE_TEST, ["a closure that misses the materialized dependency tree is refused"]),
    ("closure-coverage-ignores-the-escaping-links", GUARDS,
     "    } else if (Number(escaping) > 0) {",
     "    } else if (false) {",
     FREEZE_TEST, ["a dependency tree whose links point out of the copy is refused"]),
    ("closure-drops-the-modules-entry", FREEZE,
     '        kind: "modules",\n        key: "node_modules",',
     '        kind: "link",\n        key: "node_modules",',
     FREEZE_TEST, ["a closure that carries everything the round runs is accepted",
                    "the closure carries the materialized dependency tree of the copy",
                    "a dependency tree whose links point out of the copy is refused"]),
    # --- the OWNED roots the round creates -----------------------------------------------------
    ("owned-roots-are-left-world-readable", OWNED_ROOTS,
     "  chmodSync(path, 0o700);",
     "  chmodSync(path, 0o755);",
     OWNED_ROOTS_TEST, ["the roots the round creates are private",
                    "the root the round creates is private",
                    "production's own runtime root accepts the root the round creates",
                    "a root that is already there is made private, not accepted as it is"]),
    # --- the idempotency key of the relayed decision ---------------------------------------
    # The round of candidate g was refused by the FROZEN contract because its key was 79
    # characters long and the contract allows 64. The key is bounded by construction now,
    # and these mutations are what says the bound is real.
    ("the-idempotency-key-is-not-bounded", ISOLATED_HOST,
     '  const digest = createHash("sha256").update(identity).digest("hex").slice(0, 20);',
     '  const digest = createHash("sha256").update(identity).digest("hex").slice(0, 80);',
     KEY_TEST, ["the content decision the round sends is accepted by the frozen contract",
                    "the key the round really sent is refused by the frozen contract, and only for that",
                    "a key for an intake whose id fills the contract still fits",
                    "the same closure asks twice with the same key, and a different closure with a different one",
                    "every key this lane builds is inside the frozen limit"]),
    ("the-driver-spells-the-key-out-again", DRIVER,
     "    contentDecisionBody({\n      intakeId: intake.intake_id, intakeVersion: intake.version, inputDigest: digest,\n      projectId: projectId ?? null,\n    }),",
     "    { ...contentDecisionBody({\n      intakeId: intake.intake_id, intakeVersion: intake.version, inputDigest: digest,\n      projectId: projectId ?? null,\n    }),\n"
     "      meta: { idempotency_key: `nl011-v2-host-content-${intake.intake_id}-${Date.now()}`,\n"
     "        correlation_id: \"nl011-v2-host-content\" } },",
     KEY_TEST, ["no idempotency key of this lane is spelled out as a template",
                "every key of this lane comes from the one bounded helper"]),
    # --- the lease of a terminal job ---------------------------------------------------------
    ("a-terminal-job-keeps-its-lease", REVISION_STORE,
     "links.error_json ?? null, terminal ? 1 : 0, terminal ? 1 : 0, jobId);",
     "links.error_json ?? null, 0, 0, jobId);",
     LEASE_TEST, ["a job that fails holds no lease",
                  "every terminal state holds no lease",
                  "the release of a settled job is a no-op, so the transition itself must clear the lease"]),
    # --- the bindings of the materialization --------------------------------------------------
    ("only-the-first-segment-is-bound", ISOLATED_HOST,
     "  for (const segment of proposal.segments) {",
     "  for (const segment of proposal.segments.slice(0, 1)) {",
     BINDINGS_TEST, ["the bindings the driver builds become a native plan on production's own classes",
                    "a plan whose clips do not map one to one onto the segments is caught, field by field",
                    "each segment is cut from its own asset when the assets allow it, and never over the same frames"]),
    ("an-unknown-pin-is-replaced-by-another-proposal", ISOLATED_HOST,
     "    return proposals.find((proposal) => proposal.proposal_id === pinnedProposalId);",
     "    return proposals.find((proposal) => proposal.proposal_id === pinnedProposalId)\n"
     "      ?? proposals.find((proposal) => proposal.segments.length >= 2);",
     BINDINGS_TEST, ["a pin that names a proposal the comparison does not carry refuses, and never substitutes one"]),
    # --- the reason the malformed binding was refused for --------------------------------------
    ("any-reason-passes-as-the-binding-refusal", VERDICTS,
     '    || reason.startsWith("UNSUPPORTED_EDIT:"))) {',
     "    || reason.length >= 0)) {",
     VERDICT_TEST, ["a stale row with an unrelated reason is not the binding refusal",
                    "every predicate of the malformed-binding control is load-bearing"]),
    # The binder's sentence carries the count of the proposal it refused, so the refusal is
    # COMPARED with that sentence and not matched against a pattern that any count
    # satisfies. These three mutations are what says the comparison is real.
    # The count in the binder's sentence is the count of the proposal THAT control
    # malformed. This mutation hard-codes the count to two, so a control over a
    # three-segment proposal is refused by the mutant — and its case is what says the
    # count is really compared. (The old form of this mutation did not test what its
    # name says: it made the judge refuse EVERY reason, which the reporter showed.)
    ("the-one-to-one-count-is-not-compared", VERDICTS,
     "    const expectedReason = `The proposal has ${expectedCount} segment(s) and 1 binding(s);`",
     "    const expectedReason = `The proposal has 2 segment(s) and 1 binding(s);`",
     VERDICT_TEST, ["a malformed control over a three-segment proposal is compared with three"]),
    # This mutation still demands ONE binding: the pattern it installs is
    # "… and 1 binding(s) …", so a job that quotes a DIFFERENT binding count is still
    # refused by the mutant, and its case has to STAY GREEN. The old harness listed that
    # case as expected-red and was satisfied by the name in the console output.
    ("any-count-passes-as-the-binding-refusal", VERDICTS,
     "    if (facts.job_terminal_reason !== expectedReason) {",
     r'    if (!/The proposal has \d+ segment\(s\) and 1 binding\(s\); they must correspond one to one/.test(facts.job_terminal_reason ?? "")) {',
     VERDICT_TEST, ["a malformed job that quotes another segment count is not the binding refusal"]),
    ("the-one-to-one-reason-is-not-required", VERDICTS,
     "    if (facts.job_terminal_reason !== expectedReason) {",
     "    if (false) {",
     VERDICT_TEST, ["a stale row with an unrelated reason is not the binding refusal",
                    "every predicate of the malformed-binding control is load-bearing",
                    "a malformed job that quotes another segment count is not the binding refusal",
                    "a malformed job that quotes another binding count is not the binding refusal",
                    "a malformed job refused for another UNSUPPORTED_EDIT is not the binding refusal"]),
    # --- the observation of the project's ledger ------------------------------------------------
    # A ledger that could not be observed is not a ledger that did not move. These five
    # mutations are what says the difference is real: each one takes one of the ways the
    # observation can fail (the row is missing, the row could not be read, a count could
    # not be read, a count is not a count, the comparison ignores the whole problem) and
    # turns it back into "the project did not move".
    ("the-unreadable-state-row-is-observed-anyway", VERDICTS,
     "  if (facts.state_error !== null) {",
     "  if (false) {",
     VERDICT_TEST, ["a project whose state row could not be read cannot be observed as unchanged"]),
    ("the-missing-state-row-is-observed-anyway", VERDICTS,
     "  if (!facts.state_present) {",
     "  if (false) {",
     VERDICT_TEST, ["a project whose state row is missing cannot be observed as unchanged"]),
    ("an-unreadable-count-is-observed-anyway", VERDICTS,
     "    if (value === null) {",
     "    if (false) {",
     VERDICT_TEST, ["a project whose count could not be read cannot be observed as unchanged",
                    "a count that came back as something else is not a count that could not be read"]),
    ("an-invalid-count-is-observed-anyway", VERDICTS,
     "    if (!isCount(value)) {",
     "    if (false) {",
     VERDICT_TEST, ["a project whose count is not a count cannot be observed as unchanged",
                    "a count that came back as something else is not a count that could not be read"]),
    ("the-unobservable-project-is-called-unchanged", VERDICTS,
     "  if (beforeProblem !== null || afterProblem !== null) {",
     "  if (false) {",
     VERDICT_TEST, ["a project whose state row is missing cannot be observed as unchanged",
                    "a project whose state row could not be read cannot be observed as unchanged",
                    "a project whose count could not be read cannot be observed as unchanged",
                    "a project whose count is not a count cannot be observed as unchanged",
                    "a project whose revision is not a revision cannot be observed as unchanged",
                    "a project whose control revision is not a revision cannot be observed as unchanged",
                    "a project whose source digest is not a digest cannot be observed as unchanged",
                    "a count that came back as something else is not a count that could not be read"]),
    ("the-unobservable-project-is-not-distinguished-from-a-moved-one", VERDICTS,
     "  if (facts.project_unchanged === null) {",
     "  if (false) {",
     VERDICT_TEST, ["every predicate of the malformed-binding control is load-bearing",
                    "a project whose state row is missing cannot be observed as unchanged",
                    "the malformed-binding verdict says what could not be observed, not that the project moved",
                    "no branch of the malformed-binding control reads an unobserved ledger as unchanged"]),
    # --- the exact mapping of the plan's clips ------------------------------------------------
    # The clips of a native plan are not "some clips": each one is the segment it names,
    # cut from the asset it names, over the frames it names, in the order of the proposal.
    ("the-second-segment-takes-the-asset-of-the-first", ISOLATED_HOST,
     "    const unused = eligible.find((asset) => (bound.get(asset.asset_id) ?? 0) === 0\n"
     "      && segment.duration_frames <= asset.duration_frames);",
     "    const unused = eligible.find((asset) => segment.duration_frames <= asset.duration_frames);",
     BINDINGS_TEST, ["each segment is cut from its own asset when the assets allow it, and never over the same frames"]),
    ("the-proposal-segments-are-not-in-their-own-order", ISOLATED_HOST,
     "  return proposals.find((proposal) => proposal.segments.length >= 2) ?? proposals[0];",
     "  const found = proposals.find((proposal) => proposal.segments.length >= 2) ?? proposals[0];\n"
     "  return { ...found, segments: [...found.segments].reverse() };",
     BINDINGS_TEST, ["the bindings the driver builds become a native plan on production's own classes",
                    "a plan whose clips do not map one to one onto the segments is caught, field by field"]),
    # --- the legal domain of the row's own columns -----------------------------------------
    # The schema is what a WRITER promises; SQLite does not enforce it. A corrupt row can
    # carry a negative revision, a TEXT control revision or a digest that is not a digest,
    # and two readings that both carry the illegal value used to say "the project did
    # not move". Each of these gates is broken on its own, so each one has its own case.
    ("a-negative-revision-is-accepted", VERDICTS,
     "  if (typeof facts.revision !== \"number\" || !Number.isSafeInteger(facts.revision) || facts.revision < 0) {",
     "  if (false) {",
     VERDICT_TEST, ["a project whose revision is not a revision cannot be observed as unchanged"]),
    ("a-missing-control-revision-is-accepted", VERDICTS,
     "  if (facts.control_revision === null) {",
     "  if (false) {",
     VERDICT_TEST, ["a project whose control revision is not a revision cannot be observed as unchanged"]),
    ("an-invalid-control-revision-is-accepted", VERDICTS,
     "  if (typeof facts.control_revision !== \"number\"\n"
     "    || !Number.isSafeInteger(facts.control_revision)\n"
     "    || facts.control_revision < 0) {",
     "  if (false) {",
     VERDICT_TEST, ["a project whose control revision is not a revision cannot be observed as unchanged"]),
    ("a-missing-source-digest-is-accepted", VERDICTS,
     "  if (facts.source_digest === null) {",
     "  if (false) {",
     VERDICT_TEST, ["a project whose source digest is not a digest cannot be observed as unchanged"]),
    ("an-invalid-source-digest-is-accepted", VERDICTS,
     "  if (typeof facts.source_digest !== \"string\"\n"
     "    || !(facts.source_digest === \"\" || /^[0-9a-f]{64}$/.test(facts.source_digest))) {",
     "  if (false) {",
     VERDICT_TEST, ["a project whose source digest is not a digest cannot be observed as unchanged"]),
    ("a-malformed-count-is-reported-as-unreadable", VERDICTS,
     "    if (value === null) {",
     "    if (value === null || !isCount(value)) {",
     VERDICT_TEST, ["a project whose count is not a count cannot be observed as unchanged",
                    "a count that came back as something else is not a count that could not be read"]),
    # --- the reader must not MASK what it read ------------------------------------------------
    # The policy can only refuse an illegal value if the reader hands it on. A reader
    # that turns an illegal value into a legal one (or into "could not be read") hides
    # the corruption instead of refusing it.
    ("the-illegal-revision-is-masked-by-the-reader", LEDGER,
     "      revision: state?.revision ?? null,",
     "      revision: typeof state?.revision === \"number\" ? Math.max(0, state.revision) : null,",
     LEDGER_TEST, ["a negative revision really is stored, and it cannot prove that the project did not move"]),
    ("the-illegal-control-revision-is-masked-by-the-reader", LEDGER,
     "      control_revision: state?.control_revision ?? null,",
     "      control_revision: typeof state?.control_revision === \"number\" ? Math.max(0, state.control_revision) : 0,",
     LEDGER_TEST, ["a control revision that is not a revision cannot prove that the project did not move"]),
    ("the-illegal-digest-is-masked-by-the-reader", LEDGER,
     "      source_digest: state?.source_digest ?? null,",
     "      source_digest: typeof state?.source_digest === \"string\" && state.source_digest.length === 64 ? state.source_digest : \"\",",
     LEDGER_TEST, ["a source digest that is not a digest cannot prove that the project did not move"]),
    ("a-malformed-count-is-masked-by-the-reader", LEDGER,
     "    return (row.n ?? null) as RowCount;",
     "    return typeof row.n === \"number\" ? row.n : null;",
     LEDGER_TEST, ["a malformed count is preserved by the reader, and a query that fails is not one"]),
    # --- the composition of the round (round 9) ---------------------------------------------
    # Round 8 ran a round whose project A held ONLY its brief carrier: there was no
    # Script, no Storyboard, no task job and no SOURCE_ONLY, so the preview leg of the
    # round had nothing to turn into a preview job. Every other verdict was still green.
    # The composition verdict is the rule that says so, and these mutations are what says
    # the rule can still say NO.
    ("composition-verdict-always-ok", VERDICTS,
     "export function judgeComposition(facts: CompositionFacts): CompositionVerdict {\n  const reasons: string[] = [];",
     "export function judgeComposition(facts: CompositionFacts): CompositionVerdict {\n  return { ok: true, reasons: [] };\n  const reasons: string[] = [];",
     VERDICT_TEST, ["the composition has to be COMPLETE: the material, the inputs, the source and the preview",
                    "the round's verdicts are all named, and a check that did not run is not green"]),
    ("the-missing-narration-is-not-a-missing-narration", VERDICTS,
     "  if (!kinds.has(\"audio\")) reasons.push(\"the round registered no local AUDIO (the narration)\");",
     "  if (false) reasons.push(\"the round registered no local AUDIO (the narration)\");",
     VERDICT_TEST, ["the composition has to be COMPLETE: the material, the inputs, the source and the preview",
                    "the round's verdicts are all named, and a check that did not run is not green"]),
    ("the-preview-may-come-from-another-source", VERDICTS,
     "  if (!facts.preview_bound_to_task) {",
     "  if (false) {",
     VERDICT_TEST, ["the composition has to be COMPLETE: the material, the inputs, the source and the preview"]),
    ("the-task-may-name-one-input", VERDICTS,
     "  if (facts.task_input_count !== 2) {",
     "  if (false) {",
     VERDICT_TEST, ["the composition has to be COMPLETE: the material, the inputs, the source and the preview"]),
    ("the-task-may-end-as-something-else", VERDICTS,
     "  if (facts.task_terminal_reason !== \"SOURCE_ONLY\") {",
     "  if (false) {",
     VERDICT_TEST, ["the composition has to be COMPLETE: the material, the inputs, the source and the preview"]),
    # --- the producers of the round: one of them may not be missing ---------------------------
    ("a-producer-may-own-no-job", VERDICTS,
     "    if (observation.job_ids.length === 0) reasons.push(\"the producer owns no job of this round\");",
     "    if (false) reasons.push(\"the producer owns no job of this round\");",
     VERDICT_TEST, ["a producer's job has to be a job of this round, taken once, ending where it should"]),
    ("a-producer-may-not-be-observed-at-all", VERDICTS,
     "    if (!seen.has(producer)) {\n      verdicts.push({ producer, ok: false, reasons: [\"the producer was not observed at all\"] });",
     "    if (false) {\n      verdicts.push({ producer, ok: false, reasons: [\"the producer was not observed at all\"] });",
     VERDICT_TEST, ["a producer's job has to be a job of this round, taken once, ending where it should"]),
    # --- the outputs of the round: one of them may not be missing ----------------------------
    ("an-output-may-be-missing", VERDICTS,
     "    if (!observation.output_present) {",
     "    if (false) {",
     VERDICT_TEST, ["the outputs have to be there for every producer",
                    "the round's verdicts are all named, and a check that did not run is not green"]),
    ("an-unobserved-producer-may-have-an-output", VERDICTS,
     "    if (!seen.has(producer)) reasons.push(`${producer}: the output was not observed at all`);",
     "    if (false) reasons.push(`${producer}: the output was not observed at all`);",
     VERDICT_TEST, ["the outputs have to be there for every producer"]),
    # --- the waiters: they may not accrue an attempt or a lease -----------------------------
    ("a-waiter-may-spend-an-attempt", VERDICTS,
     "    if (entry.attempt !== 0) reasons.push(`${entry.producer}: the waiting job already spent attempt ${entry.attempt}`);",
     "    if (false) reasons.push(`${entry.producer}: the waiting job already spent attempt ${entry.attempt}`);",
     VERDICT_TEST, ["a waiter that spent an attempt or holds a lease was not waiting, it was competing"]),
    ("a-waiter-may-hold-a-lease", VERDICTS,
     "    if (entry.lease_owner !== null) reasons.push(`${entry.producer}: the waiting job holds a lease`);",
     "    if (false) reasons.push(`${entry.producer}: the waiting job holds a lease`);",
     VERDICT_TEST, ["a waiter that spent an attempt or holds a lease was not waiting, it was competing"]),
    # --- the sheet: the material it names has to be the material the round registers ---------
    ("the-sheet-does-not-check-the-digest-of-the-media", GUARDS,
     "      if (typeof entry.sha256 !== \"string\" || !/^[a-f0-9]{64}$/.test(entry.sha256)) {",
     "      if (false) {",
     GUARD_TEST, ["the sheet names the diagnostic material the round registers, and it names it strictly"]),
    ("the-sheet-does-not-check-the-frames-of-the-media", GUARDS,
     "      if (typeof entry.duration_frames !== \"number\" || !Number.isSafeInteger(entry.duration_frames)\n        || entry.duration_frames < 1) {",
     "      if (false) {",
     GUARD_TEST, ["the sheet names the diagnostic material the round registers, and it names it strictly"]),
    ("the-sheet-does-not-need-a-narration", GUARDS,
     "    if (!kinds.has(\"audio\")) errors.push(\"FIELD_INVALID:composition.local_assets.diagnostic_media.audio\");",
     "    if (false) errors.push(\"FIELD_INVALID:composition.local_assets.diagnostic_media.audio\");",
     GUARD_TEST, ["the sheet names the diagnostic material the round registers, and it names it strictly"]),
    # --- the receipt of the preview (round 10) -------------------------------------------------
    # Round 10's h4 round exited 1 with ONE failed verdict: the preview "produced no
    # output". The receipt was really there — one `created_preview_input` row, one
    # `created_preview_receipt` row, five real parts. The driver's own read asked the
    # ledger for `created_preview_receipt.job_id`, a column the table does not have, and
    # its query helper answered the SQL error with an EMPTY LIST: a query that failed
    # read as "the preview produced nothing". These mutations are what says that the
    # rules of the new seam can still say NO.
    ("the-preview-receipt-is-asked-for-a-job-id", PREVIEW_RECEIPTS,
     "    + \" LEFT JOIN created_preview_receipt r ON r.prepared_source_id = p.prepared_source_id\"\n"
     "    + \" WHERE p.job_id = ?\",",
     "    + \" LEFT JOIN created_preview_receipt r ON r.prepared_source_id = p.prepared_source_id\"\n"
     "    + \" WHERE p.job_id = ? AND r.job_id = p.job_id\",",
     PREVIEW_RECEIPT_TEST, [
      "a digest in the row that is not the digest of the receipt is refused",
      "a digest that is not the digest of its own content is refused",
      "a narration that is not the local AUDIO the round registered is refused",
      "a part whose media kind is not the one of its slot is refused",
      "a receipt that carries a sixth slot is refused",
      "a receipt that carries fewer than the five slots is refused",
      "a receipt that is about another prepared source is refused",
      "a receipt that names another job is refused",
      "the receipt is verified, not counted: the digest, the identity and the five slots",
      "the receipt that IS there is found: the false negative of round 10 is gone"
    ]),
    ("a-failed-read-is-an-empty-answer", PREVIEW_RECEIPTS,
     "    } catch (error) {\n"
     "      checks.push({\n"
     "        job_id: jobId,\n"
     "        read_error: message(error),\n"
     "        verdict: { ok: false, reasons: [`the receipt could not be read (${message(error)})`] },\n"
     "      });\n"
     "    }",
     "    } catch {\n"
     "      continue;\n"
     "    }",
     PREVIEW_RECEIPT_TEST, [
      "a read that FAILED is a failure, and never an empty answer"
    ]),
    ("the-digest-of-the-receipt-is-not-recomputed", PREVIEW_RECEIPTS,
     "      recomputed = canonicalDigest(content);",
     "      recomputed = String(digest);",
     PREVIEW_RECEIPT_TEST, [
      "a digest that is not the digest of its own content is refused"
    ]),
    ("the-narration-may-be-anything", PREVIEW_RECEIPTS,
     "    } else if (!registered.includes(text(narration.sha256) ?? \"\")) {",
     "    } else if (false) {",
     PREVIEW_RECEIPT_TEST, [
      "a narration that is not the local AUDIO the round registered is refused"
    ]),
    ("the-five-slots-are-not-required", VERDICTS,
     "  for (const slot of REQUIRED_PREVIEW_SLOTS) {\n"
     "    if (!parts.has(slot)) reasons.push(`the preview receipt carries no ${slot} part`);\n"
     "  }",
     "  for (const slot of [\"preview\", \"narration\", \"subtitles\"]) {\n"
     "    if (!parts.has(slot)) reasons.push(`the preview receipt carries no ${slot} part`);\n"
     "  }",
     VERDICT_TEST, [
      "the composition has to be COMPLETE: the material, the inputs, the source and the preview"
    ]),
    ("the-driver-does-not-read-the-receipt-through-the-module", DRIVER,
     "          const read = readPreviewReceipts(db, jobs, projectId);",
     "          const read = { checks: [] as PreviewReceiptCheck[] };",
     PREVIEW_RECEIPT_TEST, [
      "the driver reads the receipt through this module, and records a failed read"
    ]),
    ("the-driver-does-not-record-a-failed-read", DRIVER,
     "        failures.push({ producer, what: \"the producer's output could not be read\", error: failure });",
     "        void failure;",
     PREVIEW_RECEIPT_TEST, [
      "the driver reads the receipt through this module, and records a failed read"
    ]),
]

# The cases that have to STAY GREEN for a mutation.
#
# A mutation that breaks one rule must not be allowed to break another one, and the
# cases that cover the other rule have to say so. The harness checks that these cases
# are NOT among the observed failures.
MUST_STAY_GREEN: dict[str, list[str]] = {
    # The pattern this mutation installs still demands ONE binding ("… and 1 binding(s)
    # …"), so a job that quotes a DIFFERENT binding count is still refused by the mutant
    # and its case has to stay green. The old harness listed that case as expected-red
    # and was satisfied by the name in the console output.
    "any-count-passes-as-the-binding-refusal": [
        "a malformed job that quotes another binding count is not the binding refusal",
    ],
}


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _relative(path: str) -> str:
    """The repository-relative path of a file the reporter named in absolute terms.

    The reporter prints the path it was given, and the checkout it was given has been
    spelled with another case (`/mnt/c/workspace/videoworkline/…` against
    `/mnt/c/workSpace/videoWorkLine/…`) — the same directory, another spelling. The
    comparison is therefore on the case.
    """
    resolved = Path(path).as_posix()
    repo = REPO.as_posix()
    if resolved.lower().startswith(repo.lower() + "/"):
        return resolved[len(repo) + 1:]
    try:
        return str(Path(path).relative_to(REPO))
    except ValueError:
        return str(path)


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


# The file that is being mutated RIGHT NOW, and the bytes it had before.
#
# The round's evidence claims that every touched file was restored byte for byte. A run
# that is stopped with a signal would leave its mutation on disk, and the NEXT run would
# read the mutated bytes as its own baseline — which is how one stale mutation turns
# into a whole suite of surprising reds. The file is therefore given back on SIGTERM and
# SIGINT as well, from the bytes that were read and not from a re-encoding of them.
_IN_FLIGHT: list[tuple[Path, bytes]] = []


def restore_in_flight(*_args: object) -> None:
    for path, data in _IN_FLIGHT:
        try:
            path.write_bytes(data)
        except OSError:
            pass
    raise SystemExit(130)


def install_signal_handlers() -> None:
    for number in (signal.SIGTERM, signal.SIGINT):
        try:
            signal.signal(number, restore_in_flight)
        except (ValueError, OSError):
            # A thread without signals of its own cannot catch them; the round still
            # restores the file in its own finally.
            pass


def run_tests(test: str, workdir: Path) -> tuple[int, dict | None, str]:
    """The cases, run with the JSON reporter.

    The reporter's own verdict is what this harness reads: the set of assertions it says
    FAILED. The console output is kept for the record and it decides NOTHING.
    """
    report = workdir / "vitest-report.json"
    if report.exists():
        report.unlink()
    proc = subprocess.run(
        [
            "npx", "vitest", "run", "--config", "vitest.config.ts", test,
            "--reporter=json", f"--outputFile={report}",
        ],
        cwd=REPO, capture_output=True, text=True, timeout=900,
    )
    payload = read_payload(report) if report.exists() else None
    return proc.returncode, payload, proc.stdout + proc.stderr


def main() -> int:
    parser = argparse.ArgumentParser(description="the negative-control mutations of the lane")
    parser.add_argument("--collect", action="store_true",
                        help="record what the reporter said WITHOUT failing: used to derive the expectations")
    parser.add_argument("--reports-dir", default="",
                        help="where the raw reporter JSON and the console output of every mutation are kept")
    parser.add_argument("--out", default=str(OUT))
    parser.add_argument("--expectations", default=str(EXPECTATIONS),
                        help="the declaration table: what every mutation says about the failures it expects")
    parser.add_argument("--only", default="",
                        help="a comma separated list of mutations to run; the rest are not run at all")
    args = parser.parse_args()

    # The instrument's own controls run FIRST: a harness that cannot say what a red is
    # says nothing about the rules it checks.
    selftest = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-mutation-attribution-selftest.py"
    selftest_run = subprocess.run([sys.executable, str(selftest)], cwd=REPO, capture_output=True, text=True)
    print(f"attribution self-test: exit {selftest_run.returncode}")
    if selftest_run.returncode != 0:
        print(selftest_run.stdout)
        print(selftest_run.stderr)
        return 1

    # The declaration table. A mutation that is not in it cannot be attributed to a
    # rule, and the harness says so instead of calling it exact.
    expectations_path = Path(args.expectations)
    if not expectations_path.exists():
        print(f"FAILURE: the declaration table {expectations_path} does not exist")
        return 1
    try:
        document = json.loads(expectations_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        print(f"FAILURE: the declaration table could not be read: {error}")
        return 1
    declared = load_expectations(document)

    only = [name.strip() for name in args.only.split(",") if name.strip()]

    install_signal_handlers()

    reports_dir = Path(args.reports_dir) if args.reports_dir else None
    if reports_dir is not None:
        reports_dir.mkdir(parents=True, exist_ok=True)

    results = []
    failures = []
    with tempfile.TemporaryDirectory(prefix="nl011-mutations-") as tmp:
        workdir = Path(tmp)
        for name, path, old, new, test, expected_red in MUTATIONS:
            if only and name not in only:
                continue
            original_bytes = path.read_bytes()
            original = original_bytes.decode("utf-8")
            original_sha = sha(path)
            if old not in original:
                failures.append(f"{name}: the mutation anchor is not in the file any more")
                continue
            mutated = original.replace(old, new, 1)
            _IN_FLIGHT.clear()
            _IN_FLIGHT.append((path, original_bytes))
            path.write_text(mutated, encoding="utf-8")
            started = now()
            code, payload, output = -1, None, ""
            try:
                code, payload, output = run_tests(test, workdir)
            except subprocess.TimeoutExpired as error:
                output = f"the run timed out: {error}"
            finally:
                path.write_bytes(original_bytes)
                _IN_FLIGHT.clear()
            finished = now()
            after_sha = sha(path)
            restored = after_sha == original_sha

            observed: list[str] = []
            suite_errors: list[str] = []
            messages: list[str] = []
            problems: list[str] = []
            semantic: list[dict] = []
            must_green = MUST_STAY_GREEN.get(name, [])
            expectations = declared.get(name)
            if expectations is None:
                problems.append("the mutation has no declaration in the table: it cannot be attributed")
            elif sorted(expectation.title or expectation.case for expectation in expectations) != sorted(expected_red):
                problems.append(
                    "the declaration and the expected set of the MUTATIONS list do not agree: "
                    + "; ".join(sorted(set(expected_red) ^ {(e.title or e.case) for e in expectations}))
                )
            if payload is None:
                problems.append("the reporter's JSON could not be read")
            else:
                observed = extract_failures(payload)
                suite_errors = extract_suite_errors(payload)
                messages = failure_messages(payload)
                problems.extend(compare_red_sets(expected_red, observed))
                wrongly_red = [case for case in must_green if case in observed]
                if wrongly_red:
                    problems.append("these cases had to stay green and went red: " + "; ".join(wrongly_red))
                if suite_errors:
                    problems.append("the file could not be collected: " + " | ".join(suite_errors))
                    for error in suite_errors:
                        semantic.append({
                            "case": error,
                            "category": CATEGORY_COLLECTION,
                            "failure_class": "",
                            "error_code": "",
                            "site": "",
                            "source": "",
                            "problems": ["the file could not be collected"],
                            "counted": False,
                        })
                if expectations is not None:
                    records, semantic_problems = attribute(
                        payload, expectations, lambda file, line: source_line(REPO / _relative(file), line)
                    )
                    problems.extend(semantic_problems)
                    semantic = [
                        {
                            "case": record.case,
                            "category": record.category,
                            "failure_class": record.failure_class,
                            "error_code": record.error_code,
                            "site": record.site,
                            "source": record.source,
                            "problems": record.problems,
                            "counted": record.counted,
                        }
                        for record in records
                    ]
            if code == 0:
                problems.append("the cases stayed GREEN (exit 0) — the rule cannot fail")
            if not restored:
                problems.append("the file was not restored byte for byte")

            if reports_dir is not None:
                (reports_dir / f"{name}.json").write_text(
                    json.dumps(payload, indent=1) if payload is not None else "{}\n", encoding="utf-8")
                (reports_dir / f"{name}.log").write_text(output, encoding="utf-8")

            results.append({
                "mutation": name,
                "file": str(path.relative_to(REPO)),
                "test_file": test,
                "sha_before": original_sha,
                "sha_after": after_sha,
                "restored": restored,
                "exit_code": code,
                "started_at": started,
                "finished_at": finished,
                "expected_red": expected_red,
                "observed_red": observed,
                "expected_green": must_green,
                "attribution": "exact" if not problems else "mismatch",
                "semantic_attribution": "exact" if not problems else "mismatch",
                "categories": sorted({entry["category"] for entry in semantic}),
                "failures": semantic,
                "problems": problems,
                "failure_messages": messages,
                "suite_errors": suite_errors,
            })
            if problems and not args.collect:
                failures.extend(f"{name}: {problem}" for problem in problems)
            print(f"{name}: exit {code}, restored={restored}, observed_red={observed}, problems={problems}")
    out_path = Path(args.out)
    out_path.write_text(json.dumps({
        "results": results,
        "failures": failures,
        "collect": args.collect,
        "attribution": "every failure of a mutation is judged against what the mutation declared: "
                       "its full title, its class, its file, its assertion site, and — for a "
                       "refusal the lane throws on purpose — its stable code and its boundary",
    }, indent=1) + "\n", encoding="utf-8")
    print(f"evidence: {out_path}")
    if failures:
        for failure in failures:
            print(f"FAILURE: {failure}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
