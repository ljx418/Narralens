import { randomUUID } from 'node:crypto';
import type {
  AnchorResolutionWire,
  ChapterIndex as WireChapterIndex,
  ChapterIndexRead,
  FeedbackAnchorTarget,
  FeedbackCreateInput,
  FeedbackCreateOutput,
  FeedbackFact,
  FeedbackItem,
  FeedbackRead,
  FeedbackReadInput,
  FeedbackResolution,
  FeedbackResolveInput,
  FeedbackResolveOutput,
} from '../../contracts/agent-driven-types.js';
import { validateAgentRouteInput, validateAgentRouteOutput } from '../../contracts/agent-driven-validator.js';
import { ProductError } from '../creative/trusted-context.js';
import { contentDigest, sha256Hex } from '../creative/digest.js';
import type { ProductIdempotencyReceipt, ProductRepository } from '../creative/product-repository.js';
import type { RevisionStore } from '../projects/revision-store.js';
import {
  buildChapterIndex,
  feedbackAnchorFact,
  resolveAnchor,
  type AnchorResolution,
  type ChapterFactsInput,
  type ChapterIndex as HostChapterIndex,
  type ChapterIndexRefusalReason,
  type FeedbackAnchorFact,
} from './chapter-index.js';
import {
  countFeedbackFacts,
  countFeedbackResolutions,
  insertFeedbackFact,
  insertFeedbackResolution,
  listFeedbackFacts,
  readFeedbackFact,
  readFeedbackResolution,
  type Nl013FeedbackFactRow,
  type Nl013FeedbackResolutionRow,
} from './nl013-feedback-store.js';
import {
  ChapterRunMissing,
  sourceRefusalReason,
  type ChapterFactsProvider,
  type PreparedChapterFacts,
} from './nl013-chapter-facts.js';

/**
 * NL-013 D-06 · the public Host service of the chapter feedback loop.
 *
 * Four operations, and what each of them is allowed to do:
 *
 * - `chapter.index.read` reads the current committed snapshot and answers with the
 *   chapter index — or with a NAMED refusal. It never answers with a partial index.
 * - `feedback.read` reads the stored facts and adds the CURRENT projection of every
 *   one of them: the anchor is re-resolved against the committed bytes of the current
 *   snapshot, so a feedback whose target moved is reported as moved, and a feedback
 *   whose target is gone is reported as stale — never as the nearest other shot.
 * - `feedback.create` writes ONE immutable fact, in one short transaction, together
 *   with the idempotency receipt that protects it. The transaction re-reads the
 *   current pointer and refuses a request that was prepared against another revision.
 * - `feedback.resolve` appends ONE immutable resolution fact. It never rewrites the
 *   original fact, and it never moves the project pointer, the revision, the
 *   snapshot, the run state or a gate.
 *
 * The feedback is a creative input and nothing else: it is not an approval, not a
 * gate and not an authorisation to change the project.
 */

/** The idempotent operations of this service. */
export const NL013_OPERATIONS = {
  feedbackCreate: 'feedback.create',
  feedbackResolve: 'feedback.resolve',
} as const;

/** The maximum length of a feedback body, in Unicode code points. */
export const NL013_MAX_BODY_CODE_POINTS = 4000;

/** The maximum length of a resolution note, in Unicode code points. */
export const NL013_MAX_NOTE_CODE_POINTS = 2000;

/** The default number of facts one read returns. */
export const NL013_DEFAULT_LIMIT = 50;

/** The largest number of facts one read returns. */
export const NL013_MAX_LIMIT = 200;

/** The principal a request arrives with. */
export interface Nl013Principal {
  readonly principal_id: string;
  readonly channel: string;
  readonly session_ref?: string;
}

export interface Nl013FeedbackServiceOptions {
  readonly repository: ProductRepository;
  readonly revisions: RevisionStore;
  readonly facts: ChapterFactsProvider;
  /** The owner guard. It runs BEFORE any resource is looked up. */
  readonly assertOwner: (projectId: string, principalId: string) => void;
  /**
   * The current-session port of the composition.
   *
   * It re-proves that the session that asked is still the current one. It runs before
   * the first fact or receipt is written and before a replay is answered, so a session
   * that ended while the facts were being prepared writes nothing at all. It never
   * reads a field of the request.
   */
  readonly assertSessionCurrent?: (principal: Nl013Principal) => void;
  readonly now?: () => Date;
  /**
   * The private seam the race test uses.
   *
   * It runs between the preparation of the current facts and the transaction that
   * writes the fact, which is exactly the window in which a new snapshot can be
   * committed. It is never a production input.
   */
  readonly hooks?: { readonly afterPrepare?: () => void };
}

