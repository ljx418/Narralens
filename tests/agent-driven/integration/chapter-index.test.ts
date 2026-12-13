/**
 * NL-013 D-05/D-06: chapter location and feedback-anchor resolution, on the real NL-007
 * board.
 *
 * The fixture is the real product artifact — six script paragraphs, eleven shots, five
 * bound scenes — and the clip facts come from the real producer
 * (`preparedSourceConsumerGraph`), not from a hand-written stand-in. So the frame layout
 * this test checks is the layout the product actually published: the five scenes carry
 * their own absolute `shot_start_frame`, and the layout derived from the shot durations
 * has to reproduce them exactly.
 *
 * The negative cases are the point of the ticket: a moved shot relocates, and a wrong
 * project, a removed target, a duplicated id, a split and an incompatible version all
 * end in an explicit stale — never in a silent re-point.
 */

import { describe, it, expect } from 'vitest';
import { preparedSourceConsumerGraph } from '../../../src/host/agent-driven/created-source-publisher.js';
import {
  anchorTargetsFromSelection,
  buildChapterIndex,
  chapterDeclarationsFromSections,
  chapterDeclarationsFromResearchFirstChapter,
  feedbackAnchorFact,
  resolveAnchor,
  ANCHOR_TARGET_FORMAT,
  type ChapterConsumerFact,
  type ChapterFactsInput,
  type FeedbackAnchorFact,
} from '../../../src/host/agent-driven/chapter-index.js';
import type { ExplainerScene, Storyboard } from '../../../src/contracts/agent-driven-types.js';
import { NL013_BOARD, NL013_SCRIPT } from '../fixtures/nl013-chapter-board.js';

const PROJECT = 'project_ed2ee70593bd4da196a22b2a74700551';
const SNAPSHOT = 'a'.repeat(64);
const SOURCE_DIGEST = 'b'.repeat(64);

const SCENES = NL013_BOARD.scenes.map((scene) => ({
  scene_id: scene.scene_id,
  shot_id: scene.shot_id,
  paragraph_id: scene.paragraph_id,
}));
const SHOTS = NL013_BOARD.shots.map((shot) => ({ ...shot }));

/** The board as the producer's own types: the scenes carry their binding, not geometry. */
const BOARD = {
  kind: 'storyboard',
  fps: 30,
  shots: SHOTS,
  // The producer reads the scene's shot binding only; the geometry is not what this
  // ticket is about, so the fixture omits it and the cast says so out loud.
  explainer_scenes: SCENES as unknown as ExplainerScene[],
} as unknown as Storyboard;

/** The producer's own consumer membership, restated so a change of it fails here. */
const CLIP_IDS = [
  ...NL013_BOARD.shots.flatMap((shot) => [
    `shot-${shot.shot_id}`,
    ...(SCENES.some((scene) => scene.shot_id === shot.shot_id) ? [`concept-${shot.shot_id}`] : []),
  ]),
  'narration',
];

const CONSUMERS = preparedSourceConsumerGraph({
  format: 'narralens.staged-native-draft@1',
  project_id: PROJECT,
  clip_ids: CLIP_IDS,
  fps: { num: 30, den: 1 },
  frame_count: 4549,
  subtitles: [],
  assets: [],
  plan_digest: '0'.repeat(64),
}, { storyboard: BOARD, narration_asset_id: 'voice-nl013' }).clips;

/** The overrides of a revision. `consumers: null` drops the published consumer graph on
 * purpose: a revision without it is a real shape (a moved or a foreign source), and the
 * index has to say so instead of inventing clip ids. */
type FactsOverrides = Partial<Omit<ChapterFactsInput, 'consumers' | 'script' | 'storyboard'>> & {
  readonly consumers?: readonly ChapterConsumerFact[] | null | undefined;
  readonly script?: ChapterFactsInput['script'] | undefined;
  readonly storyboard?: ChapterFactsInput['storyboard'] | undefined;
};

function facts(overrides: FactsOverrides = {}): ChapterFactsInput {
  const { script, storyboard, consumers, ...rest } = overrides;
  const base: ChapterFactsInput = {
    project_id: PROJECT,
    snapshot_id: SNAPSHOT,
    source_digest: SOURCE_DIGEST,
    revision: 7,
    fps: 30,
    script: { paragraphs: NL013_SCRIPT.paragraphs.map((paragraph) => ({ ...paragraph })) },
    storyboard: {
      shots: SHOTS.map((shot) => ({ ...shot })),
      explainer_scenes: SCENES.map((scene) => ({ ...scene })),
    },
    consumers: CONSUMERS.map((clip) => ({ ...clip })),
    chapters: chapterDeclarationsFromSections(NL013_SCRIPT.paragraphs.map((p) => ({ section_id: p.paragraph_id }))),
  };
  const merged: ChapterFactsInput = {
    ...base,
    ...rest,
    script: script ?? base.script,
    storyboard: storyboard ?? base.storyboard,
  };
  if (consumers === null) {
    // A revision without the published consumer graph: the key is absent, not empty.
    const { consumers: dropped, ...withoutConsumers } = merged;
    void dropped;
    return withoutConsumers;
  }
  if (consumers !== undefined) return { ...merged, consumers };
  return merged;
}

