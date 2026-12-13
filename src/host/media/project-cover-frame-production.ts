import { canonicalJson } from '../creative/digest.js';
import type { TrustedCallerContext } from '../creative/trusted-context.js';
import type { CreatedAssetFact, CreatedSourceFact } from '../projects/project-creation-store.js';
import type { RevisionStore } from '../projects/revision-store.js';
import {
  produceProjectCoverCandidates,
  ProjectCoverError,
  projectCoverRefusalCode,
  type ProjectCoverCandidate,
  type ProjectCoverResolver,
} from './project-cover-candidate.js';
import {
  projectCoverCandidateSetDigest,
  projectCoverCandidateSetDocument,
} from './project-cover-adoption.js';
import {
  coverAdoptionBaselineDigest,
  readCoverAdoptionBaseline,
  type CoverAdoptionBaseline,
} from './project-cover-adoption-authority.js';
import {
  coverVisibleFramePositions,
  selectCoverVisibleClip,
  type CoverVisibleClip,
} from './project-cover-visible-clip.js';
import type { VerifiedNativeFactsLease } from '../agent-driven/committed-snapshot-authority.js';

/**
 * The two frame positions of a source of `duration_frames` frames.
 *
 * They live with the VISIBLE clip now: the position of a cover frame is a position
 * inside the window the film really shows. The name is re-exported so that the
 * callers of this module keep their own import.
 */
export { coverFramePositions } from './project-cover-visible-clip.js';

/**
 * THE ADOPTED COVER FRAMES (NL-010 封面 lane, MAIN 裁定 R4).
 *
 * 这一层是 **Host 私有**的生产者：它从**已采纳**的项目里取出**候选封面帧**，并且
 * **只**产出事实。它不开路由、不写任何行、不改公共合同，也不碰通用守卫。
 *
 * 它复用的都是**既有**的东西，一个新东西也不造：
 *
 * - **已采纳的那笔提交**：由 `readCoverAdoptionBaseline` 从**真实**的采用权威读出——当前
 *   commit（`RevisionStore.activeCommit`）、采用事实（`CreatedSourceAdoptionStore`）、
 *   影响计划（`created_impact_fact`）。**普通 `created_source_fact` 只是几何，不是采用**：
 *   它可以补读素材几何，但**单独不能证明采用**，所以没有真实采用的项目**没有**封面候选。
 *   几何本身仍由生产代码校验（`validateCreatedSourceFact` + 行摘要重算）。
 * - **资产登记与权利核验**：画面段由**既有的登记处**解析（`LocalAssetRegistry.resolve`），
 *   所以属主检查、可信通道检查与**登记字节的重新哈希**都是登记处自己的；本模块不重做，
 *   也**不从请求里取路径**。
 * - **既有媒体步骤**：`produceProjectCoverCandidates` 真的解码、真的抽帧、真的写 PNG，
 *   并把帧位置越界、两帧相同、源字节漂移等收敛失败**原样**抛出来。
 * - **不可变候选文档构造**：`projectCoverCandidateSetDocument` /
 *   `projectCoverCandidateSetDigest`，也就是候选集自己的 `artifact_version` 行正文与摘要。
 *
 * **选源规则**：封面帧来自**成片真的显示过的那一段**（`project-cover-visible-clip.ts`）：
 * 在**同一个权威快照**里（影片自己的片段 + 生产者自己的计划 + 几何 + 权利）选出**合法
 * 可见**的画面片段——**最长**的可见区间优先，**平局**取时间轴**最早**，再**平局**取
 * clip ID——再取该**可见区间**内的 1/3 与 2/3 两帧（`floor(N/3)` 与 `floor(2N/3)`，
 * N = **可见**帧数）。**素材的全长不是成片的可见区间**：一段 900 帧的素材可能只在成片
 * 里出现前 326 帧，那么「全长的三分之一」落在的帧**从来没有出现在成片里**。
 * 两帧必须**都在可见区间内**、**互不相同**、并且**取出来的 PNG 真的不同**。任何一条
 * 不成立就**明确拒绝**、**不产出候选**，绝不凑数，也**绝不**改用未登记的素材兜底。
 *
 * **候选 artifact_version / 评审 attempt 的写入不在本模块**：本模块只把
 * `publication`（候选集自己的不可变正文与摘要）交给后续事务接线，由它决定版本号、
 * 写入 `kind='cover'` 的 `artifact_version` 行，并把评审 attempt 绑上去。
 */

