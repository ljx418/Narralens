/**
 * The controlled title contract: the fixed identity of the title question, the candidates
 * a brief derives, and the confirmed title fact.
 *
 * This module is **pure** and lives in `contracts` on purpose: the workbench (app code)
 * and the Host both have to agree on one derivation and one readback, and the app may not
 * import the Host. One function, two callers, one answer.
 *
 * Three rules shape the derivation:
 *
 * - **The candidates come from this project and nowhere else.** Every label is a piece
 *   of the brief that is on screen: its topic, its own summary, its tone, its audience.
 *   No adjective, no promise and no claim is invented, so a candidate can never be a
 *   piece of marketing text that this module wrote.
 * - **The derivation is a function of the brief.** The same brief always yields the same
 *   candidates, in the same order, with the same choice ids, so a repeated preparation
 *   is the same question rather than a second one.
 * - **A candidate is a starting point, not the title.** The creator may keep a
 *   candidate, edit one, or write a title of their own; only the creator's own answer
 *   is a confirmed title.
 */

import type {
  Brief,
  Intake,
  Question,
  QuestionAnswer,
  QuestionChoice,
} from './agent-driven-types.js';

/** The controlled identity of the title question. The workbench owns this id. */
export const TITLE_CANDIDATE_QUESTION_ID = 'title-candidates';

/** The longest a candidate label may be. A title is short; the rest is the creator's. */
export const TITLE_CANDIDATE_MAX_LENGTH = 24;

/** The longest a title the creator wrote may be. */
export const TITLE_TEXT_MAX_LENGTH = 60;

/** The brief's own tone, in the words a title may use. */
const TONE_WORDS: Readonly<Record<Brief['tone'], string>> = Object.freeze({
  explanatory: '讲解',
  documentary: '纪实',
  tutorial: '教程',
});

/** One prepared title candidate. */
export interface TitleCandidate {
  readonly choice_id: string;
  readonly label: string;
}

/** The three ways a creator can answer the title question. */
export type TitleAnswerInput =
  | { readonly action: 'answer_choice'; readonly choice_id: string; readonly text: null }
  | { readonly action: 'answer_text'; readonly text: string; readonly choice_id: null }
  | { readonly action: 'skip'; readonly text: null; readonly choice_id: null };

/** What the workbench may show as the title of an intake. */
export interface TitleConfirmation {
  /** `confirmed` only for a title the creator stated in the trusted workbench. */
  readonly state: 'confirmed' | 'pending';
  /** The confirmed title. `null` while the title is not confirmed. */
  readonly title: string | null;
  readonly question_id: string;
  readonly question_version: number | null;
  readonly answer_id: string | null;
  readonly answer_version: number | null;
  /** How the creator stated the title. */
  readonly source: 'creator_choice' | 'creator_text' | null;
  /** The creator chose to decide the title later. */
  readonly skipped: boolean;
}

/** Why a title the creator wrote cannot be a title. */
export type TitleTextProblem = 'empty' | 'too_long';

/**
 * Checks a title the creator wrote.
 *
 * The same rule is applied by the workbench before it sends and by the Host before it
 * stores, so a title that the creator sees accepted is a title the Host keeps.
 */
export function titleTextProblem(text: string): TitleTextProblem | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return 'empty';
  if (trimmed.length > TITLE_TEXT_MAX_LENGTH) return 'too_long';
  return null;
}

/** Flattens the whitespace of a piece of the brief and keeps it title-length. */
function trimTitle(text: string): string {
  const flat = text.replace(/\s+/gu, ' ').trim();
  if (flat.length <= TITLE_CANDIDATE_MAX_LENGTH) return flat;
  const cut = flat.slice(0, TITLE_CANDIDATE_MAX_LENGTH);
  const stop = Math.max(
    cut.lastIndexOf('，'), cut.lastIndexOf('。'), cut.lastIndexOf('、'),
    cut.lastIndexOf('；'), cut.lastIndexOf('：'), cut.lastIndexOf(' '),
  );
  return (stop >= Math.floor(TITLE_CANDIDATE_MAX_LENGTH / 2) ? cut.slice(0, stop) : cut).trim();
}

/** The first clause of the brief's own summary. */
function firstClause(text: string): string {
  const flat = text.replace(/\s+/gu, ' ').trim();
  const stop = flat.search(/[，。；、：!？?]/u);
  return (stop >= 0 ? flat.slice(0, stop) : flat).trim();
}

/**
 * The title candidates of a brief.
 *
 * At least two are always produced: the brief's own topic, and the topic with the
 * brief's own tone. The brief's summary and its audience are used when they add
 * something the topic does not already say.
 */
export function deriveTitleCandidates(brief: Brief): TitleCandidate[] {
  const topic = trimTitle(brief.topic);
  const summary = trimTitle(firstClause(brief.concept_summary));
  const tone = TONE_WORDS[brief.tone] ?? '';
  const audience = trimTitle(brief.audience);
  const sources: readonly string[] = [
    topic,
    summary,
    tone ? `${tone}·${topic}` : '',
    audience ? `${topic}·面向${audience}` : '',
  ];
  const candidates: TitleCandidate[] = [];
  for (let index = 0; index < sources.length; index++) {
    const label = sources[index]!;
    if (!label || candidates.some((candidate) => candidate.label === label)) continue;
    candidates.push({ choice_id: `title-${index + 1}`, label });
    if (candidates.length === 3) break;
  }
  return candidates;
}

