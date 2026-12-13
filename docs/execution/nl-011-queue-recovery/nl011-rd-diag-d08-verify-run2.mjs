import {readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

const PREP='/tmp/nl011-roundd-diag';
const EV=`${PREP}/evidence/diag`;
const facts=JSON.parse(readFileSync(`${EV}/facts.json`,'utf8'));
const run1=JSON.parse(readFileSync(`${EV}/materialize-run.json`,'utf8'));
const run2=JSON.parse(readFileSync(`${EV}/materialize-run-2.json`,'utf8'));
const out={at:new Date().toISOString(),run:'round-d replay-marker materialize'};

const proxy=run2.final_materialization?.proxy;
if(!proxy)throw new Error('no proxy on run 2 row');
const derivedRoot=`${PREP}/repo/var/derived`;
const proxyPath=`${derivedRoot}/${proxy.token}`;
const sourcePath=facts.asset_bytes.path;
out.proxy_row=proxy;
out.proxy_path=proxyPath;
out.proxy_file_sha256=createHash('sha256').update(readFileSync(proxyPath)).digest('hex');
out.proxy_sha256_matches_row=out.proxy_file_sha256===proxy.sha256;
out.proxy_file_size=statSync(proxyPath).size;

// Determinism: the store is content-addressed, so an identical render must land on the
// same token. Run 1 and run 2 rendered the same plan from the same asset.
out.run1_proxy_token=run1.final?.materialization?.proxy?.token??null;
out.run1_proxy_sha256=run1.final?.materialization?.proxy?.sha256??null;
out.same_token_as_run1=out.proxy_file_sha256===out.run1_proxy_sha256;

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

const decode=(p)=>ex('ffmpeg',['-v','error','-i',p,'-f','framemd5','-'])
  .split('\n').filter(l=>l&&!l.startsWith('#')).length;
out.proxy_decoded_frames=decode(proxyPath);
out.source_decoded_frames=decode(sourcePath);

const stats=(p)=>ex('ffmpeg',['-v','error','-i',p,
  '-vf','fps=30,scale=64:36,signalstats,metadata=mode=print:file=-:key=lavfi.signalstats.YAVG','-f','null','-'])
  .split('\n').map(l=>{const m=/lavfi\.signalstats\.YAVG=([0-9.]+)/.exec(l);return m?Number(m[1]):null;}).filter(v=>v!==null);
const py=stats(proxyPath), sy=stats(sourcePath);
let maxDiff=0,sum=0,n=0;
for(let i=0;i<Math.min(py.length,sy.length);i++){const d=Math.abs(py[i]-sy[i]);maxDiff=Math.max(maxDiff,d);sum+=d;n++;}
out.yavg_proxy_len=py.length; out.yavg_source_len=sy.length;
out.yavg_mean_abs_diff=Number((sum/n).toFixed(4));
out.yavg_max_abs_diff=Number(maxDiff.toFixed(4));

// Ledger reconciliation for run 2 only.
const db=new DatabaseSync(`${PREP}/runtime/host.sqlite`,{readOnly:true});
const jobId=run2.final_job?.job_id;
out.job=db.prepare("select job_id,kind,state,attempt,max_attempts,provider_receipt_json,terminal_reason,error_json,created_at,updated_at from job where job_id=?").get(jobId);
out.job_events=db.prepare("select seq,type,payload_json,created_at from job_event where job_id=? order by seq").all(jobId)
  .map(e=>({...e,payload_json:(()=>{try{return JSON.parse(e.payload_json);}catch{return e.payload_json;}})()}));
const row=db.prepare("select * from materialization where job_id=?").get(jobId);
out.materialization_row={materialization_id:row.materialization_id,state:row.state,
  comparison_sha256:row.comparison_sha256,replay_json:row.replay_json===null?null:JSON.parse(row.replay_json),
  request_digest:row.request_digest,idempotency_key:row.idempotency_key,
  plan_json:JSON.parse(row.plan_json),proxy_json:JSON.parse(row.proxy_json),
  lineage_json:JSON.parse(row.lineage_json),blocking_json:JSON.parse(row.blocking_json),
  request_json:JSON.parse(row.request_json)};
db.close();

// The derived store is content-addressed: the second render must not have added a file.
out.derived_tree=[];
for(const kind of readdirSync(derivedRoot).sort()){
  const kp=`${derivedRoot}/${kind}`;
  if(statSync(kp).isDirectory()){
    for(const f of readdirSync(kp).sort()){
      const p=`${kp}/${f}`;
      out.derived_tree.push({path:p.replace(`${PREP}/`,''),size:statSync(p).size,
        sha256:createHash('sha256').update(readFileSync(p)).digest('hex')});
    }
  }
}
out.derived_file_count=out.derived_tree.length;

writeFileSync(`${EV}/verify-run-2.json`,JSON.stringify(out,null,1));
console.log('proxy sha matches row:',out.proxy_sha256_matches_row);
console.log('same proxy bytes as run 1:',out.same_token_as_run1,out.proxy_file_sha256);
console.log('decoded frames proxy/source:',out.proxy_decoded_frames,'/',out.source_decoded_frames);
console.log('proxy video:',JSON.stringify(out.proxy_probe.video_streams),'audio streams:',out.proxy_probe.audio_streams.length);
console.log('yavg mean/max diff:',out.yavg_mean_abs_diff,out.yavg_max_abs_diff);
console.log('job:',out.job.job_id,out.job.state,'attempt',out.job.attempt,'/',out.job.max_attempts);
console.log('events:',out.job_events.map(e=>e.type).join(' -> '));
console.log('replay_json:',JSON.stringify(out.materialization_row.replay_json));
console.log('lineage:',JSON.stringify(out.materialization_row.lineage_json));
console.log('derived files:',out.derived_file_count);
