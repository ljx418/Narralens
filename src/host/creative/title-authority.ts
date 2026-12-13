/**
 * The Host's authority over the title.
 *
 * The title is the creator's own statement about their own project, so the Host keeps it
 * on the same question path every other question uses - but under rules that no ordinary
 * question has, because the title is protected:
 *
 * 1. **The identity is fixed.** `title-candidates` belongs to the workbench. An ordinary
 *    agent session may not write that question, and it may not answer it either - and
 *    that refusal comes **before** the idempotency replay, so a replay may never hand a
 *    workbench write to an ordinary session.
 * 2. **The content is the brief's own.** The Host derives the candidates from the
 *    persisted brief with the same pure function the workbench uses, so a client cannot
 *    put a claim of its own into the trusted title. A request whose content differs from
 *    the derivation is refused.
 * 3. **One version per brief version.** Preparing the title again on the same brief
 *    version is the same question, not a second one. A question that carries the title
 *    identity but not the brief's own candidates is a *legacy* question: it may not
 *    serve as the title, and on a brief version that is still writable the canonical
 *    candidates are appended through the ordinary question version path.
 * 4. **A confirmed brief version fixes that version's title.** Once the creator
 *    confirmed *that* brief version, its title is written no more - and the check that
 *    refuses it reads the confirmation in the *same* transaction as the write, so a
 *    confirmation and a title write can never interleave. An earlier confirmation does
 *    not freeze a later brief version.
 * 5. **Only the creator's own answer is a title.** The fact is read from the current
 *    version, an answer that came from any other session is not a title, and neither is
 *    an answer that is bound to another brief digest. The source is checked **before**
 *    the action, so an answer that merely says "skip" but did not come from the
 *    creator's own session is not a decision to skip the title either.
 * 6. **A confirmation waits for the title.** The title is optional: a brief version
 *    without a title question may be confirmed. A brief version whose title question
 *    was prepared is not confirmed while that question is still open - the creator has
 *    to state a title or decide to skip it first. The check reads the same rows the
 *    title writes, inside the confirmation's own transaction, so a confirmation can
 *    never freeze a title the creator has not settled.
 */

import type { Brief, Question, QuestionAnswer, QuestionChoice } from '../../contracts/agent-driven-types.js';
import {
  TITLE_CANDIDATE_QUESTION_ID,
  TITLE_TEXT_MAX_LENGTH,
  titleCandidateChoices,
  titleCandidatePrompt,
  titleQuestionConforms,
  titleTextProblem,
} from '../../contracts/title-candidate-contract.js';
import { validateAgentDefinition } from '../../contracts/agent-driven-validator.js';
import { canonicalJson } from './digest.js';
import type { ProductTransaction } from './product-repository.js';
import { ProductError } from './trusted-context.js';

export { TITLE_CANDIDATE_QUESTION_ID, titleQuestionConforms };

/** True when the question id is the protected title question. */
export function isTitleQuestionId(questionId: string | null): boolean {
  return questionId === TITLE_CANDIDATE_QUESTION_ID;
}

/** The content of the protected title question. The brief decides it; a client does not. */
export interface TitleQuestionContent {
  readonly prompt: string;
  readonly kind: 'choice';
  readonly choices: QuestionChoice[];
  readonly skip_allowed: true;
}

/**
 * Derives the title question from a brief.
 *
 * The brief is the persisted one, so the candidates are a fact about this project and
 * not a claim from whoever asked.
 */
export function deriveTitleQuestionContent(brief: Brief): TitleQuestionContent {
  return {
    prompt: titleCandidatePrompt(brief),
    kind: 'choice',
    choices: titleCandidateChoices(brief),
    skip_allowed: true,
  };
}

/**
 * Refuses a request that tries to write its own title question.
 *
 * The Host is the authority over this question's content, so a request that agrees with
 * the derivation passes and a request that does not is refused - rather than silently
 * replaced, which would hide the disagreement from the caller.
 */
export function assertTitleQuestionContent(
  request: { prompt: string; kind: string; choices: QuestionChoice[]; skip_allowed: boolean },
  derived: TitleQuestionContent,
): void {
  const same =
    canonicalJson({
      prompt: request.prompt,
      kind: request.kind,
      choices: request.choices,
      skip_allowed: request.skip_allowed,
    }) ===
    canonicalJson({
      prompt: derived.prompt,
      kind: derived.kind,
      choices: derived.choices,
      skip_allowed: derived.skip_allowed,
    });
  if (!same) {
    throw new ProductError(
      "INVALID_REQUEST",
      "The title candidates are the brief's own, not the request's",
      { details: { question_id: TITLE_CANDIDATE_QUESTION_ID } },
    );
  }
}

