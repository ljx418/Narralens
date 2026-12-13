import type { CreatedAssetFact, CreatedSourceFact } from '../projects/project-creation-store.js';
import { ProjectCoverError } from './project-cover-candidate.js';

/**
 * THE VISIBLE PICTURE CLIP OF AN ADOPTED FILM (NL-010 封面 lane, MAIN 裁定 R2 与 R3).
 *
 * 这一层是 **Host 私有**的**纯**选择：它从一个**已采纳**的原生源里选出**那个**成片真的
 * 出现过的画面片段，并且**只**返回事实。它不写任何行、不碰媒体、不开路由。
 *
 * **为什么不再是「整段素材的三分之一」**：素材的**全长**不是成片的**可见区间**。一
 * 90 帧的素材可能只在成片里出现前 31 帧，那么「整段的三分之一」落在第 30 帧与第 60
 * 帧——第 60 帧**从来没有出现在成片里**。一张封面必须是**成片里真的有**那一帧。
 *
 * **选择的三个事实**（全部来自**同一个权威快照**，也就是
 * `CommittedSnapshotAuthority.acquireNativeFacts` 交出来的那一份）：
 *
 * - **影片自己的片段**（`film_doc`）：片段 id、它自己的源、它在时间轴上的位置，以及
 *   它**真正播放**的源内区间（`time`，秒）。
 * - **生产者自己的计划**（`consumer_graph`）：`clip_id → asset_id`，以及这个片段在**项目
 *   帧**里的确切区间（`start_frame` / `end_frame_exclusive`）。**片段有多长是生产者的
 *   事实**，不是猜的。
 * - **几何与权利**（`geometry` / `rights`）：项目的帧率（精确有理数）、素材自己的帧数，
 *   以及这个素材的权利事实。
 *
 * **排序**（MAIN 裁定 R2）：**合法可见片段最长**优先；**平局**时**时间轴最早**；再
 * **平局**时**clip ID**。三条合起来是一个**全序**，所以选择是确定的。
 *
 * **不猜**（MAIN 裁定 R3）：片段的**秒**与计划的**帧**必须能**互相印证**。秒只到三位
 * 小数，所以允许半个帧的余量；差得更多，就说明**时基对不上**，这时候**用既有失败语义
 * 拒绝**，绝不按「大概是」换算。素材自己的帧率与项目帧率是否一致，**不由这里判断**：
 * 既有媒体步骤（`cover-candidate-media.ts` 的 `readSourceTiming`）已经在抽帧时用
 * `COVER_SOURCE_CHANGED` 证明了这件事，本模块不重复也不放宽它。
 *
 * **概念片段、页面片段、旁白片段都不是画面片段**：它们的 `asset_id` 是空的，或者它们
 * 的素材根本不是 `video/*`。它们**不参与**选择。
 */

/** The picture clip a cover frame may be taken out of. */
export interface CoverVisibleClip {
  /** The clip id of the film. */
  readonly clip_id: string;
  /** The registered asset the clip really shows. */
  readonly asset_id: string;
  /** The first frame of the SOURCE the clip really shows. */
  readonly offset_frames: number;
  /** The number of frames of the SOURCE the clip really shows. */
  readonly visible_frames: number;
  /** The first project frame of the clip: the producer's own placement. */
  readonly timeline_frame: number;
}

/** The rights of one asset, as the committed snapshot states them. */
export interface CoverVisibleRights {
  readonly asset_id: string;
  readonly status: string;
  readonly commercial_use: boolean;
}

/**
 * The precision of the film's own seconds.
 *
 * The native states a trim in seconds with three decimals, so a stated boundary may
 * sit up to half a millisecond away from the frame boundary it really is. Two
 * boundaries make twice that, counted in frames.
 */
const SECONDS_PRECISION = 0.001;

/** A refusal with the cover vocabulary's own code. */
function refuse(detail: string): never {
  throw new ProjectCoverError('COVER_SOURCE_INVALID', `The cover source is not usable (${detail}).`);
}

/**
 * The two frame positions of a source of `duration_frames` frames.
 *
 * They are the source's own thirds, counted in FRAMES and not in seconds: the first
 * third and the second third of the valid interval `[0, duration_frames)`. A source that
 * cannot carry two different positions inside its interval has no candidate frames, and
 * that is refused here instead of being padded.
 */
