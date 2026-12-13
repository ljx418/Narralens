import { describe, expect, it } from "vitest";
import { CreativeService } from "../../../src/host/creative/creative-service.js";
import { creativeInputClosure } from "../../../src/host/creative/creative-closure.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import {
  titleCandidateChoices,
  titleCandidatePrompt,
  TITLE_CANDIDATE_QUESTION_ID,
} from "../../../src/app/observation/title-candidates.js";
import { MemoryProductRepository } from "./support/memory-repository.js";
import {
  BRIEF,
  fixedClock,
  meta,
  OTHER_TRUSTED_CALLER,
  RELAY_CALLER,
  TRUSTED_CALLER,
} from "./support/fixtures.js";

/**
 * The title question on the real Host.
 *
 * The workbench prepares the candidates and records the creator's own title through the
 * question path that already exists. These cases run against the real service and the
 * real repository: they prove that the controlled identity binds, that the answer comes
 * from a trusted workbench session, that the confirmed title joins the creative closure
 * a run binds, and that a stale or foreign request is refused instead of answered.
 */

function newService(): { service: CreativeService; repository: MemoryProductRepository } {
  const repository = new MemoryProductRepository();
  const service = new CreativeService({ repository, now: fixedClock });
  return { service, repository };
}

async function prepared(): Promise<{
  service: CreativeService;
  repository: MemoryProductRepository;
  intakeId: string;
  intakeVersion: number;
  digest: string;
}> {
  const { service, repository } = newService();
  const intake = await service.putIntake(
    { meta: meta("k-intake"), intake_id: null, base_version: 0, brief: BRIEF },
    RELAY_CALLER,
  );
  await service.putQuestion(
    {
      meta: meta("k-title-question"),
      intake_id: intake.intake_id,
      expected_intake_version: intake.version,
      question_id: TITLE_CANDIDATE_QUESTION_ID,
      expected_question_version: 0,
      input_digest: intake.brief_sha256,
      prompt: titleCandidatePrompt(BRIEF),
      kind: "choice",
      choices: titleCandidateChoices(BRIEF),
      skip_allowed: true,
    },
    TRUSTED_CALLER,
  );
  const closure = await repository.transaction((tx) =>
    creativeInputClosure(tx, intake.intake_id, intake.version),
  );
  return {
    service,
    repository,
    intakeId: intake.intake_id,
    intakeVersion: intake.version,
    digest: canonicalDigest(closure),
  };
}

