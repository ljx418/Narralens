"""Public teaching example only. No project files or external calls."""
from hashlib import sha256
from pathlib import Path
import tempfile
import unittest

from playwright.sync_api import sync_playwright
import studio_director as sd


class UnitScene(unittest.TestCase):
    def setUp(self):
        self.lines=['两个十八。','百分之十八，是实验里质量评分的变化。',
                    '十八分钟，是拿半小时，算出来的。',
                    '三十分钟的四成是十二分钟，还剩十八。','换个人呢？','十八分钟不是期限。']
        self.ref='doi:10.1126/science.adh2586，30×0.6=18 为示例。'

    def document(self,ref):
        return dict(mode='knowledge',brief=ref,revision='base',dialog=[],
            plan=[dict(id=f'idea{i}',label=line,start=0,end=5,mute=True,chapter=1,
                sources=[sha256(ref.encode()).hexdigest()],references=['b0'])
                for i,line in enumerate(self.lines)])

    def test_reject_before_preview_and_on_withdrawal(self):
        with tempfile.TemporaryDirectory() as folder:
            def offer(d):
                sd.propose(Path(folder),d,dict(text='第1章改用单位对照',preview=True))
            good=self.document(self.ref)
            offer(good)
            sd.confirm(Path(folder),good,good['pending'],'apply')
            sd.check_scene_sources(good)
            good['brief']='已撤销'
            with self.assertRaisesRegex(ValueError,'evidence'):
                sd.check_scene_sources(good)
            good['brief']=self.ref+' （查新版）'
            for start,end in [(1,3),(4,6)]:
                sd.propose(Path(folder),good,dict(text=f'第{start}至{end}镜引用第1条依据',preview=True))
                sd.confirm(Path(folder),good,good['pending'],'apply')
                if start==1:
                    with self.assertRaisesRegex(ValueError,'evidence'):
                        sd.check_scene_sources(good)
            sd.check_scene_sources(good)
            for source in ['示例 30×0.6=18',self.ref.replace('18','19'),self.ref.replace('示例','规定')]:
                bad=self.document(source)
                with self.assertRaisesRegex(ValueError,'unit evidence'):offer(bad)
                self.assertNotIn('pending',bad)
            self.lines[3]=self.lines[3].replace('十二','十三')
            with self.assertRaisesRegex(ValueError,'unit evidence'):offer(self.document(self.ref))

    def test_other_numbers_and_backward_seek(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(headless=True,args=['--mute-audio'])
            page=browser.new_page()
            page.set_content('<div></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('units-scene.js')))
            lines=[t.replace('十八','20').replace('半小时','40分钟').replace('三十','40')
                   .replace('四成','五成').replace('十二','20') for t in self.lines]
            page.evaluate('a=>window.scene=mountUnitsScene(document.querySelector("div"),a,a.map(()=>4))',lines)
            canvas=page.locator('canvas')
            self.assertEqual(canvas.get_attribute('data-equation'),'40,5,20,20')
            for t,stage in [(14,'subtraction'),(22,'limit'),(5,'experiment'),(0,'question')]:
                page.evaluate('t=>scene.seek(t)',t)
                self.assertEqual(canvas.get_attribute('data-stage'),stage)
            browser.close()
