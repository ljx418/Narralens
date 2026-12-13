import { describe, expect, it } from "vitest";
import type { Intake, Question, QuestionAnswer } from "../../../src/contracts/agent-driven-types.js";
import {
  deriveTitleCandidates,
  readTitleConfirmation,
  titleAnswerOf,
  titleCandidateChoices,
  titleCandidatePrompt,
  titleQuestionConforms,
  titleQuestionOf,
  TITLE_CANDIDATE_QUESTION_ID,
} from "../../../src/app/observation/title-candidates.js";
import { answerTitleCandidate, prepareTitleCandidates } from "../../../src/app/intake-client.js";
import { BRIEF, meta } from "./support/fixtures.js";

/**
 * The title candidates of a brief, and the two routes the workbench uses.
 *
 * These cases are about the derivation and the request shape. They do not prove that a
 * Host stored the question - the Host side of the same path is in
 * `title-question-host.test.ts`.
 */

const DIGEST = "a".repeat(64);
const TONE_WORDS = ["讲解", "纪实", "教程"];

/** The pieces a candidate label is made of, without the connectives this module adds. */
function piecesOf(label: string): string[] {
  return label
    .split(/[·｜]/u)
    .map((piece) => piece.replace(/^面向/u, ""))
    .map((piece) => piece.trim())
    .filter(Boolean);
}

function titleQuestion(overrides: Partial<Question> = {}): Question {
  return {
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    version: 1,
    intake_id: "intake-1",
    intake_version: 1,
    input_digest: DIGEST,
    prompt: titleCandidatePrompt(BRIEF),
    kind: "choice",
    choices: titleCandidateChoices(BRIEF),
    skip_allowed: true,
    state: "open",
    ...overrides,
  };
}

