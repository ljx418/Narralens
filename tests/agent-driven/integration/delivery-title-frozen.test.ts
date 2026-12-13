import { describe, expect, it } from "vitest";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createdProjectFixture } from "./helpers/created-project-fixture.js";
import { ProductSqliteRepository } from "../../../src/host/agent-driven/product-sqlite-repository.js";
import { CreativeProjectAuthority } from "../../../src/host/agent-driven/creative-project-authority.js";
import { CreativeService } from "../../../src/host/creative/creative-service.js";
import { FixedWorkflowService } from "../../../src/host/creative/fixed-workflow-service.js";
import { creativeInputClosure } from "../../../src/host/creative/creative-closure.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import { createTrustedCallerContext } from "../../../src/host/creative/trusted-context.js";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import {
  DELIVERY_NO_TITLE_KIND,
  DELIVERY_TITLE_BINDING_KIND,
  deliveryTitleFactForExecution,
  readDeliveryTitleFact,
  resolveDeliveryTitleBinding,
} from "../../../src/host/delivery/delivery-title-binding.js";
import { readCreatorHandoffNote, redactPublicText } from "../../../src/host/delivery/creator-handoff.js";
import { buildDelivery, buildDeliveryManifest } from "../../../src/host/delivery/manifest.js";
import {
  deliveryReceiptBody,
  renderedDeliveryFact,
  type RenderedTaskFact,
} from "../../../src/host/agent-driven/created-task-store.js";
import { TestAdoptionAuthority } from "../product/support/fixtures.js";
import { renderSpec } from "../media/support.js";
import {
  titleCandidateChoices,
  titleCandidatePrompt,
  TITLE_CANDIDATE_QUESTION_ID,
} from "../../../src/contracts/title-candidate-contract.js";
import type {
  ArtifactPut,
  Delivery,
  DeliveryManifest,
  ExecutionBinding,
  Intake,
  Question,
} from "../../../src/contracts/agent-driven-types.js";

/**
 * The title a delivery keeps.
 *
 * A delivery is made by a Job, and the Job belongs to a Run. The Run froze its creative
 * closure when it was prepared, and the title a delivery keeps is the title that Run's
 * own closure proves. The closure is located again from the immutable question and
 * answer index when the delivery settles — not from the heads, which may have moved
 * while the delivery was rendering — and the fact that comes out of it is frozen into
 * the delivery's own receipt.
 *
 * Everything here is real: a real project over the real SQLite store, the real
 * `FixedWorkflowService` preparing and authorizing runs, the real closure digest, the
 * real title authority, and the real settlement of the Job ledger — the same
 * `completeCallback` the production settlement writes, with the same lease predicate.
 * Nothing renders and nothing is re-delivered: the delivery step attempt is the durable
 * link a Job leaves behind, and the receipt is the body the Job carries.
 */

const UI = createTrustedCallerContext({
  principal_id: "owner",
  channel: "trusted_ui",
  source: "trusted_ui",
  session_ref: "delivery-title-frozen-ui",
});

/** The question that has nothing to do with the title. */
const OTHER_QUESTION_ID = "q-unrelated-1";

/** The worker that holds the lease of the delivery Job while it renders. */
const LEASE_OWNER = "render-worker-1";

const PACKAGE_ID = "pkg_0123456789abcdef0123456789abcdef";
const OBJECT_ID = "obj_0123456789abcdef0123456789abcdef";

