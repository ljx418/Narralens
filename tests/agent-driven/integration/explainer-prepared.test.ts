import {it,expect} from 'vitest';
import {readFile,writeFile} from 'node:fs/promises';import {join} from 'node:path';import {createHash} from 'node:crypto';
import {preparedDraftFixture,waitForCompletedDraft,readBinding,registryFacts} from './helpers/created-draft-fixture.js';
import {sceneFixture} from '../media/explainer-fixtures.js';
import {preparedSourceConsumerGraph} from '../../../src/host/agent-driven/created-source-publisher.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';
import {compileExplainerScene} from '../../../src/host/render/explainer-scene-compiler.js';
import type {Storyboard} from '../../../src/contracts/agent-driven-types.js';
type Mutable<T> = T extends object ? {-readonly [K in keyof T]:Mutable<T[K]>}:T;
const sceneBoard=(b:Storyboard):Storyboard=>{const c=structuredClone(b);for(const shot of [c.shots[0]!,c.shots[2]!])shot.concept_text='';c.explainer_scenes=[sceneFixture('s1','p1',31),sceneFixture('s3','p3',30,'logistics_handdrawn_v1')];return c;};
it('stores real scene artifact/input_refs and prepares through worker + independent source verifier without commit',async()=>{
 const f=await preparedDraftFixture(undefined,{storyboard:sceneBoard});try{
  f.worker.start();const c=await waitForCompletedDraft(f);const plan=JSON.parse(await readFile(join(c.root,'draft-plan.json'),'utf8'));
  expect(c.task.request.input_refs.some(r=>r.sha256===canonicalDigest(plan.storyboard))).toBe(true);
  const subtitleStyle=JSON.parse(await readFile(join(c.root,'.film/subtitles.json'),'utf8'));expect(Math.round(1080*subtitleStyle.font.sizePct/100)).toBe(96);
  expect(plan.storyboard.explainer_scenes).toHaveLength(2);expect(c.fact.roots).toContain('scenes/explainer-sources.json');
  const metadata=JSON.parse(await readFile(join(c.root,'prepared-native.json'),'utf8'));const graph=preparedSourceConsumerGraph(metadata,plan);expect(graph.clips.some(x=>x.clip_id==='concept-s1')).toBe(true);
  const page=await readFile(join(c.root,'scenes/001.html'),'utf8');expect(page).toBe(compileExplainerScene(plan.storyboard.explainer_scenes[0],320,180));
  const film=await readFile(join(c.root,'film.html'),'utf8');expect(film).toContain('style="left: 0px; top: 0px; width: 320px; height: 180px"');
  const binding=readBinding(c,'preview');const proof=await f.verifier.proveForRead(c,binding,registryFacts(f));await f.verifier.release(proof);
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);expect(await readFile(join(f.authorRoot,'film.html'))).toEqual(f.authorBytes);
 }finally{await f.close();}
},120000);
it.each(['page','sidecar','overlay','extra_page'] as const)('rejects %s tampering even when the caller refreshes byte hashes and source digest',async kind=>{
 const f=await preparedDraftFixture(undefined,{storyboard:sceneBoard});try{
  f.worker.start();const c=await waitForCompletedDraft(f);const forged=structuredClone(c) as Mutable<typeof c>;
  const file=kind==='page'?'scenes/001.html':kind==='sidecar'?'scenes/explainer-sources.json':kind==='overlay'?'film.html':'scenes/extra.html';const p=join(c.root,file);
  if(kind==='extra_page')await writeFile(p,'<!doctype html><body>unplanned</body>',{mode:0o600});else{const old=await readFile(p,'utf8');await writeFile(p,kind==='page'?old.replace('解释关系','改写关系'):kind==='sidecar'?old.replace('unit provenance','changed provenance'):old.replace('width: 320px','width: 32px'));}
  const bytes=await readFile(p),sha=createHash('sha256').update(bytes).digest('hex');const entry=forged.fact.files.find(x=>x.relative_path===file);
  if(entry){Object.assign(entry,{bytes:bytes.length,sha256:sha});}else{forged.fact.files.push({relative_path:file,bytes:bytes.length,sha256:sha});forged.fact.roots.push(file);}
  const {computeSourceDigest}=await import('../../../src/host/engine/source-digest-v1.js');const {OPENFILM_UPSTREAM_SHA}=await import('../../../src/host/engine/engine-binding-store.js');const digest=await computeSourceDigest({root:c.root,roots:forged.fact.roots,engine:'openfilm',engineUpstreamSha:OPENFILM_UPSTREAM_SHA});forged.fact.source_digest=digest.source_digest;forged.provider_receipt.source_digest=digest.source_digest;
  await expect(f.verifier.proveForRead(forged,readBinding(forged,'preview'),registryFacts(f))).rejects.toMatchObject({code:'REVISION_CONFLICT'});
 }finally{await f.close();}
},120000);

