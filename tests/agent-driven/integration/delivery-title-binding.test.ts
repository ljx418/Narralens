import { describe, expect, it } from "vitest";
import { createdProjectFixture } from "./helpers/created-project-fixture.js";
import { ProductSqliteRepository } from "../../../src/host/agent-driven/product-sqlite-repository.js";
import { CreativeProjectAuthority } from "../../../src/host/agent-driven/creative-project-authority.js";
import { CreativeService } from "../../../src/host/creative/creative-service.js";
import { FixedWorkflowService } from "../../../src/host/creative/fixed-workflow-service.js";
import { creativeInputClosure } from "../../../src/host/creative/creative-closure.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import { createTrustedCallerContext } from "../../../src/host/creative/trusted-context.js";
import { resolveDeliveryTitleBinding } from "../../../src/host/delivery/delivery-title-binding.js";
import {
  buildCreatorHandoff,
  readCreatorHandoffNote,
  redactPublicText,
} from "../../../src/host/delivery/creator-handoff.js";
import { buildDelivery, buildDeliveryManifest } from "../../../src/host/delivery/manifest.js";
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
  Intake,
  Question,
  QuestionAnswer,
} from "../../../src/contracts/agent-driven-types.js";

/**
 * The title a delivery proves from its own run.
 *
 * A delivery is made by a Job, and a Job belongs to a Run: the step attempt that produced
 * the delivery names the Job, the Run and the grant that authorized it. So a delivery can
 * be asked for the title of the run it came from, and this is that question - answered
 * only when a chain of durable facts proves which title the creator stated *for that
 * run*.
 *
 * Everything here is real: a real project over the real SQLite store, the real
 * `FixedWorkflowService` preparing and authorizing runs, the real closure digest, and the
 * real workbench session answering the title question. Nothing renders and nothing is
 * re-delivered - the delivery step attempt is the durable link a Job leaves behind, and
 * that is the link this reads.
 *
 * The cases are the ones a historical package actually runs into: a title the creator
 * chose, a title the creator wrote, a title the creator skipped, an answer that belongs to
 * somebody else, an answer that did not come from the trusted workbench, and a closure
 * that moved after the run was prepared.
 */

const UI = createTrustedCallerContext({
  principal_id: "owner",
  channel: "trusted_ui",
  source: "trusted_ui",
  session_ref: "delivery-title-ui",
});

