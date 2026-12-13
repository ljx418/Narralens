import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createdProjectFixture } from "./helpers/created-project-fixture.js";
import { ProductSqliteRepository } from "../../../src/host/agent-driven/product-sqlite-repository.js";
import { CreativeProjectAuthority } from "../../../src/host/agent-driven/creative-project-authority.js";
import { CreativeService } from "../../../src/host/creative/creative-service.js";
import { FixedWorkflowService } from "../../../src/host/creative/fixed-workflow-service.js";
import { creativeInputClosure } from "../../../src/host/creative/creative-closure.js";
import { readTitleFactFromTx } from "../../../src/host/creative/title-authority.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import { createTrustedCallerContext } from "../../../src/host/creative/trusted-context.js";
import { TestAdoptionAuthority } from "../product/support/fixtures.js";
import {
  titleCandidateChoices,
  titleCandidatePrompt,
  TITLE_CANDIDATE_QUESTION_ID,
} from "../../../src/contracts/title-candidate-contract.js";
import type { ArtifactPut } from "../../../src/contracts/agent-driven-types.js";

/**
 * The old Workflow Run and the protected title.
 *
 * A run binds the creative closure of the brief version it was prepared against, and
 * that closure names every question of the version with the version of its current
 * answer - the protected title among them. This is the real binding: a run is prepared
 * against the confirmed brief version, its rows and its prepared event are read back
 * from the database, and the digest is recomputed from the live rows instead of from a
 * value the test kept in memory.
 *
 * A title written later must not move that binding: on the frozen version the write is
 * refused, and on a later version it is allowed - and it belongs to that version alone.
 */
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
      { kind: "script", paragraphs: [{ paragraph_id: "p1", text: "标题与运行绑定的真实用例。" }] },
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
    const decision = await creative.relayContentDecision(
      {
        meta: { idempotency_key: "content", correlation_id: "content" },
        project_id: f.projectId,
        intake_id: created.request.intake_id,
        intake_version: created.request.intake_version,
        input_digest: created.closure_digest,
        request_id: "request",
        choice: "accept_content",
        source: "driver_relay",
        source_message_ref: "test-component-confirmation",
      },
      f.owner,
    );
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
    const run = await workflow.prepareRun(
      {
        meta: { idempotency_key: "run", correlation_id: "run" },
        project_id: f.projectId,
        intake_decision_id: decision.decision_id,
        template_id: "local-short-film",
        template_version: 1,
        input_refs: [script.ref, storyboard.ref],
        input_digest: created.closure_digest,
        style_ref: style,
        content_type: "short_film",
      },
      f.owner,
    );
    return { ...f, repo, creative, workflow, run, decision, created };
  } catch (error) {
    await f.close();
    throw error;
  }
}