describe("the title question on the Host", () => {
  it("stores the prepared candidates under the controlled identity", async () => {
    const { service, intakeId } = await prepared();
    const intake = await service.readIntake({ intake_id: intakeId }, RELAY_CALLER);
    expect(intake.questions).toHaveLength(1);
    const question = intake.questions[0]!;
    expect(question.question_id).toBe(TITLE_CANDIDATE_QUESTION_ID);
    expect(question.kind).toBe("choice");
    expect(question.choices.length).toBeGreaterThanOrEqual(2);
    expect(question.state).toBe("open");
    expect(question.input_digest).toBe(intake.brief_sha256);
  });

  it("records the creator's own title as a trusted workbench answer", async () => {
    const { service, intakeId, intakeVersion } = await prepared();
    const intake = await service.readIntake({ intake_id: intakeId }, RELAY_CALLER);
    const question = intake.questions[0]!;
    const answer = await service.answerQuestionFromUi(
      {
        meta: meta("k-title-answer"),
        intake_id: intakeId,
        expected_intake_version: intakeVersion,
        question_id: question.question_id,
        question_version: question.version,
        input_digest: question.input_digest,
        expected_answer_version: 0,
        action: "answer_choice",
        text: null,
        choice_id: question.choices[0]!.choice_id,
        source_message_ref: null,
      },
      TRUSTED_CALLER,
    );
    expect(answer.source).toBe("trusted_ui");
    expect(answer.authority).toBe("content_only");
    expect(answer.action).toBe("answer_choice");

    const after = await service.readIntake({ intake_id: intakeId }, RELAY_CALLER);
    expect(after.questions[0]!.state).toBe("answered");
    expect(after.current_answers).toHaveLength(1);
    expect(after.current_answers[0]!.source).toBe("trusted_ui");
  });

  it("binds the confirmed title into the closure a new run reads", async () => {
    const { service, repository, intakeId, intakeVersion, digest } = await prepared();
    const before = await repository.transaction((tx) => creativeInputClosure(tx, intakeId, intakeVersion));
    expect(before.questions).toHaveLength(1);
    expect(before.questions[0]!.question_id).toBe(TITLE_CANDIDATE_QUESTION_ID);
    expect(before.questions[0]!.answer).toBeNull();

    const question = (await service.readIntake({ intake_id: intakeId }, RELAY_CALLER)).questions[0]!;
    await service.answerQuestionFromUi(
      {
        meta: meta("k-title-answer"),
        intake_id: intakeId,
        expected_intake_version: intakeVersion,
        question_id: question.question_id,
        question_version: question.version,
        input_digest: question.input_digest,
        expected_answer_version: 0,
        action: "answer_text",
        text: "我自己写的标题",
        choice_id: null,
        source_message_ref: null,
      },
      TRUSTED_CALLER,
    );

    const after = await repository.transaction((tx) => creativeInputClosure(tx, intakeId, intakeVersion));
    expect(after.questions[0]!.answer).not.toBeNull();
    expect(canonicalDigest(after)).not.toBe(digest);
    // The closure is what a run binds, and reading it does not move it.
    const reread = await repository.transaction((tx) => creativeInputClosure(tx, intakeId, intakeVersion));
    expect(canonicalDigest(reread)).toBe(canonicalDigest(after));
  });

  it("replays the same answer instead of writing a second one", async () => {
    const { service, intakeId, intakeVersion } = await prepared();
    const question = (await service.readIntake({ intake_id: intakeId }, RELAY_CALLER)).questions[0]!;
    const request = {
      meta: meta("k-title-answer"),
      intake_id: intakeId,
      expected_intake_version: intakeVersion,
      question_id: question.question_id,
      question_version: question.version,
      input_digest: question.input_digest,
      expected_answer_version: 0,
      action: "answer_choice" as const,
      text: null,
      choice_id: question.choices[0]!.choice_id,
      source_message_ref: null,
    };
    const first = await service.answerQuestionFromUi(request, TRUSTED_CALLER);
    const second = await service.answerQuestionFromUi(request, TRUSTED_CALLER);
    expect(second.answer_id).toBe(first.answer_id);
    expect(second.version).toBe(first.version);
    const intake = await service.readIntake({ intake_id: intakeId }, RELAY_CALLER);
    expect(intake.current_answers).toHaveLength(1);
  });

  it("refuses an answer that lost the race for the current answer", async () => {
    const { service, intakeId, intakeVersion } = await prepared();
    const question = (await service.readIntake({ intake_id: intakeId }, RELAY_CALLER)).questions[0]!;
    const request = {
      meta: meta("k-title-answer"),
      intake_id: intakeId,
      expected_intake_version: intakeVersion,
      question_id: question.question_id,
      question_version: question.version,
      input_digest: question.input_digest,
      expected_answer_version: 0,
      action: "answer_text" as const,
      text: "第一个标题",
      choice_id: null,
      source_message_ref: null,
    };
    await service.answerQuestionFromUi(request, TRUSTED_CALLER);
    await expect(
      service.answerQuestionFromUi({ ...request, meta: meta("k-title-answer-2") }, TRUSTED_CALLER),
    ).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
  });

  it("gives the title question no second version", async () => {
    const { service, repository, intakeId, intakeVersion } = await prepared();
    const intake = await service.readIntake({ intake_id: intakeId }, RELAY_CALLER);
    const question = intake.questions[0]!;
    // Preparing again on the same brief version is the same question, not a second one.
    const again = await service.putQuestion(
      {
        meta: meta("k-title-question-2"),
        intake_id: intakeId,
        expected_intake_version: intakeVersion,
        question_id: question.question_id,
        expected_question_version: question.version,
        input_digest: intake.brief_sha256,
        prompt: question.prompt,
        kind: "choice",
        choices: question.choices,
        skip_allowed: true,
      },
      TRUSTED_CALLER,
    );
    expect(again.version).toBe(question.version);
    expect(again.question_id).toBe(question.question_id);
    const versions = await repository.transaction((tx) =>
      tx.list("question_version", {
        intake_id: intakeId,
        intake_version: intakeVersion,
        question_id: question.question_id,
      }),
    );
    expect(versions.map((row) => row.question_version)).toEqual([1]);
  });

  it("refuses an answer to a question version that does not exist", async () => {
    const { service, intakeId, intakeVersion } = await prepared();
    const intake = await service.readIntake({ intake_id: intakeId }, RELAY_CALLER);
    const question = intake.questions[0]!;
    await expect(
      service.answerQuestionFromUi(
        {
          meta: meta("k-title-answer"),
          intake_id: intakeId,
          expected_intake_version: intakeVersion,
          question_id: question.question_id,
          question_version: question.version + 98,
          input_digest: question.input_digest,
          expected_answer_version: 0,
          action: "answer_text",
          text: "标题",
          choice_id: null,
          source_message_ref: null,
        },
        TRUSTED_CALLER,
      ),
    ).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
  });

  it("refuses an intake that belongs to another principal", async () => {
    const { service, intakeId, intakeVersion } = await prepared();
    const question = (await service.readIntake({ intake_id: intakeId }, RELAY_CALLER)).questions[0]!;
    await expect(
      service.answerQuestionFromUi(
        {
          meta: meta("k-foreign"),
          intake_id: intakeId,
          expected_intake_version: intakeVersion,
          question_id: question.question_id,
          question_version: question.version,
          input_digest: question.input_digest,
          expected_answer_version: 0,
          action: "answer_text",
          text: "标题",
          choice_id: null,
          source_message_ref: null,
        },
        OTHER_TRUSTED_CALLER,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("keeps the workbench answer on the workbench route only", async () => {
    const { service, intakeId, intakeVersion } = await prepared();
    const question = (await service.readIntake({ intake_id: intakeId }, RELAY_CALLER)).questions[0]!;
    const request = {
      meta: meta("k-title-answer"),
      intake_id: intakeId,
      expected_intake_version: intakeVersion,
      question_id: question.question_id,
      question_version: question.version,
      input_digest: question.input_digest,
      expected_answer_version: 0,
      action: "answer_text" as const,
      text: "标题",
      choice_id: null,
      source_message_ref: null,
    };
    // An ordinary session may not use the workbench answer route.
    await expect(service.answerQuestionFromUi(request, RELAY_CALLER)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    // And a workbench session may not use the ordinary answer route.
    await expect(service.answerQuestion(request, TRUSTED_CALLER)).rejects.toMatchObject({
      code: "ORIGIN_REJECTED",
    });
  });

  it("refuses a choice that is not one of the question's own candidates", async () => {
    const { service, intakeId, intakeVersion } = await prepared();
    const question = (await service.readIntake({ intake_id: intakeId }, RELAY_CALLER)).questions[0]!;
    await expect(
      service.answerQuestionFromUi(
        {
          meta: meta("k-foreign-choice"),
          intake_id: intakeId,
          expected_intake_version: intakeVersion,
          question_id: question.question_id,
          question_version: question.version,
          input_digest: question.input_digest,
          expected_answer_version: 0,
          action: "answer_choice",
          text: null,
          choice_id: "title-99",
          source_message_ref: null,
        },
        TRUSTED_CALLER,
      ),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });
});
