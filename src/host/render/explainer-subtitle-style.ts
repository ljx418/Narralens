import type {Storyboard} from '../../contracts/agent-driven-types.js';
/** Approved creator baseline for scene-aware drafts: 96px at a 1080px short edge.
 * Legacy drafts retain the pinned default byte shape. Source settings, not a second subtitle renderer. */
export function explainerSubtitleStyle(storyboard:Storyboard,pinnedStyle:unknown):unknown{
 const copy=structuredClone(pinnedStyle);
 if(!storyboard.explainer_scenes)return copy;
 if(!copy||typeof copy!=='object'||!('font'in copy)||!copy.font||typeof copy.font!=='object')throw new Error('INVALID_PINNED_SUBTITLE_STYLE');
 return {...copy,pos:{x:.5,y:.94},maxWidthPct:85,font:{...copy.font,sizePct:100*96/1080,letterSpacingEm:0}};
}
