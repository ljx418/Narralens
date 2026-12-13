import type { CoverBinding, ExecutionBinding, Ref, ReviewDecisionInput, ReviewPackage } from '../../contracts/agent-driven-types.js';
import { canonicalDigest } from '../creative/digest.js';
import { ProductError, type TrustedCallerContext } from '../creative/trusted-context.js';
import type {
  ProductRepository,
  ProductTransaction,
  ReviewRequestRecord,
  RunCheckpointPackage,
  RunRecord,
} from '../creative/product-repository.js';
import type {
  CoverPackagingAuthority,
  FixedWorkflowService,
  ReviewDecisionGuard,
} from '../creative/fixed-workflow-service.js';
import type { CreativeProjectAuthority } from './creative-project-authority.js';
import type { RevisionStore } from '../projects/revision-store.js';
import type { CreatedSourceFact } from '../projects/project-creation-store.js';
import type { VerifiedNativeFactsLease } from './committed-snapshot-authority.js';
import {
  assertCoverProducerLineage,
  coverPackagePromise,
  coverPackagePromiseDigest,
  readCoverAdoptionBaseline,
  type CoverAdoptionBaseline,
} from '../media/project-cover-adoption-authority.js';
import {
  deriveProjectCoverBinding,
  projectCoverBinding,
  projectCoverCandidateSetDigest,
  readCoverAdoptionFacts,
} from '../media/project-cover-adoption.js';
import {
  projectCoverRefusalCode,
  readProjectCoverCandidates,
  type ProjectCoverCandidate,
  type ProjectCoverResolver,
} from '../media/project-cover-candidate.js';
import {
  coverCandidateRef,
  openCoverCandidateMedia,
  type CoverCandidateFacts,
  type CoverCandidateMediaHandle,
} from '../media/project-cover-candidate-read.js';
import {
  verifyCoverDecision,
  type CoverDecisionEvidence,
  type CoverDecisionRefusal,
} from '../media/project-cover-decision-guard.js';
import {
  produceAdoptedCoverFrames,
  COVER_GENERATION_COUNT,
  type CoverFrameProduction,
} from '../media/project-cover-frame-production.js';
import {
  COVER_PACKAGE_VERSION,
  coverPackagePublication,
  publishCoverCandidateSetVersion,
} from '../media/project-cover-package-publication.js';

/**
 * THE PERSONAL COVER PACKAGING CAPABILITY (NL-010 · personal-short-film).
 *
 * This is the **Host-private** side of the independent cover review package. It adds no
 * route of its own to the public contract, no second review state machine and no second
 * Job ledger: it reuses the existing `ReviewPackage.kind = "cover"`, the existing
 * candidate media, the existing decision path and the existing frozen cover binding.
 *
 * **WHAT IS NEW HERE, AND WHY IT IS NOT A NEW MECHANISM.**
 *
 * The legacy cover chain is anchored on a **gate**: `RunGate.cover` points at the cover
 * package, the decision is verified against that gate, and the frozen cover is derived
 * from the accepted gate. The personal short film profile has **no cover gate** and
 * must not grow one (MAIN ruling §2): its cover package is **project-scoped and
 * gate-neutral**. So the anchor of the personal chain is a different fact, and this
 * module owns that fact:
 *
 * - the **package** is the run's own cover review package, recorded in the run's
 *   checkpoint (`review_packages`, kind `cover`) and in `review_request`;
 * - the **authorization** of a decision is proved from the run's OWN facts: the personal
 *   profile, a live run, the `sample` accepted by a trusted `accept_and_adopt`, the
 *   `adoption` accepted, the committed snapshot/source still being that adoption, the
 *   owner of the project, and the ONE candidate PNG the decision names.
 *
 * **THE MODE IS NEVER A CALLER'S WORD.** There is no `gate_neutral` flag anywhere: the
 * personal behaviour is derived from the persisted run record (its template) and from
 * the facts that record proves, and every refusal happens before the first write.
 *
 * The legacy gate-based chain is untouched: a legacy cover package still needs its
 * `RunGate.cover`, and its decision is still verified by the legacy guard.
 */

/** The ports of the capability: the real authorities, never a row read. */
export interface CoverPackagingPorts {
  /** The real product repository: the workflow rows of this Host's own database. */
  readonly repository: ProductRepository;
  /** The real project authority: the owner check and the immutable bodies. */
  readonly authority: CreativeProjectAuthority;
  /** The real revision store: the committed source and the adoption facts. */
  readonly revisions: RevisionStore;
  /** The real creation store: the geometry of the adopted source. */
  readonly creation: {
    sourceFact(project_id: string, snapshot_id: string): CreatedSourceFact | null;
  };
  /** The real committed snapshot authority: the film's own clips, plan and rights. */
  readonly native: {
    acquireNativeFacts(
      project_id: string,
      transaction_id: string,
      principal_id: string,
    ): Promise<VerifiedNativeFactsLease>;
  };
  /** The real local asset registry: the owner, the trust and the re-hash of the bytes. */
  readonly resolver: ProjectCoverResolver;
  /**
   * The PRIVATE, EXPLICITLY AUTHORISED WRITE ROOT of the candidate production.
   *
   * It is never the read root and never a derived fallback: a Host that was not given a
   * writable purpose root has no production, and the request refuses itself.
   */
  readonly private_candidate_root: string | null;
  /** Every root a candidate may live in: the read root and the write root. */
  readonly private_candidate_roots: readonly string[];
  /** Whether this Host may PRODUCE new cover candidates. */
  readonly may_produce: boolean;
  /** Whether this Host may DERIVE new cover bindings. */
  readonly may_issue: boolean;
}

/** The Host-derived facts of one personal cover packaging context. */
export interface PersonalCoverContext {
  readonly project_id: string;
  readonly run_id: string;
  readonly principal_id: string;
  /** The run, read in the caller's own transaction. */
  readonly run: RunRecord;
  /** The ADOPTION that is current: the committed source the cover is taken out of. */
  readonly baseline: CoverAdoptionBaseline;
  /**
   * THE PRODUCER'S OWN EXECUTION: the durable attempt of this run whose committed
   * output the cover was taken from. It is the adoption's own fact, never a caller's.
   */
  readonly execution: ExecutionBinding;
}

const stale = (message: string) => new ProductError('REVIEW_STALE', message);
const notFound = (message: string) => new ProductError('NOT_FOUND', message);
const blocked = (message: string) => new ProductError('RUN_GATE_BLOCKED', message);
const unavailable = (message: string) => new ProductError('CAPABILITY_UNAVAILABLE', message);

/** The run states a cover may not be opened on: the run is over. */
const TERMINAL_RUN_STATES: readonly string[] = ['completed', 'failed', 'cancelled'];

/** The operation the cover package request is recorded under. */
export const COVER_PACKAGING_OPERATION = 'cover.packaging.request';

/**
 * THE ID OF A PERSONAL COVER PACKAGE.
 *
 * The identity is derived from the candidate set (whose own id is derived from the
 * bytes it was compiled from), the run and the attempt: the same run asking twice for
 * the same cover asks for the SAME package, so the second request is a replay and not
 * a second package.
 */
