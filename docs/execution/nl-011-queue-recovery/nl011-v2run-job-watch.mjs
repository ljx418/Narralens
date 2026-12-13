import {readFileSync,writeFileSync} from 'node:fs';
const PREP='/tmp/nl011-v2run.iwXHIy';
const token=readFileSync(`${PREP}/evidence/.session-token`,'utf8').trim();
const origin='http://127.0.0.1:39417';
const headers={Origin:origin,Authorization:`Bearer ${token}`};
const job=process.argv[2];
const deadline=Date.now()+120000;let last=null;
while(Date.now()<deadline){
  const res=await fetch(`${origin}/api/jobs/${job}`,{headers});
  last=await res.json();
  if(last.state!=='queued'&&last.state!=='running')break;
  await new Promise(r=>setTimeout(r,300));
}
const events=await (await fetch(`${origin}/api/jobs/${job}/events`,{headers})).text();
writeFileSync(`${PREP}/evidence/proposal-job.json`,JSON.stringify(last,null,1));
writeFileSync(`${PREP}/evidence/proposal-job-events.sse.txt`,events);
console.log(JSON.stringify(last,null,1).slice(0,2500));
console.log('--- events (first 1500 chars) ---');
console.log(events.slice(0,1500));
