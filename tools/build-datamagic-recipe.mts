/** Build one reviewed, pinned DataMagic recipe with the existing build toolchain.
 * No Remotion runtime/renderer. Original source and MIT notice are retained. */
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {resolve,join,dirname} from 'node:path';import {createRequire} from 'node:module';import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url),esbuild=require(createRequire(require.resolve('tsx')).resolve('esbuild'));
const root=resolve('src/host/render/recipes/datamagic'),sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const provenance=JSON.parse(readFileSync(join(root,'PROVENANCE.json'),'utf8'));
const original=readFileSync(join(root,'RankedReveal.upstream.txt'),'utf8'),originalTiming=readFileSync(join(root,'sceneTiming.upstream.txt'),'utf8');
for(const [name,bytes]of [['RankedReveal.upstream.txt',original],['sceneTiming.upstream.txt',originalTiming]])if(sha(bytes)!==provenance.source_files[name])throw Error('DATAMAGIC_PIN_MISMATCH:'+name);
let component=original.replace("import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';",'')
 .replace("from '../../src/sceneTiming'","from './sceneTiming'")
 .replace("import {EntityIcon} from '../../src/entityVisuals';",`const EntityIcon = (_props:unknown):never=>{throw new Error('External icons are not part of the closed recipe');};
const SceneStage:React.FC<React.PropsWithChildren<{style:React.CSSProperties}>>=({style,children})=><div className="recipe-stage" style={{position:'absolute',inset:0,display:'flex',flexDirection:'column',...style,background:'transparent'}}>{children}</div>;`)
 .replace('React.FC<RankedRevealProps> = props => {','React.FC<RankedRevealProps & {frame:number;fps:number;durationInFrames:number}> = ({frame,fps,durationInFrames,...props}) => {')
 .replace('  const frame = useCurrentFrame();\n  const {fps, durationInFrames} = useVideoConfig();\n','').replaceAll('AbsoluteFill','SceneStage');
