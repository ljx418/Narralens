import {validateAgentDefinition} from '../../contracts/agent-driven-validator.js';
import type {ExplainerScene, ExplainerLayer, ExplainerSvgGroup, ExplainerText, Storyboard} from '../../contracts/agent-driven-types.js';
import {adaptExplainerSource, type AdaptedExplainerLabel, type AdaptedExplainerSourceOptions} from './explainer-source-adapter.js';
import {canonicalJson} from '../creative/digest.js';
import {semanticRoleLayerIds} from '../creative/explainer-semantic-roles.js';
import {rankedRecipe,compileRankedRecipe} from './datamagic-ranked-recipe.js';

export const EXPLAINER_SOURCES_PATH='scenes/explainer-sources.json';
const ok=(v:unknown):void=>{if(!v)throw new Error('INVALID_EXPLAINER_SCENE');};
const unique=(a:string[]):boolean=>new Set(a.map(s=>s.toLowerCase())).size===a.length;
const escape=(s:string):string=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const px=(v:number):string=>String(v/100);
/**
 * The source element an authored role label re-authors.
 *
 * The base diagram keeps every geometry and every alpha, but the source's own copy of a label
 * the scene authors is not drawn again: the label is shown exactly once, by the scene.
 *
 * The omission is bound to one embed and one explicitly located node — the source's own
 * marked label of one of its reveal groups — and never to a wording. A wording two embeds
 * share therefore cannot take both copies with it, and a plain text of the same wording
 * inside one embed is never taken with it either. Only a chain scene does this, so the frozen
 * comparison path renders byte for byte as before.
 */
function authoredRoleOmits(scene:ExplainerScene):ReadonlyMap<ExplainerSvgGroup,readonly string[]>{
 const omits=new Map<ExplainerSvgGroup,string[]>();
 if(scene.recipe!=='conditional_chain_v1')return omits;
 const roles=semanticRoleLayerIds(scene);
 const authored:{primitive:ExplainerText;claim_ids:readonly string[]}[]=[];
 for(const layer of scene.layers)if(roles.has(layer.layer_id))for(const p of layer.primitives)if(p.kind==='text')authored.push({primitive:p,claim_ids:layer.claim_ids});
 if(authored.length===0)return omits;
 const embeds:ExplainerSvgGroup[]=[];
 for(const layer of scene.layers)for(const p of layer.primitives)if(p.kind==='svg_group')embeds.push(p);
 if(embeds.length===0)return omits;
 const located:{embed:ExplainerSvgGroup;label:AdaptedExplainerLabel}[]=[];
 for(const embed of embeds){
  const adapted=adaptExplainerSource(embed,'svg-role-label');
  for(const label of adapted.labels)located.push({embed,label});
 }
 if(located.length===0)return omits;
 // The authored label's own place and wording identify the source element it re-authors.
 // Its colour is the accent's business, so it is not part of that identity.
 const sameElement=(left:ExplainerText,right:ExplainerText):boolean=>left.kind==='text'&&right.kind==='text'
  &&left.x===right.x&&left.y===right.y&&left.font_size===right.font_size&&left.text===right.text&&left.anchor===right.anchor;
 const sourceIdsOf=(claim_ids:readonly string[]):ReadonlySet<string>=>{
  const ids=new Set<string>();
  for(const claim of scene.claims)if(claim_ids.includes(claim.claim_id))for(const id of claim.source_ids)ids.add(id);
  return ids;
 };
 for(const entry of authored){
  const matches=located.filter(candidate=>sameElement(candidate.label.primitive,entry.primitive));
  let bound=matches.length===1?matches[0]!:undefined;
  if(bound===undefined&&matches.length>1){
   // Two embeds carry the very same label: the claim's own source says which one the scene
   // re-authors. Without that, the omission cannot be bound to one element.
   const allowed=sourceIdsOf(entry.claim_ids);
   const narrowed=matches.filter(candidate=>allowed.has(candidate.embed.source_ref));
   if(narrowed.length===1)bound=narrowed[0]!;
   else throw new Error('EXPLAINER_AUTHORED_LABEL_NOT_BINDABLE');
  }
  if(bound===undefined){
   // The scene authors a label the source does not carry at that place. If the source
   // declares the same wording somewhere else, the label would be shown twice and the
   // omission cannot be bound, so the scene is refused rather than guessed at.
   if(located.some(candidate=>candidate.label.text===entry.primitive.text))throw new Error('EXPLAINER_AUTHORED_LABEL_NOT_BINDABLE');
   continue;
  }
  const groups=omits.get(bound.embed)??[];
  groups.push(bound.label.group_id);
  omits.set(bound.embed,groups);
 }
 return omits;
}
/** The leave-out request of one embed, or none when the embed keeps every label of its own. */
function omitOptions(omits:ReadonlyMap<ExplainerSvgGroup,readonly string[]>,embed:ExplainerSvgGroup):AdaptedExplainerSourceOptions|undefined{
 const groups=omits.get(embed);
 return groups===undefined?undefined:{omitLabelGroups:groups};
}
/** Semantic checks after the closed Storyboard wire validator. References are
 * traceable claims inside that immutable artifact, not an external fact-check approval. */