/**
 * Refuses a title write on a brief version whose brief was confirmed.
 *
 * The freeze is **per brief version**, which is the scope the workbench reads: the
 * intake projection's `confirmed` is true when a confirmation row exists for that exact
 * `intake_version`. A confirmation of an earlier version says nothing about a later
 * version, so a later version may still prepare its own title.
 *
 * The confirmation rows are the same rows the brief confirmation writes, and they are
 * read here inside the writing transaction: the check and the write are one atomic step,
 * so a title can never land between a confirmation and the check that reads it.
 */
export function assertTitleWritable(
  tx: ProductTransaction,
  intakeId: string,
  intakeVersion: number,
): void {
  const confirmations = tx
    .list("intake_confirmation", { intake_id: intakeId })
    .filter((row) => row.intake_version === intakeVersion);
  if (confirmations.length > 0) {
    throw new ProductError(
      "TARGET_LOCKED",
      "The brief was confirmed, so the title is fixed",
      {
        details: {
          intake_id: intakeId,
          intake_version: intakeVersion,
          confirmations: confirmations.length,
        },
      },
    );
  }
}

/**
 * Why the protected title of a brief version is not settled yet.
 *
 * - `not_this_brief` - the question or the answer belongs to another brief version, to
 *   another brief digest, or carries somebody else's labels: it is not this brief's
 *   title question.
 * - `open` - the question has no answer at all yet.
 * - `not_trusted` - the answer did not come from the creator's own trusted workbench
 *   session, so it is not the creator's statement.
 * - `invalid_shape` - the answer does not state a title this question has: no text, a
 *   text that is too long, a choice the question does not carry, or a skip the question
 *   does not allow.
 */
export type TitlePendingReason =
  | "not_this_brief"
  | "open"
  | "not_trusted"
  | "invalid_shape";

/** How the protected title of one brief version stands. */
export interface TitleSettlement {
  /** True when this brief version carries a protected title question at all. */
  readonly present: boolean;
  /** True when the creator settled the title: a title of their own, or an explicit skip. */
  readonly settled: boolean;
  /** Why the title is not settled; `null` when it is. */
  readonly reason: TitlePendingReason | null;
  /** The current version of the title question; `null` when there is none. */
  readonly question_version: number | null;
  /** The current version of the title answer; `null` when there is none. */
  readonly answer_version: number | null;
  /** The title the creator stated; `null` unless the title is confirmed. */
  readonly title: string | null;
  /** How the creator stated the title; `null` unless the title is confirmed. */
  readonly source: "creator_choice" | "creator_text" | null;
}

/**
 * Reads how the protected title of one brief version stands, from the exact rows.
 *
 * The read is strict about the **rows**, not only about the heads: the immutable
 * question row and the immutable answer row are compared with the brief version they
 * claim to belong to, and the owner and the source are checked before the action - a
 * skip that did not come from the creator's own session is not a decision to skip.
 *
 * The versions are the caller's, not the heads': a run that was bound to a historical
 * closure reads the rows that closure names, not the rows the intake happens to point
 * at now. Nothing here consults a head.
 */
