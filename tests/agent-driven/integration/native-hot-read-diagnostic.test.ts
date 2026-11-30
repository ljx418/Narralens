import {it,expect} from 'vitest';
import {writeFile,rm,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {nativeSourceFixture} from './helpers/native-source-fixture.js';
import {launchChrome,makeProfile,findChrome} from '../../m5/headless/chrome.js';
import {CdpSession} from '../../m5/headless/cdp.js';
async function capture(name:string,value:unknown){
 const root=process.env.NARRALENS_DIAGNOSTIC_EVIDENCE_ROOT;
 if(root)await writeFile(join(root,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
}

/** Real three-second diagnostic source + real controlled native HTTP/UI. The
 * fixture's content review is fixture authority, NOT a human acceptance film. */
it('keeps captions readable across repeated controlled opens with overlapping old reads',async()=>{
 const f=await nativeSourceFixture();let browser:any,tab:CdpSession|undefined,profile:string|undefined;
 const records:any[]=[];
 try{
  const ui=f.app.auth.issue({principal_id:'owner',channel:'trusted_ui',expires_at:Date.now()+300000});
  const open=async()=>{const r=await fetch(f.host.origin+`/api/ui/v1/projects/${f.projectId}/native-open`,{method:'POST',headers:{Origin:f.host.origin,Cookie:f.app.auth.cookieName+'='+ui.token,'X-Narralens-CSRF':ui.csrf!,'Content-Type':'application/json'},body:'{}'});const value=await r.json();expect(r.status,JSON.stringify(value)).toBe(200);return value as{url:string};};
  const executable=await findChrome();if(!executable)throw Error('NO_LOCAL_HEADLESS_CHROME');profile=await makeProfile(executable,'narralens-native-hot-diag-');browser=await launchChrome({profileRoot:profile,proxyOrigin:'http://127.0.0.1:1'});tab=await CdpSession.open(browser.endpoint);
  const wait=async(expression:string)=>{for(const until=Date.now()+45000;Date.now()<until;){if(await tab!.evaluateWithRetry(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('DIAGNOSTIC_NATIVE_NOT_READY');};
  for(let round=0;round<4;round++){
   if(round>0){tab.close();await browser.close();await rm(profile!,{recursive:true,force:true});profile=await makeProfile(executable,'narralens-native-fresh-profile-');browser=await launchChrome({profileRoot:profile,proxyOrigin:'http://127.0.0.1:1'});tab=await CdpSession.open(browser.endpoint);}
   await tab.navigate('about:blank');await tab.navigate((await open()).url);await tab.call('Page.bringToFront');
   await wait(`!!globalThis.narralensNativeTransport&&!!document.querySelector('[data-narralens-panel=ready]')`);
   const state=await tab.evaluate(`(async()=>{const t=globalThis.narralensNativeTransport;const response=await fetch('/api/projects/'+t.nativeProjectId+'/captions');return {status:response.status,body:await response.json()};})()`);
   records.push({round,...state as object});expect((state as any).status,JSON.stringify(state)).toBe(200);
   if(round===0){
    // The pinned GET-project handler schedules its implicit poster after 10s.
    // A short reopen test misses the actual cache producer entirely.
    await new Promise(r=>setTimeout(r,12000));
    const delayed=await tab.evaluate(`(async()=>{const response=await fetch('/api/projects/'+globalThis.narralensNativeTransport.nativeProjectId+'/captions');return {status:response.status,body:await response.json()};})()`);
    records.push({phase:'after_upstream_implicit_poster_delay',...delayed as object});
    expect((delayed as any).status,JSON.stringify(delayed)).toBe(200);
    const root=await f.app.nativeSourceRootFor(f.projectId);
    const entries=await readdir(join(root,'.film'),{recursive:true});
    expect(entries.filter(p=>/film-duration\.json|pageframes|film-poster/.test(p))).toEqual([]);
    records.push({phase:'no_implicit_poster_cache',forbidden_cache_files:[]});
   }
   await wait(`!!document.querySelector('[data-block-id]')`);
   const clip=await tab.evaluate(`(()=>{const e=document.querySelector('[data-block-id]'),r=e.getBoundingClientRect();return {x:r.left+Math.min(20,r.width/2),y:r.top+r.height/2};})()`) as {x:number;y:number};
   await tab.call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...clip});await tab.call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...clip});
   let context;for(const until=Date.now()+30000;Date.now()<until;){context=await f.app.nativeObservation.service.read(f.projectId);if(context.sync==='loaded')break;await new Promise(r=>setTimeout(r,100));}
   expect(context?.sync,JSON.stringify(context)).toBe('loaded');records.push({phase:'fresh_profile_real_ack',round,ack:context!.ack});
   // Real reads, not mocked outputs. Navigation aborts old consumers normally.
   await tab.evaluate(`void Promise.allSettled(Array.from({length:20},()=>fetch('/api/projects/'+globalThis.narralensNativeTransport.nativeProjectId+'/captions')));true`);
   await new Promise(r=>setTimeout(r,100));
  }
 }finally{
  try{await capture('native-hot-read.json',{scope:'3-second real-media component diagnosis; NOT personal V1/human acceptance',records});}finally{tab?.close();try{await browser?.close();}finally{if(profile)await rm(profile,{recursive:true,force:true});await f.close();}}
 }
},180000);

it('opens the new committed source in the same Host after old native reads overlap adoption',async()=>{
 let f:Awaited<ReturnType<typeof nativeSourceFixture>>|undefined,browser:any,tab:CdpSession|undefined,profile:string|undefined;
 let current:any;const records:any[]=[];
 const open=async()=>{
  const ui=current.app.auth.issue({principal_id:'owner',channel:'trusted_ui',expires_at:Date.now()+300000});
  const response=await fetch(current.host.origin+`/api/ui/v1/projects/${current.projectId}/native-open`,{method:'POST',headers:{Origin:current.host.origin,Cookie:current.app.auth.cookieName+'='+ui.token,'X-Narralens-CSRF':ui.csrf!,'Content-Type':'application/json'},body:'{}'});
  const value=await response.json();expect(response.status,JSON.stringify(value)).toBe(200);await tab!.navigate('about:blank');await tab!.navigate(value.url);
  for(const until=Date.now()+45000;Date.now()<until;){if(await tab!.evaluateWithRetry(`!!globalThis.narralensNativeTransport&&!!document.querySelector('[data-narralens-panel=ready]')`))return;await new Promise(r=>setTimeout(r,100));}
  throw Error('DIAGNOSTIC_NATIVE_OPEN_NOT_READY');
 };
 const captions=()=>tab!.evaluate(`(async()=>{const response=await fetch('/api/projects/'+globalThis.narralensNativeTransport.nativeProjectId+'/captions');return {status:response.status,body:await response.json()};})()`);
 try{
  f=await nativeSourceFixture({beforeAdoption:async state=>{
   current=state;const executable=await findChrome();if(!executable)throw Error('NO_LOCAL_CHROME');profile=await makeProfile(executable,'narralens-native-adopt-diag-');browser=await launchChrome({profileRoot:profile,proxyOrigin:'http://127.0.0.1:1'});tab=await CdpSession.open(browser.endpoint);
   await open();records.push({phase:'bootstrap_before_adoption',result:await captions()});
   await tab.evaluate(`void Promise.allSettled(Array.from({length:12},()=>fetch('/api/projects/'+globalThis.narralensNativeTransport.nativeProjectId+'/captions')));true`);
  }});
  await open();await new Promise(r=>setTimeout(r,12000));const after=await captions();records.push({phase:'rich_source_after_adoption',result:after});expect((after as any).status,JSON.stringify(after)).toBe(200);
 }finally{
  try{await capture('native-hot-adoption.json',{scope:'real 3-second adoption and native HTTP diagnosis; fixture content decisions, NOT human acceptance',records});}finally{tab?.close();try{await browser?.close();}finally{if(profile)await rm(profile,{recursive:true,force:true});await f?.close();}}
 }
},180000);