export function personalCoverPackageId(candidateSetId: string, runId: string, attempt: number): string {
  const suffix = canonicalDigest({ run_id: runId, attempt }).slice(0, 8);
  const id = `cover_pkg_${candidateSetId}_${suffix}`;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id)) {
    throw unavailable('The cover package identity is not usable.');
  }
  return id;
}

/**
 * Read the facts of the personal cover packaging context, INSIDE the caller's
 * transaction.
 *
 * The order is the order of the facts, and every refusal happens before a write:
 *
 * 1. the RUN — it has to exist, it has to be the personal short film profile (the
 *    research profile refuses covers here, and the legacy profile keeps its own gate
 *    rules), and it has to be a run that is still executable: a terminal or a stale run
 *    is never implicitly reopened;
 * 2. the OWNER — the project belongs to the principal that asks for the cover;
 * 3. the SAMPLE — accepted by a TRUSTED `accept_and_adopt`: the review is accepted, the
 *    decision is the trusted UI's, and the adoption of that sample is registered;
 * 4. the ADOPTION — the run's own adoption gate is accepted;
 * 5. the ADOPTION THAT IS CURRENT — the committed snapshot and the source are still the
 *    ones that adoption froze, and the adoption belongs to THIS run, this scope and
 *    this input.
 */
export function readPersonalCoverContext(input: {
  readonly ports: CoverPackagingPorts;
  readonly tx: ProductTransaction;
  readonly project_id: string;
  readonly run_id: string;
  readonly principal_id: string;
}): PersonalCoverContext {
  const projectId = input.project_id;
  const runId = input.run_id;
  const run = input.tx.get('run', { project_id: projectId, run_id: runId });
  if (run === null) throw notFound('No such run');
  if (run.template_id === 'personal-research-film') {
    throw unavailable('Cover review is outside the research profile');
  }
  if (run.template_id !== 'personal-short-film') {
    throw unavailable('This cover entry is outside the personal short film profile');
  }
  if (TERMINAL_RUN_STATES.includes(run.state)) {
    throw stale('The run is no longer executable.');
  }
  // THE OWNER: the project belongs to the principal that asks for the cover.
  input.ports.authority.assertOwner(projectId, input.principal_id);
  // THE SAMPLE, ACCEPTED BY A TRUSTED accept_and_adopt.
  const sample = run.checkpoint_json.gates.find((gate) => gate.kind === 'sample');
  if (sample === undefined || sample.state !== 'accepted'
    || typeof sample.review_package_id !== 'string' || sample.review_package_id.length === 0) {
    throw blocked('The sample of this run was not accepted.');
  }
  const sampleReview = input.tx.get('review_request', {
    project_id: projectId,
    run_id: runId,
    review_id: sample.review_package_id,
  });
  if (sampleReview === null || sampleReview.state !== 'accepted') {
    throw stale('The sample of this run was not accepted.');
  }
  const sampleDecisions = input.tx
    .list('content_decision', { project_id: projectId, run_id: runId })
    .filter((decision) => decision.review_id === sample.review_package_id);
  if (sampleDecisions.length !== 1 || sampleDecisions[0]!.choice !== 'accepted'
    || sampleDecisions[0]!.channel !== 'trusted_ui') {
    throw stale('The sample of this run was not accepted on the trusted surface.');
  }
  // THE ADOPTION of that sample: the confirmation the `accept_and_adopt` registered.
  const adoptions = input.tx
    .list('trusted_confirmation', { project_id: projectId, run_id: runId })
    .filter((confirmation) => confirmation.review_id === sample.review_package_id
      && confirmation.purpose === 'change.approve');
  if (adoptions.length !== 1) {
    throw blocked('The sample of this run was not adopted.');
  }
  if (adoptions[0]!.channel !== 'trusted_ui'
    || adoptions[0]!.authenticated_actor !== sampleDecisions[0]!.actor_id) {
    throw stale('The sample of this run was not adopted on the trusted surface.');
  }
  // THE ADOPTION GATE of the run itself.
  const adoption = run.checkpoint_json.gates.find((gate) => gate.kind === 'adoption');
  if (adoption === undefined || adoption.state !== 'accepted') {
    throw blocked('The adoption of this run was not accepted.');
  }
  // THE ADOPTION THAT IS CURRENT, and it has to be THIS run's.
  const baseline = readCoverAdoptionBaseline({ revisions: input.ports.revisions, project_id: projectId });
  const producer = baseline.producer_execution;
  const execution: ExecutionBinding = {
    run_id: run.run_id,
    plan_version: 1,
    step_id: producer.step_id,
    attempt: producer.attempt,
    input_digest: run.scope_json.input_digest,
    run_scope_digest: run.run_scope_digest,
    authorization_id: producer.authorization_id,
  };
  // THE PRODUCER'S LINEAGE IS THIS RUN'S: an adoption of another Run, of another scope
  // or of another input is a different lineage, however identical the bytes are.
  assertCoverProducerLineage(baseline, execution);
  return {
    project_id: projectId,
    run_id: runId,
    principal_id: input.principal_id,
    run,
    baseline,
    execution,
  };
}

/**
 * WHAT THE RUN'S OWN COVER PACKAGES SAY ABOUT THE PICTURES THAT WERE ALREADY SHOWN.
 *
 * The generation of the next request is derived from the run's OWN records: the number
 * of cover packages it has already published, and the decision of the LAST one. Only a
 * review that asked for changes opens the next generation — an accepted or a rejected
 * cover leaves the first generation the current one, and the request is then the exact
 * replay of it.
 *
 * The used positions and the used digests are the record of what the human has already
 * seen. A generation that would show one of those pictures again is not a new cover.
 */
export interface PersonalCoverHistory {
  /** The number of cover packages the run has already published. */
  readonly published: number;
  /** The generation this request is: 0 for the first one, N after N changes asked for. */
  readonly generation: number;
  /** The cover package the new generation follows, when there is one. */
  readonly previous_package_id: string | null;
  /** The frame positions every earlier generation used. */
  readonly used_frame_indices: readonly number[];
  /** The digests of every picture every earlier generation showed. */
  readonly used_sha256s: readonly string[];
}

/** ONE COVER PACKAGE OF A RUN, WITH THE FACTS THAT ATTRIBUTE IT. */
interface PersonalCoverAttribution {
  /** The run's own checkpoint entry of the package. */
  readonly entry: RunCheckpointPackage;
  /** The durable review request of the package. */
  readonly review: ReviewRequestRecord;
  /** The immutable body of the package. */
  readonly document: ReviewPackage;
  /** The candidate set the package names, by reference. */
  readonly candidate_set: Ref;
}

/**
 * ATTRIBUTE THE COVER PACKAGES OF A RUN TO THE ADOPTION THAT IS CURRENT NOW.
 *
 * Every fact is the run's own: the checkpoint entries of its cover packages, their
 * review requests, their immutable bodies and the candidate sets they name. Nothing is
 * taken from the caller.
 *
 * **THE ATTRIBUTION.** The promise of a cover package is recomputed over the adoption
 * that is current now, and a package that was promised over ANOTHER adoption does not
 * match: it belongs to another history, so it neither opens a generation nor consumes
 * an alternative position. A run that changed its source and formed a new adoption
 * therefore starts again at the first generation, and the packages of the old adoption
 * stay exactly as they were.
 *
 * **THE HISTORY FAILS CLOSED.** A cover package whose review request, whose body or
 * whose candidate set is missing is a broken record, and a broken record must not be
 * read as "there was no history": that would reset the generation and publish the very
 * pictures that were already reviewed.
 */
