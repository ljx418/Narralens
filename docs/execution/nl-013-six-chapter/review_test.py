"""Local smoke test with a temporary download, no writes to the review bundle."""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

dest = Path(sys.argv[1]).resolve()
with sync_playwright() as runtime:
    browser = runtime.chromium.launch(args=['--disable-gpu','--renderer-process-limit=1'])
    page = browser.new_page()
    page.set_default_timeout(12000)
    errors = []
    page.on('pageerror',lambda e: errors.append(str(e)))
    for name in ['章节核对','六章审片']:
        page.goto((dest/(name+'.html')).as_uri())
        assert page.locator('section').count()==6
        for width in (1440,390):
            page.set_viewport_size({'width':width,'height':900})
            assert page.evaluate('document.documentElement.scrollWidth')<=width
    cut=json.loads((dest/'comparison.json').read_text())
    if cut['digest'].startswith('e9c12fef'):
        assert page.locator('details:has(>summary:text("相对上次试排")) button').count()==16
        assert page.locator('[data-frame]').count()==6+5+14+3+1+16+30+155
    else:
        assert page.locator('[data-frame]').count()==215+int(cut['digest'].startswith('50240f97'))
    ready = page.locator('#cut').is_enabled()
    assert ready==(dest/'六章精修试排.mp4').exists()
    page.wait_for_function('video.readyState>=1')
    page.locator('h2 button').nth(2).click()
    page.wait_for_function('Math.abs(video.currentTime-11884/30)<2')
    page.evaluate('video.pause()')
    page.locator('#mark').evaluate('e=>e.parentElement.open=true')
    for i in range(2 if ready else 1):
        if i:
            page.locator('#base').click()
            page.wait_for_function('video.readyState>=1 && Math.abs(video.currentTime-11884/30)<2')
        page.locator('#mark').click()
        page.locator('textarea').fill('本地测试')
        page.locator('#save').click()
    with page.expect_download() as info:
        page.locator('#export').click()
    data = json.loads(info.value.path().read_text())
    assert data['scope']=='local_review_comments_only'
    assert [n['version'] for n in data['notes']]==(['candidate','original'] if ready else ['original'])
    assert all(n['chapter']==3 and n['shot'].startswith('shot-c03-') and len(n['sha256'])==64 for n in data['notes'])
    checks=[]
    shots=json.loads((dest/'OpenFilm/draft-plan.json').read_text())['storyboard']['shots']
    for version in (['original','candidate'] if ready else ['original']):
        if version=='candidate':
            page.locator('#cut').click()
            page.wait_for_function("video.readyState>=1 && !video.seeking && video.src.includes(encodeURIComponent('六章精修试排'))")
        for frame,chapter in [(30192,5),(31730,5),(31731,6),(39094,6)]:
            page.evaluate('t=>{video.pause();video.currentTime=t}',(frame+0.25)/30)
            page.wait_for_function('!video.seeking && video.readyState>=1')
            page.locator('#mark').click()
            page.locator('textarea').fill('片尾定位')
            page.locator('#save').click()
            end=0
            for shot in shots:
                end+=shot['duration_frames']
                if frame<end:break
            checks.append((version,frame,chapter,shot['shot_id']))
    with page.expect_download() as info:
        page.locator('#export').click()
    notes=json.loads(info.value.path().read_text())['notes'][len(data['notes']):]
    assert [(n['version'],n['frame'],n['chapter'],n['shot']) for n in notes]==checks,notes
    print('tail feedback OK',len(checks))
    assert not errors,errors
    print('review links, viewport, seek and download OK',ready,len(data['notes']))
    browser.close()