export function checkExplainerScenes(board:Storyboard):void{
 const scenes=board.explainer_scenes;if(!scenes)return;
 ok(unique(scenes.map(s=>s.scene_id))&&unique(scenes.map(s=>s.shot_id)));
 let primitives=0,textTotal=0,points=0,svgNodes=0,svgBytes=0;
 for(const s of scenes){
  const shot=board.shots.find(x=>x.shot_id===s.shot_id);ok(shot&&shot.paragraph_id===s.paragraph_id&&shot.duration_frames===s.duration_frames);
  // One foreground authority, not an old concept card plus a new scene.
  ok(shot?.concept_text==='');
  ok(unique(s.sources.map(x=>x.source_id))&&unique(s.claims.map(x=>x.claim_id))&&unique(s.layers.map(x=>x.layer_id)));
  const source=new Map(s.sources.map(x=>[x.source_id,x]));const claims=new Map(s.claims.map(x=>[x.claim_id,x]));
  const omits=authoredRoleOmits(s);
  for(const c of s.claims){ok(unique(c.source_ids)&&c.source_ids.every(id=>source.has(id)));if(c.kind==='fact')ok(c.source_ids.length>0&&c.source_ids.every(id=>source.get(id)!.kind==='verified_data'));}
  if(s.recipe==='conditional_chain_v1'||s.recipe==='logistics_handdrawn_v1')ok(s.claims.every(c=>c.kind==='analysis'));
  const used=new Set<string>();
  for(const l of s.layers){
   ok(unique(l.claim_ids)&&l.claim_ids.every(id=>claims.has(id)));l.claim_ids.forEach(id=>used.add(id));
   for(const p of l.primitives){primitives++;
    if(p.kind==='rect')ok(p.x+p.width<=192000&&p.y+p.height<=108000);
    else if(p.kind==='text'){textTotal+=p.text.length;ok(p.x<=192000&&p.y<=108000&&!/[\u0000-\u001f\ud800-\udfff]/u.test(p.text));}
    else if(p.kind==='svg_group'){const a=adaptExplainerSource(p,`svg-${l.layer_id}-${l.primitives.indexOf(p)}`,omitOptions(omits,p));ok(source.get(p.source_ref)?.sha256===p.source_sha256);svgNodes+=a.nodeCount;svgBytes+=Buffer.byteLength(p.svg,'utf8');textTotal+=a.textCharacters;}
    else if(p.kind==='datamagic_ranked'){ok(source.has(p.source_ref));textTotal+=p.title.length+p.question.length+p.takeaway.length+p.metric_label.length+p.rows.reduce((n,r)=>n+r.label.length+r.caption.length,0);}
    else{points+=p.points.length;ok(p.points.every(([x,y])=>x-p.stroke_width/2>=0&&y-p.stroke_width/2>=0&&x+p.stroke_width/2<=192000&&y+p.stroke_width/2<=108000));}
   }
  }
  ok(used.size===claims.size);
  checkReveals(s);

 }
 ok(primitives<=2048&&textTotal<=48000&&points<=16384&&svgNodes<=8192&&svgBytes<=1024*1024);
 // Enforce the existing integer-only digest domain, including rejection of -0.
 canonicalJson(scenes);
}
function checkReveals(s:ExplainerScene):void{
 rankedRecipe(s);
 const omits=authoredRoleOmits(s);
 let last=-1;const initial=new Map<string,number>(),highlight=new Set<string>(),required=new Set<string>(),unsupportedDraw=new Set<string>(),unitTargets=new Set<string>(),unitParents=new Map<string,string[]>(),groupParents=new Map<string,string[]>();
 const key=(layer:string,group?:string):string=>layer+(group===undefined?'':'#'+group);
 for(const l of s.layers){
  required.add(key(l.layer_id));const groups=l.primitives.flatMap(p=>p.kind==='svg_group'?p.reveal_group_ids:p.kind==='datamagic_ranked'?p.rows.map(r=>r.row_id):[]);ok(unique(groups));
  for(const group of groups)required.add(key(l.layer_id,group));
  for(const [i,p] of l.primitives.entries())if(p.kind==='svg_group'){
   const a=adaptExplainerSource(p,`svg-${l.layer_id}-${i}`,omitOptions(omits,p));
   // Local use retains source fidelity with show; do not silently call an opacity fade a stroke draw.
   if(a.containsUse)unsupportedDraw.add(key(l.layer_id));
   for(const group of a.useRevealGroups)unsupportedDraw.add(key(l.layer_id,group));
   for(const group of p.reveal_group_ids)groupParents.set(key(l.layer_id,group),(a.revealAncestors[group]??[]).map(id=>key(l.layer_id,id)));
   for(const [group,count]of Object.entries(a.unitCounts))if(count>0&&count<=512&&!a.useRevealGroups.includes(group)){unitTargets.add(key(l.layer_id,group));unitParents.set(key(l.layer_id,group),(a.revealAncestors[group]??[]).map(id=>key(l.layer_id,id)));}
  }
 }
 for(const step of s.reveal_steps){
  const target=key(step.layer_id,step.group_id);
  ok(step.action!=='draw'||!unsupportedDraw.has(target));
  ok(step.action!=='unit_reveal'||(step.group_id!==undefined&&unitTargets.has(target)&&step.end_frame-step.start_frame>=25));
  ok(step.start_frame>=last&&step.start_frame<step.end_frame&&step.end_frame<=s.duration_frames&&required.has(target));last=step.start_frame;
  if(step.action==='highlight'){ok(initial.has(target)&&!highlight.has(target));highlight.add(target);}
  else{ok(!initial.has(target));initial.set(target,step.start_frame);}
 }
 ok(initial.size===required.size);
 for(const step of s.reveal_steps)if(step.action==='translate'){
  ok(step.group_id!==undefined&&(step.translation.dx!==0||step.translation.dy!==0)&&step.end_frame-step.start_frame>=2);
  // Only an explicit source-owned SVG group; never an imported recipe's private DOM.
  const layer=s.layers.find(l=>l.layer_id===step.layer_id)!;const primitive=layer.primitives.find(p=>p.kind==='svg_group'&&p.reveal_group_ids.includes(step.group_id!));ok(primitive?.kind==='svg_group');
  // Wrapping changes structural selectors. Retain existing static SVG support,
  // but this narrowly-scoped travel action refuses style-sheet-bearing sources.
  if(primitive?.kind==='svg_group')ok(!/<style(?:\s|>)/i.test(primitive.svg));
 }
 const unitActions=new Set(s.reveal_steps.filter(step=>step.action==='unit_reveal').map(step=>key(step.layer_id,step.group_id)));
 const translated=new Set(s.reveal_steps.filter(step=>step.action==='translate').map(step=>key(step.layer_id,step.group_id)));
 for(const target of new Set([...unitActions,...translated]))ok(!(groupParents.get(target)??[]).some(parent=>unitActions.has(parent)||translated.has(parent)));
 for(const target of unitActions)ok(!(unitParents.get(target)??[]).some(parent=>unitActions.has(parent))); 
 for(const step of s.reveal_steps)if(step.group_id!==undefined)ok(step.start_frame>=initial.get(key(step.layer_id))!);
}
function layerSvg(l:ExplainerLayer,omits:ReadonlyMap<ExplainerSvgGroup,readonly string[]>):string{
 return `<g data-layer="${escape(l.layer_id)}" id="${escape(l.layer_id)}">`+l.primitives.map((p,i)=>{
  if(p.kind==='svg_group')return adaptExplainerSource(p,`svg-${l.layer_id}-${i}`,omitOptions(omits,p)).svg;
  if(p.kind==='datamagic_ranked')throw new Error('RECIPE_MUST_USE_OWN_COMPILER_BRANCH');
  if(p.kind==='rect')return `<rect x="${px(p.x)}" y="${px(p.y)}" width="${px(p.width)}" height="${px(p.height)}" fill="${p.fill}"/>`;
  if(p.kind==='text')return `<text x="${px(p.x)}" y="${px(p.y)}" font-size="${px(p.font_size)}" fill="${p.fill}" text-anchor="${p.anchor}">${escape(p.text)}</text>`;
  return `<polyline points="${p.points.map(([x,y])=>px(x)+','+px(y)).join(' ')}" fill="none" stroke="${p.stroke}" stroke-width="${px(p.stroke_width)}" stroke-linejoin="round"/>`;
 }).join('')+'</g>';
}
/** Pure source compilation. No media generation, state store, render or adoption. */
export function compileExplainerScene(scene:ExplainerScene,width:number,height:number):string{
 validateAgentDefinition('ExplainerScene',scene);checkReveals(scene);
 if(rankedRecipe(scene))return compileRankedRecipe(scene,width,height);
 for(const l of scene.layers)for(const p of l.primitives)if(p.kind==='svg_group')ok(scene.sources.some(s=>s.source_id===p.source_ref&&s.sha256===p.source_sha256));
 const spec=canonicalJson({duration_frames:scene.duration_frames,reveal_steps:scene.reveal_steps}).replaceAll('<','\\u003c');
 const omits=authoredRoleOmits(scene);
 const authored=scene.layers.some(layer=>layer.primitives.some(primitive=>primitive.kind==='svg_group'&&primitive.backend==='narralens_authored'));
 const fontFamily=authored
  ? "'Microsoft YaHei','Noto Sans CJK SC','Source Han Sans SC','PingFang SC','WenQuanYi Zen Hei',sans-serif"
  : "'Microsoft YaHei','WenQuanYi Zen Hei',sans-serif";
 const page=`<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=${width}, height=${height}"><style>html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:transparent}body>svg,body>.veil{position:absolute;inset:0;width:100%;height:100%}body>.veil{background:rgba(0,0,0,.48)}body>svg{font-family:${fontFamily}}</style></head><body><div class="veil"></div><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">${scene.layers.map(l=>layerSvg(l,omits)).join('')}</svg><script>
const spec=${spec};const root=[...document.body.children].find(el=>el.localName==='svg');if(!root)throw new Error('Explainer canvas is unavailable');
// Source transforms remain untouched; only an owned wrapper travels.
for(const step of spec.reveal_steps.filter(s=>s.action==='translate')){
 const source=[...document.querySelectorAll('[data-reveal-group]')].find(g=>g.dataset.revealGroup===step.group_id&&g.closest('[data-layer]').dataset.layer===step.layer_id);
 if(!source)throw new Error('Missing translation source');
 const wrapper=document.createElementNS('http://www.w3.org/2000/svg','g');wrapper.dataset.revealGroup=source.dataset.revealGroup;source.removeAttribute('data-reveal-group');source.parentNode.insertBefore(wrapper,source);wrapper.appendChild(source);
}
const targets=[...document.querySelectorAll('[data-layer],[data-reveal-group]')].map(g=>({g,layer:g.closest('[data-layer]').dataset.layer,group:g.dataset.revealGroup,opacity:Number.isFinite(Number.parseFloat(getComputedStyle(g).opacity))?Number.parseFloat(getComputedStyle(g).opacity):1,transform:g.getAttribute('transform')}));
const geometry=new Map();for(const {g} of targets)for(const p of g.querySelectorAll('path,polyline,line,rect,circle,ellipse,polygon'))if(!geometry.has(p))geometry.set(p,{array:p.style.strokeDasharray,offset:p.style.strokeDashoffset});
// Local port: video-shotcraft chart-live-moves / unit-dot-swarm-regroup, pinned 4f1fa2d.
// 150 stiffness, 13 damping and 8-frame three-batch stagger; actual Plot units, no invented counts.
const units=new Map();for(const {g} of targets)for(const p of g.querySelectorAll('rect,circle,ellipse'))if(!p.closest('defs,mask,clipPath,pattern,marker')&&!units.has(p))units.set(p,{transform:p.getAttribute('transform'),styleOpacity:p.style.opacity,opacity:Number.isFinite(Number.parseFloat(getComputedStyle(p).opacity))?Number.parseFloat(getComputedStyle(p).opacity):1});

window.film={width:${width},height:${height},duration:${scene.duration_frames}/30,ready:document.fonts.ready.then(()=>{
 for(const step of spec.reveal_steps.filter(s=>s.action==='translate')){
  const g=targets.find(x=>x.layer===step.layer_id&&x.group===step.group_id).g;const b=g.getBBox();
  const a=root.getScreenCTM(),z=g.getScreenCTM();if(!a||!z)throw new Error('Translation bounds unavailable');const m=a.inverse().multiply(z);
  const points=[[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]].map(([x,y])=>[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f]);
  const dx=step.translation.dx/100,dy=step.translation.dy/100;
  if(points.some(([x,y])=>!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>1920||y>930||x+dx<0||y+dy<0||x+dx>1920||y+dy>930))throw new Error('Translation exits explainer safe area');
 }
 for(const text of root.querySelectorAll('text')){
  const b=text.getBBox();let corners=[[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]];
  if(typeof text.getScreenCTM==='function'&&typeof root.getScreenCTM==='function'){
   const a=root.getScreenCTM(),z=text.getScreenCTM();if(!a||!z)throw new Error('Explainer text transform is unavailable');const m=a.inverse().multiply(z);corners=corners.map(([x,y])=>{return [m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f]});
  }
  const bottom=text.closest('[data-svg-source]')?930:1080;
  if(corners.some(([x,y])=>!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>1920||y>bottom))throw new Error('Explainer text does not fit; revise source instead of clipping.');
 }
}),frame(t){
 const frame=Math.max(0,Math.min(spec.duration_frames-1,Math.round((Number.isFinite(t)?t:0)*30)));
 for(const [p,base] of geometry){p.style.strokeDasharray=base.array;p.style.strokeDashoffset=base.offset;}
 for(const [p,base]of units){if(base.transform===null)p.removeAttribute('transform');else p.setAttribute('transform',base.transform);p.style.opacity=base.styleOpacity;}
 for(const {g,layer,group,opacity,transform} of targets){
  if(transform===null)g.removeAttribute('transform');else g.setAttribute('transform',transform);
  const step=spec.reveal_steps.find(s=>s.layer_id===layer&&s.group_id===group&&s.action!=='highlight');const progress=step?Math.max(0,Math.min(1,(frame+1-step.start_frame)/(step.end_frame-step.start_frame))):0;
  g.style.opacity=opacity*(1-Math.pow(1-progress,3));
  if(step?.action==='translate'){
   // Constant-speed travel conveys transport, not a decorative easing overshoot.
   const travel=Math.max(0,Math.min(1,(frame-step.start_frame)/(step.end_frame-step.start_frame-1||1)));
   g.style.opacity=frame>=step.start_frame?opacity:0;
   // Convert the root-space displacement into this wrapper's parent space.
   const rootMatrix=root.getScreenCTM(),parentMatrix=g.parentNode.getScreenCTM();
   if(!rootMatrix||!parentMatrix)throw new Error('Translation coordinate transform unavailable');
   const m=parentMatrix.inverse().multiply(rootMatrix),dx=step.translation.dx/100*travel,dy=step.translation.dy/100*travel;
   g.setAttribute('transform','translate('+(m.a*dx+m.c*dy)+' '+(m.b*dx+m.d*dy)+')');
  }
  if(step?.action==='unit_reveal'){
   g.style.opacity=frame>=step.start_frame?opacity:0;let index=0;
   for(const p of g.querySelectorAll('rect,circle,ellipse')){const base=units.get(p);if(!base)continue;const local=frame-step.start_frame-(index++%3)*8;
    if(frame>=step.end_frame)continue;
    const seconds=Math.max(0,local)/30,wd=Math.sqrt(150-6.5*6.5),rest=Math.exp(-6.5*seconds)*(Math.cos(wd*seconds)+6.5/wd*Math.sin(wd*seconds));
    p.style.opacity=base.opacity*Math.max(0,Math.min(1,1-rest));p.setAttribute('transform',(base.transform??'')+' translate(0 '+(24*rest)+')');
   }
  }
  if(step?.action==='draw'&&progress<1)for(const p of g.querySelectorAll('path,polyline,line,rect,circle,ellipse,polygon'))if(typeof p.getTotalLength==='function'&&getComputedStyle(p).stroke!=='none'){
   const length=p.getTotalLength();p.style.strokeDasharray=length;p.style.strokeDashoffset=length*Math.pow(1-progress,3);
  }
 }
 const h=spec.reveal_steps.filter(s=>s.action==='highlight'&&frame>=s.start_frame&&frame<s.end_frame).at(-1);
 if(h){const focus=targets.find(t=>t.layer===h.layer_id&&t.group===h.group_id);for(const target of targets){
  const peer=h.group_id===undefined?target.group===undefined:target.group!==undefined&&target.layer===h.layer_id;
  if(peer&&target!==focus&&!(focus&&(target.g.contains(focus.g)||focus.g.contains(target.g))))target.g.style.opacity=Number(target.g.style.opacity)*.58;
 }}
 // SVG stroke raster caches can retain seek-history-dependent edge pixels even
 // when all declarative attributes match. Rebuild this scene's paint tree after
 // the complete frame update; preserve the authored root display value.
 const display=root.style.display;root.style.display='none';void root.getBoundingClientRect();root.style.display=display;
}};window.film.frame(0);
</script></body></html>
`;
 ok(Buffer.byteLength(page,'utf8')<=1024*1024);return page;
}
export function explainerSourceSidecar(board:Storyboard):string|null{
 return board.explainer_scenes?canonicalJson({format:'narralens.explainer-sources@1',authority:'storyboard-input-ref-not-external-fact-approval',scenes:board.explainer_scenes})+'\n':null;
}