/**
 * Why a projection cannot be rebuilt.
 *
 * It is one of the index refusal reasons: the facts that could not be projected are
 * exactly the reasons the chapter index itself refuses with, and the anchor inherits
 * them. The other anchor reasons (a target that moved, one that was deleted) belong
 * to the resolver and are produced by the resolver itself.
 */
type ProjectionReason = ChapterIndexRefusalReason;

/**
 * The identity of ONE committed snapshot.
 *
 * It is never a placeholder: a snapshot id is a name, a digest is a digest and a
 * revision is a revision. An identity that cannot be named is not an identity, and
 * it is never answered with an empty name, a zero digest or a zero revision.
 */
interface CommittedIdentity {
  readonly snapshot_id: string;
  readonly project_revision: number;
  readonly source_digest: string;
}

/**
 * The projection of one run.
 *
 * It is the index of the committed snapshot the facts came from, or the named reason
 * there is none — and the identity of the committed snapshot the attempt was made
 * against, so that the answer never mixes two authorities.
 */
interface RunProjection {
  readonly index: HostChapterIndex | null;
  readonly reason: ProjectionReason | null;
  readonly identity: CommittedIdentity | null;
}

/** The digest of a committed source: sixty-four lower-case hex characters. */
const HEX64 = /^[a-f0-9]{64}$/;

/**
 * The identity of a committed snapshot, when the values name one.
 *
 * `null` for anything that does not: an empty name, a digest that is not a digest
 * and a revision that is not a revision are not the identity of a committed
 * snapshot, and they are never answered with.
 */
function identityOf(
  snapshotId: unknown,
  revision: unknown,
  sourceDigest: unknown,
): CommittedIdentity | null {
  if (typeof snapshotId !== 'string' || snapshotId.length === 0) return null;
  if (typeof sourceDigest !== 'string' || !HEX64.test(sourceDigest)) return null;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) return null;
  return { snapshot_id: snapshotId, project_revision: revision, source_digest: sourceDigest };
}

const codePoints = (value: string): number => [...value].length;

export class Nl013FeedbackService {
  readonly #repository: ProductRepository;
  readonly #revisions: RevisionStore;
  readonly #facts: ChapterFactsProvider;
  readonly #assertOwner: (projectId: string, principalId: string) => void;
  readonly #assertSessionCurrent: ((principal: Nl013Principal) => void) | undefined;
  readonly #now: () => Date;
  readonly #hooks: { readonly afterPrepare?: () => void };

  constructor(options: Nl013FeedbackServiceOptions) {
    this.#repository = options.repository;
    this.#revisions = options.revisions;
    this.#facts = options.facts;
    this.#assertOwner = options.assertOwner;
    this.#assertSessionCurrent = options.assertSessionCurrent;
    this.#now = options.now ?? (() => new Date());
    this.#hooks = options.hooks ?? {};
  }

  /* ------------------------------------------------------------------------------------ */
  /* The chapter index                                                                     */
  /* ------------------------------------------------------------------------------------ */

  /**
   * The chapter index of the CURRENT committed snapshot.
   *
   * A revision that cannot be projected is a NAMED refusal, never a partial index.
   *
   * The refusal covers the failures of the SOURCE as well: a project without a
   * committed snapshot, a committed source whose bytes are not usable, a board that
   * is not there — every one of them is named by the closed refusal set, and none
   * of them is answered with an empty snapshot id, a zero digest or a zero
   * revision. A failure that names NO reason is not a refusal of the source: it is
   * an error of the Host, and it is not dressed up as one.
   */
  async readChapterIndex(
    input: { project_id: string; run_id: string },
    principal: Nl013Principal,
  ): Promise<ChapterIndexRead> {
    const request = validateAgentRouteInput('chapter.index.read', input);
    this.#assertOwner(request.project_id, principal.principal_id);
    let prepared: PreparedChapterFacts;
    try {
      prepared = await this.#prepareCurrent(request.project_id, request.run_id, principal.principal_id);
    } catch (error) {
      const reason = sourceRefusalReason(error);
      // A run that is not there is an absence of a resource, not a refusal of the
      // source: it keeps its own error and its own status.
      if (reason === null) throw error;
      return {
        status: 'refused',
        project_id: request.project_id,
        run_id: request.run_id,
        reason,
      };
    }
    try {
      const result = buildChapterIndex(prepared.facts);
      if (result.state === 'refused') {
        return {
          status: 'refused',
          project_id: request.project_id,
          run_id: request.run_id,
          reason: result.reason,
        };
      }
      const index = result.index;
      return {
        status: 'ready',
        project_id: request.project_id,
        run_id: request.run_id,
        project_revision: index.revision,
        snapshot_id: index.snapshot_id,
        source_digest: index.source_digest,
        index: wireIndex(index),
      };
    } finally {
      prepared.release();
    }
  }

