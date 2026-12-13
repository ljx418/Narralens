/**
 * NL-011 · the isolated v2 Host driver · the verdict logic.
 *
 * The driver has to say something precise about the shared media budget: that four
 * producers really competed for one slot, that the ones that waited cost no attempt and
 * no lease, that every job of the round belongs to a producer by its own durable inputs,
 * and that every producer produced its own durable output. Those verdicts are computed
 * over ledger rows, so they are pure — and these cases are their controls.
 *
 * Every case below is a control: a green case shows the rule accepts the honest shape,
 * and its red twin shows the rule rejects the shape the round has to rule out. A rule
 * that cannot fail proves nothing, so each negative control states the exact reason it
 * expects, and a case that fails for a different reason is a failure of this test, not a
 * pass.
 *
 * The lease is an INTEGER of epoch milliseconds (`job.lease_expires_at`), so the fixtures
 * carry numbers, not timestamps.
 */
import { expect, it } from "vitest";
import {
  evaluateRound,
  judgeMalformedBinding,
  isQueuedWithoutLease,
  judgeBudget,
  judgeCleanup,
  judgeComposition,
  judgeContention,
  judgeClaimRefusals,
  judgeMaterializationOutcome,
  judgeOutputs,
  judgePeak,
  judgePreviewReceipts,
  judgeProducers,
  leasedMediaJobs,
  mediaOccupancy,
  newJobsSince,
  peakOccupancy,
  projectLedgerObservationProblem,
  redactSecret,
  REDACTION,
  sameProjectLedger,
  type BudgetRow,
  type ClaimObservation,
  type ClaimRoundFacts,
  type CompositionFacts,
  type ContentionObservation,
  type ContentionVerdict,
  type HolderObservation,
  type JobEventRow,
  type LedgerJobRow,
  type MalformedBindingFacts,
  type MaterializationOutcomeFacts,
  type OccupancySample,
  type OutputObservation,
  type ProducerObservation,
  type ProjectLedgerFacts,
  type WaitingObservation,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.js";
import { resolveProductionClaimCallSites } from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer.js";
import { REQUIRED_PREVIEW_SLOTS } from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-preview-receipts.js";

/** The malformed-binding control, as it settles when production refuses it. */
const malformed = (overrides: Partial<MalformedBindingFacts> = {}): MalformedBindingFacts => ({
  status: "exercised",
  reason: "The proposal has 2 segment(s) and 1 binding(s); they must correspond one to one",
  // The proposal the control malformed had TWO segments, so the binder's sentence has to
  // quote two — the count is part of the evidence, not a decoration of it.
  proposal_segment_count: 2,
  job_state: "failed",
  job_terminal_reason: "The proposal has 2 segment(s) and 1 binding(s); they must correspond one to one",
  job_lease_owner: null,
  materialization_state: "stale",
  blocking_reasons: ["UNSUPPORTED_EDIT"],
  proxy_present: false,
  plan_present: false,
  lineage_count: 0,
  project_unchanged: true,
  ...overrides,
});

/** The contention of a round whose observation came back whole. */
const whole: ContentionObservation = { complete: true };

/** The project's ledger, as it was observed: everything there was readable. */
const ledger = (over: Partial<ProjectLedgerFacts> = {}): ProjectLedgerFacts => ({
  state_present: true,
  state_error: null,
  revision: 3,
  source_digest: "a".repeat(64),
  control_revision: 1,
  transactions: 2,
  snapshots: 1,
  materializations: 0,
  jobs: 4,
  ...over,
});

/** The contention, with the observation it was built on. */
const contention = (holder: HolderObservation, waiting: readonly WaitingObservation[],
  observation: ContentionObservation = whole): ContentionVerdict => judgeContention(holder, waiting, observation);

const at = (text: string): number => Date.parse(text);

const job = (over: Partial<LedgerJobRow> = {}): LedgerJobRow => ({
  job_id: "job_a",
  kind: "render",
  project_id: "p1",
  state: "running",
  attempt: 1,
  lease_owner: "owner-1",
  lease_expires_at: at("2026-12-09T00:00:30.000Z"),
  created_at: "2026-12-09T00:00:00.000Z",
  updated_at: "2026-12-09T00:00:01.000Z",
  ...over,
});

const event = (over: Partial<JobEventRow> = {}): JobEventRow => ({
  job_id: "job_a",
  type: "running",
  created_at: "2026-12-09T00:00:01.000Z",
  ...over,
});

const sample = (running: number, at0 = "2026-12-09T00:00:10.000Z"): OccupancySample => ({
  at: at0,
  running_media: running,
  leased_media: running,
});

const holder = (over: Partial<HolderObservation> = {}): HolderObservation => ({
  job_id: "job_holder",
  producer: "project_creation",
  state: "running",
  lease_owner: "owner-holder",
  lease_expires_at: at("2026-12-09T00:01:00.000Z"),
  at: "2026-12-09T00:00:10.000Z",
  ...over,
});

const waiting = (over: Partial<WaitingObservation> = {}): WaitingObservation => ({
  producer: "created_task",
  job_id: "job_wait",
  state: "queued",
  attempt: 0,
  lease_owner: null,
  running_events: 0,
  ...over,
});

/**
 * One observed refusal of the real `claimMedia`, as the ephemeral observer saw it.
 *
 * The two refusals of a green round come from two DIFFERENT producer modules, and each
 * one names the durable job of its own producer. The call site carries the CANONICAL
 * path of the module the call really came through, and the holder's lease was read
 * TWICE — two reads, two numbers.
 */
const claimObservation = (over: Partial<ClaimObservation> = {}): ClaimObservation => {
  const at_ms = at("2026-12-09T00:00:10.000Z");
  const holderState = (read_at: number, read_seq: number) => ({
    job_id: "job_holder",
    state: "running",
    lease_owner: "owner-holder",
    lease_expires_at: at("2026-12-09T00:01:00.000Z"),
    attempt: 1,
    at_ms: read_at,
    read_ok: true,
    lease_live: true,
    read_seq,
  });
  return {
    producer: "created_preview",
    owner: "owner-preview",
    request_job_id: "job_preview",
    request_identity: "job_preview",
    attributed: true,
    call_site: "src/host/agent-driven/created-preview-worker.ts",
    call_site_path: claimSitePath("src/host/agent-driven/created-preview-worker.ts"),
    claimed: false,
    reason: "CAPACITY_EXHAUSTED",
    occupied: 1,
    capacity: 1,
    at_ms,
    holder_before: holderState(at_ms - 1, 1),
    holder_after: holderState(at_ms + 1, 2),
    ...over,
  };
};

/** The canonical path of one allowed production module, in this checkout. */
const claimSitePath = (call_site: string): string => {
  const site = resolveProductionClaimCallSites().find((candidate) => candidate.call_site === call_site);
  if (site === undefined) throw new Error(`no production call site named ${call_site}`);
  return site.resolved_path;
};

/**
 * The ROUND's own facts about the one slot.
 *
 * A refusal only counts when it happened while the round held the one slot, behind the
 * holder the round parked, and for one of the round's own waiters — and the waiter
 * really has to have been taken after the release.
 */
const claimFacts = (over: Partial<ClaimRoundFacts> = {}): ClaimRoundFacts => ({
  holder_job_id: "job_holder",
  holder_lease_owner: "owner-holder",
  holder_state: "running",
  holder_lease_expires_at: at("2026-12-09T00:01:00.000Z"),
  holder_parked_at_ms: at("2026-12-09T00:00:00.000Z"),
  holder_released_at_ms: at("2026-12-09T00:00:30.000Z"),
  waiters: [
    {
      producer: "created_preview", job_id: "job_preview", state_before: "queued",
      attempt_before: 0, lease_owner_before: null, running_events_before: 0,
      running_events_after: 1, running_events_after_release: 1, state_after: "succeeded",
    },
    {
      producer: "materialize", job_id: "job_materialize", state_before: "queued",
      attempt_before: 0, lease_owner_before: null, running_events_before: 0,
      running_events_after: 1, running_events_after_release: 1, state_after: "succeeded",
    },
  ],
  ...over,
});

/** The verdict over the observed refusals, with the round's own allow-list and facts. */
const claimRefusals = (observations: readonly ClaimObservation[]) => judgeClaimRefusals({
  observations,
  producer_owned_jobs: new Map<string, readonly string[]>([
    ["created_preview", ["job_preview"]],
    ["materialize", ["job_materialize"]],
  ]),
  call_sites: resolveProductionClaimCallSites(),
  facts: claimFacts(),
});

/**
 * The composition of a round that is complete.
 *
 * A registered picture and a registered narration, a task that named exactly the Script
 * and the Storyboard, a run that approved the same two, a task that settled as a
 * source-only preparation, and a preview that was spawned from THAT source and wrote its
 * receipt.
 */
const composition = (over: Partial<CompositionFacts> = {}): CompositionFacts => ({
  registered_asset_kinds: ["video", "audio"],
  task_input_kinds: ["script", "storyboard"],
  task_input_count: 2,
  run_input_kinds: ["script", "storyboard"],
  task_state: "succeeded",
  task_terminal_reason: "SOURCE_ONLY",
  prepared_source_present: true,
  prepared_source_frame_count: 90,
  preview_bound_to_task: true,
  preview_parent_terminal_reason: "SOURCE_ONLY",
  preview_receipt_present: true,
  preview_receipt_part_kinds: ["preview", "narration", "subtitles", "shot_summary", "rights_quality"],
  ...over,
});

const outputs = (over: Partial<Record<OutputObservation["producer"], boolean>> = {}): OutputObservation[] => ([
  { producer: "project_creation", output_present: over.project_creation ?? true, detail: "an origin record" },
  { producer: "created_task", output_present: over.created_task ?? true, detail: "a prepared source" },
  { producer: "created_preview", output_present: over.created_preview ?? true, detail: "a preview receipt" },
  { producer: "materialize", output_present: over.materialize ?? true, detail: "a materialization" },
]);

/** The outcome of a materialization that really delivered: ready, with its proxy and
 *  its lineage, and the slot given back. */
const materialization = (over: Partial<MaterializationOutcomeFacts> = {}): MaterializationOutcomeFacts => ({
  job_id: "job_materialize",
  materialization_id: "mat_1",
  job_state: "succeeded",
  materialization_state: "ready_for_adoption",
  proxy_present: true,
  lineage_count: 1,
  blocking_reasons: [],
  lease_owner: null,
  occupancy_after: 0,
  ...over,
});

it("occupancy counts the media kinds the production rule counts, and only those", () => {
  // GREEN: one render running occupies the slot.
  expect(mediaOccupancy([job({ kind: "render", state: "running" })])).toBe(1);
  // GREEN: a cancelled job that still holds the machine still occupies the slot.
  expect(mediaOccupancy([job({ kind: "materialize", state: "cancel_requested", lease_expires_at: at("2026-12-09T00:00:30.000Z") })])).toBe(1);
  // RED: a cancelled job that gave the machine back does not occupy it.
  expect(mediaOccupancy([job({ kind: "materialize", state: "cancel_requested", lease_expires_at: null })])).toBe(0);
  // RED: a kind outside the media budget does not occupy the slot.
  expect(mediaOccupancy([job({ kind: "proposal_comparison", state: "running" })])).toBe(0);
  // RED: a queued job is not occupying anything.
  expect(mediaOccupancy([job({ kind: "render", state: "queued" })])).toBe(0);
});

it("the leased media jobs are exactly the media jobs that hold a lease", () => {
  const jobs = [
    job({ job_id: "j1", kind: "render", lease_owner: "o1" }),
    job({ job_id: "j2", kind: "materialize", lease_owner: null }),
    job({ job_id: "j3", kind: "proposal_comparison", lease_owner: "o3" }),
  ];
  expect(leasedMediaJobs(jobs).map((entry) => entry.job_id)).toEqual(["j1"]);
});

it("the peak is the largest occupancy that was ever observed", () => {
  expect(peakOccupancy([sample(0), sample(1), sample(0)])).toBe(1);
  expect(peakOccupancy([])).toBe(0);
});

it("the budget is one row that says one, and nothing else", () => {
  const one: BudgetRow = { id: 1, capacity: 1, source: "default" };
  // GREEN: exactly one row of capacity one.
  expect(judgeBudget([one]).ok).toBe(true);
  // RED: no row at all means the round proved nothing about the budget.
  expect(judgeBudget([]).ok).toBe(false);
  // RED: two rows means the budget is not a single authority.
  expect(judgeBudget([one, { id: 2, capacity: 1, source: "default" }]).ok).toBe(false);
  // RED: a capacity of two would let two producers run at once.
  expect(judgeBudget([{ id: 1, capacity: 2, source: "default" }]).ok).toBe(false);
});

it("the peak verdict refuses a peak above the limit and refuses an unobserved peak", () => {
  // GREEN: one at a time.
  expect(judgePeak([sample(0), sample(1), sample(0)]).ok).toBe(true);
  // RED: two at once is the failure the budget exists to prevent.
  const over = judgePeak([sample(1), sample(2)]);
  expect(over.ok).toBe(false);
  expect(over.peak).toBe(2);
  expect(over.reasons.join(" ")).toContain("peak occupancy was 2");
  // RED: never sampled is not green.
  expect(judgePeak([]).ok).toBe(false);
});

it("a waiting job is queued, has spent no attempt and holds no lease", () => {
  expect(isQueuedWithoutLease(job({ state: "queued", attempt: 0, lease_owner: null }))).toBe(true);
  expect(isQueuedWithoutLease(job({ state: "queued", attempt: 1, lease_owner: null }))).toBe(false);
  expect(isQueuedWithoutLease(job({ state: "queued", attempt: 0, lease_owner: "o" }))).toBe(false);
  expect(isQueuedWithoutLease(job({ state: "running", attempt: 1, lease_owner: "o" }))).toBe(false);
});

it("the jobs of the round are the ones that were not there before", () => {
  const before = new Set(["job_old"]);
  const after = [job({ job_id: "job_old" }), job({ job_id: "job_new" })];
  expect(newJobsSince(before, after).map((entry) => entry.job_id)).toEqual(["job_new"]);
});

it("the contention is a live holder and other producers that waited", () => {
  // GREEN: the holder holds a live lease, and two other producers waited for the slot.
  const ok = contention(holder(), [waiting(), waiting({ producer: "materialize", job_id: "job_wait2" })]);
  expect(ok.ok).toBe(true);
  expect(ok.reasons).toEqual([]);
});

it("the contention verdict refuses every shape that does not prove a real wait", () => {
  // RED: nobody waited — the four legs were only ever requested one after another.
  expect(contention(holder(), []).ok).toBe(false);
  // RED: the holder does not hold a lease.
  expect(contention(holder({ lease_owner: null }), [waiting()]).ok).toBe(false);
  // RED: the holder is not running.
  expect(contention(holder({ state: "queued" }), [waiting()]).ok).toBe(false);
  // RED: the holder's lease had already expired, so it held nothing.
  expect(contention(holder({ lease_expires_at: at("2026-12-09T00:00:01.000Z") }), [waiting()]).ok).toBe(false);
  // RED: the waiting job is not queued.
  expect(contention(holder(), [waiting({ state: "running" })]).ok).toBe(false);
  // RED: the waiting job already spent an attempt — it competed instead of waiting.
  expect(contention(holder(), [waiting({ attempt: 1 })]).ok).toBe(false);
  // RED: the waiting job holds a lease.
  expect(contention(holder(), [waiting({ lease_owner: "o" })]).ok).toBe(false);
  // RED: the waiting job was already taken.
  expect(contention(holder(), [waiting({ running_events: 1 })]).ok).toBe(false);
  // RED: the waiter is the holder's own producer — that proves nothing about a shared slot.
  expect(contention(holder(), [waiting({ producer: "project_creation" })]).ok).toBe(false);
});

it("the contention has to be ACROSS producers, not inside one producer's own queue", () => {
  // RED: the only waiter belongs to the holder's own producer — there was no competition
  // between producers for the one slot, only one producer waiting for its own next job.
  const own = contention(holder(), [
    waiting({ producer: "project_creation", job_id: "job_wait_a" }),
    waiting({ producer: "project_creation", job_id: "job_wait_b" }),
  ]);
  expect(own.ok).toBe(false);
  expect(own.reasons.join(" ")).toContain("the waiters are all of one producer");
  // GREEN: two producers waited, so the slot was contested between producers.
  const cross = contention(holder(), [
    waiting({ producer: "created_preview", job_id: "job_wait_a" }),
    waiting({ producer: "materialize", job_id: "job_wait_b" }),
  ]);
  expect(cross.ok).toBe(true);
});

it("an observation that did not come back whole is a refusal, not an observation that found nothing", () => {
  // GREEN: the same contention, read whole.
  expect(contention(holder(), [
    waiting({ producer: "created_preview", job_id: "job_wait_a" }),
    waiting({ producer: "materialize", job_id: "job_wait_b" }),
  ]).ok).toBe(true);
  // RED: the read failed. The holder and the waiters are fine, but the round does not
  // know that: a failed read says nothing about who waited, and a verdict built out of
  // "no waiter was seen" would read as "no waiter competed".
  const incomplete = contention(holder(), [
    waiting({ producer: "created_preview", job_id: "job_wait_a" }),
    waiting({ producer: "materialize", job_id: "job_wait_b" }),
  ], { complete: false, error: "SQLITE_BUSY" });
  expect(incomplete.ok).toBe(false);
  expect(incomplete.reasons.join(" ")).toContain("did not come back whole");
  expect(incomplete.reasons.join(" ")).toContain("SQLITE_BUSY");
});

it("the peak states that it is a SAMPLED peak, and what that limit is", () => {
  const verdict = judgePeak([sample(0), sample(1), sample(0)], { limit: 1, interval_ms: 50 });
  expect(verdict.ok).toBe(true);
  expect(verdict.peak).toBe(1);
  expect(verdict.samples).toBe(3);
  expect(verdict.interval_ms).toBe(50);
  // The sentence travels with the number, so a receipt cannot read as a proof of a maximum.
  expect(verdict.statement).toContain("the sampled peak was 1");
  expect(verdict.statement).toContain("3 sample(s)");
  expect(verdict.statement).toContain("every 50 ms");
  expect(verdict.statement).toContain("shorter than one sampling interval");
  // RED: a peak above the limit is refused.
  expect(judgePeak([sample(2)], { limit: 1, interval_ms: 50 }).ok).toBe(false);
  // RED: never sampled is not a peak of zero.
  expect(judgePeak([], { limit: 1, interval_ms: 50 }).ok).toBe(false);
});

it("the materialization has to be ready, with its proxy, its lineage and the slot given back", () => {
  // GREEN: ready_for_adoption, with the proxy, the lineage, no blocking reason, no lease
  // left and the one media slot free.
  expect(judgeMaterializationOutcome(materialization()).ok).toBe(true);
  // RED: the job failed.
  expect(judgeMaterializationOutcome(materialization({ job_state: "failed" })).ok).toBe(false);
  // RED: the materialization is stale — the drift was found and it is not adoptable.
  const stale = judgeMaterializationOutcome(materialization({ materialization_state: "stale" }));
  expect(stale.ok).toBe(false);
  expect(stale.reasons.join(" ")).toContain("expected ready_for_adoption");
  // RED: no proxy.
  expect(judgeMaterializationOutcome(materialization({ proxy_present: false })).ok).toBe(false);
  // RED: no lineage.
  expect(judgeMaterializationOutcome(materialization({ lineage_count: 0 })).ok).toBe(false);
  // RED: it is blocked.
  const blocked = judgeMaterializationOutcome(materialization({ blocking_reasons: ["SOURCE_DIGEST_DRIFT"] }));
  expect(blocked.ok).toBe(false);
  expect(blocked.reasons.join(" ")).toContain("SOURCE_DIGEST_DRIFT");
  // RED: the job settled while it still holds the one media slot — the next producer
  // would wait for a machine that is not being used.
  expect(judgeMaterializationOutcome(materialization({ lease_owner: "owner-1" })).ok).toBe(false);
  // RED: the slot is still occupied.
  expect(judgeMaterializationOutcome(materialization({ occupancy_after: 1 })).ok).toBe(false);
});

it("a Host that did not close in time is not a cleanup and not a stopped round", () => {
  expect(judgeCleanup(true, "the Host closed within 15s").ok).toBe(true);
  const late = judgeCleanup(false, "the Host did not close within 15s");
  expect(late.ok).toBe(false);
  expect(late.reasons.join(" ")).toContain("did not close in time");
});

it("the outputs have to be there for every producer", () => {
  // GREEN: every producer left its own durable output.
  const ok = judgeOutputs(outputs());
  expect(ok.ok).toBe(true);
  expect(ok.reasons).toEqual([]);
  // RED: a producer whose job ended in the right state but produced nothing has not
  // finished — the preview receipt is missing.
  const missingPreview = judgeOutputs(outputs({ created_preview: false }));
  expect(missingPreview.ok).toBe(false);
  expect(missingPreview.reasons.join(" ")).toContain("created_preview: no output");
  // RED: a producer that was not observed at all is a missing check, not a passing one.
  const notObserved = judgeOutputs(outputs().slice(0, 3));
  expect(notObserved.ok).toBe(false);
  expect(notObserved.reasons.join(" ")).toContain("materialize: the output was not observed at all");
  // RED: the same producer observed twice is not two producers.
  const twice = judgeOutputs([...outputs(), outputs()[0]!]);
  expect(twice.ok).toBe(false);
  expect(twice.reasons.join(" ")).toContain("project_creation: the output was observed twice");
});

it("a waiter that spent an attempt or holds a lease was not waiting, it was competing", () => {
  // Two producers waited for the slot, so the competition ACROSS producers is real and
  // it cannot be what makes this verdict red: the ONLY thing left is the waiter's own
  // state. A waiter that spent an attempt took the slot for an instant, and a waiter
  // that holds a lease owns it — neither of them is waiting.
  const attempt = contention(holder(), [
    waiting({ producer: "created_task", job_id: "job_wait_a" }),
    waiting({ producer: "created_preview", job_id: "job_wait_b", attempt: 1 }),
  ]);
  expect(attempt.ok).toBe(false);
  expect(attempt.reasons.join(" ")).toContain("already spent attempt 1");
  const lease = contention(holder(), [
    waiting({ producer: "created_task", job_id: "job_wait_a" }),
    waiting({ producer: "created_preview", job_id: "job_wait_b", lease_owner: "owner-x" }),
  ]);
  expect(lease.ok).toBe(false);
  expect(lease.reasons.join(" ")).toContain("the waiting job holds a lease");
  // GREEN: the same two waiters, queued, with no attempt spent and no lease held.
  const ok = contention(holder(), [
    waiting({ producer: "created_task", job_id: "job_wait_a" }),
    waiting({ producer: "created_preview", job_id: "job_wait_b" }),
  ]);
  expect(ok.ok).toBe(true);
  expect(ok.reasons).toEqual([]);
});

it("the composition has to be COMPLETE: the material, the inputs, the source and the preview", () => {
  // GREEN: a complete composition.
  const ok = judgeComposition(composition());
  expect(ok.ok).toBe(true);
  expect(ok.reasons).toEqual([]);
  // RED: no registered narration — a preview without a narration has no subtitles, and
  // the created-task chain cannot be prepared without the asset the brief names.
  const noAudio = judgeComposition(composition({ registered_asset_kinds: ["video"] }));
  expect(noAudio.ok).toBe(false);
  expect(noAudio.reasons.join(" ")).toContain("the round registered no local AUDIO");
  // RED: the task named one input — the real route needs the Script and the Storyboard.
  const oneInput = judgeComposition(composition({ task_input_count: 1 }));
  expect(oneInput.ok).toBe(false);
  expect(oneInput.reasons.join(" ")).toContain("the task named 1 input refs, expected exactly 2");
  // RED: the task named no Storyboard.
  const noStoryboard = judgeComposition(composition({ task_input_kinds: ["script"] }));
  expect(noStoryboard.ok).toBe(false);
  expect(noStoryboard.reasons.join(" ")).toContain("the task named no Storyboard");
  // RED: the run approved no Script.
  const noRunScript = judgeComposition(composition({ run_input_kinds: ["storyboard"] }));
  expect(noRunScript.ok).toBe(false);
  expect(noRunScript.reasons.join(" ")).toContain("the run approved no Script");
  // RED: the task did not settle as a source-only preparation.
  const notSourceOnly = judgeComposition(composition({ task_terminal_reason: "PUBLISHED" }));
  expect(notSourceOnly.ok).toBe(false);
  expect(notSourceOnly.reasons.join(" ")).toContain("expected SOURCE_ONLY");
  // RED: the task produced no prepared source.
  const noSource = judgeComposition(composition({ prepared_source_present: false }));
  expect(noSource.ok).toBe(false);
  expect(noSource.reasons.join(" ")).toContain("the task produced no prepared source");
  // RED: the preview was spawned from ANOTHER source — the preview leg of the round has
  // to be the preview of THIS task.
  const otherSource = judgeComposition(composition({ preview_bound_to_task: false }));
  expect(otherSource.ok).toBe(false);
  expect(otherSource.reasons.join(" ")).toContain("the preview job is not bound to the task's own prepared source");
  // RED: the preview produced no receipt.
  const noReceipt = judgeComposition(composition({ preview_receipt_present: false }));
  expect(noReceipt.ok).toBe(false);
  expect(noReceipt.reasons.join(" ")).toContain("the preview produced no receipt");
  // RED: the receipt carries no subtitles — the preview showed nothing to read.
  const noSubtitles = judgeComposition(composition({ preview_receipt_part_kinds: ["preview", "narration"] }));
  expect(noSubtitles.ok).toBe(false);
  expect(noSubtitles.reasons.join(" ")).toContain("the preview receipt carries no subtitles part");
  // RED: the receipt carries three of the five slots. The Host produces five parts, and
  // a receipt that left two of them out is a receipt of something else.
  const threeSlots = judgeComposition(composition({
    preview_receipt_part_kinds: ["preview", "narration", "subtitles"],
  }));
  expect(threeSlots.ok).toBe(false);
  expect(threeSlots.reasons.join(" ")).toContain("the preview receipt carries no shot_summary part");
  expect(threeSlots.reasons.join(" ")).toContain("the preview receipt carries no rights_quality part");
  // RED: and there is no sixth slot.
  const sixSlots = judgeComposition(composition({
    preview_receipt_part_kinds: [...REQUIRED_PREVIEW_SLOTS, "extra"],
  }));
  expect(sixSlots.ok).toBe(false);
  expect(sixSlots.reasons.join(" ")).toContain("which is not one of the five required slots");
});

it("the preview's receipt is VERIFIED, and a check that did not run is not green", () => {
  // GREEN: a receipt that was read and verified.
  const ok = judgePreviewReceipts([
    { job_id: "job_preview", verdict: { ok: true, reasons: [] } },
  ]);
  expect(ok.ok).toBe(true);
  expect(ok.reasons).toEqual([]);
  // RED: a receipt that does not verify — the reason says which rule it broke.
  const broken = judgePreviewReceipts([
    {
      job_id: "job_preview",
      verdict: { ok: false, reasons: ["the digest of the receipt is not the digest of its own content"] },
    },
  ]);
  expect(broken.ok).toBe(false);
  expect(broken.reasons.join(" "))
    .toContain("preview job_preview: the digest of the receipt is not the digest of its own content");
  // RED: a preview that produced no receipt at all. A receipt that could not be read is
  // not a receipt that was fine.
  const none = judgePreviewReceipts([]);
  expect(none.ok).toBe(false);
  expect(none.reasons.join(" ")).toContain("the preview produced no receipt to verify");
});

it("a producer's job has to be a job of this round, taken once, ending where it should", () => {
  const newJobs = [
    job({ job_id: "job_creation", state: "succeeded", attempt: 1, lease_owner: null }),
    job({ job_id: "job_task", state: "succeeded", attempt: 1, lease_owner: null }),
    job({ job_id: "job_preview", state: "succeeded", attempt: 1, lease_owner: null }),
    job({ job_id: "job_materialize", state: "succeeded", attempt: 1, lease_owner: null }),
    job({ job_id: "job_prev", state: "succeeded", attempt: 1, lease_owner: null }),
  ];
  const events = newJobs.map((entry) => event({ job_id: entry.job_id }));
  const observations: ProducerObservation[] = [
    { producer: "project_creation", job_ids: ["job_creation"], expected_terminal_state: "succeeded" },
    { producer: "created_task", job_ids: ["job_task"], expected_terminal_state: "succeeded" },
    { producer: "created_preview", job_ids: ["job_preview"], expected_terminal_state: "succeeded" },
    { producer: "materialize", job_ids: ["job_materialize"], expected_terminal_state: "succeeded" },
  ];
  // GREEN: every producer owns a job of this round, taken exactly once, ending as expected.
  expect(judgeProducers(observations, newJobs, events)).toEqual([
    { producer: "project_creation", ok: true, reasons: [] },
    { producer: "created_task", ok: true, reasons: [] },
    { producer: "created_preview", ok: true, reasons: [] },
    { producer: "materialize", ok: true, reasons: [] },
  ]);
  // RED: a job that was already there before the round is not evidence of this round.
  const stale = judgeProducers(
    [{ producer: "created_task", job_ids: ["job_prev"], expected_terminal_state: "succeeded" }],
    [job({ job_id: "job_new", state: "succeeded" })],
    events,
  );
  expect(stale.find((entry) => entry.producer === "created_task")!.ok).toBe(false);
  expect(stale.find((entry) => entry.producer === "created_task")!.reasons.join(" ")).toContain("not a job of this round");
  // RED: a producer that owns no job proves nothing.
  expect(judgeProducers(
    [{ producer: "created_task", job_ids: [], expected_terminal_state: "succeeded" }],
    newJobs,
    events,
  ).find((entry) => entry.producer === "created_task")!.ok).toBe(false);
  // RED: a producer that was not observed at all is not a passing producer.
  const missing = judgeProducers(observations.slice(0, 3), newJobs, events);
  const unobserved = missing.find((entry) => entry.producer === "materialize");
  expect(unobserved, "the verdict of the producer that was not observed at all must be there").toBeDefined();
  expect(unobserved!.ok).toBe(false);
  expect(unobserved!.reasons.join(" ")).toContain("not observed at all");
  // RED: a job that was taken twice is not a clean claim.
  const twice = judgeProducers(observations, newJobs, [...events, event({ job_id: "job_task" })]);
  expect(twice.find((entry) => entry.producer === "created_task")!.ok).toBe(false);
  expect(twice.find((entry) => entry.producer === "created_task")!.reasons.join(" ")).toContain("taken 2 time(s)");
  // RED: a job that was never taken did not hold the slot.
  const never = judgeProducers(observations, newJobs, []);
  expect(never.find((entry) => entry.producer === "created_task")!.ok).toBe(false);
  expect(never.find((entry) => entry.producer === "created_task")!.reasons.join(" ")).toContain("taken 0 time(s)");
  // RED: the job ended in the wrong state.
  const wrong = judgeProducers(
    observations.map((entry) => entry.producer === "created_task"
      ? { ...entry, expected_terminal_state: "failed" }
      : entry),
    newJobs,
    events,
  );
  expect(wrong.find((entry) => entry.producer === "created_task")!.ok).toBe(false);
  expect(wrong.find((entry) => entry.producer === "created_task")!.reasons.join(" ")).toContain("ended succeeded");
  // RED: two producers may not claim the same job.
  const shared = judgeProducers(
    observations.map((entry) => entry.producer === "materialize"
      ? { ...entry, job_ids: ["job_task"] }
      : entry),
    newJobs,
    events,
  );
  expect(shared.find((entry) => entry.producer === "materialize")!.ok).toBe(false);
  expect(shared.find((entry) => entry.producer === "materialize")!.reasons.join(" ")).toContain("also claimed by created_task");
});

it("the round's verdicts are all named, and a check that did not run is not green", () => {
  const good = evaluateRound({
    budget: judgeBudget([{ id: 1, capacity: 1, source: "default" }]),
    peak: judgePeak([sample(1)]),
    contention: contention(holder(), [
      waiting({ producer: "created_preview", job_id: "job_2" }),
      waiting({ producer: "materialize", job_id: "job_3" }),
    ]),
    claimRefusals: claimRefusals([
      claimObservation(),
      claimObservation({
        producer: "materialize",
        request_job_id: "job_materialize",
        request_identity: "job_materialize",
        call_site: "src/host/materialize/materialize-service.ts",
        call_site_path: claimSitePath("src/host/materialize/materialize-service.ts"),
      }),
    ]),
    producers: judgeProducers(
      [
        { producer: "project_creation", job_ids: ["job_1"], expected_terminal_state: "succeeded" },
        { producer: "created_task", job_ids: ["job_2"], expected_terminal_state: "succeeded" },
        { producer: "created_preview", job_ids: ["job_3"], expected_terminal_state: "succeeded" },
        { producer: "materialize", job_ids: ["job_4"], expected_terminal_state: "succeeded" },
      ],
      [
        job({ job_id: "job_1", state: "succeeded" }),
        job({ job_id: "job_2", state: "succeeded" }),
        job({ job_id: "job_3", state: "succeeded" }),
        job({ job_id: "job_4", state: "succeeded" }),
      ],
      [
        event({ job_id: "job_1" }),
        event({ job_id: "job_2" }),
        event({ job_id: "job_3" }),
        event({ job_id: "job_4" }),
      ],
    ),
    outputs: judgeOutputs(outputs()),
    composition: judgeComposition(composition()),
    previewReceipt: judgePreviewReceipts([{ job_id: "job_preview", verdict: { ok: true, reasons: [] } }]),
    materialization: judgeMaterializationOutcome(materialization()),
    malformedBinding: judgeMalformedBinding(malformed()),
    cleanup: judgeCleanup(true, "the Host closed within 15s"),
    classicWritesRefused: true,
    secretFreeEvidence: true,
    productV2BoundaryStated: true,
  });
  expect(Object.values(good.verdicts).every(Boolean)).toBe(true);
  expect(good.failures).toEqual([]);

  const bad = evaluateRound({
    budget: judgeBudget([{ id: 1, capacity: 2, source: "default" }]),
    peak: judgePeak([sample(2)]),
    contention: contention(holder(), [waiting({ attempt: 1 })]),
    // No claim invocation was observed at all: the queue snapshot cannot stand in for
    // the real refusals behind the holder.
    claimRefusals: claimRefusals([]),
    producers: [],
    outputs: judgeOutputs(outputs({ materialize: false })),
    composition: judgeComposition(composition({ registered_asset_kinds: ["video"] })),
    previewReceipt: judgePreviewReceipts([
      { job_id: "job_preview", verdict: { ok: false, reasons: ["the receipt could not be read"] } },
    ]),
    materialization: judgeMaterializationOutcome(materialization({ materialization_state: "stale" })),
    malformedBinding: judgeMalformedBinding(malformed()),
    cleanup: judgeCleanup(false, "the Host did not close within 15s"),
    classicWritesRefused: false,
    secretFreeEvidence: false,
    productV2BoundaryStated: false,
  });
  expect(Object.entries(bad.verdicts).filter(([, ok]) => !ok).map(([name]) => name).sort()).toEqual([
    "classic_write_paths_still_refuse",
    "cross_producer_contention_observed",
    "every_producer_job_is_new_and_claimed_once",
    "every_producer_produced_its_output",
    "no_trusted_secret_in_evidence",
    "one_budget_row_of_capacity_one",
    "product_v2_403_boundary_stated",
    "real_peak_at_most_one",
    "real_producer_claims_refused_behind_the_live_holder",
    "the_host_closed_in_time",
    "the_materialization_is_ready_with_its_proxy_and_lineage",
    "the_preview_receipt_is_verified",
    "the_task_and_preview_inputs_are_complete",
    "waiting_producers_cost_no_attempt_and_no_lease",
  ]);
  expect(bad.failures.length).toBeGreaterThan(0);
});

it("the malformed-binding control passes only when the worker refused it the way production refuses it", () => {
  expect(judgeMalformedBinding(malformed()).ok).toBe(true);
  expect(judgeMalformedBinding(malformed()).reasons).toEqual([]);
});

it("every predicate of the malformed-binding control is load-bearing", () => {
  const broken: [string, Partial<MalformedBindingFacts>][] = [
    ["the malformed job ended succeeded", { job_state: "succeeded" }],
    ["the malformed materialization is ready_for_adoption", { materialization_state: "ready_for_adoption" }],
    ["expected UNSUPPORTED_EDIT", { blocking_reasons: [] }],
    ["expected UNSUPPORTED_EDIT", { blocking_reasons: ["INTERNAL_ERROR"] }],
    ["the malformed job does not carry the one-to-one binding reason", {
      job_terminal_reason: "A native plan needs one clip per segment and at least two segments",
    }],
    ["the malformed job still holds a lease", { job_lease_owner: "worker-1" }],
    ["the malformed materialization carries a proxy", { proxy_present: true }],
    ["the malformed materialization carries a plan", { plan_present: true }],
    ["the malformed materialization carries 1 lineage entries", { lineage_count: 1 }],
    ["the project moved", { project_unchanged: false }],
    ["could not be observed", { project_unchanged: null }],
    ["did not record a proposal of at least two segments", { proposal_segment_count: null }],
  ];
  for (const [expected, override] of broken) {
    const verdict = judgeMalformedBinding(malformed(override));
    expect(verdict.ok, expected).toBe(false);
    expect(verdict.reasons.join(" "), expected).toContain(expected);
  }
});

it("a malformed job that quotes another segment count is not the binding refusal", () => {
  // The binder's sentence carries the count of the proposal it refused. A sentence with
  // another number in it is the refusal of ANOTHER proposal — a pattern that any count
  // satisfies would take it for this control's evidence.
  const wrongCount = judgeMalformedBinding(malformed({
    proposal_segment_count: 2,
    job_terminal_reason: "The proposal has 3 segment(s) and 1 binding(s); they must correspond one to one",
  }));
  expect(wrongCount.ok).toBe(false);
  expect(wrongCount.reasons.join(" ")).toContain("one-to-one binding reason");
  expect(wrongCount.reasons.join(" ")).toContain("expected The proposal has 2 segment(s) and 1 binding(s)");
});

it("a malformed job that quotes another binding count is not the binding refusal", () => {
  // The refusal this control is about is the ONE-TO-ONE one: more segments than bindings.
  // "2 segment(s) and 2 binding(s)" says the request was well formed.
  const wrongBindings = judgeMalformedBinding(malformed({
    job_terminal_reason: "The proposal has 2 segment(s) and 2 binding(s); they must correspond one to one",
  }));
  expect(wrongBindings.ok).toBe(false);
  expect(wrongBindings.reasons.join(" ")).toContain("one-to-one binding reason");
});

it("a malformed job refused for another UNSUPPORTED_EDIT is not the binding refusal", () => {
  // The stale row is blocked by the same code, but for another cause: the refusal is not
  // the one-to-one one, so this control has not been exercised.
  const other = judgeMalformedBinding(malformed({
    blocking_reasons: ["UNSUPPORTED_EDIT"],
    job_terminal_reason: "Asset asset_visual_baseline is not usable: licence",
  }));
  expect(other.ok).toBe(false);
  expect(other.reasons.join(" ")).toContain("one-to-one binding reason");
});

it("a malformed control over a three-segment proposal is compared with three", () => {
  // The count in the binder's sentence is the count of the proposal THAT control
  // malformed. A control over a three-segment proposal has to be compared with three:
  // a comparison that always expects two would refuse a control that did everything
  // right, and the refusal would read as a failure of the product.
  const three = judgeMalformedBinding(malformed({
    proposal_segment_count: 3,
    job_terminal_reason: "The proposal has 3 segment(s) and 1 binding(s); they must correspond one to one",
  }));
  expect(three.ok).toBe(true);
  expect(three.reasons).toEqual([]);
});

it("a malformed control that did not record the segment count is not a green control", () => {
  // Without the count there is nothing to compare the binder's sentence with, and a
  // missing observation is not a green observation.
  const uncounted = judgeMalformedBinding(malformed({ proposal_segment_count: null }));
  expect(uncounted.ok).toBe(false);
  expect(uncounted.reasons.join(" ")).toContain("did not record a proposal of at least two segments");
});

it("a stale row with an unrelated reason is not the binding refusal", () => {
  // The row went stale, the job failed, the lease is cleared and the film was not made —
  // but the reason is a different failure, so the control has not been exercised.
  const unrelated = judgeMalformedBinding(malformed({
    blocking_reasons: ["INTERNAL_ERROR"],
    job_terminal_reason: "the source digest moved while the materialization was running",
  }));
  expect(unrelated.ok).toBe(false);
  expect(unrelated.reasons.join(" ")).toContain("expected UNSUPPORTED_EDIT");
  expect(unrelated.reasons.join(" ")).toContain("one-to-one binding reason");
});

it("a malformed-binding control that did not run is not a green control", () => {
  const skipped = judgeMalformedBinding(malformed({ status: "skipped", reason: "the premise is not established" }));
  expect(skipped.ok).toBe(false);
  expect(skipped.reasons.join(" ")).toContain("skipped");
  const notEnqueued = judgeMalformedBinding(malformed({ status: "not_enqueued", reason: "refused at the door" }));
  expect(notEnqueued.ok).toBe(false);
  expect(notEnqueued.reasons.join(" ")).toContain("not_enqueued");
});

it("a project whose ledger was observed twice has not moved", () => {
  // GREEN: the same project, read twice.
  expect(projectLedgerObservationProblem(ledger())).toBe(null);
  expect(sameProjectLedger(ledger(), ledger())).toBe(true);
  // RED: the revision moved.
  expect(sameProjectLedger(ledger(), ledger({ revision: 4 }))).toBe(false);
  // RED: a transaction appeared.
  expect(sameProjectLedger(ledger(), ledger({ transactions: 3 }))).toBe(false);
  // RED: a snapshot appeared.
  expect(sameProjectLedger(ledger(), ledger({ snapshots: 2 }))).toBe(false);
});

it("a project whose state row is missing cannot be observed as unchanged", () => {
  // The row is not there. That is NOT a project with a null revision: it is an
  // observation that was not made, and the two must not be the same thing.
  const missing = ledger({ state_present: false, revision: null, source_digest: null, control_revision: null });
  expect(projectLedgerObservationProblem(missing)).toBe("the project_state row is missing");
  expect(sameProjectLedger(missing, missing)).toBe(null);
  expect(sameProjectLedger(missing, ledger())).toBe(null);
  // And the verdict refuses it, saying what could not be observed.
  const verdict = judgeMalformedBinding(malformed({
    project_unchanged: null, project_observation_problem: "the project_state row is missing",
  }));
  expect(verdict.ok).toBe(false);
  expect(verdict.reasons.join(" ")).toContain("could not be observed");
  expect(verdict.reasons.join(" ")).toContain("the project_state row is missing");
});

it("a project whose state row could not be read cannot be observed as unchanged", () => {
  // The row could not be READ. That is not the same as the row not being there.
  const unreadable = ledger({ state_present: false, state_error: "SQLITE_BUSY" });
  expect(projectLedgerObservationProblem(unreadable)).toContain("could not be read");
  expect(projectLedgerObservationProblem(unreadable)).toContain("SQLITE_BUSY");
  expect(sameProjectLedger(unreadable, ledger())).toBe(null);
});

it("a project whose count could not be read cannot be observed as unchanged", () => {
  // The count is `null` because the query FAILED — not because the project has no
  // transactions. A failed query and an empty table are not the same fact.
  const unreadable = ledger({ transactions: null });
  expect(projectLedgerObservationProblem(unreadable)).toBe("the count of transactions could not be read");
  expect(sameProjectLedger(unreadable, ledger())).toBe(null);
  expect(sameProjectLedger(ledger(), unreadable)).toBe(null);
});

it("a project whose count is not a count cannot be observed as unchanged", () => {
  // A count that is not a count: negative, fractional, or not a number at all. Two
  // readings that both carry -1 are not two readings that both say "nothing changed".
  const negative = ledger({ snapshots: -1 });
  expect(projectLedgerObservationProblem(negative)).toBe("the count of snapshots is not a valid count");
  expect(sameProjectLedger(negative, negative)).toBe(null);
  const fractional = ledger({ snapshots: 1.5 });
  expect(projectLedgerObservationProblem(fractional)).toBe("the count of snapshots is not a valid count");
  const notANumber = ledger({ snapshots: Number.NaN });
  expect(projectLedgerObservationProblem(notANumber)).toBe("the count of snapshots is not a valid count");
  expect(sameProjectLedger(notANumber, ledger())).toBe(null);
});

it("a project whose revision is not a revision cannot be observed as unchanged", () => {
  // `revision` is a counter, and a counter starts at zero: `ensureProject` writes a
  // `revision` of 0 for a fresh project. A negative counter is not a counter, and two
  // readings that both carry -1 do not say that nothing changed. SQLite's type
  // affinity does not stop a row from carrying it — the schema is what a WRITER
  // promises, and a corrupt row is a row nobody promised.
  const negative = ledger({ revision: -1 });
  expect(projectLedgerObservationProblem(negative)).toBe("the project_state row has no usable revision");
  expect(sameProjectLedger(negative, negative)).toBe(null);
  expect(sameProjectLedger(negative, ledger())).toBe(null);
  const fractional = ledger({ revision: 1.5 });
  expect(projectLedgerObservationProblem(fractional)).toBe("the project_state row has no usable revision");
  const text = ledger({ revision: "3" });
  expect(projectLedgerObservationProblem(text)).toBe("the project_state row has no usable revision");
});

it("a project whose control revision is not a revision cannot be observed as unchanged", () => {
  // The schema says `control_revision INTEGER NOT NULL DEFAULT 0`. SQLite keeps a value
  // it cannot convert, so a corrupt row can carry TEXT — and the same TEXT read twice
  // used to say "the project did not move".
  const missing = ledger({ control_revision: null });
  expect(projectLedgerObservationProblem(missing)).toBe("the control revision of the project could not be read");
  expect(sameProjectLedger(missing, missing)).toBe(null);
  const negative = ledger({ control_revision: -1 });
  expect(projectLedgerObservationProblem(negative)).toBe("the control revision of the project is not a valid revision");
  expect(sameProjectLedger(negative, negative)).toBe(null);
  const text = ledger({ control_revision: "1" });
  expect(projectLedgerObservationProblem(text)).toBe("the control revision of the project is not a valid revision");
  expect(sameProjectLedger(text, text)).toBe(null);
});

it("a project whose source digest is not a digest cannot be observed as unchanged", () => {
  // The digest is either the column's own default — the empty string, which means the
  // Host has not established a committed baseline yet — or a sha256 in lowercase hex,
  // which is what every writer of a real digest writes.
  const missing = ledger({ source_digest: null });
  expect(projectLedgerObservationProblem(missing)).toBe("the source digest of the project could not be read");
  expect(sameProjectLedger(missing, missing)).toBe(null);
  const garbage = ledger({ source_digest: "not-a-digest" });
  expect(projectLedgerObservationProblem(garbage)).toBe("the source digest of the project is not a digest");
  expect(sameProjectLedger(garbage, garbage)).toBe(null);
  const short = ledger({ source_digest: "a".repeat(63) });
  expect(projectLedgerObservationProblem(short)).toBe("the source digest of the project is not a digest");
  const upper = ledger({ source_digest: "A".repeat(64) });
  expect(projectLedgerObservationProblem(upper)).toBe("the source digest of the project is not a digest");
  // The empty digest is legal: it is the schema's own default, and a value that is
  // legitimately absent is not a missing observation.
  expect(projectLedgerObservationProblem(ledger({ source_digest: "" }))).toBe(null);
  expect(sameProjectLedger(ledger({ source_digest: "" }), ledger({ source_digest: "" }))).toBe(true);
});

it("a count that came back as something else is not a count that could not be read", () => {
  // The reader passes the value on as it is: `null` is reserved for the QUERY failing,
  // and any other value that is not a count reaches the policy. A reader that turned
  // every non-number into `null` would hide "the count is not a count" behind "the
  // count could not be read", and the two are different failures of the round.
  const text = ledger({ snapshots: "3" });
  expect(projectLedgerObservationProblem(text)).toBe("the count of snapshots is not a valid count");
  expect(sameProjectLedger(text, text)).toBe(null);
  const real = ledger({ snapshots: 3.5 });
  expect(projectLedgerObservationProblem(real)).toBe("the count of snapshots is not a valid count");
  const flag = ledger({ snapshots: true });
  expect(projectLedgerObservationProblem(flag)).toBe("the count of snapshots is not a valid count");
  // The two failures are told apart, and each has its own reason: a count that could
  // not be READ, and a count that was read and is not a count.
  expect(projectLedgerObservationProblem(ledger({ snapshots: null })))
    .toBe("the count of snapshots could not be read");
  expect(projectLedgerObservationProblem(text)).not.toContain("could not be read");
});

it("the malformed-binding verdict says what could not be observed, not that the project moved", () => {
  // The two refusals are different facts. A ledger that could not be OBSERVED is not a
  // project that moved, and the reason has to name the observation that failed.
  const unobserved = judgeMalformedBinding(malformed({
    project_unchanged: null,
    project_observation_problem: "the control revision of the project is not a valid revision",
  }));
  expect(unobserved.ok).toBe(false);
  expect(unobserved.reasons.join(" ")).toContain("could not be observed");
  expect(unobserved.reasons.join(" ")).toContain("the control revision of the project is not a valid revision");
  expect(unobserved.reasons.join(" ")).not.toContain("moved while the malformed request was refused");
});

it("no branch of the malformed-binding control reads an unobserved ledger as unchanged", () => {
  // The three branches the control can take: it ran, it was refused at the door, or its
  // premise was not established. NONE of them may call an unobserved ledger unchanged.
  for (const status of ["exercised", "not_enqueued", "skipped"] as const) {
    const verdict = judgeMalformedBinding(malformed({
      status, project_unchanged: null, project_observation_problem: "the count of jobs could not be read",
    }));
    expect(verdict.ok, status).toBe(false);
    if (status === "exercised") {
      expect(verdict.reasons.join(" "), status).toContain("could not be observed");
      expect(verdict.reasons.join(" "), status).toContain("the count of jobs could not be read");
    }
  }
});

it("the trusted secret is redacted wherever it would be written down", () => {
  expect(redactSecret("cookie=sk-secret-42&x=1", "sk-secret-42")).toBe(`cookie=${REDACTION}&x=1`);
  expect(redactSecret("nothing here", "sk-secret-42")).toBe("nothing here");
  expect(redactSecret("anything", "")).toBe("anything");
});
