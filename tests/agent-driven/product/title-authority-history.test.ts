import { describe, expect, it } from "vitest";
import type { Brief, Question, QuestionAnswer } from "../../../src/contracts/agent-driven-types.js";
import {
  TITLE_CANDIDATE_QUESTION_ID,
  titleCandidateChoices,
  titleCandidatePrompt,
} from "../../../src/contracts/title-candidate-contract.js";
import { CreativeService } from "../../../src/host/creative/creative-service.js";
import { readTitleFactAtVersions } from "../../../src/host/creative/title-authority.js";
import { MemoryProductRepository } from "./support/memory-repository.js";
import { BRIEF, meta, NOW_EPOCH_SECONDS, NOW_ISO, RELAY_CALLER } from "./support/fixtures.js";

/**
 * The historical title rows.
 *
 * A run that was prepared against a closure names the exact question and answer
 * versions of that closure, and a delivery made from that run has to be described by
 * those rows — not by the rows the intake happens to point at now. This is the read
 * that does it: the versions come from the caller, and no head is consulted.
 *
 * The read is strict about the rows themselves, because the closure digest only proves
 * *which versions* were bound — not what those rows say. So the question document has to
 * name the brief it belongs to, the answer row has to be the creator's own workbench
 * row, and the answer document has to name the question version it answers. Each of
 * those is checked here with a positive case and with a negative one, because a check
 * that is never seen failing is not known to be a check.
 */

type AnswerChannel = "agent_conversation" | "driver_relay" | "trusted_ui";

interface RowOptions {
  /** Overrides of the question document that the row carries. */
  readonly questionDocument?: Partial<Question>;
  /** The digest the question ROW carries, when it is not the brief's own. */
  readonly questionRowDigest?: string;
  /** Overrides of the answer document that the row carries. */
  readonly answerDocument?: Partial<QuestionAnswer>;
  /** The owner of the answer ROW. */
  readonly answerRowOwner?: string;
  /** The channel of the answer ROW. */
  readonly answerRowChannel?: AnswerChannel;
  /** The digest the answer ROW carries. */
  readonly answerRowDigest?: string;
  /** The answer id the answer ROW carries. */
  readonly answerRowId?: string;
  /** The skipped flag of the answer ROW. */
  readonly answerRowSkipped?: 0 | 1;
  /** The answer version to write. */
  readonly answerVersion?: number;
  /** Whether the answer head is moved to the written version. */
  readonly moveAnswerHead?: boolean;
  /** Whether the question rows are written. False when they are already there. */
  readonly writeQuestion?: boolean;
}

/** The answer id the row carries unless the case changes it. */
const ROW_ANSWER_ID = "answer-history-1";

async function newIntake(): Promise<{
  repository: MemoryProductRepository;
  intake: { intake_id: string; version: number; brief_sha256: string; brief: Brief };
}> {
  const repository = new MemoryProductRepository();
  const service = new CreativeService({ repository, now: () => NOW_EPOCH_SECONDS });
  const intake = await service.putIntake(
    { meta: meta("k-intake"), intake_id: null, base_version: 0, brief: BRIEF },
    RELAY_CALLER,
  );
  return { repository, intake };
}

/** Writes the title question and its answer as rows, with whatever the case needs. */
async function writeTitleRows(
  repository: MemoryProductRepository,
  intake: { intake_id: string; version: number; brief_sha256: string; brief: Brief },
  options: RowOptions = {},
): Promise<{ question: Question; answer: QuestionAnswer }> {
  const choices = titleCandidateChoices(intake.brief);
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
    ...options.questionDocument,
  };
  const answerVersion = options.answerVersion ?? 1;
  const answer: QuestionAnswer = {
    answer_id: ROW_ANSWER_ID,
    version: answerVersion,
    intake_id: intake.intake_id,
    intake_version: intake.version,
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    question_version: 1,
    input_digest: intake.brief_sha256,
    action: "answer_choice",
    text: null,
    choice_id: choices[0]!.choice_id,
    source: "trusted_ui",
    source_message_ref: null,
    authority: "content_only",
    state: "current",
    supersedes_answer_id: null,
    recorded_at: NOW_ISO,
    ...options.answerDocument,
  };
  await repository.transaction((tx) => {
    if (options.writeQuestion !== false) {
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
          input_digest: options.questionRowDigest ?? intake.brief_sha256,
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
    }
    tx.put(
      "answer_version",
      {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
        answer_version: answerVersion,
      },
      {
        intake_id: intake.intake_id,
        intake_version: intake.version,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: 1,
        answer_id: options.answerRowId ?? ROW_ANSWER_ID,
        answer_version: answerVersion,
        input_digest:
          options.answerRowDigest ?? options.questionRowDigest ?? intake.brief_sha256,
        principal_id: options.answerRowOwner ?? "human-1",
        channel: options.answerRowChannel ?? "trusted_ui",
        authority: "content_only",
        skipped: options.answerRowSkipped ?? (answer.action === "skip" ? 1 : 0),
        answer_json: answer,
        recorded_at: NOW_ISO,
      },
    );
    if (options.moveAnswerHead !== false) {
      tx.compareAndSet(
        "answer_head",
        {
          intake_id: intake.intake_id,
          intake_version: intake.version,
          question_id: TITLE_CANDIDATE_QUESTION_ID,
          question_version: 1,
        },
        answerVersion - 1,
        {
          intake_id: intake.intake_id,
          intake_version: intake.version,
          question_id: TITLE_CANDIDATE_QUESTION_ID,
          question_version: 1,
          current_answer_version: answerVersion,
        },
      );
    }
  });
  return { question, answer };
}