function index(overrides: FactsOverrides = {}) {
  const result = buildChapterIndex(facts(overrides));
  if (result.state !== 'ok') throw new Error(`the fixture must project: ${result.reason} ${result.detail}`);
  return result.index;
}

describe('NL-013 chapter index on the real NL-007 board', () => {
  it('projects the real script and storyboard into six chapters', () => {
    const projected = index();
    expect(projected.format).toBe('narralens.chapter-index@1');
    expect(projected.project_id).toBe(PROJECT);
    expect(projected.frame_count).toBe(4549);
    expect(projected.paragraphs.map((entry) => entry.paragraph_id)).toEqual([
      'p-nl007-c01', 'p-nl007-c02', 'p-nl007-c03', 'p-nl007-c04', 'p-nl007-c05', 'p-nl007-c06',
    ]);
    expect(projected.shots).toHaveLength(11);
    expect(projected.chapters).toHaveLength(6);
    expect(projected.unassigned_paragraph_ids).toEqual([]);
    // The half-open range of a chapter is the envelope of its own shots, and two
    // neighbouring chapters meet at one frame without overlapping.
    expect(projected.chapters[0]).toMatchObject({ start_frame: 0, end_frame_exclusive: 530, contiguous: true });
    expect(projected.chapters[1]).toMatchObject({ start_frame: 530, end_frame_exclusive: 1498, contiguous: true });
    expect(projected.chapters[3]).toMatchObject({ start_frame: 2276, end_frame_exclusive: 3193, contiguous: true });
    expect(projected.chapters[2]!.end_frame_exclusive).toBe(projected.chapters[3]!.start_frame);
  });

  it('derives the same absolute frame positions the producer published', () => {
    const projected = index();
    for (const scene of NL013_BOARD.scenes) {
      const shot = projected.shots.find((entry) => entry.shot_id === scene.shot_id);
      expect(shot, `the scene ${scene.scene_id} must bind a shot of the board`).toBeDefined();
      expect(shot!.start_frame).toBe(scene.timing_binding.shot_start_frame);
      expect(shot!.scene_id).toBe(scene.scene_id);
      expect(shot!.end_frame_exclusive - shot!.start_frame).toBe(scene.duration_frames);
    }
  });

  it('takes the clip facts from the real native consumer graph', () => {
    const projected = index();
    expect(projected.consumer_graph).toBe('present');
    const shot = projected.shots.find((entry) => entry.shot_id === 'shot-nl007-pmi')!;
    expect(shot.clip_ids).toEqual(['shot-shot-nl007-pmi', 'concept-shot-nl007-pmi']);
    const clip = CONSUMERS.find((entry) => entry.clip_id === 'shot-shot-nl007-pmi')!;
    expect([shot.start_frame, shot.end_frame_exclusive]).toEqual([clip.start_frame, clip.end_frame_exclusive]);
    // A shot with no bound scene has no concept overlay, and only its own clip.
    const plain = projected.shots.find((entry) => entry.shot_id === 'nl007-practical-1')!;
    expect(plain.clip_ids).toEqual(['shot-nl007-practical-1']);
    expect(plain.scene_id).toBeNull();
  });

  it('keeps a chapter key when the chapters are reordered', () => {
    const before = index();
    const reordered = index({
      chapters: [...before.chapters].reverse().map((chapter) => ({ paragraph_ids: chapter.paragraph_ids })),
    });
    expect(reordered.chapters.map((chapter) => chapter.chapter_key).sort())
      .toEqual(before.chapters.map((chapter) => chapter.chapter_key).sort());
    expect(reordered.chapters.map((chapter) => chapter.ordinal)).toEqual([0, 1, 2, 3, 4, 5]);
    // The same chapter, now at another ordinal, keeps its own frames.
    const key = before.chapters[3]!.chapter_key;
    const after = reordered.chapters.find((chapter) => chapter.chapter_key === key)!;
    expect(after.ordinal).toBe(2);
    expect(after.start_frame).toBe(before.chapters[3]!.start_frame);
    expect(after.end_frame_exclusive).toBe(before.chapters[3]!.end_frame_exclusive);
  });

  it('never identifies a chapter by its position', () => {
    const before = index();
    const after = index({
      chapters: before.chapters.slice(0, 3).map((chapter) => ({ paragraph_ids: chapter.paragraph_ids })),
    });
    // The first three chapters keep their keys even though their ordinals did not move;
    // the ones that are gone are gone, and the paragraphs they held are unassigned now.
    expect(after.chapters.map((chapter) => chapter.chapter_key))
      .toEqual(before.chapters.slice(0, 3).map((chapter) => chapter.chapter_key));
    expect(after.unassigned_paragraph_ids).toEqual(['p-nl007-c04', 'p-nl007-c05', 'p-nl007-c06']);
  });
});

