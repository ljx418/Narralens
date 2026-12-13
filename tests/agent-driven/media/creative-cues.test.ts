import { describe, expect, it } from 'vitest';
import { compilePersonalDraft, personalOutlineDigest, type PersonalDraftInput, type PersonalVisual } from '../../../src/host/creative/personal-outline-plan.js';
import { digestBytes, draftVtt, planNativeDraft, type DraftPlan } from '../../../src/host/render/native-draft-plan.js';
import { validateAgentDefinition } from '../../../src/contracts/agent-driven-validator.js';
import type { NativeDraftAsset, NativeDraftRequest } from '../../../src/host/render/assembly-ports.js';
import type { Storyboard, SubtitleCue } from '../../../src/contracts/agent-driven-types.js';

/**
 * CREATIVE-CUES-01: explicit shot durations and independent subtitle cues.
 *
 * These are engineering fixtures over the existing plan/compile chain. They prove
 * program behaviour only: no user content, no real voice, no new film, no human
 * acceptance. The narration frames here are a stated measurement of a stated text,
 * never a word-count estimate.
 */
const NARRATION = '先看整体。再看细节。';

function asset(asset_id: string, kind: 'video' | 'audio', frames: number): NativeDraftAsset {
  return {
    project_id: 'personal1', asset_id, kind, absolute_path: '/unit-only/' + asset_id,
    sha256: digestBytes(asset_id), bytes: 100, duration_frames: frames,
    mime_type: kind === 'video' ? 'video/mp4' : 'audio/wav', source: { kind: 'owned', label: 'unit facts' },
    license: { status: 'cleared', commercial_use: true, label: 'unit facts only' }, rights_ref: 'unit-rights', recording_origin: null,
  };
}

/** The ADR-CREATIVE-001 acceptance shape: three unequal shots and two cues. */
function cueInput(overrides: {
  visuals?: readonly PersonalVisual[];
  cues?: readonly SubtitleCue[];
  narration?: Partial<{ duration_frames: number; text: string }>;
} = {}): PersonalDraftInput {
  const outline = {
    format: 'narralens.personal-outline@1' as const, topic: '独立字幕cue', version: 1,
    sections: [{ section_id: 'main', heading: '先看整体', narration: overrides.narration?.text ?? NARRATION, visual_intent: '概念卡与素材' }],
  };
  // The default is the legacy input: three shots without an explicit duration.
  const visuals: readonly PersonalVisual[] = overrides.visuals ?? [
    { shot_id: 'one', section_id: 'main', asset_id: 'stock', concept_text: '' },
    { shot_id: 'two', section_id: 'main', asset_id: 'stock', concept_text: '' },
    { shot_id: 'three', section_id: 'main', asset_id: 'stock', concept_text: '' },
  ];
  const input: PersonalDraftInput = {
    outline, approved_outline_sha256: personalOutlineDigest(outline),
    narration_segments: [{ section_id: 'main', text_sha256: digestBytes(outline.sections[0]!.narration), duration_frames: overrides.narration?.duration_frames ?? 1800 }],
    visuals, assets: [asset('stock', 'video', 1800), asset('voice', 'audio', 1800)],
    narration_asset_id: 'voice', project_id: 'personal1', target_root: '/unit-only/new-stage', protected_roots: ['/unit-only/assets'],
  };
  return overrides.cues === undefined ? input : { ...input, subtitle_cues: overrides.cues };
}

/** The three explicit shots of the ADR acceptance shape. */
const EXPLICIT_SHOTS: readonly PersonalVisual[] = [
  { shot_id: 'one', section_id: 'main', asset_id: 'stock', concept_text: '', duration_frames: 300 },
  { shot_id: 'two', section_id: 'main', asset_id: 'stock', concept_text: '', duration_frames: 600 },
  { shot_id: 'three', section_id: 'main', asset_id: 'stock', concept_text: '', duration_frames: 900 },
];