  /* ------------------------------------------------------------------------------------ */
  /* The feedback read                                                                     */
  /* ------------------------------------------------------------------------------------ */

  /**
   * The stored facts of a project, with the CURRENT projection of every one of them.
   *
   * The projection is a read: it never writes back into the stored fact. A fact whose
   * target cannot be resolved any more is still returned, with a stale projection that
   * names the reason.
   *
   * The facts are NEVER lost because the current source cannot be read: the stored
   * fact is returned, its anchor is stale with the exact reason, and the projection
   * names a REAL committed snapshot — the one the facts came from, the one that is
   * current, or the one the fact itself was recorded against. It is never answered
   * with an empty snapshot id, a zero digest or a zero revision.
   */
  async readFeedback(input: FeedbackReadInput, principal: Nl013Principal): Promise<FeedbackRead> {
    const request = validateAgentRouteInput('feedback.read', input);
    this.#assertOwner(request.project_id, principal.principal_id);
    const limit = this.#limit(request.limit);
    const runId = request.run_id ?? null;
    const cursor = request.after_feedback_id ?? null;

    const stored = this.#revisions.compose((db) => listFeedbackFacts(db, request.project_id, runId));
    let start = 0;
    if (cursor !== null) {
      const position = stored.findIndex((fact) => fact.feedback_id === cursor);
      if (position < 0) {
        throw new ProductError('INVALID_REQUEST', 'The cursor does not belong to this collection', {
          details: { after_feedback_id: cursor },
        });
      }
      start = position + 1;
    }
    const page = stored.slice(start, start + limit);
    // The cursor is the LAST fact of THIS page, and it is exclusive: the next page
    // starts after it. A cursor that named the first fact of the next page would
    // skip exactly that fact, so a page walk would lose one item per page.
    const next =
      page.length > 0 && start + page.length < stored.length ? page[page.length - 1]!.feedback_id : null;

    const projections = new Map<string, RunProjection>();
    const items: FeedbackRead['items'] = [];
    for (const fact of page) {
      let projection = projections.get(fact.run_id);
      if (projection === undefined) {
        projection = await this.#projection(request.project_id, fact.run_id, principal.principal_id);
        projections.set(fact.run_id, projection);
      }
      // The header names ONE committed snapshot: the one the projection was made
      // against, or — when there is no current snapshot at all — the one the fact
      // itself was recorded against. A fact that names no committed snapshot cannot
      // be answered with a valid projection, and it is not answered with a fake one.
      const identity =
        projection.identity ?? identityOf(fact.snapshot_id, fact.revision, fact.source_digest);
      if (identity === null) {
        throw new ProductError('REVISION_CONFLICT', 'The stored feedback names no committed snapshot', {
          details: { feedback_id: fact.feedback_id },
        });
      }
      items.push({
        item: {
          feedback: wireFact(fact),
          resolution: this.#resolutionOf(fact),
        },
        current_projection: {
          snapshot_id: identity.snapshot_id,
          project_revision: identity.project_revision,
          source_digest: identity.source_digest,
          anchor_resolution: this.#anchorResolution(fact, projection),
        },
      });
    }
    return { items, next_after_feedback_id: next };
  }

  /* ------------------------------------------------------------------------------------ */
  /* The feedback creation                                                                 */
  /* ------------------------------------------------------------------------------------ */