describe('NL-013 feedback anchors relocate and never re-point', () => {
  it('relocates an anchor when its shot moves', () => {
    const before = index();
    const made = feedbackAnchorFact({
      anchor_id: 'anchor-1',
      body: '这里的图例要再大一点',
      created_at: '2026-12-10T00:00:00.000Z',
      target: {
        format: ANCHOR_TARGET_FORMAT,
        kind: 'shot',
        shot_id: 'shot-nl007-pmi',
        offset_start_frame: 10,
        offset_end_frame_exclusive: 40,
      },
      index: before,
    });
    expect(made.state).toBe('ok');
    if (made.state !== 'ok') return;
    expect(made.anchor.observed_start_frame).toBe(2286);
    expect(made.anchor.observed_end_frame_exclusive).toBe(2316);

    // The shot before it grows by 300 frames, so the shot itself moves 300 frames
    // later: the same note must follow it.
    const moved = index({
      storyboard: {
        shots: [
          ...SHOTS.slice(0, 4),
          { ...SHOTS[4]!, duration_frames: 1078 },
          ...SHOTS.slice(5),
        ],
        explainer_scenes: SCENES,
      },
      consumers: null,
    });
    const resolved = resolveAnchor(made.anchor, { state: 'ok', index: moved });
    expect(resolved.state).toBe('resolved');
    if (resolved.state !== 'resolved') return;
    expect(resolved.start_frame).toBe(2586);
    expect(resolved.end_frame_exclusive).toBe(2616);
    expect(resolved.envelope_relocated).toBe(true);
    expect(resolved.same_source_digest).toBe(true);
    expect(resolved.chapter_key).toBe(before.chapters[3]!.chapter_key);
  });

  it('resolves a scene anchor to the shot that carries the scene', () => {
    const projected = index();
    const resolution = resolveAnchor({
      anchor_id: 'anchor-scene',
      project_id: PROJECT,
      snapshot_id: SNAPSHOT,
      source_digest: SOURCE_DIGEST,
      revision: 7,
      target: { format: ANCHOR_TARGET_FORMAT, kind: 'scene', scene_id: 'scene-nl007-pmi' },
      observed_start_frame: 2276,
      observed_end_frame_exclusive: 2760,
      body: '这一页的对比条',
      state: 'open',
      created_at: '2026-12-10T00:00:00.000Z',
    }, { state: 'ok', index: projected });
    expect(resolution.state).toBe('resolved');
    if (resolution.state !== 'resolved') return;
    expect(resolution.shot_ids).toEqual(['shot-nl007-pmi']);
    expect(resolution.scene_ids).toEqual(['scene-nl007-pmi']);
    expect([resolution.start_frame, resolution.end_frame_exclusive]).toEqual([2276, 2760]);
    expect(resolution.envelope_relocated).toBe(false);
  });

  it('cuts a selection into exact per-shot anchors', () => {
    const projected = index();
    const plan = anchorTargetsFromSelection({
      shot_ids: ['shot-nl007-pmi', 'shot-nl007-china-cpi'],
      start_frame: 2400,
      end_frame_exclusive: 2900,
    }, projected);
    expect(plan.refused).toBeNull();
    expect(plan.skipped_shot_ids).toEqual([]);
    expect(plan.deduplicated_shot_ids).toEqual([]);
    expect(plan.targets).toEqual([
      { format: ANCHOR_TARGET_FORMAT, kind: 'shot', shot_id: 'shot-nl007-pmi', offset_start_frame: 124, offset_end_frame_exclusive: 484 },
      { format: ANCHOR_TARGET_FORMAT, kind: 'shot', shot_id: 'shot-nl007-china-cpi', offset_start_frame: 0, offset_end_frame_exclusive: 140 },
    ]);
    // A shot the selection does not reach is skipped, not guessed at.
    const partial = anchorTargetsFromSelection({
      shot_ids: ['shot-nl007-pmi', 'nl007-practical-1'],
      start_frame: 2400,
      end_frame_exclusive: 2900,
    }, projected);
    expect(partial.skipped_shot_ids).toEqual(['nl007-practical-1']);
    // A selection read in another frame space is refused, not clipped.
    const elsewhere = anchorTargetsFromSelection({
      shot_ids: ['shot-nl007-pmi'],
      start_frame: 99999,
      end_frame_exclusive: 100000,
    }, projected);
    expect(elsewhere.refused).not.toBeNull();
    expect(elsewhere.targets).toEqual([]);
  });

  it('treats a shot the selection names twice as one shot', () => {
    const projected = index();
    const plan = anchorTargetsFromSelection({
      shot_ids: ['shot-nl007-pmi', 'shot-nl007-pmi', 'shot-nl007-china-cpi'],
      start_frame: 2400,
      end_frame_exclusive: 2900,
    }, projected);
    expect(plan.refused).toBeNull();
    // One anchor per shot, in the order of the first occurrence.
    expect(plan.targets.map((target) => (target.kind === 'shot' ? target.shot_id : null)))
      .toEqual(['shot-nl007-pmi', 'shot-nl007-china-cpi']);
    expect(plan.deduplicated_shot_ids).toEqual(['shot-nl007-pmi']);
    // A repeated shot the revision does not have is skipped once, not twice.
    const unknown = anchorTargetsFromSelection({
      shot_ids: ['nl007-not-here', 'nl007-not-here'],
      start_frame: 2400,
      end_frame_exclusive: 2900,
    }, projected);
    expect(unknown.skipped_shot_ids).toEqual(['nl007-not-here']);
    expect(unknown.deduplicated_shot_ids).toEqual(['nl007-not-here']);
    expect(unknown.targets).toEqual([]);
  });

  it('marks an anchor of another project stale', () => {
    const projected = index();
    const resolution = resolveAnchor({
      anchor_id: 'anchor-foreign',
      project_id: 'project_somebody_else',
      snapshot_id: SNAPSHOT,
      source_digest: SOURCE_DIGEST,
      revision: 7,
      target: { format: ANCHOR_TARGET_FORMAT, kind: 'shot', shot_id: 'shot-nl007-pmi' },
      observed_start_frame: 2276,
      observed_end_frame_exclusive: 2760,
      body: '别的工程的反馈',
      state: 'open',
      created_at: '2026-12-10T00:00:00.000Z',
    }, { state: 'ok', index: projected });
    expect(resolution).toMatchObject({ state: 'stale', reason: 'project_mismatch' });
  });

  it('marks an anchor whose shot was removed stale', () => {
    const projected = index({
      storyboard: {
        shots: SHOTS.filter((shot) => shot.shot_id !== 'shot-nl007-pmi'),
        explainer_scenes: SCENES.filter((scene) => scene.shot_id !== 'shot-nl007-pmi'),
      },
      consumers: null,
    });
    const resolution = resolveAnchor({
      anchor_id: 'anchor-removed',
      project_id: PROJECT,
      snapshot_id: SNAPSHOT,
      source_digest: SOURCE_DIGEST,
      revision: 7,
      target: { format: ANCHOR_TARGET_FORMAT, kind: 'shot', shot_id: 'shot-nl007-pmi' },
      observed_start_frame: 2276,
      observed_end_frame_exclusive: 2760,
      body: '被删掉的镜头上的反馈',
      state: 'open',
      created_at: '2026-12-10T00:00:00.000Z',
    }, { state: 'ok', index: projected });
    expect(resolution).toMatchObject({ state: 'stale', reason: 'not_found' });
  });

  it('marks an anchor whose shot was split into new ids stale', () => {
    const split = [
      ...SHOTS.filter((shot) => shot.shot_id !== 'shot-nl007-pmi'),
      { shot_id: 'shot-nl007-pmi-a', paragraph_id: 'p-nl007-c04', asset_id: 'asset_x', duration_frames: 242, caption: '', concept_text: '' },
      { shot_id: 'shot-nl007-pmi-b', paragraph_id: 'p-nl007-c04', asset_id: 'asset_x', duration_frames: 242, caption: '', concept_text: '' },
    ];
    const projected = index({ storyboard: { shots: split, explainer_scenes: [] }, consumers: null });
    const resolution = resolveAnchor({
      anchor_id: 'anchor-split',
      project_id: PROJECT,
      snapshot_id: SNAPSHOT,
      source_digest: SOURCE_DIGEST,
      revision: 7,
      target: { format: ANCHOR_TARGET_FORMAT, kind: 'shot', shot_id: 'shot-nl007-pmi' },
      observed_start_frame: 2276,
      observed_end_frame_exclusive: 2760,
      body: '被切开的镜头上的反馈',
      state: 'open',
      created_at: '2026-12-10T00:00:00.000Z',
    }, { state: 'ok', index: projected });
    // The old id is gone; the note must not be carried over to one of the two halves.
    expect(resolution).toMatchObject({ state: 'stale', reason: 'not_found' });
  });

  it('marks a chapter anchor stale when the revision declares no chapter', () => {
    const projected = index({ chapters: [] });
    const resolution = resolveAnchor({
      anchor_id: 'anchor-chapter',
      project_id: PROJECT,
      snapshot_id: SNAPSHOT,
      source_digest: SOURCE_DIGEST,
      revision: 7,
      target: { format: ANCHOR_TARGET_FORMAT, kind: 'chapter', chapter_key: 'chapter-whatever' },
      observed_start_frame: 0,
      observed_end_frame_exclusive: 530,
      body: '第一章的反馈',
      state: 'open',
      created_at: '2026-12-10T00:00:00.000Z',
    }, { state: 'ok', index: projected });
    expect(resolution).toMatchObject({ state: 'stale', reason: 'chapter_partition_missing' });
    // The paragraph itself still resolves — it simply belongs to no declared chapter.
    const paragraph = resolveAnchor({
      anchor_id: 'anchor-paragraph',
      project_id: PROJECT,
      snapshot_id: SNAPSHOT,
      source_digest: SOURCE_DIGEST,
      revision: 7,
      target: { format: ANCHOR_TARGET_FORMAT, kind: 'paragraph', paragraph_id: 'p-nl007-c01' },
      observed_start_frame: 0,
      observed_end_frame_exclusive: 530,
      body: '第一段的反馈',
      state: 'open',
      created_at: '2026-12-10T00:00:00.000Z',
    }, { state: 'ok', index: projected });
    expect(paragraph).toMatchObject({ state: 'resolved', chapter_key: null });
  });

  it('marks a sub-range that no longer fits its shot stale', () => {
    const projected = index({
      storyboard: {
        shots: SHOTS.map((shot) => (shot.shot_id === 'shot-nl007-pmi' ? { ...shot, duration_frames: 100 } : { ...shot })),
        explainer_scenes: SCENES,
      },
      consumers: null,
    });
    const resolution = resolveAnchor({
      anchor_id: 'anchor-too-long',
      project_id: PROJECT,
      snapshot_id: SNAPSHOT,
      source_digest: SOURCE_DIGEST,
      revision: 7,
      target: {
        format: ANCHOR_TARGET_FORMAT,
        kind: 'shot',
        shot_id: 'shot-nl007-pmi',
        offset_start_frame: 0,
        offset_end_frame_exclusive: 484,
      },
      observed_start_frame: 2276,
      observed_end_frame_exclusive: 2760,
      body: '太长的子区间',
      state: 'open',
      created_at: '2026-12-10T00:00:00.000Z',
    }, { state: 'ok', index: projected });
    expect(resolution).toMatchObject({ state: 'stale', reason: 'target_out_of_range' });
  });

  it('refuses to make an anchor on a target that is already gone', () => {
    const projected = index();
    const made = feedbackAnchorFact({
      anchor_id: 'anchor-impossible',
      body: '还不存在的镜头',
      created_at: '2026-12-10T00:00:00.000Z',
      target: { format: ANCHOR_TARGET_FORMAT, kind: 'shot', shot_id: 'shot-nl007-not-here' },
      index: projected,
    });
    expect(made).toMatchObject({ state: 'refused', reason: 'not_found' });
  });
});

