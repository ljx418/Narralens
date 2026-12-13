import type { RunScope, Script, Storyboard } from '../../contracts/agent-driven-types.js';
import { ProductError } from '../creative/trusted-context.js';
import type { ProductRepository, ProductTransaction } from '../creative/product-repository.js';
import type { RevisionStore } from '../projects/revision-store.js';
import type { CommittedSnapshotAuthority } from './committed-snapshot-authority.js';
import {
  CHAPTER_FACTS_FORMAT,
  chapterDeclarationsFromResearchFirstChapter,
  type ChapterConsumerFact,
  type ChapterFactsInput,
  type ChapterIndexRefusalReason,
} from './chapter-index.js';
import { declaredChapterParagraphs } from '../creative/review-scope.js';

/**
 * NL-013 D-06 · the committed facts the chapter index is built from.
 *
 * The facts are READ, never supplied. Every one of them comes from the Host's own
 * committed state:
 *
 * - the snapshot id, the source digest and the project revision from the current
 *   committed transaction;
 * - the frame rate and the frame count from the committed source's own geometry fact;
 * - the shots and the scenes from the committed `draft-plan.json`, which is the plan
 *   the producer actually committed;
 * - the clip ids and their frame ranges from the committed consumer graph, which the
 *   committed snapshot authority re-derives from those same bytes;
 * - the paragraph ids from the run's script artifact, and — when the run declares no
 *   script of its own — from the storyboard's own paragraph ids, which are the same
 *   ids (the research binding proves the two sets are equal when the run has one);
 * - the chapter declaration from the run scope, which is the only place a producer
 *   declares a chapter.
 *
 * A caller cannot state any of them: the service takes a project and a run, and the
 * facts are what the Host finds.
 */

/** The facts of one prepared read, and the release of the resources they hold. */
export interface PreparedChapterFacts {
  readonly facts: ChapterFactsInput;
  /** Releases the retained closure. It is called once, whatever happened. */
  readonly release: () => void;
}

/** The source of the committed chapter facts. */
export interface ChapterFactsProvider {
  prepare(projectId: string, runId: string, principalId: string): Promise<PreparedChapterFacts>;
}

/* -------------------------------------------------------------------------------------- */
/* The classification of a failure of the committed source                                   */
/* -------------------------------------------------------------------------------------- */

/**
 * A failure of the committed source that the frozen refusal set can name.
 *
 * The reason it carries is EXACT: a source that is not there is `source_missing`, a
 * source that is there and whose facts cannot be read is `invalid_facts`, and a
 * source of another version is `version_incompatible`. A failure of the source is
 * never dressed up as another one, and a failure that names no reason is not one of
 * them at all.
 *
 * The code, the message, the status and the details of the cause are kept, so the
 * classification never changes what a caller of the WRITE path sees.
 */
export class ChapterFactsUnavailable extends ProductError {
  /** The exact reason of the frozen refusal set. */
  readonly reason: ChapterIndexRefusalReason;

  constructor(reason: ChapterIndexRefusalReason, cause: ProductError, original?: unknown) {
    super(cause.code, cause.message, {
      http_status: cause.http_status,
      retryable: cause.retryable,
      next_actions: cause.next_actions,
      details: cause.details,
    });
    this.name = 'ChapterFactsUnavailable';
    this.reason = reason;
    // The cause of the classification is the failure it classified. It is the
    // `ProductError` itself, or the failure the Host raised when that failure is
    // not a `ProductError` at all.
    attachCause(this, original === undefined ? cause : original);
  }
}

/**
 * The run a request named is not there.
 *
 * It is an absence of a resource and NOT a failure of the source: a request that
 * addresses a run that does not exist is answered with the error of that absence,
 * and only a fact that points at a run that is gone has its projection refused.
 */