/**
 * THE LADDER OF THE ALTERNATIVE COVER CANDIDATE POSITIONS.
 *
 * Generation 0 is the existing rule — the two thirds of the visible window — and it
 * keeps its behaviour exactly. Every further generation is a FIXED pair of positions of
 * the SAME visible window, counted in the source's own frames, and the ladder is
 * FINITE: when it is exhausted the producer refuses the generation with a clear reason
 * instead of compiling the very same two pictures again.
 *
 * The pairs are fixed fractions of the visible window, so the position of every
 * generation is verifiable from the visible window alone — no client, no request and no
 * record can move a frame.
 */
const COVER_GENERATION_LADDER: readonly (readonly [number, number, number])[] = [
  // [first numerator, second numerator, denominator] of the visible window.
  [1, 5, 6],
  [1, 11, 12],
];

/**
 * HOW MANY ALTERNATIVE GENERATIONS THE LADDER HOLDS.
 *
 * Generation 0 is the visible window's thirds and is not counted here. A generation
 * above this number has no alternative position left, and the Host refuses it with a
 * clear reason instead of compiling the old pictures again.
 */
export const COVER_GENERATION_COUNT = COVER_GENERATION_LADDER.length;

/**
 * THE TWO FRAME POSITIONS OF ONE GENERATION.
 *
 * Generation 0 is the visible window's own thirds. A higher generation is the next
 * rung of the ladder, and a rung that the visible window cannot carry — because the two
 * positions would not be two different positions inside it — is refused here: the
 * window is short, and a cover that would fall outside the window the film really
 * shows is not a cover.
 */
export function coverGenerationFramePositions(
  clip: CoverVisibleClip,
  generation: number,
): readonly [number, number] {
  if (!Number.isSafeInteger(generation) || generation < 0) {
    refuse('the cover candidate generation is not usable');
  }
  if (generation === 0) return coverVisibleFramePositions(clip);
  const rung = COVER_GENERATION_LADDER[generation - 1];
  if (rung === undefined) {
    refuse('this source has no further cover candidate positions: every alternative of the visible window is already used');
  }
  const visible = clip.visible_frames;
  if (!Number.isSafeInteger(visible) || visible < 3) {
    refuse('the visible window is too short to carry another cover candidate position');
  }
  const first = clip.offset_frames + Math.floor((rung[0] * visible) / rung[2]);
  const second = clip.offset_frames + Math.floor((rung[1] * visible) / rung[2]);
  if (!(first >= clip.offset_frames && first < second && second < clip.offset_frames + visible)) {
    refuse('the visible window cannot carry another cover candidate position');
  }
  return [first, second];
}

/**
 * The stores the producer reads from.
 *
 * The shapes are structural on purpose: the producer calls the **real** store methods
 * (`RevisionStore.activeCommit`, `CreatedSourceAdoptionStore` and
 * `ProjectCreationStore.sourceFact`), and it never touches a table of its own.
 */