describe('NL-013 chapter index refuses facts it cannot trust', () => {
  it('refuses a revision whose shot ids are not unique', () => {
    const duplicated = [...SHOTS, { ...SHOTS[0]! }];
    const result = buildChapterIndex(facts({ storyboard: { shots: duplicated, explainer_scenes: SCENES }, consumers: null }));
    expect(result).toMatchObject({ state: 'refused', reason: 'duplicate_id' });
  });

  it('refuses a revision whose paragraph ids are not unique', () => {
    const paragraphs = [...NL013_SCRIPT.paragraphs, { ...NL013_SCRIPT.paragraphs[0]! }];
    const result = buildChapterIndex(facts({ script: { paragraphs }, consumers: null }));
    expect(result).toMatchObject({ state: 'refused', reason: 'duplicate_id' });
  });

  it('refuses a consumer graph that disagrees with the storyboard', () => {
    const shifted = CONSUMERS.map((clip) => (clip.clip_id === 'shot-shot-nl007-pmi'
      ? { ...clip, start_frame: clip.start_frame + 1, end_frame_exclusive: clip.end_frame_exclusive + 1 }
      : { ...clip }));
    const result = buildChapterIndex(facts({ consumers: shifted }));
    expect(result).toMatchObject({ state: 'refused', reason: 'frame_conflict' });
  });

  it('refuses a revision whose shot names a paragraph it does not have', () => {
    const shots = SHOTS.map((shot) => (shot.shot_id === 'shot-nl007-pmi' ? { ...shot, paragraph_id: 'p-nl007-gone' } : { ...shot }));
    const result = buildChapterIndex(facts({ storyboard: { shots, explainer_scenes: SCENES }, consumers: null }));
    expect(result).toMatchObject({ state: 'refused', reason: 'source_missing' });
  });

  it('refuses a revision without a script or a storyboard', () => {
    const noScript = buildChapterIndex({ ...facts(), script: undefined as never });
    expect(noScript).toMatchObject({ state: 'refused', reason: 'source_missing' });
    const noBoard = buildChapterIndex({ ...facts(), storyboard: undefined as never });
    expect(noBoard).toMatchObject({ state: 'refused', reason: 'source_missing' });
  });

  it('refuses facts of another format version', () => {
    const result = buildChapterIndex({ ...facts(), format: 'narralens.chapter-facts@2' });
    expect(result).toMatchObject({ state: 'refused', reason: 'version_incompatible' });
  });

  it('refuses a paragraph that two chapters claim', () => {
    const result = buildChapterIndex(facts({
      chapters: [
        { paragraph_ids: ['p-nl007-c01', 'p-nl007-c02'] },
        { paragraph_ids: ['p-nl007-c02'] },
      ],
    }));
    expect(result).toMatchObject({ state: 'refused', reason: 'ambiguous_membership' });
  });

  it('refuses a chapter that names a paragraph the revision does not have', () => {
    const result = buildChapterIndex(facts({
      chapters: chapterDeclarationsFromResearchFirstChapter(['p-nl007-c01', 'p-nl007-not-here']),
    }));
    expect(result).toMatchObject({ state: 'refused', reason: 'source_missing' });
  });

  it('resolves nothing against a refused revision', () => {
    const refused = buildChapterIndex(facts({ storyboard: { shots: [...SHOTS, { ...SHOTS[0]! }], explainer_scenes: SCENES }, consumers: null }));
    expect(refused.state).toBe('refused');
    const resolution = resolveAnchor({
      anchor_id: 'anchor-on-refused',
      project_id: PROJECT,
      snapshot_id: SNAPSHOT,
      source_digest: SOURCE_DIGEST,
      revision: 7,
      target: { format: ANCHOR_TARGET_FORMAT, kind: 'shot', shot_id: 'shot-nl007-pmi' },
      observed_start_frame: 2276,
      observed_end_frame_exclusive: 2760,
      body: '反馈',
      state: 'open',
      created_at: '2026-12-10T00:00:00.000Z',
    }, refused);
    expect(resolution).toMatchObject({ state: 'stale', reason: 'duplicate_id' });
  });
});