export class ChapterRunMissing extends ProductError {
  constructor(cause: ProductError) {
    super(cause.code, cause.message, {
      http_status: cause.http_status,
      retryable: cause.retryable,
      next_actions: cause.next_actions,
      details: cause.details,
    });
    this.name = 'ChapterRunMissing';
    attachCause(this, cause);
  }
}

/** The cause of a classified failure, kept without being published. */
function attachCause(error: Error, cause: unknown): void {
  try {
    Object.defineProperty(error, 'cause', { value: cause, enumerable: false, configurable: true });
  } catch {
    /* the error carries what it can */
  }
}

/**
 * The failures of the committed source, EXACTLY as the production source raises them.
 *
 * The table is a NET for a provider that does not classify its own failures: the
 * production provider classifies every failure it raises, and this table only names
 * the same failures again when another provider raises them unclassified.
 *
 * Every entry is a CONFIRMED failure of the source: the exact code AND the exact
 * message of the production authority, or of this module. A code alone NEVER names a
 * failure of the source. `NOT_FOUND`, `REVISION_CONFLICT` and `CAPABILITY_UNAVAILABLE`
 * are ordinary codes of the Host, they are raised by many failures that have nothing
 * to do with the committed source, and the SAME code with another message is another
 * failure — one that is not renamed into a failure of the source.
 *
 * `No such run` is NOT in the table: the absence of a run is an absence, not a
 * refusal of the source.
 */
const SOURCE_FAILURES: Readonly<Record<string, ChapterIndexRefusalReason>> = {
  /* ---- the production authority (`committed-snapshot-authority.ts`) ---- */
  /* `missing()`: the committed snapshot is not there, or is not owned. */
  'NOT_FOUND|No owned committed snapshot': 'source_missing',
  /* `changed()` and `revisionFence()`: the committed bytes moved under the fence. */
  'REVISION_CONFLICT|The committed snapshot facts or bytes changed': 'source_missing',
  /* the snapshot has no registered created-source producer. */
  'CAPABILITY_UNAVAILABLE|This snapshot has no registered created-source producer': 'source_missing',
  /* ---- this module (`nl013-chapter-facts.ts`) ---- */
  'REVISION_CONFLICT|The project has no committed snapshot': 'source_missing',
  'REVISION_CONFLICT|The committed snapshot carries no storyboard': 'source_missing',
  'REVISION_CONFLICT|The committed board is not readable': 'invalid_facts',
};

/**
 * The refusals of the retained tree that mean the committed source is NOT the source.
 *
 * Every code is confirmed in `retained-native-closure.ts`, and every one of them is
 * a fact about the COMMITTED BYTES: the file is not there, it moved under the read,
 * it is not a regular file, it is linked to another name, it is of a type the tree
 * does not accept, or its text cannot be read at all.
 *
 * The codes that are NOT in this table are the lifecycle and the capability of the
 * lease (`NATIVE_CLOSURE_CLOSED`, `NATIVE_CLOSURE_UNCERTAIN`, `NATIVE_CLOSURE_BUSY`,
 * `NATIVE_CLOSURE_CAPABILITY_INVALID`), the handling of the paths by the Host
 * (`NATIVE_CLOSURE_PATH_INVALID`, `NATIVE_CLOSURE_ANCESTOR_INVALID`,
 * `NATIVE_CLOSURE_ROOT_INVALID`) and the resources of the Host
 * (`NATIVE_CLOSURE_BUDGET`, `NATIVE_CLOSURE_CLEANUP_FAILED`). They are not failures
 * of the source, and they propagate unchanged.
 *
 * This table is keyed by the code ALONE, and that is exact here: a code of the
 * retained tree names ONE refusal of the retained tree, the way `ENOENT` is not a
 * refusal of the source but `NATIVE_CLOSURE_NOT_FOUND` is.
 */
