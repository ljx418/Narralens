/**
 * NL-011 · the EPHEMERAL claim observer, and the verdict that cannot be fooled by one.
 *
 * The Round 9 review matrix asks for what a queue snapshot cannot give: the proof that
 * producers REALLY asked the shared media budget for the one slot while the holder had
 * it, and that the answer they really got was `CAPACITY_EXHAUSTED` with `occupied=1`
 * and `capacity=1`.
 *
 * These are FOCUSED tests of the observer and of the verdict over its trace:
 *
 *  - the observer DELEGATES to the real method exactly once and writes down what the
 *    real call returned;
 *  - the holder's lease is read INDEPENDENTLY, before and after every observed call, and
 *    the two reads are provably two reads;
 *  - the caller is read from the DIRECT CALL FRAME, by an exact equality of the fully
 *    resolved path of the production module — a lookalike path, a more distant ancestor
 *    frame or a frame that is not a claim of the module count for nothing;
 *  - a REAL producer's claim — a real `CreatedTaskWorker` and a real
 *    `CreatedPreviewWorker` in a real database, refusing a real slot — is attributed to
 *    the production module it came from;
 *  - a DIRECT claim by the round is observed but is NOT a producer's claim, and cannot
 *    satisfy the verdict;
 *  - a refusal only counts when it is behind the holder the round parked, inside the
 *    window in which the round held the one slot, and for one of the round's own
 *    waiters — and the waiter really has to be taken after the release;
 *  - a background poll around two real refusals is kept as a DIAGNOSTIC and does not
 *    redden the verdict;
 *  - the verdict is green only when two distinct producer roles really were refused
 *    behind a live holder, and it is red for every way the trace can lie.
 *
 * No media is rendered, no GPU is used, no browser is started and no candidate is
 * executed: the fixture is an in-process SQLite database and the Host's own producers.
 */
import { expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TaskPrepare } from "../../../src/contracts/agent-driven-types.js";
import type { MediaAdmissionOutcome, MediaAdmissionRequest } from "../../../src/host/media-admission.js";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { PersistentJobStore } from "../../../src/host/persistent-job-store.js";
import { CreatedTaskStore } from "../../../src/host/agent-driven/created-task-store.js";
import { CreatedTaskWorker, type CreatedTaskProcessor } from "../../../src/host/agent-driven/created-task-worker.js";
import { CreatedPreviewWorker } from "../../../src/host/agent-driven/created-preview-worker.js";
import {
  ClaimObserver,
  classifyClaimCaller,
  installClaimObserver,
  isProducerInvocation,
  PRODUCTION_CLAIM_CALL_SITES,
  readCurrentHolderLeaseState,
  readQueuedPreviewIdentity,
  resolveProductionClaimCallSites,
  type HolderLeaseState,
  type ObservedClaim,
  type ObservedHolderLease,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer.js";
import {
  judgeClaimRefusals,
  judgePreReleaseRefusals,
  reconcileEligibleWaiters,
  type ClaimObservation,
  type ClaimRoundFacts,
  type ClaimWaiterFacts,
  type HolderLeaseObservation,
  type PreReleaseRoundFacts,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.js";

const vector = JSON.parse(readFileSync("docs/agent-driven-v1/cp-a0/contract-vectors.json", "utf8"))
  .vectors.find((v: { id: string }) => v.id === "definition:TaskPrepare:valid").value as TaskPrepare;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean): Promise<void> {
  const end = Date.now() + 5000;
  while (!check() && Date.now() < end) await sleep(10);
  expect(check()).toBe(true);
}

/** The production modules, resolved against THIS checkout. */
const SITES = resolveProductionClaimCallSites();

/** The canonical path of one allowed production module. */
const sitePath = (call_site: string): string => {
  const site = SITES.find((candidate) => candidate.call_site === call_site);
  expect(site).toBeDefined();
  return site!.resolved_path;
};

/** A refusal as the real admission reports it. */
function refusal(overrides: Partial<MediaAdmissionOutcome> = {}): MediaAdmissionOutcome {
  return {
    claimed: false, job_id: null, producer: null, reason: "CAPACITY_EXHAUSTED",
    occupied: 1, capacity: 1, head_job_id: null, ...overrides,
  };
}

/** A live holder, as an independent read-only observer would see it. */
function liveHolder(at_ms: number, job_id = "job_holder"): HolderLeaseState {
  return {
    job_id, state: "running", lease_owner: "holder-owner", lease_expires_at: at_ms + 60_000,
    attempt: 1, at: new Date(at_ms).toISOString(), at_ms, read_ok: true, lease_live: true,
  };
}

/** The observation the verdict reads. */
function observation(overrides: Partial<ClaimObservation> = {}): ClaimObservation {
  const at_ms = overrides.at_ms ?? 1_000_000;
  const holder = (at: number, seq: number): HolderLeaseObservation => ({
    job_id: "job_holder", state: "running", lease_owner: "holder-owner",
    lease_expires_at: at + 60_000, attempt: 1, at_ms: at, read_ok: true, lease_live: true,
    read_seq: seq,
  });
  return {
    producer: "created_preview", owner: "preview-owner", request_job_id: "job_preview",
    request_identity: "job_preview", attributed: true,
    call_site: "src/host/agent-driven/created-preview-worker.ts",
    call_site_path: sitePath("src/host/agent-driven/created-preview-worker.ts"),
    claimed: false, reason: "CAPACITY_EXHAUSTED", occupied: 1, capacity: 1, at_ms,
    holder_before: holder(at_ms - 5, 1), holder_after: holder(at_ms + 5, 2), ...overrides,
  };
}

/** One waiter, as the round saw it. */
function waiter(overrides: Partial<ClaimWaiterFacts> = {}): ClaimWaiterFacts {
  return {
    producer: "created_preview", job_id: "job_preview", state_before: "queued",
    attempt_before: 0, lease_owner_before: null, running_events_before: 0,
    running_events_after: 1, running_events_after_release: 1, state_after: "succeeded",
    ...overrides,
  };
}

/** The round's own facts about the one slot. */
function facts(overrides: Partial<ClaimRoundFacts> = {}): ClaimRoundFacts {
  return {
    holder_job_id: "job_holder",
    holder_lease_owner: "holder-owner",
    holder_state: "running",
    holder_lease_expires_at: 1_100_000,
    holder_parked_at_ms: 900_000,
    holder_released_at_ms: 1_100_000,
    waiters: [
      waiter(),
      waiter({ producer: "materialize", job_id: "job_materialize" }),
    ],
    ...overrides,
  };
}

/** The map the driver reads from the producers' own durable inputs. */
const owned = (entries: ReadonlyArray<readonly [string, readonly string[]]>) =>
  new Map<string, readonly string[]>(entries);

/** The two refusals of a round that did everything the matrix asks for. */
const greenPair = () => [
  observation(),
  observation({
    producer: "materialize", owner: "materialize-owner",
    request_job_id: "job_materialize", request_identity: "job_materialize",
    call_site: "src/host/materialize/materialize-service.ts",
    call_site_path: sitePath("src/host/materialize/materialize-service.ts"),
  }),
];

const ownedPair = owned([
  ["created_preview", ["job_preview"]],
  ["materialize", ["job_materialize"]],
]);

/** The SECOND role's refusal, as the round would see it. */
const second = (over: Partial<ClaimObservation> = {}): ClaimObservation => observation({
  producer: "materialize", owner: "materialize-owner",
  request_job_id: "job_materialize", request_identity: "job_materialize",
  call_site: "src/host/materialize/materialize-service.ts",
  call_site_path: sitePath("src/host/materialize/materialize-service.ts"),
  ...over,
});

/** The facts the release gate is allowed to use: the round's waiters WITH their producers. */
function gateFacts(over: Partial<PreReleaseRoundFacts> = {}): PreReleaseRoundFacts {
  return {
    holder_job_id: "job_holder",
    holder_parked_at_ms: 900_000,
    waiters: [
      { job_id: "job_preview", producer: "created_preview" },
      { job_id: "job_materialize", producer: "materialize" },
    ],
    ...over,
  };
}

/** The verdict over a trace, with the round's own facts. */
const judge = (observations: readonly ClaimObservation[], over: Partial<ClaimRoundFacts> = {}) =>
  judgeClaimRefusals({
    observations,
    producer_owned_jobs: ownedPair,
    call_sites: SITES,
    facts: facts(over),
  });

it("the observer delegates to the real method exactly once and writes down what the call returned", () => {
  let calls = 0;
  const answer = refusal();
  const target = {
    claimMedia(_request: MediaAdmissionRequest): MediaAdmissionOutcome {
      calls += 1;
      return answer;
    },
  };
  const holder = liveHolder(Date.now());
  let reads = 0;
  const observer = new ClaimObserver({
    holderState: () => { reads += 1; return holder; },
    resolveIdentity: (request) => `identity:${request.producer}`,
  });
  observer.wrap(target);
  const returned = target.claimMedia({ owner: "owner-1", producer: "created_preview" });
  // The real method was called once, and its answer came back untouched.
  expect(calls).toBe(1);
  expect(returned).toBe(answer);
  expect(observer.seen).toBe(1);
  expect(observer.entries).toHaveLength(1);
  const entry = observer.entries[0]!;
  expect(entry.producer).toBe("created_preview");
  expect(entry.owner).toBe("owner-1");
  expect(entry.reason).toBe("CAPACITY_EXHAUSTED");
  expect(entry.occupied).toBe(1);
  expect(entry.capacity).toBe(1);
  expect(entry.claimed).toBe(false);
  expect(entry.request_identity).toBe("identity:created_preview");
  expect(entry.at_ms).toBeGreaterThan(0);
  expect(entry.threw).toBe(false);
  // The holder was read independently, once before the call and once after it.
  expect(reads).toBe(2);
  expect(entry.holder_before?.job_id).toBe("job_holder");
  expect(entry.holder_after?.job_id).toBe("job_holder");
});

it("the holder's lease is read independently before and after the call, and both reads are kept", () => {
  let reads = 0;
  const observer = new ClaimObserver({
    holderState: () => {
      reads += 1;
      // The first read sees a live holder, the second one does not.
      return reads === 1 ? liveHolder(Date.now()) : { ...liveHolder(Date.now()), lease_live: false };
    },
  });
  const target = { claimMedia: (_request: MediaAdmissionRequest) => refusal() };
  observer.wrap(target);
  target.claimMedia({ owner: "owner-1", producer: "materialize" });
  const entry = observer.entries[0]!;
  expect(entry.holder_before?.lease_live).toBe(true);
  expect(entry.holder_after?.lease_live).toBe(false);
  expect(reads).toBe(2);
  // The two reads are two reads: the observer's own counter says so.
  expect(entry.holder_before?.read_seq).toBe(1);
  expect(entry.holder_after?.read_seq).toBe(2);
});

it("a real fault is recorded and re-thrown unchanged", () => {
  const fault = new Error("the store refused to answer");
  const observer = new ClaimObserver({ holderState: () => liveHolder(Date.now()) });
  const target = { claimMedia: (_request: MediaAdmissionRequest): MediaAdmissionOutcome => { throw fault; } };
  observer.wrap(target);
  let caught: unknown;
  try {
    target.claimMedia({ owner: "owner-1", producer: "materialize" });
  } catch (error) {
    caught = error;
  }
  expect(caught).toBe(fault);
  const entry = observer.entries[0]!;
  expect(entry.threw).toBe(true);
  expect(entry.reason).toBe("THREW");
  expect(entry.occupied).toBeNull();
});

it("a fault in the round's earliest evidence write puts the prototype back exactly, and the fault is re-thrown", () => {
  const original = function (_request: MediaAdmissionRequest): MediaAdmissionOutcome {
    return refusal();
  };
  const target = { claimMedia: original };
  const observer = new ClaimObserver({ holderState: () => liveHolder(Date.now()) });
  const fault = new Error("the first evidence write failed");

  // The prototype IS patched when the round's first step runs — that is the point.
  let patchedDuringTheFirstStep = false;
  let caught: unknown;
  try {
    installClaimObserver(target, observer, () => {
      patchedDuringTheFirstStep = target.claimMedia !== original;
      throw fault;
    });
  } catch (error) {
    caught = error;
  }
  expect(patchedDuringTheFirstStep).toBe(true);
  expect(caught).toBe(fault);
  // The prototype was put back EXACTLY: the original method reference, not a copy of it.
  expect(target.claimMedia).toBe(original);
});

it("a fault in the Host's construction puts the prototype back exactly, and the fault is re-thrown", () => {
  const original = function (_request: MediaAdmissionRequest): MediaAdmissionOutcome {
    return refusal();
  };
  const target = { claimMedia: original };
  const observer = new ClaimObserver({ holderState: () => liveHolder(Date.now()) });
  const fault = new Error("the Host could not be built");

  // The driver's shape: the install and the first step succeed, the Host's construction
  // throws inside the round's scope, and the round's `finally` puts the prototype back.
  const install = installClaimObserver(target, observer, () => { /* the first evidence write */ });
  expect(target.claimMedia).not.toBe(original);
  let caught: unknown;
  try {
    throw fault;
  } catch (error) {
    caught = error;
  } finally {
    install.restore();
  }
  expect(caught).toBe(fault);
  expect(target.claimMedia).toBe(original);
});

it("the prototype is put back on the normal exit as well", () => {
  const original = function (_request: MediaAdmissionRequest): MediaAdmissionOutcome {
    return refusal();
  };
  const target = { claimMedia: original };
  const observer = new ClaimObserver({ holderState: () => liveHolder(Date.now()) });
  const install = installClaimObserver(target, observer, () => { /* the first evidence write */ });
  expect(target.claimMedia).not.toBe(original);
  install.restore();
  // The SAME assertion as the two fault cases: the original method reference is back.
  expect(target.claimMedia).toBe(original);
});

it("the driver patches the prototype INSIDE the round's restoring scope", () => {
  const source = readFileSync(
    "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts", "utf8");
  // The restore of the round's scope.
  const restore = source.indexOf("restoreClaimObserver?.()");
  expect(restore).toBeGreaterThan(0);
  // The `try` that owns it.
  const scope = source.lastIndexOf("\n  try {", restore);
  expect(scope).toBeGreaterThan(0);
  // The install is INSIDE that scope: an install that happened before it would survive a
  // fault in the Host's construction, and the production class would stay patched.
  const install = source.indexOf("installClaimObserver(");
  expect(install).toBeGreaterThan(scope);
  expect(install).toBeLessThan(restore);
});

it("the caller is read from the DIRECT call frame, and only a Host producer counts", () => {
  const task = sitePath("src/host/agent-driven/created-task-worker.ts");
  const preview = sitePath("src/host/agent-driven/created-preview-worker.ts");
  const materialize = sitePath("src/host/materialize/materialize-service.ts");

  // A stack with none of the round's producer modules is not a producer's call.
  expect(classifyClaimCaller("at Object.<anonymous> (/repo/tests/agent-driven/integration/x.test.ts:1:1)"))
    .toMatchObject({ attributed: false, call_site: null, producer: null });
  expect(classifyClaimCaller(null).attributed).toBe(false);

  // The DIRECT frame of the production module, in one of its own claim functions.
  expect(classifyClaimCaller(`at CreatedTaskWorker.drain (${task}:66:15)`))
    .toMatchObject({ attributed: true, call_site: "src/host/agent-driven/created-task-worker.ts", producer: "created_task" });
  expect(classifyClaimCaller(`at CreatedPreviewWorker.drain (${preview}:195:15)`))
    .toMatchObject({ attributed: true, call_site: "src/host/agent-driven/created-preview-worker.ts", producer: "created_preview" });
  // A PRIVATE method of the module is named without its class, and still counts.
  expect(classifyClaimCaller(`at #claim (${materialize}:383:15)`))
    .toMatchObject({ attributed: true, call_site: "src/host/materialize/materialize-service.ts", producer: "materialize" });

  // A frame of the module that is NOT a claim of it is not a claim.
  expect(classifyClaimCaller(`at CreatedTaskWorker.close (${task}:120:5)`))
    .toMatchObject({ attributed: false, call_site: null });

  // A path that merely LOOKS like the module is not the module.
  expect(classifyClaimCaller(`at drain (/tmp/src/host/agent-driven/created-preview-worker.ts.fake.ts:66:15)`))
    .toMatchObject({ attributed: false, call_site: null });
  expect(classifyClaimCaller(`at drain (${task}.bak:66:15)`))
    .toMatchObject({ attributed: false, call_site: null });

  // A MORE DISTANT ANCESTOR frame of a production module is not the caller.
  expect(classifyClaimCaller([
    `at Object.<anonymous> (/repo/tests/agent-driven/integration/x.test.ts:405:20)`,
    `at CreatedTaskWorker.drain (${task}:66:15)`,
  ].join("\n"))).toMatchObject({ attributed: false, call_site: null });

  // The allow-list is four modules, one per producer, and nothing else.
  expect(PRODUCTION_CLAIM_CALL_SITES).toHaveLength(4);
  expect(new Set(PRODUCTION_CLAIM_CALL_SITES.map((site) => site.producer)).size).toBe(4);
  for (const site of PRODUCTION_CLAIM_CALL_SITES) {
    expect(site.call_site.startsWith("src/host/")).toBe(true);
    expect(site.functions.length).toBeGreaterThan(0);
  }
  // The resolved paths are ABSOLUTE and they are the modules themselves.
  for (const site of SITES) {
    expect(site.resolved_path.startsWith("/")).toBe(true);
    expect(site.resolved_path.endsWith(site.call_site)).toBe(true);
  }
});

it("the production module and the request role have to agree, and the call has to bind to the producer's own input", () => {
  const task = sitePath("src/host/agent-driven/created-task-worker.ts");
  const attribution = classifyClaimCaller(`at CreatedTaskWorker.drain (${task}:66:15)`);
  expect(attribution.attributed).toBe(true);
  expect(attribution.producer).toBe("created_task");
  // The module belongs to `created_task`, and the request agrees with it.
  expect(isProducerInvocation(attribution, { owner: "o", producer: "created_task" }, true)).toBe(true);
  // The SAME module, but the request names ANOTHER producer: this is not a call of that
  // producer, whatever the module is.
  expect(isProducerInvocation(attribution, { owner: "o", producer: "materialize" }, true)).toBe(false);
  // The request agrees, but the invocation does not bind to the producer's own durable
  // input: it is nobody's call.
  expect(isProducerInvocation(attribution, { owner: "o", producer: "created_task" }, false)).toBe(false);
  // A call that came from no production module at all.
  const nobody = classifyClaimCaller("at Object.<anonymous> (/repo/tests/x.test.ts:1:1)");
  expect(isProducerInvocation(nobody, { owner: "o", producer: "created_task" }, true)).toBe(false);
});

it("the holder is the job that really occupies the shared budget, and only that one", () => {
  const f = fixture();
  try {
    // A job that HOLDS a lease but does NOT occupy the shared budget: it is not
    // running, so it does not spend the one slot.
    const notOccupying = f.mediaJob({
      state: "queued", lease_owner: "holder-owner", lease_expires_at: Date.now() + 60_000,
    });
    // The job that really occupies it.
    const occupying = f.mediaJob({
      state: "running", lease_owner: "holder-owner", lease_expires_at: Date.now() + 60_000,
    });
    const holder = readCurrentHolderLeaseState(f.dbPath);
    expect(holder?.job_id).toBe(occupying);
    expect(holder?.job_id).not.toBe(notOccupying);
    expect(holder?.state).toBe("running");
    expect(holder?.lease_owner).toBe("holder-owner");
  } finally {
    f.close();
  }
});

it("a holder whose lease has expired is not a live holder", () => {
  const f = fixture();
  try {
    // The lease is over: the row still names an owner, but the slot is NOT held.
    f.mediaJob({
      state: "running", lease_owner: "holder-owner", lease_expires_at: Date.now() - 1_000,
    });
    expect(readCurrentHolderLeaseState(f.dbPath)).toBeNull();
  } finally {
    f.close();
  }
});

it("a real producer's call that cannot be bound to its own durable input is not attributed", async () => {
  const f = fixture();
  const holder = f.reserve("holder");
  const waiter = f.reserve("waiter");
  expect(f.jobs.acquireLease(holder.job_id, { owner: "holder-owner", leaseMs: 60_000 })).toBe(true);
  const observer = new ClaimObserver({
    holderState: () => readCurrentHolderLeaseState(f.dbPath),
    // The producer's own durable input cannot be joined to this invocation.
    bindsToOwnInput: () => false,
    max_entries: 64,
  });
  const restore = observer.installOn(PersistentJobStore.prototype);
  const processor: CreatedTaskProcessor = {
    recover: () => {},
    execute: async () => { throw Error("the holder keeps the slot: nothing may be executed"); },
    failed: async () => {},
  };
  const worker = new CreatedTaskWorker(f.revisions, f.tasks, f.jobs, processor, { pollMs: 10 });
  try {
    worker.start();
    await until(() => observer.entries.some((entry) => entry.reason === "CAPACITY_EXHAUSTED"));
    const entry = observer.entries.find((candidate) => candidate.reason === "CAPACITY_EXHAUSTED")!;
    // The call really came from the producer's own module...
    expect(entry.call_site).toBeNull();
    expect(entry.caller_producer).toBe("created_task");
    expect(entry.call_site_function).toMatch(/^(CreatedTaskWorker\.)?drain$/);
    // ...but it cannot be joined to the producer's own durable input, so it is NOT
    // attributed, and an unattributed call is not evidence of contention.
    expect(entry.attributed).toBe(false);
    expect(entry.attribution_problem).toContain("could not be bound");
    const verdict = judge([toObservation(entry)]);
    expect(verdict.ok).toBe(false);
    expect(verdict.qualifying).toBe(0);
    expect(verdict.diagnostics.map((entry) => entry.why).join(" "))
      .toContain("was not made by a Host producer");
  } finally {
    await worker.close();
    restore();
    f.close();
  }
});

it("a REAL producer's claim behind a live holder is observed, attributed and refused with CAPACITY_EXHAUSTED", async () => {
  const f = fixture();
  const holder = f.reserve("holder");
  const waiter = f.reserve("waiter");
  // The holder takes the one slot with a real lease, exactly as the Host does.
  expect(f.jobs.acquireLease(holder.job_id, { owner: "holder-owner", leaseMs: 60_000 })).toBe(true);
  const observer = new ClaimObserver({
    holderState: () => readCurrentHolderLeaseState(f.dbPath),
    bindsToOwnInput: (request, identity) => bindsToOwnInput(f.dbPath, request, identity),
    max_entries: 64,
  });
  const restore = observer.installOn(PersistentJobStore.prototype);
  const processor: CreatedTaskProcessor = {
    recover: () => {},
    execute: async () => { throw Error("the holder keeps the slot: nothing may be executed"); },
    failed: async () => {},
  };
  const worker = new CreatedTaskWorker(f.revisions, f.tasks, f.jobs, processor, { pollMs: 10 });
  try {
    worker.start();
    await until(() => observer.entries.some((entry) => entry.reason === "CAPACITY_EXHAUSTED"));
    const entry = observer.entries.find((candidate) => candidate.reason === "CAPACITY_EXHAUSTED")!;
    // The call came from the PRODUCER's own module — by its OWN resolved path, in one
    // of that module's own claim functions.
    expect(entry.attributed).toBe(true);
    expect(entry.call_site).toBe("src/host/agent-driven/created-task-worker.ts");
    expect(entry.call_site_path).toBe(sitePath("src/host/agent-driven/created-task-worker.ts"));
    expect(entry.call_site_function).toMatch(/^(CreatedTaskWorker\.)?drain$/);
    expect(entry.producer).toBe("created_task");
    // The answer is the REAL one: the shared budget was spent, one slot, one holder.
    expect(entry.claimed).toBe(false);
    expect(entry.occupied).toBe(1);
    expect(entry.capacity).toBe(1);
    // The invocation names the producer's own durable input.
    expect(entry.request_job_id).toBe(waiter.job_id);
    expect(entry.request_identity).toBe(waiter.job_id);
    // The holder's lease was read independently, before and after the call, and it was
    // live across it — with its OWNER, its STATE and its ATTEMPT read too.
    expect(entry.holder_before?.read_ok).toBe(true);
    expect(entry.holder_after?.read_ok).toBe(true);
    expect(entry.holder_before?.lease_live).toBe(true);
    expect(entry.holder_after?.lease_live).toBe(true);
    expect(entry.holder_before?.job_id).toBe(holder.job_id);
    expect(entry.holder_after?.job_id).toBe(holder.job_id);
    expect(entry.holder_before?.lease_owner).toBe("holder-owner");
    expect(entry.holder_after?.lease_owner).toBe("holder-owner");
    expect(entry.holder_before?.state).toBe("running");
    expect(entry.holder_after?.state).toBe("running");
    expect(entry.holder_before?.attempt).toBe(1);
    expect(entry.holder_after?.attempt).toBe(1);
    // The two reads are two reads.
    expect(entry.holder_before?.read_seq).not.toBe(entry.holder_after?.read_seq);
    // The real refusal changed nothing: the refused job is still queued, with no attempt.
    expect(f.revisions.readJob(waiter.job_id)).toMatchObject({ state: "queued", attempt: 0 });
  } finally {
    await worker.close();
    restore();
    f.close();
  }
});

it("TWO DIFFERENT real producer roles really were refused behind the same live holder", async () => {
  const f = fixture({ preview: true });
  const holder = f.reserve("holder");
  const waiter = f.reserve("waiter");
  // The holder takes the one slot with a real lease, exactly as the Host does.
  expect(f.jobs.acquireLease(holder.job_id, { owner: "holder-owner", leaseMs: 60_000 })).toBe(true);
  const observer = new ClaimObserver({
    holderState: () => readCurrentHolderLeaseState(f.dbPath),
    // The preview producer asks for the slot without naming a job; its identity is the
    // queued job of its OWN durable input, read from the ledger, not from the request.
    resolveIdentity: (request) => request.expectJobId
      ?? (request.producer === "created_preview" ? readQueuedPreviewIdentity(f.dbPath) : null),
    bindsToOwnInput: (request, identity) => bindsToOwnInput(f.dbPath, request, identity),
    max_entries: 64,
  });
  const restore = observer.installOn(PersistentJobStore.prototype);
  const processor: CreatedTaskProcessor = {
    recover: () => {},
    execute: async () => { throw Error("the holder keeps the slot: nothing may be executed"); },
    failed: async () => {},
  };
  const worker = new CreatedTaskWorker(f.revisions, f.tasks, f.jobs, processor, { pollMs: 10 });
  try {
    // The FIRST real producer: its own production module asks for the slot.
    worker.start();
    await until(() => observer.entries.some((entry) =>
      entry.producer === "created_task" && entry.reason === "CAPACITY_EXHAUSTED"));
    const taskEntry = observer.entries.find((entry) =>
      entry.producer === "created_task" && entry.reason === "CAPACITY_EXHAUSTED")!;
    // The SECOND real producer: the same one slot, from its own production module.
    f.previewWorker!.drain();
    const previewEntry = observer.entries.find((entry) => entry.producer === "created_preview");
    expect(previewEntry).toBeDefined();

    for (const entry of [taskEntry, previewEntry!]) {
      // Each refusal came from that producer's OWN production module, and the request
      // and the call site agree about who is asking.
      expect(entry.attributed).toBe(true);
      expect(entry.claimed).toBe(false);
      // The answer is the REAL one: the shared budget was spent, one slot, one holder.
      expect(entry.reason).toBe("CAPACITY_EXHAUSTED");
      expect(entry.occupied).toBe(1);
      expect(entry.capacity).toBe(1);
      // The holder's lease was read independently, before and after the call, and it was
      // live across it — the SAME holder for both producers.
      expect(entry.holder_before?.read_ok).toBe(true);
      expect(entry.holder_after?.read_ok).toBe(true);
      expect(entry.holder_before?.lease_live).toBe(true);
      expect(entry.holder_after?.lease_live).toBe(true);
      expect(entry.holder_before?.job_id).toBe(holder.job_id);
      expect(entry.holder_after?.job_id).toBe(holder.job_id);
      expect(entry.holder_before?.lease_owner).toBe("holder-owner");
      expect(entry.holder_after?.lease_owner).toBe("holder-owner");
      expect(entry.holder_before?.read_seq).not.toBe(entry.holder_after?.read_seq);
    }
    // Each call came from the module that belongs to that producer, by its own path.
    expect(taskEntry.call_site).toBe("src/host/agent-driven/created-task-worker.ts");
    expect(taskEntry.call_site_path).toBe(sitePath("src/host/agent-driven/created-task-worker.ts"));
    expect(taskEntry.producer).toBe("created_task");
    expect(previewEntry!.call_site).toBe("src/host/agent-driven/created-preview-worker.ts");
    expect(previewEntry!.call_site_path).toBe(sitePath("src/host/agent-driven/created-preview-worker.ts"));
    expect(previewEntry!.producer).toBe("created_preview");
    // Each invocation joins to the durable job of ITS OWN producer.
    expect(taskEntry.request_job_id).toBe(waiter.job_id);
    expect(taskEntry.request_identity).toBe(waiter.job_id);
    expect(previewEntry!.request_job_id).toBeNull();
    expect(previewEntry!.request_identity).toBe(f.previewJobId);
    // The real refusals changed nothing: both jobs are still queued, with no attempt.
    expect(f.revisions.readJob(waiter.job_id)).toMatchObject({ state: "queued", attempt: 0 });
    expect(f.revisions.readJob(f.previewJobId!)).toMatchObject({ state: "queued", attempt: 0 });
  } finally {
    await worker.close();
    await f.previewWorker?.close();
    restore();
    f.close();
  }
});

it("the real refusal is bound to the round's holder, its window and its waiter, and the waiter is really taken after the release", async () => {
  const f = fixture();
  // The holder is a media job that NO producer owns: it occupies the one slot, and
  // releasing it does not put it at the head of anybody's queue.
  const holder = f.orphanMediaJob();
  const waiter = f.reserve("waiter");
  expect(f.jobs.acquireLease(holder, { owner: "holder-owner", leaseMs: 60_000 })).toBe(true);
  const observer = new ClaimObserver({
    holderState: () => readCurrentHolderLeaseState(f.dbPath),
    bindsToOwnInput: (request, identity) => bindsToOwnInput(f.dbPath, request, identity),
    max_entries: 256,
  });
  const restore = observer.installOn(PersistentJobStore.prototype);
  const worker = new CreatedTaskWorker(f.revisions, f.tasks, f.jobs, settlingProcessor(f), { pollMs: 10 });
  try {
    const parkedAtMs = Date.now();
    worker.start();
    await until(() => observer.entries.some((entry) => entry.reason === "CAPACITY_EXHAUSTED"));
    const refusalEntry = observer.entries.find((entry) => entry.reason === "CAPACITY_EXHAUSTED")!;

    // What the round saw of the waiter BEFORE the release: queued, attempt 0, no lease
    // and no `running` event. This is read from the ledger, not asserted.
    const before = jobRow(f.dbPath, waiter.job_id)!;
    const eventsBefore = runningEvents(f.dbPath, waiter.job_id).length;
    expect(before.state).toBe("queued");
    expect(before.attempt).toBe(0);
    expect(before.lease_owner).toBeNull();
    expect(eventsBefore).toBe(0);

    // The round gives the one slot back, and the waiter is REALLY taken afterwards.
    const releasedAtMs = Date.now();
    expect(f.jobs.releaseLease(holder, "holder-owner")).toBe(true);
    await until(() => runningEvents(f.dbPath, waiter.job_id).length > 0);
    const after = jobRow(f.dbPath, waiter.job_id)!;
    const eventsAfter = runningEvents(f.dbPath, waiter.job_id);

    const waiterFacts: ClaimWaiterFacts = {
      producer: "created_task",
      job_id: waiter.job_id,
      state_before: before.state,
      attempt_before: before.attempt,
      lease_owner_before: before.lease_owner,
      running_events_before: eventsBefore,
      running_events_after: eventsAfter.length,
      running_events_after_release: eventsAfter.filter((event) =>
        event.created_at >= new Date(releasedAtMs).toISOString()).length,
      state_after: after.state,
    };
    expect(waiterFacts.running_events_after_release).toBeGreaterThanOrEqual(1);
    expect(waiterFacts.state_after).not.toBe("queued");

    // And the verdict over that REAL refusal, with the round's own facts, is green.
    const verdict = judgeClaimRefusals({
      observations: [toObservation(refusalEntry)],
      producer_owned_jobs: owned([["created_task", [waiter.job_id]]]),
      call_sites: SITES,
      facts: facts({
        holder_job_id: holder,
        holder_lease_owner: "holder-owner",
        holder_state: "running",
        holder_parked_at_ms: parkedAtMs,
        holder_released_at_ms: releasedAtMs,
        waiters: [waiterFacts],
      }),
      required_roles: 1,
    });
    expect(verdict.reasons).toEqual([]);
    expect(verdict.ok).toBe(true);
    expect(verdict.refused_roles).toEqual(["created_task"]);
    expect(verdict.qualifying).toBe(1);
  } finally {
    await worker.close();
    restore();
    f.close();
  }
});

it("a direct claim by the round is observed but is not a producer's claim", () => {
  const f = fixture();
  const holder = f.reserve("holder");
  const waiter = f.reserve("waiter");
  expect(f.jobs.acquireLease(holder.job_id, { owner: "holder-owner", leaseMs: 60_000 })).toBe(true);
  const observer = new ClaimObserver({
    holderState: () => readCurrentHolderLeaseState(f.dbPath),
    bindsToOwnInput: (request, identity) => bindsToOwnInput(f.dbPath, request, identity),
    max_entries: 64,
  });
  const restore = observer.installOn(PersistentJobStore.prototype);
  try {
    // The round itself claims the slot. The refusal is real, but nobody of the Host
    // asked: the call did not come from a producer module.
    const outcome = f.jobs.claimMedia({ owner: "driver", producer: "created_task", expectJobId: waiter.job_id });
    expect(outcome.reason).toBe("CAPACITY_EXHAUSTED");
    const entry = observer.entries[0]!;
    expect(entry.reason).toBe("CAPACITY_EXHAUSTED");
    expect(entry.attributed).toBe(false);
    expect(entry.call_site).toBeNull();
    const verdict = judge([toObservation(entry)]);
    expect(verdict.ok).toBe(false);
    // It is a DIAGNOSTIC, not a failure of the round: a producer's poll is not
    // contention. But a round with nothing else is not green either.
    expect(verdict.diagnostics.map((entry) => entry.why).join(" "))
      .toContain("was not made by a Host producer");
    expect(verdict.qualifying).toBe(0);
    expect(verdict.reasons.join(" ")).toContain("only 0 producer role(s)");
  } finally {
    restore();
    f.close();
  }
});

it("the verdict is green only when two distinct producer roles really were refused behind a live holder", () => {
  const green = judge(greenPair());
  expect(green.ok).toBe(true);
  expect(green.reasons).toEqual([]);
  expect([...green.refused_roles].sort()).toEqual(["created_preview", "materialize"]);
  expect(green.qualifying).toBe(2);

  // One role is not two roles.
  const oneRole = judge([
    observation(),
    observation({
      producer: "created_preview", call_site: "src/host/agent-driven/created-preview-worker.ts",
      call_site_path: sitePath("src/host/agent-driven/created-preview-worker.ts"),
      request_job_id: "job_materialize", request_identity: "job_materialize",
    }),
  ]);
  expect(oneRole.ok).toBe(false);
  expect(oneRole.reasons.join(" ")).toContain("only 1 producer role(s)");

  // The budget was not spent one-for-one.
  expect(judge([observation(), observation({
    producer: "materialize", request_job_id: "job_materialize", request_identity: "job_materialize",
    call_site: "src/host/materialize/materialize-service.ts",
    call_site_path: sitePath("src/host/materialize/materialize-service.ts"), occupied: 2,
  })]).reasons.join(" ")).toContain("expected occupied=1, capacity=1");

  // The holder was not live across the call.
  expect(judge([observation(), observation({
    producer: "materialize", request_job_id: "job_materialize", request_identity: "job_materialize",
    call_site: "src/host/materialize/materialize-service.ts",
    call_site_path: sitePath("src/host/materialize/materialize-service.ts"),
    holder_before: { ...observation().holder_before!, lease_live: false },
  })]).reasons.join(" ")).toContain("the holder held no live lease before the call");

  // An identity that is not one of the round's own waiters is NOT evidence of this
  // round's contention: it is a diagnostic, and it is never counted as a refusal.
  expect(judge([observation(), observation({
    producer: "materialize", request_job_id: "job_materialize", request_identity: "job_somebody_else",
    call_site: "src/host/materialize/materialize-service.ts",
    call_site_path: sitePath("src/host/materialize/materialize-service.ts"),
  })]).diagnostics.map((entry) => entry.why).join(" "))
    .toContain("not for one of the round's own waiters");

  // The invocation does not join to the producer's own durable input: the identity IS
  // one of the round's waiters OF THAT PRODUCER, but it is NOT a durable job the
  // producer owns. That is the rule, and it has to be reachable to be worth a case.
  expect(judge([
    observation(),
    observation({
      producer: "materialize", request_job_id: "job_materialize_2", request_identity: "job_materialize_2",
      call_site: "src/host/materialize/materialize-service.ts",
      call_site_path: sitePath("src/host/materialize/materialize-service.ts"),
    }),
  ], {
    waiters: [
      waiter(),
      waiter({ producer: "materialize", job_id: "job_materialize" }),
      waiter({ producer: "materialize", job_id: "job_materialize_2" }),
    ],
  }).reasons.join(" ")).toContain("is not a durable job of materialize");

  // The holder is the refusing producer's own job: nothing was contended.
  expect(judge([observation(), observation({
    producer: "materialize", request_job_id: "job_materialize", request_identity: "job_materialize",
    call_site: "src/host/materialize/materialize-service.ts",
    call_site_path: sitePath("src/host/materialize/materialize-service.ts"),
    holder_before: { ...observation().holder_before!, job_id: "job_materialize" },
    holder_after: { ...observation().holder_after!, job_id: "job_materialize" },
  })]).reasons.join(" ")).toContain("the holder is the refusing producer's own job");

  // The call site and the producer have to agree.
  expect(judge([observation(), observation({
    producer: "materialize", request_job_id: "job_materialize", request_identity: "job_materialize",
    call_site: "src/host/agent-driven/created-task-worker.ts",
    call_site_path: sitePath("src/host/agent-driven/created-task-worker.ts"),
  })]).reasons.join(" ")).toContain("belongs to created_task, not to materialize");

  // A call site nobody produces from is a forged trace.
  expect(judge([observation(), observation({
    producer: "materialize", request_job_id: "job_materialize", request_identity: "job_materialize",
    call_site: "src/host/not-a-producer.ts", call_site_path: "/repo/src/host/not-a-producer.ts",
  })]).reasons.join(" ")).toContain("names an unknown call site");

  // A call that did not come through the module's OWN path is a forged trace.
  expect(judge([observation(), observation({
    producer: "materialize", request_job_id: "job_materialize", request_identity: "job_materialize",
    call_site: "src/host/materialize/materialize-service.ts",
    call_site_path: "/tmp/src/host/materialize/materialize-service.ts",
  })]).reasons.join(" ")).toContain("was reached through");

  // An allow-list that was not supplied refuses every refusal.
  expect(judgeClaimRefusals({
    observations: greenPair(), producer_owned_jobs: ownedPair, call_sites: [], facts: facts(),
  }).ok).toBe(false);

  // A round that hands in no facts refuses every refusal.
  expect(judgeClaimRefusals({
    observations: greenPair(), producer_owned_jobs: ownedPair, call_sites: SITES,
    facts: facts({ holder_job_id: "", waiters: [] }),
  }).ok).toBe(false);
});

it("a refusal behind another holder, outside the window, or for another job is not evidence", () => {
  // A DIFFERENT holder: the round parked one job, and this refusal happened behind
  // another one.
  const otherHolder = judge([observation({
    holder_before: { ...observation().holder_before!, job_id: "job_somebody_else" },
    holder_after: { ...observation().holder_after!, job_id: "job_somebody_else" },
  })]);
  expect(otherHolder.ok).toBe(false);
  expect(otherHolder.reasons.join(" ")).toContain("the holder was job_somebody_else");

  // OUTSIDE the window: after the round gave the slot back.
  const afterTheRelease = judge([observation({ at_ms: 1_200_000 })]);
  expect(afterTheRelease.ok).toBe(false);
  expect(afterTheRelease.diagnostics.map((entry) => entry.why).join(" "))
    .toContain("after the holder was released");

  // BEFORE the window: before the round's holder took the slot.
  const beforeThePark = judge([observation({ at_ms: 800_000 })]);
  expect(beforeThePark.ok).toBe(false);
  expect(beforeThePark.diagnostics.map((entry) => entry.why).join(" "))
    .toContain("before the holder was parked");

  // For a job that is NOT one of the round's waiters.
  const notAWaiter = judge([observation({ request_job_id: "job_other", request_identity: "job_other" })]);
  expect(notAWaiter.ok).toBe(false);
  expect(notAWaiter.diagnostics.map((entry) => entry.why).join(" "))
    .toContain("not for one of the round's own waiters");

  // For a waiter of ANOTHER producer.
  const wrongProducer = judge([observation({
    producer: "materialize", request_job_id: "job_preview", request_identity: "job_preview",
    call_site: "src/host/materialize/materialize-service.ts",
    call_site_path: sitePath("src/host/materialize/materialize-service.ts"),
  })]);
  expect(wrongProducer.ok).toBe(false);
  expect(wrongProducer.reasons.join(" ")).toContain("is the waiter of created_preview");
});

it("a named request whose job is not the resolved identity is red", () => {
  // The request NAMED a job, and the durable input resolved to another one. That is a
  // request for something else, and it cannot count.
  const mismatch = judge([observation({
    request_job_id: "job_something_else", request_identity: "job_preview",
  })]);
  expect(mismatch.ok).toBe(false);
  expect(mismatch.reasons.join(" ")).toContain("are not the same job");

  // The named job IS the resolved identity, in BOTH roles of a real pair: that is the
  // good case, and a round with two really refused roles is green.
  const good = judge(greenPair());
  expect(good.ok).toBe(true);
  expect(good.reasons).toEqual([]);
});

it("the holder's owner, state, attempt and expiry are checked on both sides of the call", () => {
  const second = observation({
    producer: "materialize", request_job_id: "job_materialize", request_identity: "job_materialize",
    call_site: "src/host/materialize/materialize-service.ts",
    call_site_path: sitePath("src/host/materialize/materialize-service.ts"),
  });
  /** The second refusal, with its BEFORE read changed. */
  const withBefore = (holder_over: Partial<HolderLeaseObservation>): ClaimObservation[] => [
    observation(),
    { ...second, holder_before: { ...second.holder_before!, ...holder_over } },
  ];
  /** The second refusal, with BOTH reads changed. */
  const withBoth = (holder_over: Partial<HolderLeaseObservation>): ClaimObservation[] => [
    observation(),
    { ...second,
      holder_before: { ...second.holder_before!, ...holder_over },
      holder_after: { ...second.holder_after!, ...holder_over } },
  ];
  /** The second refusal, with its AFTER read changed. */
  const withAfter = (holder_over: Partial<HolderLeaseObservation>): ClaimObservation[] => [
    observation(),
    { ...second, holder_after: { ...second.holder_after!, ...holder_over } },
  ];

  // A DIFFERENT owner across the call: the slot changed hands under the refusal.
  expect(judge(withBefore({ lease_owner: "somebody-else" })).reasons.join(" "))
    .toContain("lease owner changed across the call");

  // A DIFFERENT attempt across the call: the job was claimed again under the refusal.
  expect(judge(withBefore({ attempt: 2 })).reasons.join(" "))
    .toContain("attempt changed across the call");

  // A state that changed across the call.
  expect(judge(withBefore({ state: "queued" })).reasons.join(" "))
    .toContain("state changed across the call");

  // A state that does not occupy the shared budget at all.
  expect(judge(withBoth({ state: "queued" })).reasons.join(" "))
    .toContain("not the running the round saw");

  // An expiry that moved BACKWARDS: the lease was taken away, not renewed. The AFTER
  // read is the LOWER one, and the call happened before BOTH expiries, so the rule
  // under test is the backwards rule and nothing else.
  expect(judge(withAfter({ lease_expires_at: 1_050_000 })).reasons.join(" "))
    .toContain("expiry moved backwards");

  // An expiry that fell between the two reads: the lease was gone when the call was
  // made.
  expect(judge(withBefore({ lease_expires_at: 999_999 })).reasons.join(" "))
    .toContain("after the holder's lease had expired");

  // A REUSED read: the same read for both sides of the call.
  const reused = observation({
    producer: "materialize", request_job_id: "job_materialize", request_identity: "job_materialize",
    call_site: "src/host/materialize/materialize-service.ts",
    call_site_path: sitePath("src/host/materialize/materialize-service.ts"),
    holder_after: observation().holder_before,
  });
  expect(judge([observation(), reused]).reasons.join(" "))
    .toContain("the same holder read was used for both sides of the call");

  // A MISSING after-read.
  expect(judge([observation(), { ...second, holder_after: null }]).reasons.join(" "))
    .toContain("was not read independently before and after the call");
});

it("a background poll around two real refusals is a diagnostic and does not redden the verdict", () => {
  // The preview worker polls while it has nothing to do. Its poll really gets
  // CAPACITY_EXHAUSTED, and it really comes from the production module — but it is not
  // for one of the round's waiters, so it is a diagnostic and not a failure.
  const background = observation({
    producer: "created_preview", request_job_id: null, request_identity: "job_nobody",
    at_ms: 950_000,
  });
  const verdict = judge([background, ...greenPair()]);
  expect(verdict.ok).toBe(true);
  expect(verdict.reasons).toEqual([]);
  expect(verdict.qualifying).toBe(2);
  expect(verdict.refusals_seen).toBe(3);
  expect(verdict.diagnostics.map((entry) => entry.why).join(" "))
    .toContain("not for one of the round's own waiters");

  // The same poll, but from NO production module at all: still a diagnostic.
  const notAProducer = observation({
    producer: "created_preview", attributed: false, call_site: null, call_site_path: null,
    request_job_id: null, request_identity: "job_nobody", at_ms: 950_000,
  });
  const other = judge([notAProducer, ...greenPair()]);
  expect(other.ok).toBe(true);
  expect(other.diagnostics.map((entry) => entry.why).join(" "))
    .toContain("was not made by a Host producer");
});

it("a missing or forged observer result is red", () => {
  // Nothing was observed at all.
  const missing = judge([]);
  expect(missing.ok).toBe(false);
  expect(missing.reasons.join(" ")).toContain("no claim invocation was observed at all");

  // A refusal that is not the shared budget being spent.
  expect(judge([observation({ reason: "LOCK_BUSY" })]).reasons.join(" "))
    .toContain("no claim invocation was refused with CAPACITY_EXHAUSTED");

  // A trace that claims everything and proves nothing: no independent holder read.
  const forged = judge([observation({ holder_before: null, holder_after: null })]);
  expect(forged.ok).toBe(false);
  expect(forged.reasons.join(" ")).toContain("the holder's lease was not read independently");

  // A trace that claims a producer it cannot name.
  expect(judge([observation({ attributed: true, call_site: null, call_site_path: null })]).reasons.join(" "))
    .toContain("the refusal names no production call site");
});

it("the release gate counts only the refusals that belong to this round", () => {
  // ONE refusal that really belongs to the round, and a second one that is attributed
  // and inside the window but for a job the round never saw waiting. The gate counts
  // one role: a refusal for somebody else's job says nothing about THIS contention.
  const unrelated = judgePreReleaseRefusals({
    observations: [observation(), second({
      request_job_id: "job_somebody_else", request_identity: "job_somebody_else",
    })],
    facts: gateFacts(),
  });
  expect(unrelated.ok).toBe(false);
  expect(unrelated.roles).toEqual(["created_preview"]);
  expect(unrelated.qualifying).toBe(1);
  expect(unrelated.rejected.map((entry) => entry.why).join(" "))
    .toContain("not for one of the round's own waiters");

  // The second refusal's holder read is MISSING: it still does not count, and the gate
  // says why instead of crashing on the missing read.
  const missingRead = judgePreReleaseRefusals({
    observations: [observation(), second({ holder_before: null })],
    facts: gateFacts(),
  });
  expect(missingRead.ok).toBe(false);
  expect(missingRead.roles).toEqual(["created_preview"]);
  expect(missingRead.rejected.map((entry) => entry.why).join(" "))
    .toContain("not read independently before and after the call");

  // The second refusal names ANOTHER holder: it is not this round's contention.
  const otherHolder = judgePreReleaseRefusals({
    observations: [observation(), second({
      holder_before: { ...observation().holder_before!, job_id: "job_somebody_else" },
      holder_after: { ...observation().holder_after!, job_id: "job_somebody_else" },
    })],
    facts: gateFacts(),
  });
  expect(otherHolder.ok).toBe(false);
  expect(otherHolder.roles).toEqual(["created_preview"]);
  expect(otherHolder.rejected.map((entry) => entry.why).join(" ")).toContain("the round parked");

  // The second refusal did not report the shared budget as spent.
  const notSpent = judgePreReleaseRefusals({
    observations: [observation(), second({ occupied: 2 })],
    facts: gateFacts(),
  });
  expect(notSpent.ok).toBe(false);
  expect(notSpent.roles).toEqual(["created_preview"]);
  expect(notSpent.rejected.map((entry) => entry.why).join(" "))
    .toContain("expected occupied=1, capacity=1");

  // TWO refusals that really belong to the round: the gate is satisfied, and it names
  // the waiters it is about.
  const two = judgePreReleaseRefusals({ observations: greenPair(), facts: gateFacts() });
  expect(two.ok).toBe(true);
  expect(two.reasons).toEqual([]);
  expect([...two.roles].sort()).toEqual(["created_preview", "materialize"]);
  expect(two.qualifying).toBe(2);
  expect([...two.eligible_waiter_job_ids].sort()).toEqual(["job_materialize", "job_preview"]);
});

it("the release gate waits for the round's own waiters, two real reads, and the release reconciles exactly those", () => {
  // A REUSED read: the same read on both sides of the call. Two reads are two reads.
  const reused = judgePreReleaseRefusals({
    observations: [observation(), second({ holder_after: observation().holder_before! })],
    facts: gateFacts(),
  });
  expect(reused.ok).toBe(false);
  expect(reused.roles).toEqual(["created_preview"]);
  expect(reused.rejected.map((entry) => entry.why).join(" "))
    .toContain("the same holder read was used for both sides of the call");

  // A read with NO sequence: the observer's own counter says which read it was.
  const noSeq = judgePreReleaseRefusals({
    observations: [observation(), second({ holder_before: { ...observation().holder_before!, read_seq: null } })],
    facts: gateFacts(),
  });
  expect(noSeq.ok).toBe(false);
  expect(noSeq.roles).toEqual(["created_preview"]);
  expect(noSeq.rejected.map((entry) => entry.why).join(" ")).toContain("no read sequence");

  // A refusal for one of the round's OWN waiters, made by a producer that does NOT own
  // that waiter: it is about somebody else's contention.
  const unrelated = judgePreReleaseRefusals({
    observations: [observation(), second({ producer: "created_task" })],
    facts: gateFacts(),
  });
  expect(unrelated.ok).toBe(false);
  expect(unrelated.roles).toEqual(["created_preview"]);
  expect(unrelated.rejected.map((entry) => entry.why).join(" "))
    .toContain("is the waiter of materialize, not of created_task");

  // An AMBIGUOUS association: two producers own the SAME waiter job id.
  const ambiguous = judgePreReleaseRefusals({
    observations: [observation(), second()],
    facts: gateFacts({
      waiters: [
        { job_id: "job_preview", producer: "created_preview" },
        { job_id: "job_materialize", producer: "materialize" },
        { job_id: "job_materialize", producer: "created_task" },
      ],
    }),
  });
  expect(ambiguous.ok).toBe(false);
  expect(ambiguous.roles).toEqual(["created_preview"]);
  expect(ambiguous.rejected.map((entry) => entry.why).join(" ")).toContain("ambiguous");

  // The gate that IS satisfied names the round's own waiters, and only those.
  const qualified = judgePreReleaseRefusals({ observations: greenPair(), facts: gateFacts() });
  expect(qualified.ok).toBe(true);
  expect([...qualified.eligible_waiter_job_ids].sort()).toEqual(["job_materialize", "job_preview"]);

  // And the release reconciles EXACTLY those waiters: one that was never taken is not
  // reconciled, and the reconciliation says which one.
  const reconciliation = reconcileEligibleWaiters({
    eligible_waiter_job_ids: qualified.eligible_waiter_job_ids,
    waiters: [
      waiter(),
      waiter({ producer: "materialize", job_id: "job_materialize", running_events_after_release: 0 }),
    ],
  });
  expect(reconciliation.ok).toBe(false);
  expect(reconciliation.reasons.join(" "))
    .toContain("job_materialize was not taken after the holder was released");
});

it("a record that claims the slot and refuses it at the same time is not a refusal", () => {
  // The real admission never answers that way: the capacity branch answers
  // `claimed: false, reason: CAPACITY_EXHAUSTED`. A record that says both contradicts
  // itself, and a contradiction is never evidence.
  const contradictory = judge([observation(), second({ claimed: true })]);
  expect(contradictory.ok).toBe(false);
  expect(contradictory.qualifying).toBe(1);
  expect(contradictory.reasons.join(" "))
    .toContain("claims the one slot and refuses it at the same time");
  expect(contradictory.reasons.join(" ")).toContain("only 1 producer role(s)");

  // The release gate does not count it either: the gate waits for a SECOND role that
  // really qualifies.
  const gate = judgePreReleaseRefusals({
    observations: [observation(), second({ claimed: true })],
    facts: gateFacts(),
  });
  expect(gate.ok).toBe(false);
  expect(gate.roles).toEqual(["created_preview"]);
  expect(gate.rejected.map((entry) => entry.why).join(" "))
    .toContain("claims the one slot and refuses it");
});

it("a refusal whose holder read is missing is never evidence, and the verdict says why", () => {
  // One of the two roles has no independent holder read. That refusal is not evidence,
  // and the verdict says WHICH rule refused it.
  const missingRead = judge([observation(), second({ holder_before: null })]);
  expect(missingRead.ok).toBe(false);
  expect(missingRead.qualifying).toBe(1);
  expect(missingRead.reasons.join(" "))
    .toContain("the holder's lease was not read independently before and after the call");

  // The release gate does not count it either.
  const gate = judgePreReleaseRefusals({
    observations: [observation(), second({ holder_before: null })],
    facts: gateFacts(),
  });
  expect(gate.ok).toBe(false);
  expect(gate.roles).toEqual(["created_preview"]);
  expect(gate.rejected.map((entry) => entry.why).join(" "))
    .toContain("not read independently before and after the call");
});

it("the eligible waiters are reconciled with the round's own facts after the release", () => {
  // The gate named two waiters, and the round's own facts know both of them: they were
  // really taken after the holder gave the slot back.
  const reconciled = reconcileEligibleWaiters({
    eligible_waiter_job_ids: ["job_preview", "job_materialize"],
    waiters: [waiter(), waiter({ producer: "materialize", job_id: "job_materialize" })],
  });
  expect(reconciled.ok).toBe(true);
  expect(reconciled.reasons).toEqual([]);

  // The eligible waiter was never taken after the release.
  const notTaken = reconcileEligibleWaiters({
    eligible_waiter_job_ids: ["job_preview"],
    waiters: [waiter({ running_events_after_release: 0 })],
  });
  expect(notTaken.ok).toBe(false);
  expect(notTaken.reasons.join(" ")).toContain("was not taken after the holder was released");

  // The eligible waiter is not among the round's own waiters at all.
  const notReconciled = reconcileEligibleWaiters({
    eligible_waiter_job_ids: ["job_ghost"],
    waiters: [waiter()],
  });
  expect(notReconciled.ok).toBe(false);
  expect(notReconciled.reasons.join(" ")).toContain("was not reconciled with the round's own facts");
});

it("the waiter is only evidence when it really waited and was really taken afterwards", () => {
  const second = observation({
    producer: "materialize", request_job_id: "job_materialize", request_identity: "job_materialize",
    call_site: "src/host/materialize/materialize-service.ts",
    call_site_path: sitePath("src/host/materialize/materialize-service.ts"),
  });
  const trace = [observation(), second];
  /** The round's facts, with the SECOND waiter changed. */
  const withWaiter = (over: Partial<ClaimWaiterFacts>): Partial<ClaimRoundFacts> => ({
    waiters: [waiter(), waiter({ producer: "materialize", job_id: "job_materialize", ...over })],
  });

  // The waiter was NOT queued before the release.
  expect(judge(trace, withWaiter({ state_before: "running" })).reasons.join(" "))
    .toContain("before the release, not queued");

  // The waiter had already spent an attempt.
  expect(judge(trace, withWaiter({ attempt_before: 1 })).reasons.join(" ")).toContain("not 0");

  // The waiter already had a `running` event BEFORE the release: it was not waiting.
  expect(judge(trace, withWaiter({ running_events_before: 1 })).reasons.join(" "))
    .toContain("running event(s) before the release");

  // The waiter held a lease before the release: it was not waiting.
  expect(judge(trace, withWaiter({ lease_owner_before: "somebody" })).reasons.join(" "))
    .toContain("held a lease before the release");

  // The waiter was never taken after the release: the refusal proved nothing about it.
  expect(judge(trace, withWaiter({ running_events_after_release: 0 })).reasons.join(" "))
    .toContain("was not taken after the holder was released");

  // The waiter is still queued: the release did not give it the slot.
  expect(judge(trace, withWaiter({ state_after: "queued" })).reasons.join(" "))
    .toContain("still queued after the release");
});

/** Whether the producer's OWN durable input names that job. */
function bindsToOwnInput(
  dbPath: string, request: MediaAdmissionRequest, identity: string | null,
): boolean {
  if (identity === null || identity === "") return false;
  if (request.expectJobId !== undefined && request.expectJobId !== identity) return false;
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const table = request.producer === "created_task" ? "created_task_input"
      : request.producer === "created_preview" ? "created_preview_input"
      : request.producer === "materialize" ? "materialization"
      : "cp_a0_bootstrap_command";
    const rows = db.prepare(`SELECT job_id FROM ${table} WHERE job_id=?`).all(identity);
    return rows.length === 1;
  } catch {
    return false;
  } finally {
    if (db !== undefined) { try { db.close(); } catch { /* already closed */ } }
  }
}

