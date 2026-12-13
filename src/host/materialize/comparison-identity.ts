import { canonicalJson } from "../engine/source-digest-v1.js";
import { HttpError } from "../api-error.js";
import type { ProposalComparison } from "../../contracts/types.js";

/**
 * The identity of a comparison, as materialize pins it and later re-computes it.
 *
 * The column `comparison_sha256` does not hold a hash. It holds the canonical *text* of
 * the comparison, exactly as `canonicalJson` produced it, and the worker compares the
 * freshly computed identity against that text byte for byte (`materialize-service.ts`).
 * Every row written before this module existed therefore contains that text, so the legacy
 * bytes are reproduced exactly here: a stored materialization must not become a false drift
 * because the way an identity is spelled changed.
 *
 * `canonicalJson` accepts integers only. That is the right rule for a source digest, whose
 * inputs are frame counts and byte counts, but a *verified* comparison may carry a
 * fractional cost. `generation_audit.total_cost_usd` is a `number` in the frozen contract
 * (`contracts/proposal-comparison.schema.json`), the repository's own runner fixture emits
 * `0.0123`, and every other numeric field of a comparison is an integer. Such a comparison
 * could not be materialized at all: the identity was computed before the job row existed,
 * so the request failed with a 500 and left a job behind that nothing would ever run.
 *
 * So the identity of a comparison is computed in exactly one place, and both the
 * reservation and the worker's re-read use it:
 *
 * - `null` and safe integers keep the legacy canonical bytes, unchanged and byte for byte.
 * - A finite, non-negative, non-safe-integer cost is represented privately, in that one
 *   field alone, by the ECMAScript number serialization of the value. That text round-trips
 *   to the same double, so nothing is rounded and no precision is lost, and two different
 *   costs cannot produce the same text. The audit value itself is not altered and the
 *   comparison object is not mutated: only the copy that is canonicalized carries the
 *   private form, and only that field in it.
 * - Anything else — a missing value, a value that is not a number, a negative one, `NaN` or
 *   `Infinity` — is refused before anything is written. A comparison that cannot be
 *   identified cannot be materialized, and refusing it must not leave a job row behind that
 *   no worker will ever pick up.
 *
 * The digest of a source and the identity of a comparison are different things and are not
 * meant to agree: `source-digest-v1` keeps its integer rule, and this module keeps the
 * comparison rule to itself.
 */

/**
 * The marker that distinguishes the private form from a legal value.
 *
 * A bare number serialization would already be unambiguous — the schema does not allow a
 * string in that field — but a marker states the intent in the stored bytes instead of
 * leaving it to a reader who has to know which field was rewritten.
 */
const COST_MARKER = "narralens.comparison-identity.total_cost_usd:";

/**
 * The canonical text of a comparison, as materialize stores and compares it.
 *
 * Throws a 422 `INVALID_REQUEST` for a cost that cannot be represented, and only for that:
 * the refusal is about the value of one field of the audit, and every other field of a
 * comparison is already constrained to integers by the frozen contract.
 */
export function comparisonIdentityText(comparison: ProposalComparison, correlationId?: string): string {
  // Read as `unknown`: the field is typed, but what arrives here is whatever a stored
  // comparison or a runner wrote, and the refusals below are about the value, not the type
  // the compiler was promised.
  const audit: { total_cost_usd?: unknown } | undefined = comparison.generation_audit;
  const cost: unknown = audit?.total_cost_usd;
  // A missing cost is an invalid one. It is refused here rather than handed to
  // `canonicalJson`, which would report it as an unsupported type — a 500 for what is
  // really a bad request.
  if (cost === undefined) throw invalidCost(comparison, "missing", correlationId);
  if (cost === null) return canonicalJson(comparison);
  if (typeof cost !== "number") throw invalidCost(comparison, "not-a-number", correlationId);
  if (!Number.isFinite(cost)) throw invalidCost(comparison, "not-finite", correlationId);
  if (cost < 0) throw invalidCost(comparison, "negative", correlationId);
  // The legacy bytes: every stored row holds exactly this text for an integer or a null.
  if (Number.isSafeInteger(cost)) return canonicalJson(comparison);
  return canonicalJson({
    ...comparison,
    generation_audit: {
      ...comparison.generation_audit,
      total_cost_usd: `${COST_MARKER}${String(cost)}`,
    },
  });
}

function invalidCost(comparison: ProposalComparison, reason: string, correlationId?: string): HttpError {
  return new HttpError(422, "INVALID_REQUEST",
    "The comparison's generation_audit.total_cost_usd is not a legal cost",
    { comparison_id: comparison.comparison_id, reason: `INVALID_TOTAL_COST_USD:${reason}` },
    correlationId);
}
