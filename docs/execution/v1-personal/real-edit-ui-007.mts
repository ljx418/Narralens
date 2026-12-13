/** Actual retained film in the normal workbench; headless/muted developer UI
 * exercise of real authorization/review handlers. All decisions are development
 * automation, NOT creator/human acceptance. Project writes are performed by the MCP driver. */
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
const W='/mnt/c/workspace/videoworkline/Narralens-agents/main-integration';
const B='/mnt/c/workspace/videoworkline/Narralens/docs/execution/v1-personal';
const runtime='/home/administrator/.local/state/narralens-v1-personal-film-001';
const {launchChrome,makeProfile,findChrome}=await import(W+'/tests/m5/headless/chrome.ts');
const {CdpSession}=await import(W+'/tests/m5/headless/cdp.ts');
const {requestWorkbenchEntry}=await import(W+'/src/launcher/workbench-entry.ts');
const edit=JSON.parse(await readFile(B+'/real-edit-007-progress.json','utf8')).events.find((e:any)=>e.operation==='workflow.run.prepare'&&!e.isError).result;
const record=JSON.parse(await readFile(B+'/real-delivery-success-003.json','utf8'));
const connection=JSON.parse(await readFile(runtime+'/connection.json','utf8'));
const evidence=B+'/real-edit-ui-007';await mkdir(evidence);
let browser:any,tab:any,profile:string|undefined,exceptions=0;const failedResponses:any[]=[];
const requests:Record<string,unknown>={};
const nativeEvents:any[]=[],nativeOutcomes:any[]=[],nativeResponses=new Set<string>(),nativeReads:Promise<unknown>[]=[];
const blockedHosts:string[]=[];
const proxy=createServer((req,res)=>{try{blockedHosts.push(new URL(req.url??'').hostname);}catch{}res.writeHead(403);res.end();});
proxy.on('connect',(req,socket)=>{blockedHosts.push((req.url??'').split(':')[0]!);socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');});
const result:any={scope:'same-project edit UI development exercise, NOT human approval or V1 acceptance',project_id:record.project_id,headless:true,muted:true};
async function context(){const response=await fetch(connection.origin+`/api/agent/v1/projects/${record.project_id}/context`,{headers:{Origin:connection.origin,Authorization:'Bearer '+connection.token},signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error('ACTUAL_CONTEXT_REFUSED_'+response.status);return response.json();}
try{
 await new Promise<void>(ready=>proxy.listen(0,'127.0.0.1',ready));
 const executable=await findChrome();if(!executable)throw Error('NO_LOCAL_CHROME');
 profile=await makeProfile(executable,'narralens-real-film-ui-');browser=await launchChrome({profileRoot:profile,proxyOrigin:'http://127.0.0.1:'+((proxy.address() as {port:number}).port)});tab=await CdpSession.open(browser.endpoint);await tab.call('Network.enable');
 tab.on('Runtime.exceptionThrown',()=>exceptions++);
 tab.on('Network.requestWillBeSent',(v:any)=>{if(new URL(v.request.url).pathname==='/narralens/native/observation'){try{nativeEvents.push(JSON.parse(v.request.postData));}catch{}}});
 tab.on('Network.responseReceived',(v:any)=>{if(new URL(v.response.url).pathname==='/narralens/native/observation')nativeResponses.add(v.requestId);});
 tab.on('Network.loadingFinished',(v:any)=>{if(nativeResponses.delete(v.requestId))nativeReads.push(tab.call('Network.getResponseBody',{requestId:v.requestId}).then((r:any)=>nativeOutcomes.push(JSON.parse(r.body))).catch(()=>undefined));});
 tab.on('Network.requestWillBeSent',(v:any)=>{const u=new URL(v.request.url);if(u.protocol==='http:'||u.protocol==='https:')requests[v.requestId]={path:u.pathname,method:v.request.method,what:u.searchParams.get('what'),has_native_read:u.searchParams.has('native_read'),frame_id:v.frameId,initiator_type:v.initiator?.type,frames:v.initiator?.stack?.callFrames?.slice(0,3).map((f:any)=>({function:f.functionName,line:f.lineNumber,url:new URL(f.url||u.origin,u.origin).pathname}))};});
 tab.on('Network.responseReceived',(v:any)=>{if(v.response?.status>=400){const u=new URL(v.response.url);failedResponses.push({path:u.pathname,status:v.response.status,what:u.searchParams.get('what'),media_path:u.searchParams.get('path'),has_native_read:u.searchParams.has('native_read'),request_id:v.requestId});}});
 const wait=async(expression:string,label:string)=>{for(const end=Date.now()+90000;Date.now()<end;){if(await tab.evaluateWithRetry(expression))return;await new Promise(r=>setTimeout(r,150));}throw Error('UI_NOT_READY_'+label);};
 const entry=await requestWorkbenchEntry(runtime);await tab.navigate(entry.url);
 await wait(`document.querySelector('[data-owned-projects=ready]')&&location.hash===''`,'chooser');
 result.root_text=await tab.evaluate(`document.querySelector('.nl-owned-entry-list')?.innerText||''`);
 await writeFile(evidence+'/01-chooser.png',Buffer.from(await tab.screenshot(),'base64'));
 await tab.evaluate(`(()=>{const row=Array.from(document.querySelectorAll('.nl-owned-entry-row')).find(row=>row.textContent.includes(${JSON.stringify(record.project_id)}));if(!row)throw Error('ORIGINAL_PROJECT_NOT_LISTED');row.querySelector('.nl-owned-entry-open').click();})()`);
 await wait(`!!document.querySelector('[data-narralens-panel=ready],[data-narralens-panel=blocked]')&&!!document.querySelector('.tl-scroll')`,'native');
 if(await tab.evaluate(`!!document.querySelector('[data-narralens-panel=blocked]')`))throw Error('NATIVE_PANEL_BLOCKED');
 result.phase=await tab.evaluate(`document.querySelector('.m5-phase')?.innerText||''`);
 if(!result.phase.includes('已有保存的制作内容'))throw Error('SAVED_FILM_LABEL_WRONG');
 await writeFile(evidence+'/02-native-film.png',Buffer.from(await tab.screenshot(),'base64'));
 let hydrated=false;for(const end=Date.now()+60000;Date.now()<end;){const event=nativeEvents.filter(e=>e.event_kind==='hydration').at(-1)?.event;if(event&&Object.values(event.parts).every((p:any)=>['hydrated','absent_default'].includes(p.state))){hydrated=true;break;}await new Promise(r=>setTimeout(r,100));}if(!hydrated)throw Error('NATIVE_HYDRATION_NOT_READY');
 const clip=await tab.evaluate(`(()=>{const blocks=Array.from(document.querySelectorAll('[data-block-id]'));const e=blocks.find(e=>e.getAttribute('data-block-kind')==='video')||blocks[0];if(!e)throw Error('NO_NATIVE_EDITABLE_CLIP');const r=e.getBoundingClientRect();return {id:e.getAttribute('data-block-id'),kind:e.getAttribute('data-block-kind'),x:r.left+Math.min(20,r.width/2),y:r.top+r.height/2};})()`);
 result.selected_clip=clip;await tab.call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,x:clip.x,y:clip.y});await tab.call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:clip.x,y:clip.y});
 await wait(`!!document.querySelector('[data-nl-run-authorization=required] button')`,'run-authorization');
 await writeFile(evidence+'/02-before-authorize.png',Buffer.from(await tab.screenshot(),'base64'));
 await tab.evaluate(`document.querySelector('[data-nl-run-authorization=required] button').click()`);
 await wait(`document.querySelector('[data-nl-run-authorization]')?.innerText.includes('授权已记录')||!!document.querySelector('[data-nl-run-authorization=active]')`,'authorization-recorded');
 await writeFile(evidence+'/authorization-recorded.json',JSON.stringify({run_id:edit.run_id,scope:'automated development UI, NOT human approval',clicked:true})+'\n',{flag:'wx'});
 console.log('DEVELOPMENT_RUN_AUTHORIZATION_RECORDED');
 const reviewSelector='[data-nl-review-run="'+edit.run_id+'"]';
 let found=false;for(const end=Date.now()+2100000;Date.now()<end;){if(await tab.evaluateWithRetry(`!!document.querySelector(${JSON.stringify(reviewSelector)})`)){found=true;break;}try{const progress=JSON.parse(await readFile(B+'/real-edit-008-progress.json','utf8'));if(progress.events.some((e:any)=>e.failure))throw Error('DEVELOPMENT_WORKER_FAILED');}catch(e){if(String(e).includes('DEVELOPMENT_WORKER_FAILED'))throw e;}await new Promise(r=>setTimeout(r,1000));}if(!found)throw Error('REAL_REVIEW_PACKAGE_NOT_READY');
 await tab.evaluate(`document.querySelector(${JSON.stringify(reviewSelector)}).scrollIntoView({block:'center'})`);
 await writeFile(evidence+'/03-review-package.png',Buffer.from(await tab.screenshot(),'base64'));
 await tab.evaluate(`(()=>{const p=document.querySelector(${JSON.stringify(reviewSelector)});const row=Array.from(p.querySelectorAll('.nl-part')).find(r=>r.querySelector('.nl-part-kind')?.textContent==='画面');if(!row)throw Error('ACTUAL_PREVIEW_PART_MISSING');row.querySelector('button').click();})()`);
 await wait(`document.querySelector('[data-nl-prepared-preview=preview] video')?.readyState>=2`,'prepared-video');
 result.preview=await tab.evaluate(`(()=>{const v=document.querySelector('[data-nl-prepared-preview=preview] video');v.muted=true;return {duration:v.duration,width:v.videoWidth,height:v.videoHeight,muted:v.muted};})()`);
 if(Math.abs(result.preview.duration-2875/30)>.1||!result.preview.muted)throw Error('REAL_EDIT_PREVIEW_FACTS_WRONG');
 await tab.evaluate(`document.querySelector('[data-nl-preview-play=paused]').click()`);await new Promise(r=>setTimeout(r,1800));
 result.preview_played=await tab.evaluate(`document.querySelector('[data-nl-prepared-preview=preview] video').currentTime>.3`);if(!result.preview_played)throw Error('REAL_PREVIEW_NOT_PLAYING');
 await tab.evaluate(`document.querySelector('[data-nl-preview-play=playing]')?.click()`);
 await writeFile(evidence+'/04-full-preview-playing.png',Buffer.from(await tab.screenshot(),'base64'));
 const uiReplies:Promise<unknown>[]=[];const relevant=new Set<string>();
 tab.on('Network.requestWillBeSent',(v:any)=>{if(new URL(v.request.url).pathname==='/narralens/api/ui/call')try{const b=JSON.parse(v.request.postData);if(b.operation==='review.decide')relevant.add(v.requestId);}catch{}});
 tab.on('Network.loadingFinished',(v:any)=>{if(relevant.delete(v.requestId))uiReplies.push(tab.call('Network.getResponseBody',{requestId:v.requestId}).then((r:any)=>{result.ui_decision=JSON.parse(r.body);}).catch(()=>undefined));});
 await tab.evaluate(`(()=>{const button=document.querySelector(${JSON.stringify(reviewSelector)}+' .nl-primary');if(!button||button.disabled)throw Error('ADOPTION_DECISION_NOT_AVAILABLE');button.click();})()`);
 for(const end=Date.now()+30000;Date.now()<end&&!result.ui_decision;){await Promise.allSettled(uiReplies);await new Promise(r=>setTimeout(r,100));}
 if(!result.ui_decision?.approval)throw Error('ACTUAL_UI_DECISION_NOT_RECORDED');
 await writeFile(evidence+'/review-decision-recorded.json',JSON.stringify({scope:'automated development UI, NOT human approval',run_id:edit.run_id,decision_id:result.ui_decision.decision_id})+'\n',{flag:'wx'});
 console.log('DEVELOPMENT_REVIEW_DECISION_RECORDED');
 let adopted:any;for(const end=Date.now()+300000;Date.now()<end;){adopted=await context();if(adopted.project_revision===3)break;await new Promise(r=>setTimeout(r,500));}if(adopted?.project_revision!==3)throw Error('AGENT_ADOPTION_NOT_COMMITTED');result.adopted=adopted;
 await wait(`!!document.querySelector('[data-nl-native-reopen]')`,'saved-native-entry');await tab.evaluate(`document.querySelector('[data-nl-native-reopen]').click()`);
 await wait(`!!document.querySelector('[data-narralens-panel=ready][data-revision="3"]')&&!!document.querySelector('.tl-scroll')`,'new-native-version');
 let newHydrated=false;for(const end=Date.now()+60000;Date.now()<end;){const e=nativeEvents.filter(e=>e.event_kind==='hydration').at(-1)?.event;if(e&&Object.values(e.parts).every((p:any)=>['hydrated','absent_default'].includes(p.state))){newHydrated=true;break;}await new Promise(r=>setTimeout(r,100));}if(!newHydrated)throw Error('EDITED_HYDRATION_NOT_READY');const selected=await tab.evaluate(`(()=>{const e=Array.from(document.querySelectorAll('[data-block-id]')).find(e=>e.getAttribute('data-block-kind')==='video');if(!e)throw Error('NATIVE_CLIPS_MISSING_AFTER_EDIT');const r=e.getBoundingClientRect();return {x:r.left+Math.min(20,r.width/2),y:r.top+r.height/2};})()`);await tab.call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...selected});await tab.call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...selected});
 for(const end=Date.now()+90000;Date.now()<end;){const c=await context();if(c.native_sync==='loaded'&&c.snapshot_id===adopted.snapshot_id){result.reloaded=c;break;}await new Promise(r=>setTimeout(r,500));}if(!result.reloaded)throw Error('EDITED_NATIVE_ACK_NOT_LOADED');
 await writeFile(evidence+'/05-edited-native-loaded.png',Buffer.from(await tab.screenshot(),'base64'));if(exceptions)throw Error('EDIT_UI_RUNTIME_EXCEPTION');result.state='PASS_DEVELOPER_EDIT_UI_ONLY';
}catch(error){result.state='FAILED';result.failure=String(error);
 try{result.driver_context=await context();}catch(e){result.driver_context_error=String(e);}
 try{
  const own=await requestWorkbenchEntry(runtime),ticket=new URL(own.url).hash.slice('#workbench_ticket='.length);
  const exchanged=await fetch(connection.origin+'/api/workbench/session/exchange',{method:'POST',headers:{Origin:connection.origin,'Content-Type':'application/json'},body:JSON.stringify({ticket}),signal:AbortSignal.timeout(30000)});
  const cookie=exchanged.headers.get('set-cookie')!.split(';')[0]!,csrf=(await exchanged.json()).csrf;
  const response=await fetch(connection.origin+`/api/ui/v1/projects/${record.project_id}/created-workbench`,{headers:{Origin:connection.origin,Cookie:cookie,'X-Narralens-CSRF':csrf},signal:AbortSignal.timeout(30000)});
  result.direct_workbench={status:response.status,body:await response.json()};
 }catch(e){result.direct_workbench_error=String(e);}
if(tab)try{result.transport=await tab.evaluate(`({present:!!globalThis.narralensNativeTransport,same_native:globalThis.narralensNativeTransport?.nativeProjectId===JSON.parse(sessionStorage.getItem('narralens.native.session')||'null')?.native_project_id,normalized:globalThis.narralensNativeTransport?new URL(globalThis.narralensNativeTransport.mediaUrl('/api/projects/'+globalThis.narralensNativeTransport.nativeProjectId+'/media?what=poster')).searchParams.has('native_read'):false,images:Array.from(document.querySelectorAll('img')).filter(i=>i.src.includes('/api/projects/')).map(i=>({path:new URL(i.src).pathname,what:new URL(i.src).searchParams.get('what'),has_native_read:new URL(i.src).searchParams.has('native_read'),class:i.className,parent:i.parentElement?.className}))})`);result.failure_dom=await tab.evaluate(`({title:document.title,text:document.body.innerText.slice(0,6000)})`);await writeFile(evidence+'/failure.png',Buffer.from(await tab.screenshot(),'base64'));}catch{}throw error;}
finally{await Promise.allSettled(nativeReads);result.native_events=nativeEvents;result.native_outcomes=nativeOutcomes;result.failed_responses=failedResponses;result.request_initiators=requests;result.blocked_browser_hosts=blockedHosts;tab?.close();try{await browser?.close();}finally{proxy.closeAllConnections();await new Promise<void>(done=>proxy.close(()=>done()));if(profile)await rm(profile,{recursive:true,force:true});await writeFile(evidence+'/observed.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});}console.log(JSON.stringify({state:result.state,failure:result.failure,phase:result.phase}));}
