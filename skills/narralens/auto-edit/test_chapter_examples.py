"""Offline preview checks for hypothetical time and separate survey accounts."""
from pathlib import Path
import unittest

from playwright.sync_api import sync_playwright


class ChapterExamples(unittest.TestCase):
    def test_semantic_boundaries_and_rewind(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=['--mute-audio'])
            page = browser.new_page(offline=True)
            page.set_content('<div id="example"></div>')
            for name in ['keys', 'review']:
                page.add_script_tag(path=str(Path(__file__).with_name(name+'-scene.js')))

            def mount(style, lines):
                page.evaluate("""([style, lines]) => {
                    const root = document.querySelector('#example');
                    root.replaceChildren();
                    window.chapter = window['mount'+style+'Scene'](root,lines,lines.map(()=>4));
                }""", [style, lines])

            def seek(t):
                return page.evaluate("""t => {
                    chapter.seek(t);
                    const svg = document.querySelector('svg');
                    return [svg.textContent,svg.getAttribute('data-shot-motif'),svg.innerHTML];
                }""", t)

            story = ['假如穿好外套发稿', '动笔到发出去要半小时', '假设十八分钟就发完',
                     '省了十二分钟', '直达车', '倒两趟车']
            mount('Keys', story)
            self.assertNotIn('18 分钟', seek(7)[0])
            self.assertIn('18 分钟', seek(11)[0])
            frame = seek(15)
            self.assertIn('12 分钟', frame[0])
            self.assertIn('赶得上吗', seek(23)[0])
            self.assertEqual(seek(15), frame)
            story[2] = '今天没赶上'
            mount('Keys', story)
            self.assertNotIn('12 分钟', seek(15)[0])

            accounts = ['营销人员改指令', '检查是否靠谱', '老师看作业', '把规矩写下来',
                        '有人负责看', '受访者没说加班']
            mount('Review', accounts)
            for i, word in enumerate(['修改指令', '待核稿', '课堂笔记', '使用规范', '定规矩', '一定要加班']):
                t = i*4
                frame = seek(t+3)
                self.assertIn(word, frame[0])
                self.assertEqual('testimony', frame[1])
                self.assertNotEqual(frame[2], seek(t+.1)[2])
                self.assertEqual(frame, seek(t+3))
            mount('Review', accounts[:-1])
            self.assertNotEqual('testimony', seek(2)[1])
            browser.close()
