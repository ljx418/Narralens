import { describe, expect, it } from "vitest";
import type { Brief, Question, QuestionAnswer } from "../../../src/contracts/agent-driven-types.js";
import {
  deriveTitleCandidates,
  titleCandidateChoices,
  titleCandidatePrompt,
  TITLE_CANDIDATE_QUESTION_ID,
} from "../../../src/contracts/title-candidate-contract.js";
import { CreativeService } from "../../../src/host/creative/creative-service.js";
import { creativeInputClosure } from "../../../src/host/creative/creative-closure.js";
import { canonicalDigest } from "../../../src/host/creative/digest.js";
import type { ProductTransaction } from "../../../src/host/creative/product-repository.js";
import { MemoryProductRepository } from "./support/memory-repository.js";
import {
  BRIEF,
  meta,
  NOW_EPOCH_SECONDS,
  NOW_ISO,
  OTHER_TRUSTED_CALLER,
  RELAY_CALLER,
  TRUSTED_CALLER,
} from "./support/fixtures.js";

/**
 * The Host's authority over the title.
 *
 * The title is the creator's own statement, so the Host keeps it under rules that no
 * ordinary question has: the workbench writes it, the persisted brief decides its
 * content, one brief version carries one of them, a confirmed brief fixes it, and only
 * the creator's own answer is a title.
 *
 * These cases run against the real service and the real repository. They also cover the
 * two things the change must not break: the ordinary question protocol, and the data
 * that was written before the authority existed.
 */

function newService(now: () => number = () => NOW_EPOCH_SECONDS): {
  service: CreativeService;
  repository: MemoryProductRepository;
} {
  const repository = new MemoryProductRepository();
  const service = new CreativeService({ repository, now });
  return { service, repository };
}

/** A clock that never repeats itself, so two writes can be told apart. */
function monotonicClock(start = NOW_EPOCH_SECONDS): () => number {
  let tick = start;
  return () => ++tick;
}

async function intakeOf(service: CreativeService) {
  return service.putIntake(
    { meta: meta("k-intake"), intake_id: null, base_version: 0, brief: BRIEF },
    RELAY_CALLER,
  );
}

function titlePut(
  intake: { intake_id: string; version: number; brief_sha256: string; brief: Brief },
  key = "k-title-question",
) {
  return {
    meta: meta(key),
    intake_id: intake.intake_id,
    expected_intake_version: intake.version,
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    expected_question_version: 0,
    input_digest: intake.brief_sha256,
    prompt: titleCandidatePrompt(intake.brief),
    kind: "choice" as const,
    choices: titleCandidateChoices(intake.brief),
    skip_allowed: true,
  };
}

function titleAnswerPut(
  intake: { intake_id: string; version: number },
  question: Question,
  answer: { action: "answer_choice"; choice_id: string; text: null } | { action: "answer_text"; text: string; choice_id: null } | { action: "skip"; text: null; choice_id: null },
  key = "k-title-answer",
  expectedAnswerVersion = 0,
) {
  return {
    meta: meta(key),
    intake_id: intake.intake_id,
    expected_intake_version: intake.version,
    question_id: question.question_id,
    question_version: question.version,
    input_digest: question.input_digest,
    expected_answer_version: expectedAnswerVersion,
    action: answer.action,
    text: answer.text,
    choice_id: answer.choice_id,
    source_message_ref: null,
  };
}

function confirmPut(intake: { intake_id: string; version: number; brief_sha256: string }, key = "k-confirm") {
  return {
    meta: meta(key),
    intake_id: intake.intake_id,
    intake_version: intake.version,
    brief_sha256: intake.brief_sha256,
    choice: "confirm_brief" as const,
  };
}

