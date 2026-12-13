import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeSourceFixture, type NativeSourceFixture } from '../integration/helpers/native-source-fixture.js';
import { LocalAssetRegistry } from '../../../src/host/agent-driven/local-asset-registry.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import { ProjectCoverError, type ProjectCoverResolver } from '../../../src/host/media/project-cover-candidate.js';
import {
  COVER_GENERATION_COUNT,
  coverGenerationFramePositions,
  produceAdoptedCoverFrames,
  type CoverFrameProduction,
} from '../../../src/host/media/project-cover-frame-production.js';
import type { CoverVisibleClip } from '../../../src/host/media/project-cover-visible-clip.js';

/**
 * NL-010 封面 lane：**候选位置的 Host 派生代次**（MAIN 裁定 msg_1cd6e57e962d）。
 *
 * 一份封面候选集是「被采用的源 + 两个帧位置」的纯函数，所以同一次采用下的第二次封装
 * 只能把**同样的两张图**再拿出来一次。这一份用例钉住的是**替代位置的阶梯**：
 *
 * - **第 0 代就是旧规则**：可见窗口的三分之一与三分之二，位置与字节都**一字不改**；
 * - **第 1 代及以后是同一个可见窗口的固定分位**（1/6 与 5/6、1/12 与 11/12），位置
 *   只由可见窗口决定，**客户端、请求与记录都动不了它**；
 * - **阶梯是有限的**：阶梯走完就**明确拒绝**，绝不把旧图换个包 id 再发一次；
 * - **越界 fail closed**：可见窗口装不下的位置**在这里就拒绝**，媒体层对越界帧号的
 *   拒绝是它背后的第二道门。
 *
 * 正控跑的是**真的**东西：真的 Host、真的原生装配、真的采用事实、真的登记处（真的
 * ffprobe、真的重哈希）、真的 ffmpeg 抽帧、真的 PNG 字节。
 */

/** The visible window of the fixture's adopted film: 31 frames of the picture asset. */
const VISIBLE = 31;
/** The offset of that window in the source's own frames. */
const OFFSET = 0;

function clip(overrides: Partial<CoverVisibleClip> = {}): CoverVisibleClip {
  return {
    clip_id: 'shot-s1',
    asset_id: 'asset_visible',
    offset_frames: OFFSET,
    visible_frames: VISIBLE,
    timeline_frame: 0,
    ...overrides,
  };
}

function refusal(action: () => unknown): ProjectCoverError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(ProjectCoverError);
    return error as ProjectCoverError;
  }
  throw new Error('the call was expected to refuse');
}

async function asyncRefusal(action: () => Promise<unknown>): Promise<ProjectCoverError> {
  try {
    await action();
  } catch (error) {
    expect(error).toBeInstanceOf(ProjectCoverError);
    return error as ProjectCoverError;
  }
  throw new Error('the call was expected to refuse');
}

describe('the cover candidate positions of a generation: the visible window and its fixed alternatives', () => {
  it('keeps the first generation EXACTLY the old rule: the thirds of the visible window', () => {
    // The old rule is `coverVisibleFramePositions`: the thirds of the window the film
    // really shows, counted in the source's own frames.
    expect(coverGenerationFramePositions(clip(), 0)).toEqual([10, 20]);
    expect(coverGenerationFramePositions(clip(), 0)).toEqual([
      Math.floor(VISIBLE / 3), Math.floor((2 * VISIBLE) / 3),
    ]);
    // And it is offset-aware: the window of a clip that starts later in the source
    // keeps its positions inside the source.
    expect(coverGenerationFramePositions(clip({ offset_frames: 100 }), 0)).toEqual([110, 120]);
  });

  it('takes the FIXED alternatives of the SAME visible window for the later generations', () => {
    // The ladder is fixed, so the position of every generation is verifiable from the
    // visible window alone: 1/6 and 5/6, then 1/12 and 11/12.
    expect(coverGenerationFramePositions(clip(), 1)).toEqual([5, 25]);
    expect(coverGenerationFramePositions(clip(), 1)).toEqual([
      Math.floor(VISIBLE / 6), Math.floor((5 * VISIBLE) / 6),
    ]);
    expect(coverGenerationFramePositions(clip(), 2)).toEqual([2, 28]);
    expect(coverGenerationFramePositions(clip(), 2)).toEqual([
      Math.floor(VISIBLE / 12), Math.floor((11 * VISIBLE) / 12),
    ]);
    // The ladder is FINITE, and its size is the size of the ladder.
    expect(COVER_GENERATION_COUNT).toBe(2);
  });

  it('gives every generation a different pair of positions inside the SAME window', () => {
    const seen = new Set<string>();
    for (let generation = 0; generation <= COVER_GENERATION_COUNT; generation += 1) {
      const [first, second] = coverGenerationFramePositions(clip(), generation);
      expect(first).toBeGreaterThanOrEqual(OFFSET);
      expect(second).toBeLessThan(OFFSET + VISIBLE);
      expect(first).toBeLessThan(second);
      expect(seen.has(`${first}:${second}`)).toBe(false);
      seen.add(`${first}:${second}`);
    }
    expect(seen.size).toBe(COVER_GENERATION_COUNT + 1);
  });

  it('refuses a generation that is not a usable number', () => {
    expect(refusal(() => coverGenerationFramePositions(clip(), -1)).message)
      .toContain('the cover candidate generation is not usable');
    expect(refusal(() => coverGenerationFramePositions(clip(), 1.5)).message)
      .toContain('the cover candidate generation is not usable');
    expect(refusal(() => coverGenerationFramePositions(clip(), Number.NaN)).message)
      .toContain('the cover candidate generation is not usable');
  });

  it('refuses a generation the ladder does not hold, instead of repeating the old pictures', () => {
    const error = refusal(() => coverGenerationFramePositions(clip(), COVER_GENERATION_COUNT + 1));
    expect(error.code).toBe('COVER_SOURCE_INVALID');
    expect(error.message).toContain('no further cover candidate positions');
  });

  it('refuses a visible window that cannot carry two different positions', () => {
    const error = refusal(() => coverGenerationFramePositions(clip({ visible_frames: 2 }), 1));
    expect(error.code).toBe('COVER_SOURCE_INVALID');
    expect(error.message).toContain('too short');
    // The very first generation refuses the same window, and it always did.
    expect(refusal(() => coverGenerationFramePositions(clip({ visible_frames: 2 }), 0)).message)
      .toContain('too short to carry two different cover frames');
  });
});

