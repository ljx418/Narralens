from pathlib import Path
import unittest

from playwright.sync_api import sync_playwright


class Commuter(unittest.TestCase):
    def test_seek_returns_same_pixels_and_caption_is_text(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=['--mute-audio'])
            page = browser.new_page(viewport={'width': 1920, 'height': 1080})
            page.set_content('<style>body{margin:0}</style><div></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('commute-scene.js')))
            page.evaluate("""window.scene=mountCommuteScene(document.querySelector('div'),
                ['穿上外套。','工作发来一份急稿。','赶上直达车。<script>'],[4,4,4]);true""")
            def frame(t):
                page.evaluate('t=>scene.seek(t)', t)
                page.evaluate('document.fonts.ready')
                return page.screenshot()
            start = frame(0)
            frame(4)
            self.assertIn("工作发来一份急稿。",page.locator("svg tspan").text_content())
            self.assertEqual(page.locator("svg tspan").evaluate("e=>getComputedStyle(e).fontSize"),"74px")
            self.assertNotEqual(frame(5.8), frame(9.65))
            self.assertIn('<script>', page.locator('svg').first.text_content())
            self.assertEqual(page.locator('svg script').count(), 0)
            self.assertEqual(start, frame(0))
            self.assertEqual(page.locator('[data-weather]').count(),0)
            page.evaluate("""document.querySelector('div').replaceChildren();
                window.scene=mountCommuteScene(document.querySelector('div'),
                ['赶不上车。','等雨小一点。'],[4,4]);true""")
            rain=frame(4.3)
            self.assertEqual(page.locator('[data-weather=rain]').count(),1)
            self.assertNotEqual(rain,frame(5.2))
            self.assertEqual(rain,frame(4.3))
            browser.close()

    def test_hypothetical_deadline_has_a_visible_premise_and_rewinds(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(args=['--mute-audio'])
            page=browser.new_page()
            page.set_content('<main></main>')
            page.add_script_tag(path=str(Path(__file__).with_name('commute-scene.js')))
            page.evaluate("""window.scene=mountCommuteScene(document.querySelector('main'),
              ['五点半穿上外套。','一份稿，半小时。','假设这回只花了十八分钟。'],[4,4,4]);true""")
            def frame(t):
                page.evaluate('t=>scene.seek(t)',t)
                return page.locator('svg').screenshot()
            first=frame(1)
            self.assertNotEqual(first,frame(3))
            frame(8)
            self.assertTrue(page.get_by_text('假设用时',exact=True).is_visible())
            self.assertTrue(page.get_by_text('半小时',exact=True).is_visible())
            frame(11.5)
            self.assertTrue(page.get_by_text('十八分钟',exact=True).is_visible())
            frame(4)
            self.assertFalse(page.get_by_text('假设用时',exact=True).is_visible())
            self.assertEqual(first,frame(1))
            browser.close()

    def test_ride_needs_arrival_and_an_onboard_cue(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(args=['--mute-audio'])
            page=browser.new_page(viewport={'width':960,'height':540})
            page.set_content('<style>body{margin:0}div{transform-origin:top left;transform:scale(.5)}</style><div></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('commute-scene.js')))
            def mount(text):
                page.evaluate("""line=>{
                  const root=document.querySelector('div');root.replaceChildren();
                  window.scene=mountCommuteScene(root,['同事接过去了。',line,'坐到窗边。'],[4,4,4]);
                }""",text)
            def seek(t):
                page.evaluate('t=>scene.seek(t)',t)
                return page.locator('[data-beat]').get_attribute('data-beat')
            mount('五点五十九，到了站台，赶上了。')
            self.assertEqual(seek(6),'platform')
            self.assertIn('17:59',page.locator('svg').text_content())
            frame=page.screenshot()
            self.assertEqual(seek(10),'ride')
            self.assertEqual(seek(2),'handoff')
            self.assertEqual(seek(6),'platform')
            self.assertEqual(frame,page.screenshot())
            mount('到了站台，没赶上。')
            page.evaluate('scene.seek(6)')
            self.assertEqual(page.locator('[data-beat]').count(),0)
            browser.close()
