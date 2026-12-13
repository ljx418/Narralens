import {readFileSync,writeFileSync,readdirSync,statSync,openSync,closeSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-e`;
const facts=JSON.parse(readFileSync(`${EV}/facts.json`,'utf8'));
const run=JSON.parse(readFileSync(`${EV}/materialize-run.json`,'utf8'));
const out={at:new Date().toISOString(),run:'round E post-fix real product'};

const legal=run.settled['p5-legal-p3-3x100'];
if(!legal)throw new Error('the legal run did not settle');
const proxy=legal.final?.materialization?.proxy;
if(!proxy)throw new Error('no proxy in the materialization row');
const derivedRoot=`${PREP}/repo/var/derived`;
const proxyPath=`${derivedRoot}/${proxy.token}`;
const sourcePath=facts.asset_bytes.path;
out.proxy_row=proxy;
out.proxy_path=proxyPath;
out.source_path=sourcePath;

const sha=(p)=>createHash('sha256').update(readFileSync(p)).digest('hex');
out.proxy_file_sha256=sha(proxyPath);
out.proxy_sha256_matches_row=out.proxy_file_sha256===proxy.sha256;
out.proxy_file_size=statSync(proxyPath).size;

const ex=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',maxBuffer:64*1024*1024});
const probe=(p)=>{
  const parsed=JSON.parse(ex('ffprobe',['-v','error','-show_format','-show_streams','-print_format','json',p]));
  return {format:{format_name:parsed.format.format_name,duration:parsed.format.duration,size:parsed.format.size,
      bit_rate:parsed.format.bit_rate,nb_streams:parsed.format.nb_streams},
    video_streams:parsed.streams.filter(s=>s.codec_type==='video').map(s=>({codec_name:s.codec_name,width:s.width,height:s.height,
      r_frame_rate:s.r_frame_rate,avg_frame_rate:s.avg_frame_rate,nb_frames:s.nb_frames,duration:s.duration,pix_fmt:s.pix_fmt})),
    audio_streams:parsed.streams.filter(s=>s.codec_type==='audio').map(s=>({codec_name:s.codec_name,duration:s.duration}))};
};
out.proxy_probe=probe(proxyPath);
out.source_probe=probe(sourcePath);

// Full decode of the produced proxy: every frame out, no error, no truncation.
const decode=(p)=>ex('ffmpeg',['-v','error','-i',p,'-f','framemd5','-'])
  .split('\n').filter(l=>l&&!l.startsWith('#')).length;
out.proxy_decoded_frames=decode(proxyPath);
out.source_decoded_frames=decode(sourcePath);

// Alignment: the proxy must be the source frames in order, not a shifted or repeated copy.
const psnrLog=`${EV}/psnr.log`;
const fd=openSync(psnrLog,'w');
let psnrStatus=0;
try{
  execFileSync('ffmpeg',['-i',sourcePath,'-i',proxyPath,
    '-filter_complex','[1:v]setsar=1[main];[0:v]fps=30,scale=1280:720,setsar=1[ref];[main][ref]psnr',
    '-f','null','-'],{stdio:['ignore','ignore',fd]});
}catch(error){psnrStatus=1;}
closeSync(fd);
out.psnr={exit_status:psnrStatus,
  lines:readFileSync(psnrLog,'utf8').split('\n').filter(l=>l.includes('PSNR')),
  command:'ffmpeg -i <source> -i <proxy> -filter_complex [1:v]setsar=1[main];[0:v]fps=30,scale=1280:720,setsar=1[ref];[main][ref]psnr -f null -'};

// Per-frame mean luminance on both sides, so a shift or a repeat would be visible.
const stats=(p)=>ex('ffmpeg',['-v','error','-i',p,
    '-vf','fps=30,scale=64:36,signalstats,metadata=mode=print:file=-:key=lavfi.signalstats.YAVG','-f','null','-'])
  .split('\n').map(l=>{const m=/lavfi\.signalstats\.YAVG=([0-9.]+)/.exec(l);return m?Number(m[1]):null;})
  .filter(v=>v!==null);
const py=stats(proxyPath), sy=stats(sourcePath);
let maxDiff=0,sum=0,n=0;
for(let i=0;i<Math.min(py.length,sy.length);i++){const d=Math.abs(py[i]-sy[i]);maxDiff=Math.max(maxDiff,d);sum+=d;n++;}
out.yavg_proxy_len=py.length; out.yavg_source_len=sy.length;
out.yavg_mean_abs_diff=Number((sum/n).toFixed(4));
out.yavg_max_abs_diff=Number(maxDiff.toFixed(4));

// --- the ledger, read-only ---
const db=new DatabaseSync(`${PREP}/runtime/host.sqlite`,{readOnly:true});
const jobRows=[];
for(const name of ['p5-legal-p3-3x100','p3-neg-short-3x50','p4-neg-short-p1-100']){
  const row=run.settled[name];
  if(!row)continue;
  const job=db.prepare("select job_id,kind,state,attempt,max_attempts,provider_receipt_json,terminal_reason,error_json,created_at,updated_at from job where job_id=?").get(row.job_id);
  const events=db.prepare("select seq,type,payload_json,created_at from job_event where job_id=? order by seq").all(row.job_id)
    .map(e=>({...e,payload_json:(()=>{try{return JSON.parse(e.payload_json);}catch{return e.payload_json;}})()}));
  const materialization=db.prepare("select * from materialization where job_id=?").get(row.job_id);
  jobRows.push({
    probe:name, job, events,
    materialization:{
      materialization_id:materialization.materialization_id,state:materialization.state,
      comparison_sha256:materialization.comparison_sha256,
      request_digest:materialization.request_digest,idempotency_key:materialization.idempotency_key,
      plan_json:materialization.plan_json===null?null:JSON.parse(materialization.plan_json),
      proxy_json:materialization.proxy_json===null?null:JSON.parse(materialization.proxy_json),
      lineage_json:materialization.lineage_json===null?null:JSON.parse(materialization.lineage_json),
      blocking_json:JSON.parse(materialization.blocking_json),
      replay_json:materialization.replay_json===null?null:JSON.parse(materialization.replay_json),
      request_json:JSON.parse(materialization.request_json)},
  });
}
out.rows=jobRows;
const counts={};
for(const t of db.prepare("select name from sqlite_master where type='table'").all().map(r=>r.name)){
  counts[t]=db.prepare(`select count(*) n from "${t}"`).get().n;
}
out.counts_after=counts;
db.close();

// The identity the row pinned, recomputed by the product's own function from the
// comparison on disk. This is the same function the reservation and the worker use, so
// this is the proof that they agree and that the stored text is the private form.
const { comparisonIdentityText } = await import(`${PREP}/repo/src/host/materialize/comparison-identity.ts`);
const { canonicalJson } = await import(`${PREP}/repo/src/host/engine/source-digest-v1.ts`);
const comparisonFile=`${PREP}/repo/var/proposal-comparisons/${facts.chosen_comparison.file}`;
const comparison=JSON.parse(readFileSync(comparisonFile,'utf8'));
const recomputed=comparisonIdentityText(comparison);
const legalRow=jobRows.find(r=>r.probe==='p5-legal-p3-3x100');
out.identity={
  comparison_file:comparisonFile,
  comparison_file_sha256:sha(comparisonFile),
  total_cost_usd:comparison.generation_audit.total_cost_usd,
  legacy_canonical_json:(()=>{try{canonicalJson(comparison);return 'accepted';}catch(error){return String(error.message);}})(),
  stored_comparison_sha256:legalRow?.materialization.comparison_sha256,
  recomputed_identity:recomputed,
  stored_equals_recomputed:legalRow?.materialization.comparison_sha256===recomputed,
  stored_contains_marker:legalRow?.materialization.comparison_sha256.includes('narralens.comparison-identity.total_cost_usd:'),
  stored_length:legalRow?.materialization.comparison_sha256.length,
};

// The derived store is content-addressed.
out.derived_tree=[];
for(const kind of readdirSync(derivedRoot).sort()){
  const kp=`${derivedRoot}/${kind}`;
  if(statSync(kp).isDirectory()){
    for(const f of readdirSync(kp).sort()){
      const p=`${kp}/${f}`;
      out.derived_tree.push({path:p.replace(`${PREP}/`,''),size:statSync(p).size,sha256:sha(p)});
    }
  }
}
out.derived_file_count=out.derived_tree.length;

writeFileSync(`${EV}/verify.json`,JSON.stringify(out,null,1));
console.log('proxy sha matches row:',out.proxy_sha256_matches_row);
console.log('decoded frames proxy/source:',out.proxy_decoded_frames,'/',out.source_decoded_frames);
console.log('proxy video:',JSON.stringify(out.proxy_probe.video_streams),'audio streams:',out.proxy_probe.audio_streams.length);
console.log('psnr:',JSON.stringify(out.psnr.lines));
console.log('yavg mean/max diff vs source:',out.yavg_mean_abs_diff,out.yavg_max_abs_diff);
for(const r of jobRows){
  console.log(r.probe,'job',r.job.state,'attempt',r.job.attempt,'/',r.job.max_attempts,
    'terminal',JSON.stringify(r.job.terminal_reason),
    'materialization',r.materialization.state,JSON.stringify(r.materialization.blocking_json));
}
console.log('identity stored==recomputed:',out.identity.stored_equals_recomputed,
  'marker present:',out.identity.stored_contains_marker,'cost',out.identity.total_cost_usd);
console.log('derived files:',out.derived_file_count);