describe('NL-013 the research profile declares one chapter, and the rest stays unassigned', () => {
  it('keeps the declared first chapter and leaves the other paragraphs unassigned', () => {
    const projected = index({
      chapters: chapterDeclarationsFromResearchFirstChapter(['p-nl007-c01', 'p-nl007-c02', 'p-nl007-c03']),
    });
    expect(projected.chapters).toHaveLength(1);
    expect(projected.chapters[0]!.paragraph_ids).toEqual(['p-nl007-c01', 'p-nl007-c02', 'p-nl007-c03']);
    expect(projected.chapters[0]!.start_frame).toBe(0);
    expect(projected.chapters[0]!.end_frame_exclusive).toBe(2276);
    expect(projected.unassigned_paragraph_ids).toEqual(['p-nl007-c04', 'p-nl007-c05', 'p-nl007-c06']);
    // The paragraph of an unassigned part still resolves — to itself, with no chapter.
    const paragraph = projected.paragraphs.find((entry) => entry.paragraph_id === 'p-nl007-c04')!;
    expect(paragraph.chapter_key).toBeNull();
  });
});

/* ---------------------------------------------------------------------------------------- */
/* The review finding: a paragraph or a chapter whose shots are not contiguous must not be    */
/* reported as one envelope — the envelope covers the other paragraph's shots.               */
/* ---------------------------------------------------------------------------------------- */

