"""Exercise the same offline scene and selection as the desktop editor."""
import tempfile
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright
import recipe_session
import studio_director as director


class Keys(unittest.TestCase):
    def test_local_scene(self):
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder)
            d=dict(id='local',mode='knowledge',plan=[dict(label='钥匙',start=0,end=5,mute=True)],
                   revision='initial',dialog=[])
            director.propose(p,d,dict(text='第1章改用剪纸夜班',preview=True))
            self.assertFalse(recipe_session.adopted(d))
            director.confirm(p,d,d['pending'],'apply')
            self.assertEqual(d['plan'][0]['scene'],'keys')
            self.assertEqual(recipe_session.adopted(d)[0]['method'],'keys')
            director.change(d,'undo')
            self.assertFalse(recipe_session.adopted(d))

    def test_seek_and_bounds(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(args=['--no-sandbox'])
            page=browser.new_page(offline=True,viewport={'width':1920,'height':1080})
            page.set_content('<style>body{margin:0}</style><div id="art"></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('keys-scene.js')))
            page.evaluate("""()=>{window.scene=mountKeysScene(document.getElementById('art'),
                ['钥匙又响了一声。','任务省了四成时间。','<script>不是代码</script>','你省下的时间呢？'],[3,4,4,5])}""")
            def frame(t):
                return page.evaluate("""t=>{scene.seek(t);const root=document.getElementById('art');
                    const caption=root.querySelector('svg').lastChild;
                    return [caption.textContent,caption.getBoundingClientRect().right,root.innerHTML]}""",t)
            first=frame(1)
            self.assertNotEqual(first,frame(2))
            self.assertIn('−40%',frame(3)[2])
            self.assertNotIn('−40%',frame(8)[2])
            self.assertEqual(frame(8)[0],'<script>不是代码</script>')
            self.assertFalse(page.locator('#art script').count())
            self.assertLess(frame(16)[1],1920)
            self.assertEqual(frame(1),first)
            browser.close()

    def test_context_cannot_leak_experiment(self):
        import hashlib
        source='2023 年职业写作，少四成。https://news.mit.edu/2023/study-finds-chatgpt-boosts-worker-productivity-writing-0714'
        shot=dict(scene='keys',label='平均省了四成时间',references=['b0'],
                  sources=[hashlib.sha256(source.encode()).hexdigest()])
        director.check_scene_sources(dict(brief=source,plan=[shot]))
        for text in ['无关数据',source+'0','']:
            with self.assertRaises(ValueError):
                director.check_scene_sources(dict(brief=text,plan=[shot]))
        with self.assertRaises(ValueError):
            director.check_scene_sources(dict(brief=source,plan=[dict(shot,label='增加四成')]))

    def test_duration_reveal_depends_on_chapter(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(args=['--no-sandbox'])
            page=browser.new_page(offline=True,viewport={'width':1920,'height':1080})
            page.set_content('<div id="art"></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('keys-scene.js')))
            def sample(lines,t):
                return page.evaluate("""([lines,t])=>{
                    mountKeysScene(document.getElementById('art'),lines,lines.map(()=>4)).seek(t)
                    return document.getElementById('art').textContent
                }""",[lines,t])
            review=['第一版无聊，第二版夸张，第三版有点失实。']
            first=sample(review,0.8)
            self.assertIn('无聊',first.split(review[0])[0])
            self.assertNotIn('夸张',first.split(review[0])[0])
            final=sample(review,3.8).split(review[0])[0]
            self.assertLess(final.index('无聊'),final.index('夸张'))
            self.assertLess(final.index('夸张'),final.index('失实'))
            lines=['假设以前，改一篇得半小时','现在只要二十分钟，却一口气来了三篇','忙了多久？','整整一小时。可他回家坐过了站']
            self.assertNotIn('60 分钟',sample(lines,9))
            self.assertNotIn('60 分钟',sample(lines,11))
            self.assertIn('共 60 分钟',sample(lines,14))
            self.assertIn('合计 60 分钟',sample(lines[:3],11))
            self.assertEqual(sample(lines,11).count('20 分钟'),3)
            self.assertNotIn('60 分钟',sample(['忙了多久？'],3))
            self.assertNotIn('60 分钟',sample(['整整一小时。可他回家坐过了站'],3))
            browser.close()