/** The job row of the ledger, read directly. */
function jobRow(dbPath: string, jobId: string):
  { job_id: string; state: string; attempt: number; lease_owner: string | null } | undefined {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    return db.prepare("SELECT job_id, state, attempt, lease_owner FROM job WHERE job_id=?")
      .get(jobId) as { job_id: string; state: string; attempt: number; lease_owner: string | null } | undefined;
  } finally {
    if (db !== undefined) { try { db.close(); } catch { /* already closed */ } }
  }
}

/** The `running` events of one job, read directly. */
function runningEvents(dbPath: string, jobId: string): { job_id: string; type: string; created_at: string }[] {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    return db.prepare("SELECT job_id, type, created_at FROM job_event WHERE job_id=? AND type='running' ORDER BY event_id")
      .all(jobId) as { job_id: string; type: string; created_at: string }[];
  } finally {
    if (db !== undefined) { try { db.close(); } catch { /* already closed */ } }
  }
}

/** A processor that really settles the job it was given. */
function settlingProcessor(f: { readonly jobs: PersistentJobStore }): CreatedTaskProcessor {
  return {
    recover: () => {},
    execute: async (task, lease) => {
      f.jobs.recordCallback(task.job_id, lease, { state: "succeeded" });
    },
    failed: async () => {},
  };
}