it('prepares actual upstream Plot vector bytes through the worker and independently reproves the generated page',async()=>{
 const raw=await readFile(new URL('../media/fixtures/explainer-upstream/observable-plot-0.6.19.svg',import.meta.url),'utf8');
 const f=await preparedDraftFixture(undefined,{storyboard:(b,context)=>{
  const c=sceneBoard(b),scene=c.explainer_scenes![0]!;
  scene.timing_binding={narration_sha256:context.narrationSha256!,shot_start_frame:0,subtitle_cues_sha256:canonicalDigest(c.subtitle_cues??[])};
  scene.layers[0]!.primitives=[{kind:'svg_group',svg:raw,view_box:'0 0 1920 1080',source_ref:'source1',backend:'observable_plot',backend_version:'0.6.19',source_sha256:scene.sources[0]!.sha256,output_sha256:createHash('sha256').update(raw).digest('hex'),license:'ISC',reveal_group_ids:[]}];
  return c;
 }});try{
  f.worker.start();const c=await waitForCompletedDraft(f);
  const page=await readFile(join(c.root,'scenes/001.html'),'utf8');
  expect(page).toContain('83.53');expect(page).toContain('17.69');expect(page.match(/<svg\b/g)).toHaveLength(4);
  const proof=await f.verifier.proveForRead(c,readBinding(c,'preview'),registryFacts(f));await f.verifier.release(proof);
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
  expect(await readFile(join(f.authorRoot,'film.html'))).toEqual(f.authorBytes);
 }finally{await f.close();}
},120000);

it('prepares a real Plot unit-grid motion through worker and verifier with actual narration binding',async()=>{
 const raw=await readFile(new URL('../media/fixtures/explainer-upstream/observable-plot-unit-grid.svg',import.meta.url),'utf8');
 const f=await preparedDraftFixture(undefined,{storyboard:(b,context)=>{
  const c=sceneBoard(b),scene=c.explainer_scenes![0]!;scene.timing_binding={narration_sha256:context.narrationSha256!,shot_start_frame:0,subtitle_cues_sha256:canonicalDigest(c.subtitle_cues??[])};
  scene.layers[0]!.primitives=[{kind:'svg_group',svg:raw,view_box:'0 0 1920 1080',source_ref:'source1',backend:'observable_plot',backend_version:'0.6.19',source_sha256:scene.sources[0]!.sha256,output_sha256:createHash('sha256').update(raw).digest('hex'),license:'ISC',reveal_group_ids:['china-cells']}];
  scene.reveal_steps=[{layer_id:'body',start_frame:0,end_frame:1,action:'show'},{layer_id:'body',group_id:'china-cells',start_frame:2,end_frame:30,action:'unit_reveal'}];return c;
 }});try{
  f.worker.start();const c=await waitForCompletedDraft(f),page=await readFile(join(c.root,'scenes/001.html'),'utf8');
  expect(page).toContain('unit_reveal');expect(page).toContain('32%');const proof=await f.verifier.proveForRead(c,readBinding(c,'preview'),registryFacts(f));await f.verifier.release(proof);expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);expect(await readFile(join(f.authorRoot,'film.html'))).toEqual(f.authorBytes);
 }finally{await f.close();}
},120000);