function attributePersonalCoverPackages(input: {
  readonly ports: CoverPackagingPorts;
  readonly tx: ProductTransaction;
  readonly project_id: string;
  readonly run_id: string;
  readonly run: RunRecord;
  readonly baseline: CoverAdoptionBaseline;
}): PersonalCoverAttribution[] {
  const projectId = input.project_id;
  const runId = input.run_id;
  const covers = input.run.checkpoint_json.review_packages.filter((entry) => entry.kind === 'cover');
  const attributed: PersonalCoverAttribution[] = [];
  for (const entry of covers) {
    const review = input.tx.get('review_request', {
      project_id: projectId,
      run_id: runId,
      review_id: entry.package_id,
    });
    if (review === null) {
      throw stale('The cover package of this run has no review request.');
    }
    const body = input.ports.authority.ref(input.tx, projectId, {
      id: review.artifact_id,
      version: review.artifact_version,
      sha256: review.package_digest,
    });
    if (body.namespace !== 'artifact' || body.record.kind !== 'cover') {
      throw notFound('The cover review package body of this run is missing.');
    }
    const document = body.record.content_json as ReviewPackage;
    const set = candidateSetReference(body.record);
    if (set === null) {
      throw notFound('The cover review package of this run names no usable candidate set.');
    }
    let promisedOverThisAdoption = false;
    try {
      const promise = coverPackagePromise({
        baseline: input.baseline,
        run_id: runId,
        plan_version: document.plan_version,
        run_scope_digest: input.run.run_scope_digest,
        input_digest: document.input_digest,
        package_id: document.package_id,
        package_version: document.version,
        candidate_ref: set,
      });
      promisedOverThisAdoption = coverPackagePromiseDigest(promise) === document.output_digest;
    } catch {
      throw stale('The cover review package of this run cannot be attributed to the current adoption.');
    }
    if (!promisedOverThisAdoption) continue;
    attributed.push({ entry, review, document, candidate_set: set });
  }
  return attributed;
}

/**
 * Read the cover history of a run, inside the caller's transaction.
 *
 * The history is the history of the CURRENT ADOPTION: the generations that were shown
 * under it, the pictures they showed, and the decision that opens the next one.
 */
export function readPersonalCoverHistory(input: {
  readonly ports: CoverPackagingPorts;
  readonly tx: ProductTransaction;
  readonly project_id: string;
  readonly run_id: string;
  readonly run: RunRecord;
  /** The adoption that is current now: the one the new package is promised over. */
  readonly baseline: CoverAdoptionBaseline;
}): PersonalCoverHistory {
  const projectId = input.project_id;
  const attributed = attributePersonalCoverPackages(input);
  const used_frame_indices: number[] = [];
  const used_sha256s: string[] = [];
  for (const attribution of attributed) {
    const row = input.tx.get('artifact_version', {
      project_id: projectId,
      artifact_id: attribution.candidate_set.id,
      version: attribution.candidate_set.version,
    });
    if (row === null || row.kind !== 'cover') {
      throw notFound('The cover candidate set of this run is missing.');
    }
    const setDocument = row.content_json as {
      readonly covers?: readonly { readonly sha256?: unknown; readonly frame_index?: unknown }[];
    };
    for (const cover of setDocument.covers ?? []) {
      if (typeof cover.sha256 === 'string') used_sha256s.push(cover.sha256);
      if (typeof cover.frame_index === 'number') used_frame_indices.push(cover.frame_index);
    }
  }
  // THE LAST COVER PACKAGE OF THIS ADOPTION: the checkpoint keeps them in the order
  // they were published, and a decision changes an entry in place.
  const latest = attributed.length === 0 ? null : attributed[attributed.length - 1]!.entry;
  // THE GENERATION. A generation is opened by a cover that was ASKED TO CHANGE, so the
  // number of those decisions under the current adoption IS the generation of the next
  // request. The LATEST package alone cannot say it: the latest one may still be open
  // (its own generation is the one already on the table) or already decided (its
  // generation is the one that is done), and in both cases the key of the request has
  // to be the key of THAT package, so the request REPLAYS it instead of publishing a
  // second copy of the same generation. Counting the modify decisions keeps the key
  // and the pictures in step: the key of the generation N is derived from N modify
  // decisions, whatever the state of the package that follows them.
  const generation = attributed.filter(
    (attribution) => attribution.entry.state === 'changes_requested',
  ).length;
  return {
    published: attributed.length,
    generation,
    previous_package_id: latest?.package_id ?? null,
    used_frame_indices,
    used_sha256s,
  };
}

/** What one cover package request answers. */
export interface PersonalCoverPackageResult {
  readonly format: 'narralens.personal-cover-package@1';
  readonly project_id: string;
  readonly run_id: string;
  readonly package_id: string;
  readonly package_version: number;
  readonly package_digest: string;
  readonly candidate_set_id: string;
  readonly candidate_set_digest: string;
  readonly candidate_set_version: number;
  /**
   * THE GENERATION OF THE REQUEST: 0 for the first cover package of the run, and N
   * after the N-th cover that was asked to change. It is derived by the Host from the
   * run's own decision, never from the caller.
   */
  readonly generation: number;
  /**
   * THE GENERATION THE CANDIDATES WERE COMPILED FROM. It is the generation of the
   * request, unless the generation's own position showed a picture that was already
   * reviewed, in which case the next alternative of the visible window was used.
   */
  readonly candidate_generation: number;
  /** The cover package this one follows, when there is one. */
  readonly previous_package_id: string | null;
}

/**
 * THE IDEMPOTENCY KEY OF ONE PERSONAL COVER PACKAGING REQUEST.
 *
 * It is DERIVED, never taken from a caller: the project, the run, the ADOPTION the
 * request is made against and the GENERATION of the request. No client field can bend
 * it.
 *
 * **THE THREE RULES THIS KEY ENFORCES.**
 *
 * 1. **THE EXACT REPLAY.** The same request against the same adoption and the same
 *    generation returns the original receipt, field for field, and creates no second
 *    package, no second candidate set and no second version. A repeated request is
 *    never a new version.
 * 2. **THE NEXT EXPLICIT REQUEST.** A cover that was ASKED TO CHANGE opens the next
 *    generation: the Host derives the generation from the run's own decision, compiles
 *    the next FIXED alternative of the visible window and publishes a new package
 *    whose candidate set really shows different pictures. The old package stays
 *    immutable beside it, with its own decision and its own state.
 * 3. **A NEW ADOPTION IS A NEW REQUEST.** The candidate set's own identifier is
 *    derived from the asset, the SOURCE DIGEST and the two frame positions, so a new
 *    adoption (a new source digest) yields provably different candidates, a different
 *    candidate set and a new package.
 */
export function personalCoverPackagingKey(
  projectId: string,
  runId: string,
  transactionId: string,
  generation: number,
): string {
  return `cover-packaging-${canonicalDigest({
    project_id: projectId,
    run_id: runId,
    transaction_id: transactionId,
    generation,
  }).slice(0, 32)}`;
}