  /**
   * One immutable feedback fact.
   *
   * The fact and the idempotency receipt are written in ONE short transaction, and
   * that transaction re-reads the current pointer: a request that was prepared against
   * another revision is refused with `REVISION_CONFLICT` and writes nothing at all —
   * neither the fact nor the idempotency receipt.
   *
   * The ORDER of the guards is part of the contract:
   *
   * - the identity, the owner and the session are proved first, so a caller that is
   *   not allowed to write learns nothing at all — not even whether a receipt exists;
   * - the receipt of an earlier request is then looked up BEFORE the current snapshot
   *   is resolved again. An exact replay therefore returns THAT answer even when the
   *   project has moved on since, and a different body under the same key is an
   *   `IDEMPOTENCY_CONFLICT` and not a revision conflict;
   * - only a request that was never answered resolves the current snapshot, and the
   *   transaction that writes it re-reads the pointer and the receipt again.
   *
   * TWO further proofs stand at the LOCK BOUNDARY, inside the transaction and before
   * the receipt is read:
   *
   * - the session is proved again, right after the write lock was taken. A request
   *   that waited for the lock and lost its session while it waited learns neither
   *   the stored answer nor anything else, and it writes nothing;
   * - a stored answer is returned only to the principal the receipt was written for,
   *   and only for the same request digest. The key is scoped to the project, so two
   *   principals of one project can name it, and the second one is refused.
   */
  async createFeedback(
    input: FeedbackCreateInput,
    principal: Nl013Principal,
    assertSessionCurrent?: () => void,
  ): Promise<FeedbackCreateOutput> {
    const request = validateAgentRouteInput('feedback.create', input);
    this.#requireTrustedUi(principal);
    this.#assertOwner(request.project_id, principal.principal_id);
    if (request.body.trim().length === 0) {
      throw new ProductError('INVALID_REQUEST', 'The feedback carries no text');
    }
    if (codePoints(request.body) > NL013_MAX_BODY_CODE_POINTS) {
      throw new ProductError('INVALID_REQUEST', 'The feedback is longer than this Host accepts');
    }
    const digest = contentDigest(request);
    const feedbackId = `feedback-${randomUUID()}`;
    const scope = { kind: 'project' as const, project_id: request.project_id };

    // The session is proved before the receipt is looked up: a session that ended
    // answers nothing, not even the answer of an earlier request.
    this.#assertSession(principal, assertSessionCurrent);

    // The receipt is looked up BEFORE the current snapshot is resolved again. The
    // answer of an answered request is that answer, whatever the project did since.
    //
    // The session is proved AGAIN inside the transaction, right after the write lock
    // was taken and BEFORE the receipt is read. A request that WAITED for the lock
    // must learn neither the stored answer nor anything else when its session ended
    // while it waited. The check before the transaction is defence in depth; this one
    // is the check at the lock boundary, and it is the one that decides.
    const replay = await this.#repository.transaction((tx) => {
      this.#assertSession(principal, assertSessionCurrent);
      return tx.recallIdempotency(scope, NL013_OPERATIONS.feedbackCreate, request.meta.idempotency_key);
    });
    if (replay !== null) {
      this.#assertReplayable(replay.receipt, digest, principal);
      return validateAgentRouteOutput('feedback.create', replay.response) as FeedbackCreateOutput;
    }

    const prepared = await this.#facts.prepare(request.project_id, request.run_id, principal.principal_id);
    try {
      const built = buildChapterIndex(prepared.facts);
      if (built.state === 'refused') {
        throw new ProductError('REVISION_CONFLICT', 'The current facts cannot be projected', {
          details: { reason: built.reason },
        });
      }
      const index = built.index;
      if (
        request.snapshot_id !== index.snapshot_id ||
        request.source_digest !== index.source_digest ||
        request.revision !== index.revision
      ) {
        throw new ProductError('REVISION_CONFLICT', 'The request is bound to another revision', {
          details: {
            expected_revision: index.revision,
            received_revision: request.revision,
          },
        });
      }
      const anchor = feedbackAnchorFact({
        anchor_id: feedbackId,
        body: request.body,
        created_at: this.#now().toISOString(),
        target: request.target,
        index,
      });
      if (anchor.state === 'refused') {
        throw new ProductError('INVALID_REQUEST', 'The feedback names no target of this revision', {
          details: { reason: anchor.reason },
        });
      }
      // The window the race test uses: the facts are prepared, the transaction is not
      // taken yet, and a new snapshot can be committed in between.
      this.#hooks.afterPrepare?.();
      return await this.#repository.transaction((tx) => {
        // The session is proved FIRST inside the transaction: the write lock was
        // taken just now, and a request that waited for it must learn neither the
        // stored answer nor anything else when its session ended while it waited.
        // The receipt is read only after that proof, never before it.
        this.#assertSession(principal, assertSessionCurrent);
        const stored = tx.recallIdempotency(scope, NL013_OPERATIONS.feedbackCreate, request.meta.idempotency_key);
        if (stored !== null) {
          this.#assertReplayable(stored.receipt, digest, principal);
          return validateAgentRouteOutput('feedback.create', stored.response) as FeedbackCreateOutput;
        }
        // The session is proved AGAIN before the write: the facts were prepared
        // asynchronously, and a session that ended in that window writes nothing.
        this.#assertSession(principal, assertSessionCurrent);
        // The current pointer is re-read INSIDE the transaction: this is the
        // linearization point of the write and of the current-snapshot check.
        const commit = this.#revisions.activeCommit(request.project_id);
        if (
          commit === undefined ||
          commit.revision !== index.revision ||
          commit.snapshot_id !== index.snapshot_id ||
          commit.source_digest !== index.source_digest
        ) {
          throw new ProductError('REVISION_CONFLICT', 'The project moved on since the feedback was prepared');
        }
        const createdAt = this.#now().toISOString();
        this.#revisions.compose((db) => {
          insertFeedbackFact(db, {
            project_id: request.project_id,
            feedback_id: feedbackId,
            run_id: request.run_id,
            snapshot_id: index.snapshot_id,
            source_digest: index.source_digest,
            revision: index.revision,
            target_json: JSON.stringify(request.target),
            observed_start_frame: anchor.anchor.observed_start_frame,
            observed_end_frame_exclusive: anchor.anchor.observed_end_frame_exclusive,
            body: request.body,
            body_sha256: sha256Hex(request.body),
            request_digest: digest,
            created_by: principal.principal_id,
            created_at: createdAt,
          });
        });
        const response: FeedbackCreateOutput = {
          item: {
            feedback: {
              feedback_id: feedbackId,
              project_id: request.project_id,
              run_id: request.run_id,
              snapshot_id: index.snapshot_id,
              source_digest: index.source_digest,
              revision: index.revision,
              target: request.target,
              observed_start_frame: anchor.anchor.observed_start_frame,
              observed_end_frame_exclusive: anchor.anchor.observed_end_frame_exclusive,
              body: request.body,
              created_by: principal.principal_id,
              created_at: createdAt,
            },
            resolution: null,
          },
        };
        tx.recordIdempotency(
          scope,
          NL013_OPERATIONS.feedbackCreate,
          request.meta.idempotency_key,
          this.#receipt(NL013_OPERATIONS.feedbackCreate, request, digest, principal),
          response,
        );
        return response;
      });
    } finally {
      prepared.release();
    }
  }

  /* ------------------------------------------------------------------------------------ */
  /* The feedback resolution                                                               */
  /* ------------------------------------------------------------------------------------ */

  /**
   * One immutable resolution fact.
   *
   * The original fact is never touched, and a feedback that is already resolved is
   * refused instead of being resolved twice. Nothing but the resolution fact and the
   * idempotency receipt is written: the project pointer, the revision, the snapshot,
   * the run state and the gates are not moved by a resolution.
   *
   * Only the AUTHOR of the feedback may resolve it: the ownership of the project is
   * proved first, and the author is proved inside the transaction that holds the
   * receipt lookup and the write. A principal that is not the author is refused
   * without learning whether the feedback exists, and it writes neither a resolution
   * nor a receipt. The exact replay of the author's own resolution still answers with
   * the original response.
   */
  async resolveFeedback(
    input: FeedbackResolveInput,
    principal: Nl013Principal,
    assertSessionCurrent?: () => void,
  ): Promise<FeedbackResolveOutput> {
    const request = validateAgentRouteInput('feedback.resolve', input);
    this.#requireTrustedUi(principal);
    this.#assertOwner(request.project_id, principal.principal_id);
    const note = request.resolution_note ?? null;
    if (note !== null && codePoints(note) > NL013_MAX_NOTE_CODE_POINTS) {
      throw new ProductError('INVALID_REQUEST', 'The resolution note is longer than this Host accepts');
    }
    const digest = contentDigest(request);
    const resolutionId = `resolution-${randomUUID()}`;
    const scope = { kind: 'project' as const, project_id: request.project_id };

    // The session is proved before the receipt is looked up and before anything is
    // written: a session that ended writes neither the resolution nor the receipt.
    this.#assertSession(principal, assertSessionCurrent);

    return await this.#repository.transaction((tx) => {
      // The session is proved FIRST inside the transaction: the write lock was taken
      // just now, and a request that waited for it must learn neither the stored
      // answer nor anything else when its session ended while it waited. The receipt
      // is read only after that proof, never before it.
      this.#assertSession(principal, assertSessionCurrent);
      const stored = tx.recallIdempotency(scope, NL013_OPERATIONS.feedbackResolve, request.meta.idempotency_key);
      if (stored !== null) {
        this.#assertReplayable(stored.receipt, digest, principal);
        return validateAgentRouteOutput('feedback.resolve', stored.response) as FeedbackResolveOutput;
      }
      const fact = this.#revisions.compose((db) => readFeedbackFact(db, request.project_id, request.feedback_id));
      if (fact === null) {
        throw new ProductError('NOT_FOUND', 'No such feedback');
      }
      // The ownership of the project is NOT enough: only the AUTHOR of the feedback
      // may resolve it. A principal that is not the author learns nothing at all —
      // the refusal is the refusal of a feedback that is not there.
      this.#assertAuthor(fact, principal);
      const existing = this.#revisions.compose((db) =>
        readFeedbackResolution(db, request.project_id, request.feedback_id),
      );
      if (existing !== null) {
        throw new ProductError('REVISION_CONFLICT', 'The feedback is already resolved');
      }
      // The session is proved AGAIN at the write boundary of the resolution.
      this.#assertSession(principal, assertSessionCurrent);
      const resolvedAt = this.#now().toISOString();
      this.#revisions.compose((db) => {
        insertFeedbackResolution(db, {
          project_id: request.project_id,
          resolution_id: resolutionId,
          feedback_id: request.feedback_id,
          resolved_by: principal.principal_id,
          resolved_at: resolvedAt,
          note,
        });
      });
      const response: FeedbackResolveOutput = {
        item: {
          feedback: wireFact(fact),
          resolution: {
            resolution_id: resolutionId,
            project_id: request.project_id,
            feedback_id: request.feedback_id,
            resolved_by: principal.principal_id,
            resolved_at: resolvedAt,
            note,
          },
        },
      };
      tx.recordIdempotency(
        scope,
        NL013_OPERATIONS.feedbackResolve,
        request.meta.idempotency_key,
        this.#receipt(NL013_OPERATIONS.feedbackResolve, request, digest, principal),
        response,
      );
      return response;
    });
  }

  /* ------------------------------------------------------------------------------------ */
  /* The internals                                                                         */
  /* ------------------------------------------------------------------------------------ */

  /** How many facts and resolutions a project holds. The zero-write proofs read this. */
  counts(projectId: string): { facts: number; resolutions: number } {
    return this.#revisions.compose((db) => ({
      facts: countFeedbackFacts(db, projectId),
      resolutions: countFeedbackResolutions(db, projectId),
    }));
  }

  #requireTrustedUi(principal: Nl013Principal): void {
    if (principal.channel !== 'trusted_ui') {
      throw new ProductError('UNAUTHORIZED', 'This route needs a trusted user session');
    }
  }

  /**
   * The current-session guard of the writes.
   *
   * Two proofs are used, and both belong to the composition: the gateway's own
   * in-process check, when the call came through the trusted UI, and the Host's session
   * port. Neither of them reads a field of the request, and neither of them is a
   * second authorization kept by this service.
   */
  #assertSession(principal: Nl013Principal, assertSessionCurrent?: () => void): void {
    assertSessionCurrent?.();
    this.#assertSessionCurrent?.(principal);
  }

  #limit(value: number | string | null | undefined): number {
    if (value === null || value === undefined) return NL013_DEFAULT_LIMIT;
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw new ProductError('INVALID_REQUEST', 'The limit is not a number of facts');
    }
    if (parsed > NL013_MAX_LIMIT) {
      throw new ProductError('INVALID_REQUEST', 'The limit is larger than this Host answers at once');
    }
    return parsed;
  }

  /**
   * The receipt is the answer of the principal that wrote it.
   *
   * TWO bindings are proved before a stored response is returned: the request digest
   * (the key was used with another request) and the principal of the receipt (the key
   * was used by another principal). The idempotency key is scoped to the PROJECT, so
   * two principals of one project can name the same key, and the second one must
   * never be answered with the first one's response.
   *
   * The principal is proved FIRST: a receipt of another principal is not the caller's
   * answer, whatever the body of the request was.
   */
  #assertReplayable(
    stored: ProductIdempotencyReceipt,
    digest: string,
    principal: Nl013Principal,
  ): void {
    if (stored.principal_id !== principal.principal_id) {
      throw new ProductError('UNAUTHORIZED', 'This idempotency key is not available to this principal');
    }
    if (stored.request_digest !== digest) {
      throw new ProductError('IDEMPOTENCY_CONFLICT', 'This idempotency key was used with a different request');
    }
  }

  /**
   * Only the author of a feedback may resolve it.
   *
   * The ownership of the project is not enough: the resolution of a feedback is the
   * author's own answer about their own note. A principal that is not the author is
   * refused with the refusal of a feedback that is not there, so that it cannot tell
   * the two apart, and it writes neither a resolution nor a receipt.
   */
  #assertAuthor(fact: Nl013FeedbackFactRow, principal: Nl013Principal): void {
    if (fact.created_by !== principal.principal_id) {
      throw new ProductError('NOT_FOUND', 'No such feedback');
    }
  }

  #receipt(
    operation: string,
    request: { project_id: string; meta: { idempotency_key: string; correlation_id: string } },
    digest: string,
    principal: Nl013Principal,
  ): ProductIdempotencyReceipt {
    return {
      operation,
      principal_id: principal.principal_id,
      project_id: request.project_id,
      idempotency_key: request.meta.idempotency_key,
      request_digest: digest,
      correlation_id: request.meta.correlation_id,
    };
  }

  /** The resolution of one fact, or null. The state is DERIVED, never stored twice. */
  #resolutionOf(fact: Nl013FeedbackFactRow): FeedbackResolution | null {
    const resolution = this.#revisions.compose((db) =>
      readFeedbackResolution(db, fact.project_id, fact.feedback_id),
    );
    return resolution === null ? null : wireResolution(resolution);
  }

  /**
   * The facts of the CURRENT committed snapshot.
   *
   * The pointer is read AFTER the preparation and never before it: a header that was
   * sampled before an asynchronous preparation can name another snapshot than the
   * one the facts came from, and the two must never be mixed. When the pointer moved
   * while the facts were prepared, the facts are prepared once more, so that the
   * answer belongs to the pointer that is current when it is given.
   *
   * The retry is BOUNDED, and the pointer is checked again after it. A facts set
   * that still does not bind to the pointer is NOT the current one, and a stale
   * index must never be reported as the current one: the prepared resources are
   * released and the read refuses with `REVISION_CONFLICT`. The frozen refusal set
   * has no reason for a pointer that keeps moving, and none is invented here.
   */
  async #prepareCurrent(
    projectId: string,
    runId: string,
    principalId: string,
  ): Promise<PreparedChapterFacts> {
    let prepared = await this.#facts.prepare(projectId, runId, principalId);
    if (this.#bindsCurrentPointer(projectId, prepared.facts)) return prepared;
    prepared.release();
    prepared = await this.#facts.prepare(projectId, runId, principalId);
    if (this.#bindsCurrentPointer(projectId, prepared.facts)) return prepared;
    // The bounded retry is over and the pointer STILL does not name these facts.
    // The prepared resources are released — once for this set, like every other —
    // and the read refuses: an index of a snapshot that is no longer the current
    // one is not answered as the current one.
    prepared.release();
    throw new ProductError(
      'REVISION_CONFLICT',
      'The committed pointer moved while the facts were prepared',
      { details: { project_id: projectId, run_id: runId } },
    );
  }

  /** Whether the facts come from the snapshot the pointer names right now. */
  #bindsCurrentPointer(projectId: string, facts: ChapterFactsInput): boolean {
    const identity = identityOf(facts.snapshot_id, facts.revision, facts.source_digest);
    if (identity === null) return false;
    const commit = this.#revisions.activeCommit(projectId);
    if (commit === undefined) return false;
    return (
      commit.snapshot_id === identity.snapshot_id &&
      commit.revision === identity.project_revision &&
      commit.source_digest === identity.source_digest
    );
  }

  /** The identity of the committed snapshot the pointer names right now. */
  #currentIdentity(projectId: string): CommittedIdentity | null {
    const commit = this.#revisions.activeCommit(projectId);
    if (commit === undefined) return null;
    return identityOf(commit.snapshot_id, commit.revision, commit.source_digest);
  }

  /**
   * The current projection of one run.
   *
   * The facts are read from the committed bytes of the CURRENT snapshot. When they
   * cannot be rebuilt, the projection keeps the identity of the committed snapshot
   * the attempt was made against and reports the anchor as stale with the EXACT
   * reason — the reason the frozen refusal set names for that failure, and not
   * `source_missing` for every failure there is.
   */
  async #projection(projectId: string, runId: string, principalId: string): Promise<RunProjection> {
    let prepared: PreparedChapterFacts;
    try {
      prepared = await this.#prepareCurrent(projectId, runId, principalId);
    } catch (error) {
      // The failures of the SOURCE are expected and they are named. A failure that
      // names none is an error of the Host, and it is never answered as a missing
      // source. A run that is gone is an absence: the facts of that run cannot be
      // prepared, and the anchor is stale with that reason.
      const reason =
        sourceRefusalReason(error) ?? (error instanceof ChapterRunMissing ? 'source_missing' : null);
      if (reason === null) throw error;
      return { index: null, reason, identity: this.#currentIdentity(projectId) };
    }
    try {
      const built = buildChapterIndex(prepared.facts);
      const factsIdentity = identityOf(
        prepared.facts.snapshot_id,
        prepared.facts.revision,
        prepared.facts.source_digest,
      );
      if (built.state === 'refused') {
        // The facts named a committed snapshot and could not be projected: the
        // header names THAT snapshot, and the reason is the one the facts refused
        // with.
        return {
          index: null,
          reason: built.reason,
          identity: factsIdentity ?? this.#currentIdentity(projectId),
        };
      }
      const index = built.index;
      return {
        index,
        reason: null,
        // The header is the identity of the index the anchor was resolved against:
        // one snapshot, one revision, one digest, and nothing else.
        identity: identityOf(index.snapshot_id, index.revision, index.source_digest) ?? factsIdentity,
      };
    } finally {
      prepared.release();
    }
  }

  /** The wire projection of one anchor: the exact segments, or a named stale reason. */
  #anchorResolution(fact: Nl013FeedbackFactRow, projection: RunProjection): AnchorResolutionWire {
    const anchor: FeedbackAnchorFact = {
      anchor_id: fact.feedback_id,
      project_id: fact.project_id,
      snapshot_id: fact.snapshot_id,
      source_digest: fact.source_digest,
      revision: fact.revision,
      target: JSON.parse(fact.target_json) as FeedbackAnchorTarget,
      observed_start_frame: fact.observed_start_frame,
      observed_end_frame_exclusive: fact.observed_end_frame_exclusive,
      body: fact.body,
      state: 'open',
      created_at: fact.created_at,
    };
    const resolution: AnchorResolution = resolveAnchor(
      anchor,
      projection.index === null
        ? { state: 'refused', reason: projection.reason ?? 'source_missing', detail: '' }
        : { state: 'ok', index: projection.index },
    );
    if (resolution.state === 'stale') {
      return { state: 'stale', feedback_id: fact.feedback_id, reason: resolution.reason };
    }
    return {
      state: 'resolved',
      feedback_id: fact.feedback_id,
      chapter_key: resolution.chapter_key,
      chapter_ordinal: resolution.chapter_ordinal,
      paragraph_ids: [...resolution.paragraph_ids],
      shot_ids: [...resolution.shot_ids],
      scene_ids: [...resolution.scene_ids],
      clip_ids: [...resolution.clip_ids],
      start_frame: resolution.start_frame,
      end_frame_exclusive: resolution.end_frame_exclusive,
      segments: resolution.segments.map((segment) => ({
        start_frame: segment.start_frame,
        end_frame_exclusive: segment.end_frame_exclusive,
        shot_ids: [...segment.shot_ids],
      })),
      envelope_relocated: resolution.envelope_relocated,
      same_source_digest: resolution.same_source_digest,
    };
  }
}

