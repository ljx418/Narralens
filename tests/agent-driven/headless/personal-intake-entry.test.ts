import {it,expect} from 'vitest';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createdProjectFixture} from '../integration/helpers/created-project-fixture.js';
import {launchChrome,makeProfile,findChrome,type ChromeHandle} from '../../m5/headless/chrome.js';
import {CdpSession} from '../../m5/headless/cdp.js';

it('confirms the actual pending brief in the normal root UI and lets the driver continue using that same decision',async()=>{
 const operator=randomBytes(32).toString('base64url');
 const f=await createdProjectFixture({workbench:{principalId:'owner',operatorSecret:operator}});
 let browser:ChromeHandle|undefined,tab:CdpSession|undefined,profile:string|undefined;
 let denied=0,exceptions=0;const deniedHosts:string[]=[],externalPageRequests:string[]=[];
 const proxy=createServer((req,res)=>{denied++;try{deniedHosts.push(new URL(req.url??'').hostname);}catch{deniedHosts.push('invalid-host');}res.writeHead(403);res.end();});proxy.on('connect',(req,socket)=>{denied++;deniedHosts.push((req.url??'').split(':')[0]??'invalid-host');socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');});
 try{
  await new Promise<void>(ready=>proxy.listen(0,'127.0.0.1',ready));
  const brief=structuredClone(f.app.creation.forProject(f.projectId)!.brief);brief.topic='新主题：把一个想法讲清楚';brief.concept_summary='开头提出问题；中段解释原因；结尾给出行动。';
  const input=await f.request('/api/agent/v1/intakes',{meta:{idempotency_key:'headless-intake',correlation_id:'headless-intake'},intake_id:null,base_version:0,brief});expect(input.status).toBe(200);const intake=await input.json();
  const opened=await fetch(f.host.origin+'/api/workbench/session/open',{method:'POST',headers:{Origin:f.host.origin,Authorization:'Bearer '+operator,'Content-Type':'application/json'},body:'{}'});expect(opened.status).toBe(200);const entry=await opened.json();
  const executable=await findChrome();if(!executable)throw Error('BLOCKED_ENV_NO_LOCAL_CHROME');
  profile=await makeProfile(executable,'narralens-personal-intake-');browser=await launchChrome({profileRoot:profile,proxyOrigin:'http://127.0.0.1:'+((proxy.address() as {port:number}).port)});tab=await CdpSession.open(browser.endpoint);await tab.call('Network.enable');
  tab.on('Runtime.exceptionThrown',()=>exceptions++);
  tab.on('Network.requestWillBeSent',value=>{const raw=(value as {request?:{url?:string}}).request?.url;try{const url=new URL(raw??'');if(['http:','https:'].includes(url.protocol)&&url.origin!==f.host.origin)externalPageRequests.push(url.origin+url.pathname);}catch{}});
  const wait=async(expression:string)=>{for(const until=Date.now()+30000;Date.now()<until;){if(await tab!.evaluateWithRetry<boolean>(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('PERSONAL_INTAKE_UI_NOT_READY');};
  await tab.navigate(entry.url);
  await wait(`!!document.querySelector('[data-nl-intake="${intake.intake_id}"]')&&location.hash===''`);
  await tab.evaluate(`document.querySelector('[data-nl-intake="${intake.intake_id}"] summary').click()`);
  const evidence=resolve('docs/execution/A/logs','personal-intake-'+Date.now());await mkdir(evidence,{recursive:true});
  await writeFile(join(evidence,'before-confirm.png'),Buffer.from(await tab.screenshot(),'base64'));
  expect(await tab.evaluate<string>(`document.querySelector('[data-nl-intake="${intake.intake_id}"]').innerText`)).toContain(brief.concept_summary);
  // Real UI handler, not a direct call to the decision API from test code. The title
  // area sits above the confirmation, so the confirmation is addressed by its own label
  // and not by its position among the buttons.
  await tab.evaluate(`Array.from(document.querySelectorAll('[data-nl-intake="${intake.intake_id}"] button')).find(button=>button.textContent.includes('确认以上创作内容')).click()`);
  await wait(`document.querySelector('.nl-intake-inbox').innerText.includes('创作确认已记录')`);
  const observed=await f.request('/api/agent/v1/intakes/'+intake.intake_id);expect(observed.status).toBe(200);const current=await observed.json();expect(current.creation_decision?.choice).toBe('confirm_brief');
  const created=await f.request('/api/agent/v1/projects',{meta:{idempotency_key:'headless-create',correlation_id:'headless-create'},intake_id:intake.intake_id,intake_version:current.version,decision_id:current.creation_decision.decision_id});expect(created.status).toBe(202);let job=await created.json();
  for(const end=Date.now()+30000;job.state!=='succeeded'&&Date.now()<end;){await new Promise(r=>setTimeout(r,20));job=await(await f.request(`/api/agent/v1/projects/${job.project_id}/jobs/${job.job_id}`)).json();if(['failed','attention','cancelled'].includes(job.state))break;}
  expect(job.state).toBe('succeeded');
  await tab.evaluate(`document.querySelector('.nl-owned-entry-header button').click()`);
  await wait(`Array.from(document.querySelectorAll('.nl-owned-entry-row')).some(row=>row.innerText.includes(${JSON.stringify(brief.topic)}))`);
  await writeFile(join(evidence,'project-created.png'),Buffer.from(await tab.screenshot(),'base64'));
  await writeFile(join(evidence,'network-diagnostic.json'),JSON.stringify({host_origin:f.host.origin,denied_browser_hosts:deniedHosts,external_page_requests:externalPageRequests,exceptions},null,2)+'\n');
  console.log('personal-intake-network-diagnostic '+JSON.stringify({denied_browser_hosts:deniedHosts,external_page_requests:externalPageRequests,exceptions}));
  expect(exceptions).toBe(0);expect(externalPageRequests).toEqual([]);expect(f.host.revisions.activeCommit(f.projectId)).toEqual(f.commit);
  await writeFile(join(evidence,'observed.json'),JSON.stringify({scope:'headless actual UI confirmation and driver creation; NOT creator/human acceptance or film playback',headless:true,muted:true,confirmed_in_ui:true,driver_received_same_decision:true,created:true,old_project_unchanged:true,external_page_attempts:externalPageRequests.length,blocked_browser_background_requests:denied,blocked_browser_hosts:deniedHosts,exceptions},null,2)+'\n');
 }finally{tab?.close();try{await browser?.close();}finally{proxy.closeAllConnections();await new Promise<void>(done=>proxy.close(()=>done()));await f.close();if(profile)await rm(profile,{recursive:true,force:true});}}
},120000);