/** Reads the title fact at the exact versions a closure would name. */
async function readAt(
  repository: MemoryProductRepository,
  intake: { intake_id: string; version: number },
  questionVersion: number,
  answerVersion: number,
) {
  return repository.transaction((tx) =>
    readTitleFactAtVersions(tx, intake.intake_id, intake.version, questionVersion, answerVersion),
  );
}

describe("the title rows of a historical closure", () => {
  it("reads the creator's own chosen title at the exact versions", async () => {
    const { repository, intake } = await newIntake();
    const { question, answer } = await writeTitleRows(repository, intake);

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("confirmed");
    expect(fact.source).toBe("creator_choice");
    expect(fact.title).toBe(question.choices[0]!.label);
    expect(fact.question_version).toBe(1);
    expect(fact.answer_version).toBe(answer.version);
  });

  it("reads the creator's own written title at the exact versions", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, {
      answerDocument: {
        action: "answer_text",
        text: "我自己写的标题",
        choice_id: null,
      },
    });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("confirmed");
    expect(fact.source).toBe("creator_text");
    expect(fact.title).toBe("我自己写的标题");
  });

  it("reads a skipped title as skipped and not as a title", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, {
      answerDocument: { action: "skip", text: null, choice_id: null },
    });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("skipped");
    expect(fact.title).toBeNull();
    expect(fact.source).toBeNull();
  });

  it("reads the version it is given and not the version the head carries", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake);
    // A second answer moves the head. The old answer is still there, and the old run is
    // bound to it.
    await writeTitleRows(repository, intake, {
      answerVersion: 2,
      answerDocument: { answer_id: "answer-history-2", version: 2 },
      answerRowId: "answer-history-2",
      writeQuestion: false,
    });

    const old = await readAt(repository, intake, 1, 1);
    const current = await readAt(repository, intake, 1, 2);

    expect(old.state).toBe("confirmed");
    expect(current.state).toBe("confirmed");
    expect(old.answer_version).toBe(1);
    expect(current.answer_version).toBe(2);
  });

  it("refuses a question document that does not name the brief it belongs to", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, {
      questionDocument: { input_digest: "b".repeat(64) },
    });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses a question row that does not name the brief it belongs to", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, { questionRowDigest: "c".repeat(64) });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses a question document that carries another question's identity", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, {
      questionDocument: { question_id: "question-other" },
    });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses a question document the contract does not describe", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, {
      questionDocument: { kind: "nonsense" } as unknown as Partial<Question>,
    });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses an answer row that belongs to another principal", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, { answerRowOwner: "human-2" });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses an answer row that did not come from the trusted workbench", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, { answerRowChannel: "driver_relay" });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses an answer document that does not come from the trusted workbench", async () => {
    const { repository, intake } = await newIntake();
    // The row claims the trusted workbench; the document inside it says otherwise.
    await writeTitleRows(repository, intake, {
      answerDocument: { source: "driver_relay" },
    });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses an answer document that names another question version", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, {
      answerDocument: { question_version: 2 },
    });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses an answer document that names another answer", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, {
      answerDocument: { answer_id: "answer-other" },
    });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses an answer document that names another brief version", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, {
      answerDocument: { intake_version: intake.version + 1 },
    });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses an answer document the contract does not describe", async () => {
    const { repository, intake } = await newIntake();
    await writeTitleRows(repository, intake, {
      answerDocument: { action: "answer_nonsense" } as unknown as Partial<QuestionAnswer>,
    });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });

  it("refuses a row whose skipped flag contradicts the action", async () => {
    const { repository, intake } = await newIntake();
    // The row says the question was skipped, the document says it was answered.
    await writeTitleRows(repository, intake, { answerRowSkipped: 1 });

    const fact = await readAt(repository, intake, 1, 1);

    expect(fact.state).toBe("pending");
    expect(fact.title).toBeNull();
  });
});
