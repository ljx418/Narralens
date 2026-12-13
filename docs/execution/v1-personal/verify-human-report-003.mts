/** Local headless report QA only. Test checkbox values are NOT human acceptance. */
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
const W='/mnt/c/workspace/videoworkline/Narralens-agents/main-integration';
const B='/mnt/c/workspace/videoworkline/Narralens/docs/execution/v1-personal';
const {launchChrome,makeProfile,findChrome}=await import(W+'/tests/m5/headless/chrome.ts');
const {CdpSession}=await import(W+'/tests/m5/headless/cdp.ts');
const evidence=B+'/human-report-headless-003';await mkdir(evidence);
const reportFacts=JSON.parse(await readFile(B+'/report-facts.json','utf8'));
let browser:any,tab:any,profile:string|undefined;const result:any={source_sha:reportFacts.source_sha,tested_report_state:reportFacts.state,human:'NOT_RUN',scope:'report rendering/media metadata/feedback export automation only',headless:true,muted:true};
try{
 const executable=await findChrome();if(!executable)throw Error('NO_LOCAL_CHROME');profile=await makeProfile(executable,'narralens-report-qa-');browser=await launchChrome({profileRoot:profile,proxyOrigin:'http://127.0.0.1:1'});tab=await CdpSession.open(browser.endpoint);
 await tab.navigate('file:///C:/workSpace/videoWorkLine/Narralens/docs/execution/v1-personal/index.html');
 for(const until=Date.now()+60000;Date.now()<until;){if(await tab.evaluateWithRetry(`document.querySelectorAll('video').length===4&&Array.from(document.querySelectorAll('video')).every(v=>v.readyState>=1)`))break;await new Promise(r=>setTimeout(r,250));}
 result.desktop=await tab.evaluate(`({title:document.title,status:document.querySelector('.status').innerText,width:innerWidth,scrollWidth:document.documentElement.scrollWidth,videos:Array.from(document.querySelectorAll('video')).map(v=>({duration:v.duration,width:v.videoWidth,height:v.videoHeight,error:v.error?.code??null,muted:v.muted})),missingImages:Array.from(document.images).filter(i=>i.complete&&i.naturalWidth===0).map(i=>i.getAttribute('src'))})`);
 if(!result.desktop.status.includes(reportFacts.state)||result.desktop.videos.some((v:any)=>v.error||v.duration<60||v.duration>180||v.width!==1920)||result.desktop.scrollWidth>result.desktop.width||result.desktop.missingImages.length)throw Error('REPORT_DESKTOP_OR_MEDIA_FAILED');
 // Load every evidence image before checking, rather than treating lazy images as proof.
 await tab.evaluate(`for(const image of document.images){image.loading='eager';}`);
 for(const until=Date.now()+30000;Date.now()<until;){if(await tab.evaluate(`Array.from(document.images).every(i=>i.complete&&i.naturalWidth>0)`))break;await new Promise(r=>setTimeout(r,200));}
 if(!await tab.evaluate(`Array.from(document.images).every(i=>i.complete&&i.naturalWidth>0)`))throw Error('REPORT_IMAGE_MISSING');
 await writeFile(evidence+'/desktop.png',Buffer.from(await tab.screenshot(),'base64'));
 await tab.call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 result.mobile=await tab.evaluate(`({width:innerWidth,scrollWidth:document.documentElement.scrollWidth})`);if(result.mobile.scrollWidth>result.mobile.width)throw Error('REPORT_MOBILE_OVERFLOW');
 await writeFile(evidence+'/mobile.png',Buffer.from(await tab.screenshot(),'base64'));
 result.feedback=await tab.evaluate(`(async()=>{let blob;const original=URL.createObjectURL;URL.createObjectURL=(value)=>{blob=value;return original(value)};const old=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){};try{document.querySelector('[data-check="0"]').checked=true;document.getElementById('notes').value='HEADLESS QA ONLY, NOT USER APPROVAL';document.getElementById('download').click();return JSON.parse(await blob.text());}finally{URL.createObjectURL=original;HTMLAnchorElement.prototype.click=old;}})()`);
 if(result.feedback.conclusion!=='USER_TO_DECIDE'||result.feedback.checks.length!==9)throw Error('FEEDBACK_EXPORT_INVALID');
 result.state='REPORT_HEADLESS_QA_PASS_NOT_HUMAN_ACCEPTANCE';
}catch(error){result.state='FAILED';result.error=String(error);throw error;}finally{tab?.close();try{await browser?.close();}finally{if(profile)await rm(profile,{recursive:true,force:true});await writeFile(evidence+'/observed.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});}console.log(result.state);}