const ADR_CUES: readonly SubtitleCue[] = [
  { cue_id: 'c1', paragraph_id: 'main', start_frame: 0, end_frame: 600, text: '先看整体。' },
  { cue_id: 'c2', paragraph_id: 'main', start_frame: 600, end_frame: 1800, text: '再看细节。' },
];

describe('TIM-LEGACY: an input without the new fields keeps the old behaviour', () => {
  it('keeps the even split, the section caption and the storyboard plan timing basis', () => {
    const input = cueInput();
    const request = compilePersonalDraft(input);
    expect(request.storyboard.subtitle_cues).toBeUndefined();
    expect(request.storyboard.shots.map(shot => shot.duration_frames)).toEqual([600, 600, 600]);
    expect(request.storyboard.shots.every(shot => shot.caption === NARRATION)).toBe(true);
    const plan = planNativeDraft(request);
    expect(plan.subtitleTimingBasis).toBe('storyboard_plan');
    expect(plan.totalFrames).toBe(1800);
  });
  it('keeps the legacy VTT bytes and the legacy plan digest', () => {
    const plan = planNativeDraft(compilePersonalDraft(cueInput()));
    expect(draftVtt(plan)).toBe('WEBVTT\n\nNOTE Each cue is one subtitle, timed from the storyboard plan (not speech alignment).\n\n'
      + '00:00:00.000 --> 00:00:20.000\n先看整体。再看细节。\n\n'
      + '00:00:20.000 --> 00:00:40.000\n先看整体。再看细节。\n\n'
      + '00:00:40.000 --> 00:01:00.000\n先看整体。再看细节。\n');
  });
});

describe('TIM-EXPLICIT: explicit shot durations are used as given', () => {
  it('gives the native clips the explicit lengths and keeps the measured total', () => {
    const request = compilePersonalDraft(cueInput({ visuals: EXPLICIT_SHOTS }));
    expect(request.storyboard.shots.map(shot => shot.duration_frames)).toEqual([300, 600, 900]);
    const plan = planNativeDraft(request);
    expect(plan.totalFrames).toBe(1800);
    expect(plan.subtitleTimingBasis).toBe('storyboard_plan');
  });
  it('lets different sections choose explicit or legacy timing on their own', () => {
    const outline = {
      format: 'narralens.personal-outline@1' as const, topic: '两段', version: 1,
      sections: [
        { section_id: 'first', heading: '一', narration: '第一段。', visual_intent: 'x' },
        { section_id: 'second', heading: '二', narration: '第二段。', visual_intent: 'x' },
      ],
    };
    const input: PersonalDraftInput = {
      outline, approved_outline_sha256: personalOutlineDigest(outline),
      narration_segments: [
        { section_id: 'first', text_sha256: digestBytes('第一段。'), duration_frames: 900 },
        { section_id: 'second', text_sha256: digestBytes('第二段。'), duration_frames: 900 },
      ],
      visuals: [
        { shot_id: 'a', section_id: 'first', asset_id: 'stock', concept_text: '', duration_frames: 300 },
        { shot_id: 'b', section_id: 'first', asset_id: 'stock', concept_text: '', duration_frames: 600 },
        { shot_id: 'c', section_id: 'second', asset_id: 'stock', concept_text: '' },
      ],
      assets: [asset('stock', 'video', 1800), asset('voice', 'audio', 1800)],
      narration_asset_id: 'voice', project_id: 'personal1', target_root: '/unit-only/new-stage', protected_roots: ['/unit-only/assets'],
    };
    const request = compilePersonalDraft(input);
    expect(request.storyboard.shots.map(shot => shot.duration_frames)).toEqual([300, 600, 900]);
  });
});

