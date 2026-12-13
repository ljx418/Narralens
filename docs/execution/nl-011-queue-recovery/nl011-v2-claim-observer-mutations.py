#!/usr/bin/env python3
"""The negative-control mutations of the EPHEMERAL claim observer and of its verdict.

The Round 9 review matrix asks for the proof that producers REALLY asked the shared
media budget for the one slot while the holder had it, and that the answer they really
got was `CAPACITY_EXHAUSTED` with `occupied=1` and `capacity=1`. A rule that cannot fail
proves nothing, so this script mutates each rule of the observer and of the verdict into
its permissive form, runs the FOCUSED cases that cover it, and records that they went
RED — and then restores the exact bytes and proves the restore by sha256.

Every rule the independent review refused has a mutation here:

  M1 · the refusals are bound to the round's holder, to the window in which the round
        held it, to the round's own waiters, and to the identity the durable input
        resolved — the named job has to BE that identity;
  M2 · a background poll around two real refusals stays a DIAGNOSTIC, and the wait for
        the two roles happens while the holder is still live;
  M3 · the holder's lease is read TWICE, with its owner, its state, its attempt and its
        expiry, and only a job that really occupies the shared budget is the holder;
  M4 · the attribution is by the DIRECT call frame and by an exact equality of the
        resolved path of the production module — a lookalike path, an ancestor frame or
        a frame that is not a claim of the module are all refused.

HOW "IT WENT RED" IS DECIDED (the part that was wrong in the earlier collector):

The verdict comes from the REPORTER, not from the console text. The cases are run with
the JSON reporter, and the set of assertions the reporter says FAILED is compared with
the set of cases the mutation is expected to break. The two sets have to be EXACTLY
equal:

  - a case that stayed green is a failure of the mutation, even when the run failed;
  - a failure that was not expected is a failure of the mutation, even when the run
    failed and the expected case did go red;
  - a file that could not even be collected is a broken build, not a red case.

AND, since the independent R2 review of attempt 2, the NAME of the case is not enough
either. A case can go red by an ASSERTION — the rule did not hold — or by an EXCEPTION:
the case threw, which says that the mutation broke the code and not that the rule it
covers cannot fail. So the collector also checks:

  - the mutated run exits EXACTLY 1 (a crash of the harness is not a red case);
  - the failures came from the EXPECTED test file;
  - every expected case failed with the EXPECTED CLASS: an assertion for a rule, an
    exception only where the mutation is meant to throw.

THE RESTORE CANNOT BE INTERRUPTED:

The mutated file is restored in a `finally`, and a restore that can be interrupted is
not a restore. While the bytes are being written back, SIGTERM and SIGINT are IGNORED,
and the sha256 of the file is checked afterwards. A signal that arrives in that window
is delivered after the bytes are back.

SCOPE — WHAT THIS SCRIPT WRITES TO (three lane source files, and NOTHING else):

It mutates THREE source files of this lane, not two. They are the three files of the
claim-observer closure, and every one of the 43 mutations names one of them as its
target:

  1. docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer.ts
       the OBSERVER — the patch of `claimMedia`, the attribution, the holder reads,
       the restore (15 mutations);
  2. docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts
       the VERDICTS — the rule that judges the refusals (27 mutations);
  3. docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
       the DRIVER — the place where the observer is installed (1 mutation).

The DRIVER is in the list because the m2 finding is about the DRIVER's scope: the
install has to happen inside the round's restoring scope, and the mutation that proves
the guard can go red changes the DRIVER's bytes. A scope note that said "two modules"
would have been false, and a false scope note is a defect in its own right.

The guard is not a promise in a comment: `assert_scope()` runs FIRST, before the
self-test and before any file is touched, and it checks EVERY mutation's target path
against the three files above. A target outside them aborts the script with exit 1
before a single byte is written. The listing it prints is part of the log.

It runs ONE test file — the focused observer/verdict test — and it writes ONLY to the
three files above plus its own reports directory. It is not the lane's large mutation
collector and it does not run it. It touches no production source, no H5 prepare /
capture / freeze / sign / execute, no media, and no evidence of the 79-second run.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import signal
import subprocess
import sys
import tempfile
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
compare_failure_classes = _attribution.compare_failure_classes
extract_failures = _attribution.extract_failures
extract_failure_classes = _attribution.extract_failure_classes
extract_failure_sites = _attribution.extract_failure_sites
extract_suite_errors = _attribution.extract_suite_errors
extract_suite_files = _attribution.extract_suite_files
failure_messages = _attribution.failure_messages
file_matches = _attribution.file_matches
read_payload = _attribution.read_payload
ASSERTION = _attribution.ASSERTION
EXCEPTION = _attribution.EXCEPTION

REPO = Path(__file__).resolve().parents[3]
OBSERVER = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer.ts"
VERDICTS = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts"
DRIVER = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts"
TEST = "tests/agent-driven/integration/nl-011-v2-claim-observer.test.ts"
OUT = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer-mutations.json"

# The cases of the focused test file.
DELEGATE = "the observer delegates to the real method exactly once and writes down what the call returned"
HOLDER = "the holder's lease is read independently before and after the call, and both reads are kept"
FAULT = "a real fault is recorded and re-thrown unchanged"
INSTALL_FAULT = ("a fault in the round's earliest evidence write puts the prototype back exactly,"
                 " and the fault is re-thrown")
HOST_FAULT = ("a fault in the Host's construction puts the prototype back exactly,"
              " and the fault is re-thrown")
NORMAL_EXIT = "the prototype is put back on the normal exit as well"
DRIVER_SCOPE = "the driver patches the prototype INSIDE the round's restoring scope"
CALLER = "the caller is read from the DIRECT call frame, and only a Host producer counts"
ROLE = ("the production module and the request role have to agree,"
        " and the call has to bind to the producer's own input")
OCCUPANCY = "the holder is the job that really occupies the shared budget, and only that one"
EXPIRED = "a holder whose lease has expired is not a live holder"
UNBOUND = "a real producer's call that cannot be bound to its own durable input is not attributed"
REAL = ("a REAL producer's claim behind a live holder is observed, attributed and refused"
        " with CAPACITY_EXHAUSTED")
TWO = "TWO DIFFERENT real producer roles really were refused behind the same live holder"
RECONCILE = ("the real refusal is bound to the round's holder, its window and its waiter,"
             " and the waiter is really taken after the release")
DIRECT = "a direct claim by the round is observed but is not a producer's claim"
GREEN = ("the verdict is green only when two distinct producer roles really were refused"
         " behind a live holder")
WINDOW = "a refusal behind another holder, outside the window, or for another job is not evidence"
NAMED = "a named request whose job is not the resolved identity is red"
HOLDER_CHECKS = "the holder's owner, state, attempt and expiry are checked on both sides of the call"
BACKGROUND = ("a background poll around two real refusals is a diagnostic and does not redden"
              " the verdict")
RED = "a missing or forged observer result is red"
WAITER = "the waiter is only evidence when it really waited and was really taken afterwards"
# The cases of the attempt-3 repair: the RELEASE GATE, the contradictory record, the
# missing holder read and the reconciliation of the eligible waiters.
GATE = "the release gate counts only the refusals that belong to this round"
CONTRADICTION = "a record that claims the slot and refuses it at the same time is not a refusal"
MISSING_READ = "a refusal whose holder read is missing is never evidence, and the verdict says why"
ELIGIBLE = "the eligible waiters are reconciled with the round's own facts after the release"
# The surgical repair of the R3 MAJOR: the gate's waiter OWNERSHIP, the two distinct
# holder reads, and the reconciliation of exactly the waiters the gate named.
GATE_OWNERS = ("the release gate waits for the round's own waiters, two real reads,"
               " and the release reconciles exactly those")

# (name, file, old, new, test file, expected failing test names)
MUTATIONS = [
    # --- the observer: WHERE THE CALL CAME FROM (M4) ---------------------------------------
    ("observer-accepts-a-lookalike-path", OBSERVER,
     "  const matches = sites.filter((site) => site.resolved_path === directPath);",
     "  const matches = sites.filter((site) => directPath.includes(site.call_site));",
     TEST, [CALLER]),
    ("observer-takes-an-ancestor-frame", OBSERVER,
     "    direct = frame;\n    break;",
     "    if (sites.some((site) => site.resolved_path === canonicalPath(frameFilePath(frame.path))))"
     " { direct = frame; break; }",
     TEST, [CALLER]),
    ("observer-accepts-a-frame-that-is-not-a-claim", OBSERVER,
     "  if (direct.function_name === null || !site.functions.includes(direct.function_name)) {",
     "  if (false) {",
     TEST, [CALLER]),
    ("observer-ignores-the-producer-agreement", OBSERVER,
     "  return attribution.attributed && attribution.producer === request.producer && binds;",
     "  return attribution.attributed && true && binds;",
     TEST, [ROLE]),
    ("observer-ignores-the-durable-binding", OBSERVER,
     "  return attribution.attributed && attribution.producer === request.producer && binds;",
     "  return attribution.attributed && attribution.producer === request.producer && true;",
     TEST, [ROLE, UNBOUND]),
    # --- the observer: THE HOLDER (M3) -----------------------------------------------------
    ("observer-reads-the-holder-once", OBSERVER,
     "    const after = this.#readHolder();",
     "    const after = before;",
     TEST, [DELEGATE, HOLDER, REAL, TWO, RECONCILE]),
    ("observer-reads-no-attempt", OBSERVER,
     "      `SELECT job_id, state, lease_owner, lease_expires_at, attempt FROM job",
     "      `SELECT job_id, state, lease_owner, lease_expires_at FROM job",
     TEST, [REAL, RECONCILE]),
    ("observer-reads-a-non-occupying-job-as-the-holder", OBSERVER,
     "          AND (state='running' OR (state='cancel_requested' AND lease_expires_at IS NOT NULL))\n",
     "",
     TEST, [OCCUPANCY]),
    ("observer-counts-an-expired-lease-as-live", OBSERVER,
     "    const live = rows.filter((row) => row.lease_expires_at !== null && row.lease_expires_at > at_ms);",
     "    const live = rows.filter((row) => row.lease_expires_at !== null);",
     TEST, [EXPIRED]),
    # --- the observer: THE IDENTITY (M1) ---------------------------------------------------
    ("observer-forgets-the-identity", OBSERVER,
     "    return request.expectJobId ?? null;",
     "    return null;",
     TEST, [REAL, RECONCILE]),
    # --- the observer: THE DELEGATION AND THE FAULT ----------------------------------------
    ("observer-calls-the-real-method-twice", OBSERVER,
     "      outcome = original.call(receiver, request);",
     "      outcome = original.call(receiver, request);\n      outcome = original.call(receiver, request);",
     TEST, [DELEGATE]),
    ("observer-invents-the-answer", OBSERVER,
     "    return outcome;",
     "    return { claimed: false, job_id: null, producer: null, reason: \"CAPACITY_EXHAUSTED\","
     " occupied: 1, capacity: 1, head_job_id: null } as MediaAdmissionOutcome;",
     TEST, [DELEGATE]),
    ("observer-swallows-the-fault", OBSERVER,
     "    if (threw) throw failure;",
     "    if (threw) throw new Error(\"the observer swallowed the fault\");",
     TEST, [FAULT]),
    # --- the observer: THE INSTALL AND ITS RESTORE (m2) -------------------------------------
    ("observer-install-does-not-restore-on-a-fault", OBSERVER,
     "  } catch (error) {\n    restore();\n    throw error;\n  }",
     "  } catch (error) {\n    throw error;\n  }",
     TEST, [INSTALL_FAULT]),
    ("observer-restore-does-not-restore", OBSERVER,
     "      if (prototype.claimMedia === patched) prototype.claimMedia = original;",
     "      if (false) prototype.claimMedia = original;",
     TEST, [INSTALL_FAULT, HOST_FAULT, NORMAL_EXIT]),
    ("driver-installs-outside-the-restoring-scope", DRIVER,
     "  let restoreClaimObserver: (() => void) | null = null;\n  try {",
     "  let restoreClaimObserver: (() => void) | null = null;\n"
     "  const earlyInstall = installClaimObserver(\n"
     "    PersistentJobStore.prototype,\n"
     "    claimObserver,\n"
     "    () => { timeline.mark(\"claim.observer.installed\", { bound: claimObserver.bound }); },\n"
     "  );\n"
     "  restoreClaimObserver = earlyInstall.restore;\n"
     "  try {",
     TEST, [DRIVER_SCOPE]),
    # --- the verdict over the observed refusals --------------------------------------------
    # The `required` line is anchored with the line that follows it, because the release
    # gate has one of its own: an anchor that matches two places would mutate the wrong
    # one and the collector would not notice.
    ("claim-verdict-always-ok", VERDICTS,
     "  const required = input.required_roles ?? 2;\n  const reasons: string[] = [];",
     "  return { ok: true, reasons: [], refused_roles: [], refusals_seen: 0, qualifying: 0,"
     " diagnostics: [] };\n  const required = input.required_roles ?? 2;\n  const reasons: string[] = [];",
     TEST, [DIRECT, GREEN, WINDOW, NAMED, HOLDER_CHECKS, BACKGROUND, RED, WAITER, RECONCILE, UNBOUND,
            CONTRADICTION, MISSING_READ]),
    ("claim-verdict-accepts-one-role", VERDICTS,
     "  const required = input.required_roles ?? 2;\n  const reasons: string[] = [];",
     "  const required = input.required_roles ?? 1;\n  const reasons: string[] = [];",
     TEST, [GREEN, CONTRADICTION]),
    ("claim-verdict-ignores-an-unattributed-call", VERDICTS,
     "    if (!entry.attributed) {\n"
     "      diagnostic(\"the refusal was not made by a Host producer\");\n"
     "      continue;\n"
     "    }",
     "    if (!entry.attributed) {\n"
     "      reasons.push(\"the refusal was not made by a Host producer\");\n"
     "      continue;\n"
     "    }",
     TEST, [DIRECT, BACKGROUND, UNBOUND]),
    ("claim-verdict-ignores-the-window", VERDICTS,
     "    if (outside !== null) {",
     "    if (outside !== null && false) {",
     TEST, [WINDOW]),
    # The holder has to be the one the round parked, on BOTH sides of the call: the
    # before-read and the after-read each say so, and the case looks for the message.
    ("claim-verdict-ignores-the-parked-holder", VERDICTS,
     "    if (before.job_id !== facts.holder_job_id) {\n"
     "      problems.push(`the holder was ${before.job_id}, not the ${facts.holder_job_id} the round parked`);\n"
     "    }\n"
     "    if (after.job_id !== facts.holder_job_id) {\n"
     "      problems.push(`the holder was ${after.job_id} after the call,`\n"
     "        + ` not the ${facts.holder_job_id} the round parked`);\n"
     "    }",
     "    if (false) {\n"
     "      problems.push(`the holder was ${before.job_id}, not the ${facts.holder_job_id} the round parked`);\n"
     "    }\n"
     "    if (false) {\n"
     "      problems.push(`the holder was ${after.job_id} after the call,`\n"
     "        + ` not the ${facts.holder_job_id} the round parked`);\n"
     "    }",
     TEST, [WINDOW]),
    ("claim-verdict-ignores-a-named-job-mismatch", VERDICTS,
     "  if (entry.request_job_id !== null && entry.request_job_id !== entry.request_identity) {",
     "  if (false) {",
     TEST, [NAMED]),
    # A missing read has to make the refusal not evidence. TWO mutations cover that rule,
    # and they are told apart by the CLASS of their failure:
    #
    #   · the first one removes the GUARD, and the verdict then walks into a null read.
    #     The case THROWS, and the collector is told to expect an exception: a crash is
    #     the proof that the guard was load-bearing for the crash, and nothing more;
    #   · the second one removes the REJECTION and keeps the walk null-safe. The case
    #     does not throw: the refusal is silently accepted, and the case fails by an
    #     ASSERTION. That is the proof that the rule itself cannot fail.
    ("claim-verdict-ignores-a-missing-holder-read", VERDICTS,
     "  if (before === null || after === null) {\n"
     "    problems.push(\"the holder's lease was not read independently before and after the call\");\n"
     "    return problems;\n"
     "  } else {",
     "  if (false) {\n"
     "    return problems;\n"
     "  } else {",
     TEST, [RED, HOLDER_CHECKS, MISSING_READ]),
    ("claim-verdict-accepts-a-missing-holder-read", VERDICTS,
     "  if (before === null || after === null) {\n"
     "    problems.push(\"the holder's lease was not read independently before and after the call\");\n"
     "    return problems;\n"
     "  } else {",
     "  if (before === null || after === null) {\n"
     "    return problems;\n"
     "  } else {",
     TEST, [RED, HOLDER_CHECKS, MISSING_READ]),
    ("claim-verdict-ignores-a-reused-holder-read", VERDICTS,
     "    } else if (before.read_seq === after.read_seq) {",
     "    } else if (false) {",
     TEST, [HOLDER_CHECKS]),
    ("claim-verdict-ignores-a-changed-owner", VERDICTS,
     "    } else if (before.lease_owner !== after.lease_owner) {",
     "    } else if (false) {",
     TEST, [HOLDER_CHECKS]),
    ("claim-verdict-ignores-a-changed-attempt", VERDICTS,
     "    } else if (before.attempt !== after.attempt) {",
     "    } else if (false) {",
     TEST, [HOLDER_CHECKS]),
    ("claim-verdict-ignores-a-moved-expiry", VERDICTS,
     "      if (after.lease_expires_at < before.lease_expires_at) {",
     "      if (false) {",
     TEST, [HOLDER_CHECKS]),
    ("claim-verdict-ignores-an-unknown-call-site", VERDICTS,
     "    if (site === undefined) {\n"
     "      problems.push(`the refusal names an unknown call site: ${entry.call_site}`);\n"
     "    } else if (site.producer !== entry.producer) {",
     "    if (site === undefined) {\n"
     "    } else if (site.producer !== entry.producer) {",
     TEST, [GREEN]),
    ("claim-verdict-ignores-the-call-site-producer", VERDICTS,
     "    } else if (site.producer !== entry.producer) {",
     "    } else if (false) {",
     TEST, [GREEN]),
    ("claim-verdict-ignores-the-call-site-path", VERDICTS,
     "    } else if (entry.call_site_path !== site.resolved_path) {",
     "    } else if (false) {",
     TEST, [GREEN]),
    ("claim-verdict-ignores-the-occupancy", VERDICTS,
     "  if (entry.occupied !== 1 || entry.capacity !== 1) {\n"
     "    problems.push(`the refusal reported occupied=${entry.occupied ?? \"unknown\"},`",
     "  if (false) {\n"
     "    problems.push(`the refusal reported occupied=${entry.occupied ?? \"unknown\"},`",
     TEST, [GREEN]),
    # A background poll is a DIAGNOSTIC, never a reason. The unattributed calls (the
    # round's own direct claim, and a call that cannot be bound to its own input) are
    # refused before this point, so they are not affected by this rule.
    ("claim-verdict-treats-a-background-poll-as-a-failure", VERDICTS,
     "    if (waiters.length === 0) {\n"
     "      diagnostic(\"the refusal was not for one of the round's own waiters\");\n"
     "      continue;\n"
     "    }",
     "    if (waiters.length === 0) {\n"
     "      reasons.push(\"the refusal was not for one of the round's own waiters\");\n"
     "      continue;\n"
     "    }",
     TEST, [GREEN, WINDOW, BACKGROUND]),
    ("claim-verdict-ignores-a-waiter-that-was-not-queued", VERDICTS,
     "  if (waiter.state_before !== \"queued\") {",
     "  if (false) {",
     TEST, [WAITER]),
    # The waiter's check has to be told apart from the RECONCILIATION's check of the
    # same fact, so the anchor carries the line that follows it: the two differ in what
    # they push and in whose waiter they are about.
    ("claim-verdict-ignores-a-waiter-that-was-never-taken", VERDICTS,
     "  if (waiter.running_events_after_release < 1) {\n"
     "    problems.push(`the waiter ${waiter.job_id} was not taken after the holder was released`);\n"
     "  }",
     "  if (false) {\n"
     "    problems.push(`the waiter ${waiter.job_id} was not taken after the holder was released`);\n"
     "  }",
     TEST, [WAITER]),
    ("claim-verdict-ignores-a-refusal-that-is-not-a-capacity-refusal", VERDICTS,
     "  const refusals = input.observations.filter((entry) => entry.reason === \"CAPACITY_EXHAUSTED\");",
     "  const refusals = input.observations.filter((entry) => entry.reason !== \"NEVER_HAPPENS\");",
     TEST, [RED]),
    # --- the attempt-3 repair: the RELEASE GATE and the contradictory record ---------------
    # The gate is what the driver waits on BEFORE it releases the one slot. A gate that
    # counts a refusal for somebody else's job, a refusal that did not spend the shared
    # budget, a refusal with no holder read, a refusal behind another holder, or a
    # record that contradicts itself, releases the holder and marks the round green
    # while the final judge refuses it.
    ("pre-release-gate-counts-a-refusal-for-another-job", VERDICTS,
     "    if (entry.request_identity === null) {\n"
     "      refuse(entry, \"the refusal was not for one of the round's own waiters\");\n"
     "      continue;\n"
     "    }\n"
     "    const waiters = input.facts.waiters.filter((waiter) => waiter.job_id === entry.request_identity);\n"
     "    if (waiters.length === 0) {\n"
     "      refuse(entry, \"the refusal was not for one of the round's own waiters\");\n"
     "      continue;\n"
     "    }\n"
     "    // Two waiters for ONE job id are an ambiguous association: the round cannot say\n"
     "    // which producer was waiting, so the refusal cannot be joined to a waiter at all.\n"
     "    if (waiters.length > 1) {\n"
     "      refuse(entry, `the round's own waiters are ambiguous for ${entry.request_identity ?? \"none\"}`);\n"
     "      continue;\n"
     "    }\n"
     "    const owner = waiters[0]!.producer;\n"
     "    if (owner !== entry.producer) {\n"
     "      refuse(entry, `${entry.producer}: ${entry.request_identity ?? \"none\"} is the waiter of`\n"
     "        + ` ${owner}, not of ${entry.producer}`);\n"
     "      continue;\n"
     "    }",
     "    if (entry.request_identity === null) {\n"
     "      refuse(entry, \"the refusal was not for one of the round's own waiters\");\n"
     "      continue;\n"
     "    }\n"
     "    const waiters = input.facts.waiters.filter((waiter) => waiter.job_id === entry.request_identity);\n"
     "    const owner = waiters[0]?.producer;\n"
     "    if (waiters.length === 0 || owner === undefined) {\n"
     "      // MUTATED: the waiter identity and the ownership of that waiter are not checked,\n"
     "      // so the gate counts a refusal for somebody else's job as this round's.\n"
     "    }",
     TEST, [GATE, GATE_OWNERS]),
    ("pre-release-gate-ignores-the-occupancy", VERDICTS,
     "    if (entry.occupied !== 1 || entry.capacity !== 1) {\n"
     "      refuse(entry, `the refusal reported occupied=${entry.occupied ?? \"unknown\"},`\n"
     "        + ` capacity=${entry.capacity ?? \"unknown\"}, expected occupied=1, capacity=1`);\n"
     "      continue;\n"
     "    }",
     "    if (false) {\n"
     "      refuse(entry, `the refusal reported occupied=${entry.occupied ?? \"unknown\"},`\n"
     "        + ` capacity=${entry.capacity ?? \"unknown\"}, expected occupied=1, capacity=1`);\n"
     "      continue;\n"
     "    }",
     TEST, [GATE]),
    # The missing holder read: the helper answers with a REASON instead of dereferencing
    # a null, so the permissive form of this mutation is a fail-OPEN and not a crash.
    ("pre-release-gate-ignores-a-missing-holder-read", VERDICTS,
     "  if (before === null || after === null) {\n"
     "    return \"the holder's lease was not read independently before and after the call\";\n"
     "  }",
     "  if (before === null || after === null) {\n"
     "    return null;\n"
     "  }",
     TEST, [GATE, MISSING_READ]),
    ("pre-release-gate-ignores-the-parked-holder", VERDICTS,
     "  if (before.job_id !== holderJobId || after.job_id !== holderJobId) {\n"
     "    return `the holder was ${before.job_id}, not the ${holderJobId} the round parked`;\n"
     "  }",
     "  if (false) {\n"
     "    return `the holder was ${before.job_id}, not the ${holderJobId} the round parked`;\n"
     "  }",
     TEST, [GATE]),
    ("pre-release-gate-ignores-a-contradictory-record", VERDICTS,
     "    if (entry.claimed) {\n"
     "      refuse(entry, \"the record claims the one slot and refuses it at the same time\");\n"
     "      continue;\n"
     "    }",
     "    if (false) {\n"
     "      refuse(entry, \"the record claims the one slot and refuses it at the same time\");\n"
     "      continue;\n"
     "    }",
     TEST, [CONTRADICTION]),
    ("claim-verdict-accepts-a-contradictory-record", VERDICTS,
     "  if (entry.claimed) {\n"
     "    problems.push(\"the record claims the one slot and refuses it at the same time\");\n"
     "  }",
     "  if (false) {\n"
     "    problems.push(\"the record claims the one slot and refuses it at the same time\");\n"
     "  }",
     TEST, [CONTRADICTION]),
    # The reconciliation of the eligible waiters after the release.
    ("eligible-waiters-ignores-a-waiter-that-was-never-taken", VERDICTS,
     "    if (waiter.running_events_after_release < 1) {\n"
     "      reasons.push(`the eligible waiter ${jobId} was not taken after the holder was released`);\n"
     "    }",
     "    if (false) {\n"
     "      reasons.push(`the eligible waiter ${jobId} was not taken after the holder was released`);\n"
     "    }",
     TEST, [ELIGIBLE, GATE_OWNERS]),
]

# The failure CLASS every expected case has to fail with. The default is an ASSERTION
# failure: the case ran and an expectation did not hold. A mutation that expects a case
# to THROW says so here, and the collector checks the class of every failure against it.
EXPECTED_CLASSES: dict[str, dict[str, str]] = {
    "claim-verdict-ignores-a-missing-holder-read": {
        RED: EXCEPTION,
        HOLDER_CHECKS: EXCEPTION,
        MISSING_READ: EXCEPTION,
    },
}


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


# The file that is being mutated RIGHT NOW, and the bytes it had before.
_IN_FLIGHT: list[tuple[Path, bytes]] = []


def write_bytes_uninterruptible(path: Path, data: bytes) -> None:
    """Put the bytes back, with the signals masked.

    A restore that can be interrupted is not a restore: a SIGTERM between the write and
    the check would leave the repository holding a mutated file. The signals are ignored
    for the duration of the write and are handed back afterwards.
    """
    previous: dict[int, object] = {}
    for number in (signal.SIGTERM, signal.SIGINT):
        try:
            previous[number] = signal.signal(number, signal.SIG_IGN)
        except (ValueError, OSError):
            pass
    try:
        path.write_bytes(data)
    finally:
        for number, handler in previous.items():
            try:
                signal.signal(number, handler)  # type: ignore[arg-type]
            except (ValueError, OSError):
                pass


def restore_in_flight(*_args: object) -> None:
    for path, data in _IN_FLIGHT:
        try:
            write_bytes_uninterruptible(path, data)
        except OSError:
            pass
    raise SystemExit(130)


def install_signal_handlers() -> None:
    for number in (signal.SIGTERM, signal.SIGINT):
        try:
            signal.signal(number, restore_in_flight)
        except (ValueError, OSError):
            pass


def run_tests(test: str, workdir: Path) -> tuple[int, dict | None, str]:
    """The focused cases, run with the JSON reporter.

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
        cwd=REPO, capture_output=True, text=True, timeout=600,
    )
    payload = read_payload(report) if report.exists() else None
    return proc.returncode, payload, proc.stdout + proc.stderr