/** Writes the title question the way the workbench wrote it before the Host owned it. */
async function writeOldTitleQuestion(
  repository: MemoryProductRepository,
  intake: { intake_id: string; version: number; brief_sha256: string; brief: Brief },
  choices: { choice_id: string; label: string }[] = titleCandidateChoices(intake.brief),
): Promise<Question> {
  const question: Question = {
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    version: 1,
    intake_id: intake.intake_id,
    intake_version: intake.version,
    input_digest: intake.brief_sha256,
    prompt: titleCandidatePrompt(intake.brief),
    kind: "choice",
    choices,
    skip_allowed: true,
    state: "open",
  };
  await repository.transaction((tx) => {
    tx.put(
      "question_version",
      {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
      },
      {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        input_digest: intake.brief_sha256,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
        kind: "choice",
        skip_allowed: 1,
        question_json: question,
        created_at: NOW_ISO,
      },
    );
    tx.compareAndSet(
      "question_head",
      {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
      },
      0,
      {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        current_question_version: 1,
      },
    );
  });
  return question;
}

/** Writes an answer the way an ordinary session wrote it before the Host owned the title. */
async function writeOldTitleAnswer(
  repository: MemoryProductRepository,
  intake: { intake_id: string; version: number; brief_sha256: string },
  question: Question,
  answer: Partial<QuestionAnswer> & Pick<QuestionAnswer, "action" | "source">,
): Promise<void> {
  const document: QuestionAnswer = {
    answer_id: "answer-old-1",
    version: 1,
    intake_id: intake.intake_id,
    intake_version: intake.version,
    question_id: question.question_id,
    question_version: question.version,
    input_digest: question.input_digest,
    action: answer.action,
    text: answer.text ?? null,
    choice_id: answer.choice_id ?? null,
    source: answer.source,
    source_message_ref: null,
    authority: "content_only",
    state: "current",
    supersedes_answer_id: null,
    recorded_at: NOW_ISO,
  };
  await repository.transaction((tx) => {
    tx.put(
      "answer_version",
      {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        question_id: question.question_id,
        question_version: question.version,
        answer_version: 1,
      },
      {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        question_id: question.question_id,
        question_version: question.version,
        answer_id: document.answer_id,
        answer_version: 1,
        input_digest: question.input_digest,
        principal_id: "human-1",
        channel: answer.source,
        authority: "content_only",
        skipped: answer.action === "skip" ? 1 : 0,
        answer_json: document,
        recorded_at: NOW_ISO,
      },
    );
    tx.compareAndSet(
      "answer_head",
      {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        question_id: question.question_id,
        question_version: question.version,
      },
      0,
      {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        question_id: question.question_id,
        question_version: question.version,
        current_answer_version: 1,
      },
    );
  });
}

/** Writes a confirmation row the way it was written before the title rule existed. */
async function writeOldConfirmation(
  repository: MemoryProductRepository,
  intake: { intake_id: string; version: number; brief_sha256: string },
): Promise<void> {
  await repository.transaction((tx) => {
    tx.put(
      "intake_confirmation",
      { confirmation_id: "confirmation-old-1" },
      {
        confirmation_id: "confirmation-old-1",
        intake_id: intake.intake_id,
        intake_version: intake.version,
        input_digest: intake.brief_sha256,
        principal_id: "human-1",
        channel: "trusted_ui",
        session_ref: "session-trusted-1",
        action: "project.create",
        issued_at: NOW_EPOCH_SECONDS,
        expires_at: NOW_EPOCH_SECONDS + 900,
      },
    );
  });
}

/** The rows the Host keeps for one intake's title question. */
async function titleRows(
  repository: MemoryProductRepository,
  intakeId: string,
  intakeVersion: number,
): Promise<{ questions: number[]; answers: number[] }> {
  return repository.transaction((tx) => {
    const questions = tx
      .list("question_version", {
        intake_id: intakeId,
        intake_version: intakeVersion,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
      })
      .map((row) => row.question_version);
    const answers = tx
      .list("answer_version", {
        intake_id: intakeId,
        intake_version: intakeVersion,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
      })
      .map((row) => row.answer_version);
    return { questions, answers };
  });
}

/** The digest of the closure a run binds. */
async function closureDigest(
  repository: MemoryProductRepository,
  intakeId: string,
  intakeVersion: number,
): Promise<string> {
  return repository.transaction((tx) =>
    canonicalDigest(creativeInputClosure(tx, intakeId, intakeVersion)),
  );
}