describe('TIM-INVALID: an explicit duration that does not cover the section is refused', () => {
  const refuse = (overrides: Parameters<typeof cueInput>[0]): void => {
    expect(() => compilePersonalDraft(cueInput(overrides))).toThrow(/Explicit shot durations must cover the measured section exactly/);
  };
  it('refuses a section where only some shots are explicit', () => {
    refuse({ visuals: [EXPLICIT_SHOTS[0]!, { shot_id: 'two', section_id: 'main', asset_id: 'stock', concept_text: '' }, EXPLICIT_SHOTS[2]!] });
  });
  it('refuses a sum that is not the measured section length', () => {
    refuse({ visuals: [EXPLICIT_SHOTS[0]!, EXPLICIT_SHOTS[1]!, { shot_id: 'three', section_id: 'main', asset_id: 'stock', concept_text: '', duration_frames: 899 }] });
  });
  it('refuses a zero, a negative and a fractional duration', () => {
    const withDuration = (frames: number): PersonalVisual => ({ shot_id: 'one', section_id: 'main', asset_id: 'stock', concept_text: '', duration_frames: frames });
    refuse({ visuals: [withDuration(0), EXPLICIT_SHOTS[1]!, EXPLICIT_SHOTS[2]!] });
    refuse({ visuals: [withDuration(-300), EXPLICIT_SHOTS[1]!, EXPLICIT_SHOTS[2]!] });
    refuse({ visuals: [withDuration(300.5), EXPLICIT_SHOTS[1]!, EXPLICIT_SHOTS[2]!] });
  });
  it('refuses an explicit shot whose registered video is too short', () => {
    const input = cueInput({ visuals: [EXPLICIT_SHOTS[0]!, EXPLICIT_SHOTS[1]!, { shot_id: 'three', section_id: 'main', asset_id: 'stock', concept_text: '', duration_frames: 1900 }] });
    expect(() => compilePersonalDraft(input)).toThrow(/enough registered video frames/);
  });
  it('keeps the legacy refusal of a section without visuals', () => {
    const input = cueInput();
    expect(() => compilePersonalDraft({ ...input, visuals: [] })).toThrow(/needs visuals/);
  });
});

describe('CUE-INDEPENDENT: the cues keep their own intervals', () => {
  it('places the cues on their own frames and crosses the visual cuts', () => {
    const request = compilePersonalDraft(cueInput({ visuals: EXPLICIT_SHOTS, cues: ADR_CUES }));
    expect(request.storyboard.subtitle_cues).toEqual(ADR_CUES);
    expect(request.storyboard.shots.every(shot => shot.caption === '')).toBe(true);
    const plan = planNativeDraft(request);
    expect(plan.subtitleTimingBasis).toBe('explicit_subtitle_cues');
    expect(plan.storyboard.shots.map(shot => shot.duration_frames)).toEqual([300, 600, 900]);
    const vtt = draftVtt(plan);
    // Two cues only: the first crosses the 300 frame cut, the second the 900 frame one.
    expect(vtt.match(/ --> /g)).toHaveLength(2);
    expect(vtt).toContain('00:00:00.000 --> 00:00:20.000\n先看整体。');
    expect(vtt).toContain('00:00:20.000 --> 00:01:00.000\n再看细节。');
    expect(vtt).toContain('NOTE Each cue is one subtitle, timed from explicit subtitle cue intervals (not speech alignment).');
    expect(vtt).not.toContain(NARRATION);
  });
  it('accepts the cues in the public contract shape (schema only; the production wiring is the integration case)', () => {
    const request = compilePersonalDraft(cueInput({ visuals: EXPLICIT_SHOTS, cues: ADR_CUES }));
    const artifact: Storyboard = JSON.parse(JSON.stringify(request.storyboard));
    expect(() => validateAgentDefinition('Storyboard', artifact)).not.toThrow();
    const plan = planNativeDraft({ ...request, storyboard: artifact });
    expect(plan.storyboard.subtitle_cues).toHaveLength(2);
    expect(plan.subtitleTimingBasis).toBe('explicit_subtitle_cues');
  });
  it('refuses the empty cue list instead of reading it as "no subtitles"', () => {
    const input = cueInput({ cues: [] });
    expect(() => compilePersonalDraft(input)).toThrow();
  });
});