describe("the old Workflow Run and the protected title", () => {
  it("binds the run to the creator's own title and keeps that binding when a title write is refused", async () => {
    const f = await fixture();
    try {
      const intakeId = f.created.request.intake_id;
      const intakeVersion = f.created.request.intake_version;
      const ui = createTrustedCallerContext({
        principal_id: "owner",
        channel: "trusted_ui",
        source: "trusted_ui",
        session_ref: "title-ui",
      });
      const closureOf = async (version: number) =>
        await f.repo.transaction((tx) => creativeInputClosure(tx, intakeId, version));
      const runRow = async () =>
        await f.repo.transaction((tx) => tx.get("run", { project_id: f.projectId, run_id: f.run.run_id }));
      const planRow = async () =>
        await f.repo.transaction((tx) =>
          tx.get("plan_version", { project_id: f.projectId, run_id: f.run.run_id, plan_version: 1 }),
        );
      const preparedEvents = () =>
        f.host.revisions.compose((db) =>
          db
            .prepare(
              "SELECT o.event_id AS event_id, o.payload_json AS payload_json FROM outbox o WHERE o.topic='workflow.run.prepared' AND o.project_id=? ORDER BY o.event_id",
            )
            .all(f.projectId),
        );

      // The closure the run binds names the protected title question and the answer the
      // creator gave in the trusted workbench.
      const closure = await closureOf(intakeVersion);
      expect(closure.questions.map((question) => question.question_id)).toEqual([
        TITLE_CANDIDATE_QUESTION_ID,
      ]);
      expect(closure.questions[0]!.answer?.answer_id).toBe(f.titleAnswer!.answer_id);
      const digest = canonicalDigest(closure);
      expect(digest).toBe(f.created.closure_digest);

      // The run names that digest in its scope, in its plan, in its definition gate and
      // in the one event that prepared it.
      expect(f.run.scope.input_digest).toBe(digest);
      expect(f.run.gates.find((gate) => gate.kind === "definition")!.input_digest).toBe(digest);
      expect((await planRow())!.input_digest).toBe(digest);
      expect(preparedEvents()).toHaveLength(1);
      const prepared = JSON.parse(String(preparedEvents()[0]!.payload_json)) as {
        input_digest: string;
        scope: { run_scope_digest: string };
        payload: { scope_digest: string };
      };
      expect(prepared.input_digest).toBe(digest);
      expect(prepared.scope.run_scope_digest).toBe(f.run.scope_digest);
      expect(prepared.payload.scope_digest).toBe(f.run.scope_digest);

      const runBefore = await runRow();
      const planBefore = await planRow();
      const eventsBefore = preparedEvents();
      const file = join(f.authorRoot, "film.html");
      const bytes = await readFile(file);

      // The brief version was confirmed before the run was prepared, so its title is
      // fixed: the preparation and the answer are both refused.
      const version = await f.repo.transaction((tx) =>
        tx.get("intake_version", { intake_id: intakeId, version: intakeVersion }),
      );
      await expect(
        f.creative.putQuestion(
          {
            meta: { idempotency_key: "k-run-title-question", correlation_id: "k-run-title-question" },
            intake_id: intakeId,
            expected_intake_version: intakeVersion,
            question_id: TITLE_CANDIDATE_QUESTION_ID,
            expected_question_version: 0,
            input_digest: version!.input_digest,
            prompt: titleCandidatePrompt(f.created.brief),
            kind: "choice" as const,
            choices: titleCandidateChoices(f.created.brief),
            skip_allowed: true,
          },
          ui,
        ),
      ).rejects.toMatchObject({ code: "TARGET_LOCKED" });
      await expect(
        f.creative.answerQuestionFromUi(
          {
            meta: { idempotency_key: "k-run-title-answer", correlation_id: "k-run-title-answer" },
            intake_id: intakeId,
            expected_intake_version: intakeVersion,
            question_id: TITLE_CANDIDATE_QUESTION_ID,
            question_version: 1,
            input_digest: version!.input_digest,
            expected_answer_version: 0,
            action: "answer_text" as const,
            text: "另一个标题",
            choice_id: null,
            source_message_ref: null,
          },
          ui,
        ),
      ).rejects.toMatchObject({ code: "TARGET_LOCKED" });

      // Nothing of the binding moved: the run, its plan, its prepared event, the closure
      // recomputed from the live rows and the files the work produced.
      expect(await runRow()).toEqual(runBefore);
      expect(await planRow()).toEqual(planBefore);
      expect(preparedEvents()).toEqual(eventsBefore);
      expect(canonicalDigest(await closureOf(intakeVersion))).toBe(digest);
      expect((await readFile(file)).equals(bytes)).toBe(true);
      expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);

      // And the binding is live, not a claim: the run still authorizes against it.
      const grant = await f.workflow.authorizeRun(
        {
          meta: { idempotency_key: "k-run-grant", correlation_id: "k-run-grant" },
          project_id: f.projectId,
          run_id: f.run.run_id,
          scope_digest: f.run.scope_digest,
          choice: "authorize",
        },
        ui,
      );
      expect(grant.scope.input_digest).toBe(digest);
      expect(grant.scope_digest).toBe(f.run.scope_digest);
    } finally {
      await f.close();
    }
  }, 120000);

  it("does not move the old binding when a later brief version gets a title of its own", async () => {
    const f = await fixture();
    try {
      const intakeId = f.created.request.intake_id;
      const intakeVersion = f.created.request.intake_version;
      const ui = createTrustedCallerContext({
        principal_id: "owner",
        channel: "trusted_ui",
        source: "trusted_ui",
        session_ref: "title-ui",
      });
      const closureOf = async (version: number) =>
        await f.repo.transaction((tx) => creativeInputClosure(tx, intakeId, version));
      const runRow = async () =>
        await f.repo.transaction((tx) => tx.get("run", { project_id: f.projectId, run_id: f.run.run_id }));
      const preparedEvents = () =>
        f.host.revisions.compose((db) =>
          db
            .prepare(
              "SELECT o.event_id AS event_id, o.payload_json AS payload_json FROM outbox o WHERE o.topic='workflow.run.prepared' AND o.project_id=? ORDER BY o.event_id",
            )
            .all(f.projectId),
        );

      const digest = canonicalDigest(await closureOf(intakeVersion));
      const runBefore = await runRow();
      const eventsBefore = preparedEvents();
      const file = join(f.authorRoot, "film.html");
      const bytes = await readFile(file);

      // The next brief version of the same intake carries the same title question id
      // again, and the creator may settle its own title there.
      const next = await f.creative.putIntake(
        {
          meta: { idempotency_key: "k-next-version", correlation_id: "k-next-version" },
          intake_id: intakeId,
          base_version: intakeVersion,
          brief: { ...f.created.brief, topic: "另一个创作方向" },
        },
        f.owner,
      );
      expect(next.version).toBe(intakeVersion + 1);
      const question = await f.creative.putQuestion(
        {
          meta: { idempotency_key: "k-next-title-question", correlation_id: "k-next-title-question" },
          intake_id: intakeId,
          expected_intake_version: next.version,
          question_id: TITLE_CANDIDATE_QUESTION_ID,
          expected_question_version: 0,
          input_digest: next.brief_sha256,
          prompt: titleCandidatePrompt(next.brief),
          kind: "choice" as const,
          choices: titleCandidateChoices(next.brief),
          skip_allowed: true,
        },
        ui,
      );
      expect(question.question_id).toBe(TITLE_CANDIDATE_QUESTION_ID);
      expect(question.version).toBe(1);
      const answer = await f.creative.answerQuestionFromUi(
        {
          meta: { idempotency_key: "k-next-title-answer", correlation_id: "k-next-title-answer" },
          intake_id: intakeId,
          expected_intake_version: next.version,
          question_id: TITLE_CANDIDATE_QUESTION_ID,
          question_version: question.version,
          input_digest: question.input_digest,
          expected_answer_version: 0,
          action: "answer_choice" as const,
          text: null,
          choice_id: question.choices[0]!.choice_id,
          source_message_ref: null,
        },
        ui,
      );
      expect(answer.source).toBe("trusted_ui");

      // The new version has a closure of its own, and a title of its own.
      const nextDigest = canonicalDigest(await closureOf(next.version));
      expect(nextDigest).not.toBe(digest);
      expect(
        (await f.repo.transaction((tx) => readTitleFactFromTx(tx, intakeId, next.version))).title,
      ).toBe(titleCandidateChoices(next.brief)[0]!.label);

      // The old run still binds the old version and the old digest; the new version's
      // title never entered it.
      expect(await runRow()).toEqual(runBefore);
      expect(preparedEvents()).toEqual(eventsBefore);
      expect(canonicalDigest(await closureOf(intakeVersion))).toBe(digest);
      expect(
        (await f.repo.transaction((tx) => readTitleFactFromTx(tx, intakeId, intakeVersion))).title,
      ).toBe(titleCandidateChoices(f.created.brief)[0]!.label);
      expect((await readFile(file)).equals(bytes)).toBe(true);
      expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
    } finally {
      await f.close();
    }
  }, 120000);
});