async function fixture() {
  const f = await createdProjectFixture({ title: "choice" });
  try {
    const repo = new ProductSqliteRepository(f.host.revisions);
    const authority = new CreativeProjectAuthority(f.app.creation);
    const created = f.app.creation.forProject(f.projectId)!;
    const creative = new CreativeService({
      repository: repo,
      artifactAuthority: authority.assertArtifact,
      contentAuthority: authority.assertContent,
    });
    const make = (content: ArtifactPut["content"], refs: ArtifactPut["input_refs"], key: string) =>
      creative.putArtifact(
        {
          meta: { idempotency_key: key, correlation_id: key },
          project_id: f.projectId,
          artifact_id: null,
          base_version: 0,
          input_digest: created.closure_digest,
          content,
          input_refs: refs,
        },
        f.owner,
      );
    const script = await make(
      { kind: "script", paragraphs: [{ paragraph_id: "p1", text: "交付标题冻结的真实用例。" }] },
      [],
      "script",
    );
    const storyboard = await make(
      {
        kind: "storyboard",
        fps: 30,
        shots: [
          {
            shot_id: "s1",
            paragraph_id: "p1",
            asset_id: null,
            duration_frames: 90,
            caption: "",
            concept_text: "可编辑概念",
          },
        ],
      },
      [script.ref],
      "storyboard",
    );
    const style = await repo.transaction((tx) => {
      const row = tx.list("artifact_version", { project_id: f.projectId }).find((x) => x.kind === "brief")!;
      return { id: row.artifact_id, version: row.version, sha256: row.content_digest };
    });
    const workflow = new FixedWorkflowService({
      repository: repo,
      adoption: new TestAdoptionAuthority(),
      facts: {
        readProjectFacts: async () => ({
          project_id: f.projectId,
          exists: true,
          project_revision: f.commit.revision,
          control_revision: 0,
          source_digest: f.commit.source_digest,
          snapshot_id: f.commit.snapshot_id,
          rights_authorized: true,
          rights_reason: "explicit component eligibility only",
          capability_available: true,
          capability_fingerprint: "a".repeat(64),
          capability_reason: "explicit component registration only",
        }),
      },
    });
    return { ...f, repo, creative, workflow, script, storyboard, style, created };
  } catch (error) {
    await f.close();
    throw error;
  }
}

type Bound = Awaited<ReturnType<typeof fixture>>;

/** The next brief version of the same intake, as the creator's own edit. */
async function newBriefVersion(f: Bound, baseVersion: number, topic: string): Promise<Intake> {
  return await f.creative.putIntake(
    {
      meta: { idempotency_key: `intake-v${baseVersion}`, correlation_id: `intake-v${baseVersion}` },
      intake_id: f.created.request.intake_id,
      base_version: baseVersion,
      brief: { ...f.created.brief, topic },
    },
    f.owner,
  );
}

/** Prepares the protected title question of a brief version, the way the workbench does. */
async function prepareTitle(f: Bound, intake: Intake): Promise<Question> {
  return await f.creative.putQuestion(
    {
      meta: { idempotency_key: `title-q-${intake.version}`, correlation_id: `title-q-${intake.version}` },
      intake_id: intake.intake_id,
      expected_intake_version: intake.version,
      question_id: TITLE_CANDIDATE_QUESTION_ID,
      expected_question_version: 0,
      input_digest: intake.brief_sha256,
      prompt: titleCandidatePrompt(intake.brief),
      kind: "choice",
      choices: titleCandidateChoices(intake.brief),
      skip_allowed: true,
    },
    UI,
  );
}

/** Answers the protected title question of a brief version, the way the workbench does. */
async function answerTitle(
  f: Bound,
  intake: Intake,
  question: Question,
  answer:
    | { readonly action: "answer_choice" }
    | { readonly action: "answer_text"; readonly text: string }
    | { readonly action: "skip" },
  expectedAnswerVersion = 0,
): Promise<void> {
  await f.creative.answerQuestionFromUi(
    {
      meta: {
        idempotency_key: `title-a-${intake.version}-${expectedAnswerVersion}`,
        correlation_id: `title-a-${intake.version}`,
      },
      intake_id: intake.intake_id,
      expected_intake_version: intake.version,
      question_id: TITLE_CANDIDATE_QUESTION_ID,
      question_version: question.version,
      input_digest: question.input_digest,
      expected_answer_version: expectedAnswerVersion,
      action: answer.action,
      text: answer.action === "answer_text" ? answer.text : null,
      choice_id: answer.action === "answer_choice" ? question.choices[0]!.choice_id : null,
      source_message_ref: null,
    },
    UI,
  );
}

/**
 * A question that has nothing to do with the title.
 *
 * It is added to the **same** brief version, so the closure of that version moves
 * without the title being touched at all. That is the change a delivery must survive.
 */