/**
 * REQUEST ONE PERSONAL COVER PACKAGE.
 *
 * This is the narrow, dedicated entry the workbench uses: it takes the authorized
 * context of the current project and run and nothing else — no path, no candidate id,
 * no digest, no binding, no idempotency key. The project, the principal and the owner
 * session come from the caller that the Host itself built.
 *
 * The order is the order of the facts:
 *
 * 1. the CONTEXT — the run, the trusted sample, the accepted adoption and the
 *    committed source that is still that adoption (all of it read in a transaction);
 * 2. the REPLAY — the request's own derived key is recalled, and a request that was
 *    already answered returns the original receipt and the original answer;
 * 3. the CANDIDATES — the existing media step, really decoded and really written, out
 *    of the adopted source, with NO write transaction open;
 * 4. the PUBLICATION — the candidate set's own immutable row and the review package
 *    written together, in ONE transaction, through the dedicated gate-neutral seam.
 *
 * A refusal writes nothing: the context is read before the media runs, and the
 * publication happens inside the transaction that rolls back on any failure.
 */
export async function requestPersonalCoverPackage(input: {
  readonly ports: CoverPackagingPorts;
  /** The workflow service: the dedicated gate-neutral publication seam. */
  readonly workflow: FixedWorkflowService;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  readonly run_id: string;
  readonly now?: () => Date;
}): Promise<PersonalCoverPackageResult> {
  const ports = input.ports;
  if (!ports.may_produce || ports.private_candidate_root === null) {
    throw unavailable('The cover candidate production is unavailable');
  }
  // 1. THE CONTEXT, in a transaction of its own: the run, the trusted sample, the
  //    accepted adoption and the committed source that is still that adoption — and
  //    the run's own COVER HISTORY, which is the record of the generations the human
  //    has already seen and of the decision that opens the next one.
  const context = await ports.repository.transaction((tx) => {
    const facts = readPersonalCoverContext({
      ports,
      tx,
      project_id: input.project_id,
      run_id: input.run_id,
      principal_id: input.caller.principal_id,
    });
    const history = readPersonalCoverHistory({
      ports,
      tx,
      project_id: input.project_id,
      run_id: input.run_id,
      run: facts.run,
      baseline: facts.baseline,
    });
    return { facts, history };
  });
  const history = context.history;
  // THE REQUEST'S OWN KEY, derived from the project, the run, the adoption and the
  // generation of the request.
  const idempotencyKey = personalCoverPackagingKey(
    context.facts.project_id,
    context.facts.run_id,
    context.facts.baseline.transaction_id,
    history.generation,
  );
  const requestDigest = canonicalDigest({
    project_id: context.facts.project_id,
    run_id: context.facts.run_id,
    operation: COVER_PACKAGING_OPERATION,
    transaction_id: context.facts.baseline.transaction_id,
    generation: history.generation,
  });
  // 2. THE EXACT REPLAY, before anything is produced: the stored receipt answers the
  //    same question with the original answer, field for field.
  const replayed = await ports.repository.transaction((tx) => tx.recallIdempotency(
    { kind: 'project', project_id: input.project_id },
    COVER_PACKAGING_OPERATION,
    idempotencyKey,
  ));
  if (replayed !== null) {
    if (replayed.receipt.request_digest !== requestDigest) {
      throw new ProductError('IDEMPOTENCY_CONFLICT', 'This idempotency key was used with a different request');
    }
    return replayed.response as PersonalCoverPackageResult;
  }
  // 3. THE CANDIDATES, with NO write transaction open.
  const production = await producePersonalCoverGeneration({
    ports,
    caller: input.caller,
    context: context.facts,
    history,
  });
  const packageId = personalCoverPackageId(production.candidate_set_id, context.facts.run_id, context.facts.execution.attempt);
  // 4. THE PUBLICATION, in ONE transaction.
  return await ports.repository.transaction((tx) => {
    const stored = tx.recallIdempotency(
      { kind: 'project', project_id: input.project_id },
      COVER_PACKAGING_OPERATION,
      idempotencyKey,
    );
    if (stored !== null) {
      if (stored.receipt.request_digest !== requestDigest) {
        throw new ProductError('IDEMPOTENCY_CONFLICT', 'This idempotency key was used with a different request');
      }
      return stored.response as PersonalCoverPackageResult;
    }
    const createdAt = (input.now?.() ?? new Date()).toISOString();
    // THE SAME TRANSACTION RE-READS THE FACTS THE REQUEST WAS DERIVED FROM: the run,
    // the adoption that is current now and the cover history of that adoption. A run,
    // an adoption or a decision that moved while the candidates were compiled is not
    // this request — the generation would be another one, and the pictures would be
    // the wrong ones. Nothing is written in that case.
    const runNow = tx.get('run', { project_id: input.project_id, run_id: input.run_id });
    if (runNow === null) throw notFound('No such run');
    const baselineNow = readCoverAdoptionBaseline({
      revisions: ports.revisions,
      project_id: input.project_id,
    });
    if (baselineNow.transaction_id !== context.facts.baseline.transaction_id) {
      throw stale('The adopted source moved while the cover candidates were compiled.');
    }
    const historyNow = readPersonalCoverHistory({
      ports,
      tx,
      project_id: input.project_id,
      run_id: input.run_id,
      run: runNow,
      baseline: baselineNow,
    });
    if (historyNow.generation !== history.generation
      || historyNow.previous_package_id !== history.previous_package_id) {
      throw stale('The cover review history moved while the cover candidates were compiled.');
    }
    // THE CANDIDATE SET'S OWN IMMUTABLE ROW, first: the package never points at a row
    // that does not exist.
    publishCoverCandidateSetVersion(tx, {
      project_id: context.facts.project_id,
      artifact_id: production.publication.artifact_id,
      version: production.publication.artifact_version,
      content_json: production.publication.content_json,
      content_digest: production.publication.content_digest,
      input_digest: context.facts.execution.input_digest,
      created_at: createdAt,
    });
    // THE PROMISE, over the adoption that was proved above and the candidate set that
    // was really compiled. The same promise is recomputed and proved again by the
    // authority inside the write transaction.
    const publication = coverPackagePublication({
      baseline: context.facts.baseline,
      execution: context.facts.execution,
      package_id: packageId,
      package_version: COVER_PACKAGE_VERSION,
      candidate_set: {
        artifact_id: production.publication.artifact_id,
        version: production.publication.artifact_version,
        digest: production.publication.content_digest,
      },
    });
    const pkg = input.workflow.publishGateNeutralCoverPackageInScope(tx, {
      project_id: context.facts.project_id,
      run_id: context.facts.run_id,
      package_id: packageId,
      package_version: COVER_PACKAGE_VERSION,
      candidate_set: {
        artifact_id: production.publication.artifact_id,
        version: production.publication.artifact_version,
        digest: production.publication.content_digest,
      },
      output_digest: publication.output_digest,
      quality_digest: canonicalDigest({
        project_id: context.facts.project_id,
        adopted: production.adopted,
        source_asset_id: production.source_asset_id,
        source_sha256: production.source_sha256,
        frame_indices: production.frame_indices,
        candidate_set: production.digest,
      }),
      source_shot_ids: [production.visible_clip.clip_id],
      selection_reason: 'The cover candidates of the adopted source of this run.',
      // THE PRODUCER'S OWN ATTEMPT: the durable attempt of this run whose committed
      // output the cover was taken from. The publication creates no attempt.
      producer_step_id: context.facts.execution.step_id,
      producer_attempt: context.facts.execution.attempt,
      created_at: createdAt,
    }, input.caller);
    const result: PersonalCoverPackageResult = {
      format: 'narralens.personal-cover-package@1',
      project_id: context.facts.project_id,
      run_id: context.facts.run_id,
      package_id: pkg.package_id,
      package_version: pkg.version,
      package_digest: canonicalDigest(pkg),
      candidate_set_id: production.candidate_set_id,
      candidate_set_digest: production.digest,
      candidate_set_version: production.publication.artifact_version,
      generation: history.generation,
      candidate_generation: production.generation,
      previous_package_id: history.previous_package_id,
    };
    tx.recordIdempotency(
      { kind: 'project', project_id: input.project_id },
      COVER_PACKAGING_OPERATION,
      idempotencyKey,
      {
        operation: COVER_PACKAGING_OPERATION,
        principal_id: input.caller.principal_id,
        project_id: input.project_id,
        idempotency_key: idempotencyKey,
        request_digest: requestDigest,
        correlation_id: idempotencyKey,
      },
      result,
    );
    return result;
  });
}