function titleSettlementFromRows(
  tx: ProductTransaction,
  intakeId: string,
  intakeVersion: number,
  questionVersion: number,
  answerVersion: number | null,
): TitleSettlement {
  const version = tx.get("intake_version", { intake_id: intakeId, version: intakeVersion });
  if (version === null) {
    throw new ProductError("REVIEW_STALE", "The brief version of the title question is gone");
  }
  const brief = validateAgentDefinition<Brief>("Brief", version.content_json);
  const questionRow = tx.get("question_version", {
    intake_id: intakeId,
    intake_version: intakeVersion,
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    question_version: questionVersion,
  });
  if (questionRow === null) {
    throw new ProductError("REVIEW_STALE", "The title question head has no immutable question");
  }
  const open = (reason: TitlePendingReason, answerVersion: number | null = null): TitleSettlement => ({
    present: true,
    settled: false,
    reason,
    question_version: questionVersion,
    answer_version: answerVersion,
    title: null,
    source: null,
  });
  // The row's own JSON has to be a question the frozen contract still describes. A row
  // that no longer parses is not a title: it is a fact about the row, not about the
  // brief, and it is read as "not settled" rather than as a broken read.
  let question: Question;
  try {
    question = validateAgentDefinition<Question>("Question", questionRow.question_json);
  } catch {
    return open("invalid_shape");
  }
  // The question row is compared with the brief version it claims to belong to. A
  // legacy question - one that carries the title identity but not this brief's own
  // candidates - is not this brief's title question, whatever answers it carries. The
  // JSON's own digest counts here too: the column and the document have to say the
  // same thing about the brief this row belongs to.
  if (
    question.intake_id !== intakeId ||
    question.intake_version !== intakeVersion ||
    question.question_id !== TITLE_CANDIDATE_QUESTION_ID ||
    question.version !== questionVersion ||
    question.input_digest !== version.input_digest ||
    questionRow.input_digest !== version.input_digest ||
    !titleQuestionConforms(question, brief)
  ) {
    return open("not_this_brief");
  }
  if (answerVersion === null) return open("open");
  const answerRow = tx.get("answer_version", {
    intake_id: intakeId,
    intake_version: intakeVersion,
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    question_version: questionVersion,
    answer_version: answerVersion,
  });
  if (answerRow === null) {
    throw new ProductError("REVIEW_STALE", "The title answer head has no immutable answer");
  }
  // The answer's own JSON has to be an answer the frozen contract still describes. A
  // row that no longer parses is not a title, and it does not break the read.
  let answer: QuestionAnswer;
  try {
    answer = validateAgentDefinition<QuestionAnswer>("QuestionAnswer", answerRow.answer_json);
  } catch {
    return open("invalid_shape", answerRow.answer_version);
  }
  // The answer row is compared the same way: the identity it carries, the brief digest
  // it is bound to and the version of the question it answers all have to match.
  if (
    answer.intake_id !== intakeId ||
    answer.intake_version !== intakeVersion ||
    answer.question_id !== TITLE_CANDIDATE_QUESTION_ID ||
    answer.question_version !== questionVersion ||
    answer.answer_id !== answerRow.answer_id ||
    answer.version !== answerRow.answer_version ||
    answerRow.input_digest !== version.input_digest ||
    answer.input_digest !== version.input_digest
  ) {
    return open("not_this_brief", answerRow.answer_version);
  }
  // The owner and the channel come from the ROW, not only from the document it
  // carries: a row whose owner is another principal, or whose channel is not the
  // creator's own workbench, is not the creator's statement even when the document
  // inside it says `trusted_ui`. The source is checked before the action, so a skip
  // that did not come from the creator's own session is not a decision to skip either.
  if (
    answerRow.principal_id !== version.principal_id ||
    answerRow.channel !== "trusted_ui" ||
    answer.source !== "trusted_ui"
  ) {
    return open("not_trusted", answerRow.answer_version);
  }
  if ((answerRow.skipped === 1) !== (answer.action === "skip")) {
    return open("invalid_shape", answerRow.answer_version);
  }
  if (answer.action === "skip") {
    if (answer.text !== null || answer.choice_id !== null || question.skip_allowed !== true) {
      return open("invalid_shape", answerRow.answer_version);
    }
    return {
      present: true,
      settled: true,
      reason: null,
      question_version: questionVersion,
      answer_version: answerRow.answer_version,
      title: null,
      source: null,
    };
  }
  if (answer.action === "answer_text") {
    if (answer.choice_id !== null) return open("invalid_shape", answerRow.answer_version);
    const text = (answer.text ?? "").trim();
    if (text.length === 0 || titleTextProblem(text) !== null) {
      return open("invalid_shape", answerRow.answer_version);
    }
    return {
      present: true,
      settled: true,
      reason: null,
      question_version: questionVersion,
      answer_version: answerRow.answer_version,
      title: text,
      source: "creator_text",
    };
  }
  if (answer.action === "answer_choice") {
    if (answer.text !== null || answer.choice_id === null) {
      return open("invalid_shape", answerRow.answer_version);
    }
    const choice = question.choices.find((entry) => entry.choice_id === answer.choice_id);
    const label = choice?.label.trim() ?? "";
    if (label.length === 0) return open("invalid_shape", answerRow.answer_version);
    return {
      present: true,
      settled: true,
      reason: null,
      question_version: questionVersion,
      answer_version: answerRow.answer_version,
      title: label,
      source: "creator_choice",
    };
  }
  return open("invalid_shape", answerRow.answer_version);
}

