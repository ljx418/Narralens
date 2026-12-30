"""Exercise the same offline scene and selection as the desktop editor."""
import tempfile
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright
import recipe_session
import studio_director as director


class Keys(unittest.TestCase):
    def test_proof_sequence_rewinds_and_stops_before_save(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=['--mute-audio'])
            page = browser.new_page(offline=True)
            page.set_content('<div id="art"></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('keys-scene.js')))
            page.evaluate("""() => {
              window.seq = mountKeysScene(document.querySelector('#art'),
                ['只改错字','放大原句','圈出拿不准的字','改成至，先别保存','改成至，保存',
                 '秒表停了，你下班了吗？'], Array(6).fill(4));
            }""")
            def seek(t):
                return page.evaluate("""t => {
                  window.seq.seek(t);
                  return document.querySelector('#art svg').innerHTML;
                }""", t)
            self.assertNotIn('截至目前', seek(3))
            self.assertIn('>止<', seek(7))
            arc = seek(9.5)
            self.assertIn('<ellipse', arc)
            self.assertNotEqual(arc, seek(10.2))
            self.assertNotIn('截至目前', seek(15.9))
            self.assertIn('截止目前', seek(16.1))
            self.assertIn('截至目前', seek(19.5))
            self.assertEqual(arc, seek(9.5))
            self.assertNotEqual(seek(21.5), seek(22.8))
            self.assertEqual(seek(23.3), seek(23.9))
            browser.close()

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
            browser=pw.chromium.launch(args=['--no-sandbox','--mute-audio'])
            page=browser.new_page(offline=True,viewport={'width':1920,'height':1080})
            page.set_content('<style>body{margin:0}</style><div id="art"></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('keys-scene.js')))
            page.evaluate("""()=>{window.scene=mountKeysScene(document.getElementById('art'),
                ['麻省理工的研究人员请人做了几项职业写作任务。','平均省了四成时间。','<script>不是代码</script>','你省下的时间呢？'],[3,4,4,5])}""")
            def frame(t):
                return page.evaluate("""t=>{scene.seek(t);const root=document.getElementById('art');
                    const caption=root.querySelector('svg').lastChild;
                    return [caption.textContent,caption.getBoundingClientRect().right,root.innerHTML]}""",t)
            def figure(t):
                return page.evaluate("""t=>{scene.seek(t);
                    const node=[...document.querySelectorAll('#art text')].find(n=>n.textContent==='−40%');
                    return node?Number(node.getAttribute('opacity')||1):null}""",t)
            first=frame(1)
            self.assertNotEqual(first,frame(2))
            # The study result needs its neighbouring study line, never a bare number.
            self.assertIn('−40%',frame(3)[2])
            self.assertIn('MIT News',frame(3)[2])
            # The figure stays hidden until the tape reaches six tenths, then holds to the end.
            self.assertEqual(figure(3),0)
            self.assertEqual(figure(4.2),0)
            self.assertEqual(figure(5),1)
            self.assertEqual(figure(6.9),1)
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
            browser=pw.chromium.launch(args=['--no-sandbox','--mute-audio'])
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
            page.evaluate('lines=>{window.ruler=mountKeysScene(document.querySelector("#art"),lines,[4,4,4,4])}',lines)
            def ruler(t):
                return page.evaluate('''t=>{
                    ruler.seek(t);
                    const root=document.querySelector('#art');
                    return [...root.querySelectorAll('line,rect,circle,text')].map(x=>x.outerHTML)
                }''',t)
            for t in [1,5.6,8.9]:
                early=ruler(t)
                self.assertNotEqual(early,ruler(t+.65))
                self.assertEqual(early,ruler(t))
            self.assertEqual(ruler(3.4),ruler(3.9))
            self.assertNotIn('60 分钟',sample(lines,9))
            self.assertNotIn('60 分钟',sample(lines,11))
            self.assertIn('共 60 分钟',sample(lines,14))
            self.assertIn('合计 60 分钟',sample(lines[:3],11))
            self.assertEqual(sample(lines,11).count('20 分钟'),3)
            self.assertNotIn('60 分钟',sample(['忙了多久？'],3))
            self.assertNotIn('60 分钟',sample(['整整一小时。可他回家坐过了站'],3))
            browser.close()

    def test_study_result_needs_study_context(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(args=['--no-sandbox','--mute-audio'])
            page=browser.new_page(offline=True,viewport={'width':1920,'height':1080})
            page.set_content('<div id="art"></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('keys-scene.js')))
            def art(lines,t):
                return page.evaluate("""([lines,t])=>{
                    mountKeysScene(document.getElementById('art'),lines,lines.map(()=>4)).seek(t)
                    return document.getElementById('art').textContent
                }""",[lines,t])
            study=['麻省理工的研究人员请人做了几项职业写作任务。','用上人工智能，做这些任务平均省了四成时间。']
            got=art(study,5)
            self.assertIn('−40%',got)
            self.assertIn('MIT News',got)
            self.assertIn('职业写作实验',got)
            # A lone desk, experiment, stopwatch or percentage must never claim the study.
            for lone in (['任务省了四成时间。'],['这只是一次实验。'],['稿子摊在桌上。'],
                         ['先看这只秒表。它只管计一段时间。']):
                text=art(lone,1)
                self.assertNotIn('−40%',text)
                self.assertNotIn('MIT News',text)
                self.assertNotIn('职业写作任务',text)
            # Further than the study passage, the same words stay unclaimed.
            far=['麻省理工的研究人员请人做了几项职业写作任务。','稿子一交，秒表就停了。你下班了吗？',
                 '钥匙又响了一声。','任务省了四成时间。']
            self.assertNotIn('−40%',art(far,13))
            self.assertNotIn('MIT News',art(far,13))
            self.assertIn('MIT News',art(study[:1],2))
            # A neighbouring study line is not enough: only a positive average saving counts.
            for bad in (['职业写作任务并没有平均省了四成时间。'],['职业写作实验里，任务量增加四成。'],['职业写作任务平均多花四成时间。']):
                self.assertNotIn('−40%',art(bad,1))
            self.assertIn('−40%',art(['工作中常见的写作任务平均用时减少了四成。'],2))
            # 麻省理工 alone no longer anchors the study series.
            self.assertNotIn('MIT News',art(['麻省理工的研究人员做了研究。','平均省了四成时间。'],5))
            # MAIN 抽帧：0.72 秒纸条尚未缩到六成，数字必须尚未出现，末态充分停留。
            def figure(dur,t):
                return page.evaluate("""([lines,dur,t])=>{
                    mountKeysScene(document.getElementById('art'),lines,lines.map(()=>dur)).seek(t)
                    const node=[...document.querySelectorAll('#art text')].find(n=>n.textContent==='−40%');
                    return node?Number(node.getAttribute('opacity')||1):null}""",[study,dur,t])
            self.assertEqual(figure(2,2.72),0)
            self.assertEqual(figure(2,3.0),1)
            self.assertEqual(figure(2,3.9),1)
            browser.close()

    def test_new_script_routing(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(args=['--no-sandbox','--mute-audio'])
            page=browser.new_page(offline=True,viewport={'width':1920,'height':1080})
            page.set_content('<div id="art"></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('keys-scene.js')))
            def art(lines,t):
                return page.evaluate("""([lines,t])=>{
                    mountKeysScene(document.getElementById('art'),lines,lines.map(()=>4)).seek(t)
                    return document.getElementById('art').textContent
                }""",[lines,t])
            self.assertIn('交出去',art(['有些活儿交给 AI，真的挺痛快。'],2))
            self.assertNotIn('交出去',art(['有些活儿交给 AI，并不痛快。'],2))
            review=['第一版太闷，第二版太夸张，第三版又有点失实。']
            first=art(review,0.8).split(review[0])[0]
            self.assertIn('太闷',first)
            self.assertNotIn('夸张',first)
            final=art(review,3.8).split(review[0])[0]
            self.assertLess(final.index('太闷'),final.index('夸张'))
            self.assertLess(final.index('夸张'),final.index('失实'))

            dull=['第一版太闷。']
            self.assertIn('太闷',art(dull,2).split(dull[0])[0])

            self.assertEqual(art(['再让它想九个，成本也不高。'],3).count('稿 '),9)
            self.assertNotIn('截止目前',art(['把日期圈出来，几秒钟的事。'],1))

            boundary=['你想过吗？一件事，做到哪儿算完？',
                      '校对错字，能对着原稿、照着规则一条条查。',
                      '可要是让你把标题再改好一点呢？',
                      '得好到什么程度才算好？',
                      '要是不知道改到哪儿算完，电脑都关了，还惦记着下一版。']
            self.assertIn('终点 ？',art(boundary,1))
            self.assertIn('可停手',art(boundary,5))
            self.assertIn('无止境润色',art(boundary,9))
            self.assertIn('达标 ？',art(boundary,13))
            self.assertIn('下一版 ？',art(boundary,19.5))
            self.assertNotIn('终点 ？',art(boundary,19.5))

            # 你猜不出 不是标题挑选；你猜哪一句 仍是单稿。
            self.assertNotIn('稿 1',art(['光看一个人接了多少活儿，你猜不出他累不累。'],2))
            self.assertIn('稿 1',art(['你猜哪一句更好？'],2))

            self.assertNotIn('再想想？',art(['你推开门，外面还有光。'],1))
            self.assertNotIn('再想想？',art(['那封邮件，早就发出去了。你呢，走出那扇门了吗？'],1))
            browser.close()

    def test_experiment_chart_small_screen_legibility_and_timing(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(args=['--no-sandbox','--mute-audio'])
            page=browser.new_page(offline=True,viewport={'width':1920,'height':1080})
            page.set_content('<style>body{margin:0;overflow:hidden}</style><div id="art"></div>')
            page.add_script_tag(path=str(Path(__file__).with_name('keys-scene.js')))
            study=['麻省理工的研究人员，找人做了几项职业写作任务。',
                   '能用上人工智能的那组，平均省了四成时间。']
            page.evaluate("""lines => {
                window.scene = mountKeysScene(document.getElementById('art'), lines, [3, 4]);
            }""", study)
            # Early frame: figure still hidden before tape reaches six tenths
            op_early = page.evaluate("""() => {
                window.scene.seek(4.0);
                const n = [...document.querySelectorAll('#art text')].find(x => x.textContent === '−40%');
                return n ? Number(n.getAttribute('opacity')) : null;
            }""")
            self.assertEqual(op_early, 0)
            # Settled frame: source, row labels, baseline all >= 56px, −40% emphasized and within art bounds
            info = page.evaluate("""() => {
                window.scene.seek(6.2);
                const texts = [...document.querySelectorAll('#art text')].map(n => ({
                    text: n.textContent,
                    size: Number(n.getAttribute('font-size') || 0),
                    op: Number(n.getAttribute('opacity') ?? 1),
                    layer: n.getAttribute('data-layer') || n.parentElement.getAttribute('data-layer') || '',
                    rect: (() => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })(),
                }));
                return texts;
            }""")
            by_key = {}
            for item in info:
                if item['layer'] == 'caption':
                    continue
                for key in ('MIT News', '对照组', '工具组', '以对照组为基准', '−40%'):
                    if key in item['text']:
                        by_key[key] = item
            for key in ('MIT News', '对照组', '工具组', '以对照组为基准'):
                self.assertIn(key, by_key, f'missing label {key}')
                self.assertGreaterEqual(by_key[key]['size'], 56, f'{key} font-size < 56: {by_key[key]}')
                self.assertGreaterEqual(by_key[key]['rect'][0], 0)
                self.assertLessEqual(by_key[key]['rect'][2], 1920)
                self.assertLessEqual(by_key[key]['rect'][3], 852)
            self.assertEqual(by_key['−40%']['op'], 1)
            self.assertGreaterEqual(by_key['−40%']['size'], 84)
            browser.close()


if __name__ == '__main__':
    unittest.main(verbosity=2)
