import {describe,it,expect} from 'vitest';import {pathToFileURL} from 'node:url';
import {checkShotMediaFact,frameSeconds} from '../../../src/host/render/native-draft-plan.js';
import type {NativeDraftAsset} from '../../../src/host/render/assembly-ports.js';
const facts=(frames:number):ReadonlyMap<string,NativeDraftAsset>=>new Map([['video',{project_id:'p',asset_id:'video',absolute_path:'/unit-only/not-opened.mp4',sha256:'a'.repeat(64),bytes:1,duration_frames:frames,kind:'video',mime_type:'video/mp4',source:{kind:'generated',label:'metadata unit fixture only'},license:{status:'cleared',commercial_use:true,label:'unit only'},rights_ref:'unit',recording_origin:null}]]);
describe('pinned native millisecond trim source handles',()=>{
 it.each([29,353,479])('rejects exact %i-frame media before staging and the real parser demonstrates why',async frames=>{
  const upstream=await import(pathToFileURL('/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm/packages/openfilm/src/film-doc.mjs').href);
  const parsed=upstream.readFilmFile('<html><body><section><video id="v" src="video.mp4#t=0,'+frameSeconds(frames)+'"></video></section></body></html>');expect(parsed.problems).toHaveLength(0);const clip=parsed.doc.tracks[0].clips[0];
  expect(()=>upstream.clipSpan(clip,frames/30)).toThrow('ends past');expect(()=>checkShotMediaFact({asset_id:'video',duration_frames:frames},facts(frames))).toThrow('tail handle');
  expect(()=>upstream.clipSpan(clip,(frames+1)/30)).not.toThrow();expect(()=>checkShotMediaFact({asset_id:'video',duration_frames:frames},facts(frames+1))).not.toThrow();
 });
 it.each([30,31,631,1026])('keeps exact %i-frame media when native normalization does not extend it',frames=>{expect(()=>checkShotMediaFact({asset_id:'video',duration_frames:frames},facts(frames))).not.toThrow();});
});