/**
 * Reads how the protected title of one brief version stands, at its current head.
 *
 * The head is the workbench's reading of "the title of this brief version": the
 * current question version of the current brief version, and the current answer version
 * of that question. A brief version without a title question is **settled**: the title
 * is optional, and nothing about the confirmation waits for it.
 */
export function readTitleSettlementFromTx(
  tx: ProductTransaction,
  intakeId: string,
  intakeVersion: number,
): TitleSettlement {
  const questionHead = tx.get("question_head", {
    intake_id: intakeId,
    intake_version: intakeVersion,
    question_id: TITLE_CANDIDATE_QUESTION_ID,
  });
  if (questionHead === null) {
    return {
      present: false,
      settled: true,
      reason: null,
      question_version: null,
      answer_version: null,
      title: null,
      source: null,
    };
  }
  const answerHead = tx.get("answer_head", {
    intake_id: intakeId,
    intake_version: intakeVersion,
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    question_version: questionHead.current_question_version,
  });
  return titleSettlementFromRows(
    tx,
    intakeId,
    intakeVersion,
    questionHead.current_question_version,
    answerHead?.current_answer_version ?? null,
  );
}

/**
 * Refuses a confirmation whose brief version still carries an open title question.
 *
 * The title is optional, so a brief version without a title question is confirmed as
 * it always was. A brief version whose title question was prepared is a different
 * case: the creator has a title in front of them and has not settled it yet, and a
 * confirmation would freeze the version with the title still open - a state the creator
 * can never answer afterwards, because a confirmed version is fixed for good.
 *
 * The check runs inside the confirmation's own transaction and reads the same rows the
 * title writes, so the two cannot interleave: either the answer lands before the
 * confirmation, or the confirmation is refused.
 */
export function assertTitleSettledForConfirmation(
  tx: ProductTransaction,
  intakeId: string,
  intakeVersion: number,
): void {
  const settlement = readTitleSettlementFromTx(tx, intakeId, intakeVersion);
  if (!settlement.present || settlement.settled) return;
  throw new ProductError(
    "APPROVAL_REQUIRED",
    "The title of this brief version is still open",
    {
      details: {
        intake_id: intakeId,
        intake_version: intakeVersion,
        question_id: TITLE_CANDIDATE_QUESTION_ID,
        question_version: settlement.question_version,
        answer_version: settlement.answer_version,
        reason: settlement.reason,
      },
      next_actions: ["answer_title_question", "skip_title_question"],
    },
  );
}

/**
 * True when a stored title question is bound to this brief version and this question
 * version.
 *
 * The binding is proven, not assumed: the question carries the intake, the brief
 * version, the question version and the brief digest that the Host is working with.
 */
export function titleQuestionBound(
  question: Question,
  binding: {
    intakeId: string;
    intakeVersion: number;
    questionVersion: number;
    inputDigest: string;
  },
): boolean {
  return (
    question.intake_id === binding.intakeId &&
    question.intake_version === binding.intakeVersion &&
    question.version === binding.questionVersion &&
    question.input_digest === binding.inputDigest
  );
}

/**
 * Refuses a title question that is not this brief's own.
 *
 * A legacy question - one that carries the title identity but not the candidates this
 * brief derives - may not answer for the title, and a question bound to another brief
 * version or another digest may not either. The workbench asks the same question with
 * the same function, so the two never disagree about which question is the title's.
 */
export function assertTitleQuestionConforms(
  question: Question,
  brief: Brief,
  binding: {
    intakeId: string;
    intakeVersion: number;
    questionVersion: number;
    inputDigest: string;
  },
): void {
  if (!titleQuestionBound(question, binding) || !titleQuestionConforms(question, brief)) {
    throw new ProductError(
      "INVALID_REQUEST",
      "The title question is not this brief's own",
      { details: { question_id: TITLE_CANDIDATE_QUESTION_ID } },
    );
  }
}

/**
 * The strict shape of a title answer.
 *
 * The generic answer rules still apply (a choice answer names a choice of the question,
 * a skipped question carries neither text nor choice). On top of them the title has its
 * own bound: a title the creator wrote is a title, not a paragraph.
 */
