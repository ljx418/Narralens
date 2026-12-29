"""Exercise a late work list or selection response after an edit in the real UI."""
import json
import unittest
from playwright.sync_api import sync_playwright
from test_observation_ui import make_state, STUDIO_HTML, DIR_JS, STUB_ALBUM_HTML


class SnapshotOrder(unittest.TestCase):
    def test_pending_survives_late_read(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(args=['--no-sandbox'])
            for width,late in [(1440,'pick'),(390,'state')]:
                with self.subTest(width=width,late=late):
                    page=browser.new_page(viewport={'width':width,'height':900})
                    state=make_state()
                    held=[]
                    def serve(route):
                        url=route.request.url
                        if url.endswith('/studio.html'):
                            return route.fulfill(content_type='text/html; charset=utf-8',body=STUDIO_HTML)
                        if url.endswith('/director-ui.js'):
                            return route.fulfill(content_type='application/javascript',body=DIR_JS)
                        if '/album/' in url:
                            return route.fulfill(content_type='text/html',body=STUB_ALBUM_HTML)
                        if url.endswith('/state'):
                            return route.fulfill(json=state)
                        if url.endswith('/pick'):
                            return route.fulfill(json={'project':state['projects'][0]})
                        if url.endswith('/desk/chat'):
                            edited={**state['projects'][0],'pending':{'token':'new-token','changes':['第1镜剪短一秒']}}
                            return route.fulfill(json={'project':edited})
                        route.fulfill(json={'active':False})
                    page.route('http://127.0.0.1:18996/**',serve)
                    page.goto('http://127.0.0.1:18996/studio.html',wait_until='networkidle')
                    page.route('**/'+late,lambda route:held.append(route),times=1)
                    page.click('#continueCard')
                    if late=='state':
                        page.evaluate('()=>{window.dirHost.refresh()}')
                    page.wait_for_timeout(150)
                    self.assertEqual(len(held),1)
                    page.evaluate("()=>window.dirHost.request('chat',{text:'剪短一秒'})")
                    selector='#nl-dir .nl-pending:not(.nl-hide)'
                    self.assertEqual(page.locator(selector).count(),1)
                    held[0].fulfill(json=state if late=='state' else {'project':state['projects'][0]})
                    page.wait_for_timeout(200)
                    self.assertEqual(page.locator(selector).count(),1)
                    page.close()
            browser.close()
