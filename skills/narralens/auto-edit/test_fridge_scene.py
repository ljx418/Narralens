"""No project data or external services. Exercise both preflight and preview."""
from hashlib import sha256
from pathlib import Path
import tempfile
import unittest

from playwright.sync_api import sync_playwright
import studio_director as sd


class Ledger(unittest.TestCase):
    compare=['冰箱上有三张纸。','一份文稿。','一周的回信。','一个月的工时。','不能相减。','同一个人呢？']
    missing=['每月登记。','邮件带回家。','晚上没填进月表。','白天回了。','晚上清闲。','月表一样。']
    full=['假设换一下。','表外的信。','要是一分不少登记。','挪到白天。','工时减少。','只是一种可能。']

    def test_semantics_required(self):
        source='登记范围的假设演示'
        doc=dict(mode='knowledge',brief=source,revision='a',dialog=[],plan=[
            dict(id=f'idea{i}',label=line,start=0,end=4,mute=True,chapter=1,
                 sources=[sha256(source.encode()).hexdigest()],references=['b0'])
            for i,line in enumerate(self.compare)])
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            cmd=dict(text='第1章改用冰箱便条',preview=True)
            sd.propose(root,doc,cmd)
            sd.confirm(root,doc,doc['pending'],'apply')
            sd.check_scene_sources(doc)
            doc['plan'][0]['label']='无关内容'
            with self.assertRaisesRegex(ValueError,'ledger evidence'):
                sd.check_scene_sources(doc)
            doc['brief']='撤回'
            with self.assertRaisesRegex(ValueError,'evidence'):
                sd.check_scene_sources(doc)

    def test_order_and_seek(self):
        with sync_playwright() as pw:
            b=pw.chromium.launch(args=['--mute-audio'])
            page=b.new_page()
            page.set_content('<main></main>')
            page.add_script_tag(path=str(Path(__file__).with_name('fridge-scene.js')))
            for lines,mode in [(self.compare,'compare'),(self.full,'inside'),(self.missing,'outside')]:
                page.evaluate("""lines=>{window.scene=mountFridgeScene(document.querySelector('main'),
                              lines,[4,4,4,4,4,4])}""",lines)
                def frame(t):
                    return page.evaluate("""t=>{scene.seek(t);return document.querySelector('canvas').toDataURL()}""",t)
                original=frame(10)
                self.assertEqual(page.locator('canvas').get_attribute('data-beat'),mode+'-2')
                self.assertNotEqual(original,frame(20))
                self.assertEqual(original,frame(10))
            b.close()
