/**
 * The PRODUCT observation surfaces.
 *
 * MAIN mounts these components; they add no application root, no timeline and no player.
 */

export { WorkflowTopBar, TaskDetailDialog } from "./WorkflowTopBar.js";
export type { WorkflowTopBarProps } from "./WorkflowTopBar.js";
export { CreativeReviewPanel } from "./CreativeReviewPanel.js";
export type { CreativeReviewPanelProps, ReviewAdoptionState } from "./CreativeReviewPanel.js";
export { BriefView, ScriptView, StoryboardView, PreparedTextView } from "./content-views.js";
export { NativeSyncIndicator, nativeSyncState } from "./NativeSyncIndicator.js";
export type { NativeSyncState } from "./NativeSyncIndicator.js";
export { LocalAssetRegistrationPanel } from "./LocalAssetRegistrationPanel.js";
export type { LocalAssetRegistrationPanelProps } from "./LocalAssetRegistrationPanel.js";
export { ChapterLocator } from "./ChapterLocator.js";
export type {
  ChapterLocatorProps,
  ChapterLocatorClient,
  ChapterLocatorClientMethods,
} from "./ChapterLocator.js";
export { FeedbackAnchorPanel } from "./FeedbackAnchorPanel.js";
export type {
  FeedbackAnchorPanelProps,
  FeedbackPanelClient,
  FeedbackPanelClientMethods,
} from "./FeedbackAnchorPanel.js";
export {
  ANCHOR_STALE_LABEL,
  CHAPTER_INDEX_REFUSAL_LABEL,
  reasonLabel,
} from "./feedback-labels.js";
export {
  NarrationCandidateEntry,
  narrationWorkUnitId,
  narrationTextDigest,
  normalizeNarrationText,
  isUnknownNarrationOutcome,
  narrationRefusalDetail,
  readNarrationAttemptRecords,
  writeNarrationAttemptRecords,
  NARRATION_ATTEMPT_STORAGE_KEY,
} from "./NarrationCandidateEntry.js";
export type { NarrationCandidateEntryProps, NarrationRefusalDetail, NarrationAttemptRecord } from "./NarrationCandidateEntry.js";
export { TitleCandidateEntry } from "./TitleCandidateEntry.js";
export type { TitleCandidateEntryProps } from "./TitleCandidateEntry.js";
export {
  TITLE_CANDIDATE_QUESTION_ID,
  deriveTitleCandidates,
  titleCandidateChoices,
  titleCandidatePrompt,
  titleQuestionOf,
  titleAnswerOf,
  readTitleConfirmation,
} from "./title-candidates.js";
export type { TitleCandidate, TitleAnswerInput, TitleConfirmation } from "./title-candidates.js";
export type {
  LocalAssetCandidate,
  LocalAssetInventoryItem,
  LocalAssetLicense,
  LocalAssetLicenseStatus,
  LocalAssetRecordingOrigin,
  LocalAssetRegistrationRequest,
  LocalAssetSource,
  LocalAssetSourceKind,
} from "../agent-workbench-client.js";
