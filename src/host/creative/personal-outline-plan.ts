import { canonicalDraftJson, digestBytes, draftCheck, checkShotMediaFact, NativeDraftError, planNativeDraft } from '../render/native-draft-plan.js';
import { validateAgentDefinition } from '../../contracts/agent-driven-validator.js';
import type { SubtitleCue } from '../../contracts/agent-driven-types.js';
import type { NativeDraftAsset, NativeDraftRequest } from '../render/assembly-ports.js';

/** Personal V1 preparation. These facts are inputs to the existing native draft,
 * never another authoritative timeline or permission to commit a project. */
export interface PersonalOutline {
  readonly format: 'narralens.personal-outline@1';
  readonly topic: string;
  readonly version: number;
  readonly sections: readonly {
    readonly section_id: string;
    readonly heading: string;
    readonly narration: string;
    readonly visual_intent: string;
  }[];
}

export interface NarrationSegmentFact {
  readonly section_id: string;
  /** Binds the actual synthesized segment to the approved text. */
  readonly text_sha256: string;
  /** Measured/conformed frames at 30fps, not a word-count estimate. */
  readonly duration_frames: number;
}

export interface PersonalVisual {
  readonly shot_id: string;
  readonly section_id: string;
  /** A registered video or an image already converted to a registered video. */
  readonly asset_id: string | null;
  readonly concept_text: string;
  /** The explicit shot duration at 30fps. Leaving it out for every shot of a section
   * keeps the legacy even split; one explicit shot makes the whole section explicit. */
  readonly duration_frames?: number;
}

export interface PersonalDraftInput {
  readonly outline: PersonalOutline;
  /** A server-held confirmed content digest, not a boolean from a browser. */
  readonly approved_outline_sha256: string;
  readonly narration_segments: readonly NarrationSegmentFact[];
  readonly visuals: readonly PersonalVisual[];
  /** The independent subtitle cues of the whole film, in the public contract shape.
   * They are planned intervals, never a speech alignment claim. */
  readonly subtitle_cues?: readonly SubtitleCue[];
  readonly narration_asset_id: string;
  readonly assets: readonly NativeDraftAsset[];
  readonly project_id: string;
  readonly target_root: string;
  readonly protected_roots: readonly string[];
}

const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(v);
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 6000;

export function personalOutlineDigest(outline: PersonalOutline): string {
  draftCheck(outline?.format === 'narralens.personal-outline@1', 'Unsupported personal outline');
  draftCheck(Number.isSafeInteger(outline.version) && outline.version > 0 && text(outline.topic), 'Invalid outline version or topic');
  draftCheck(Array.isArray(outline.sections) && outline.sections.length > 0 && outline.sections.length <= 64, 'An outline needs sections');
  const ids = new Set<string>();
  for (const section of outline.sections) {
    draftCheck(section && id(section.section_id) && !ids.has(section.section_id.toLowerCase()), 'Invalid or duplicate outline section');
    ids.add(section.section_id.toLowerCase());
    draftCheck(text(section.heading) && text(section.narration) && text(section.visual_intent), 'Each section needs heading, narration and visual intent');
  }
  return digestBytes(canonicalDraftJson(outline));
}

/** Pure preparation: the assembler still verifies asset bytes/rights; only the
 * existing Coordinator may adopt its result, and export uses a committed snapshot. */