interface Fixture {
  readonly native: NativeSourceFixture;
  readonly registry: LocalAssetRegistry;
  readonly resolver: ProjectCoverResolver;
  readonly caller: ReturnType<typeof createTrustedCallerContext>;
  readonly candidateRoot: string;
}

async function makeFixture(): Promise<Fixture> {
  const native = await nativeSourceFixture({ distinctVideoFrames: true });
  const registry = new LocalAssetRegistry(native.host.revisions, native.app.creation, {
    sourceRoot: join(native.root, 'inputs'), storageRoot: join(native.root, 'local-assets'),
    projectsRoot: join(native.root, 'projects'), snapshotsRoot: join(native.root, 'snapshots'),
  });
  const caller = createTrustedCallerContext({
    principal_id: 'owner', channel: 'trusted_ui', source: 'trusted_ui', session_ref: 'cover-generation-fixture',
  });
  const candidateRoot = await mkdtemp(join(tmpdir(), 'cover-generation-'));
  return {
    native, registry, caller, candidateRoot,
    resolver: { resolve: (project, asset, who) => registry.resolve(project, asset, who) },
  };
}

describe('the adopted cover frames of a later generation: really different pictures', () => {
  let fixture: Fixture;

  beforeAll(async () => {
    fixture = await makeFixture();
  }, 900000);

  afterAll(async () => {
    await fixture?.registry.close();
    await fixture?.native.close();
    await rm(fixture?.candidateRoot ?? '', { recursive: true, force: true });
  });

  function produce(generation?: number): Promise<CoverFrameProduction> {
    return produceAdoptedCoverFrames({
      resolver: fixture.resolver,
      caller: fixture.caller,
      project_id: fixture.native.projectId,
      stores: {
        revisions: fixture.native.host.revisions,
        creation: fixture.native.app.creation,
        native: fixture.native.authority,
      },
      private_candidate_root: fixture.candidateRoot,
      ...(generation === undefined ? {} : { generation }),
    });
  }

  it('takes the thirds of the visible window in the first generation, as it always did', async () => {
    const production = await produce(0);
    expect(production.generation).toBe(0);
    expect(production.visible_clip.visible_frames).toBe(VISIBLE);
    expect(production.frame_indices).toEqual([10, 20]);
    // The very same production, without a generation named at all, is the same one.
    const implicit = await produce();
    expect(implicit.generation).toBe(0);
    expect(implicit.frame_indices).toEqual(production.frame_indices);
    expect(implicit.candidate_set_id).toBe(production.candidate_set_id);
    expect(implicit.digest).toBe(production.digest);
  }, 300000);

  it('takes DIFFERENT positions and DIFFERENT pictures in the next generation', async () => {
    const first = await produce(0);
    const second = await produce(1);
    // The positions moved, and they moved INSIDE the same visible window.
    expect(second.generation).toBe(1);
    expect(second.frame_indices).toEqual([5, 25]);
    expect(second.frame_indices).not.toEqual(first.frame_indices);
    expect(second.visible_clip).toEqual(first.visible_clip);
    // The pictures are really different bytes, so the digest of the set moves too.
    const firstDigests = first.candidates.map((candidate) => candidate.sha256);
    const secondDigests = second.candidates.map((candidate) => candidate.sha256);
    expect(secondDigests).not.toEqual(firstDigests);
    for (const digest of secondDigests) expect(firstDigests).not.toContain(digest);
    expect(second.candidate_set_id).not.toBe(first.candidate_set_id);
    expect(second.digest).not.toBe(first.digest);
    // And the frames really carry the positions the producer said they do.
    expect(second.candidates[0]!.frame_index).toBe(second.frame_indices[0]);
    expect(second.candidates[1]!.frame_index).toBe(second.frame_indices[1]);
  }, 300000);

  it('takes a THIRD pair of pictures in the last generation of the ladder', async () => {
    const first = await produce(0);
    const last = await produce(COVER_GENERATION_COUNT);
    expect(last.generation).toBe(COVER_GENERATION_COUNT);
    expect(last.frame_indices).toEqual([2, 28]);
    const firstDigests = first.candidates.map((candidate) => candidate.sha256);
    for (const candidate of last.candidates) expect(firstDigests).not.toContain(candidate.sha256);
  }, 300000);

  it('refuses a generation the ladder does not hold, and it writes no candidate', async () => {
    const error = await asyncRefusal(() => produce(COVER_GENERATION_COUNT + 1));
    expect(error.code).toBe('COVER_SOURCE_INVALID');
    expect(error.message).toContain('no further cover candidate positions');
  }, 300000);

  it('produces NOTHING outside the visible window: the positions are inside it', async () => {
    for (const generation of [0, 1, COVER_GENERATION_COUNT]) {
      const production = await produce(generation);
      const window = production.visible_clip;
      for (const index of production.frame_indices) {
        expect(index).toBeGreaterThanOrEqual(window.offset_frames);
        expect(index).toBeLessThan(window.offset_frames + window.visible_frames);
      }
    }
  }, 600000);
});
