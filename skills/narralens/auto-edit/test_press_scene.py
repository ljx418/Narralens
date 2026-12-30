"""Seek, arithmetic and visibility checks on the real built-in illustration."""
from pathlib import Path
import unittest
from playwright.sync_api import sync_playwright


class PressScene(unittest.TestCase):
    def test_handoff_and_no_clock_without_grounding(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=['--mute-audio'])
            page = browser.new_page(viewport={'width': 1920, 'height': 1080})
            page.set_content('<style>body{margin:0}</style><div></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('press-scene.js')))
            def mount(hour='五点四十八', time='十二', arrival=None):
                lines = ['我等你交稿。', '还空着。', '原本六点稿子才到。',
                         arrival or f'今天{hour}就到，假设我手上正好没别的活。',
                         f'你的{time}分钟，刚好够我把这一页排完。', '我能收包了。']
                page.evaluate("""lines=>{window.scene=mountPressScene(document.querySelector('div'),
                    lines,lines.map(()=>4))}""", lines)
            def seek(t):
                return page.evaluate('t=>{scene.seek(t);return {...document.querySelector("canvas").dataset}}', t)
            mount()
            self.assertEqual(seek(5)['pose'], 'waiting')
            self.assertEqual(seek(10)['clock'], '18:00')
            self.assertEqual(seek(15)['pose'], 'received')
            self.assertEqual(seek(17)['pose'], 'typesetting')
            shot = page.screenshot()
            self.assertEqual(seek(24),dict(pose='packed',clock='18:00 17:48 18:12 18:00'))
            self.assertNotEqual(shot, page.screenshot())
            seek(17)
            self.assertEqual(shot, page.screenshot())
            mount('五点五十', '十')
            self.assertEqual(seek(22)['clock'], '18:00 17:50 18:10 18:00')
            mount('五点五十', '十一')
            self.assertEqual(seek(22)['clock'], '')
            mount(arrival='还没有收到。')
            self.assertEqual(seek(22),dict(pose='waiting', clock=''))
            browser.close()