describe('CUE-INVALID: a cue that does not fit the film is refused', () => {
  const refuse = (cues: readonly SubtitleCue[], match: RegExp): void => {
    expect(() => compilePersonalDraft(cueInput({ cues }))).toThrow(match);
  };
  it('refuses a cue that ends after the film', () => {
    refuse([{ cue_id: 'c1', paragraph_id: 'main', start_frame: 0, end_frame: 1801, text: '先看整体。' }], /Invalid independent subtitle cues/);
  });
  it('refuses a reversed cue', () => {
    refuse([{ cue_id: 'c1', paragraph_id: 'main', start_frame: 600, end_frame: 600, text: '先看整体。' }], /Invalid independent subtitle cues/);
  });
  it('refuses two overlapping cues', () => {
    refuse([
      { cue_id: 'c1', paragraph_id: 'main', start_frame: 0, end_frame: 700, text: '先看整体。' },
      { cue_id: 'c2', paragraph_id: 'main', start_frame: 600, end_frame: 1800, text: '再看细节。' },
    ], /Invalid independent subtitle cues/);
  });
  it('refuses cues that are not sorted by their start', () => {
    refuse([
      { cue_id: 'c2', paragraph_id: 'main', start_frame: 600, end_frame: 1800, text: '再看细节。' },
      { cue_id: 'c1', paragraph_id: 'main', start_frame: 0, end_frame: 600, text: '先看整体。' },
    ], /Invalid independent subtitle cues/);
  });
  it('refuses a cue of a paragraph that does not exist', () => {
    refuse([{ cue_id: 'c1', paragraph_id: 'other', start_frame: 0, end_frame: 1800, text: NARRATION }], /Invalid independent subtitle cues/);
  });
  it('refuses two cues with the same identifier', () => {
    refuse([
      { cue_id: 'c1', paragraph_id: 'main', start_frame: 0, end_frame: 600, text: '先看整体。' },
      { cue_id: 'C1', paragraph_id: 'main', start_frame: 600, end_frame: 1800, text: '再看细节。' },
    ], /Invalid independent subtitle cues/);
  });
  it('refuses a cue that crosses the boundary of its paragraph', () => {
    const outline = {
      format: 'narralens.personal-outline@1' as const, topic: '两段', version: 1,
      sections: [
        { section_id: 'first', heading: '一', narration: '第一段。', visual_intent: 'x' },
        { section_id: 'second', heading: '二', narration: '第二段。', visual_intent: 'x' },
      ],
    };
    const input: PersonalDraftInput = {
      outline, approved_outline_sha256: personalOutlineDigest(outline),
      narration_segments: [
        { section_id: 'first', text_sha256: digestBytes('第一段。'), duration_frames: 900 },
        { section_id: 'second', text_sha256: digestBytes('第二段。'), duration_frames: 900 },
      ],
      visuals: [
        { shot_id: 'a', section_id: 'first', asset_id: 'stock', concept_text: '', duration_frames: 900 },
        { shot_id: 'b', section_id: 'second', asset_id: 'stock', concept_text: '', duration_frames: 900 },
      ],
      subtitle_cues: [{ cue_id: 'c1', paragraph_id: 'first', start_frame: 600, end_frame: 1200, text: '第一段。第二段。' }],
      assets: [asset('stock', 'video', 1800), asset('voice', 'audio', 1800)],
      narration_asset_id: 'voice', project_id: 'personal1', target_root: '/unit-only/new-stage', protected_roots: ['/unit-only/assets'],
    };
    expect(() => compilePersonalDraft(input)).toThrow(/Invalid independent subtitle cues/);
  });
  it('refuses a paragraph that no cue speaks', () => {
    const outline = {
      format: 'narralens.personal-outline@1' as const, topic: '两段', version: 1,
      sections: [
        { section_id: 'first', heading: '一', narration: '第一段。', visual_intent: 'x' },
        { section_id: 'second', heading: '二', narration: '第二段。', visual_intent: 'x' },
      ],
    };
    const input: PersonalDraftInput = {
      outline, approved_outline_sha256: personalOutlineDigest(outline),
      narration_segments: [
        { section_id: 'first', text_sha256: digestBytes('第一段。'), duration_frames: 900 },
        { section_id: 'second', text_sha256: digestBytes('第二段。'), duration_frames: 900 },
      ],
      visuals: [
        { shot_id: 'a', section_id: 'first', asset_id: 'stock', concept_text: '', duration_frames: 900 },
        { shot_id: 'b', section_id: 'second', asset_id: 'stock', concept_text: '', duration_frames: 900 },
      ],
      // The second paragraph has no cue of its own.
      subtitle_cues: [{ cue_id: 'c1', paragraph_id: 'first', start_frame: 0, end_frame: 900, text: '第一段。' }],
      assets: [asset('stock', 'video', 1800), asset('voice', 'audio', 1800)],
      narration_asset_id: 'voice', project_id: 'personal1', target_root: '/unit-only/new-stage', protected_roots: ['/unit-only/assets'],
    };
    expect(() => compilePersonalDraft(input)).toThrow(/Invalid independent subtitle cues/);
  });
  it('refuses a cue whose text drops or changes a sentence of the script', () => {
    refuse([
      { cue_id: 'c1', paragraph_id: 'main', start_frame: 0, end_frame: 600, text: '先看整体' },
      { cue_id: 'c2', paragraph_id: 'main', start_frame: 600, end_frame: 1800, text: '再看细节。' },
    ], /Independent subtitle cues must preserve script text/);
    refuse([
      { cue_id: 'c1', paragraph_id: 'main', start_frame: 0, end_frame: 600, text: '先看整体。' },
      { cue_id: 'c2', paragraph_id: 'main', start_frame: 600, end_frame: 1800, text: '换一句。' },
    ], /Independent subtitle cues must preserve script text/);
  });
  it('refuses two subtitle sources: a planned caption and an independent cue', () => {
    const request = compilePersonalDraft(cueInput({ cues: ADR_CUES }));
    const both: Storyboard = { ...request.storyboard, shots: request.storyboard.shots.map((shot, index) => index === 0 ? { ...shot, caption: '先看整体。' } : shot) };
    expect(() => planNativeDraft({ ...request, storyboard: both })).toThrow(/Invalid independent subtitle cues/);
  });
});