/**
 * THE CANDIDATES OF ONE GENERATION.
 *
 * The generation is the Host's own: the number of the cover packages the run has
 * already published, opened by the decision that asked for changes. The producer owns
 * the positions of every generation — the visible window's thirds for the first one and
 * the fixed alternatives of that same window for the later ones — so this layer never
 * computes a frame, a path or a candidate.
 *
 * A generation that would show a picture the human has already seen is NOT a new
 * cover: the next alternative of the ladder is used, and when the ladder is exhausted
 * the request is refused with a clear reason instead of publishing the old pictures
 * under a new identity.
 */
async function producePersonalCoverGeneration(input: {
  readonly ports: CoverPackagingPorts;
  readonly caller: TrustedCallerContext;
  readonly context: PersonalCoverContext;
  readonly history: PersonalCoverHistory;
}): Promise<CoverFrameProduction> {
  const ports = input.ports;
  const privateCandidateRoot = ports.private_candidate_root;
  if (!ports.may_produce || privateCandidateRoot === null) {
    throw unavailable('The cover candidate production is unavailable');
  }
  const usedPositions = new Set(input.history.used_frame_indices);
  const usedDigests = new Set(input.history.used_sha256s);
  const first = input.history.generation;
  // THE LADDER IS FINITE. A generation above the last alternative has no position
  // left, and the request says so instead of trying again.
  if (first > COVER_GENERATION_COUNT) {
    throw unavailable('This source has no further cover candidates: every alternative of the visible window has already been used.');
  }
  for (let generation = first; generation <= COVER_GENERATION_COUNT; generation += 1) {
    const production = await produceAdoptedCoverFrames({
      resolver: ports.resolver,
      caller: input.caller,
      project_id: input.context.project_id,
      stores: {
        revisions: ports.revisions,
        creation: ports.creation,
        native: ports.native,
      },
      adopted_baseline: input.context.baseline,
      private_candidate_root: privateCandidateRoot,
      // A personal cover is a personal picture: the profile's own use policy decides
      // that, not the caller.
      allow_personal_use: true,
      generation,
    });
    // THE PICTURES HAVE TO BE NEW. A position that was shown before, or a picture with
    // a digest that was shown before, is not a new cover: the next alternative is used.
    if (production.frame_indices.some((index) => usedPositions.has(index))) continue;
    if (production.candidates.some((candidate) => usedDigests.has(candidate.sha256))) continue;
    return production;
  }
  throw unavailable('This source has no further cover candidates: every alternative of the visible window shows a picture that was already reviewed.');
}

/**
 * THE COVER PACKAGE OF A PERSONAL RUN.
 *
 * The gate-neutral anchor: the run's own checkpoint names the cover package it
 * published. The package is read back through the review request, exactly as the
 * legacy chain reads it, so a package that moved is stale.
 */
export function readPersonalCoverPackage(input: {
  readonly ports: CoverPackagingPorts;
  readonly tx: ProductTransaction;
  readonly project_id: string;
  readonly run_id: string;
  /** The adoption that is current now: the anchor is the package of THAT adoption. */
  readonly baseline: CoverAdoptionBaseline;
}): { readonly package_id: string; readonly package_version: number; readonly package_digest: string } | null {
  const run = input.tx.get('run', { project_id: input.project_id, run_id: input.run_id });
  if (run === null) return null;
  const attributed = attributePersonalCoverPackages({
    ports: input.ports,
    tx: input.tx,
    project_id: input.project_id,
    run_id: input.run_id,
    run,
    baseline: input.baseline,
  });
  // THE LAST COVER PACKAGE OF THIS ADOPTION that is still readable. A package that was
  // promised over another adoption is not this run's current cover, and a stale one is
  // not a cover at all.
  const latest = attributed.filter((entry) => entry.review.state !== 'stale').at(-1);
  if (latest === undefined) return null;
  return {
    package_id: latest.entry.package_id,
    package_version: latest.review.artifact_version,
    package_digest: latest.review.package_digest,
  };
}

/**
 * The candidate set the package names BY REFERENCE, read from the immutable body.
 */
function candidateSetReference(body: { readonly content_json: unknown }): Ref | null {
  const parts = Array.isArray((body.content_json as { readonly parts?: unknown }).parts)
    ? (body.content_json as { readonly parts: unknown[] }).parts
    : [];
  const preview = parts.find(
    (part): part is { readonly artifact_ref: Ref } =>
      !!part && typeof part === 'object' && (part as { readonly kind?: unknown }).kind === 'preview',
  );
  const reference = preview?.artifact_ref;
  if (!reference || typeof reference.id !== 'string' || reference.id.length === 0
    || !Number.isSafeInteger(reference.version) || reference.version < 1
    || typeof reference.sha256 !== 'string' || reference.sha256.length === 0) {
    return null;
  }
  return reference;
}

/**
 * THE DURABLE FACTS OF THE PERSONAL COVER PACKAGE, read inside one transaction.
 *
 * It is the legacy read, with ONE fact exchanged: the legacy chain anchors the cover
 * package on the run's **cover gate**, and the personal chain anchors it on the run's
 * **own checkpoint entry** of that package, because the personal profile has no cover
 * gate and must not grow one.
 */
