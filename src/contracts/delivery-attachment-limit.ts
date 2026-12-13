/**
 * The bound of one inline read, and the reason a file is beyond it.
 *
 * The workbench fetches a delivery's bytes through the Gateway's review-media alias and
 * holds them in the tab — the response, the digest input and the playback blob — so one
 * read is bounded.
 *
 * The number lives here, in the layer the Host and the browser both read, because two
 * ends of one rule have to agree about it: the note of a delivery says which of its
 * supplements the workbench's own button can obtain, and the button is the one that
 * fetches. A note that promises a file the button cannot fetch promises something that
 * cannot be kept, and a button that refuses a file the note called obtainable is a
 * contradiction the creator is the one to run into. Neither end keeps its own copy of
 * this number: the note's judgement and the button's refusal are the same comparison
 * against the same bound, and they are answered with the same words.
 */
export const MAX_INLINE_REVIEW_BYTES = 64 * 1024 * 1024;

/** The same bound, in the unit a person reads it in. */
export const MAX_INLINE_REVIEW_MIB = MAX_INLINE_REVIEW_BYTES / (1024 * 1024);

/**
 * The reason a file is beyond the bound.
 *
 * It is a reason of the published-attachment service, and it is spoken in the note and
 * in the workbench in the same words: a creator who is told "not obtainable" is told
 * why, and the button that cannot fetch the file says the same thing the note said.
 */
export const ATTACHMENT_TOO_LARGE_REASON = "ATTACHMENT_TOO_LARGE";

/**
 * What is said about a file that is beyond the bound.
 *
 * One wording, two places: the note's list of what is not provided and the workbench's
 * refusal. The wording carries the bound itself, so the number a creator reads is the
 * number the button is judged by.
 */
export function attachmentTooLargeText(): string {
  return `该附件超过工作台单次取用的上限（${MAX_INLINE_REVIEW_MIB} MiB），请从本机交付包目录取用。`;
}
