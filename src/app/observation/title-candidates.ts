/**
 * The workbench's view of the title.
 *
 * The title is a **creator's** decision, so it travels through the question path that
 * already exists: a question of a fixed, controlled identity, answered from the trusted
 * workbench. Nothing here is a new state store - the candidates are a question, the
 * answer is an answer, and the confirmation is read back from the same intake
 * projection the workbench already reads.
 *
 * The derivation and the readback live in `contracts/title-candidate-contract.ts`, because
 * the Host derives the very same candidates from the very same brief and has to reach the
 * very same verdict about a confirmed title. This module is only the app's import path.
 */

export {
  TITLE_CANDIDATE_QUESTION_ID,
  TITLE_CANDIDATE_MAX_LENGTH,
  TITLE_TEXT_MAX_LENGTH,
  deriveTitleCandidates,
  readTitleConfirmation,
  titleAnswerOf,
  titleCandidateChoices,
  titleCandidatePrompt,
  titleQuestionConforms,
  titleQuestionOf,
  titleTextProblem,
} from '../../contracts/title-candidate-contract.js';

export type {
  TitleAnswerInput,
  TitleCandidate,
  TitleConfirmation,
  TitleTextProblem,
} from '../../contracts/title-candidate-contract.js';