function readPersonalCoverDbFacts(input: {
  readonly ports: CoverPackagingPorts;
  readonly tx: ProductTransaction;
  readonly project_id: string;
  readonly run_id: string;
  readonly expected?: { readonly package_id: string; readonly package_version: number };
}): {
  readonly run_id: string;
  readonly package_id: string;
  readonly package_version: number;
  readonly package_digest: string;
  readonly candidate_set_id: string;
  readonly candidate_set_version: number;
  readonly candidate_set_digest: string;
} {
  const projectId = input.project_id;
  const runId = input.run_id;
  const run = input.tx.get('run', { project_id: projectId, run_id: runId });
  if (run === null) throw notFound('No such run');
  if (TERMINAL_RUN_STATES.includes(run.state)) throw stale('The run is no longer executable.');
  const own = readPersonalCoverPackage({
    ports: input.ports,
    tx: input.tx,
    project_id: projectId,
    run_id: runId,
    baseline: readCoverAdoptionBaseline({ revisions: input.ports.revisions, project_id: projectId }),
  });
  if (own === null) throw notFound('This run has no cover package.');
  if (input.expected !== undefined && input.expected.package_id !== own.package_id) {
    throw notFound('The named package is not the cover package of this run.');
  }
  if (input.expected !== undefined && input.expected.package_version !== own.package_version) {
    throw notFound('The named version is not the version of this cover package.');
  }
  const review = input.tx.get('review_request', {
    project_id: projectId,
    run_id: runId,
    review_id: own.package_id,
  });
  if (review === null) throw notFound('No such cover review package.');
  if (review.gate !== 'cover') throw notFound('The review package is not a cover package.');
  if (review.state !== 'pending' && review.state !== 'accepted') {
    throw notFound('The cover review package is not readable.');
  }
  const body = input.ports.authority.ref(input.tx, projectId, {
    id: review.artifact_id,
    version: review.artifact_version,
    sha256: review.package_digest,
  });
  if (body.namespace !== 'artifact' || body.record.kind !== 'cover') {
    throw notFound('The cover review package body is missing.');
  }
  const reference = candidateSetReference(body.record);
  if (reference === null) throw notFound('The cover review package names no usable candidate set.');
  const set = input.ports.authority.ref(input.tx, projectId, {
    id: reference.id,
    version: reference.version,
    sha256: reference.sha256,
  });
  if (set.namespace !== 'artifact' || set.record.kind !== 'cover') {
    throw notFound('The cover candidate set is not a cover artifact of this project.');
  }
  return {
    run_id: runId,
    package_id: own.package_id,
    package_version: review.artifact_version,
    package_digest: review.package_digest,
    candidate_set_id: reference.id,
    candidate_set_version: reference.version,
    candidate_set_digest: reference.sha256,
  };
}

/**
 * THE FACTS OF THE PERSONAL COVER CANDIDATES, for the workbench read side.
 *
 * They are the same facts the legacy read side answers with — the package, the
 * candidate set and the candidates with their bytes re-hashed — except that the anchor
 * is the run's own cover package instead of a cover gate, because the personal profile
 * has no cover gate and must not grow one.
 *
 * The disk read is an await, so the binding is read AGAIN afterwards: a package that
 * moved while the bytes were read is refused, not served as a stale listing.
 */
export async function readPersonalCoverCandidateFacts(input: {
  readonly ports: CoverPackagingPorts;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  readonly run_id: string;
  readonly expected?: { readonly package_id: string; readonly package_version: number };
}): Promise<CoverCandidateFacts> {
  const projectId = input.project_id;
  input.ports.authority.assertOwner(projectId, input.caller.principal_id);
  const durable = await input.ports.repository.transaction((tx) => readPersonalCoverDbFacts({
    ports: input.ports,
    tx,
    project_id: projectId,
    run_id: input.run_id,
    ...(input.expected === undefined ? {} : { expected: input.expected }),
  }));
  // THE DISK INVENTORY: every candidate is read back and re-hashed.
  let candidates: ProjectCoverCandidate[];
  try {
    candidates = await readProjectCoverCandidates({
      private_candidate_root: input.ports.private_candidate_roots[0] ?? '',
      private_candidate_roots: input.ports.private_candidate_roots,
      project_id: projectId,
      candidate_set_id: durable.candidate_set_id,
    });
  } catch (error) {
    throw stale(`The cover candidates are not the ones that were reviewed (${projectCoverRefusalCode(error)}).`);
  }
  if (projectCoverCandidateSetDigest(candidates) !== durable.candidate_set_digest) {
    throw stale('The cover candidate set differs from the one the review package named.');
  }
  // THE BINDING, AGAIN, and the owner with it.
  input.ports.authority.assertOwner(projectId, input.caller.principal_id);
  const again = await input.ports.repository.transaction((tx) => readPersonalCoverDbFacts({
    ports: input.ports,
    tx,
    project_id: projectId,
    run_id: input.run_id,
    ...(input.expected === undefined ? {} : { expected: input.expected }),
  }));
  if (durable.package_id !== again.package_id
    || durable.package_version !== again.package_version
    || durable.package_digest !== again.package_digest
    || durable.candidate_set_id !== again.candidate_set_id
    || durable.candidate_set_version !== again.candidate_set_version
    || durable.candidate_set_digest !== again.candidate_set_digest) {
    throw stale('The cover package changed while it was being read.');
  }
  return { project_id: projectId, ...durable, candidates };
}

/**
 * THE BYTES OF ONE NAMED PERSONAL COVER CANDIDATE.
 *
 * The reference is recomputed for every candidate of the run's own cover package and
 * compared, so a reference issued for another package, another session, another set
 * or other bytes matches nothing and is refused. The bytes are read from the stable
 * private read root through the anchored, bounded read and re-hashed before a byte is
 * served, and the binding is proved AGAIN after the bytes were read.
 */
export async function openPersonalCoverCandidateMedia(input: {
  readonly ports: CoverPackagingPorts;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  readonly run_id: string;
  readonly session_ref: string;
  readonly reference: string;
}): Promise<CoverCandidateMediaHandle> {
  const projectId = input.project_id;
  const facts = await readPersonalCoverCandidateFacts({
    ports: input.ports,
    caller: input.caller,
    project_id: projectId,
    run_id: input.run_id,
  });
  const candidate = facts.candidates.find((entry) => coverCandidateRef({
    session_ref: input.session_ref,
    project_id: facts.project_id,
    run_id: facts.run_id,
    package_id: facts.package_id,
    package_version: facts.package_version,
    package_digest: facts.package_digest,
    candidate_set_id: facts.candidate_set_id,
    candidate_set_version: facts.candidate_set_version,
    candidate_set_digest: facts.candidate_set_digest,
    cover_id: entry.cover_id,
    sha256: entry.sha256,
  }) === input.reference);
  if (candidate === undefined) throw notFound('No such cover candidate.');
  const media = await openCoverCandidateMedia({
    private_candidate_root: input.ports.private_candidate_roots[0] ?? '',
    private_candidate_roots: input.ports.private_candidate_roots,
    relative_path: candidate.relative_path,
    expected_sha256: candidate.sha256,
    expected_bytes: candidate.bytes,
  });
  try {
    const again = await readPersonalCoverCandidateFacts({
      ports: input.ports,
      caller: input.caller,
      project_id: projectId,
      run_id: input.run_id,
    });
    if (again.package_id !== facts.package_id
      || again.package_version !== facts.package_version
      || again.package_digest !== facts.package_digest
      || again.candidate_set_id !== facts.candidate_set_id
      || again.candidate_set_version !== facts.candidate_set_version
      || again.candidate_set_digest !== facts.candidate_set_digest) {
      throw stale('The cover package changed while it was being read.');
    }
  } catch (error) {
    // The media that was opened is closed before the refusal leaves.
    await media.close();
    throw error;
  }
  return media;
}

