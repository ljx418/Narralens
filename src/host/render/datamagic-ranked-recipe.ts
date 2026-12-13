import type {ExplainerScene,ExplainerRankedRecipe} from '../../contracts/agent-driven-types.js';
import {canonicalJson} from '../creative/digest.js';
import {DATAMAGIC_RUNTIME,DATAMAGIC_RUNTIME_SHA256} from './recipes/datamagic/runtime.generated.js';
export const DATAMAGIC_RUNTIME_PATH='scenes/datamagic-runtime.js';
export const datamagicRuntimeSource=():string=>DATAMAGIC_RUNTIME;
const fail=():never=>{throw new Error('INVALID_EXPLAINER_RECIPE');};
export function rankedRecipe(scene:ExplainerScene):ExplainerRankedRecipe|undefined {
 const found=scene.layers.flatMap(l=>l.primitives).filter(p=>p.kind==='datamagic_ranked');
 if(!found.length)return;
 if(found.length!==1||scene.layers.length!==1||scene.layers[0]!.primitives.length!==1||scene.recipe!=='comparison_v1')fail();
 const recipe=found[0] as ExplainerRankedRecipe;
 if(!scene.sources.some(s=>s.source_id===recipe.source_ref)||!scene.layers[0]!.claim_ids.some(id=>scene.claims.find(c=>c.claim_id===id)?.source_ids.includes(recipe.source_ref)))fail();
 if(new Set(recipe.rows.map(r=>r.row_id.toLowerCase())).size!==recipe.rows.length||recipe.rows.some(r=>r.value>recipe.maximum))fail();
 const layer=scene.layers[0]!.layer_id;
 const base=scene.reveal_steps.filter(s=>s.group_id===undefined);
 if(base.length!==1||base[0]!.layer_id!==layer||base[0]!.action!=='show'||base[0]!.start_frame!==0||base[0]!.end_frame!==1||scene.reveal_steps.length!==recipe.rows.length+1)fail();
 for(const row of recipe.rows){const steps=scene.reveal_steps.filter(s=>s.layer_id===layer&&s.group_id===row.row_id);if(steps.length!==1||steps[0]!.action!=='show'||steps[0]!.end_frame-steps[0]!.start_frame!==24||steps[0]!.end_frame+45>scene.duration_frames)fail();}
 const times=recipe.rows.map(r=>scene.reveal_steps.find(s=>s.group_id===r.row_id)!.start_frame).sort((a,b)=>a-b);if(times.some((t,i)=>i>0&&t-times[i-1]!<24))fail();
 return recipe;
}
export function compileRankedRecipe(scene:ExplainerScene,width:number,height:number):string {
 const recipe=rankedRecipe(scene)??fail();const row_frames=Object.fromEntries(recipe.rows.map(row=>[row.row_id,scene.reveal_steps.find(s=>s.group_id===row.row_id)!.start_frame]));
 const spec=canonicalJson({recipe,row_frames,duration_frames:scene.duration_frames,width,height}).replaceAll('<','\\u003c');
 return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${width},height=${height}"><meta name="narralens-recipe-runtime" content="${DATAMAGIC_RUNTIME_SHA256}"><style>html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:transparent}body>.veil{position:absolute;inset:0;background:rgba(0,0,0,.48)}#recipe-root{--recipe-accent:${recipe.accent??'#ef9572'};position:absolute;inset:0;width:1920px;height:1080px;transform-origin:0 0;transform:scale(${width/1920},${height/1080})}#recipe-root:before{content:'';position:absolute;inset:64px 64px 170px;background:#10252d;border-radius:24px;opacity:var(--editorial-stage,1)}.recipe-stage section,.recipe-stage>div:first-child>p,.recipe-stage>div:first-child>div:nth-child(4){opacity:var(--editorial-stage,1)!important}.recipe-stage h1{text-shadow:0 2px 18px #000}.recipe-stage>div:first-child>div:first-child,.recipe-stage footer{display:none!important}.recipe-stage>div:first-child{left:112px!important;top:100px!important;width:1696px!important}.recipe-stage h1{font-size:60px!important;margin:0 0 20px!important;line-height:1.15!important}.recipe-stage>div:first-child>p{font-size:36px!important;max-width:1600px;line-height:1.4!important}.recipe-stage>div:first-child>div:nth-child(4){position:absolute;left:0;top:710px;width:1696px;margin:0!important;padding-top:18px!important;border-color:var(--recipe-accent)!important;color:#f0c87b!important;font-size:36px!important}.recipe-stage>div:first-child>div:nth-child(5){display:none!important}.recipe-stage section{left:112px!important;right:112px!important;top:325px!important}.recipe-stage section>div:first-child{font-size:32px!important;padding-bottom:24px!important}.recipe-stage section>div:not(:first-child){height:${recipe.rows.length===3?132:170}px!important;grid-template-columns:70px 1fr 140px!important}.recipe-stage section>div>strong{font-size:76px!important}.recipe-stage section strong{font-variant-numeric:tabular-nums}</style></head><body><div class="veil"></div><div id="recipe-root"></div><script>window.__narralensRecipeInput=${spec};</script><script src="datamagic-runtime.js"></script><script>(()=>{const film=window.film,frame=film.frame.bind(film),input=${spec};const first=Math.min(...Object.values(input.row_frames));const start=Math.max(0,first-116);film.frame=t=>{const result=frame(t);const f=Math.max(0,Math.min(input.duration_frames-1,Math.round((Number.isFinite(t)?t:0)*30)));const mix=first<120?1:Math.max(0,Math.min(1,(f-start)/24));document.getElementById('recipe-root').style.setProperty('--editorial-stage',String(mix));return result;};film.frame(0);})();</script></body></html>\n`;
}