export interface CoverFrameProductionStores {
  readonly revisions: RevisionStore;
  readonly creation: {
    sourceFact(project_id: string, snapshot_id: string): CreatedSourceFact | null;
  };
  /**
   * THE COMMITTED SNAPSHOT AUTHORITY: the film's own clips, the producer's own plan,
   * the geometry and the rights, read inside ONE retained closure.
   *
   * It is the existing `CommittedSnapshotAuthority.acquireNativeFacts`, and it is
   * structural on purpose: the producer asks for the facts of the very transaction the
   * adoption froze, and it releases the closure itself. **Nothing** is read outside the
   * lease, and the lease is released before the media work begins.
   *
   * It is **required**: a cover frame is a frame of the window the committed film
   * really shows, and that window is only proved inside this authority's own closure.
   */
  readonly native: {
    acquireNativeFacts(
      project_id: string,
      transaction_id: string,
      principal_id: string,
    ): Promise<VerifiedNativeFactsLease>;
  };
}

/**
 * Read the adopted source of a project, from the REAL adoption authority.
 *
 * The adoption is the **precondition**: a project whose committed snapshot has no real
 * adoption has no adopted source, and therefore no cover candidate. The geometry of the
 * adopted snapshot is read afterwards, as a supplement: it says what the source
 * contains, never that the source was adopted.
 */
export function readAdoptedCoverSource(stores: CoverFrameProductionStores, project_id: string): {
  readonly baseline: CoverAdoptionBaseline;
  readonly fact: CreatedSourceFact;
} {
  const baseline = readCoverAdoptionBaseline({ revisions: stores.revisions, project_id });
  const fact = stores.creation.sourceFact(project_id, baseline.snapshot_id);
  if (fact === null) {
    throw new ProjectCoverError('COVER_SOURCE_INVALID', 'The cover source is not usable (the adopted source has no geometry of its own).');
  }
  return { baseline, fact };
}

/** The immutable body of a candidate set: what an `artifact_version` row of kind `cover` carries. */
export type CoverCandidateSetDocument = ReturnType<typeof projectCoverCandidateSetDocument>;

/**
 * The facts a later transaction needs to publish the candidate set.
 *
 * Nothing here is written: the producer does not publish, does not review and does not
 * touch a Run. The wiring owns the version sequence and the review attempt.
 */
export interface CoverCandidateSetPublication {
  readonly project_id: string;
  /** The row's own identity: the candidate set's identity. */
  readonly artifact_id: string;
  readonly artifact_kind: 'cover';
  /** The version the wiring publishes this body under. */
  readonly artifact_version: number;
  /** The immutable body. */
  readonly content_json: CoverCandidateSetDocument;
  /** The digest of that body: the same digest the candidate set's reference carries. */
  readonly content_digest: string;
}

/** What the producer proved and produced. */
export interface CoverFrameProduction {
  readonly project_id: string;
  /** The adopted commit the frames were taken from. */
  readonly adopted: {
    readonly transaction_id: string;
    readonly revision: number;
    readonly snapshot_id: string;
    readonly source_digest: string;
    /** The digest of the adopted baseline: the versioned promise of the adoption. */
    readonly baseline_digest: string;
  };
  /** The registered asset the frames were taken out of. */
  readonly source_asset_id: string;
  /** The digest of the registered source bytes. */
  readonly source_sha256: string;
  /** The picture clip of the adopted film the frames were taken out of. */
  readonly visible_clip: CoverVisibleClip;
  /** The generation the positions were taken from: 0 is the visible window's thirds. */
  readonly generation: number;
  /** The two frame positions, inside the visible window of the film. */
  readonly frame_indices: readonly [number, number];
  readonly candidate_set_id: string;
  readonly candidates: readonly ProjectCoverCandidate[];
  /** The immutable candidate-set body. */
  readonly document: CoverCandidateSetDocument;
  /** The digest of that body. */
  readonly digest: string;
  /** What a later transaction has to publish. */
  readonly publication: CoverCandidateSetPublication;
}