/**
 * THE FROZEN COVER OF A PERSONAL RUN.
 *
 * The gate-neutral derivation of the frozen fact: the run's own accepted cover package,
 * the trusted decision and confirmation it carries, and the candidate set read back from
 * the private roots with its bytes re-hashed. The frozen fact itself is the existing
 * construction (`narralens.project-cover-binding@1`), so every consumer of the binding
 * reads it exactly as it reads the legacy one.
 *
 * A run without an accepted gate-neutral cover has no frozen cover: `null`, and the old
 * chain delivers.
 */
export async function freezePersonalCoverBinding(input: {
  readonly ports: CoverPackagingPorts;
  readonly project_id: string;
  readonly run_id: string;
  readonly principal_id: string;
}): Promise<CoverBinding | null> {
  const ports = input.ports;
  if (!ports.may_issue) return null;
  const own = await ports.repository.transaction((tx) => readPersonalCoverPackage({
    ports,
    tx,
    project_id: input.project_id,
    run_id: input.run_id,
    baseline: readCoverAdoptionBaseline({ revisions: ports.revisions, project_id: input.project_id }),
  }));
  if (own === null) return null;
  let facts;
  try {
    facts = await ports.repository.transaction((tx) => readCoverAdoptionFacts(tx, {
      project_id: input.project_id,
      run_id: input.run_id,
      package_id: own.package_id,
    }));
  } catch {
    // A package that was never accepted has no adoption, and no frozen cover.
    return null;
  }
  let candidates: ProjectCoverCandidate[];
  try {
    candidates = await readProjectCoverCandidates({
      private_candidate_root: ports.private_candidate_roots[0] ?? '',
      private_candidate_roots: ports.private_candidate_roots,
      project_id: input.project_id,
      candidate_set_id: facts.candidate_set_id,
    });
  } catch {
    return null;
  }
  const frozen = await ports.repository.transaction((tx) => deriveProjectCoverBinding(
    readCoverAdoptionFacts(tx, {
      project_id: input.project_id,
      run_id: input.run_id,
      package_id: own.package_id,
    }),
    { candidates, principal_id: input.principal_id },
  ));
  return projectCoverBinding(frozen);
}

/**
 * THE GATE-NEUTRAL DECISION VERIFICATION.
 *
 * It is the legacy verification (`verifyCoverDecision`) with ONE fact exchanged: the
 * legacy chain proves the decision against the run's **cover gate**, and the personal
 * chain proves it against the run's **own facts** — the profile, the live run, the
 * trusted sample, the accepted adoption, the owner, the immutable package body, the
 * candidate set and the ONE candidate PNG the decision names.
 *
 * Every refusal happens before a single row is written, and a missing authority is a
 * refusal: a cover decision without this authority is not written at all.
 */
export function verifyPersonalCoverDecision(input: {
  readonly ports: CoverPackagingPorts;
  readonly tx: ProductTransaction;
  readonly request: ReviewDecisionInput;
  readonly caller: TrustedCallerContext;
  readonly run: RunRecord;
  readonly evidence: CoverDecisionEvidence | null;
}): void {
  const request = input.request;
  const projectId = request.project_id;
  const evidence = input.evidence;
  // 1. THE EVIDENCE APPLIES TO THIS DECISION.
  if (evidence === null) throw stale('The cover package was not verified before the decision.');
  if (evidence.project_id !== projectId || evidence.run_id !== request.run_id
    || evidence.package_id !== request.package_id
    || evidence.package_version !== request.package_version) {
    throw stale('The cover package moved before the decision.');
  }
  // 2. THE SESSION AND THE PRINCIPAL.
  if (evidence.session_ref !== input.caller.session_ref
    || evidence.principal_id !== input.caller.principal_id) {
    throw stale('The cover candidates were read in another session.');
  }
  // 3. THE PROFILE AND THE LIVE RUN.
  if (input.run.template_id !== 'personal-short-film') {
    throw unavailable('Cover review is outside this profile.');
  }
  if (TERMINAL_RUN_STATES.includes(input.run.state)) {
    throw stale('The run is no longer executable.');
  }
  // 4. THE OWNER OF THE PROJECT.
  input.ports.authority.assertOwner(projectId, input.caller.principal_id);
  // 5. THE CONTEXT: the trusted sample, the accepted adoption and the current source.
  readPersonalCoverContext({
    ports: input.ports,
    tx: input.tx,
    project_id: projectId,
    run_id: request.run_id,
    principal_id: input.caller.principal_id,
  });
  // 6. THE SCOPE AND THE IMMUTABLE BODY of the package.
  const review = input.tx.get('review_request', {
    project_id: projectId,
    run_id: request.run_id,
    review_id: request.package_id,
  });
  if (review === null) throw notFound('No such review package');
  if (review.run_scope_digest !== input.run.run_scope_digest) {
    throw stale('The review package belongs to another scope');
  }
  const body = input.ports.authority.ref(input.tx, projectId, {
    id: review.artifact_id,
    version: review.artifact_version,
    sha256: review.package_digest,
  });
  if (body.namespace !== 'artifact' || body.record.kind !== 'cover') {
    throw notFound('The cover review package body is missing.');
  }
  if (review.package_digest !== evidence.package_digest) {
    throw stale('The cover review package moved before the decision.');
  }
  // 7. THE ACCEPT PATH: the set, the bytes on disk and the ONE named PNG.
  const accepting = request.choice === 'accept' || request.choice === 'accept_and_adopt';
  if (!accepting) {
    // A CLOSE WITHOUT ACCEPTANCE IS ONLY A CHOICE THE PACKAGE ITSELF OFFERS. The
    // personal cover package offers `reject` AND `changes_requested`, and the modify
    // request is HONOURED rather than merely allowed: the Host derives the next
    // generation of the candidates from the run's own decision history — the fixed
    // alternatives of the SAME visible window — so the package that follows really
    // shows different pictures. A package that promised a new cover and showed the old
    // one would be a false promise, and the Host does not make one: the ladder is
    // finite, and when it is exhausted the request is refused instead of repeating the
    // old pictures under a new identity. A client that asks for a choice the package
    // does not offer is refused here as well as by the service.
    // The offered choices belong to the PACKAGE DOCUMENT, not to the artifact row the
    // authority hands back: the row is the cover artifact, and the document inside it
    // is the `ReviewPackage` the publication seam wrote with its own
    // `allowed_choices`. Reading the row would read a field the row never had, and the
    // modify request would be refused by a package that DOES offer it.
    const document = body.record.content_json as ReviewPackage;
    const offered = document.allowed_choices;
    if (!Array.isArray(offered) || !offered.includes(request.choice)) {
      throw new ProductError('INVALID_REQUEST', 'This cover package does not allow that choice', {
        details: { choice: request.choice, allowed_choices: offered ?? [] },
      });
    }
    return;
  }
  if (evidence.refusal !== null) {
    throw new ProductError(evidence.refusal.code, evidence.refusal.message);
  }
  const set = candidateSetReference(body.record);
  if (set === null) throw notFound('The cover review package names no usable candidate set.');
  if (set.id !== evidence.candidate_set_id || set.sha256 !== evidence.candidate_set_digest) {
    throw stale('The cover candidate set differs from the one the review package named.');
  }
  const candidates = evidence.candidates;
  if (candidates === null) throw stale('The cover candidate set cannot be verified.');
  if (projectCoverCandidateSetDigest(candidates) !== set.sha256) {
    throw stale('The cover candidate set differs from the one the review package named.');
  }
  const digest = request.plan_sha256;
  if (typeof digest !== 'string' || digest.length === 0) {
    throw stale('A cover decision has to name the cover it accepts.');
  }
  const named = candidates.filter((candidate) => candidate.sha256 === digest);
  if (named.length !== 1) {
    throw stale('The cover decision does not name one candidate of this set.');
  }
  // 8. THE RIGHTS OF THE NAMED CANDIDATE: a cover whose rights cannot be verified is
  //    not a cover that may be frozen.
  const chosen = named[0]!;
  if (chosen.license.status !== 'cleared' && chosen.license.status !== 'restricted') {
    throw stale('The cover candidate carries rights that cannot be verified.');
  }
  if (typeof chosen.rights_ref !== 'string' || chosen.rights_ref.length === 0) {
    throw stale('The cover candidate carries no rights reference.');
  }
  // 9. THE PROMISE, RECOMPUTED FROM THE ADOPTION THAT IS CURRENT NOW. A cover that is
  //    accepted against an adoption that moved is not this cover.
  const baseline = readCoverAdoptionBaseline({
    revisions: input.ports.revisions,
    project_id: projectId,
  });
  const promise = coverPackagePromise({
    baseline,
    run_id: request.run_id,
    plan_version: request.plan_version,
    run_scope_digest: input.run.run_scope_digest,
    input_digest: request.input_digest,
    package_id: request.package_id,
    package_version: request.package_version,
    candidate_ref: { id: set.id, version: set.version, sha256: set.sha256 },
  });
  if (coverPackagePromiseDigest(promise) !== request.output_digest) {
    throw stale('The cover review package does not promise the adopted source it was reviewed against.');
  }
}

