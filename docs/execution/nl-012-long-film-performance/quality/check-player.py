"""Compare the native frame and two local players, using the same browser."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import argparse
import json
import hashlib
from PIL import Image,ImageChops

args=argparse.ArgumentParser()
args.add_argument('folder',type=Path)
args.add_argument('evidence',type=Path)
args.add_argument('--chrome',required=True)
a=args.parse_args()
a.evidence.mkdir(exist_ok=True,parents=True)
results={}
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=a.chrome,args=['--disable-dev-shm-usage','--renderer-process-limit=1'])
    page=browser.new_page(viewport={'width':1040,'height':850})
    for key,name in [('old','初验.html'),('new','单层审片.html'),('raw','六章改色.mp4')]:
        page.goto((a.folder/name).resolve().as_uri(),wait_until='domcontentloaded')
        page.add_style_tag(content='video{position:fixed!important;top:0!important;left:0!important;margin:0!important;border-radius:0!important;width:960px!important;height:540px!important;max-height:none!important;object-fit:contain!important}')
        v=page.locator('video')
        v.evaluate('v=>{v.controls=false;v.pause()}')
        page.wait_for_function('document.querySelector("video").readyState>=2')
        if key=='old':
            page.wait_for_function('document.querySelector("track").readyState===2')
        results[key]={'tracks':v.evaluate('v=>Array.from(v.textTracks,t=>t.mode)'),'frames':[]}
        for frame in [30,16530,34299]:
            v.evaluate('(v,f)=>{v.currentTime=f/30}',frame)
            page.wait_for_function('()=>{const v=document.querySelector("video");return !v.seeking && v.readyState>=2}')
            page.wait_for_timeout(240)
            assert abs(v.evaluate('v=>v.currentTime')-frame/30)<.01
            img=a.evidence/f'{key}-{frame}.png'
            v.screenshot(path=img)
            results[key]['frames'].append([frame,hashlib.sha256(img.read_bytes()).hexdigest()])
        if key=='new':
            assert page.locator('nav button').count()==38
            for frame in page.locator('nav button').evaluate_all('bs=>bs.map(b=>Number(b.dataset.frame))'):
                page.locator(f'nav button[data-frame="{frame}"]').first.evaluate('b=>b.click()')
                page.wait_for_function('()=>!document.querySelector("video").seeking')
                assert abs(v.evaluate('v=>v.currentTime')-frame/30)<.01
            results[key]['navigation']=38
    browser.close()
assert results['new']['tracks']==[]
for frame in [30,16530,34299]:
    images=[Image.open(a.evidence/f'{k}-{frame}.png').convert('RGB') for k in ['new','raw','old']]
    assert images[0].size==(960,540)
    assert ImageChops.difference(*images[:2]).getbbox() is None
    assert ImageChops.difference(images[0],images[2]).getbbox()
(a.evidence/'player.json').write_text(json.dumps(results,indent=2))
