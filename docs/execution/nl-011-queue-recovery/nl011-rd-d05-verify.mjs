import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const PREP='/tmp/nl011-v2run.iwXHIy';
const EV=`${PREP}/evidence/round-d`;
const facts=JSON.parse(readFileSync(`${EV}/facts.json`,'utf8'));
const run=JSON.parse(readFileSync(`${EV}/materialize-run.json`,'utf8'));
const proxy=run.final?.materialization?.proxy;
if(!proxy)throw new Error('no proxy in the materialization row');
const derivedRoot=`${PREP}/repo/var/derived`;
const proxyPath=`${derivedRoot}/${proxy.token}`;
const sourcePath=facts.asset_bytes.path;
const out={at:new Date().toISOString(),proxy,proxy_path:proxyPath,source_path:sourcePath};

const sha=(p)=>createHash('sha256').update(readFileSync(p)).digest('hex');
out.proxy_file_sha256=sha(proxyPath);
out.proxy_sha256_matches_row=out.proxy_file_sha256===proxy.sha256;
out.proxy_file_size=readFileSync(proxyPath).length;

const run1=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',maxBuffer:64*1024*1024});
const probe=(p)=>{
  const parsed=JSON.parse(run1('ffprobe',['-v','error','-show_format','-show_streams','-print_format','json',p]));
  const v=parsed.streams.filter(s=>s.codec_type==='video');
  const a=parsed.streams.filter(s=>s.codec_type==='audio');
  return {format:parsed.format,video_streams:v.map(s=>({codec_name:s.codec_name,width:s.width,height:s.height,
    r_frame_rate:s.r_frame_rate,avg_frame_rate:s.avg_frame_rate,nb_frames:s.nb_frames,duration:s.duration,pix_fmt:s.pix_fmt})),
    audio_streams:a.map(s=>({codec_name:s.codec_name,duration:s.duration}))};
};
out.proxy_probe=probe(proxyPath);
out.source_probe=probe(sourcePath);

// Full decode of the produced proxy: every frame out, no error, no truncation.
const decode=(p)=>{
  const stdout=run1('ffmpeg',['-v','error','-i',p,'-f','framemd5','-']);
  return stdout.split('\n').filter(l=>l&&!l.startsWith('#')).length;
};
out.proxy_decoded_frames=decode(proxyPath);
out.source_decoded_frames=decode(sourcePath);

// Alignment: the proxy must be the source frames in order, not a shifted or repeated copy.
const psnrRun=()=>{
  try{
    const stderr=execFileSync('ffmpeg',['-v','info','-i',sourcePath,'-i',proxyPath,
      '-filter_complex','[1:v]setsar=1[main];[0:v]fps=30,scale=1280:720,setsar=1[ref];[main][ref]psnr',
      '-f','null','-'],{encoding:'utf8',maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});
    return {ok:true,summary:stderr.split('\n').filter(l=>l.includes('PSNR')).slice(-1)[0]??null};
  }catch(error){return {ok:false,error:String(error.stderr??error).slice(0,600)};}
};
out.psnr=psnrRun();

// Per-frame mean luminance on both sides, so a shift or a repeat would be visible.
const stats=(p)=>{
  const stdout=run1('ffmpeg',['-v','error','-i',p,
    '-vf','fps=30,scale=64:36,signalstats,metadata=mode=print:file=-:key=lavfi.signalstats.YAVG','-f','null','-']);
  return stdout.split('\n').map(l=>{const m=/lavfi\.signalstats\.YAVG=([0-9.]+)/.exec(l);return m?Number(m[1]):null;})
    .filter(v=>v!==null);
};
const proxyY=stats(proxyPath);
const sourceY=stats(sourcePath);
out.yavg_proxy_first5=proxyY.slice(0,5);
out.yavg_source_first5=sourceY.slice(0,5);
out.yavg_proxy_len=proxyY.length;
out.yavg_source_len=sourceY.length;
let maxDiff=0,sum=0,n=0;
for(let i=0;i<Math.min(proxyY.length,sourceY.length);i++){const d=Math.abs(proxyY[i]-sourceY[i]);maxDiff=Math.max(maxDiff,d);sum+=d;n++;}
out.yavg_mean_abs_diff=Number((sum/n).toFixed(4));
out.yavg_max_abs_diff=Number(maxDiff.toFixed(4));

writeFileSync(`${EV}/verify.json`,JSON.stringify(out,null,1));
console.log('proxy sha matches row:',out.proxy_sha256_matches_row);
console.log('decoded frames proxy/source:',out.proxy_decoded_frames,out.source_decoded_frames);
console.log('proxy video:',JSON.stringify(out.proxy_probe.video_streams),'audio streams:',out.proxy_probe.audio_streams.length);
console.log('psnr:',JSON.stringify(out.psnr));
console.log('yavg mean/max diff vs source:',out.yavg_mean_abs_diff,out.yavg_max_abs_diff);