// Presentation-only adaptation to 1080p narration: local fonts, larger text,
// dark palette and the subtitle region. Ranking and mark geometry are upstream.
for(const [a,b]of [['#202128','#f4e8d3'],['#61636f','#b9cece'],['#8e3340','#efb581'],['#73757e','#b9cece'],['#343744','#c9d5d5'],['#9698a1','#b9cece'],['#a33847','#ef9572'],['#c74a59','#ef9572'],['#929aaf','#48616b'],['#ececf0','#263f48'],['#d8d9df','#3a5962']])component=component.replaceAll(a,b);
for(const [a,b]of [['fontSize: 18','fontSize: 36'],['fontSize: 19','fontSize: 36'],['fontSize: 20','fontSize: 36'],['fontSize: 27','fontSize: 36'],['fontSize: 28','fontSize: 36'],['fontSize: 29','fontSize: 36'],['fontSize: 30','fontSize: 40'],['fontSize: 44','fontSize: 64']])component=component.replaceAll(a,b);
component=component.replaceAll("'#ef9572'","'var(--recipe-accent)'").replace('从榜单末位开始，逐项揭晓。','先看比较口径，再逐项揭示。');
let timing=originalTiming.replace("import {Easing, interpolate} from 'remotion';",'').replace("interpolate(seconds, [start, start + duration], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)})","1 - (1 - Math.max(0, Math.min(1, (seconds - start) / duration))) ** 3");
// Production contract uses integer 30fps frames; avoid IEEE 2.8-2 < 0.8 drift.
timing=timing.replace('time - times[index - 1] < 0.8','Math.round((time - times[index - 1]) * 30) < 24');
if(component.includes("from 'remotion'")||timing.includes('remotion')||component.includes('useCurrentFrame'))throw Error('UNPORTED_REMOTION_IMPORT');
const entry=`import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {RankedReveal} from './RankedReveal';
const input=(window as any).__narralensRecipeInput;delete (window as any).__narralensRecipeInput;
const root=createRoot(document.getElementById('recipe-root')!);
const props={title:input.recipe.title,question:input.recipe.question,takeaway:input.recipe.takeaway,metricLabel:input.recipe.metric_label,maximum:input.recipe.maximum/input.recipe.value_scale,unit:input.recipe.unit,source:'',fontFamily:'Microsoft YaHei,sans-serif',rows:input.recipe.rows.map((r:any)=>({id:r.row_id,label:r.label,value:r.value/input.recipe.value_scale,caption:r.caption,at:input.row_frames[r.row_id]/30}))};
function draw(t:number){const frame=Math.max(0,Math.min(input.duration_frames-1,Math.round((Number.isFinite(t)?t:0)*30)));flushSync(()=>root.render(<RankedReveal {...props} frame={frame} fps={30} durationInFrames={input.duration_frames}/>));if(!document.querySelector('.recipe-stage'))throw new Error('Recipe component did not render');}
(window as any).film={width:input.width,height:input.height,duration:input.duration_frames/30,frame:draw,ready:Promise.resolve()};draw(0);
(window as any).film.ready=document.fonts.ready.then(()=>{const frames=[0,input.duration_frames-1,...Object.values(input.row_frames).flatMap((f:any)=>[f,f+24])];for(const f of frames){draw(Number(f)/30);const walk=document.createTreeWalker(document.getElementById('recipe-root')!,NodeFilter.SHOW_TEXT);while(walk.nextNode()){const n=walk.currentNode;const p=n.parentElement;if(!p||!n.textContent?.trim()||getComputedStyle(p).display==='none'||getComputedStyle(p).visibility==='hidden')continue;if(p.closest('footer'))continue;const range=document.createRange();range.selectNodeContents(n);const bounds=document.getElementById('recipe-root')!.getBoundingClientRect();for(const box of range.getClientRects())if((box.left-bounds.left)*1920/bounds.width<64||(box.right-bounds.left)*1920/bounds.width>1856||(box.top-bounds.top)*1080/bounds.height<0||(box.bottom-bounds.top)*1080/bounds.height>930)throw new Error('Recipe text does not fit the native video safe region');}}draw(0);});`;
const tmp=mkdtempSync(join(tmpdir(),'nl004-recipe-build-'));
try{
 writeFileSync(join(tmp,'RankedReveal.tsx'),component);writeFileSync(join(tmp,'sceneTiming.ts'),timing);writeFileSync(join(tmp,'entry.tsx'),entry);
 const result=await esbuild.build({entryPoints:[join(tmp,'entry.tsx')],bundle:true,write:false,format:'iife',platform:'browser',minify:true,nodePaths:[resolve('node_modules')],define:{'process.env.NODE_ENV':'"production"'},metafile:true});
 if(Object.keys(result.metafile.inputs).some((p:string)=>p.includes('/remotion/')))throw Error('REMOTION_MODULE_IN_BUNDLE');
 const notices=['DataMagic RankedReveal @ '+provenance.commit];
 const license=readFileSync(join(root,'LICENSE'),'utf8');if(sha(license)!==provenance.license_sha256)throw Error('DATAMAGIC_LICENSE_PIN_MISMATCH');notices.push(license);
 for(const dep of provenance.runtime_dependencies){const text=readFileSync(join(root,dep.name+'-LICENSE'),'utf8');if(sha(text)!==dep.license_sha256)throw Error('RUNTIME_LICENSE_PIN_MISMATCH');notices.push(dep.name+' '+dep.version+'\n'+text);}
 const notice=notices.join('\n\n');if(notice.includes('*/'))throw Error('UNSAFE_LICENSE_COMMENT');
 const js='/*!\n'+notice+'\n*/\n'+result.outputFiles[0].text;if(js.toLowerCase().includes('</script'))throw Error('UNSAFE_BUNDLE_SCRIPT_BOUNDARY');
 const output='// Generated by tools/build-datamagic-recipe.mts from pinned MIT DataMagic and React.\nexport const DATAMAGIC_RUNTIME:string='+JSON.stringify(js)+';\nexport const DATAMAGIC_RUNTIME_SHA256='+JSON.stringify(sha(js))+';\n';
 const target=join(root,'runtime.generated.ts');
 if(process.argv.includes('--check')){if(readFileSync(target,'utf8')!==output)throw Error('STALE_DATAMAGIC_RUNTIME');}else writeFileSync(target,output);
 // Keep the small source port and notes reviewable alongside the immutable original.
 if(!process.argv.includes('--check')){writeFileSync(join(root,'RankedReveal.ported.txt'),component);writeFileSync(join(root,'sceneTiming.ported.txt'),timing);}
 console.log('Pinned DataMagic native frame runtime '+(process.argv.includes('--check')?'verified':'generated')+'; no Remotion module.');
}finally{rmSync(tmp,{recursive:true,force:true});}
