import { canonicalDraftJson, digestBytes, draftCheck, planNativeDraft } from '../render/native-draft-plan.js';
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
}

export interface PersonalDraftInput {
  readonly outline: PersonalOutline;
  /** A server-held confirmed content digest, not a boolean from a browser. */
  readonly approved_outline_sha256: string;
  readonly narration_segments: readonly NarrationSegmentFact[];
  readonly visuals: readonly PersonalVisual[];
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
  for (const section of value.outline.sections) {
    const segment = narration.get(section.section_id)!;
    draftCheck(segment.text_sha256 === digestBytes(section.narration), 'Narration was synthesized from a different script');
    const shots = value.visuals.filter(v => v.section_id === section.section_id);
    draftCheck(shots.length > 0 && segment.duration_frames >= shots.length, 'Each section needs visuals with nonzero durations');
    request.script.paragraphs.push({ paragraph_id: section.section_id, text: section.narration });
    const base = Math.floor(segment.duration_frames / shots.length);
    const remainder = segment.duration_frames % shots.length;
    shots.forEach((shot, index) => request.storyboard.shots.push({
      shot_id: shot.shot_id, paragraph_id: section.section_id, asset_id: shot.asset_id,
      duration_frames: base + (index < remainder ? 1 : 0),
      // Keep the section caption visible across visual cuts. This is section
      // timing from measured speech, not a claim of word-level alignment.
      caption: section.narration, concept_text: shot.concept_text,
    }));
  }
  const plan = planNativeDraft(request);
  draftCheck(plan.totalFrames >= 60 * 30 && plan.totalFrames <= 180 * 30, 'Personal V1 requires a measured 60–180 second film');
  return request;
}