export function coverFramePositions(duration_frames: number): readonly [number, number] {
  if (!Number.isSafeInteger(duration_frames) || duration_frames < 3) {
    refuse('the picture segment is too short to carry two different cover frames');
  }
  const first = Math.floor(duration_frames / 3);
  const second = Math.floor((2 * duration_frames) / 3);
  if (!(first >= 0 && first < second && second < duration_frames)) {
    refuse('the picture segment has no two different frame positions inside its interval');
  }
  return [first, second];
}

/**
 * The two frame positions inside the VISIBLE window of a clip.
 *
 * They are the thirds of the window the film really shows, counted in the SOURCE's own
 * frames: the first third and the second third of `[offset, offset + visible)`. A frame
 * that the film never shows is never a candidate.
 */
export function coverVisibleFramePositions(clip: CoverVisibleClip): readonly [number, number] {
  const [first, second] = coverFramePositions(clip.visible_frames);
  return [clip.offset_frames + first, clip.offset_frames + second];
}

/** One placement of the producer's own plan. */
interface ProducerPlacement {
  readonly asset_id: string | null;
  readonly start_frame: number;
  readonly end_frame_exclusive: number;
}

/** The producer's plan, by clip id. A clip the plan does not name is not placed. */
function readPlacements(consumer_graph: unknown): Map<string, ProducerPlacement> {
  const graph = consumer_graph as { clips?: readonly Record<string, unknown>[] } | null;
  const placements = new Map<string, ProducerPlacement>();
  for (const clip of graph?.clips ?? []) {
    const id = clip?.clip_id;
    if (typeof id !== 'string' || id.length === 0) continue;
    const start = clip.start_frame;
    const end = clip.end_frame_exclusive;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || (end as number) <= (start as number)) continue;
    placements.set(id, {
      asset_id: typeof clip.asset_id === 'string' ? clip.asset_id : null,
      start_frame: start as number,
      end_frame_exclusive: end as number,
    });
  }
  return placements;
}

/** The rights of every asset, by asset id. */
function readRights(rights: readonly CoverVisibleRights[]): Map<string, CoverVisibleRights> {
  const map = new Map<string, CoverVisibleRights>();
  for (const entry of rights) {
    if (typeof entry?.asset_id !== 'string') continue;
    map.set(entry.asset_id, entry);
  }
  return map;
}

/**
 * Select the picture clip a cover frame is taken out of.
 *
 * The order of the work is the order of the facts:
 *
 * 1. the film's own clips, and the producer's own plan;
 * 2. the PICTURE clips only: a clip with a plan, an asset and a `video/*` geometry;
 * 3. the RIGHTS of those assets — a clip whose material is not cleared is not a
 *    candidate;
 * 4. the WINDOW the clip really shows, converted with the project's own frame rate and
 *    checked against the producer's own frame range;
 * 5. the SELECTION: the longest window, then the earliest place, then the clip id.
 *
 * Every refusal happens before a frame exists.
 */