/** The wire shape of the chapter index. The arrays are copied, never shared. */
function wireIndex(index: HostChapterIndex): WireChapterIndex {
  return {
    format: index.format,
    project_id: index.project_id,
    snapshot_id: index.snapshot_id,
    source_digest: index.source_digest,
    revision: index.revision,
    fps: index.fps,
    frame_count: index.frame_count,
    chapters: index.chapters.map((chapter) => ({
      chapter_key: chapter.chapter_key,
      ordinal: chapter.ordinal,
      paragraph_ids: [...chapter.paragraph_ids],
      shot_ids: [...chapter.shot_ids],
      scene_ids: [...chapter.scene_ids],
      start_frame: chapter.start_frame,
      end_frame_exclusive: chapter.end_frame_exclusive,
      contiguous: chapter.contiguous,
    })),
    paragraphs: index.paragraphs.map((paragraph) => ({
      paragraph_id: paragraph.paragraph_id,
      chapter_key: paragraph.chapter_key,
      shot_ids: [...paragraph.shot_ids],
      start_frame: paragraph.start_frame,
      end_frame_exclusive: paragraph.end_frame_exclusive,
    })),
    shots: index.shots.map((shot) => ({
      shot_id: shot.shot_id,
      paragraph_id: shot.paragraph_id,
      clip_ids: [...shot.clip_ids],
      start_frame: shot.start_frame,
      end_frame_exclusive: shot.end_frame_exclusive,
      scene_id: shot.scene_id,
    })),
    unassigned_paragraph_ids: [...index.unassigned_paragraph_ids],
    consumer_graph: index.consumer_graph,
  };
}

