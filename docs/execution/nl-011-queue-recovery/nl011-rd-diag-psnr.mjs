import {readFileSync,writeFileSync,openSync,closeSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const PREP='/tmp/nl011-roundd-diag';
const EV=`${PREP}/evidence/diag`;
const facts=JSON.parse(readFileSync(`${EV}/facts.json`,'utf8'));
const run=JSON.parse(readFileSync(`${EV}/materialize-run.json`,'utf8'));
const proxyPath=`${PREP}/repo/var/derived/${run.final.materialization.proxy.token}`;
const sourcePath=facts.asset_bytes.path;
const log=`${EV}/psnr.log`;
const fd=openSync(log,'w');
let status=0;
try{
  execFileSync('ffmpeg',['-i',sourcePath,'-i',proxyPath,
    '-filter_complex','[1:v]setsar=1[main];[0:v]fps=30,scale=1280:720,setsar=1[ref];[main][ref]psnr',
    '-f','null','-'],{stdio:['ignore','ignore',fd]});
}catch(error){status=1;}
closeSync(fd);
const text=readFileSync(log,'utf8');
const lines=text.split('\n').filter(l=>l.includes('PSNR'));
const out={at:new Date().toISOString(),exit_status:status,psnr_lines:lines,
  command:'ffmpeg -i <source> -i <proxy> -filter_complex [1:v]setsar=1[main];[0:v]fps=30,scale=1280:720,setsar=1[ref];[main][ref]psnr -f null -',
  source:sourcePath,proxy:proxyPath};
writeFileSync(`${EV}/psnr.json`,JSON.stringify(out,null,1));
console.log(JSON.stringify(out.psnr_lines,null,1));
