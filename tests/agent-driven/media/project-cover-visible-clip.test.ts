import { describe, expect, it } from 'vitest';
import { ProjectCoverError } from '../../../src/host/media/project-cover-candidate.js';
import {
  coverFramePositions,
  coverVisibleFramePositions,
  selectCoverVisibleClip,
  type CoverVisibleClip,
} from '../../../src/host/media/project-cover-visible-clip.js';
import type { CreatedSourceFact } from '../../../src/host/projects/project-creation-store.js';

/**
 * NL-010 封面 lane：可见片段选择的**纯**规则（MAIN 裁定 R2 与 R3）。
 *
 * 这一份用例**不碰媒体、不碰数据库、不碰文件**：它只把裁定 R2 的排序（R2）与 R3 的
 * 「不猜」（R3）写成事实。输入是**形状**（影片自己的片段、生产者自己的计划、几何、
 * 权利），输出是**一个**被选中的片段或**一次明确拒绝**。
 *
 * 真实的夹具（真的装配、真的采用、真的提交）在
 * `project-cover-frame-production.test.ts` 里；这里证明的是**规则本身**。
 */

const FPS = { num: 30, den: 1 };

/** One picture asset of the geometry. */
function asset(asset_id: string, duration_frames: number, media_type = 'video/mp4'): CreatedSourceFact['assets'][number] {
  return {
    asset_id,
    path: `assets/video/${asset_id}.mp4`,
    sha256: asset_id.padEnd(64, '0').slice(0, 64),
    bytes: 4096,
    media_type,
    duration_frames,
    source: { kind: 'owned', label: 'Diagnostic local source' },
    license: { status: 'cleared', label: 'Diagnostic fixture only', commercial_use: true },
  };
}

/** The geometry of a project with these assets. */
function geometry(assets: readonly CreatedSourceFact['assets'][number][]): CreatedSourceFact {
  return {
    schema_version: 1,
    roots: ['film.html'],
    subtitles: [],
    frame_count: 900,
    fps: FPS,
    assets,
  };
}

/** One clip of the film: its id, its place and the window it really shows. */
function clip(id: string, at: number, from: number, to: number): Record<string, unknown> {
  return { id, src: `assets/video/${id}.mp4`, at, time: [from, to] };
}

/** One placement of the producer's own plan. */
function placement(clip_id: string, asset_id: string | null, start: number, end: number): Record<string, unknown> {
  return { clip_id, kind: asset_id === null ? 'concept' : 'visual', asset_id, start_frame: start, end_frame_exclusive: end };
}

/** The rights of every asset. */
function rights(...ids: readonly string[]): { asset_id: string; status: string; commercial_use: boolean }[] {
  return ids.map((asset_id) => ({ asset_id, status: 'cleared', commercial_use: true }));
}

/** The refusal of a selection. */
function refusal(action: () => unknown): ProjectCoverError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(ProjectCoverError);
    return error as ProjectCoverError;
  }
  throw new Error('the selection was expected to refuse');
}

