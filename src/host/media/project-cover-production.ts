import type { TaskPrepare } from '../../contracts/agent-driven-types.js';
import { COVER_PRODUCER_STAGE_ID } from './project-cover-producer-authority.js';

/**
 * THE COVER CANDIDATE PRODUCTION (NL-010 封面 lane).
 *
 * This module holds the ONE discriminator that separates the two cover tasks of the
 * cover stage, and it holds nothing else. It writes nothing, reads nothing and opens
 * no transaction: it is a predicate over the request that the reservation already
 * froze.
 *
 * **THE TWO COVER TASKS.**
 *
 * The cover stage of the fixed plan has two possible tasks, and the frozen public
 * request shape DOES tell them apart:
 *
 * 1. **THE CANDIDATE PRODUCTION** — the task that compiles the cover candidates of the
 *    adopted source and publishes them for review. It carries NO cover fact: there is
 *    no chosen cover yet, that is what this task produces.
 * 2. **THE PACKAGING** — the task that assembles the film WITH the cover that was
 *    already chosen and accepted. It carries the Host-derived `cover_binding`: the
 *    frozen, exported fact of the accepted cover.
 *
 * The discriminator is therefore the PRESENCE of the binding, and it is a fact of the
 * request, not a claim of the caller: the public route refuses a caller-supplied
 * `cover_binding` before the reservation, so a request that carries one carries the
 * Host's own derivation and nothing else.
 *
 * **THE ACTION.** The ordinary derivation is NOT touched: an `assemble_draft` is a
 * clip preparation and a `render_snapshot` is a snapshot render. The candidate
 * production is the ONE new case, and it is a CHANGE of the run's product rather than
 * a clip preparation: the shared guard admits `change.prepare` at the cover stage
 * (`A_STAGE_ACTIONS.cover`), and it is that very action the cover producer's own
 * verifier demands (`verifyCoverProducerAuthority` asks the shared guard for
 * `change.prepare` at `COVER_PRODUCER_STAGE_ID`).
 *
 * The packaging keeps the ordinary derivation, and therefore keeps today's refusal at
 * the cover stage: this module does not loosen an old Run and does not open the
 * packaging path.
 */
export { COVER_PRODUCER_STAGE_ID };

/** The action the cover candidate production dispatches. */
export const COVER_CANDIDATE_ACTION = 'change.prepare';

/**
 * Whether this request is the cover CANDIDATE PRODUCTION.
 *
 * It is the candidate production when it is an `assemble_draft` of the cover stage and
 * it carries NO frozen cover. A task that carries a frozen cover is the packaging of
 * an already accepted cover, and it is not this task.
 */
export function isCoverCandidateProduction(request: TaskPrepare): boolean {
  if (!request || typeof request !== 'object') return false;
  if (request.kind !== 'assemble_draft') return false;
  const execution = request.execution;
  if (!execution || typeof execution !== 'object') return false;
  if (execution.step_id !== COVER_PRODUCER_STAGE_ID) return false;
  return request.cover_binding === undefined;
}
