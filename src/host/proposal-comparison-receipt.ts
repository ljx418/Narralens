import { HttpError } from "./api-error.js";
import type { ProposalComparison } from "../contracts/types.js";

/**
 * NL-011-A2 · the durable receipt of a proposal comparison.
 *
 * A proposal comparison used to be a file in the Host's staging area, written before the
 * job that owns it was settled. That made the file — not the job — the thing that decided
 * whether a result existed, and it left a window in which a result was readable while the
 * job was still running, or in which the job was settled while its result was missing.
 *
 * The receipt is that result, stored in the job row's own `provider_receipt_json` beside
 * the terminal state, in the same transaction. The `kind` follows the convention the other
 * settlements already use (`local.snapshot-delivery@1`, `local.native-draft@1`), so a
 * reader can tell which kind of receipt a row carries without guessing.
 *
 * The receipt is bounded. A comparison that does not fit is refused rather than
 * truncated: a truncated comparison is a different comparison, and publishing one under
 * the same identifier would be a lie.
 */
export const PROPOSAL_COMPARISON_RECEIPT_KIND = "local.proposal-comparison@1";

/**
 * The largest receipt this store will write, in bytes of UTF-8 JSON.
 *
 * A comparison is a few kilobytes of structured proposals; a megabyte is far above any
 * real one and far below anything SQLite or the job row cannot hold. The bound exists so
 * that "the result is too large to persist" is an explicit refusal and never a silent
 * truncation.
 */
export const PROPOSAL_COMPARISON_RECEIPT_MAX_BYTES = 1_048_576;

export interface ProposalComparisonReceiptV1 {
  readonly kind: typeof PROPOSAL_COMPARISON_RECEIPT_KIND;
  readonly comparison_id: string;
  readonly comparison: unknown;
}

/** The receipt object, before it is serialized. */
export function proposalComparisonReceipt(comparison: ProposalComparison): ProposalComparisonReceiptV1 {
  return {
    kind: PROPOSAL_COMPARISON_RECEIPT_KIND,
    comparison_id: comparison.comparison_id,
    comparison,
  };
}

/**
 * The exact bytes a job row carries for this comparison.
 *
 * Throws when the result is too large to persist. The caller must treat that as a
 * failure of the job, never as a result that was published.
 */
export function proposalComparisonReceiptJson(comparison: ProposalComparison): string {
  const json = JSON.stringify(proposalComparisonReceipt(comparison));
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes > PROPOSAL_COMPARISON_RECEIPT_MAX_BYTES) {
    // The contract's error codes are a closed set, and this is the code the Host already
    // uses when it refuses to store a proposal comparison. The message carries the sizes,
    // so the refusal says what was measured and what was allowed.
    throw new HttpError(422, "INVALID_PROPOSAL_SET",
      `The proposal comparison is ${bytes} bytes and the durable receipt accepts at most ${PROPOSAL_COMPARISON_RECEIPT_MAX_BYTES}`,
      { bytes, max_bytes: PROPOSAL_COMPARISON_RECEIPT_MAX_BYTES });
  }
  return json;
}

/**
 * The comparison a receipt carries, or `undefined` when the value is not one of ours.
 *
 * `undefined` means "this receipt holds no comparison" — a row written by an older Host,
 * or a receipt of another kind. It never means "the comparison is missing and something
 * else may answer instead".
 */
export function proposalComparisonFromReceipt(value: unknown): unknown | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const receipt = value as Partial<ProposalComparisonReceiptV1>;
  if (receipt.kind !== PROPOSAL_COMPARISON_RECEIPT_KIND) return undefined;
  if (typeof receipt.comparison !== "object" || receipt.comparison === null) return undefined;
  return receipt.comparison;
}
