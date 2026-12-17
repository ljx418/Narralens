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
    assert page.locator('[data-frame]').count()==215+int(json.loads((dest/'comparison.json').read_text())['digest'].startswith('50240f97'))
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
    assert not errors,errors
    print('review links, viewport, seek and download OK',ready,len(data['notes']))
    browser.close()