async function addUnrelatedQuestion(
  f: Bound,
  intakeId: string,
  intakeVersion: number,
): Promise<Question> {
  // The brief digest of that version, read from the store itself.
  const digest = await f.repo.transaction((tx) => {
    const row = tx.get("intake_version", { intake_id: intakeId, version: intakeVersion });
    if (row === null) throw new Error("The brief version is gone");
    return row.input_digest;
  });
  return await f.creative.putQuestion(
    {
      meta: {
        idempotency_key: `other-q-${intakeVersion}`,
        correlation_id: `other-q-${intakeVersion}`,
      },
      intake_id: intakeId,
      expected_intake_version: intakeVersion,
      question_id: OTHER_QUESTION_ID,
      expected_question_version: 0,
      input_digest: digest,
      prompt: "一个与标题无关的问题",
      kind: "text",
      choices: [],
      skip_allowed: true,
    },
    UI,
  );
}

/**
 * The Job the delivery was made by.
 *
 * The step attempt points at a Job row, so the Job has to exist. It is created the way
 * a rendering Job exists: running, with a lease held by the worker that renders it.
 * The settlement below is what ends it.
 */
function deliveryJob(f: Bound, jobId: string): void {
  const at = new Date().toISOString();
  f.host.revisions.createJobRow({
    job_id: jobId,
    project_id: f.projectId,
    kind: "materialize",
    payload_digest: "a".repeat(64),
    state: "running",
    lease_owner: LEASE_OWNER,
    lease_expires_at: Date.now() + 600000,
    attempt: 1,
    max_attempts: 1,
    cost_status: "unknown",
    created_at: at,
    updated_at: at,
  });
}

/** Prepares, authorizes and delivers a run of one brief version. */
async function runAndDeliver(
  f: Bound,
  version: number,
  jobId: string,
  key: string,
): Promise<{ run_id: string; digest: string; execution: ExecutionBinding }> {
  const intakeId = f.created.request.intake_id;
  const closure = await f.repo.transaction((tx) =>
    creativeInputClosure(tx, intakeId, version),
  );
  const digest = canonicalDigest(closure);
  const decision = await f.creative.relayContentDecision(
    {
      meta: { idempotency_key: `${key}-content`, correlation_id: `${key}-content` },
      project_id: f.projectId,
      intake_id: intakeId,
      intake_version: version,
      input_digest: digest,
      request_id: key,
      choice: "accept_content",
      source: "driver_relay",
      source_message_ref: "test-component-confirmation",
    },
    f.owner,
  );
  const run = await f.workflow.prepareRun(
    {
      meta: { idempotency_key: `${key}-run`, correlation_id: `${key}-run` },
      project_id: f.projectId,
      intake_decision_id: decision.decision_id,
      template_id: "local-short-film",
      template_version: 1,
      input_refs: [f.script.ref, f.storyboard.ref],
      input_digest: digest,
      style_ref: f.style,
      content_type: "short_film",
    },
    f.owner,
  );
  const authorization = await f.workflow.authorizeRun(
    {
      meta: { idempotency_key: `${key}-auth`, correlation_id: `${key}-auth` },
      project_id: f.projectId,
      run_id: run.run_id,
      scope_digest: run.scope_digest,
      choice: "authorize",
    },
    UI,
  );
  deliveryJob(f, jobId);
  await f.workflow.recordStepAttempt(
    {
      project_id: f.projectId,
      run_id: run.run_id,
      plan_version: 1,
      step_id: "delivery",
      attempt: 1,
      grant_id: authorization.authorization_id,
      input_digest: digest,
      state: "succeeded",
      job_id: jobId,
      observed_at: new Date().toISOString(),
    },
    f.owner,
  );
  return {
    run_id: run.run_id,
    digest,
    execution: {
      run_id: run.run_id,
      plan_version: 1,
      step_id: "delivery",
      attempt: 1,
      input_digest: digest,
      run_scope_digest: run.scope_digest,
      authorization_id: authorization.authorization_id,
    },
  };
}