export function selectCoverVisibleClip(input: {
  /** The film's own document, as the committed snapshot states it. */
  readonly film_doc: unknown;
  /** The producer's own plan, as the committed snapshot states it. */
  readonly consumer_graph: unknown;
  /** The geometry of the committed snapshot: the frame rate and the assets. */
  readonly geometry: CreatedSourceFact;
  /** The rights of the committed snapshot, by asset. */
  readonly rights: readonly CoverVisibleRights[];
  /** Whether a personal-use project may use material that is not cleared for
   * commercial use. Off by default: a cover is a delivered picture. */
  readonly allow_personal_use?: boolean;
}): CoverVisibleClip {
  const fps = input.geometry.fps;
  if (!fps || !Number.isSafeInteger(fps.num) || !Number.isSafeInteger(fps.den) || fps.num < 1 || fps.den < 1) {
    refuse('the adopted source has no frame rate of its own');
  }
  const pictures = new Map<string, CreatedAssetFact>();
  for (const asset of input.geometry.assets) {
    if (asset.media_type.startsWith('video/')) pictures.set(asset.asset_id, asset);
  }
  const placements = readPlacements(input.consumer_graph);
  const rights = readRights(input.rights);
  const doc = input.film_doc as { tracks?: readonly { clips?: readonly Record<string, unknown>[] }[] } | null;
  const clips = (doc?.tracks ?? []).flatMap((track) => track.clips ?? []);
  // The tolerance is the film's OWN precision, counted in frames: a stated second may
  // sit half a millisecond away from the frame boundary it really is, and a window has
  // two boundaries. It is deliberately NOT a whole frame: a window that does not land
  // on the frames the plan states cannot be converted with precise evidence, and
  // guessing it is exactly what MAIN's ruling R3 forbids.
  const tolerance = SECONDS_PRECISION * fps.num / fps.den + 1e-9;
  // The place of a clip on the timeline is stated in seconds too, with the same
  // precision: it is compared with the plan's own frame, counted in seconds.
  const placeTolerance = SECONDS_PRECISION + 1e-9;
  const candidates: CoverVisibleClip[] = [];
  const refusals: string[] = [];
  for (const clip of clips) {
    const id = typeof clip.id === 'string' ? clip.id : '';
    if (id.length === 0) continue;
    const placement = placements.get(id);
    // A clip the producer's plan does not place is not a proved clip of this film.
    if (placement === undefined) continue;
    // A concept clip, a page clip and a narration carry no picture asset.
    if (placement.asset_id === null) continue;
    const asset = pictures.get(placement.asset_id);
    // The film shows an asset this draft does not hold: not this draft's business.
    if (asset === undefined) continue;
    // 3. THE RIGHTS of the material. A clip whose material is not cleared is not a
    //    candidate: a cover inherits the rights chain of its own material.
    const right = rights.get(placement.asset_id);
    if (right === undefined) {
      refusals.push('the rights of a picture segment of the adopted film are not proved');
      continue;
    }
    if (right.status !== 'cleared') {
      refusals.push('LICENSE_NOT_CLEARED');
      continue;
    }
    if (!right.commercial_use && input.allow_personal_use !== true) {
      refusals.push('COMMERCIAL_USE_NOT_ALLOWED');
      continue;
    }
    // 4. THE WINDOW the clip really shows. The film states it in seconds, the plan in
    //    frames, and the two must agree: the length is the plan's own frame range, and
    //    the seconds must state that very length.
    const time = Array.isArray(clip.time) ? clip.time : [];
    const from = time.length >= 1 && typeof time[0] === 'number' && Number.isFinite(time[0])
      ? time[0] as number : 0;
    const last = time.length >= 2 && typeof time[1] === 'number' && Number.isFinite(time[1])
      ? time[1] as number : asset.duration_frames * fps.den / fps.num;
    if (!(from >= 0) || !(last > from)) {
      refuse('a picture clip of the adopted film states a window that is not a window');
    }
    const offsetExact = from * fps.num / fps.den;
    const offset = Math.round(offsetExact);
    if (Math.abs(offsetExact - offset) > tolerance) {
      refuse('a picture clip of the adopted film does not start on a frame of the project');
    }
    const visible = placement.end_frame_exclusive - placement.start_frame;
    const lengthExact = (last - from) * fps.num / fps.den;
    if (Math.abs(lengthExact - visible) > tolerance) {
      refuse('the window of a picture clip of the adopted film does not match the committed frame range');
    }
    // The place of the clip: the film states it in seconds, the plan in frames.
    const at = clip.at;
    if (typeof at === 'number' && Number.isFinite(at)) {
      const placed = placement.start_frame * fps.den / fps.num;
      if (Math.abs(at - placed) > placeTolerance) {
        refuse('the adopted film and the producer plan disagree on the place of a picture clip');
      }
    }
    if (offset + visible > asset.duration_frames) {
      refuse('the window of a picture clip of the adopted film reaches past its source');
    }
    candidates.push({
      clip_id: id,
      asset_id: placement.asset_id,
      offset_frames: offset,
      visible_frames: visible,
      timeline_frame: placement.start_frame,
    });
  }
  if (candidates.length === 0) {
    const why = refusals.length === 0 ? 'it shows no picture segment' : refusals[0]!;
    refuse(`the adopted film shows no usable picture segment (${why})`);
  }
  // 5. THE SELECTION: the longest visible window, then the earliest place, then the
  //    clip id. The three rules together are a total order, so the choice is certain.
  candidates.sort((left, right) => right.visible_frames - left.visible_frames
    || left.timeline_frame - right.timeline_frame
    || (left.clip_id < right.clip_id ? -1 : left.clip_id > right.clip_id ? 1 : 0));
  return candidates[0]!;
}
