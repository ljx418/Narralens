// Offline shape checks only. Host issues the actual project and candidate identifiers.
import {readFileSync} from 'node:fs'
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
console.log('validated',seen.size,'video declaration shapes, max length',max)
