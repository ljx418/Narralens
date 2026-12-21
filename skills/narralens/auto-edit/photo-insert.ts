// Isolated local test using a five-second excerpt of the existing food proxy.
import {NativeRenderer} from '../../../src/host/render/native-renderer.js'
import {resolve,join} from 'node:path'
import {readFileSync,writeFileSync,copyFileSync,mkdirSync} from 'node:fs'

async function main(){
  const vendor=resolve('vendor/openfilm'),base=resolve('var/main-transfer/NL-022')
  const [name='photo-test',pip='food-0',full='food-5']=process.argv.slice(2)
  if(!/^photo-[a-z0-9-]+$/.test(name)) throw Error('invalid candidate')
  const stage=join(base,name),root=join(stage,'film')
  const selection=JSON.parse(readFileSync(join(base,'selection.json'),'utf8'))
  const source=selection['food-9']
  if(source?.status!=='keep'||source.start>82.8||source.end<87.8) throw Error('base excerpt unavailable')
  for(const ref of [pip,full]){
    if(!/^food-\d+$/.test(ref)||selection[ref]?.status!=='keep'||!selection[ref].image) throw Error('photo unavailable')
  }
  const {readFilmFile}=await import(join(vendor,'packages/openfilm/src/film-doc.mjs'))
  mkdirSync(stage)
  mkdirSync(join(root,'assets'),{recursive:true})
  for(const ref of [pip,full])copyFileSync(join(base,ref+'.jpg'),join(root,'assets',ref+'.jpg'))
  copyFileSync(join(base,'../NL-019/food-director/11.mp4'),join(root,'assets/video.mp4'))
  const text=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=960, height=540"></head><body>
<section><img id="pip" src="assets/${pip}.jpg#t=0,2" at="0.3" style="left:600px;top:36px;width:320px;height:180px;object-fit:contain"></section>
<section><img id="full" src="assets/${full}.jpg#t=0,2" at="2.5" style="left:0px;top:0px;width:960px;height:540px;object-fit:contain;background:#161616"></section>
<section><video id="base" src="assets/video.mp4#t=0,5" at="0" style="width:960px"></video></section>
</body></html>`
  const result=readFilmFile(text)
  if(!result.doc||result.problems.length)throw Error(JSON.stringify(result.problems))
  writeFileSync(join(root,'film.html'),text)
  await new NativeRenderer({upstream_root:vendor}).render({project_root:root,native_entry:'film.html',frame_count:150,out_path:join(stage,'export.mp4'),staging_root:stage,upstream_root:vendor,width:960,height:540,fps:30,timeout_ms:150000,signal:undefined})
}
main().catch(e=>{console.error(e);process.exitCode=1})