/** A file-backed fixture: the observer reads the holder with its OWN connection. */
function fixture(options: { readonly preview?: boolean } = {}): {
  readonly dir: string;
  readonly dbPath: string;
  readonly revisions: RevisionStore;
  readonly jobs: PersistentJobStore;
  readonly tasks: CreatedTaskStore;
  readonly reserve: (name: string) => { readonly job_id: string };
  /** A media job that NO producer owns: it occupies the slot and is nobody's head. */
  readonly orphanMediaJob: () => string;
  /** A media job that NO producer owns, with the occupancy the caller asks for. */
  readonly mediaJob: (over: {
    readonly state: string;
    readonly lease_owner: string | null;
    readonly lease_expires_at: number | null;
    readonly attempt?: number;
  }) => string;
  readonly close: () => void;
  /** The queued preview job of the SECOND producer, when the fixture carries one. */
  readonly previewJobId: string | null;
  /** The REAL preview producer of the Host, when the fixture carries one. */
  readonly previewWorker: CreatedPreviewWorker | null;
} {
  const dir = mkdtempSync(join(tmpdir(), "nl011-claim-observer-"));
  const dbPath = join(dir, "round.sqlite");
  const revisions = new RevisionStore(dbPath, { mediaCapacity: 1 });
  const jobs = new PersistentJobStore(revisions);
  const tasks = new CreatedTaskStore(revisions, {
    assertAllowed: () => {}, bindStep: () => {},
    assertPrepared: () => { throw Error("no prepared producer"); },
  });
  const reserve = (name: string) => {
    const input = structuredClone(vector);
    input.meta.idempotency_key = name;
    input.execution.run_id = name;
    return tasks.reserve(input, "owner", { job_kind: "snapshot_publish", max_attempts: 3 }).task;
  };
  let orphanCounter = 0;
  const mediaJob = (over: {
    readonly state: string;
    readonly lease_owner: string | null;
    readonly lease_expires_at: number | null;
    readonly attempt?: number;
  }): string => {
    orphanCounter += 1;
    const jobId = `job_orphan_${orphanCounter}`;
    const now = new Date().toISOString();
    revisions.createJobRow({
      job_id: jobId, project_id: vector.project_id, kind: "render",
      payload_digest: "c".repeat(64), state: over.state, lease_owner: over.lease_owner,
      lease_expires_at: over.lease_expires_at, attempt: over.attempt ?? 0, max_attempts: 3,
      cost_status: "unknown", created_at: now, updated_at: now,
    });
    return jobId;
  };
  const orphanMediaJob = (): string =>
    mediaJob({ state: "queued", lease_owner: null, lease_expires_at: null });
  let previewJobId: string | null = null;
  let previewWorker: CreatedPreviewWorker | null = null;
  if (options.preview === true) {
    // The SECOND real producer of the Host: the same class the Host builds, with the
    // media stack stubbed out. It asks the shared budget for the slot by itself.
    previewWorker = new CreatedPreviewWorker({
      revisions, jobs,
      creation: { ownerOf: () => "owner" },
      source: { prepared: { read: (id: string) => ({
        prepared_source_id: id, project_id: vector.project_id, job_id: "job_preview_parent",
        execution: { run_id: "id1", step_id: "sample" },
      }) } },
      tasks: { read: () => { throw Error("the preview producer may not read a task here"); } },
      verifier: {}, workflow: {},
      upstreamRoot: dir, workspaceRoot: join(dir, "workspace"), objectRoot: join(dir, "objects"),
      protectedRoots: [], width: 320, height: 180,
    } as unknown as ConstructorParameters<typeof CreatedPreviewWorker>[0]);
    // The SECOND producer's own durable input: a queued render job, the prepared source
    // it belongs to, and the immutable input row that names both. This is what the
    // preview worker asks for the slot with, and what the round joins a refusal back to.
    const now = new Date().toISOString();
    const later = new Date(Date.now() + 2).toISOString();
    previewJobId = "job_preview_input_1";
    revisions.createJobRow({
      job_id: "job_preview_parent", project_id: vector.project_id, kind: "render",
      payload_digest: "a".repeat(64), state: "succeeded", lease_owner: null,
      lease_expires_at: null, attempt: 1, max_attempts: 3, cost_status: "unknown",
      created_at: now, updated_at: now,
    });
    revisions.createJobRow({
      job_id: previewJobId, project_id: vector.project_id, kind: "render",
      payload_digest: "b".repeat(64), state: "queued", lease_owner: null,
      lease_expires_at: null, attempt: 0, max_attempts: 3, cost_status: "unknown",
      created_at: later, updated_at: later,
    });
    revisions.compose((db) => {
      db.prepare("INSERT INTO created_prepared_source VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(
        "prepared_source_1", "prepared_source_1", vector.project_id, "job_preview_parent",
        "a".repeat(64), "b".repeat(64), JSON.stringify({ run_id: "id1", step_id: "sample" }),
        1, "a".repeat(64), "a".repeat(64), "a".repeat(64), 30, 30, 1, "film.html",
        dir, "[]", "[]", now,
      );
      db.prepare("INSERT INTO created_preview_input VALUES(?,?,?)").run(
        "prepared_source_1", previewJobId, "owner",
      );
    });
  }
  return { dir, dbPath, revisions, jobs, tasks, reserve, orphanMediaJob, mediaJob, previewJobId, previewWorker, close: () => {
    revisions.close();
    rmSync(dir, { recursive: true, force: true });
  } };
}

/** The observation the verdict reads, as the driver maps the observer's entry. */
function toObservation(entry: ObservedClaim): ClaimObservation {
  const holder = (state: ObservedHolderLease | null): HolderLeaseObservation | null =>
    state === null ? null : {
      job_id: state.job_id, state: state.state, lease_owner: state.lease_owner,
      lease_expires_at: state.lease_expires_at, attempt: state.attempt, at_ms: state.at_ms,
      read_ok: state.read_ok, lease_live: state.lease_live, read_seq: state.read_seq,
    };
  return {
    producer: entry.producer, owner: entry.owner, request_job_id: entry.request_job_id,
    request_identity: entry.request_identity, attributed: entry.attributed,
    call_site: entry.call_site, call_site_path: entry.call_site_path,
    claimed: entry.claimed, reason: entry.reason,
    occupied: entry.occupied, capacity: entry.capacity, at_ms: entry.at_ms,
    holder_before: holder(entry.holder_before), holder_after: holder(entry.holder_after),
  };
}