export function compilePersonalDraft(input: PersonalDraftInput): NativeDraftRequest {
  return compileMeasuredDraft(input,60*30,180*30);
}
/** Same native format and measured audio binding, with the registered research limit. */
export function compileResearchDraft(input: PersonalDraftInput): NativeDraftRequest {
  return compileMeasuredDraft(input,1,108000);
}
function compileMeasuredDraft(input: PersonalDraftInput,minFrames:number,maxFrames:number): NativeDraftRequest {
  const value = structuredClone(input);
  draftCheck(personalOutlineDigest(value.outline) === value.approved_outline_sha256, 'The outline changed after confirmation');
  draftCheck(Array.isArray(value.narration_segments) && Array.isArray(value.visuals), 'Missing narration or visual facts');
  const sectionIds = new Set(value.outline.sections.map(s => s.section_id));
  const narration = new Map<string, NarrationSegmentFact>();
  for (const segment of value.narration_segments) {
    draftCheck(segment && sectionIds.has(segment.section_id) && !narration.has(segment.section_id), 'Narration must name each section exactly once');
    draftCheck(Number.isSafeInteger(segment.duration_frames) && segment.duration_frames > 0, 'Narration duration must be measured integer frames');
    narration.set(segment.section_id, segment);
  }
  draftCheck(narration.size === sectionIds.size, 'Narration omits an outline section');
  const visualIds = new Set<string>();
  for (const visual of value.visuals) {
    draftCheck(visual && sectionIds.has(visual.section_id) && id(visual.shot_id) && !visualIds.has(visual.shot_id.toLowerCase()), 'Invalid or duplicate visual binding');
    visualIds.add(visual.shot_id.toLowerCase());
    draftCheck(visual.asset_id === null ? text(visual.concept_text) : id(visual.asset_id), 'A visual needs an asset or editable concept text');
  }
  const request: NativeDraftRequest = {
    intended_use: 'personal_noncommercial',
    project_id: value.project_id, target_root: value.target_root, protected_roots: value.protected_roots,
    width: 1920, height: 1080, assets: value.assets, narration_asset_id: value.narration_asset_id,
    script: { kind: 'script', paragraphs: [] }, storyboard: { kind: 'storyboard', fps: 30, shots: [] },
  };
  // The cues are a public contract fact: their shape is settled before any local
  // rule of this layer, and a malformed one is the contract's own refusal.
  if (value.subtitle_cues !== undefined) {
    if (!Array.isArray(value.subtitle_cues)) throw new NativeDraftError('INVALID_DRAFT', 'Invalid Script, Storyboard or registry facts');
    for (const cue of value.subtitle_cues) {
      try { validateAgentDefinition('SubtitleCue', cue); }
      catch { throw new NativeDraftError('INVALID_DRAFT', 'Invalid Script, Storyboard or registry facts'); }
    }
    request.storyboard.subtitle_cues = value.subtitle_cues.map(cue => ({ ...cue }));
  }
  // The registry facts are read here for the media fact of an explicit shot. A
  // malformed registry is the plan layer's own refusal and is not softened here.
  if (!Array.isArray(value.assets)) throw new NativeDraftError('INVALID_DRAFT', 'Invalid Script, Storyboard or registry facts');
  const registryWellFormed = value.assets.every(asset => asset !== null && typeof asset === 'object');
  const assetsById = new Map(registryWellFormed ? value.assets.map(asset => [asset.asset_id, asset]) : []);
  for (const section of value.outline.sections) {
    const segment = narration.get(section.section_id)!;
    draftCheck(segment.text_sha256 === digestBytes(section.narration), 'Narration was synthesized from a different script');
    const shots = value.visuals.filter(v => v.section_id === section.section_id);
    draftCheck(shots.length > 0, 'Each section needs visuals with nonzero durations');
    const explicit = shots.filter(shot => shot.duration_frames !== undefined);
    if (explicit.length > 0) {
      // One explicit shot makes the whole section explicit: no mixed timing, no
      // automatic remainder, no trimmed or stretched audio.
      draftCheck(explicit.length === shots.length, 'Explicit shot durations must cover the measured section exactly');
      for (const shot of shots) {
        const frames = shot.duration_frames!;
        draftCheck(Number.isSafeInteger(frames) && frames > 0, 'Explicit shot durations must cover the measured section exactly');
      }
      // The media fact of every explicit shot is settled before the sum, so the
      // plan layer does not report it after this layer's own rule. A malformed
      // registry is left to the plan layer, which owns that refusal.
      if (registryWellFormed) for (const shot of shots) checkShotMediaFact({ asset_id: shot.asset_id, duration_frames: shot.duration_frames! }, assetsById);
      const measured = shots.reduce((sum, shot) => sum + shot.duration_frames!, 0);
      draftCheck(measured === segment.duration_frames, 'Explicit shot durations must cover the measured section exactly');
    } else {
      draftCheck(segment.duration_frames >= shots.length, 'Each section needs visuals with nonzero durations');
    }
    request.script.paragraphs.push({ paragraph_id: section.section_id, text: section.narration });
    const base = explicit.length > 0 ? 0 : Math.floor(segment.duration_frames / shots.length);
    const remainder = explicit.length > 0 ? 0 : segment.duration_frames % shots.length;
    shots.forEach((shot, index) => request.storyboard.shots.push({
      shot_id: shot.shot_id, paragraph_id: section.section_id, asset_id: shot.asset_id,
      duration_frames: explicit.length > 0 ? shot.duration_frames! : base + (index < remainder ? 1 : 0),
      // With independent cues the film has exactly one subtitle source: the cues.
      // Without them the section caption stays visible across the visual cuts.
      // This is section timing from measured speech, not a claim of word-level alignment.
      caption: value.subtitle_cues !== undefined ? '' : section.narration, concept_text: shot.concept_text,
    }));
  }
  const plan = planNativeDraft(request);
  draftCheck(plan.totalFrames >= minFrames && plan.totalFrames <= maxFrames, maxFrames===5400?'Personal V1 requires a measured 60–180 second film':'Research V1 requires measured positive duration up to one hour');
  return request;
}