describe("the Host's authority over the title", () => {
  it("derives the candidates from the persisted brief", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);

    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);

    expect(question.choices).toEqual(titleCandidateChoices(BRIEF));
    expect(question.prompt).toBe(titleCandidatePrompt(BRIEF));
    expect(question.question_id).toBe(TITLE_CANDIDATE_QUESTION_ID);
    // The stored row is the derivation, not the request.
    const stored = await repository.transaction((tx) =>
      tx.get("question_version", {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
      }),
    );
    expect(stored?.question_json.choices).toEqual(deriveTitleCandidates(BRIEF).map((candidate) => ({
      choice_id: candidate.choice_id,
      label: candidate.label,
    })));
  });

  it("refuses a request that brings its own candidates", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);

    await expect(
      service.putQuestion(
        {
          ...titlePut(intake, "k-own-candidates"),
          prompt: "全网爆款必看",
          choices: [{ choice_id: "title-1", label: "全网爆款必看" }],
        },
        TRUSTED_CALLER,
      ),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });

  it("prepares the same question again on the same brief version", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);

    const first = await service.putQuestion(titlePut(intake, "k-first"), TRUSTED_CALLER);
    const second = await service.putQuestion(titlePut(intake, "k-second"), TRUSTED_CALLER);

    expect(second.question_id).toBe(first.question_id);
    expect(second.version).toBe(first.version);
    const rows = await titleRows(repository, intake.intake_id, intake.version);
    expect(rows.questions).toEqual([1]);
    const read = await service.readIntake({ intake_id: intake.intake_id }, RELAY_CALLER);
    expect(read.questions.filter((entry) => entry.question_id === TITLE_CANDIDATE_QUESTION_ID)).toHaveLength(1);
  });

  it("refuses an ordinary session that writes the title question", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);

    await expect(service.putQuestion(titlePut(intake), RELAY_CALLER)).rejects.toMatchObject({
      code: "ORIGIN_REJECTED",
    });
  });

  it("refuses an ordinary session that answers the title question", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);

    await expect(
      service.answerQuestion(
        titleAnswerPut(intake, question, {
          action: "answer_text",
          text: "代理写的标题",
          choice_id: null,
        }),
        RELAY_CALLER,
      ),
    ).rejects.toMatchObject({ code: "ORIGIN_REJECTED" });
  });

  it("fixes the title once the brief is confirmed", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);
    const choice = question.choices[0]!;
    await service.answerQuestionFromUi(
      titleAnswerPut(intake, question, { action: "answer_choice", choice_id: choice.choice_id, text: null }),
      TRUSTED_CALLER,
    );
    await service.confirmIntake(confirmPut(intake), TRUSTED_CALLER);

    // A second title and a second preparation are both refused, and the confirmed
    // title is still the one the creator chose.
    await expect(
      service.answerQuestionFromUi(
        titleAnswerPut(intake, question, { action: "answer_text", text: "另一个标题", choice_id: null }, "k-second-answer"),
        TRUSTED_CALLER,
      ),
    ).rejects.toMatchObject({ code: "TARGET_LOCKED" });
    await expect(
      service.putQuestion(titlePut(intake, "k-second-prepare"), TRUSTED_CALLER),
    ).rejects.toMatchObject({ code: "TARGET_LOCKED" });

    const fact = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(fact.state).toBe("confirmed");
    expect(fact.title).toBe(choice.label);
  });

  it("leaves the ordinary question protocol alone after the confirmation", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);
    await service.confirmIntake(confirmPut(intake), TRUSTED_CALLER);

    const question = await service.putQuestion(
      {
        meta: meta("k-ordinary-question"),
        intake_id: intake.intake_id,
        expected_intake_version: intake.version,
        question_id: null,
        expected_question_version: 0,
        input_digest: intake.brief_sha256,
        prompt: "还有别的想问的吗？",
        kind: "text",
        choices: [],
        skip_allowed: true,
      },
      RELAY_CALLER,
    );
    expect(question.question_id).not.toBe(TITLE_CANDIDATE_QUESTION_ID);

    const answer = await service.answerQuestion(
      {
        meta: meta("k-ordinary-answer"),
        intake_id: intake.intake_id,
        expected_intake_version: intake.version,
        question_id: question.question_id,
        question_version: question.version,
        input_digest: question.input_digest,
        expected_answer_version: 0,
        action: "answer_text",
        text: "没有了",
        choice_id: null,
        source_message_ref: null,
      },
      RELAY_CALLER,
    );
    expect(answer.source).toBe("driver_relay");
  });

  it("never lets a title answer land after a confirmation", async () => {
    const { service, repository } = newService(monotonicClock());
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);
    // The title is settled before the race: the confirmation has nothing to wait for,
    // so this race is about the second statement and not about the open question.
    await service.answerQuestionFromUi(
      titleAnswerPut(
        intake,
        question,
        { action: "answer_choice", choice_id: question.choices[0]!.choice_id, text: null },
        "k-first-answer",
      ),
      TRUSTED_CALLER,
    );

    const answerPromise = service.answerQuestionFromUi(
      titleAnswerPut(intake, question, { action: "answer_text", text: "竞态标题", choice_id: null }, "k-race-answer", 1),
      TRUSTED_CALLER,
    );
    const confirmPromise = service.confirmIntake(confirmPut(intake), TRUSTED_CALLER);
    const [answerResult, confirmResult] = await Promise.allSettled([answerPromise, confirmPromise]);

    expect(confirmResult.status).toBe("fulfilled");
    if (answerResult.status === "fulfilled") {
      // The answer was written, so it has to be older than the confirmation: the freeze
      // check and the write are one step, and a confirmation cannot slip in between.
      const confirmation = await repository.transaction((tx) =>
        tx.list("intake_confirmation", { intake_id: intake.intake_id })[0]!,
      );
      expect(Date.parse(answerResult.value.recorded_at)).toBeLessThan(confirmation.issued_at * 1000);
    } else {
      // Or the answer was refused, because the confirmation was already there.
      expect((answerResult.reason as { code?: string }).code).toBe("TARGET_LOCKED");
    }
  });

  it("does not confirm a brief version whose title question is still open", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);

    // The title is optional, but a title that was prepared and not answered is not: the
    // confirmation would freeze the version with the title still open, and a frozen
    // version can never be answered afterwards.
    await expect(
      service.confirmIntake(confirmPut(intake), TRUSTED_CALLER),
    ).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });

    // Nothing was written: no confirmation row, and the version was not frozen.
    expect(
      await repository.transaction((tx) => tx.list("intake_confirmation", { intake_id: intake.intake_id })),
    ).toHaveLength(0);

    // The creator can still answer the title, and the confirmation goes through then.
    await service.answerQuestionFromUi(
      titleAnswerPut(intake, question, { action: "skip", text: null, choice_id: null }),
      TRUSTED_CALLER,
    );
    const decision = await service.confirmIntake(confirmPut(intake), TRUSTED_CALLER);
    expect(decision.choice).toBe("confirm_brief");
    expect(decision.intake_version).toBe(intake.version);
  });

  it("confirms a brief version whose title the creator skipped", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);
    await service.answerQuestionFromUi(
      titleAnswerPut(intake, question, { action: "skip", text: null, choice_id: null }),
      TRUSTED_CALLER,
    );

    // Skipping is the creator's own decision, so the confirmation waits for nothing.
    const decision = await service.confirmIntake(confirmPut(intake), TRUSTED_CALLER);
    expect(decision.choice).toBe("confirm_brief");
    const fact = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(fact.state).toBe("skipped");
  });

  it("leaves an open ordinary question out of the confirmation", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);
    // The ordinary question protocol is not the title's protocol: an ordinary question
    // that nobody answered does not hold the confirmation back. Only the protected
    // title does, and only while it was prepared and not settled.
    await service.putQuestion(
      {
        meta: meta("k-ordinary-open"),
        intake_id: intake.intake_id,
        expected_intake_version: intake.version,
        question_id: null,
        expected_question_version: 0,
        input_digest: intake.brief_sha256,
        prompt: "还有别的想问的吗？",
        kind: "text",
        choices: [],
        skip_allowed: true,
      },
      RELAY_CALLER,
    );

    const decision = await service.confirmIntake(confirmPut(intake), TRUSTED_CALLER);
    expect(decision.choice).toBe("confirm_brief");
  });

  it("replays one confirmation with one key and one row", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);

    const first = await service.confirmIntake(confirmPut(intake, "k-confirm-replay"), TRUSTED_CALLER);
    const replay = await service.confirmIntake(confirmPut(intake, "k-confirm-replay"), TRUSTED_CALLER);
    expect(replay.decision_id).toBe(first.decision_id);
    expect(replay.issued_at).toBe(first.issued_at);
    expect(
      await repository.transaction((tx) => tx.list("intake_confirmation", { intake_id: intake.intake_id })),
    ).toHaveLength(1);
  });

  it("keeps a confirmation that was written while the title was open", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);
    // A confirmation from before the rule: the record is kept as it is, and the title
    // was never settled. The version is frozen, so the only way to a title is a new
    // brief version - the old record is not rewritten and not answered behind its back.
    await writeOldConfirmation(repository, intake);

    const read = await service.readIntake({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(read.confirmed).toBe(true);
    expect(read.questions.find((entry) => entry.question_id === TITLE_CANDIDATE_QUESTION_ID)?.state).toBe("open");
    const fact = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
    await expect(
      service.answerQuestionFromUi(
        titleAnswerPut(intake, question, { action: "answer_text", text: "迟到的标题", choice_id: null }),
        TRUSTED_CALLER,
      ),
    ).rejects.toMatchObject({ code: "TARGET_LOCKED" });
    expect(
      await repository.transaction((tx) => tx.list("intake_confirmation", { intake_id: intake.intake_id })),
    ).toHaveLength(1);
  });

  it("reads the creator's own title out of the workbench", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);
    const choice = question.choices[0]!;

    const pending = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(pending.state).toBe("pending");
    expect(pending.title).toBeNull();

    await service.answerQuestionFromUi(
      titleAnswerPut(intake, question, { action: "answer_choice", choice_id: choice.choice_id, text: null }),
      TRUSTED_CALLER,
    );
    const chosen = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(chosen.state).toBe("confirmed");
    expect(chosen.title).toBe(choice.label);
    expect(chosen.source).toBe("creator_choice");
    expect(chosen.question_version).toBe(question.version);
    expect(chosen.answer_version).toBe(1);

    await service.answerQuestionFromUi(
      titleAnswerPut(
        intake,
        question,
        { action: "answer_text", text: "我自己写的标题", choice_id: null },
        "k-written",
        1,
      ),
      TRUSTED_CALLER,
    );
    const written = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(written.state).toBe("confirmed");
    expect(written.title).toBe("我自己写的标题");
    expect(written.source).toBe("creator_text");
    expect(written.answer_version).toBe(2);
  });

  it("reads a skipped title as skipped and not as a title", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);

    await service.answerQuestionFromUi(
      titleAnswerPut(intake, question, { action: "skip", text: null, choice_id: null }),
      TRUSTED_CALLER,
    );
    const fact = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(fact.state).toBe("skipped");
    expect(fact.title).toBeNull();
  });

  it("refuses a title that is too long and a choice the question does not have", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);

    await expect(
      service.answerQuestionFromUi(
        titleAnswerPut(intake, question, { action: "answer_text", text: "标".repeat(61), choice_id: null }),
        TRUSTED_CALLER,
      ),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(
      service.answerQuestionFromUi(
        titleAnswerPut(intake, question, { action: "answer_choice", choice_id: "title-99", text: null }, "k-foreign-choice"),
        TRUSTED_CALLER,
      ),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });

  it("reads the title only from a trusted workbench session", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);
    await service.putQuestion(titlePut(intake), TRUSTED_CALLER);

    await expect(
      service.readTitleFact({ intake_id: intake.intake_id }, RELAY_CALLER),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      service.readTitleFact({ intake_id: intake.intake_id }, OTHER_TRUSTED_CALLER),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("reads the data that was written before the Host owned the title", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);

    // An intake that never had a title question reads as pending.
    const without = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(without.state).toBe("pending");
    expect(without.question_version).toBeNull();

    // A title question the workbench wrote before the Host owned it still reads back -
    // it was this brief's own question, so it is this brief's title question.
    const question = await writeOldTitleQuestion(repository, intake);
    await service.answerQuestionFromUi(
      titleAnswerPut(intake, question, {
        action: "answer_choice",
        choice_id: question.choices[0]!.choice_id,
        text: null,
      }),
      TRUSTED_CALLER,
    );
    const fact = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(fact.state).toBe("confirmed");
    expect(fact.title).toBe(question.choices[0]!.label);
  });

  it("does not read a legacy question's own labels as a title", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);

    // A question that carries the title identity but somebody else's labels is not this
    // brief's title question, so it may not answer for the title.
    const oldChoices = [{ choice_id: "title-1", label: "旧候选标题" }];
    const question = await writeOldTitleQuestion(repository, intake, oldChoices);
    await expect(
      service.answerQuestionFromUi(
        titleAnswerPut(intake, question, { action: "answer_choice", choice_id: "title-1", text: null }),
        TRUSTED_CALLER,
      ),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });

    // And an answer that was stored against it is not a title either.
    await writeOldTitleAnswer(repository, intake, question, {
      action: "answer_choice",
      source: "trusted_ui",
      choice_id: "title-1",
    });
    const fact = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("appends the canonical candidates when a legacy question is not this brief's own", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);

    const oldChoices = [{ choice_id: "title-1", label: "旧候选标题" }];
    const legacy = await writeOldTitleQuestion(repository, intake, oldChoices);
    await writeOldTitleAnswer(repository, intake, legacy, {
      action: "answer_choice",
      source: "trusted_ui",
      choice_id: "title-1",
    });
    const before = await closureDigest(repository, intake.intake_id, intake.version);

    // The brief version is still writable, so the canonical candidates are appended
    // through the ordinary question version path.
    const prepared = await service.putQuestion(titlePut(intake, "k-append"), TRUSTED_CALLER);
    expect(prepared.version).toBe(2);
    expect(prepared.choices).toEqual(titleCandidateChoices(intake.brief));
    const rows = await titleRows(repository, intake.intake_id, intake.version);
    expect(rows.questions).toEqual([1, 2]);
    // The old answer is not inherited: it belongs to the old question version.
    expect(rows.answers).toEqual([1]);
    // The append moves the closure of a brief version that carries no run.
    expect(await closureDigest(repository, intake.intake_id, intake.version)).not.toBe(before);

    // The old answer is not a title, and the new question is.
    const pending = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(pending.state).toBe("pending");
    expect(pending.question_version).toBe(2);
    await service.answerQuestionFromUi(
      titleAnswerPut(intake, prepared, {
        action: "answer_choice",
        choice_id: prepared.choices[0]!.choice_id,
        text: null,
      }),
      TRUSTED_CALLER,
    );
    const confirmed = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(confirmed.state).toBe("confirmed");
    expect(confirmed.title).toBe(prepared.choices[0]!.label);
    expect(confirmed.question_version).toBe(2);
  });

  it("prepares the title of a new brief version after an earlier one was confirmed", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);
    await service.answerQuestionFromUi(
      titleAnswerPut(intake, question, {
        action: "answer_choice",
        choice_id: question.choices[0]!.choice_id,
        text: null,
      }),
      TRUSTED_CALLER,
    );
    await service.confirmIntake(confirmPut(intake), TRUSTED_CALLER);
    const firstDigest = await closureDigest(repository, intake.intake_id, intake.version);

    // A later brief version is not frozen by an earlier confirmation.
    const updated = await service.putIntake(
      {
        meta: meta("k-intake-2"),
        intake_id: intake.intake_id,
        base_version: intake.version,
        brief: { ...BRIEF, topic: "海边的灯塔" },
      },
      RELAY_CALLER,
    );
    expect(updated.version).toBe(intake.version + 1);
    const prepared = await service.putQuestion(titlePut(updated, "k-title-v2"), TRUSTED_CALLER);
    expect(prepared.version).toBe(1);
    expect(prepared.choices).toEqual(titleCandidateChoices(updated.brief));

    // The confirmed version is untouched.
    const rows = await titleRows(repository, intake.intake_id, intake.version);
    expect(rows.questions).toEqual([1]);
    expect(rows.answers).toEqual([1]);
    expect(await closureDigest(repository, intake.intake_id, intake.version)).toBe(firstDigest);
  });

  it("does not change a confirmed version when a title write is refused", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);
    await service.answerQuestionFromUi(
      titleAnswerPut(intake, question, {
        action: "answer_choice",
        choice_id: question.choices[0]!.choice_id,
        text: null,
      }),
      TRUSTED_CALLER,
    );
    await service.confirmIntake(confirmPut(intake), TRUSTED_CALLER);
    const before = await titleRows(repository, intake.intake_id, intake.version);
    const digest = await closureDigest(repository, intake.intake_id, intake.version);

    await expect(
      service.putQuestion(titlePut(intake, "k-refused-prepare"), TRUSTED_CALLER),
    ).rejects.toMatchObject({ code: "TARGET_LOCKED" });
    await expect(
      service.answerQuestionFromUi(
        titleAnswerPut(intake, question, { action: "answer_text", text: "另一个标题", choice_id: null }, "k-refused-answer"),
        TRUSTED_CALLER,
      ),
    ).rejects.toMatchObject({ code: "TARGET_LOCKED" });

    // Nothing moved: the records, the answers and the closure a run binds.
    expect(await titleRows(repository, intake.intake_id, intake.version)).toEqual(before);
    expect(await closureDigest(repository, intake.intake_id, intake.version)).toBe(digest);
    const fact = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(fact.state).toBe("confirmed");
    expect(fact.title).toBe(question.choices[0]!.label);
  });

  it("refuses an ordinary session that replays the workbench title write", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);
    const request = titlePut(intake, "k-shared-key");

    const first = await service.putQuestion(request, TRUSTED_CALLER);
    // The workbench may replay its own write.
    const replay = await service.putQuestion(request, TRUSTED_CALLER);
    expect(replay.version).toBe(first.version);

    // An ordinary session may not: the source is checked before the replay, so the
    // replay never hands the workbench's write to an ordinary session.
    await expect(service.putQuestion(request, RELAY_CALLER)).rejects.toMatchObject({
      code: "ORIGIN_REJECTED",
    });
    const rows = await titleRows(repository, intake.intake_id, intake.version);
    expect(rows.questions).toEqual([1]);
  });

  it("refuses an ordinary session that replays the workbench title answer", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);
    const question = await service.putQuestion(titlePut(intake), TRUSTED_CALLER);
    const request = titleAnswerPut(intake, question, {
      action: "answer_choice",
      choice_id: question.choices[0]!.choice_id,
      text: null,
    }, "k-shared-answer");

    const first = await service.answerQuestionFromUi(request, TRUSTED_CALLER);
    const replay = await service.answerQuestionFromUi(request, TRUSTED_CALLER);
    expect(replay.answer_id).toBe(first.answer_id);

    await expect(service.answerQuestion(request, RELAY_CALLER)).rejects.toMatchObject({
      code: "ORIGIN_REJECTED",
    });
    const rows = await titleRows(repository, intake.intake_id, intake.version);
    expect(rows.answers).toEqual([1]);
  });

  it("leaves an ordinary question's replay alone", async () => {
    const { service } = newService();
    const intake = await intakeOf(service);
    const request = {
      meta: meta("k-ordinary-replay"),
      intake_id: intake.intake_id,
      expected_intake_version: intake.version,
      question_id: null,
      expected_question_version: 0,
      input_digest: intake.brief_sha256,
      prompt: "还有别的想问的吗？",
      kind: "text" as const,
      choices: [],
      skip_allowed: true,
    };

    const first = await service.putQuestion(request, RELAY_CALLER);
    const replay = await service.putQuestion(request, RELAY_CALLER);
    expect(replay.question_id).toBe(first.question_id);
    expect(replay.version).toBe(first.version);
  });

  it("does not read an answer of another session as a title", async () => {
    const { service, repository } = newService();
    const intake = await intakeOf(service);
    const question = await writeOldTitleQuestion(repository, intake);
    await writeOldTitleAnswer(repository, intake, question, {
      action: "answer_choice",
      source: "driver_relay",
      choice_id: "title-1",
    });

    const fact = await service.readTitleFact({ intake_id: intake.intake_id }, TRUSTED_CALLER);
    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
    expect(fact.answer_version).toBe(1);
  });
});