/** A manifest of the fixture's own delivery, for the handoff and for the receipt. */
function manifestOf(f: Bound): DeliveryManifest {
  return buildDeliveryManifest({
    delivery_id: "d_0123456789abcdef0123456789abcdef",
    project_id: f.projectId,
    snapshot_id: f.commit.snapshot_id,
    source_digest: f.commit.source_digest,
    render_spec: renderSpec(),
    render_config_digest: "c".repeat(64),
    attempt: 1,
    media_ref: { id: "media-1", version: 1, sha256: "d".repeat(64) },
    ffprobe_ref: { id: "ffprobe-1", version: 1, sha256: "e".repeat(64) },
    full_decode_ref: { id: "decode-1", version: 1, sha256: "f".repeat(64) },
    supplement_refs: [],
    qc: [{ id: "media_container", status: "pass", reason: "the container is mp4", evidence_ref: null }],
    published_at: "2026-12-08T00:00:00.000Z",
    download_ref: "dl_0123456789abcdef0123456789abcdef",
  });
}

function deliveryOf(f: Bound, jobId: string, manifest: DeliveryManifest): Delivery {
  return buildDelivery({
    project_id: f.projectId,
    snapshot_id: f.commit.snapshot_id,
    job_id: jobId,
    state: "ready",
    artifact_ref: {
      id: manifest.media_ref.id,
      version: manifest.media_ref.version,
      sha256: manifest.media_ref.sha256,
    },
    qc: "passed",
    download_ref: manifest.download_ref,
    manifest,
  });
}

/**
 * The receipt of a delivery, as the Job ledger carries it.
 *
 * This is the read the production path makes: the row of the Job itself, and the body
 * the settlement wrote there.
 */
function receiptOf(f: Bound, jobId: string): unknown | null {
  const row = f.host.revisions.compose((db) =>
    db.prepare("SELECT provider_receipt_json FROM job WHERE job_id=?").get(jobId),
  ) as { provider_receipt_json?: string } | undefined;
  if (row === undefined || typeof row.provider_receipt_json !== "string") return null;
  return JSON.parse(row.provider_receipt_json);
}

/**
 * The settlement of a delivery, as the render processor does it.
 *
 * The title is proved at the settlement, frozen into the fact, and the fact is written
 * into the receipt with the very composition the settlement uses. The write itself is
 * the Job ledger's own settlement — `completeCallback`, with its lease predicate — and
 * not a statement written behind its back.
 *
 * `title` overrides what the settlement proves: `null` writes the receipt of an old
 * package, which carries no title field at all.
 */
async function settleDelivery(
  f: Bound,
  jobId: string,
  execution: ExecutionBinding,
  manifest: DeliveryManifest,
  title?: null,
): Promise<unknown | null> {
  const proved =
    title === undefined
      ? await f.repo.transaction((tx) =>
          deliveryTitleFactForExecution(tx, f.projectId, execution),
        )
      : title;
  const fact: RenderedTaskFact = renderedDeliveryFact(
    { manifest, package_id: PACKAGE_ID, object_id: OBJECT_ID },
    proved,
  );
  const settled = f.host.revisions.completeCallback(
    jobId,
    LEASE_OWNER,
    1,
    "succeeded",
    "known",
    deliveryReceiptBody(fact),
    "DELIVERY_READY",
    undefined,
    undefined,
    new Date(),
  );
  if (!settled) throw new Error("The settlement lost its lease");
  return receiptOf(f, jobId);
}

/**
 * The note of a delivery, read the way the handoff route reads it.
 *
 * The reader hands over the receipt it read together with the delivery — the same
 * handover the production read does — and the resolver is asked about that receipt and
 * about nothing else. A second query of the Job ledger is not made here, and the test
 * says so: the resolver receives the very receipt the read handed over.
 */
