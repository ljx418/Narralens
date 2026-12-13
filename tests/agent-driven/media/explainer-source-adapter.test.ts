import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Window} from 'happy-dom';
import type {ExplainerSvgGroup,ExplainerScene,Storyboard} from '../../../src/contracts/agent-driven-types.js';
import {adaptExplainerSource} from '../../../src/host/render/explainer-source-adapter.js';
import {compileExplainerScene,checkExplainerScenes} from '../../../src/host/render/explainer-scene-compiler.js';
import {sceneFixture} from './explainer-fixtures.js';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const svg=(body:string,attrs='')=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" ${attrs}>${body}</svg>`;
function source(raw=svg('<g id="first"><path d="M10 40 C40 20 70 70 100 40" fill="none" stroke="#123456"/></g><g id="second"><text x="30" y="80">解释</text></g>'),groups=['first','second']):ExplainerSvgGroup{return {kind:'svg_group',svg:raw,view_box:'0 0 1920 1080',source_ref:'source1',backend:'archify',backend_version:'2.17',source_sha256:'a'.repeat(64),output_sha256:sha(raw),license:'MIT',reveal_group_ids:groups};}
function scene(p=source()):ExplainerScene{const s=sceneFixture();s.layers[0]!.primitives=[p];s.reveal_steps=[{start_frame:0,end_frame:1,layer_id:'body',action:'show'},...p.reveal_group_ids.map((id,i)=>({start_frame:2+i*10,end_frame:8+i*10,layer_id:'body',group_id:id,action:'draw' as const}))];return s;}
function board(s:ExplainerScene):Storyboard{return {kind:'storyboard',fps:30,shots:[{shot_id:'s1',paragraph_id:'p1',asset_id:null,duration_frames:30,caption:'',concept_text:''}],explainer_scenes:[s]};}
describe('upstream vector fidelity and scoped static SVG',()=>{
 it('preserves a cubic curve, group transform, clipping, marker and original stroke dash',()=>{
  const p=source(svg('<defs><marker id="arrow" markerWidth="9" markerHeight="8"><path d="M0 0 L8 4 L0 8 Z"/></marker><clipPath id="clip"><rect width="300" height="200"/></clipPath></defs><g id="first" transform="translate(40 60) scale(2)"><path d="M10 40 C40 20 70 70 100 40" stroke="#123456" stroke-dasharray="4 2" marker-end="url(#arrow)" clip-path="url(#clip)"/></g>'),['first']);
  const out=adaptExplainerSource(p,'test');expect(out.svg).toContain('C40 20 70 70 100 40');expect(out.svg).toContain('translate(40 60) scale(2)');expect(out.svg).toContain('stroke-dasharray="4 2"');expect(out.svg).toContain('url(#test.n0)');expect(out.svg).toContain('url(#test.n1)');expect(out.revealTargets.first).toBe('test.n2');
 });
 it('adapts the actual Plot output and preserves both nested plots, cells, labels and axes',()=>{
  const raw=readFileSync(new URL('./fixtures/explainer-upstream/observable-plot-0.6.19.svg',import.meta.url),'utf8');const p=source(raw,[]);p.backend='observable_plot';p.backend_version='0.6.19';p.license='ISC';const a=adaptExplainerSource(p,'plot');
  expect(a.svg.match(/<svg\b/g)).toHaveLength(3);expect(a.svg.match(/<rect\b/g)).toHaveLength(105);expect(a.svg).toContain('83.53');expect(a.svg).toContain('17.69');expect(a.svg).toContain('2021国际元');expect(a.svg).toContain(String.raw`#plot\.scope :where(`);expect(a.svg).toContain('viewBox="0 0 840 450"');expect(a.svg).toContain('width="430"');expect(a.nodeCount).toBe((raw.match(/<[A-Za-z][^\s/>]*(?=[\s/>])/g)??[]).length);
 });
 it('preserves actual official Excalidraw rough geometry without re-drawing its paths',()=>{
  const raw=readFileSync(new URL('./fixtures/explainer-upstream/excalidraw-0.18.1.svg',import.meta.url),'utf8');const p=source(raw,[]);p.backend='excalidraw';p.backend_version='0.18.1';p.view_box='0 0 1920 900';
  const out=adaptExplainerSource(p,'rough');expect(out.svg.match(/<path\b/g)).toHaveLength((raw.match(/<path\b/g)??[]).length);
  expect(out.svg).toContain('rotate(');expect(out.svg).toContain('C484.27 -0.32');expect(out.svg).toContain('stroke-linecap="round"');
 });
 it('namespaces every definition and CSS ID while preserving classes and scoped custom properties',()=>{
  const p=source(svg('<style>:root{--ink:#abc}.card,#first{stroke:var(--ink);stroke-width:2}</style><g id="first" class="card"><path d="M0 0L20 20"/></g>'),['first']);const a=adaptExplainerSource(p,'one'),b=adaptExplainerSource(p,'two');expect(a.svg).toContain(String.raw`#one\.scope .one-root`);expect(a.svg).toContain(String.raw`#one\.scope .card,#one\.scope #one\.n0`);expect(b.svg).not.toContain('one.n0');expect(a.svg).toContain('var(--ink)');expect(a.svg).toBe(adaptExplainerSource(structuredClone(p),'one').svg);
 });
 it('retains pattern, gradient and local use definitions instead of discarding mature-tool geometry',()=>{const p=source(svg('<defs><linearGradient id="gradient"><stop offset="0" stop-color="#fff"/></linearGradient><pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse"><path id="shape" d="M0 0L10 10"/></pattern></defs><g id="first"><use href="#shape" fill="url(#gradient)"/></g>'),['first']);const a=adaptExplainerSource(p,'v');expect(a.svg).toContain('<pattern');expect(a.svg).toContain('<linearGradient');expect(a.svg).toContain('href="#v.n2"');});
 it('rejects byte tampering even when other provenance fields remain unchanged',()=>{const p=source();p.svg=p.svg.replace('解释','篡改');expect(()=>adaptExplainerSource(p,'a')).toThrow('INVALID_EXPLAINER_SVG_SOURCE');});
 it.each([
  ['script',svg('<script>alert(1)</script><rect width="1" height="1"/>')],['handler',svg('<rect onload="alert(1)"/>')],['foreignObject',svg('<foreignObject><div/></foreignObject>')],['external href',svg('<use href="https://example.com/x"/>')],['DTD','<!DOCTYPE svg [<!ENTITY x "boom">]>'+svg('<text>&x;</text>')],['wrong namespace','<svg xmlns="http://www.w3.org/1999/xhtml" viewBox="0 0 1920 1080"><rect/></svg>'],['duplicate id',svg('<g id="a"><rect/></g><path id="a"/>')],['missing URL definition',svg('<rect fill="url(#missing)"/>')],['unsafe inline style',svg('<rect style="position:fixed"/>')],['import',svg('<style>@import "https://x";</style><rect/>')],['external CSS URL',svg('<rect style="fill:url(https://x)"/>')],['CSS escaped external URL',svg('<rect style="fill:u\\72l(https://x)"/>')],['CSS animation',svg('<style>path{animation:spin 1s}</style><path/>')],['unknown attribute',svg('<rect data-unknown-safe="x" surprise="y"/>')],['injected execution marker',svg('<g data-layer="body"><rect/></g>')],['infinite path',svg('<path d="M1e999 0L10 10"/>')],['malformed XML',svg('<g><rect></g>')],['unknown element',svg('<video/>')],['CSS end tag',svg('<rect style="font-family:&quot;&lt;/style&gt;&lt;script&gt;x&lt;/script&gt;&quot;"/>')],
 ] as const)('rejects %s without executing or fetching anything',(_name,raw)=>{expect(()=>adaptExplainerSource(source(raw,[]),'a')).toThrow('INVALID_EXPLAINER_SVG_SOURCE');});
 it('enforces depth and source byte limits',()=>{expect(()=>adaptExplainerSource(source(svg('<g>'.repeat(50)+'<rect/>'+'</g>'.repeat(50)),[]),'a')).toThrow();expect(()=>adaptExplainerSource(source(svg('<desc>'+'字'.repeat(100000)+'</desc><rect/>'),[]),'a')).toThrow();});
 it('rejects missing or non-group reveal targets',()=>{expect(()=>adaptExplainerSource(source(svg('<rect id="first"/>'),['first']),'a')).toThrow();expect(()=>adaptExplainerSource(source(svg('<rect/>'),['missing']),'a')).toThrow();});
});
describe('same-scene source and sub-group reveal integration',()=>{
 it('uses the authored CJK fallback stack without changing existing upstream scene CSS',()=>{
  const authored=source();
  authored.backend='narralens_authored';
  authored.backend_version='1';
  authored.license='Narralens original layout; local review';
  const page=compileExplainerScene(scene(authored),1920,1080);
  expect(page).toContain("body>svg{font-family:'Microsoft YaHei','Noto Sans CJK SC'");
  expect(page).toContain('解释');
  expect(compileExplainerScene(scene(),1920,1080)).toContain("body>svg{font-family:'Microsoft YaHei','WenQuanYi Zen Hei',sans-serif}");
 });
 it('compiles official ztd SSR geometry through the existing closed scene contract',()=>{
  const raw=readFileSync(new URL('./fixtures/explainer-upstream/ztd-charts-0.13.1.svg',import.meta.url),'utf8');
  const p=source(raw,[]);p.backend='ztd_charts';p.backend_version='0.13.1';p.view_box='0 0 1780 786';p.license='MIT';
  const a=adaptExplainerSource(p,'ztd');
  expect(a.svg).not.toContain('«R0»');expect(a.svg).toContain('font-variant-numeric:tabular-nums');expect(a.svg).toContain('overflow="visible"');
  expect(a.svg.match(/<path\b/g)).toHaveLength((raw.match(/<path\b/g)??[]).length);
  expect(a.svg).toContain('中国');expect(a.svg).toContain('美国');expect(a.svg).toContain('2024');
  const s=scene(p);s.reveal_steps=[{layer_id:'graphic',start_frame:0,end_frame:1,action:'show'}];
  // Keep the fixture's declared layer identity rather than creating a second layer.
  s.reveal_steps[0]!.layer_id=s.layers[0]!.layer_id;
  expect(compileExplainerScene(s,1920,1080)).toContain('全球制造业增加值份额');
  expect(a.svg).toBe(adaptExplainerSource(p,'ztd').svg);
 });
 it('binds vector provenance to the existing scene sources and rejects altered sources',()=>{const s=scene();expect(()=>checkExplainerScenes(board(s))).not.toThrow();s.sources[0]!.sha256='b'.repeat(64);expect(()=>compileExplainerScene(s,1920,1080)).toThrow('INVALID_EXPLAINER_SCENE');});
 it('preserves local use with show but refuses unsupported per-instance stroke draw instead of fading silently',()=>{
  const p=source(svg('<defs><path id="shape" d="M0 0C20 20 40 30 50 50"/></defs><g id="first"><use href="#shape" stroke="#123456" fill="none"/></g>'),['first']);
  const s=scene(p);expect(()=>compileExplainerScene(s,1920,1080)).toThrow('INVALID_EXPLAINER_SCENE');
  s.reveal_steps[1]!.action='show';expect(compileExplainerScene(s,1920,1080)).toContain('<use');
  s.reveal_steps[0]!.action='draw';expect(()=>compileExplainerScene(s,1920,1080)).toThrow('INVALID_EXPLAINER_SCENE');
 });
 it('rejects unknown groups, incomplete reveal plans and duplicate cross-source group names',()=>{
  const a=scene();a.reveal_steps[1]!.group_id='missing';expect(()=>compileExplainerScene(a,1920,1080)).toThrow();
  const b=scene();b.reveal_steps.pop();expect(()=>compileExplainerScene(b,1920,1080)).toThrow();
  const c=scene();c.layers[0]!.primitives.push(source());expect(()=>checkExplainerScenes(board(c))).toThrow();
 });
 it('reserves generated IDs outside the legal layer-ID alphabet so other sources cannot capture CSS or fragments',async()=>{
  const p=source(svg('<style>.card{fill:#ff0000}</style><g id="first"><rect class="card" width="20" height="20"/></g>'),['first']);const s=scene(p);
  s.layers.push({layer_id:'svg-body-0-scope',claim_ids:['claim1'],primitives:[source(svg('<g><rect class="card" fill="#0000ff" width="20" height="20"/></g>'),[])]});
  s.layers.push({layer_id:'svg-body-0-n0',claim_ids:['claim1'],primitives:[{kind:'rect',x:0,y:0,width:1000,height:1000,fill:'#ffffff'}]});
  s.reveal_steps.push({start_frame:0,end_frame:1,layer_id:'svg-body-0-scope',action:'show'},{start_frame:0,end_frame:1,layer_id:'svg-body-0-n0',action:'show'});s.reveal_steps.sort((a,b)=>a.start_frame-b.start_frame);
  checkExplainerScenes(board(s));const h=compileExplainerScene(s,1920,1080);const w=new Window({settings:{disableJavaScriptEvaluation:true}});w.document.write(h);
  const ids=[...w.document.querySelectorAll('[id]')].map(el=>el.id);expect(new Set(ids).size).toBe(ids.length);expect(ids).toContain('svg-body-0.scope');expect(h).toContain(String.raw`#svg-body-0\.scope .card`);await w.happyDOM.close();
 });
 it('highlighting a parent leaves its own nested revealed subtree bright',async()=>{
  const p=source(svg('<g id="first"><g id="inner"><path d="M0 0L50 50" stroke="#123456"/></g></g>'),['first','inner']);const s=scene(p);s.reveal_steps.push({start_frame:20,end_frame:25,layer_id:'body',group_id:'first',action:'highlight'});
  const w=new Window({settings:{disableJavaScriptEvaluation:true}});w.document.write(compileExplainerScene(s,1920,1080));Object.defineProperty(w.document,'fonts',{value:{ready:Promise.resolve()}});for(const el of w.document.querySelectorAll('path'))Object.assign(el,{getTotalLength:()=>100});w.eval(w.document.querySelector('script')!.textContent!);const f=(w as unknown as {film:{frame(t:number):void;ready:Promise<void>}}).film;await f.ready;
  f.frame(19/30);const before=w.document.querySelector('[data-reveal-group="inner"]')!.getAttribute('style');f.frame(22/30);expect(w.document.querySelector('[data-reveal-group="inner"]')!.getAttribute('style')).toBe(before);await w.happyDOM.close();
 });
 it('scopes canvas CSS so nested plot dimensions and source fonts survive',()=>{const h=compileExplainerScene(scene(),1920,1080);expect(h).toContain('body>svg,body>.veil');expect(h).not.toContain('svg,.veil{');expect(h).not.toContain('}text{font-family');});
 it('reveals inner curves by real group IDs and resets on random/reverse seek while preserving dash styles',async()=>{
  const p=source(svg('<g id="first" style="opacity:0.8"><path d="M0 0C20 10 30 20 40 0" stroke="#123456" fill="none" style="stroke-dasharray:4 2"/></g><g id="second"><text x="20" y="80">解释</text></g>'));
  const w=new Window({settings:{disableJavaScriptEvaluation:true}});w.document.write(compileExplainerScene(scene(p),1920,1080));Object.defineProperty(w.document,'fonts',{value:{ready:Promise.resolve()}});for(const el of w.document.querySelectorAll('text'))Object.assign(el,{getBBox:()=>({x:20,y:40,width:100,height:40})});for(const el of w.document.querySelectorAll('path'))Object.assign(el,{getTotalLength:()=>100});w.eval(w.document.querySelector('script')!.textContent!);const film=(w as unknown as {film:{frame(t:number):void;ready:Promise<void>}}).film;await film.ready;
  const read=(f:number)=>{film.frame(f/30);return [...w.document.querySelectorAll('[data-reveal-group],path')].map(el=>el.getAttribute('style'));};const mid=read(4);read(29);expect(w.document.querySelector('path')!.style.strokeDasharray).toBe('4 2');expect(w.document.querySelector('[data-reveal-group="first"]')!.getAttribute('style')).toContain('opacity: 0.8');expect(read(0)).not.toEqual(mid);expect(read(4)).toEqual(mid);await w.happyDOM.close();
 });
});