const RETAINED_SOURCE_FAILURES: Readonly<Record<string, ChapterIndexRefusalReason>> = {
  NATIVE_CLOSURE_NOT_FOUND: 'source_missing',
  NATIVE_CLOSURE_MEMBERSHIP_MOVED: 'source_missing',
  NATIVE_CLOSURE_NOT_REGULAR: 'source_missing',
  NATIVE_CLOSURE_ALIASED: 'source_missing',
  NATIVE_CLOSURE_UNSUPPORTED_TYPE: 'source_missing',
  NATIVE_CLOSURE_TEXT_INVALID: 'source_missing',
};

/**
 * The reason a failure of the committed source names, when it names one.
 *
 * It is `null` for every failure that is not a failure of the source: an unexpected
 * exception of the Host is not a missing source, the lifecycle of a lease is not a
 * missing source, and neither of them may be answered with one.
 */
export function sourceRefusalReason(error: unknown): ChapterIndexRefusalReason | null {
  if (error instanceof ChapterFactsUnavailable) return error.reason;
  if (error instanceof ProductError) {
    const named = SOURCE_FAILURES[`${error.code}|${error.message}`];
    if (named !== undefined) return named;
  }
  if (isRetainedFailure(error)) {
    const named = RETAINED_SOURCE_FAILURES[retainedCode(error)];
    if (named !== undefined) return named;
  }
  return null;
}

/** Whether an error is the refusal of the retained tree of a committed source. */
function isRetainedFailure(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    (error as { code: string }).code.startsWith('NATIVE_CLOSURE_')
  );
}

/** The code of the retained tree's own refusal, when it has one. */
function retainedCode(error: unknown): string {
  return typeof error === 'object' && error !== null ? String((error as { code?: unknown }).code ?? '') : '';
}

/** The code of a raw failure of the file system, when it has one. */
function pathCode(error: unknown): string {
  return typeof error === 'object' && error !== null ? String((error as { code?: unknown }).code ?? '') : '';
}

/**
 * Whether a raw failure of the file system says that the path is NOT there.
 *
 * The only raw file-system failure the ACQUISITION of the committed source can
 * raise is the `lstat`/`realpath` of the committed tree's own roots, in
 * `committed-snapshot-authority.ts` — and there it means exactly one thing: the
 * committed source is not there.
 */
