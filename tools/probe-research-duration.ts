/** NL-003 isolated diagnostic. Does not publish/adopt a project or claim a user film. */
import {mkdtemp,mkdir,readFile,copyFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {PinnedNativeDraftAssembler} from '../src/host/render/native-draft-assembler.js';
import {planNativeDraft} from '../src/host/render/native-draft-plan.js';
import {NativeRenderer,NativeRenderError} from '../src/host/render/native-renderer.js';
import type {NativeDraftRequest} from '../src/host/render/assembly-ports.js';

export function durationProbeInput(root:string,seconds:number):NativeDraftRequest{
 if(!Number.isSafeInteger(seconds)||seconds<3)throw Error('INVALID_PROBE_SECONDS');
 const a=Math.floor(seconds/3),lengths=[a,a,seconds-2*a];
 return {intended_use:'personal_noncommercial',project_id:'duration-probe',target_root:join(root,'project'),protected_roots:[join(root,'protected-source')],width:320,height:180,assets:[],narration_asset_id:null,
  script:{kind:'script',paragraphs:lengths.map((_,i)=>({paragraph_id:'p'+i,text:'诊断段落'+(i+1)}))},
  storyboard:{kind:'storyboard',fps:30,shots:lengths.map((n,i)=>({shot_id:'s'+i,paragraph_id:'p'+i,asset_id:null,duration_frames:n*30,caption:'',concept_text:'Diagnostic '+(i+1)}))}};
}
export async function probeResearchDuration(vendor:string,evidence:string,seconds=181,timeoutMs=180000){
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<=0)throw Error('INVALID_PROBE_DEADLINE');
 await mkdir(evidence,{recursive:true});let root:string|undefined;
 const report:Record<string,unknown>={purpose:`${seconds}-second three-native-clip silent diagnostic, not a user film`,planned_seconds:seconds,probe_timeout_ms:timeoutMs,production_host_tested:false,audio_tested:false,subtitles_tested:false,long_film_23min_rendered:false};
 let cleanupAllowed=true;
 try{
  root=await mkdtemp(join(tmpdir(),'narralens-duration-181-'));
  await mkdir(join(root,'protected-source'),{mode:0o700});
  const request=durationProbeInput(root,seconds),plan=planNativeDraft(request);
  report.planner_frames=plan.totalFrames;report.planner_23min_frames=planNativeDraft(durationProbeInput(root,23*60)).totalFrames;
  const staged=await new PinnedNativeDraftAssembler(vendor).prepare(request);
  report.staged_frames=staged.frame_count;report.native_clip_ids=staged.clip_ids;
  const out=join(root,'probe.mp4');
  const result=await new NativeRenderer({upstream_root:vendor}).render({project_root:staged.root,native_entry:'film.html',frame_count:staged.frame_count,out_path:out,staging_root:root,upstream_root:vendor,width:320,height:180,fps:30,timeout_ms:timeoutMs,signal:undefined});
  report.elapsed_ms=result.elapsed_ms;
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames,width,height,r_frame_rate:format=duration','-of','json',out],{encoding:'utf8',windowsHide:true}));
  report.ffprobe=probe;
  if(Number(probe.streams?.[0]?.nb_frames)!==seconds*30||Math.abs(Number(probe.format?.duration)-seconds)>1/30)throw Error('OUTPUT_DURATION_MISMATCH');
  execFileSync('ffmpeg',['-nostdin','-v','error','-threads','1','-i',out,'-f','null','-'],{windowsHide:true,timeout:60000});
  report.full_decode='PASS';
  await copyFile(out,join(evidence,`duration-${seconds}s.mp4`));
  await copyFile(join(staged.root,'film.html'),join(evidence,'film.html.diagnostic.txt'));
  report.mp4_sha256=createHash('sha256').update(await readFile(out)).digest('hex');report.result='PASS_LOW_LEVEL_ONLY';
 }catch(error){report.result='FAIL';report.error=error instanceof Error?error.message:'UNKNOWN';if(error&&typeof error==='object'&&'code' in error)report.error_code=error.code;if(error instanceof NativeRenderError){report.group_settled=error.group_settled;cleanupAllowed=error.group_settled;}throw error;}
 finally{
  if(!root)report.temporary_cleanup='NO_TEMP_ROOT_CREATED';
  else if(cleanupAllowed){try{await rm(root,{recursive:true,force:true});report.temporary_cleanup='DONE';}catch(error){report.temporary_cleanup='CLEANUP_FAILED_PRESERVED';report.cleanup_error=error instanceof Error?error.message:'UNKNOWN';report.preserved_root=root;}}
  else{report.temporary_cleanup='RECONCILE_REQUIRED_PRESERVED';report.preserved_root=root;}
  await writeFile(join(evidence,'result.json'),JSON.stringify(report,null,2)+'\n');
 }
 return report;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 const [vendor,evidence,seconds,deadline]=process.argv.slice(2);
 if(!vendor||!evidence)throw Error('VENDOR_AND_EVIDENCE_REQUIRED');
 void probeResearchDuration(vendor,evidence,seconds===undefined?181:Number(seconds),deadline===undefined?180000:Number(deadline)).then(r=>process.stdout.write(JSON.stringify(r)+'\n')).catch(error=>{process.stderr.write('DURATION_PROBE_FAILED: '+(error instanceof Error?error.message:'UNKNOWN')+'\n');process.exitCode=1;});
}
