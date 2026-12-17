"""Measure every cue using the pinned OpenFilm box and font declarations in Chromium."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import json,subprocess,sys
root=Path(sys.argv[1])
style=json.loads((root/'source/.film/subtitles.json').read_text())
cues=json.loads((root/'source/draft-plan.json').read_text())['storyboard']['subtitle_cues']
css=json.loads(subprocess.check_output(['node','--input-type=module','-e',"""
import {filmSubtitleCss,filmSubtitleFontSizePx} from './vendor/openfilm/packages/openfilm/studio/server/film-subtitle.mjs';
const s=JSON.parse(process.argv[1]);
console.log(JSON.stringify(filmSubtitleCss(s,{fontSize:filmSubtitleFontSizePx(s,{w:1920,h:1080})+'px'})))
""",json.dumps(style)]))
assert css['text']['fontSize']=='96px'
with sync_playwright() as p:
 b=p.chromium.launch(args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1920,'height':1080})
 page.set_content('<html lang="zh-CN"><body style="margin:0"><div><span></span></div></body></html>')
 result=page.evaluate("""async ([css,cues])=>{
 const box=document.querySelector('div'),text=document.querySelector('span')
 Object.assign(box.style,css.box);Object.assign(text.style,css.text)
 text.textContent='字';await document.fonts.ready
 const one=text.getBoundingClientRect().height
 return cues.map((cue,i)=>{text.textContent=cue.text;const r=text.getBoundingClientRect()
 return {i,lines:Math.round(r.height/one),width:r.width,overflow:text.scrollWidth>box.clientWidth+1}})
 }""",[css,cues])
 b.close()
fail=[x for x in result if x['lines']!=1 or x['overflow']]
(root/'layout.json').write_text(json.dumps(result))
print(len(cues),[(x['i'],cues[x['i']]['text']) for x in fail][:15],len(fail))
assert not fail