/**
 * THE COVER PACKAGING AUTHORITY OF THIS HOST.
 *
 * It is the typed proof the dedicated publication seam asks for. It proves the personal
 * facts and the cover promise, and it refuses anything else. It never writes.
 */
export function createCoverPackagingAuthority(ports: CoverPackagingPorts): CoverPackagingAuthority {
  return {
    assertGateNeutralCoverPackage: (input) => {
      const context = readPersonalCoverContext({
        ports,
        tx: input.tx,
        project_id: input.run.project_id,
        run_id: input.run.run_id,
        principal_id: input.caller.principal_id,
      });
      // THE CANDIDATE SET'S OWN ROW: the package may only name a set that this
      // transaction really wrote, with the digest it really carries.
      const set = input.tx.get('artifact_version', {
        project_id: input.run.project_id,
        artifact_id: input.candidate_set.artifact_id,
        version: input.candidate_set.version,
      });
      if (set === null || set.kind !== 'cover') {
        throw notFound('The cover candidate set is not a cover artifact of this project.');
      }
      if (set.content_digest !== input.candidate_set.digest) {
        throw stale('The cover candidate set carries another body than the one it names.');
      }
      // THE PROMISE, recomputed over the adoption that is current NOW. A claimed
      // digest that is not this promise is refused before the first write.
      const publication = coverPackagePublication({
        baseline: context.baseline,
        execution: context.execution,
        package_id: input.package_id,
        package_version: input.package_version,
        candidate_set: {
          artifact_id: input.candidate_set.artifact_id,
          version: input.candidate_set.version,
          digest: input.candidate_set.digest,
        },
      });
      if (publication.output_digest !== input.claimed_output_digest) {
        throw stale('The cover promise differs from the one the adopted source produces.');
      }
    },
  };
}

/**
 * THE COVER DECISION GUARD OF THIS HOST.
 *
 * It is ONE guard for both chains, and it decides which chain applies from the run's
 * OWN records: a run with a cover gate that points at the package is the legacy chain
 * and is verified by the legacy rules; a personal run has no cover gate, so its cover
 * decision is verified by the gate-neutral rules above.
 *
 * The evidence is prepared OUTSIDE the write lock (the disk read belongs there) and
 * verified INSIDE it, before a single row is written.
 */
export function createCoverDecisionGuard(ports: CoverPackagingPorts): ReviewDecisionGuard<CoverDecisionEvidence> {
  return {
    prepare: async (input) => {
      const projectId = input.request.project_id;
      const runId = input.request.run_id;
      const packageId = input.request.package_id;
      const facts = await ports.repository.transaction((tx) => {
        const review = tx.get('review_request', {
          project_id: projectId,
          run_id: runId,
          review_id: packageId,
        });
        if (review === null) return null;
        if (review.gate !== 'cover') return null;
        const body = tx.get('artifact_version', {
          project_id: projectId,
          artifact_id: review.artifact_id,
          version: review.artifact_version,
        });
        if (body === null || body.kind !== 'cover') return null;
        return { review, body };
      });
      if (facts === null) return null;
      const set = candidateSetReference(facts.body);
      const base: CoverDecisionEvidence = {
        project_id: projectId,
        run_id: runId,
        package_id: packageId,
        package_version: facts.review.artifact_version,
        package_digest: facts.review.package_digest,
        candidate_set_id: set?.id ?? null,
        candidate_set_digest: set?.sha256 ?? null,
        candidates: null,
        refusal: set === null
          ? { code: 'NOT_FOUND', message: 'The cover review package names no usable candidate set.' }
          : null,
        session_ref: input.caller.session_ref,
        principal_id: input.caller.principal_id,
      };
      if (set === null) return base;
      try {
        const candidates = await readProjectCoverCandidates({
          private_candidate_root: ports.private_candidate_roots[0] ?? '',
          private_candidate_roots: ports.private_candidate_roots,
          project_id: projectId,
          candidate_set_id: set.id,
        });
        return { ...base, candidates };
      } catch (error) {
        // The cover vocabulary is private: the refusal is answered with the codes the
        // contract already allows.
        const code = projectCoverRefusalCode(error);
        const refusal: CoverDecisionRefusal = {
          code,
          message: code === 'CAPABILITY_UNAVAILABLE'
            ? 'The cover candidate set could not be read right now.'
            : 'The cover candidate set on disk is damaged.',
        };
        return { ...base, refusal };
      }
    },
    verify: (input) => {
      const run = input.run;
      const gate = run.checkpoint_json.gates.find(
        (entry) => entry.kind === 'cover' && entry.review_package_id === input.request.package_id,
      );
      if (gate !== undefined) {
        // THE LEGACY CHAIN: the gate rules are the legacy rules, unchanged.
        verifyCoverDecision({
          authority: ports.authority,
          tx: input.tx,
          request: input.request,
          caller: input.caller,
          run,
          evidence: input.evidence,
          adopted_authority: { revisions: ports.revisions },
        });
        return;
      }
      verifyPersonalCoverDecision({
        ports,
        tx: input.tx,
        request: input.request,
        caller: input.caller,
        run,
        evidence: input.evidence,
      });
    },
  };
}