describe('CUE-ESCAPE: the cue text stays readable and safe', () => {
  it('keeps the punctuation, the line break and escapes the markup characters', () => {
    const text = '第一句：“你好！”\n第二句 <b>&</b>';
    const outline = {
      format: 'narralens.personal-outline@1' as const, topic: '转义', version: 1,
      sections: [{ section_id: 'main', heading: 'x', narration: text, visual_intent: 'x' }],
    };
    const input: PersonalDraftInput = {
      outline, approved_outline_sha256: personalOutlineDigest(outline),
      narration_segments: [{ section_id: 'main', text_sha256: digestBytes(text), duration_frames: 1800 }],
      visuals: [{ shot_id: 'one', section_id: 'main', asset_id: 'stock', concept_text: '', duration_frames: 1800 }],
      subtitle_cues: [{ cue_id: 'c1', paragraph_id: 'main', start_frame: 0, end_frame: 1800, text }],
      assets: [asset('stock', 'video', 1800), asset('voice', 'audio', 1800)],
      narration_asset_id: 'voice', project_id: 'personal1', target_root: '/unit-only/new-stage', protected_roots: ['/unit-only/assets'],
    };
    const plan = planNativeDraft(compilePersonalDraft(input));
    const vtt = draftVtt(plan);
    expect(vtt).toContain('第一句：“你好！”\n第二句 &lt;b&gt;&amp;&lt;/b&gt;');
    expect(vtt).not.toContain('<b>');
    expect(vtt.match(/ --> /g)).toHaveLength(1);
  });
});