/** The request of the producer. */
export interface CoverFrameProductionInput {
  readonly resolver: ProjectCoverResolver;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  /** The real stores: the adoption authority and the geometry of the adopted source. */
  readonly stores: CoverFrameProductionStores;
  /**
   * The baseline that was proved OUTSIDE the write lock. The producer re-reads the
   * adoption and refuses a baseline that moved: a candidate compiled from a baseline
   * that is no longer the current one is not a candidate of this project.
   */
  readonly adopted_baseline?: CoverAdoptionBaseline;
  readonly private_candidate_root: string;
  /**
   * Whether a personal-use project may use a segment that is not cleared for commercial
   * use. Off by default: a cover is a delivered picture.
   */
  readonly allow_personal_use?: boolean;
  /**
   * THE HOST-DERIVED GENERATION OF THE CANDIDATE POSITIONS.
   *
   * Generation 0 is the existing rule: the two thirds of the visible window. A higher
   * generation asks for the FIXED ALTERNATIVE positions of the same visible window, so
   * that a review that asked for changes can be answered with really different
   * pictures. The number is derived by the Host from its own records — a client never
   * names a frame, a position or a path — and the ladder of alternatives is finite.
   */
  readonly generation?: number;
  readonly signal?: AbortSignal;
  readonly now?: () => Date;
}

/** A refusal with a code the cover vocabulary already owns. */
function refuse(detail: string): never {
  throw new ProjectCoverError('COVER_SOURCE_INVALID', `The cover source is not usable (${detail}).`);
}

/**
 * The reasons the picture segment of the adopted draft may not be used.
 *
 * The vocabulary is the one the asset inventory already uses
 * (`LICENSE_NOT_CLEARED`, `COMMERCIAL_USE_NOT_ALLOWED`), so no new word is introduced.
 */
export function coverSegmentBlockingReasons(asset: CreatedAssetFact, allowPersonalUse: boolean): string[] {
  const blocking: string[] = [];
  if (asset.license.status !== 'cleared') blocking.push('LICENSE_NOT_CLEARED');
  if (!asset.license.commercial_use && !allowPersonalUse) blocking.push('COMMERCIAL_USE_NOT_ALLOWED');
  return blocking;
}

/**
 * Read the VISIBLE PICTURE CLIP of the adopted film, inside one retained closure.
 *
 * The lease is the existing `CommittedSnapshotAuthority.acquireNativeFacts`: the film's
 * own clips, the producer's own plan, the geometry and the rights of the very
 * transaction the adoption froze. The closure is released as soon as the selection is
 * made, and it is released even when the selection refuses: a retained tree is never
 * held across the media work.
 *
 * The lease's own guard is asked before the release: a source that moved while the
 * frames were selected is not the source the candidates belong to.
 */
async function readVisibleCoverClip(
  input: CoverFrameProductionInput,
  projectId: string,
  baseline: CoverAdoptionBaseline,
): Promise<CoverVisibleClip> {
  const authority = input.stores.native;
  let lease: VerifiedNativeFactsLease;
  try {
    lease = await authority.acquireNativeFacts(projectId, baseline.transaction_id, input.caller.principal_id);
  } catch (error) {
    throw new ProjectCoverError(
      'COVER_SOURCE_INVALID',
      'The cover source is not usable (the adopted film could not be read from its own committed snapshot).',
      { cause: error },
    );
  }
  try {
    const clip = selectCoverVisibleClip({
      film_doc: lease.facts.film_doc,
      consumer_graph: lease.facts.consumer_graph,
      geometry: lease.facts.geometry,
      rights: lease.facts.rights,
      ...(input.allow_personal_use === true ? { allow_personal_use: true } : {}),
    });
    if (!lease.assertCurrent()) {
      refuse('the adopted source moved while the cover frames were selected');
    }
    return clip;
  } finally {
    lease.release();
  }
}