function titleAnswer(overrides: Partial<QuestionAnswer> = {}): QuestionAnswer {
  return {
    answer_id: "answer-1",
    version: 1,
    intake_id: "intake-1",
    intake_version: 1,
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    question_version: 1,
    input_digest: DIGEST,
    action: "answer_choice",
    text: null,
    choice_id: "title-1",
    source: "trusted_ui",
    source_message_ref: null,
    authority: "content_only",
    state: "current",
    supersedes_answer_id: null,
    recorded_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function intakeWith(overrides: Partial<Intake> = {}): Intake {
  return {
    intake_id: "intake-1",
    version: 1,
    brief: BRIEF,
    brief_sha256: DIGEST,
    confirmed: false,
    next_actions: ["confirm_brief"],
    questions: [],
    current_answers: [],
    ...overrides,
  };
}

function fakeFetch(ok: boolean, body: unknown): {
  calls: { url: string; init: RequestInit }[];
  fetcher: typeof fetch;
} {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return { ok, json: async () => body } as unknown as Response;
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}

describe("the title candidates of a brief", () => {
  it("derives at least two candidates out of this brief and nothing else", () => {
    const candidates = deriveTitleCandidates(BRIEF);
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    for (const candidate of candidates) {
      for (const piece of piecesOf(candidate.label)) {
        const fromTheBrief = [BRIEF.topic, BRIEF.concept_summary, BRIEF.audience].some(
          (source) => source.includes(piece) || piece.includes(source),
        );
        expect(fromTheBrief || TONE_WORDS.includes(piece)).toBe(true);
      }
    }
  });

  it("derives the same candidates for the same brief and different ones for another", () => {
    expect(deriveTitleCandidates(BRIEF)).toEqual(deriveTitleCandidates(BRIEF));
    const other = deriveTitleCandidates({ ...BRIEF, topic: "海边的灯塔" });
    expect(other[0]!.label).toBe("海边的灯塔");
    expect(other.map((candidate) => candidate.label)).not.toEqual(
      deriveTitleCandidates(BRIEF).map((candidate) => candidate.label),
    );
  });

  it("keeps two candidates even when the brief has no summary of its own", () => {
    const candidates = deriveTitleCandidates({ ...BRIEF, concept_summary: "" });
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    expect(new Set(candidates.map((candidate) => candidate.choice_id)).size).toBe(candidates.length);
  });

  it("names this project in the prompt and in the choices", () => {
    expect(titleCandidatePrompt(BRIEF)).toContain(BRIEF.topic);
    expect(titleCandidateChoices(BRIEF)).toEqual(
      deriveTitleCandidates(BRIEF).map((candidate) => ({
        choice_id: candidate.choice_id,
        label: candidate.label,
      })),
    );
  });
});

describe("the confirmed title the workbench may show", () => {
  it("reads pending while there is no question and no answer", () => {
    const confirmation = readTitleConfirmation(intakeWith());
    expect(confirmation.state).toBe("pending");
    expect(confirmation.title).toBeNull();
    expect(titleQuestionOf(intakeWith())).toBeNull();
  });

  it("reads pending while the question is still open", () => {
    const intake = intakeWith({ questions: [titleQuestion()] });
    expect(readTitleConfirmation(intake).state).toBe("pending");
    expect(titleAnswerOf(intake)).toBeNull();
  });

  it("reads the creator's own choice as the confirmed title", () => {
    const choice = titleCandidateChoices(BRIEF)[0]!;
    const intake = intakeWith({
      questions: [titleQuestion({ state: "answered" })],
      current_answers: [titleAnswer({ choice_id: choice.choice_id })],
    });
    const confirmation = readTitleConfirmation(intake);
    expect(confirmation.state).toBe("confirmed");
    expect(confirmation.title).toBe(choice.label);
    expect(confirmation.source).toBe("creator_choice");
    expect(confirmation.answer_id).toBe("answer-1");
  });

  it("reads the creator's own text as the confirmed title", () => {
    const intake = intakeWith({
      questions: [titleQuestion({ state: "answered" })],
      current_answers: [titleAnswer({ action: "answer_text", text: "我自己写的标题", choice_id: null })],
    });
    const confirmation = readTitleConfirmation(intake);
    expect(confirmation.state).toBe("confirmed");
    expect(confirmation.title).toBe("我自己写的标题");
    expect(confirmation.source).toBe("creator_text");
  });

  it("reads pending for a skipped title and for an answer of another session", () => {
    const skipped = intakeWith({
      questions: [titleQuestion({ state: "skipped" })],
      current_answers: [titleAnswer({ action: "skip", text: null, choice_id: null })],
    });
    expect(readTitleConfirmation(skipped)).toMatchObject({ state: "pending", skipped: true });

    const elsewhere = intakeWith({
      questions: [titleQuestion({ state: "answered" })],
      current_answers: [titleAnswer({ source: "agent_conversation" })],
    });
    expect(readTitleConfirmation(elsewhere).state).toBe("pending");
  });

  it("reads pending when the answer names a choice the question does not have", () => {
    const intake = intakeWith({
      questions: [titleQuestion({ state: "answered" })],
      current_answers: [titleAnswer({ choice_id: "title-99" })],
    });
    expect(readTitleConfirmation(intake).state).toBe("pending");
  });

  it("reads pending when the answer belongs to an older question version", () => {
    const intake = intakeWith({
      questions: [titleQuestion({ version: 2, state: "answered" })],
      current_answers: [titleAnswer({ question_version: 1 })],
    });
    expect(readTitleConfirmation(intake).state).toBe("pending");
  });

  it("reads pending for a legacy question that carries somebody else's labels", () => {
    const intake = intakeWith({
      questions: [
        titleQuestion({
          state: "answered",
          choices: [{ choice_id: "title-1", label: "旧候选标题" }],
        }),
      ],
      current_answers: [titleAnswer({ choice_id: "title-1" })],
    });
    expect(readTitleConfirmation(intake).state).toBe("pending");
  });
});

describe("which question is this brief's own title question", () => {
  it("knows the title question of this brief from a question that only borrows the identity", () => {
    expect(titleQuestionConforms(titleQuestion(), BRIEF)).toBe(true);
    expect(
      titleQuestionConforms(
        titleQuestion({ choices: [{ choice_id: "title-1", label: "旧候选标题" }] }),
        BRIEF,
      ),
    ).toBe(false);
    expect(titleQuestionConforms(titleQuestion({ question_id: "other-question" }), BRIEF)).toBe(false);
    expect(titleQuestionConforms(titleQuestion({ prompt: "全网爆款必看" }), BRIEF)).toBe(false);
    expect(titleQuestionConforms(titleQuestion({ skip_allowed: false }), BRIEF)).toBe(false);
  });
});

describe("the two workbench routes", () => {
  it("prepares the title question under the controlled identity", async () => {
    const { calls, fetcher } = fakeFetch(true, titleQuestion());
    const question = await prepareTitleCandidates(intakeWith(), meta("k-prepare"), fetcher);
    expect(question.question_id).toBe(TITLE_CANDIDATE_QUESTION_ID);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("/api/agent/v1/intakes/intake-1/questions");
    expect(calls[0]!.init.method).toBe("POST");
    const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    expect(body.question_id).toBe(TITLE_CANDIDATE_QUESTION_ID);
    expect(body.expected_question_version).toBe(0);
    expect(body.expected_intake_version).toBe(1);
    expect(body.input_digest).toBe(DIGEST);
    expect(body.kind).toBe("choice");
    expect(body.skip_allowed).toBe(true);
    expect(body.choices).toEqual(titleCandidateChoices(BRIEF));
  });

  it("answers the title through the trusted workbench route", async () => {
    const { calls, fetcher } = fakeFetch(true, titleAnswer());
    await answerTitleCandidate(
      intakeWith(),
      titleQuestion(),
      { action: "answer_choice", choice_id: "title-1", text: null },
      meta("k-answer"),
      fetcher,
    );
    expect(calls[0]!.url).toBe("/api/agent/v1/intakes/intake-1/questions/title-candidates/ui-answers");
    const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    expect(body.action).toBe("answer_choice");
    expect(body.choice_id).toBe("title-1");
    expect(body.text).toBeNull();
    expect(body.question_version).toBe(1);
    expect(body.expected_answer_version).toBe(0);
    expect(body.source_message_ref).toBeNull();
  });

  it("binds the answer to the answer version it replaces", async () => {
    const { calls, fetcher } = fakeFetch(true, titleAnswer({ version: 2 }));
    await answerTitleCandidate(
      intakeWith({
        current_answers: [titleAnswer({ version: 1 })],
        questions: [titleQuestion({ state: "answered" })],
      }),
      titleQuestion({ state: "answered" }),
      { action: "answer_text", text: "第二个标题", choice_id: null },
      meta("k-answer-2"),
      fetcher,
    );
    const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    expect(body.expected_answer_version).toBe(1);
    expect(body.action).toBe("answer_text");
    expect(body.text).toBe("第二个标题");
  });

  it("refuses a question that is not the title question without asking the Host", async () => {
    const { calls, fetcher } = fakeFetch(true, titleAnswer());
    await expect(
      answerTitleCandidate(
        intakeWith(),
        titleQuestion({ question_id: "other-question" }),
        { action: "answer_text", text: "标题", choice_id: null },
        meta("k-other"),
        fetcher,
      ),
    ).rejects.toThrow("NOT_A_TITLE_QUESTION");
    expect(calls).toHaveLength(0);
  });

  it("reports the Host's own refusal instead of a success", async () => {
    const { fetcher } = fakeFetch(false, { code: "REVISION_CONFLICT" });
    await expect(prepareTitleCandidates(intakeWith(), meta("k-stale"), fetcher)).rejects.toThrow(
      "REVISION_CONFLICT",
    );
    const { fetcher: denied } = fakeFetch(false, { code: "NOT_FOUND" });
    await expect(
      answerTitleCandidate(
        intakeWith(),
        titleQuestion(),
        { action: "answer_text", text: "标题", choice_id: null },
        meta("k-denied"),
        denied,
      ),
    ).rejects.toThrow("NOT_FOUND");
  });
});
