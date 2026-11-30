import { describe, expect, it } from 'vitest';
import { compilePersonalDraft, personalOutlineDigest, type PersonalDraftInput } from '../../../src/host/creative/personal-outline-plan.js';
import { digestBytes, draftVtt, planNativeDraft } from '../../../src/host/render/native-draft-plan.js';
import type { NativeDraftAsset } from '../../../src/host/render/assembly-ports.js';

// Planning fixtures only; no claim of synthesized voice or real media validation.
function input(): PersonalDraftInput {
  const outline = { format: 'narralens.personal-outline@1' as const, version: 1, topic: '先列大纲，再做视频', sections: [
    { section_id: 'opening', heading: '先说问题', narration: '先说清你要回答的问题。', visual_intent: '书桌素材与问题概念卡' },
    { section_id: 'answer', heading: '给出方法', narration: '再用三个步骤组织答案。', visual_intent: '步骤示意' },
  ] };
  const asset = (asset_id: string, kind: 'video' | 'audio', frames: number): NativeDraftAsset => ({
    project_id: 'personal1', asset_id, kind, absolute_path: '/unit-only/' + asset_id,
    sha256: digestBytes(asset_id), bytes: 100, duration_frames: frames,
    mime_type: kind === 'video' ? 'video/mp4' : 'audio/wav', source: { kind: 'owned', label: 'unit facts' },
    license: { status: 'cleared', commercial_use: true, label: 'unit facts only' }, rights_ref: 'unit-rights', recording_origin: null,
  });
  return { outline, approved_outline_sha256: personalOutlineDigest(outline),
    narration_segments: outline.sections.map((s, i) => ({ section_id: s.section_id, text_sha256: digestBytes(s.narration), duration_frames: i === 0 ? 901 : 899 })),
    visuals: [{ section_id: 'opening', shot_id: 'desk', asset_id: 'stock', concept_text: '' },
      { section_id: 'opening', shot_id: 'question', asset_id: null, concept_text: '问题 → 解释' },
      { section_id: 'answer', shot_id: 'steps', asset_id: null, concept_text: '列大纲 → 配旁白 → 配画面' }],
    assets: [asset('stock', 'video', 451), asset('voice', 'audio', 1800)], narration_asset_id: 'voice',
    project_id: 'personal1', target_root: '/unit-only/new-stage', protected_roots: ['/unit-only/assets'],
  };
}

describe('personal V1 approved-outline to existing native draft', () => {
  it('preserves section order and all measured speech frames across visual cuts', () => {
    const source = input(); const result = compilePersonalDraft(source);
    expect(result.script.paragraphs.map(p => p.paragraph_id)).toEqual(['opening', 'answer']);
    expect(result.storyboard.shots.map(s => s.duration_frames)).toEqual([451, 450, 899]);
    expect(planNativeDraft(result).totalFrames).toBe(1800);
    expect(result.width).toBe(1920); expect(result.height).toBe(1080);
    const vtt = draftVtt(planNativeDraft(result));
    expect(vtt).toContain('00:00:00.000 --> 00:00:15.033');
    expect(vtt).toContain('00:00:15.033 --> 00:00:30.033');
    expect(vtt).toContain('00:00:30.033 --> 00:01:00.000');
    (source.outline.sections[0] as { narration: string }).narration = 'mutable caller';
    expect(result.script.paragraphs[0]!.text).toBe('先说清你要回答的问题。');
  });
  it('refuses a changed confirmed outline and audio made from different text', () => {
    const changed = input(); (changed.outline.sections[0] as { narration: string }).narration = '另一观点';
    expect(() => compilePersonalDraft(changed)).toThrow(/confirmation/);
    const oldVoice = input(); (oldVoice.narration_segments[0] as { text_sha256: string }).text_sha256 = digestBytes('旧稿');
    expect(() => compilePersonalDraft(oldVoice)).toThrow(/different script/);
  });
  it('does not silently omit a section or accept duplicate/foreign speech facts', () => {
    const missing = input(); (missing.narration_segments as unknown[]).pop();
    expect(() => compilePersonalDraft(missing)).toThrow(/omits/);
    const duplicate = input(); (duplicate.narration_segments as unknown[]).push(duplicate.narration_segments[0]);
    expect(() => compilePersonalDraft(duplicate)).toThrow(/exactly once/);
    const foreign = input(); (foreign.visuals[0] as { section_id: string }).section_id = 'foreign';
    expect(() => compilePersonalDraft(foreign)).toThrow(/visual binding/);
  });
  it('requires probed complete narration, enough video and the existing cleared-rights gate', () => {
    const shortVoice = input(); (shortVoice.assets[1] as { duration_frames: number }).duration_frames = 1799;
    expect(() => compilePersonalDraft(shortVoice)).toThrow(/complete draft/);
    const shortVideo = input(); (shortVideo.assets[0] as { duration_frames: number }).duration_frames = 450;
    expect(() => compilePersonalDraft(shortVideo)).toThrow(/enough registered/);
    const unknown = input(); (unknown.assets[0]!.license as { status: string }).status = 'unknown';
    expect(() => compilePersonalDraft(unknown)).toThrow(/rights/);
  });
  it('rejects duration estimates, subminute films and missing visual coverage', () => {
    const estimated = input(); (estimated.narration_segments[0] as { duration_frames: number }).duration_frames = 900.5;
    expect(() => compilePersonalDraft(estimated)).toThrow(/integer frames/);
    const short = input(); (short.narration_segments[0] as { duration_frames: number }).duration_frames = 900;
    (short.assets[1] as { duration_frames: number }).duration_frames = 1799;
    expect(() => compilePersonalDraft(short)).toThrow(/60–180/);
    const noVisual = input(); (noVisual.visuals as unknown[]).pop();
    expect(() => compilePersonalDraft(noVisual)).toThrow(/needs visuals/);
  });
});

it('keeps noncommercial permission separate from legacy commercial rights and from unknown rights',()=>{
 const draft=compilePersonalDraft(input());
 const {intended_use:_personal,...legacy}=draft;
 const assets=draft.assets.map(a=>({...a,license:{...a.license,commercial_use:false}}));
 expect(()=>planNativeDraft({...legacy,assets})).toThrow(/rights/);
 const personal=planNativeDraft({...draft,assets,intended_use:'personal_noncommercial'});
 expect(personal.assets.every(a=>a.license.commercial_use===false)).toBe(true);
 expect(JSON.parse(personal.factJson).intended_use).toBe('personal_noncommercial');
 expect(personal.digest).not.toBe(planNativeDraft(legacy).digest);
 expect(()=>planNativeDraft({...draft,intended_use:'personal_noncommercial',assets:assets.map(a=>({...a,license:{...a.license,status:'unknown'}})) as typeof assets})).toThrow(/rights/);
});