/**
 * Produce the cover frames of one adopted project.
 *
 * The order is the order of the facts:
 *
 * 1. the ADOPTED SOURCE — the real adoption (commit, transaction, snapshot, source and
 *    the producer's own provenance), and the geometry of that adopted snapshot;
 * 2. the FILM — the committed snapshot's own film, its plan and its rights, read inside
 *    one retained closure, and the VISIBLE PICTURE CLIP the film really shows: the
 *    longest visible clip, then the earliest place, then the clip id;
 * 3. the PICTURE SEGMENT of the adopted draft — the asset the visible clip shows;
 * 4. the RIGHTS of that segment, in the vocabulary of the asset inventory;
 * 5. the REGISTRATION of that segment — the real registry resolves it, so the owner
 *    check, the trust check and the re-hash of the registered blob are the registry's;
 * 6. the AGREEMENT of the registration with the adopted copy — same bytes, same length,
 *    same media, same rights, same provenance;
 * 7. the two FRAME POSITIONS — the thirds of the VISIBLE window, never a frame the
 *    finished film does not show;
 * 8. the CANDIDATES — the existing media step, really decoded and really written;
 * 9. the IMMUTABLE DOCUMENT — the existing construction, with its digest.
 *
 * Every refusal happens before a candidate exists: no other asset is tried, no
 * unregistered material is used as a fallback, and no candidate is padded.
 */
