from pathlib import Path
import json,sys
from playwright.sync_api import sync_playwright
out=Path(sys.argv[1])
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=sys.argv[2],args=['--disable-dev-shm-usage','--renderer-process-limit=1'])
 page=b.new_page(viewport={'width':1460,'height':940})
 page.set_default_timeout(12000)
 for filename,selector,count in [('集中审片.html','[data-f]',26),('单层审片.html','nav button',38)]:
    page.goto((out/filename).as_uri())
    page.wait_for_function('Array.from(document.querySelectorAll("video")).every(v=>v.readyState>=1 && !v.textTracks.length && v.videoWidth===1920)')
    marks=page.locator(selector)
    assert marks.count()==count
    for n in range(count):
        t=marks.nth(n).evaluate('b=>{b.click();return Number(b.dataset.frame||b.dataset.f)/30}')
        page.wait_for_function('t=>Array.from(document.querySelectorAll("video")).every(v=>!v.seeking && Math.abs(v.currentTime-t)<.02)',arg=t)
    if count==26:
        marks.first.evaluate('b=>b.click()')
        page.click('#both')
        page.wait_for_function('Array.from(document.querySelectorAll("video")).every(v=>!v.paused && v.currentTime>34)')
        page.click('#both')
        page.fill('textarea','TEST')
        with page.expect_download() as download:page.click('#save')
        assert json.load(open(download.value.path()))['feedback']=='TEST'
    print(filename,count,'PASS')
 b.close()