/** The wire shape of one stored fact. */
function wireFact(fact: Nl013FeedbackFactRow): FeedbackFact {
  return {
    feedback_id: fact.feedback_id,
    project_id: fact.project_id,
    run_id: fact.run_id,
    snapshot_id: fact.snapshot_id,
    source_digest: fact.source_digest,
    revision: fact.revision,
    target: JSON.parse(fact.target_json) as FeedbackAnchorTarget,
    observed_start_frame: fact.observed_start_frame,
    observed_end_frame_exclusive: fact.observed_end_frame_exclusive,
    body: fact.body,
    created_by: fact.created_by,
    created_at: fact.created_at,
  };
}

/** The wire shape of one stored resolution. */
function wireResolution(resolution: Nl013FeedbackResolutionRow): FeedbackResolution {
  return {
    resolution_id: resolution.resolution_id,
    project_id: resolution.project_id,
    feedback_id: resolution.feedback_id,
    resolved_by: resolution.resolved_by,
    resolved_at: resolution.resolved_at,
    note: resolution.note,
  };
}

/** The item shape of one fact and its resolution. */
export function feedbackItem(
  fact: Nl013FeedbackFactRow,
  resolution: Nl013FeedbackResolutionRow | null,
): FeedbackItem {
  return { feedback: wireFact(fact), resolution: resolution === null ? null : wireResolution(resolution) };
}