/** A board whose two paragraphs interleave: p-a's shots sit around p-b's shot. */
const INTERLEAVED_SCRIPT = {
  paragraphs: [
    { paragraph_id: 'p-a' },
    { paragraph_id: 'p-b' },
  ],
};

const INTERLEAVED_SHOTS = [
  { shot_id: 's-a-1', paragraph_id: 'p-a', duration_frames: 100 },
  { shot_id: 's-b-1', paragraph_id: 'p-b', duration_frames: 50 },
  { shot_id: 's-a-2', paragraph_id: 'p-a', duration_frames: 200 },
];

function interleavedIndexOf(
  shots: readonly { readonly shot_id: string; readonly paragraph_id: string; readonly duration_frames: number }[],
  sourceDigest: string,
  chapters: NonNullable<ChapterFactsInput['chapters']>,
) {
  const result = buildChapterIndex({
    project_id: PROJECT,
    snapshot_id: SNAPSHOT,
    source_digest: sourceDigest,
    revision: 7,
    fps: 30,
    script: { paragraphs: INTERLEAVED_SCRIPT.paragraphs.map((paragraph) => ({ ...paragraph })) },
    storyboard: { shots: shots.map((shot) => ({ ...shot })), explainer_scenes: [] },
    chapters,
  });
  if (result.state !== 'ok') throw new Error(`the interleaved fixture must project: ${result.reason} ${result.detail}`);
  return result.index;
}

