// Offline shape checks only. Host issues the actual project and candidate identifiers.
import {readFileSync} from 'node:fs'
import {createHash} from "node:crypto"
import assert from 'node:assert/strict'
import {validateLocalAssetDefinition} from '../../../src/contracts/agent-local-assets-validator.ts'
const read=(file:string)=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'))
const {proof}=read('V2_PORT_REPLACEMENTS.json')
const {credits,audio,longest_label}=read('V2_IMPORT_PREFLIGHT.json')
const seen=new Set<string>()
let max=0
for(const [id] of proof.videos){
 const label='Local review only. Trim, scale, mute and concatenate for illustration. '+proof.source_keys_by_shot[id].map((key:string)=>{
   assert.ok(credits[key] && key!=='18')
   return credits[key]
 }).join(' | ')
 max=Math.max(max,label.length)
 const request={project_id:'offline',candidate_id:'offline',meta:{idempotency_key:id,correlation_id:id},
    source:{kind:'licensed',label,uri:null},recording_origin:null,
    license:{status:'unknown',label:'Not a rights determination',commercial_use:false}}
 validateLocalAssetDefinition('RegistrationRequest',request)
 assert.throws(()=>validateLocalAssetDefinition('RegistrationRequest',{...request,source:{...request.source,label:'x'.repeat(2001)}}))
 seen.add(id)
}
assert.equal(seen.size,126)
assert.equal(max,longest_label)
assert.equal(proof.audio_sha256,audio.sha256)
assert.equal(audio.origin,'synthetic')
console.error('validated',seen.size,'video declaration shapes, max length',max)

// Optionally join the full inventory and all three stage prefixes for offline review.
if(process.argv.length>2){
 const load=(path:string)=>JSON.parse(readFileSync(path,'utf8'))
 const inventory=load(process.argv[2])
 const {stages}=load(process.argv[3])
 assert.equal(inventory.checks.passes,true)
 assert.deepEqual(inventory.checks.problems,[])
 assert.deepEqual(stages.map(s=>s.stage),['sample','first_chapter','chapters'])
 const history=read('../nl-005-full-film-continuation/formal/media-declarations.json')
 const videos=inventory.candidates.filter(c=>c.media.kind==='video')
 const master=inventory.candidates.find(c=>c.sha256===audio.sha256)
 assert.equal(inventory.candidates.length,127)
 assert.equal(videos.length,126)
 assert.equal(master.media.kind,'audio')
 // Registry rejects query strings. Use a canonical page for navigation and
 // keep the exact version of every contributing source in the attribution.
 for(const v of videos){
   assert.ok(v.sources.length)
   for(const src of v.sources){
     const url=new URL(src.page)
     assert.equal(url.origin,'https://commons.wikimedia.org')
     assert.ok(decodeURIComponent(url.pathname).startsWith('/wiki/File:'))
     assert.ok(!url.search && !url.hash && !url.username && !url.password)
     assert.equal(src.permalink,'https://commons.wikimedia.org/w/index.php?oldid='+src.revision)
     assert.ok(v.source_label.includes(src.credit_line) && src.credit_line.includes(src.permalink))
   }
 }
 const declarations=videos.map(v=>({
   key:v.shot_id,sha256:v.sha256,path:v.absolute_path,
   source:{kind:'licensed',label:v.source_label,uri:v.sources[0].page},
   license:v.license,recording_origin:v.recording_origin,
 }))
 for(const s of stages){
   const voice=history.items.find(i=>i.key==='voice-'+s.stage)
   assert.equal(s.audio,voice.sha256)
   assert.equal(s.frames,voice.duration_frames)
   declarations.push({key:voice.key,sha256:s.audio,path:master.absolute_path.replace(/full-narration\.wav$/,s.filename),
     source:voice.source,license:master.license,recording_origin:audio.origin})
   for(const [i,shot] of s.storyboard.shots.entries()){
     const video=videos.find(v=>v.shot_id===shot.shot_id)
     assert.equal(video.sha256,proof.videos.find(v=>v[0]===shot.shot_id)[1])
     assert.equal(video.media.duration_frames,shot.duration_frames+1)
     assert.equal(shot.shot_id,stages[2].storyboard.shots[i].shot_id)
   }
 }
 assert.equal(stages[2].storyboard.shots.length,126)
 assert.equal(new Set(declarations.map(x=>x.key)).size,129)
 for(const {key,source,license,recording_origin,path,sha256} of declarations){
   assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"),sha256)
   assert.equal(license.commercial_use,false)
   assert.notEqual(license.status,'cleared')
   validateLocalAssetDefinition('RegistrationRequest',{project_id:'offline',candidate_id:key,
     meta:{idempotency_key:key,correlation_id:key},source,license,recording_origin})
 }
 console.log(JSON.stringify({status:'OFFLINE_ONLY',declarations}))
}
