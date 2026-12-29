// Local candidate only. Keep the existing index lock and proposal range checks.
import { buildSegmentIndex } from '../../../src/host/assets/segment-index.js'
import { parseSegmentIndex, validateProposedRange } from '../../../src/host/creative/edit-proposal.js'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
async function main(){
 const [dir,mode,file]=process.argv.slice(2)
 if(mode==='scan'||mode==='proxy'){
  const r=await buildSegmentIndex({roots:[resolve(file)],indexRoot:resolve(dir,mode==='scan'?'index':'proxy-index'),vendorDir:resolve('vendor/OpenMontage'),lock:'flock-fallback',sceneDetect:{proxy30:mode==='proxy'},transcription:{enabled:false},keyframes:{maxSegments:mode==='scan'?0:64}})
  if(!r.ok)throw Error(JSON.stringify(r))
  return
 }
 const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'))
 const parsed=parseSegmentIndex(read(resolve(dir,'proxy-index/segment-index.json')))
 if(!parsed.ok)throw Error(JSON.stringify(parsed.errors))
 const {authorizations,ranges}=read(file)
 for(const range of ranges){
  const errors=validateProposedRange({index:parsed.index,authorizations,forbidden:[],transcripts:[]},range)
  if(errors.length)throw Error(JSON.stringify(errors))
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