function interleavedIndex(chapters: NonNullable<ChapterFactsInput['chapters']>) {
  return interleavedIndexOf(INTERLEAVED_SHOTS, SOURCE_DIGEST, chapters);
}

function anchorOn(kind: 'paragraph' | 'chapter', id: string, start: number, end: number): FeedbackAnchorFact {
  return {
    anchor_id: `anchor-${kind}-${id}`,
    project_id: PROJECT,
    snapshot_id: SNAPSHOT,
    source_digest: SOURCE_DIGEST,
    revision: 7,
    target: kind === 'paragraph'
      ? { format: ANCHOR_TARGET_FORMAT, kind: 'paragraph', paragraph_id: id }
      : { format: ANCHOR_TARGET_FORMAT, kind: 'chapter', chapter_key: id },
    observed_start_frame: start,
    observed_end_frame_exclusive: end,
    body: '交错段落上的反馈',
    state: 'open',
    created_at: '2026-12-10T00:00:00.000Z',
  };
}

describe('NL-013 an interleaved paragraph resolves to exact segments, never to an envelope', () => {
  it('splits the paragraph into the runs of its own shots', () => {
    const projected = interleavedIndex([
      { paragraph_ids: ['p-a'] },
      { paragraph_ids: ['p-b'] },
    ]);
    // The layout: s-a-1 [0,100), s-b-1 [100,150), s-a-2 [150,350).
    const paragraph = projected.paragraphs.find((entry) => entry.paragraph_id === 'p-a')!;
    expect(paragraph.shot_ids).toEqual(['s-a-1', 's-a-2']);
    // The chapter that holds only p-a is not contiguous — the other paragraph's shot sits
    // between its two.
    const chapter = projected.chapters.find((entry) => entry.paragraph_ids.length === 1
      && entry.paragraph_ids[0] === 'p-a')!;
    expect(chapter.contiguous).toBe(false);

    const resolution = resolveAnchor(anchorOn('paragraph', 'p-a', 0, 350), { state: 'ok', index: projected });
    expect(resolution.state).toBe('resolved');
    if (resolution.state !== 'resolved') return;
    // The exact frames: two runs, and the other paragraph's shot is in neither of them.
    expect(resolution.segments).toEqual([
      { start_frame: 0, end_frame_exclusive: 100, shot_ids: ['s-a-1'] },
      { start_frame: 150, end_frame_exclusive: 350, shot_ids: ['s-a-2'] },
    ]);
    for (const segment of resolution.segments) {
      expect(segment.shot_ids).not.toContain('s-b-1');
      // No segment covers the frames of the other paragraph.
      expect(segment.start_frame < 150 && segment.end_frame_exclusive > 100).toBe(false);
    }
    // The envelope is still the display range from the first to the last own frame.
    expect([resolution.start_frame, resolution.end_frame_exclusive]).toEqual([0, 350]);
    // And it does cover the other paragraph's frames — which is exactly why a review
    // must follow the segments and not the envelope.
    expect(resolution.start_frame < 100 && resolution.end_frame_exclusive > 150).toBe(true);
    expect(resolution.shot_ids).toEqual(['s-a-1', 's-a-2']);
  });

  it('splits the chapter into the runs of its own shots', () => {
    const projected = interleavedIndex([
      { paragraph_ids: ['p-a'] },
      { paragraph_ids: ['p-b'] },
    ]);
    const chapter = projected.chapters.find((entry) => entry.paragraph_ids.length === 1
      && entry.paragraph_ids[0] === 'p-a')!;
    const resolution = resolveAnchor(
      anchorOn('chapter', chapter.chapter_key, chapter.start_frame, chapter.end_frame_exclusive),
      { state: 'ok', index: projected },
    );
    expect(resolution.state).toBe('resolved');
    if (resolution.state !== 'resolved') return;
    expect(resolution.segments).toEqual([
      { start_frame: 0, end_frame_exclusive: 100, shot_ids: ['s-a-1'] },
      { start_frame: 150, end_frame_exclusive: 350, shot_ids: ['s-a-2'] },
    ]);
    expect(resolution.segments.flatMap((segment) => segment.shot_ids)).not.toContain('s-b-1');
  });

  it('keeps one segment when the chapter really is contiguous', () => {
    const projected = interleavedIndex([{ paragraph_ids: ['p-a', 'p-b'] }]);
    const chapter = projected.chapters[0]!;
    expect(chapter.contiguous).toBe(true);
    const resolution = resolveAnchor(
      anchorOn('chapter', chapter.chapter_key, chapter.start_frame, chapter.end_frame_exclusive),
      { state: 'ok', index: projected },
    );
    expect(resolution.state).toBe('resolved');
    if (resolution.state !== 'resolved') return;
    expect(resolution.segments).toEqual([
      { start_frame: 0, end_frame_exclusive: 350, shot_ids: ['s-a-1', 's-b-1', 's-a-2'] },
    ]);
  });

  it('gives a shot anchor exactly one segment', () => {
    const projected = interleavedIndex([{ paragraph_ids: ['p-a', 'p-b'] }]);
    const resolution = resolveAnchor({
      anchor_id: 'anchor-shot-s-b-1',
      project_id: PROJECT,
      snapshot_id: SNAPSHOT,
      source_digest: SOURCE_DIGEST,
      revision: 7,
      target: { format: ANCHOR_TARGET_FORMAT, kind: 'shot', shot_id: 's-b-1' },
      observed_start_frame: 100,
      observed_end_frame_exclusive: 150,
      body: '另一段的镜头',
      state: 'open',
      created_at: '2026-12-10T00:00:00.000Z',
    }, { state: 'ok', index: projected });
    expect(resolution.state).toBe('resolved');
    if (resolution.state !== 'resolved') return;
    expect(resolution.segments).toEqual([
      { start_frame: 100, end_frame_exclusive: 150, shot_ids: ['s-b-1'] },
    ]);
  });

  it('calls an envelope that stayed put "not envelope-relocated", even when the segments moved', () => {
    const before = interleavedIndexOf(INTERLEAVED_SHOTS, SOURCE_DIGEST, [{ paragraph_ids: ['p-a'] }]);
    // The same first and the same last frame, but the shots in between are not the
    // same ones any more: the paragraph's own runs move from [0,100)+[150,350) to
    // [0,150)+[200,350).
    const after = interleavedIndexOf([
      { shot_id: 's-a-1-later', paragraph_id: 'p-a', duration_frames: 150 },
      { shot_id: 's-b-1-later', paragraph_id: 'p-b', duration_frames: 50 },
      { shot_id: 's-a-2-later', paragraph_id: 'p-a', duration_frames: 150 },
    ], 'c'.repeat(64), [{ paragraph_ids: ['p-a'] }]);

    const made = feedbackAnchorFact({
      anchor_id: 'anchor-same-envelope',
      body: '包络没动，分段动了',
      created_at: '2026-12-10T00:00:00.000Z',
      target: { format: ANCHOR_TARGET_FORMAT, kind: 'paragraph', paragraph_id: 'p-a' },
      index: before,
    });
    expect(made.state).toBe('ok');
    if (made.state !== 'ok') return;
    expect([made.anchor.observed_start_frame, made.anchor.observed_end_frame_exclusive]).toEqual([0, 350]);

    const resolution = resolveAnchor(made.anchor, { state: 'ok', index: after });
    expect(resolution.state).toBe('resolved');
    if (resolution.state !== 'resolved') return;
    // The display envelope did not move, so the flag says nothing about the target.
    expect([resolution.start_frame, resolution.end_frame_exclusive]).toEqual([0, 350]);
    expect(resolution.envelope_relocated).toBe(false);
    // The exact frames did move, and the source digest no longer matches — that is what
    // `segments` and `same_source_digest` are for. (A digest that matches says nothing
    // about the revision: two revisions can share one digest.)
    expect(resolution.segments).toEqual([
      { start_frame: 0, end_frame_exclusive: 150, shot_ids: ['s-a-1-later'] },
      { start_frame: 200, end_frame_exclusive: 350, shot_ids: ['s-a-2-later'] },
    ]);
    expect(resolution.same_source_digest).toBe(false);
  });
});

