import {execFileSync} from "node:child_process"
import {assembleNativeSourceRange} from '../../../src/host/render/native-source-range-assembly.js'
import {resolve,dirname,join} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
async function main(){
 const [input,out]=process.argv.slice(2),root=resolve(out,'film'),vendor=resolve('vendor/openfilm')
 const {FILM_SUBTITLE_DEFAULT}=await import(join(vendor,'packages/openfilm/studio/server/film-subtitle.mjs'))
 const {clips,width=1920,height=1080}=JSON.parse(readFileSync(input,'utf8'))
 if(![[1920,1080],[720,1280],[1080,1920]].some(([w,h])=>w===width&&h===height))throw Error("candidate dimensions")
 mkdirSync(out);mkdirSync(join(root,'assets/video'),{recursive:true})
 let n=0;const bindings:any[]=[]
 const shots=clips.map((c:any,i:number)=>{
 const sha=createHash('sha256').update(readFileSync(c.path)).digest('hex')
 if(sha!==c.sha256)throw Error('hash')
 const tree_path='assets/video/'+sha+'.mp4';copyFileSync(c.path,join(root,tree_path))
 bindings.push({kind:'source',sha256:sha,tree_path})
 const id='take-'+i,at=n;n+=c.frames
 return {shot_id:id,preslice_id:null,read:{source_sha256:sha},picture:{id,kind:'video',time:[0,c.frames/30],at_seconds:at/30,volume:1}}
 })
 const fact_json=JSON.stringify({schema:'nl019-local-preview',shots})
 const plan:any={shots,output:{total_frames:n,width,height,fps_num:30,fps_den:1},sound_layers:[],preslices:[],subtitle_cues:[],fact_json,digest:createHash('sha256').update(fact_json).digest('hex')}
 const film=assembleNativeSourceRange({plan,bindings,subtitle_style:{...FILM_SUBTITLE_DEFAULT,on:false}})
 if(!film.ok)throw Error(JSON.stringify(film.rejections))
 for(const f of film.files){const p=join(root,f.relative_path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.text)}
 console.log('render',n,new Date())
 const {ffmpeg}=await import(join(vendor,'packages/openfilm/src/shared.mjs'))
 const {readFilmFile}=await import(join(vendor,'packages/openfilm/src/film-doc.mjs'))
 const parsed=readFilmFile(film.film_text)
 if(!parsed.doc||parsed.problems.length)throw Error('invalid film')
 const list=resolve(out,'takes.ffconcat')
 writeFileSync(list,bindings.map((b,i)=>"file 'film/"+b.tree_path+"'\nduration "+(clips[i].frames/30)+"\n").join(''))
 const silent=clips.every((c:any)=>c.mute && c.silentSource===true && !c.bridge)
 const args=silent?[]:bindings.flatMap(b=>['-threads','1','-i',join(root,b.tree_path)])
 const filter=silent ? `anullsrc=r=48000:cl=stereo,atrim=end_sample=${n*1600},asetpts=PTS-STARTPTS[mix]` : clips.some((c:any)=>c.bridge) ? execFileSync('python3',['-B','-c',
   'from sound_bridge import audio_filter;import sys,json;c=json.load(sys.stdin);print(audio_filter(c,{i:x["bridge"] for i,x in enumerate(c,1) if x.get("bridge")}))'],
   {cwd:resolve('skills/narralens/auto-edit'), input:JSON.stringify(clips),encoding:'utf8'}).trim() : clips.map((c,i)=>'['+(i+1)+':a]apad,atrim=end_sample='+c.frames*1600+',asetpts=PTS-STARTPTS[a'+i+']').join(';')+';'+clips.map((_,i)=>'[a'+i+']').join('')+'concat=n='+clips.length+':v=0:a=1[mix]'
 await ffmpeg(['-filter_complex_threads','1','-f','concat','-safe','1','-i',list,...args,'-filter_complex',filter,'-map','0:v:0','-map','[mix]','-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart',resolve(out,'export.mp4')],{timeoutMs:180000}).done
 writeFileSync(resolve(out,'preview.json'),JSON.stringify({mode:'OpenFilm shared.ffmpeg local hard cuts',frames:n}))
 console.log('done',new Date())
}
main().catch(e=>{console.error(e);process.exitCode=1})
