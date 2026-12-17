// Offline derivative only. OpenFilm normalizes to milliseconds and tests at <= t < end.
import {readFilmFile,clipSpan} from '../../../vendor/openfilm/packages/openfilm/src/film-doc.mjs';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [input,out]=process.argv.slice(2).map(x=>resolve(x));
const read=name=>readFileSync(join(input,name));
const hash=x=>createHash('sha256').update(x).digest('hex');
const draft=JSON.parse(read('draft.json'));
assert.equal(draft.plan_digest,'e9c12fef482ea17badc7eb3c668402b94eb2d6bcb88f6f4c93f06f03054e7d70');
const old=read('source/film.html').toString();
const before=hash(old);
assert.equal(before,'f52b17fabfe03f9875a589c1bc2e7d077bc0553e19fb1a548e2a6d492ae76560');
const expected=new Map();
let f=0;
const board=JSON.parse(read('source/draft-plan.json')).storyboard;
for(const shot of board.shots){
 const range=[f,f+=shot.duration_frames];
 expected.set('shot-'+shot.shot_id,range);
 if(board.explainer_scenes.some(s=>s.shot_id===shot.shot_id))expected.set('concept-'+shot.shot_id,range);
}
assert.equal(f,39095);
function check(text){
 const {doc,problems}=readFilmFile(text);
 assert.deepEqual(problems,[]);
 const bad=[],seen=new Set();
 for(const {clips} of doc.tracks)for(const clip of clips){
  if(clip.id==='narration')continue;
  const [a,b]=expected.get(clip.id);
  assert(!seen.has(clip.id));seen.add(clip.id);
  const end=clip.at+clipSpan(clip,undefined).length;
  for(const frame of [a-1,a,b-1,b]){
   const t=frame/30;
   if((t>=clip.at&&t<end)!==(frame>=a&&frame<b))bad.push({id:clip.id,frame});
  }
 }
 assert.equal(seen.size,140);
 return bad;
}
const fixed=old.replace(/(<(?:video|iframe) id="([^"]+)" src="[^"]+#t=0,)[\d.]+" at="[\d.]+"/g,(_,prefix,id)=>{
 const [a,b]=expected.get(id);
 // The preceding sample is 33 ms away. Trim one additional ms to avoid float addition crossing the exclusive end.
 const start=Math.floor(a*1000/30), length=Math.floor((b-a)*1000/30)-1;
 return prefix+(length/1000)+'" at="'+(start/1000)+'"';
});
const issues=check(old);assert(issues.some(x=>x.frame===8234));assert.deepEqual(check(fixed),[]);
mkdirSync(out,{mode:0o700});
draft.root=join(out,'source');
for(const file of draft.files){
 const rel=file.relative_path;
 assert(!rel.includes('..')&&!rel.startsWith('/'));
 const dest=join(draft.root,rel);
 mkdirSync(dirname(dest),{recursive:true});
 const data=read('source/'+rel);
 assert.equal(hash(data),file.sha256);
 if(rel==='film.html'){
  file.bytes=Buffer.byteLength(fixed);file.sha256=hash(fixed);writeFileSync(dest,fixed);
 }else copyFileSync(join(input,'source',rel),dest);
}
writeFileSync(join(out,'draft.json'),JSON.stringify(draft));
for(const file of ['changes.json','comparison.json','notices.json','figures.json','layout.json','proof.jpg','proof-30.png','proof-94.png','reveals.json','seek-check.json','delta.json'])copyFileSync(join(input,file),join(out,file));
writeFileSync(join(out,'clock.json'),JSON.stringify({plan:draft.plan_digest,before,after:hash(fixed),issues,remaining:check(fixed)},null,2));
console.log(issues.length,hash(fixed));