/** The prompt of the title question. It names this project and nothing else. */
export function titleCandidatePrompt(brief: Brief): string {
  return `为「${trimTitle(brief.topic)}」确认标题：可以选下面任一候选，也可以自己写一个。`;
}

/** The choices of the title question, in the order the candidates were derived. */
export function titleCandidateChoices(brief: Brief): QuestionChoice[] {
  return deriveTitleCandidates(brief).map((candidate) => ({
    choice_id: candidate.choice_id,
    label: candidate.label,
  }));
}

/**
 * True when a stored title question is exactly the question this brief derives.
 *
 * The title question has one owner - the workbench - and one content: the brief's own
 * candidates. A question that carries the title identity but not the brief's own
 * candidates is a **legacy** question, and a legacy question may not serve as the title:
 * its labels are somebody else's text, and the creator's answer to it says nothing about
 * this brief.
 *
 * The workbench and the Host ask this the same way, so both agree on what "the title
 * question" is - and neither of them has to trust the other's word about it.
 */
export function titleQuestionConforms(question: Question, brief: Brief): boolean {
  if (question.question_id !== TITLE_CANDIDATE_QUESTION_ID) return false;
  if (question.kind !== 'choice' || question.skip_allowed !== true) return false;
  if (question.prompt !== titleCandidatePrompt(brief)) return false;
  const derived = titleCandidateChoices(brief);
  if (question.choices.length !== derived.length) return false;
  return question.choices.every((choice, index) => {
    const expected = derived[index]!;
    return choice.choice_id === expected.choice_id && choice.label === expected.label;
  });
}

/** The title question of an intake, when it was prepared. */
export function titleQuestionOf(intake: Intake): Question | null {
  return (
    intake.questions.find((question) => question.question_id === TITLE_CANDIDATE_QUESTION_ID) ?? null
  );
}

/** The current answer of the title question, when there is one. */
export function titleAnswerOf(intake: Intake): QuestionAnswer | null {
  const question = titleQuestionOf(intake);
  if (question === null) return null;
  return (
    intake.current_answers.find(
      (answer) =>
        answer.question_id === question.question_id &&
        answer.question_version === question.version &&
        answer.state === 'current',
    ) ?? null
  );
}

/**
 * Reads the confirmed title of an intake.
 *
 * A title is confirmed only when the creator stated it in the trusted workbench, the
 * question it answers is this brief's own title question, and the statement still names
 * one of that question's candidates. Everything else - no question yet, an open question,
 * a skipped question, an answer from another session, a legacy question that carries
 * somebody else's labels - reads as `pending`, because a title that is not the creator's
 * own statement about this brief is not a title this project may show.
 *
 * The order of the checks is the order of the authority: the question has to be this
 * brief's own, the answer has to be bound to this brief's digest, and the **source** is
 * checked before the **action** - a skip that did not come from the creator's own
 * session is not a decision to skip, it is an answer of somebody else.
 */
export function readTitleConfirmation(intake: Intake): TitleConfirmation {
  const question = titleQuestionOf(intake);
  if (question === null) {
    return {
      state: 'pending',
      title: null,
      question_id: TITLE_CANDIDATE_QUESTION_ID,
      question_version: null,
      answer_id: null,
      answer_version: null,
      source: null,
      skipped: false,
    };
  }
  const answer = titleAnswerOf(intake);
  const bound = {
    question_id: question.question_id,
    question_version: question.version,
    answer_id: answer?.answer_id ?? null,
    answer_version: answer?.version ?? null,
  };
  const pending = { ...bound, state: 'pending' as const, title: null, source: null };
  // A question that carries the title identity but not this brief's own candidates is a
  // legacy question. Its labels are not this brief's, so it may not serve as the title -
  // not even the label the creator picked from it.
  if (!titleQuestionConforms(question, intake.brief)) return { ...pending, skipped: false };
  // The question and the answer are bound to this brief version's digest. An answer of
  // another brief is not an answer of this one.
  if (question.input_digest !== intake.brief_sha256) return { ...pending, skipped: false };
  if (answer === null) return { ...pending, skipped: false };
  if (answer.input_digest !== intake.brief_sha256) return { ...pending, skipped: false };
  // Only the creator's own session may state the title, and only the creator's own
  // session may decide to skip it.
  if (answer.source !== 'trusted_ui') return { ...pending, skipped: false };
  if (answer.action === 'skip') {
    if (answer.text !== null || answer.choice_id !== null || question.skip_allowed !== true) {
      return { ...pending, skipped: false };
    }
    return { ...pending, skipped: true };
  }
  if (answer.action === 'answer_text') {
    if (answer.choice_id !== null) return { ...pending, skipped: false };
    const text = answer.text?.trim() ?? '';
    // A title the creator wrote has to be a title and not a paragraph.
    if (!text || titleTextProblem(text) !== null) return { ...pending, skipped: false };
    return { ...bound, state: 'confirmed', title: text, source: 'creator_text', skipped: false };
  }
  if (answer.action !== 'answer_choice') return { ...pending, skipped: false };
  if (answer.text !== null || answer.choice_id === null) return { ...pending, skipped: false };
  const choice = question.choices.find((entry) => entry.choice_id === answer.choice_id);
  const label = choice?.label.trim() ?? '';
  if (!label) return { ...pending, skipped: false };
  return { ...bound, state: 'confirmed', title: label, source: 'creator_choice', skipped: false };
}