async function noteOf(
  f: Bound,
  jobId: string,
  receipt: unknown | null,
): Promise<{ markdown: string; handoff_digest: string }> {
  const delivery = deliveryOf(f, jobId, manifestOf(f));
  const note = await readCreatorHandoffNote(
    { read: async () => ({ delivery, job_receipt: receipt }) },
    f.projectId,
    jobId,
    "owner",
    undefined,
    {
      resolve: async (input) => {
        expect(input.receipt).toBe(receipt);
        return await resolveDeliveryTitleBinding(
          f.repo,
          f.projectId,
          input.job_id,
          input.receipt ?? null,
        );
      },
    },
  );
  return note;
}

describe("the title a delivery keeps", () => {
  it("freezes the title of its own run when the closure moves before it settles", async () => {
    const f = await fixture();
    try {
      const version = f.created.request.intake_version;
      const chosen = f.titleQuestion!.choices[0]!.label;
      const delivered = await runAndDeliver(f, version, "job_late", "run-late");

      // The delivery is rendering, and an unrelated question lands on the SAME brief
      // version. The closure of that version moves; the title question is not touched.
      await addUnrelatedQuestion(f, f.created.request.intake_id, version);
      const moved = await f.repo.transaction((tx) =>
        canonicalDigest(creativeInputClosure(tx, f.created.request.intake_id, version)),
      );
      expect(moved).not.toBe(delivered.digest);

      // The heads prove nothing about that run any more: the closure is not the closure
      // the run was prepared against.
      expect(
        await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_late", null),
      ).toBeNull();

      // The settlement still freezes the title. The run's own closure is located again
      // in the immutable index, and it is still there.
      const receipt = await settleDelivery(f, "job_late", delivered.execution, manifestOf(f));
      expect(receipt).not.toBeNull();
      const frozen = readDeliveryTitleFact(receipt);
      expect(frozen.state).toBe("titled");
      if (frozen.state !== "titled") throw new Error("The frozen fact is not a title");
      expect(frozen.fact.kind).toBe(DELIVERY_TITLE_BINDING_KIND);
      expect(frozen.fact.title).toBe(chosen);
      expect(frozen.fact.source).toBe("creator_choice");
      expect(frozen.fact.run_id).toBe(delivered.run_id);
      expect(frozen.fact.input_digest).toBe(delivered.digest);
      expect(frozen.fact.intake_version).toBe(version);

      // And the delivery is titled by what it froze.
      const bound = await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_late", receipt);
      expect(bound).not.toBeNull();
      expect(bound!.title).toBe(chosen);
      expect(bound!.source).toBe("creator_choice");
      expect(bound!.run_id).toBe(delivered.run_id);

      // The note says so, and says where the title came from.
      const note = await noteOf(f, "job_late", receipt);
      expect(note.markdown.startsWith(`# ${redactPublicText(chosen)}`)).toBe(true);
      expect(note.markdown).toContain("标题来源：创作者自述。");
    } finally {
      await f.close();
    }
  }, 180000);

  it("keeps the title it froze when the closure moves after it settled", async () => {
    const f = await fixture();
    try {
      const version = f.created.request.intake_version;
      const chosen = f.titleQuestion!.choices[0]!.label;
      const delivered = await runAndDeliver(f, version, "job_frozen", "run-frozen");

      // The settlement froze the title into the delivery's own receipt.
      const receipt = await settleDelivery(f, "job_frozen", delivered.execution, manifestOf(f));
      expect(receipt).not.toBeNull();
      const frozen = readDeliveryTitleFact(receipt);
      expect(frozen.state).toBe("titled");
      if (frozen.state !== "titled") throw new Error("The frozen fact is not a title");
      expect(frozen.fact.title).toBe(chosen);

      // An unrelated question lands on the SAME brief version: the closure moves, and
      // the title question is not touched at all.
      await addUnrelatedQuestion(f, f.created.request.intake_id, version);
      const moved = await f.repo.transaction((tx) =>
        canonicalDigest(creativeInputClosure(tx, f.created.request.intake_id, version)),
      );
      expect(moved).not.toBe(delivered.digest);

      // The heads prove nothing about that run any more.
      expect(
        await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_frozen", null),
      ).toBeNull();

      // The delivery keeps its own title anyway: it froze it when it settled.
      const kept = await resolveDeliveryTitleBinding(
        f.repo,
        f.projectId,
        "job_frozen",
        receiptOf(f, "job_frozen"),
      );
      expect(kept).not.toBeNull();
      expect(kept!.title).toBe(chosen);
      expect(kept!.source).toBe("creator_choice");
    } finally {
      await f.close();
    }
  }, 180000);

  it("freezes that it proved no title, and never turns that into a title", async () => {
    const f = await fixture();
    try {
      const first = f.created.request.intake_version;
      // A brief version of its own, with no title question at all.
      const second = await newBriefVersion(f, first, "没有标题题目的版本");
      const delivered = await runAndDeliver(f, second.version, "job_untitled", "run-untitled");

      // The settlement freezes the proof that this delivery has no title of its own.
      const receipt = await settleDelivery(f, "job_untitled", delivered.execution, manifestOf(f));
      expect(receipt).not.toBeNull();
      const frozen = readDeliveryTitleFact(receipt);
      expect(frozen.state).toBe("untitled");
      if (frozen.state !== "untitled") throw new Error("The frozen fact is not a negative one");
      expect(frozen.fact.kind).toBe(DELIVERY_NO_TITLE_KIND);
      expect(frozen.fact.reason).toBe("no_title_question");
      expect(frozen.fact.run_id).toBe(delivered.run_id);

      // The delivery has no title: it keeps the one the handoff derives from it.
      expect(
        await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_untitled", receipt),
      ).toBeNull();
      const note = await noteOf(f, "job_untitled", receipt);
      expect(note.markdown).toContain("标题来源：由交付信息派生。");

      // The creator states a title for that version afterwards. The delivery that was
      // already made does not borrow it: its own frozen fact says it has no title.
      const question = await prepareTitle(f, second);
      await answerTitle(f, second, question, { action: "answer_text", text: "后来的标题" });
      const later = receiptOf(f, "job_untitled");
      expect(readDeliveryTitleFact(later).state).toBe("untitled");
      expect(
        await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_untitled", later),
      ).toBeNull();
      const after = await noteOf(f, "job_untitled", later);
      expect(after.markdown).toContain("标题来源：由交付信息派生。");
      expect(after.markdown).not.toContain("后来的标题");
    } finally {
      await f.close();
    }
  }, 180000);

  it("never answers a frozen fact with the live heads", async () => {
    const f = await fixture();
    try {
      const version = f.created.request.intake_version;
      const chosen = f.titleQuestion!.choices[0]!.label;
      const delivered = await runAndDeliver(f, version, "job_frozen_fact", "run-frozen-fact");
      const receipt = await settleDelivery(
        f,
        "job_frozen_fact",
        delivered.execution,
        manifestOf(f),
      );
      const frozen = readDeliveryTitleFact(receipt);
      if (frozen.state !== "titled") throw new Error("The frozen fact is not a title");

      // The live chain would prove the title: the closure of that brief version has not
      // moved, and the title question is answered.
      expect(
        await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_frozen_fact", null),
      ).not.toBeNull();

      // A frozen field that says "no title" is the answer, even though the heads would
      // say otherwise. The live chain is not consulted at all.
      const negative = {
        ...(receipt as Record<string, unknown>),
        title_binding: {
          kind: DELIVERY_NO_TITLE_KIND,
          run_id: frozen.fact.run_id,
          intake_id: frozen.fact.intake_id,
          intake_version: frozen.fact.intake_version,
          input_digest: frozen.fact.input_digest,
          reason: "title_not_confirmed",
        },
      };
      expect(readDeliveryTitleFact(negative).state).toBe("untitled");
      expect(
        await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_frozen_fact", negative),
      ).toBeNull();

      // And a frozen field that cannot be read is not a reason to look for a title
      // either: it is corrupt, and a corrupt binding never falls back to the heads.
      const corrupt = {
        ...(receipt as Record<string, unknown>),
        title_binding: { kind: DELIVERY_TITLE_BINDING_KIND, title: 42 },
      };
      expect(readDeliveryTitleFact(corrupt).state).toBe("invalid");
      expect(
        await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_frozen_fact", corrupt),
      ).toBeNull();
      const note = await noteOf(f, "job_frozen_fact", corrupt);
      expect(note.markdown).toContain("标题来源：由交付信息派生。");
      expect(note.markdown).not.toContain(redactPublicText(chosen));

      // A binding of another brief is not this delivery's title either.
      const other = {
        ...(receipt as Record<string, unknown>),
        title_binding: { ...frozen.fact, intake_version: frozen.fact.intake_version + 1 },
      };
      expect(readDeliveryTitleFact(other).state).toBe("titled");
      expect(
        await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_frozen_fact", other),
      ).toBeNull();
    } finally {
      await f.close();
    }
  }, 180000);

  it("gives the derived title to a delivery that froze nothing at all", async () => {
    const f = await fixture();
    try {
      const version = f.created.request.intake_version;
      const delivered = await runAndDeliver(f, version, "job_old", "run-old");

      // An old package: a Job settled with a receipt that froze no title fact at all.
      const receipt = await settleDelivery(f, "job_old", delivered.execution, manifestOf(f), null);
      expect(readDeliveryTitleFact(receipt).state).toBe("absent");

      // Its title is proved the way it always was: by the chain, over the rows that are
      // still the rows the run was prepared against.
      const bound = await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_old", receipt);
      expect(bound).not.toBeNull();
      expect(bound!.title).toBe(f.titleQuestion!.choices[0]!.label);

      // The closure of that brief version moves: an unrelated question lands on it.
      // The old package — which froze nothing — loses the proof and keeps the derived
      // title. This is the old behaviour, unchanged by the freeze, and it is the
      // negative control of the whole change: the same movement of the closure that
      // costs a frozen delivery nothing costs this one its title.
      await addUnrelatedQuestion(f, f.created.request.intake_id, version);
      expect(
        await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_old", receipt),
      ).toBeNull();
      expect(delivered.run_id).not.toBe("");

      // The note of that old package carries the derived title, and says so.
      const note = await noteOf(f, "job_old", receipt);
      expect(note.markdown).toContain("标题来源：由交付信息派生。");
      expect(note.markdown).toContain("成片交付说明");
    } finally {
      await f.close();
    }
  }, 180000);

  it("reads the same title when the database is closed and opened again", async () => {
    const f = await fixture();
    let closed = false;
    try {
      const version = f.created.request.intake_version;
      const chosen = f.titleQuestion!.choices[0]!.label;
      const delivered = await runAndDeliver(f, version, "job_reopen", "run-reopen");
      await settleDelivery(f, "job_reopen", delivered.execution, manifestOf(f));

      const before = receiptOf(f, "job_reopen");
      expect(readDeliveryTitleFact(before).state).toBe("titled");

      // The Host closes: the database file is closed, and the connection with it.
      await f.host.close();
      closed = true;

      // The same file, opened again.
      const reopened = new RevisionStore(join(f.root, "host.sqlite"));
      const reopenedRepo = new ProductSqliteRepository(reopened);
      const row = reopened.compose((db) =>
        db
          .prepare("SELECT state,provider_receipt_json FROM job WHERE job_id=?")
          .get("job_reopen"),
      ) as { state?: string; provider_receipt_json?: string } | undefined;
      expect(row?.state).toBe("succeeded");
      const receipt = JSON.parse(String(row?.provider_receipt_json));
      const reopenedFact = readDeliveryTitleFact(receipt);
      expect(reopenedFact.state).toBe("titled");
      if (reopenedFact.state !== "titled") throw new Error("The frozen fact is not a title");
      expect(reopenedFact.fact.title).toBe(chosen);

      // The title is read again from the reopened database, over the reopened store.
      const bound = await resolveDeliveryTitleBinding(
        reopenedRepo,
        f.projectId,
        "job_reopen",
        receipt,
      );
      expect(bound).not.toBeNull();
      expect(bound!.title).toBe(chosen);
      expect(bound!.source).toBe("creator_choice");
    } finally {
      if (!closed) await f.host.close();
      await rm(f.root, { recursive: true, force: true });
    }
  }, 180000);
});