export async function produceAdoptedCoverFrames(input: CoverFrameProductionInput): Promise<CoverFrameProduction> {
  if (!input || typeof input !== 'object') refuse('the request is not usable');
  const projectId = input.project_id;
  if (typeof projectId !== 'string' || projectId.trim().length === 0) refuse('the project is not named');

  // 1. THE ADOPTED SOURCE. The ADOPTION is the precondition: a project whose committed
  //    snapshot has no real adoption has no cover candidate, and an ordinary
  //    created-source fact is not an adoption.
  let baseline: CoverAdoptionBaseline;
  let fact: CreatedSourceFact;
  try {
    const adopted = readAdoptedCoverSource(input.stores, projectId);
    baseline = adopted.baseline;
    fact = adopted.fact;
  } catch (error) {
    if (error instanceof ProjectCoverError) throw error;
    throw new ProjectCoverError(
      'COVER_SOURCE_INVALID',
      'The cover source is not usable (the project has no adopted source to take a cover from).',
      { cause: error },
    );
  }
  // The baseline the caller proved outside the lock must still be the current one.
  if (input.adopted_baseline !== undefined
    && coverAdoptionBaselineDigest(input.adopted_baseline) !== coverAdoptionBaselineDigest(baseline)) {
    refuse('the adopted source moved while the cover candidates were compiled');
  }

  // 2. THE FILM OF THE ADOPTED SOURCE, and the VISIBLE PICTURE CLIP it shows.
  //    The lease is the existing committed-snapshot authority: the film's own clips,
  //    the producer's own plan, the geometry and the rights of the very transaction the
  //    adoption froze. The closure is released before any media work begins.
  const visible = await readVisibleCoverClip(input, projectId, baseline);

  // 3. THE PICTURE SEGMENT of the adopted draft: the asset the visible clip shows.
  const segments = fact.assets.filter((asset) => asset.media_type.startsWith('video/'));
  if (segments.length === 0) refuse('the adopted draft names no picture segment');
  const segment = segments.find((asset) => asset.asset_id === visible.asset_id);
  if (segment === undefined) {
    refuse('the adopted draft does not name the picture segment the adopted film shows');
  }

  // 4. THE RIGHTS of that segment.
  const blocking = coverSegmentBlockingReasons(segment, input.allow_personal_use === true);
  if (blocking.length > 0) {
    refuse(`the picture segment of the adopted draft is not usable (${blocking.join(',')})`);
  }

  // 5. THE REGISTRATION of that segment. The registry resolves it, so the owner check,
  // the trust check and the re-hash of the registered blob happen there. A segment that
  // is not registered is refused: there is no fallback to other material.
  let resolved: { readonly asset: { readonly project_id: string; readonly asset_id: string; readonly sha256: string; readonly bytes: number; readonly media: { readonly media_type: string; readonly duration_frames: number }; readonly source: unknown; readonly license: unknown }; readonly absolute_path: string };
  try {
    resolved = await input.resolver.resolve(projectId, segment.asset_id, input.caller);
  } catch (error) {
    throw new ProjectCoverError(
      'COVER_SOURCE_INVALID',
      'The cover source is not usable (the picture segment of the adopted draft is not a registered asset of this project).',
      { cause: error },
    );
  }
  const asset = resolved?.asset;
  if (!asset || asset.project_id !== projectId || asset.asset_id !== segment.asset_id) {
    refuse('the registered picture segment is not the asset of the adopted draft');
  }

  // 6. THE AGREEMENT of the live registration with the adopted copy.
  if (asset.sha256 !== segment.sha256 || asset.bytes !== segment.bytes) {
    refuse('the registered picture segment is not the bytes of the adopted draft');
  }
  if (asset.media.media_type !== segment.media_type) {
    refuse('the registered picture segment is not the media of the adopted draft');
  }
  if (asset.media.duration_frames !== segment.duration_frames) {
    refuse('the registered picture segment is not the length of the adopted draft');
  }
  if (canonicalJson(asset.license) !== canonicalJson(segment.license)) {
    refuse('the rights of the registered picture segment differ from the adopted draft');
  }
  if (canonicalJson(asset.source) !== canonicalJson(segment.source)) {
    refuse('the provenance of the registered picture segment differs from the adopted draft');
  }

  // 7. THE TWO FRAME POSITIONS: the thirds of the VISIBLE window, or the next fixed
  //    alternative of that same window when the Host asks for a later generation. A
  //    frame the finished film never shows is never a candidate.
  const generation = input.generation ?? 0;
  const positions = coverGenerationFramePositions(visible, generation);

  // 8. THE CANDIDATES: the existing media step, which really decodes and really writes.
  const candidates = await produceProjectCoverCandidates({
    resolver: input.resolver,
    caller: input.caller,
    project_id: projectId,
    asset_id: segment.asset_id,
    fps: fact.fps,
    frame_indices: positions,
    private_candidate_root: input.private_candidate_root,
    ...(input.signal ? { signal: input.signal } : {}),
    ...(input.now ? { now: input.now } : {}),
  });
  if (candidates.length !== 2) refuse('the cover candidates are not the two frames that were asked for');
  if (candidates[0]!.sha256 === candidates[1]!.sha256) {
    refuse('the two cover frames are the same picture');
  }

  // 9. THE IMMUTABLE DOCUMENT of the candidate set.
  const document = projectCoverCandidateSetDocument(candidates);
  const digest = projectCoverCandidateSetDigest(candidates);
  const candidateSetId = candidates[0]!.candidate_set_id;
  return {
    project_id: projectId,
    adopted: {
      transaction_id: baseline.transaction_id,
      revision: baseline.revision,
      snapshot_id: baseline.snapshot_id,
      source_digest: baseline.source_digest,
      baseline_digest: coverAdoptionBaselineDigest(baseline),
    },
    source_asset_id: segment.asset_id,
    source_sha256: segment.sha256,
    /** The picture clip of the adopted film the frames were taken out of. */
    visible_clip: visible,
    /** The generation these positions came from. */
    generation,
    frame_indices: positions,
    candidate_set_id: candidateSetId,
    candidates,
    document,
    digest,
    publication: {
      project_id: projectId,
      artifact_id: candidateSetId,
      artifact_kind: 'cover',
      artifact_version: 1,
      content_json: document,
      content_digest: digest,
    },
  };
}

/**
 * The wire code one refusal of this module answers with.
 *
 * It is the cover vocabulary's own mapping, so this module adds no word to the contract.
 */
export function coverFrameProductionRefusalCode(error: unknown): ReturnType<typeof projectCoverRefusalCode> {
  return projectCoverRefusalCode(error);
}