describe('NL-013 an anchor target of another format version is refused', () => {
  it('marks an anchor whose target format is another version stale', () => {
    const projected = index();
    const resolution = resolveAnchor({
      anchor_id: 'anchor-wrong-format',
      project_id: PROJECT,
      snapshot_id: SNAPSHOT,
      source_digest: SOURCE_DIGEST,
      revision: 7,
      target: { format: 'narralens.feedback-anchor-target@2', kind: 'shot', shot_id: 'shot-nl007-pmi' },
      observed_start_frame: 2276,
      observed_end_frame_exclusive: 2760,
      body: '另一个版本的锚点',
      state: 'open',
      created_at: '2026-12-10T00:00:00.000Z',
    } as unknown as FeedbackAnchorFact, { state: 'ok', index: projected });
    expect(resolution).toMatchObject({ state: 'stale', reason: 'invalid_target' });
    // And no anchor can be made on such a target.
    const made = feedbackAnchorFact({
      anchor_id: 'anchor-wrong-format-made',
      body: '另一个版本的锚点',
      created_at: '2026-12-10T00:00:00.000Z',
      target: { format: 'narralens.feedback-anchor-target@2', kind: 'shot', shot_id: 'shot-nl007-pmi' },
      index: projected,
    } as unknown as Parameters<typeof feedbackAnchorFact>[0]);
    expect(made).toMatchObject({ state: 'refused', reason: 'invalid_target' });
  });
});
