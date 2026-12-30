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