function isMissingPath(error: unknown): boolean {
  const code = pathCode(error);
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/**
 * The failure of the ACQUISITION of the committed source.
 *
 * The acquisition fails because the source is not there, because its bytes moved,
 * because its producer is not registered, or because the Host itself ran out of a
 * resource. The first three are failures OF THE SOURCE and they are named — but
 * only when the production source names them exactly. Everything else is a failure
 * of the Host, and it passes through unchanged: it is not renamed into a missing
 * source, and its own code and message are kept.
 */
function acquisitionFailure(error: unknown): unknown {
  if (error instanceof ChapterFactsUnavailable || error instanceof ChapterRunMissing) return error;
  if (error instanceof ProductError) {
    const named = SOURCE_FAILURES[`${error.code}|${error.message}`];
    if (named !== undefined) return new ChapterFactsUnavailable(named, error);
    // The same code with another message is another failure: it is not a failure
    // of the committed source, and it is not renamed into one.
    return error;
  }
  if (isRetainedFailure(error)) {
    const named = RETAINED_SOURCE_FAILURES[retainedCode(error)];
    if (named !== undefined) {
      return new ChapterFactsUnavailable(
        named,
        new ProductError('REVISION_CONFLICT', 'The committed source is not usable', {
          details: { closure_code: retainedCode(error) },
        }),
        error,
      );
    }
    // The lifecycle of the lease, the capability of the closure, the handling of
    // the paths and the resources of the Host are the Host's own refusals: they
    // are not the source's, and they are not renamed.
    return error;
  }
  if (isMissingPath(error)) {
    // The committed tree's own root is not there: the source is not there.
    return new ChapterFactsUnavailable(
      'source_missing',
      new ProductError('REVISION_CONFLICT', 'The committed snapshot is not there', {
        details: { cause_code: pathCode(error) },
      }),
      error,
    );
  }
  return error;
}

/**
 * The failure of the READING of the committed source.
 *
 * A board that was read and cannot be parsed is a source that IS there and whose
 * facts are not readable: it is `invalid_facts`. A file of the retained tree that is
 * not there is a source that cannot be read at all: it is `source_missing`. Every
 * other failure is a failure of the Host — the lifecycle of the lease above all —
 * and it passes through unchanged.
 */
function preparationFailure(error: unknown): unknown {
  if (error instanceof ChapterFactsUnavailable || error instanceof ChapterRunMissing) return error;
  if (error instanceof ProductError) {
    const named = SOURCE_FAILURES[`${error.code}|${error.message}`];
    if (named !== undefined) return new ChapterFactsUnavailable(named, error);
    return error;
  }
  if (error instanceof SyntaxError) {
    // The board of the committed snapshot was read and it is not JSON: the source
    // is there, and its facts are not readable.
    return new ChapterFactsUnavailable(
      'invalid_facts',
      new ProductError('REVISION_CONFLICT', 'The committed board is not readable'),
      error,
    );
  }
  if (isRetainedFailure(error)) {
    const named = RETAINED_SOURCE_FAILURES[retainedCode(error)];
    if (named !== undefined) {
      return new ChapterFactsUnavailable(
        named,
        new ProductError('REVISION_CONFLICT', 'The committed source is not usable', {
          details: { closure_code: retainedCode(error) },
        }),
        error,
      );
    }
    // The lifecycle of the lease and the resources of the Host are the Host's own
    // refusals: they are not the source's, and they are not renamed.
    return error;
  }
  return error;
}

export interface CommittedChapterFactsOptions {
  readonly repository: ProductRepository;
  readonly revisions: RevisionStore;
  readonly snapshots: CommittedSnapshotAuthority;
}

/** The paragraph ids of the run's script, read from the artifact store. */
function scriptParagraphIds(
  tx: ProductTransaction,
  projectId: string,
  scope: RunScope,
): string[] | null {
  if (scope.template_id !== 'personal-research-film') return null;
  const ref = scope.research_inputs.chapters.script_ref;
  const row = tx.get('artifact_version', {
    project_id: projectId,
    artifact_id: ref.id,
    version: ref.version,
  });
  if (row === null || row.kind !== 'script') return null;
  const content = row.content_json as { paragraphs?: readonly { paragraph_id?: unknown }[] };
  if (!Array.isArray(content.paragraphs)) return null;
  const ids: string[] = [];
  for (const paragraph of content.paragraphs) {
    if (typeof paragraph?.paragraph_id !== 'string' || paragraph.paragraph_id.length === 0) return null;
    ids.push(paragraph.paragraph_id);
  }
  return ids;
}

/** The paragraph ids the storyboard itself names, in the storyboard's own order. */
function storyboardParagraphIds(shots: readonly { paragraph_id: unknown }[]): string[] {
  const ids: string[] = [];
  for (const shot of shots) {
    if (typeof shot.paragraph_id !== 'string' || shot.paragraph_id.length === 0) continue;
    if (!ids.includes(shot.paragraph_id)) ids.push(shot.paragraph_id);
  }
  return ids;
}

/**
 * The chapter facts of the CURRENT committed snapshot.
 *
 * The read is deliberately split in two: the run's own facts (its scope and its script)
 * are read in one short transaction, and the committed bytes are read through the
 * snapshot authority's lease afterwards. Nothing is held open across the two.
 */
export class CommittedChapterFacts implements ChapterFactsProvider {
  readonly #repository: ProductRepository;
  readonly #revisions: RevisionStore;
  readonly #snapshots: CommittedSnapshotAuthority;

  constructor(options: CommittedChapterFactsOptions) {
    this.#repository = options.repository;
    this.#revisions = options.revisions;
    this.#snapshots = options.snapshots;
  }

  async prepare(projectId: string, runId: string, principalId: string): Promise<PreparedChapterFacts> {
    const run = await this.#repository.transaction((tx) => {
      const record = tx.get('run', { project_id: projectId, run_id: runId });
      if (record === null) return null;
      const scope = record.scope_json as RunScope;
      return { scope, script: scriptParagraphIds(tx, projectId, scope) };
    });
    if (run === null) throw new ChapterRunMissing(new ProductError('NOT_FOUND', 'No such run'));
    const commit = this.#revisions.activeCommit(projectId);
    if (commit === undefined) {
      throw new ChapterFactsUnavailable(
        'source_missing',
        new ProductError('REVISION_CONFLICT', 'The project has no committed snapshot'),
      );
    }
    let lease: Awaited<ReturnType<CommittedSnapshotAuthority['acquireNativeFacts']>>;
    try {
      lease = await this.#snapshots.acquireNativeFacts(projectId, commit.transaction_id, principalId);
    } catch (error) {
      // The acquisition failed: the source is not usable, and the reason is named.
      throw acquisitionFailure(error);
    }
    try {
      const draft = JSON.parse(
        await lease.closure.readText(await lease.closure.retainFile('draft-plan.json')),
      ) as { storyboard?: Storyboard };
      const board = draft.storyboard;
      if (!board || !Array.isArray(board.shots)) {
        throw new ChapterFactsUnavailable(
          'source_missing',
          new ProductError('REVISION_CONFLICT', 'The committed snapshot carries no storyboard'),
        );
      }
      const geometry = lease.facts.geometry;
      const fps = geometry.fps.den > 0 ? geometry.fps.num / geometry.fps.den : 0;
      const graph = lease.facts.consumer_graph as { clips?: readonly unknown[] } | undefined;
      const consumers = Array.isArray(graph?.clips) ? (graph.clips as readonly ChapterConsumerFact[]) : undefined;
      const declaration = declaredChapterParagraphs(run.scope);
      const paragraphs = run.script ?? storyboardParagraphIds(board.shots);
      const facts: ChapterFactsInput = {
        format: CHAPTER_FACTS_FORMAT,
        project_id: projectId,
        snapshot_id: lease.facts.snapshot_id,
        source_digest: lease.facts.source_digest,
        revision: lease.facts.project_revision,
        fps,
        script: { paragraphs: paragraphs.map((paragraphId) => ({ paragraph_id: paragraphId })) },
        storyboard: {
          shots: board.shots.map((shot) => ({
            shot_id: shot.shot_id,
            paragraph_id: shot.paragraph_id,
            duration_frames: shot.duration_frames,
          })),
          ...(board.explainer_scenes === undefined
            ? {}
            : {
                explainer_scenes: board.explainer_scenes.map((scene) => ({
                  scene_id: scene.scene_id,
                  shot_id: scene.shot_id,
                  paragraph_id: scene.paragraph_id,
                })),
              }),
        },
        ...(consumers === undefined ? {} : { consumers }),
        ...(declaration === null
          ? {}
          : { chapters: chapterDeclarationsFromResearchFirstChapter(declaration) }),
      };
      return { facts, release: () => lease.release() };
    } catch (error) {
      lease.release();
      // The reading of the committed source failed: the reason is named, and a
      // failure of the Host is not renamed into a failure of the source.
      throw preparationFailure(error);
    }
  }
}

/**
 * The script of a run, read from the artifact store.
 *
 * It is used by the tests that need the paragraph ids of a run without a committed
 * snapshot; the production read path uses the committed storyboard instead.
 */
export function readRunScript(
  tx: ProductTransaction,
  projectId: string,
  scope: RunScope,
): Script | null {
  if (scope.template_id !== 'personal-research-film') return null;
  const ref = scope.research_inputs.chapters.script_ref;
  const row = tx.get('artifact_version', {
    project_id: projectId,
    artifact_id: ref.id,
    version: ref.version,
  });
  if (row === null || row.kind !== 'script') return null;
  return row.content_json as Script;
}