describe('DIGEST: the facts of the film change with its cues and its timing', () => {
  const digestOf = (input: PersonalDraftInput): string => planNativeDraft(compilePersonalDraft(input)).digest;
  it('changes the plan digest when a cue text, a cue time or a shot length changes', () => {
    const base = digestOf(cueInput({ cues: ADR_CUES }));
    const text = digestOf(cueInput({ cues: [{ ...ADR_CUES[0]!, text: '先看整体。 ' }, ADR_CUES[1]!] }));
    const time = digestOf(cueInput({ cues: [ADR_CUES[0]!, { ...ADR_CUES[1]!, end_frame: 1799 }] }));
    const shot = digestOf(cueInput({ cues: ADR_CUES, visuals: [{ shot_id: 'one', section_id: 'main', asset_id: 'stock', concept_text: '', duration_frames: 301 }, { shot_id: 'two', section_id: 'main', asset_id: 'stock', concept_text: '', duration_frames: 600 }, { shot_id: 'three', section_id: 'main', asset_id: 'stock', concept_text: '', duration_frames: 899 }] }));
    expect(text).not.toBe(base);
    expect(time).not.toBe(base);
    expect(shot).not.toBe(base);
    expect(base).toBe(digestOf(cueInput({ cues: ADR_CUES })));
  });
});

describe('CUE-CONTAINER: a malformed cue container is the contract\'s refusal, not a raw error', () => {
  it('refuses a cue container that is not a list', () => {
    for (const container of [null, {}, 'cues']) {
      const input = cueInput({ cues: ADR_CUES });
      const broken = { ...input, subtitle_cues: container } as unknown as PersonalDraftInput;
      expect(() => compilePersonalDraft(broken)).toThrow(/Invalid Script, Storyboard or registry facts/);
    }
  });
  it('refuses a cue list that holds something that is not a cue', () => {
    const input = cueInput({ cues: ADR_CUES });
    const broken = { ...input, subtitle_cues: [null] } as unknown as PersonalDraftInput;
    expect(() => compilePersonalDraft(broken)).toThrow(/Invalid Script, Storyboard or registry facts/);
  });
  it('keeps the malformed registry refusal of the plan layer', () => {
    const input = cueInput();
    const noAssets = { ...input, assets: null } as unknown as PersonalDraftInput;
    expect(() => compilePersonalDraft(noAssets)).toThrow(/Invalid Script, Storyboard or registry facts/);
    const nullAsset = { ...input, assets: [null] } as unknown as PersonalDraftInput;
    expect(() => compilePersonalDraft(nullAsset)).toThrow(/Invalid registry fact/);
  });
});

describe('VOICE-BOUNDARY: the execution layer still needs a real measured narration', () => {
  it('refuses a cue film whose narration does not cover the whole timeline', () => {
    const input = cueInput({ cues: ADR_CUES });
    const short = { ...input, assets: [asset('stock', 'video', 1800), asset('voice', 'audio', 1799)] };
    expect(() => compilePersonalDraft(short)).toThrow(/complete draft/);
  });
  it('refuses a cue film without a narration source at all', () => {
    const input = cueInput({ cues: ADR_CUES });
    const request = compilePersonalDraft(input);
    expect(() => planNativeDraft({ ...request, narration_asset_id: null, assets: request.assets.filter(a => a.kind !== 'audio') }))
      .toThrowError(expect.objectContaining({ code: 'INVALID_DRAFT', message: 'Invalid independent subtitle cues' }));
  });
  it('keeps the measured frames a fact of the narration, never of the text length', () => {
    const input = cueInput({ visuals: EXPLICIT_SHOTS, cues: ADR_CUES, narration: { duration_frames: 1799 } });
    expect(() => compilePersonalDraft(input)).toThrow(/Explicit shot durations must cover the measured section exactly/);
  });
});
