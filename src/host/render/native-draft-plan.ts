import { createHash } from 'node:crypto';
import {checkExplainerScenes} from './explainer-scene-compiler.js';
import { validateAgentDefinition } from '../../contracts/agent-driven-validator.js';
import type { Script, Storyboard, SubtitleCue } from '../../contracts/agent-driven-types.js';
import type { AssetLicense, AssetSource } from '../../contracts/types.js';
import type { NativeDraftAsset, NativeDraftCover, NativeDraftRequest } from './assembly-ports.js';

export class NativeDraftError extends Error {
  constructor(readonly code: 'INVALID_DRAFT' | 'DRAFT_RIGHTS_BLOCKED' | 'DRAFT_SOURCE_CHANGED' | 'DRAFT_PATH_REJECTED' | 'DRAFT_CANCELLED' | 'DRAFT_IO_FAILED' | 'DRAFT_FORMAT_UNAVAILABLE', message: string) {
    super(message); this.name = 'NativeDraftError';
  }
}
export function draftCheck(ok: unknown, message: string): asserts ok {
  if (!ok) throw new NativeDraftError('INVALID_DRAFT', message);
}
export function checkDraftAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new NativeDraftError('DRAFT_CANCELLED', 'Native draft preparation cancelled');
}
export const digestBytes = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
/** Stable JSON over contract facts, never host paths. */
export function canonicalDraftJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalDraftJson).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => `${JSON.stringify(key)}:${canonicalDraftJson(item)}`).join(',')}}`;
  const text = JSON.stringify(value); draftCheck(text !== undefined, 'Draft facts must be JSON'); return text;
}
const idOk = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id);
const textOk = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 6000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff]/u.test(value);
function uniqueIds(values: readonly string[], kind: string): void {
  draftCheck(values.every(idOk) && new Set(values.map(v => v.toLowerCase())).size === values.length, `Duplicate or aliased ${kind} identifiers`);
}
/** The media fact one shot needs: a registered VIDEO at least as long as the shot.
 * The creative layer and the plan layer share this one rule. */
export function checkShotMediaFact(shot: { readonly asset_id: string | null; readonly duration_frames: number }, byId: ReadonlyMap<string, NativeDraftAsset>): void {
  if (shot.asset_id === null) return;
  const asset = byId.get(shot.asset_id);
  draftCheck(asset?.kind === 'video' && asset.duration_frames >= shot.duration_frames, 'A shot requires enough registered video frames');
  // The pinned native parser quantizes trims to milliseconds. A rounded-up end
  // needs a legal source handle even when the requested frame count fits exactly.
  draftCheck(asset.duration_frames * 1000 >= Math.round(shot.duration_frames * 1000 / 30) * 30, 'A shot requires a registered source tail handle for the native millisecond trim');
}
/**
 * The independent subtitle cues of a storyboard, checked against the plan's own facts.
 *
 * A cue is a whole-film absolute frame interval [start_frame, end_frame) at 30fps with
 * its own text. The intervals are sorted, never overlap, and lie completely inside the
 * shot coverage of the paragraph they name; every paragraph of the script is spoken by
 * its own cues. These are planned intervals: they never claim a speech alignment.
 */
function checkSubtitleCues(script: Script, storyboard: Storyboard, totalFrames: number, hasNarration: boolean): void {
  const cues = storyboard.subtitle_cues;
  if (cues === undefined) return;
  const invalid = 'Invalid independent subtitle cues';
  // One subtitle source only: a planned caption and an independent cue are two
  // different truths about the same film and may not both be present.
  draftCheck(storyboard.shots.every(shot => !shot.caption), invalid);
  // The cues are read against the complete narration source, like the captions were.
  draftCheck(hasNarration, invalid);
  const ids = new Set<string>();
  for (const cue of cues) {
    draftCheck(textOk(cue.text), invalid);
    draftCheck(!ids.has(cue.cue_id.toLowerCase()), invalid);
    ids.add(cue.cue_id.toLowerCase());
    draftCheck(Number.isSafeInteger(cue.start_frame) && cue.start_frame >= 0
      && Number.isSafeInteger(cue.end_frame) && cue.end_frame > cue.start_frame && cue.end_frame <= totalFrames, invalid);
  }
  for (let index = 1; index < cues.length; index += 1) {
    draftCheck(cues[index]!.start_frame >= cues[index - 1]!.start_frame, invalid);
    draftCheck(cues[index]!.start_frame >= cues[index - 1]!.end_frame, invalid);
  }
  // The paragraph coverage: every paragraph's shots are one contiguous block, and a
  // cue lies completely inside the block of the paragraph it names.
  const coverage = new Map<string, { start: number; end: number; contiguous: boolean }>();
  let frame = 0;
  for (const shot of storyboard.shots) {
    const known = coverage.get(shot.paragraph_id);
    if (!known) coverage.set(shot.paragraph_id, { start: frame, end: frame + shot.duration_frames, contiguous: true });
    else {
      if (known.end !== frame) known.contiguous = false;
      known.end = frame + shot.duration_frames;
    }
    frame += shot.duration_frames;
  }
  for (const known of coverage.values()) draftCheck(known.contiguous, invalid);
  const byParagraph = new Map<string, SubtitleCue[]>();
  for (const cue of cues) {
    const known = coverage.get(cue.paragraph_id);
    draftCheck(known !== undefined, invalid);
    draftCheck(cue.start_frame >= known.start && cue.end_frame <= known.end, invalid);
    const list = byParagraph.get(cue.paragraph_id) ?? [];
    list.push(cue);
    byParagraph.set(cue.paragraph_id, list);
  }
  // Every paragraph of the script is spoken by its cues: the texts of one paragraph,
  // in time order and without whitespace, are the script of that paragraph.
  for (const paragraph of script.paragraphs) {
    const list = byParagraph.get(paragraph.paragraph_id) ?? [];
    draftCheck(list.length > 0, invalid);
    const spoken = list.map(cue => cue.text).join('').replace(/\s+/g, '');
    draftCheck(spoken === paragraph.text.replace(/\s+/g, ''), 'Independent subtitle cues must preserve script text');
  }
}
export interface DraftPlan {
  readonly projectId: string; readonly script: Script; readonly storyboard: Storyboard;
  readonly assets: readonly NativeDraftAsset[]; readonly narration: NativeDraftAsset | null;
  readonly totalFrames: number; readonly width: number; readonly height: number;
  readonly factJson: string; readonly digest: string;
  /** The timing authority of the planned subtitles: the storyboard plan, or the
   * explicit cue intervals the storyboard carries. Never a speech alignment claim. */
  readonly subtitleTimingBasis: 'storyboard_plan' | 'explicit_subtitle_cues';
  /** The ONE confirmed cover of this draft, or null when there is none. A cover is a
   * supplement: it never becomes a scene source and its absence is never a gate. */
  readonly cover: DraftPlanCover | null;
}

/** The cover facts the native tree and the plan fact carry. No host path. */
export interface DraftPlanCover {
  readonly cover_id: string; readonly candidate_set_id: string;
  /** The identifier the cover takes inside the native tree. */
  readonly asset_id: string;
  /** The registered asset the cover was derived from. */
  readonly source_asset_id: string;
  /** The location of the cover inside the native tree. Deterministic from its digest. */
  readonly relative_path: string;
  readonly media_type: 'image/png';
  readonly sha256: string; readonly bytes: number;
  readonly width: number; readonly height: number;
  readonly source: AssetSource; readonly license: AssetLicense; readonly rights_ref: string;
  /** The frozen binding of the intake selection this cover came from. */
  readonly selection_digest: string;
}

/** The identifier the cover takes inside the native tree. */
export const coverAssetId = (sha256: string): string => `cover-${sha256.slice(0, 32)}`;
/** The location of the cover inside the native tree. Deterministic from its digest. */
export const coverRelativePath = (sha256: string): string => `cover/cover-${sha256}.png`;

/** The cover of one draft, checked against the draft's own registered facts.
 *
 * A cover is derived from a registered asset of THIS draft and inherits that asset's
 * rights chain unchanged. It is a supplement: it is never a scene source, it never
 * becomes a shot and the plan does not require one. */
function checkCoverFacts(cover: NativeDraftCover, request: NativeDraftRequest, byId: ReadonlyMap<string, NativeDraftAsset>): DraftPlanCover {
  draftCheck(cover !== null && typeof cover === 'object', 'Invalid cover fact');
  draftCheck(cover.project_id === request.project_id, 'Invalid cover identity');
  draftCheck(/^cover-[a-f0-9]{32}$/.test(cover.cover_id), 'Invalid cover identity');
  draftCheck(/^[a-f0-9]{32}$/.test(cover.candidate_set_id), 'Invalid cover identity');
  draftCheck(/^[a-f0-9]{64}$/.test(cover.sha256) && Number.isSafeInteger(cover.bytes) && cover.bytes > 0, 'Invalid cover identity');
  draftCheck(Number.isSafeInteger(cover.width) && cover.width > 0 && Number.isSafeInteger(cover.height) && cover.height > 0, 'Invalid cover identity');
  draftCheck(/^[a-f0-9]{64}$/.test(cover.selection_digest), 'Invalid cover identity');
  draftCheck(typeof cover.absolute_path === 'string' && cover.absolute_path.trim().length > 0, 'Invalid cover identity');
  // The cover inherits the rights chain of the registered asset it was taken from.
  const source = byId.get(cover.source_asset_id);
  draftCheck(source !== undefined, 'The cover must be derived from a registered asset of this draft');
  draftCheck(!byId.has(coverAssetId(cover.sha256)), 'The cover identifier collides with a registered asset');
  draftCheck(cover.source !== null && typeof cover.source === 'object' && cover.source.kind === 'derived'
    && Array.isArray(cover.source.lineage) && cover.source.lineage.includes(cover.source_asset_id), 'The cover must be derived from a registered asset of this draft');
  draftCheck(Object.keys(cover.source).sort().join(',') === 'kind,label,lineage', 'Unexpected provenance fields');
  draftCheck(textOk(cover.source.label), 'Invalid asset provenance');
  draftCheck(cover.license !== null && typeof cover.license === 'object'
    && Object.keys(cover.license).sort().join(',') === 'commercial_use,label,status', 'Unexpected license fields');
  draftCheck(canonicalDraftJson(cover.license) === canonicalDraftJson(source.license) && cover.rights_ref === source.rights_ref,
    'The cover must inherit the rights chain of its source asset');
  if (cover.license.status !== 'cleared' || (cover.license.commercial_use !== true && request.intended_use !== 'personal_noncommercial')
    || !textOk(cover.rights_ref) || !textOk(cover.license.label)) {
    throw new NativeDraftError('DRAFT_RIGHTS_BLOCKED', 'The cover requires explicit cleared commercial rights');
  }
  return {
    cover_id: cover.cover_id,
    candidate_set_id: cover.candidate_set_id,
    asset_id: coverAssetId(cover.sha256),
    source_asset_id: cover.source_asset_id,
    relative_path: coverRelativePath(cover.sha256),
    media_type: 'image/png',
    sha256: cover.sha256,
    bytes: cover.bytes,
    width: cover.width,
    height: cover.height,
    source: cover.source,
    license: cover.license,
    rights_ref: cover.rights_ref,
    selection_digest: cover.selection_digest,
  };
}
/** Detaches mutable caller objects before the first asynchronous operation. */
export function planNativeDraft(request: NativeDraftRequest): DraftPlan {
  let script: Script, storyboard: Storyboard, assets: NativeDraftAsset[];
  try {
    script = structuredClone(validateAgentDefinition<Script>('Script', request.script));
    storyboard = structuredClone(validateAgentDefinition<Storyboard>('Storyboard', request.storyboard));
    assets = structuredClone([...request.assets]);
  } catch { throw new NativeDraftError('INVALID_DRAFT', 'Invalid Script, Storyboard or registry facts'); }
  draftCheck(idOk(request.project_id), 'Invalid project identifier');
  draftCheck(assets.every(asset => asset !== null && typeof asset === 'object'), 'Invalid registry fact');
  draftCheck(Number.isSafeInteger(request.width) && request.width >= 16 && request.width <= 8192 && Number.isSafeInteger(request.height) && request.height >= 16 && request.height <= 8192, 'Invalid native stage size');
  uniqueIds(script.paragraphs.map(p => p.paragraph_id), 'paragraph');
  uniqueIds(storyboard.shots.map(s => s.shot_id), 'shot');
  uniqueIds(assets.map(a => a.asset_id), 'asset');
  try { checkExplainerScenes(storyboard); } catch { throw new NativeDraftError('INVALID_DRAFT','Invalid explainer scene bindings or geometry'); }
  const paragraphs = new Set(script.paragraphs.map(p => p.paragraph_id));
  const usedParagraphs = new Set(storyboard.shots.map(s => s.paragraph_id));
  draftCheck(script.paragraphs.every(p => textOk(p.text)) && usedParagraphs.size === paragraphs.size && [...usedParagraphs].every(p => paragraphs.has(p)), 'Storyboard must cover the actual Script paragraphs');
  const byId = new Map(assets.map(a => [a.asset_id, a]));
  const usedAssets = new Set<string>();
  let totalFrames = 0;
  for (const shot of storyboard.shots) {
    draftCheck(!shot.caption || textOk(shot.caption), 'Invalid caption text');
    draftCheck(!shot.concept_text || textOk(shot.concept_text), 'Invalid concept text');
    draftCheck(shot.asset_id !== null || shot.concept_text.trim().length > 0 || storyboard.explainer_scenes?.some(scene=>scene.shot_id===shot.shot_id), 'A concept shot needs actual concept text or a bound scene');
    if (shot.asset_id !== null) {
      checkShotMediaFact(shot, byId);
      usedAssets.add(shot.asset_id);
    }
    totalFrames += shot.duration_frames;
  }
  draftCheck(Number.isSafeInteger(totalFrames) && totalFrames > 0, 'Invalid total frame count');
  draftCheck(request.narration_asset_id === null || idOk(request.narration_asset_id), 'Invalid narration identifier');
  const narration = request.narration_asset_id === null ? null : byId.get(request.narration_asset_id);
  if (request.narration_asset_id !== null) {
    draftCheck(narration?.kind === 'audio' && narration.duration_frames === totalFrames, 'Narration must cover the complete draft at 30 fps without trimming or retiming');
    usedAssets.add(request.narration_asset_id);
  } else {
    draftCheck(storyboard.shots.every(s => !s.caption), 'Native planned captions currently require the complete narration source');
  }
  draftCheck(usedAssets.size === assets.length, 'Only explicitly used registry assets may enter the draft');
  for (const asset of assets) {
    draftCheck(Object.keys(asset).sort().join(',') === 'absolute_path,asset_id,bytes,duration_frames,kind,license,mime_type,project_id,recording_origin,rights_ref,sha256,source', 'Unexpected registry fact fields');
    draftCheck(asset.project_id === request.project_id && /^[a-f0-9]{64}$/.test(asset.sha256) && Number.isSafeInteger(asset.bytes) && asset.bytes > 0 && Number.isSafeInteger(asset.duration_frames) && asset.duration_frames > 0, 'Invalid registry asset identity');
    draftCheck(asset.kind === 'video' || asset.kind === 'audio', 'Unsupported registry media kind');
    draftCheck(asset.kind === 'video' ? asset.mime_type === 'video/mp4' : ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4', 'audio/flac', 'audio/ogg', 'audio/webm'].includes(asset.mime_type), 'Unsupported registered media type');
    draftCheck(asset.recording_origin === null || ['human_recording', 'synthetic', 'unknown'].includes(asset.recording_origin), 'Invalid recording origin');
    if (asset.license?.status !== 'cleared' || (asset.license.commercial_use !== true && request.intended_use !== 'personal_noncommercial') || !textOk(asset.rights_ref) || !textOk(asset.license.label)) throw new NativeDraftError('DRAFT_RIGHTS_BLOCKED', 'Every used asset requires explicit cleared commercial rights');
    draftCheck(Object.keys(asset.license).sort().join(',') === 'commercial_use,label,status', 'Unexpected license fields');
    draftCheck(asset.source && ['owned', 'generated', 'licensed', 'derived'].includes(asset.source.kind) && textOk(asset.source.label), 'Invalid asset provenance');
    const sourceKeys = Object.keys(asset.source).sort().join(',');
    draftCheck(asset.source.kind === 'derived' ? sourceKeys === 'kind,label,lineage' : sourceKeys === 'kind,label' || sourceKeys === 'kind,label,uri', 'Unexpected provenance fields');
    if (asset.source.kind === 'derived') draftCheck(Array.isArray(asset.source.lineage) && asset.source.lineage.length > 0 && asset.source.lineage.every(idOk), 'Derived asset requires actual lineage');
    else if (asset.source.uri !== undefined) {
      let url: URL; try { url = new URL(asset.source.uri); } catch { throw new NativeDraftError('INVALID_DRAFT', 'Invalid provenance URI'); }
      draftCheck(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash, 'Provenance URI must not contain local paths or credentials');
    }
  }
  draftCheck(request.intended_use === undefined || request.intended_use === 'personal_noncommercial', 'Unknown intended use');
  // The cover is optional and it is a supplement: it is checked after every asset of
  // the draft, because it inherits the rights chain of one of them.
  const cover = request.cover === undefined ? null : checkCoverFacts(request.cover, request, byId);
  // The independent cues are checked last: every existing schema, identity and media
  // fact of the draft is a fact about the same film and is settled before them.
  // Imported, narrated vector motion must name the exact immutable audio and cue grid.
  // Silent graphics and historical primitive-only scenes retain their existing wire behaviour.
  const cueDigest=digestBytes(canonicalDraftJson(storyboard.subtitle_cues??[]));
  let shotStart=0;
  for(const shot of storyboard.shots){
    const scene=storyboard.explainer_scenes?.find(s=>s.shot_id===shot.shot_id);
    const binding=scene?.timing_binding;
    if(narration&&scene?.layers.some(l=>l.primitives.some(p=>p.kind==='svg_group'||p.kind==='datamagic_ranked')))
      draftCheck(binding!==undefined,'Narrated vector motion requires an audio and cue timing binding');
    if(binding)draftCheck(narration!==undefined&&narration!==null&&binding.narration_sha256===narration.sha256&&binding.shot_start_frame===shotStart&&binding.subtitle_cues_sha256===cueDigest,'Explainer timing binding is stale; rebuild motion against the current narration and cues');
    shotStart+=shot.duration_frames;
  }
  checkSubtitleCues(script, storyboard, totalFrames, narration !== null);
  const facts = { ...(request.intended_use?{intended_use:request.intended_use}:{}), format: 'narralens.native-draft-plan@1', status: 'SOURCE_ONLY', timing_basis: 'storyboard_plan', project_id: request.project_id, script, storyboard, narration_asset_id: request.narration_asset_id, width: request.width, height: request.height, fps: { num: 30, den: 1 }, assets: assets.map(({ absolute_path: _hostPath, ...asset }) => asset), ...(cover ? { cover } : {}) };
  const factJson = canonicalDraftJson(facts);
  return { projectId: request.project_id, script, storyboard, assets, narration: narration ?? null, totalFrames, width: request.width, height: request.height, factJson, digest: digestBytes(factJson), subtitleTimingBasis: storyboard.subtitle_cues !== undefined ? 'explicit_subtitle_cues' : 'storyboard_plan', cover };
}

export const escapeDraftHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const frameSeconds = (frame: number): string => (frame / 30).toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
const vttStamp = (frame: number): string => {
  const ms = Math.round(frame * 1000 / 30);
  return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};
/** The text of one subtitle cue: escaped for WebVTT and split into lines the way the
 * planned captions always were. */
const vttPayload = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').split(/\r\n?|\n/).map(line => line.replace(/[^\S\r\n]+/g, ' ').trim()).filter(Boolean).join('\n');
/** The effective subtitle source of a plan: the independent cues, the planned shot
 * captions, or none at all. Exactly one of them may be present. */
export const planSubtitleSource = (plan: DraftPlan): 'explicit_cues' | 'shot_captions' | null =>
  plan.storyboard.subtitle_cues !== undefined ? 'explicit_cues'
    : plan.storyboard.shots.some(shot => shot.caption) ? 'shot_captions' : null;
/** Native transcript control marker preserves pre-cut storyboard cues; it is no human approval. */
export function draftVtt(plan: DraftPlan): string {
  const independent = plan.storyboard.subtitle_cues;
  if (independent !== undefined) {
    // An independent cue keeps its own start and end, so it may cross a visual cut
    // without being cut with it and without repeating the whole section.
    const cues = independent.map(cue => `${vttStamp(cue.start_frame)} --> ${vttStamp(cue.end_frame)}\n${vttPayload(cue.text)}`);
    // Fixed transcripts.mjs CUT_NOTE_RE accepts this prefix; the suffix states real plan provenance.
    return `WEBVTT\n\nNOTE Each cue is one subtitle, timed from explicit subtitle cue intervals (not speech alignment).\n\n${cues.join('\n\n')}\n`;
  }
  let frame = 0;
  const cues = plan.storyboard.shots.flatMap(shot => {
    const start = frame; frame += shot.duration_frames;
    return shot.caption ? [`${vttStamp(start)} --> ${vttStamp(frame)}\n${vttPayload(shot.caption)}`] : [];
  });
  // Fixed transcripts.mjs CUT_NOTE_RE accepts this prefix; the suffix states real plan provenance.
  return `WEBVTT\n\nNOTE Each cue is one subtitle, timed from the storyboard plan (not speech alignment).\n\n${cues.join('\n\n')}\n`;
}