const JOB_OLD = "job_delivery_old";
const JOB_NEW = "job_delivery_new";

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
      { kind: "script", paragraphs: [{ paragraph_id: "p1", text: "交付标题接缝的真实用例。" }] },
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
): Promise<QuestionAnswer> {
  return await f.creative.answerQuestionFromUi(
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
 * Writes the title rows of a brief version directly.
 *
 * This is what a historical row looks like: a question row and an answer row that the
 * closure names, with columns that are somebody else's. The SQLite store does not compare
 * the columns with the document inside them, so a row can carry a different owner, a
 * different channel or a different source - and the title read has to refuse it.
 */
async function writeTitleRows(
  f: Bound,
  intake: Intake,
  options: {
    readonly principal_id?: string;
    readonly channel?: "agent_conversation" | "driver_relay" | "trusted_ui";
    readonly documentSource?: "agent_conversation" | "driver_relay" | "trusted_ui";
  } = {},
): Promise<void> {
  const intakeId = intake.intake_id;
  const version = await f.repo.transaction((tx) =>
    tx.get("intake_version", { intake_id: intakeId, version: intake.version }),
  );
  if (version === null) throw new Error("The brief version is gone");
  const digest = version.input_digest;
  const question: Question = {
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    version: 1,
    intake_id: intakeId,
    intake_version: intake.version,
    input_digest: digest,
    prompt: titleCandidatePrompt(intake.brief),
    kind: "choice",
    choices: titleCandidateChoices(intake.brief),
    skip_allowed: true,
    state: "open",
  };
  const answer: QuestionAnswer = {
    answer_id: `answer-historical-${intake.version}`,
    version: 1,
    intake_id: intakeId,
    intake_version: intake.version,
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    question_version: 1,
    input_digest: digest,
    action: "answer_choice",
    text: null,
    choice_id: question.choices[0]!.choice_id,
    source: options.documentSource ?? "trusted_ui",
    source_message_ref: null,
    authority: "content_only",
    state: "current",
    supersedes_answer_id: null,
    recorded_at: new Date().toISOString(),
  };
  await f.repo.transaction((tx) => {
    tx.put(
      "question_version",
      {
        intake_id: intakeId,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
      },
      {
        intake_id: intakeId,
        intake_version: intake.version,
        input_digest: digest,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
        kind: "choice",
        skip_allowed: 1,
        question_json: question,
        created_at: new Date().toISOString(),
      },
    );
    tx.compareAndSet(
      "question_head",
      {
        intake_id: intakeId,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
      },
      0,
      {
        intake_id: intakeId,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        current_question_version: 1,
      },
    );
    tx.put(
      "answer_version",
      {
        intake_id: intakeId,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
        answer_version: 1,
      },
      {
        intake_id: intakeId,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
        answer_id: answer.answer_id,
        answer_version: 1,
        input_digest: digest,
        principal_id: options.principal_id ?? "owner",
        channel: options.channel ?? "trusted_ui",
        authority: "content_only",
        skipped: 0,
        answer_json: answer,
        recorded_at: new Date().toISOString(),
      },
    );
    tx.compareAndSet(
      "answer_head",
      {
        intake_id: intakeId,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
      },
      0,
      {
        intake_id: intakeId,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
        current_answer_version: 1,
      },
    );
  });
}

/**
 * The Job the delivery was made by.
 *
 * The step attempt points at a Job row, so the Job has to exist: this writes the ledger
 * row the attempt will name, with the kind the delivery materialization uses.
 */
function deliveryJob(f: Bound, jobId: string): void {
  const at = new Date().toISOString();
  f.host.revisions.createJobRow({
    job_id: jobId,
    project_id: f.projectId,
    kind: "materialize",
    payload_digest: "a".repeat(64),
    state: "succeeded",
    lease_owner: null,
    lease_expires_at: null,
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
): Promise<{ run_id: string; digest: string }> {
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
  return { run_id: run.run_id, digest };
}

/** A manifest of the fixture's own delivery, for the handoff. */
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

describe("the title a delivery proves from its own run", () => {
  it("titles a delivery with the title its own run proved, and keeps it when a later version states another", async () => {
    const f = await fixture();
    try {
      const firstVersion = f.created.request.intake_version;
      const old = await runAndDeliver(f, firstVersion, JOB_OLD, "run-old");
      const chosen = f.titleQuestion!.choices[0]!.label;

      // The delivery's own run proved the title the creator chose.
      const boundOld = await resolveDeliveryTitleBinding(f.repo, f.projectId, JOB_OLD);
      expect(boundOld).not.toBeNull();
      expect(boundOld!.title).toBe(chosen);
      expect(boundOld!.source).toBe("creator_choice");
      expect(boundOld!.run_id).toBe(old.run_id);
      expect(boundOld!.intake_id).toBe(f.created.request.intake_id);
      expect(boundOld!.intake_version).toBe(firstVersion);
      expect(boundOld!.question_version).toBe(f.titleQuestion!.version);
      expect(boundOld!.answer_version).toBe(f.titleAnswer!.version);

      // A later brief version with a title of its own, and a Run of its own.
      const second = await newBriefVersion(f, firstVersion, "第二个版本的题目");
      const secondQuestion = await prepareTitle(f, second);
      await answerTitle(f, second, secondQuestion, {
        action: "answer_text",
        text: "第二个版本的标题",
      });
      const newer = await runAndDeliver(f, second.version, JOB_NEW, "run-new");
      expect(newer.run_id).not.toBe(old.run_id);
      expect(newer.digest).not.toBe(old.digest);

      const boundNew = await resolveDeliveryTitleBinding(f.repo, f.projectId, JOB_NEW);
      expect(boundNew!.title).toBe("第二个版本的标题");
      expect(boundNew!.source).toBe("creator_text");
      expect(boundNew!.run_id).toBe(newer.run_id);
      expect(boundNew!.intake_version).toBe(second.version);

      // The old delivery still reads its own title: its run's closure is the first brief
      // version's, and that closure did not move. The latest title is not its title.
      const again = await resolveDeliveryTitleBinding(f.repo, f.projectId, JOB_OLD);
      expect(again!.title).toBe(chosen);
      expect(again!.source).toBe("creator_choice");
      expect(again!.run_id).toBe(old.run_id);
      expect(again!.intake_version).toBe(firstVersion);

      // The handoff takes the title from the binding, and says where it came from.
      const manifest = manifestOf(f);
      const delivery = deliveryOf(f, JOB_OLD, manifest);
      const derived = buildCreatorHandoff(delivery);
      expect(derived.title_source).toBe("derived");
      expect(derived.title).toContain("成片交付说明");

      const bound = buildCreatorHandoff(delivery, null, boundOld);
      expect(bound.title_source).toBe("creator");
      expect(bound.title).toBe(chosen);

      // The public note carries that title, and the resolver is asked about this Job only.
      const note = await readCreatorHandoffNote(
        { read: async () => delivery },
        f.projectId,
        JOB_OLD,
        "owner",
        undefined,
        {
          resolve: async (input) => {
            expect(input.job_id).toBe(JOB_OLD);
            return await resolveDeliveryTitleBinding(f.repo, f.projectId, input.job_id);
          },
        },
      );
      expect(note.markdown.startsWith(`# ${redactPublicText(chosen)}`)).toBe(true);
      expect(note.markdown).toContain("标题来源：创作者自述。");
    } finally {
      await f.close();
    }
  }, 180000);

  it("gives a delivery the derived title when the historical rows prove nothing", async () => {
    const f = await fixture();
    try {
      const base = f.created.request.intake_version;

      // A title answer of another principal is not the creator's own statement.
      const foreign = await newBriefVersion(f, base, "别人的标题");
      await writeTitleRows(f, foreign, { principal_id: "other" });
      await runAndDeliver(f, foreign.version, "job_foreign", "run-foreign");
      expect(await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_foreign")).toBeNull();

      // An answer row that did not come from the trusted workbench is not one either.
      const relayed = await newBriefVersion(f, foreign.version, "别的会话的标题");
      await writeTitleRows(f, relayed, { channel: "driver_relay" });
      await runAndDeliver(f, relayed.version, "job_relayed", "run-relayed");
      expect(await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_relayed")).toBeNull();

      // The row claims the workbench; the document inside it says another session said it.
      const mislabelled = await newBriefVersion(f, relayed.version, "名不副实的标题");
      await writeTitleRows(f, mislabelled, { documentSource: "driver_relay" });
      await runAndDeliver(f, mislabelled.version, "job_mislabelled", "run-mislabelled");
      expect(
        await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_mislabelled"),
      ).toBeNull();

      // A title the creator skipped leaves the delivery without a title of its own.
      const skipped = await newBriefVersion(f, mislabelled.version, "跳过的标题");
      const skippedQuestion = await prepareTitle(f, skipped);
      await answerTitle(f, skipped, skippedQuestion, { action: "skip" });
      await runAndDeliver(f, skipped.version, "job_skipped", "run-skipped");
      expect(await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_skipped")).toBeNull();

      // A closure that moved after the run was prepared is not the run's closure, so the
      // title of that closure is not the delivery's title either.
      const moved = await newBriefVersion(f, skipped.version, "闭包移动的标题");
      const movedQuestion = await prepareTitle(f, moved);
      await answerTitle(f, moved, movedQuestion, { action: "answer_text", text: "移动前的标题" });
      const movedRun = await runAndDeliver(f, moved.version, "job_moved", "run-moved");
      expect(await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_moved")).not.toBeNull();
      // The creator answers again. The closure moves; the run does not.
      await answerTitle(f, moved, movedQuestion, { action: "answer_text", text: "移动后的标题" }, 1);
      expect(await resolveDeliveryTitleBinding(f.repo, f.projectId, "job_moved")).toBeNull();
      expect(movedRun.run_id).not.toBe("");

      // Every one of them keeps the title the handoff derives from the delivery itself.
      const manifest = manifestOf(f);
      for (const jobId of [
        "job_foreign",
        "job_relayed",
        "job_mislabelled",
        "job_skipped",
        "job_moved",
      ]) {
        const delivery = deliveryOf(f, jobId, manifest);
        const handoff = buildCreatorHandoff(delivery);
        expect(handoff.title_source).toBe("derived");
        expect(handoff.title).toContain("成片交付说明");
      }
    } finally {
      await f.close();
    }
  }, 180000);
});