describe('ported unit-grid motion in the existing frame clock',()=>{
 function unitScene(){const p=source(svg('<defs><clipPath id="clip"><rect width="100" height="100"/></clipPath></defs><g id="first"><rect x="10" y="10" width="12" height="12" transform="translate(3 4)" style="opacity:0.7"/><rect x="30" y="10" width="12" height="12"/><rect x="50" y="10" width="12" height="12"/></g>'),['first']);const s=scene(p);s.duration_frames=120;s.reveal_steps=[{start_frame:0,end_frame:1,layer_id:'body',action:'show'},{start_frame:10,end_frame:90,layer_id:'body',group_id:'first',action:'unit_reveal'}];return s;}
 it('counts only visible-instance units, excluding defs and clip geometry',()=>{const s=unitScene(),p=s.layers[0]!.primitives[0]!;if(p.kind!=='svg_group')throw Error();expect(adaptExplainerSource(p,'units').unitCounts.first).toBe(3);});
 it('moves real units with stagger, restores source transforms/opacity, and reproduces random seeks',async()=>{
  const w=new Window({settings:{disableJavaScriptEvaluation:true}});w.document.write(compileExplainerScene(unitScene(),1920,1080));Object.defineProperty(w.document,'fonts',{value:{ready:Promise.resolve()}});w.eval(w.document.querySelector('script')!.textContent!);const f=(w as unknown as {film:{frame(t:number):void;ready:Promise<void>}}).film;await f.ready;
  const units=[...w.document.querySelectorAll('[data-reveal-group="first"] rect')],definition=w.document.querySelector('defs rect')!;
  const at=(frame:number)=>{f.frame(frame/30);return units.map(p=>[p.getAttribute('transform'),p.getAttribute('style')]);};
  const middle=at(22);expect(middle[0]![0]).toContain('translate(3 4) translate(0 ');expect(middle[0]![1]).not.toEqual(middle[2]![1]);
  const end=at(100);expect(end[0]![0]).toBe('translate(3 4)');expect(end[0]![1]).toContain('opacity: 0.7');expect(at(119)).toEqual(end);
  at(0);expect(w.document.querySelector('[data-reveal-group="first"]')!.getAttribute('style')).toContain('opacity: 0');expect(at(22)).toEqual(middle);expect(definition.getAttribute('transform')).toBeNull();expect(definition.getAttribute('style')).toBeNull();await w.happyDOM.close();
 });
 it.each(['defs','mask','clipPath','pattern','marker'])('refuses a registered unit group inside a %s definition',container=>{
  const p=source(svg('<'+container+'><g id="first"><rect width="10" height="10"/></g></'+container+'><path d="M0 0L10 10"/>'),['first']);
  expect(adaptExplainerSource(p,'def').unitCounts.first).toBe(0);const s=unitScene();s.layers[0]!.primitives=[p];expect(()=>compileExplainerScene(s,1920,1080)).toThrow('INVALID_EXPLAINER_SCENE');
 });
 it('refuses unit motion on a path-only group or an ungrouped layer',()=>{const a=scene();a.duration_frames=120;a.reveal_steps[1]={start_frame:10,end_frame:90,layer_id:'body',group_id:'first',action:'unit_reveal'};expect(()=>compileExplainerScene(a,1920,1080)).toThrow('INVALID_EXPLAINER_SCENE');const b=unitScene();delete b.reveal_steps[1]!.group_id;expect(()=>compileExplainerScene(b,1920,1080)).toThrow('INVALID_EXPLAINER_SCENE');});
 it('refuses two unit motions on the same nested units while preserving a show parent',()=>{
  const p=source(svg('<g id="first"><rect width="10" height="10"/><g id="second"><rect x="20" width="10" height="10"/></g></g>'),['first','second']);const s=unitScene();s.layers[0]!.primitives=[p];s.reveal_steps.push({start_frame:20,end_frame:100,layer_id:'body',group_id:'second',action:'unit_reveal'});
  expect(()=>compileExplainerScene(s,1920,1080)).toThrow('INVALID_EXPLAINER_SCENE');s.reveal_steps[1]!.action='show';expect(()=>compileExplainerScene(s,1920,1080)).not.toThrow();
 });
 it('refuses truncated timing that cannot accommodate the bounded stagger',()=>{const s=unitScene();s.reveal_steps[1]!.end_frame=30;expect(()=>compileExplainerScene(s,1920,1080)).toThrow('INVALID_EXPLAINER_SCENE');});
});
