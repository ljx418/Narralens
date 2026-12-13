import type {StagedNativeDraft} from './assembly-ports.js';
import {frameSeconds,type DraftPlan} from './native-draft-plan.js';
/** Deterministic entry markup, shared only for scene-aware source reconstruction. */
export function nativeDraftEntry(plan:DraftPlan,assets:StagedNativeDraft['assets']):string{
 const paths=new Map(assets.map(a=>[a.asset_id,a.path]));const visuals:string[]=[],concepts:string[]=[],sounds:string[]=[];let frame=0;
 for(const [index,shot]of plan.storyboard.shots.entries()){
  const scene=plan.storyboard.explainer_scenes?.find(s=>s.shot_id===shot.shot_id),page=`scenes/${String(index+1).padStart(3,'0')}.html`,duration=frameSeconds(shot.duration_frames),at=frameSeconds(frame),id=`shot-${shot.shot_id}`;
  if(shot.asset_id!==null){
   visuals.push(`<video id="${id}" src="${paths.get(shot.asset_id)}#t=0,${duration}" at="${at}"${plan.narration?' muted':''} style="object-fit: contain"></video>`);
   if(scene||shot.concept_text)concepts.push(`<iframe id="concept-${shot.shot_id}" src="${page}#t=0,${duration}" at="${at}" style="left: ${scene?0:Math.round(plan.width*.62)}px; top: ${scene?0:Math.round(plan.height*.06)}px; width: ${scene?plan.width:Math.round(plan.width*.34)}px; height: ${scene?plan.height:Math.round(plan.height*.74)}px"></iframe>`);
  }else visuals.push(`<iframe id="${id}" src="${page}#t=0,${duration}" at="${at}"></iframe>`);
  frame+=shot.duration_frames;
 }
 if(plan.narration)sounds.push(`<audio id="narration" src="${paths.get(plan.narration.asset_id)}" at="0"></audio>`);
 const sections=[concepts,visuals,sounds].filter(a=>a.length).map(a=>`<section>\n${a.join('\n')}\n</section>`).join('\n');
 return `<!doctype html>\n<html><head><meta charset="utf-8"><meta name="viewport" content="width=${plan.width}, height=${plan.height}"><title>Native draft</title></head><body>\n${sections}\n</body></html>\n`;
}