// Real worker/assembler/verifier exercise; fixture authority is not a human adoption.
it.each(['page','runtime'] as const)('prepares the pinned DataMagic recipe and rejects %s tampering outside its artifact',async target=>{
 const f=await preparedDraftFixture(undefined,{mediaDurationSeconds:6,storyboard:(b,context)=>{
  const c=structuredClone(b),scene=sceneFixture('s1','p1',c.shots[0]!.duration_frames);c.shots[0]!.concept_text='';
  scene.timing_binding={narration_sha256:context.narrationSha256!,shot_start_frame:0,subtitle_cues_sha256:canonicalDigest(c.subtitle_cues??[])};
  scene.layers[0]!.primitives=[{kind:'datamagic_ranked',source_ref:'source1',title:'同口径诊断',question:'两项数据有什么差别？',takeaway:'诊断数值不是研究结论。',metric_label:'合成测试数据 · %',unit:'%',maximum:40,value_scale:1,rows:[{row_id:'a',label:'甲项',value:32,caption:'先揭示甲项。'},{row_id:'b',label:'乙项',value:15,caption:'再看乙项。'}]}];
  scene.reveal_steps=[{layer_id:'body',start_frame:0,end_frame:1,action:'show'},{layer_id:'body',group_id:'a',start_frame:0,end_frame:24,action:'show'},{layer_id:'body',group_id:'b',start_frame:30,end_frame:54,action:'show'}];c.explainer_scenes=[scene];return c;
 }});try{
  f.worker.start();const c=await waitForCompletedDraft(f),pagePath=join(c.root,'scenes/001.html'),page=await readFile(pagePath,'utf8');
  expect(page).toContain('narralens-recipe-runtime');expect(page).toContain('"value":32');
  const proof=await f.verifier.proveForRead(c,readBinding(c,'preview'),registryFacts(f));await f.verifier.release(proof);
  const relative=target==='page'?'scenes/001.html':'scenes/datamagic-runtime.js',changedPath=join(c.root,relative);
  await writeFile(changedPath,target==='page'?page.replace('"value":32','"value":31'):(await readFile(changedPath,'utf8'))+'\n// altered runtime\n');
  const forged=structuredClone(c) as Mutable<typeof c>,bytes=await readFile(changedPath);Object.assign(forged.fact.files.find(x=>x.relative_path===relative)!,{bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
  const {computeSourceDigest}=await import('../../../src/host/engine/source-digest-v1.js');const {OPENFILM_UPSTREAM_SHA}=await import('../../../src/host/engine/engine-binding-store.js');const d=await computeSourceDigest({root:c.root,roots:forged.fact.roots,engine:'openfilm',engineUpstreamSha:OPENFILM_UPSTREAM_SHA});forged.fact.source_digest=d.source_digest;forged.provider_receipt.source_digest=d.source_digest;
  await expect(f.verifier.proveForRead(forged,readBinding(forged,'preview'),registryFacts(f))).rejects.toMatchObject({code:'REVISION_CONFLICT'});
  expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);expect(await readFile(join(f.authorRoot,'film.html'))).toEqual(f.authorBytes);
 }finally{await f.close();}
},120000);

it('prepares single-object travel from pinned official SVG and refuses forged travel even after byte rehash',async()=>{
 const icon=await readFile(new URL('../media/fixtures/lucide/ship.svg',import.meta.url),'utf8');
 const f=await preparedDraftFixture(undefined,{storyboard:(b,context)=>{
  const c=sceneBoard(b),s=c.explainer_scenes![0]!;s.recipe='conditional_chain_v1';s.claims[0]!.kind='analysis';s.sources[0]!.kind='analysis_framework';s.sources[0]!.label='Lucide official geometry, illustrative test object, not empirical data';
  s.timing_binding={narration_sha256:context.narrationSha256!,shot_start_frame:0,subtitle_cues_sha256:canonicalDigest(c.subtitle_cues??[])};
  const raw='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080"><g id="cargo" transform="translate(100 100)">'+icon+'</g></svg>';
  s.layers[0]!.primitives=[{kind:'svg_group',svg:raw,view_box:'0 0 1920 1080',source_ref:'source1',backend:'lucide',backend_version:'8e3f283942b76e31d97515695d2cc250db1f2fa4',source_sha256:s.sources[0]!.sha256,output_sha256:createHash('sha256').update(raw).digest('hex'),license:'ISC',reveal_group_ids:['cargo']}];
  s.reveal_steps=[{layer_id:'body',start_frame:0,end_frame:1,action:'show'},{layer_id:'body',group_id:'cargo',start_frame:2,end_frame:29,action:'translate',translation:{dx:10000,dy:0}}];return c;
 }});try{
  f.worker.start();const c=await waitForCompletedDraft(f),path=join(c.root,'scenes/001.html'),page=await readFile(path,'utf8');expect(page).toContain('"action":"translate"');expect(page).toContain('"dx":10000');
  const proof=await f.verifier.proveForRead(c,readBinding(c,'preview'),registryFacts(f));await f.verifier.release(proof);
  await writeFile(path,page.replace('"dx":10000','"dx":7000'));const forged=structuredClone(c) as Mutable<typeof c>,bytes=await readFile(path);Object.assign(forged.fact.files.find(x=>x.relative_path==='scenes/001.html')!,{bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
  const {computeSourceDigest}=await import('../../../src/host/engine/source-digest-v1.js');const {OPENFILM_UPSTREAM_SHA}=await import('../../../src/host/engine/engine-binding-store.js');const d=await computeSourceDigest({root:c.root,roots:forged.fact.roots,engine:'openfilm',engineUpstreamSha:OPENFILM_UPSTREAM_SHA});forged.fact.source_digest=d.source_digest;forged.provider_receipt.source_digest=d.source_digest;
  await expect(f.verifier.proveForRead(forged,readBinding(forged,'preview'),registryFacts(f))).rejects.toMatchObject({code:'REVISION_CONFLICT'});expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);expect(await readFile(join(f.authorRoot,'film.html'))).toEqual(f.authorBytes);
 }finally{await f.close();}
},120000);