# The three files this script is allowed to write to, and nothing else.
SCOPE_FILES = (OBSERVER, VERDICTS, DRIVER)


def assert_scope() -> list[str]:
    """Check EVERY mutation's target path against the three lane files.

    The listing is printed so the log shows which file each mutation touches; a target
    outside the three is a violation and is reported instead of being written.
    """
    violations: list[str] = []
    for name, path, _old, _new, _test, _red in MUTATIONS:
        allowed = path in SCOPE_FILES
        print(f"scope: {name}: {path.relative_to(REPO)} ({'in scope' if allowed else 'OUTSIDE THE SCOPE'})")
        if not allowed:
            violations.append(f"{name}: {path}")
    counts: dict[Path, int] = {path: 0 for path in SCOPE_FILES}
    for mutation in MUTATIONS:
        counts[mutation[1]] += 1
    for path, count in counts.items():
        print(f"scope: {path.relative_to(REPO)} — {count} mutations")
    print(f"scope: {len(MUTATIONS)} mutations in {len(SCOPE_FILES)} files; "
          f"{len(violations)} outside the scope")
    return violations


def main() -> int:
    parser = argparse.ArgumentParser(description="the negative-control mutations of the claim observer")
    parser.add_argument("--collect", action="store_true",
                        help="record what the reporter said WITHOUT failing: used to derive the expectations")
    parser.add_argument("--reports-dir", default="",
                        help="where the raw reporter JSON and the console output of every mutation are kept")
    parser.add_argument("--out", default=str(OUT))
    args = parser.parse_args()

    # The scope is checked FIRST, before the self-test and before a single byte is
    # written: every mutation's target has to be one of the three lane files.
    violations = assert_scope()
    if violations:
        for line in violations:
            print(f"SCOPE VIOLATION: {line}")
        print("refusing to write outside the scope")
        return 1

    # The instrument's own control runs FIRST: a harness that cannot say what a red is
    # says nothing about the rules it checks.
    selftest = REPO / "docs/execution/nl-011-queue-recovery/nl011-v2-mutation-attribution-selftest.py"
    selftest_run = subprocess.run([sys.executable, "-I", str(selftest)], cwd=REPO,
                                   capture_output=True, text=True)
    print(f"attribution self-test: exit {selftest_run.returncode}")
    if selftest_run.returncode != 0:
        print(selftest_run.stdout)
        print(selftest_run.stderr)
        return 1

    install_signal_handlers()

    reports_dir = Path(args.reports_dir) if args.reports_dir else None
    if reports_dir is not None:
        reports_dir.mkdir(parents=True, exist_ok=True)

    results = []
    failures = []
    with tempfile.TemporaryDirectory(prefix="nl011-claim-mutations-") as tmp:
        workdir = Path(tmp)
        for name, path, old, new, test, expected_red in MUTATIONS:
            original_bytes = path.read_bytes()
            original = original_bytes.decode("utf-8")
            original_sha = sha(path)
            if old not in original:
                # A mutation whose anchor is gone is NOT a mutation that passed: it is a
                # mutation that did not run. It is recorded as a row of its own, and the
                # round fails, because a silently dropped mutation would be reported as
                # one that proved something.
                problem = "the mutation anchor is not in the file any more"
                failures.append(f"{name}: {problem}")
                print(f"{name}: {problem}")
                results.append({
                    "mutation": name,
                    "file": str(path.relative_to(REPO)),
                    "test_file": test,
                    "sha_before": original_sha,
                    "sha_after": original_sha,
                    "restored": True,
                    "exit_code": -1,
                    "started_at": None,
                    "finished_at": None,
                    "expected_red": list(expected_red),
                    "observed_red": [],
                    "expected_classes": {},
                    "observed_classes": {},
                    "observed_sites": {},
                    "attribution": "not run",
                    "problems": [problem],
                    "failure_messages": [],
                    "suite_errors": [],
                })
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
                # The restore cannot be interrupted, and it is checked afterwards.
                write_bytes_uninterruptible(path, original_bytes)
                _IN_FLIGHT.clear()
            finished = now()
            after_sha = sha(path)
            restored = after_sha == original_sha

            observed: list[str] = []
            suite_errors: list[str] = []
            messages: list[str] = []
            classes: dict[str, str] = {}
            sites: dict[str, str] = {}
            problems: list[str] = []
            expected_classes = {
                title: EXPECTED_CLASSES.get(name, {}).get(title, ASSERTION)
                for title in expected_red
            }
            if payload is None:
                problems.append("the reporter's JSON could not be read")
            else:
                observed = extract_failures(payload)
                suite_errors = extract_suite_errors(payload)
                messages = failure_messages(payload)
                classes = extract_failure_classes(payload)
                sites = extract_failure_sites(payload)
                problems.extend(compare_red_sets(expected_red, observed))
                if suite_errors:
                    problems.append("the file could not be collected: " + " | ".join(suite_errors))
                # The failures have to come from the EXPECTED file: a failure of another
                # file is not a failure of the expected case.
                files = extract_suite_files(payload)
                if not any(file_matches(test, actual) for actual in files):
                    problems.append(f"the failures did not come from the expected file: {test}")
                # And every expected case has to have failed with the EXPECTED CLASS: a
                # case that threw is not a rule that cannot fail.
                problems.extend(compare_failure_classes(expected_classes, classes))
            if code != 1:
                problems.append(f"the mutated run did not exit 1 (exit {code})")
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
                "expected_classes": expected_classes,
                "observed_classes": classes,
                "observed_sites": sites,
                "attribution": "exact" if not problems else "mismatch",
                "problems": problems,
                "failure_messages": messages,
                "suite_errors": suite_errors,
            })
            if problems and not args.collect:
                failures.extend(f"{name}: {problem}" for problem in problems)
            print(f"{name}: exit {code}, restored={restored}, observed_red={observed},"
                  f" classes={classes}, problems={problems}")
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps({
        "results": results,
        "failures": failures,
        "collect": args.collect,
        "test_file": TEST,
        "attribution": "the reporter's own failing set, compared with the expected set for exact equality",
    }, indent=1) + "\n", encoding="utf-8")
    print(f"evidence: {out_path}")
    if failures:
        for failure in failures:
            print(f"FAILURE: {failure}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