describe('the visible picture clip of an adopted film', () => {
  it('takes the longest visible window', () => {
    const selected = selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 0, 1), clip('shot-b', 1, 0, 2)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 30), placement('shot-b', 'asset_b', 30, 90)] },
      geometry: geometry([asset('asset_a', 900), asset('asset_b', 900)]),
      rights: rights('asset_a', 'asset_b'),
    });
    // The second clip shows 60 frames, the first one 30: the longer window wins even
    // though the first one is earlier on the timeline.
    expect(selected.clip_id).toBe('shot-b');
    expect(selected.visible_frames).toBe(60);
    expect(selected.offset_frames).toBe(0);
    expect(selected.timeline_frame).toBe(30);
    expect(selected.asset_id).toBe('asset_b');
  });

  it('takes the earliest place when the windows are as long', () => {
    const selected = selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-b', 1, 0, 1), clip('shot-a', 0, 0, 1)] }] },
      consumer_graph: { clips: [placement('shot-b', 'asset_b', 30, 60), placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900), asset('asset_b', 900)]),
      rights: rights('asset_a', 'asset_b'),
    });
    expect(selected.clip_id).toBe('shot-a');
    expect(selected.timeline_frame).toBe(0);
  });

  it('takes the smaller clip id when the window and the place are the same', () => {
    const selected = selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-b', 0, 0, 1), clip('shot-a', 0, 0, 1)] }] },
      consumer_graph: { clips: [placement('shot-b', 'asset_b', 0, 30), placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900), asset('asset_b', 900)]),
      rights: rights('asset_a', 'asset_b'),
    });
    expect(selected.clip_id).toBe('shot-a');
  });

  it('takes the two thirds of the window it really shows, never of the whole source', () => {
    // The source is 900 frames long, but the film only shows its first 326.
    const selected = selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 0, 10.866666666666667)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 326)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: rights('asset_a'),
    });
    expect(selected.visible_frames).toBe(326);
    const positions = coverVisibleFramePositions(selected);
    // The thirds of the VISIBLE window: 108 and 217 — not 300 and 600.
    expect(positions).toEqual([108, 217]);
    expect(positions[0]).toBeLessThan(326);
    expect(positions[1]).toBeLessThan(326);
    // The whole source's thirds would have been outside the film entirely.
    expect(coverFramePositions(900)).toEqual([300, 600]);
  });

  it('offsets the two thirds by the place the window starts at', () => {
    const selected = selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 5, 6)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: rights('asset_a'),
    });
    expect(selected.offset_frames).toBe(150);
    expect(coverVisibleFramePositions(selected)).toEqual([160, 170]);
  });

  it('ignores a clip the producer plan does not place, a concept clip and an audio clip', () => {
    // The plan places only the concept clip: there is no picture segment to take.
    const error = refusal(() => selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('concept-a', 0, 0, 1)] }] },
      consumer_graph: { clips: [placement('concept-a', null, 0, 30)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: rights('asset_a'),
    }));
    expect(error.message).toContain('no usable picture segment');

    // A placed clip whose asset is not a picture is not a picture clip either.
    const audio = refusal(() => selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('voice-a', 0, 0, 3)] }] },
      consumer_graph: { clips: [placement('voice-a', 'asset_a', 0, 90)] },
      geometry: geometry([asset('asset_a', 90, 'audio/wav')]),
      rights: rights('asset_a'),
    }));
    expect(audio.message).toContain('no usable picture segment');
  });

  it('refuses a clip whose rights are not proved, not cleared or not commercial', () => {
    const missing = refusal(() => selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 0, 1)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: [],
    }));
    expect(missing.message).toContain('rights of a picture segment of the adopted film are not proved');

    const uncleared = refusal(() => selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 0, 1)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: [{ asset_id: 'asset_a', status: 'unknown', commercial_use: true }],
    }));
    expect(uncleared.message).toContain('LICENSE_NOT_CLEARED');

    const personal = refusal(() => selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 0, 1)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: [{ asset_id: 'asset_a', status: 'cleared', commercial_use: false }],
    }));
    expect(personal.message).toContain('COMMERCIAL_USE_NOT_ALLOWED');

    // A personal-use project may use it, and then it is a candidate again.
    const allowed = selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 0, 1)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: [{ asset_id: 'asset_a', status: 'cleared', commercial_use: false }],
      allow_personal_use: true,
    });
    expect(allowed.clip_id).toBe('shot-a');
  });

  it('refuses a window the committed frame range does not corroborate', () => {
    // The plan says 30 frames, the film says 40: the two do not prove one window.
    const error = refusal(() => selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 0, 1.3333333333333333)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: rights('asset_a'),
    }));
    expect(error.message).toContain('does not match the committed frame range');
  });

  it('refuses a window that reaches past its own source', () => {
    const error = refusal(() => selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 0, 2)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 60)] },
      geometry: geometry([asset('asset_a', 30)]),
      rights: rights('asset_a'),
    }));
    expect(error.message).toContain('reaches past its source');
  });

  it('refuses a film and a plan that disagree on the place of a clip', () => {
    const error = refusal(() => selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 5, 0, 1)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: rights('asset_a'),
    }));
    expect(error.message).toContain('disagree on the place');
  });

  it('refuses a window that is not a window', () => {
    const error = refusal(() => selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 1, 1)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: rights('asset_a'),
    }));
    expect(error.message).toContain('not a window');
  });

  it('refuses a window that does not start on a frame of the project', () => {
    const error = refusal(() => selectCoverVisibleClip({
      film_doc: { tracks: [{ clips: [clip('shot-a', 0, 0.51, 1.51)] }] },
      consumer_graph: { clips: [placement('shot-a', 'asset_a', 0, 30)] },
      geometry: geometry([asset('asset_a', 900)]),
      rights: rights('asset_a'),
    }));
    expect(error.message).toContain('does not start on a frame of the project');
  });

  it('refuses a source that is too short to carry two different frames', () => {
    expect(coverFramePositions(60)).toEqual([20, 40]);
    expect(coverFramePositions(3)).toEqual([1, 2]);
    expect(() => coverFramePositions(2)).toThrow(ProjectCoverError);
    expect(() => coverFramePositions(0)).toThrow(ProjectCoverError);
    // The visible window is the interval that counts now, not the source.
    const short: CoverVisibleClip = {
      clip_id: 'shot-a', asset_id: 'asset_a', offset_frames: 0, visible_frames: 2, timeline_frame: 0,
    };
    expect(() => coverVisibleFramePositions(short)).toThrow(ProjectCoverError);
  });
});
