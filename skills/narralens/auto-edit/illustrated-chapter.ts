// Render a single approved illustration chapter as a source, never a second edit.
import {NativeRenderer} from '../../../src/host/render/native-renderer.js'
import {nativeDraftEntry} from '../../../src/host/render/native-draft-entry.js'
import {resolve,join} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'

async function main(){
 const stage=resolve(process.argv[2]),root=join(stage,'film'),vendor=resolve('vendor/openfilm')
 const {lines,frames,chapter,artCue,scene:style='mail'}=JSON.parse(readFileSync(join(stage,'copy.json'),'utf8'))
 if(!Array.isArray(lines)||!Array.isArray(frames)||lines.length!==frames.length||
    !lines.length||lines.length>6||!lines.every(v=>typeof v==='string'&&v.length<=200)||
    !frames.every(n=>Number.isInteger(n)&&n>0&&n<=900))throw Error('invalid scene')
 if(style!=='fridge'&&style!=='units'&&style!=='press'&&style!=='commute'&&style!=='mail'&&style!=='time'&&style!=='history'&&style!=='review'&&style!=='keys'&&style!=='door'&&style!=='dispatch'&&style!=='bamboo'&&style!=='stopwatch'&&style!=='parcel')throw Error('unknown style')
 if(style==='parcel'&&(!Number.isSafeInteger(chapter)||chapter<1))throw Error('invalid chapter')
 if(artCue!==undefined&&(style!=='door'||lines.length!==1||!['门把停顿','松手回桌'].includes(artCue)))throw Error('invalid cue')
 const total=frames.reduce((a,b)=>a+b,0)
 mkdirSync(join(root,'scenes'),{recursive:true})
 const copy=JSON.stringify(lines).replaceAll('<','\\u003c')
 const js=readFileSync(resolve('skills/narralens/auto-edit/'+style+'-scene.js'),'utf8')
 const page=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=1920,height=1080">
<style>body{margin:0;overflow:hidden}</style><div id="stage"></div>
<script>${js}
const scene=window.${style==="fridge"?"mountFridgeScene":style==="units"?"mountUnitsScene":style==="press"?"mountPressScene":style==="commute"?"mountCommuteScene":style==="parcel"?"mountParcelScene":style==="stopwatch"?"mountStopwatchScene":style==="bamboo"?"mountBambooScene":style==="dispatch"?"mountDispatchScene":style==="door"?"mountDoorScene":style==="keys"?"mountKeysScene":style==="mail"?"mountMailScene":style==="review"?"mountReviewScene":style==="history"?"mountHistoryScene":"mountTimeScene"}(document.getElementById('stage'),${copy},${JSON.stringify(frames.map(n=>n/30))}${style==='door'?(artCue?',true,'+JSON.stringify(artCue):',true'):style==='parcel'?',true,'+chapter:''});
window.film={width:1920,height:1080,duration:${total}/30,ready:document.fonts.ready,frame:t=>scene.seek(t)};
scene.seek(0)</script>`
 writeFileSync(join(root,'scenes/001.html'),page,{flag:'wx'})
 const spec={width:1920,height:1080,storyboard:{shots:[{shot_id:style,asset_id:null,duration_frames:total}]}}
 writeFileSync(join(root,'film.html'),nativeDraftEntry(spec as Parameters<typeof nativeDraftEntry>[0],[]),{flag:'wx'})
 await new NativeRenderer({upstream_root:vendor}).render({project_root:root,native_entry:'film.html',frame_count:total,out_path:join(stage,'chapter.mp4'),staging_root:stage,upstream_root:vendor,width:1920,height:1080,fps:30,timeout_ms:600000,signal:undefined})
}
main().catch(e=>{console.error(e);process.exitCode=1})