export function assertTitleAnswerShape(
  request: { action: string; text: string | null; choice_id: string | null },
  question: Question,
): void {
  if (request.action === "answer_text") {
    if (request.text === null || request.choice_id !== null) {
      throw new ProductError("INVALID_REQUEST", "A text answer needs text and no choice");
    }
    const problem = titleTextProblem(request.text);
    if (problem === "empty") {
      throw new ProductError("INVALID_REQUEST", "A title needs a text");
    }
    if (problem === "too_long") {
      throw new ProductError("INVALID_REQUEST", "The title is too long", {
        details: { title_text_max_length: TITLE_TEXT_MAX_LENGTH },
      });
    }
    return;
  }
  if (request.action === "answer_choice") {
    if (request.choice_id === null || request.text !== null) {
      throw new ProductError("INVALID_REQUEST", "A choice answer needs a choice and no text");
    }
    const choice = question.choices.find((entry) => entry.choice_id === request.choice_id);
    if (choice === undefined) {
      throw new ProductError("INVALID_REQUEST", "That choice does not belong to this question", {
        details: { choice_id: request.choice_id },
      });
    }
    if (choice.label.trim().length === 0) {
      throw new ProductError("INVALID_REQUEST", "That choice carries no title");
    }
    return;
  }
  if (request.text !== null || request.choice_id !== null) {
    throw new ProductError("INVALID_REQUEST", "A skipped question carries neither text nor choice");
  }
  if (question.skip_allowed !== true) {
    throw new ProductError("INVALID_REQUEST", "This question cannot be skipped");
  }
}

/** The controlled title fact of one intake. */
export interface TitleFact {
  readonly intake_id: string;
  readonly intake_version: number;
  readonly question_id: string;
  /** The current version of the title question, `null` when it was never prepared. */
  readonly question_version: number | null;
  /** The current version of the title answer, `null` when there is none. */
  readonly answer_version: number | null;
  /** `confirmed` only for a title the creator stated in the trusted workbench. */
  readonly state: "confirmed" | "pending" | "skipped";
  /** The confirmed title. `null` unless the state is `confirmed`. */
  readonly title: string | null;
  /** How the creator stated the title. */
  readonly source: "creator_choice" | "creator_text" | null;
}

/**
 * Reads the controlled title fact of an intake.
 *
 * The read is strict about the **current** version: the current question version of the
 * current brief version, and the current answer version of that question. The question
 * also has to be this brief's own - a legacy question that carries somebody else's
 * labels is not a title. An answer that belongs to an older version, an answer from
 * another session, an answer bound to another brief digest, or a choice the question
 * does not have is not a title - the fact reads as `pending` instead.
 *
 * The settlement is the one rule the read and the confirmation share: the source is
 * checked before the action, so a skip from another session reads as `pending` and not
 * as a title the creator decided to skip.
 */
export function readTitleFactFromTx(
  tx: ProductTransaction,
  intakeId: string,
  intakeVersion: number,
): TitleFact {
  return titleFactOf(intakeId, intakeVersion, readTitleSettlementFromTx(tx, intakeId, intakeVersion));
}

/** The wire shape of a title fact, from a settlement. */
function titleFactOf(intakeId: string, intakeVersion: number, settlement: TitleSettlement): TitleFact {
  return {
    intake_id: intakeId,
    intake_version: intakeVersion,
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    question_version: settlement.question_version,
    answer_version: settlement.answer_version,
    state:
      settlement.source !== null
        ? "confirmed"
        : settlement.present && settlement.settled
          ? "skipped"
          : "pending",
    title: settlement.title,
    source: settlement.source,
  };
}

/**
 * Reads the controlled title fact at the exact versions a closure names.
 *
 * This is the historical reading. A run that was prepared against a closure names the
 * question version and the answer version of every question of that brief version, and
 * a delivery that was made from that run has to be described by **those** rows - not
 * by the rows the intake happens to point at now. So this read takes the versions from
 * the caller and consults no head at all: a brief version whose title question was
 * answered again afterwards still reads the title the run was bound to, and a brief
 * version whose title moved reads the title it had.
 *
 * The same rules apply as for the current read: the rows have to be this brief's own,
 * the answer has to come from the creator's own trusted session, and anything else
 * reads as `pending`.
 */
export function readTitleFactAtVersions(
  tx: ProductTransaction,
  intakeId: string,
  intakeVersion: number,
  questionVersion: number,
  answerVersion: number,
): TitleFact {
  return titleFactOf(
    intakeId,
    intakeVersion,
    titleSettlementFromRows(tx, intakeId, intakeVersion, questionVersion, answerVersion),
  );
}
