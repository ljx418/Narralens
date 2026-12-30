from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import studio_director as sd
import recipe_session as recipes


class Chapters(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.doc=dict(mode='knowledge',brief='一条证据',plan=[],revision='',dialog=[
            dict(requestId='first',engine=dict(provider='codex'),answer='起\n承\n转\n合'),
            dict(requestId='second',engine=dict(provider='minimax'),answer='举例\n质疑\n解释\n余味')])

    def edit(self,text):
        sd.propose(self.root,self.doc,dict(text=text,preview=True))
        sd.confirm(self.root,self.doc,self.doc['pending'],'apply')

    def test_discussion_preserves_current_cut(self):
        self.edit('采用R1为分镜')
        import copy
        for text in ('比较两种开场', '只讨论开场', '先别改分镜，给两种开场', '第1句改成疑问句怎么样？'):
            for preview in (True,False):
                with self.subTest(text=text,preview=preview):
                    doc=copy.deepcopy(self.doc)
                    with patch.object(sd,'ask',return_value=dict(answer='观点甲\n观点乙',model='test')):
                        sd.propose(self.root,doc,dict(text=text,preview=preview))
                    self.assertEqual(doc.pop('dialog')[-1]['answer'],'观点甲\n观点乙')
                    self.assertEqual(doc,{k:v for k,v in self.doc.items() if k!='dialog'})

    def test_draft_requires_confirmation_even_without_preview_flag(self):
        self.edit('采用R1为分镜')
        revision=self.doc['revision']
        with patch.object(sd,'ask',return_value=dict(answer='新开场\n新落点',model='test')):
            sd.propose(self.root,self.doc,dict(text='重写大纲'))
        self.assertEqual(self.doc['revision'],revision)
        self.assertEqual(self.doc['pending']['plan'][0]['label'],'新开场')

    def test_broken_bindings_are_stale(self):
        self.doc['plan']=[dict(sources=['missing']),dict(references=['b9'],sources=[None]),
                          dict(references=['b0'],sources=[]),dict(sources=None,references=[{}])]
        self.assertEqual(sd.stale_shots(self.doc),[1,2,3,4])

    def test_withdrawal_rejects_public_readoption(self):
        self.doc['dialog'][0]['contextDigest']=sd.evidence(self.doc)
        self.doc['brief']='撤回'
        with self.assertRaisesRegex(ValueError,'evidence'):self.edit('采用R1为分镜')
        self.assertEqual(self.doc['plan'],[])

    def test_cache_write_failure_leaves_no_reusable_bytes(self):
        import illustrated_chapter as ic
        src=self.root/'input'
        src.write_bytes(b'test')
        dest=self.root/'cache.mp4'
        with self.assertRaisesRegex(ValueError,'incomplete'):ic.store_chapter(dest,src,'bad')
        self.assertFalse(dest.exists())
        ic.store_chapter(dest,src,sd.fc.sha(src))
        self.assertEqual(sd.fc.read(dest.with_suffix('.json'))['sha'],sd.fc.sha(dest))

    def test_drawing_carries_only_known_instruction(self):
        self.edit('采用R1为分镜')
        self.doc.update(id='test',recipeBook=dict(project='test',recipes={'r1':dict(
            id='r1',scope='work',status='active',method='history',version=recipes.drawing_version('history'),purpose='PRIVATE')}))
        def send(text):
            return sd.propose(self.root,self.doc,dict(text=text,preview=True))
        msg=send('取出画法 r1')['message']
        self.assertNotIn('PRIVATE',msg)
        self.assertIn('第1章改用历史图解',msg)
        self.assertFalse(self.doc.get('pending'))
        self.edit('第1章试用配方 r1')
        self.assertTrue(all(r['scene']=='history' for r in self.doc['plan']))
        self.assertEqual(self.doc['dialog'][-1]['user'],'第1章试用配方 r1')
        sd.change(self.doc,'undo')
        book=self.doc['recipeBook']
        for owner,status,method in [('other','active','history'),('test','disabled','history'),
                                    ('test','active','voice'),('test','active','../path')]:
            book['project']=owner
            book['recipes']['r1'].update(status=status,method=method)
            self.assertIn('需要本作品',send('第1章试用配方 r1')['message'])
            self.assertFalse(self.doc.get('pending'))

    def test_commentary_not_history(self):
        self.edit('采用R1为分镜')
        self.edit('追加R2为下一章')
        self.edit('第1章改用历史图解')
        original=self.doc['plan'].copy()
        self.edit('第2章改用评论插画')
        self.assertEqual(original[:4],self.doc['plan'][:4])
        self.assertTrue(all(row['scene']=='review' for row in self.doc['plan'][4:]))
        sd.change(self.doc,'undo')
        self.assertEqual(self.doc['plan'],original)

    def test_dispatch_is_an_independent_revision(self):
        self.edit('采用R1为分镜')
        self.edit('第1章改用历史图解')
        previous=self.doc['plan']
        self.edit('第1章改用飞书问路')
        self.assertTrue(all(r['scene']=='dispatch' and r['sceneVersion']==sd.fc.sha(
            sd.HERE/'dispatch-scene.js') for r in self.doc['plan']))
        sd.change(self.doc,'undo')
        self.assertEqual(self.doc['plan'],previous)

    def test_bamboo_preserves_other_chapters_and_undo(self):
        self.edit('采用R1为分镜')
        count=len(self.doc['plan'])
        self.edit('追加R2为下一章')
        previous=self.doc['plan']
        self.edit('第2章改用井底木简')
        self.assertEqual(previous[:count],self.doc['plan'][:count])
        revision=sd.fc.sha(sd.HERE/'bamboo-scene.js')
        self.assertEqual({(r.get('scene'),r.get('sceneVersion')) for r in
                          self.doc['plan'][count:]},{('bamboo',revision)})
        sd.change(self.doc,'undo')
        self.assertEqual(previous,self.doc['plan'])

    def test_stopwatch_preserves_other_chapters_and_undo(self):
        self.edit('采用R1为分镜')
        count=len(self.doc['plan'])
        self.edit('追加R2为下一章')
        previous=self.doc['plan']
        self.edit('第2章改用双表计时')
        self.assertEqual(previous[:count],self.doc['plan'][:count])
        revision=sd.fc.sha(sd.HERE/'stopwatch-scene.js')
        self.assertEqual({(r.get('scene'),r.get('sceneVersion')) for r in
                          self.doc['plan'][count:]},{('stopwatch',revision)})
        sd.change(self.doc,'undo')
        self.assertEqual(previous,self.doc['plan'])

    def test_parcel_scoped_change_and_redo(self):
        self.edit('采用R1为分镜')
        self.edit('追加R2为下一章')
        prior=self.doc['plan']
        self.edit('第2章改用包裹追踪')
        changed=self.doc['plan']
        self.assertEqual(prior[:4],changed[:4])
        digest=sd.fc.sha(sd.HERE/'parcel-scene.js')
        self.assertTrue(all(r['chapter']==2 and r['scene']=='parcel' and
                            r['sceneVersion']==digest for r in changed[4:]))
        sd.change(self.doc,'undo')
        self.assertEqual(self.doc['plan'],prior)
        sd.change(self.doc,'redo')
        self.assertEqual(self.doc['plan'],changed)

    def test_refresh_outdated_drawing_keeps_other_shots(self):
        self.edit('采用R1为分镜')
        self.edit('追加R2为下一章')
        self.edit('第2章改用包裹追踪')
        original=self.doc['plan']
        old='a'*64
        for r in original[4:]:r['sceneVersion']=old
        self.edit('更新过期图解')
        self.assertEqual(original[:4],self.doc['plan'][:4])
        for r,prior in zip(self.doc['plan'][4:],original[4:],strict=True):
            self.assertNotEqual(r['sceneVersion'],old)
            self.assertEqual(dict(r,sceneVersion=old),prior)
        sd.change(self.doc,'undo')
        self.assertEqual(original,self.doc['plan'])

    def test_append_author_draft_locally(self):
        self.edit('采用R1为分镜')
        before=self.doc['plan']
        with patch.object(sd,'ask',side_effect=AssertionError):
            self.edit('追加我的旁白：\n再等一等。\n客户知道了吗？')
        self.assertEqual(self.doc['plan'][:4],before)
        self.assertEqual(self.doc['plan'][-1]['chapter'],2)
        self.assertEqual(self.doc['plan'][-1]['references'],[])
        self.assertTrue(self.doc['plan'][-1]['origin'].startswith('author-R'))
        sd.change(self.doc,'undo')
        self.assertEqual(self.doc['plan'],before)
        with self.assertRaises(ValueError):
            self.edit('追加我的旁白：\n孤句')

    def test_incomplete_append_cannot_load_model(self):
        with patch.object(sd,'ask',side_effect=AssertionError):
            result=sd.propose(self.root,self.doc,dict(text='追加R13为下一章abc',preview=True))
        self.assertIn('没有调用模型',result['message'])
        self.assertNotIn('pending',self.doc)

    def test_history_restore(self):
        self.edit('采用R1为分镜')
        self.edit('追加R2为下一章')
        before=self.doc['plan'].copy()
        self.edit('第2章改用历史图解')
        self.assertEqual(self.doc['plan'][:4],before[:4])
        for old,new in zip(before[4:],self.doc['plan'][4:]):
            self.assertEqual(new['scene'],'history')
            self.assertEqual(len(new['sceneVersion']),64)
            self.assertEqual(old['label'],new['label'])
        sd.change(self.doc,'undo')
        self.assertEqual(self.doc['plan'],before)

    def test_single_insert_requires_real_context_and_keeps_speech(self):
        self.edit('采用R1为分镜')
        before=self.doc['plan']
        turn=dict(engine=dict(model='test',source='model'),answer='假设手在门把上停住。',contextDigest=sd.evidence(self.doc))
        self.doc['dialog'].append(turn)
        text=f"第2镜借用R{len(self.doc['dialog'])}的松手回桌，声音不变"
        saved=self.doc['brief']
        self.doc['brief']='已经修改'
        with self.assertRaisesRegex(ValueError,'evidence'):self.edit(text)
        self.doc['brief']=saved
        turn['engine']['grounding']=dict(fallback=True)
        with self.assertRaisesRegex(ValueError,'evidence'):self.edit(text)
        del turn['engine']['grounding']
        with self.assertRaisesRegex(ValueError,'stale'):
            sd.propose(self.root,self.doc,dict(text=text,baseRevision='stale'))
        sd.propose(self.root,self.doc,dict(text=text))
        self.assertEqual(before,self.doc['plan'])
        self.assertEqual(len(self.doc['pending']['changes']),1)
        sd.confirm(self.root,self.doc,self.doc['pending'],'apply')
        after=self.doc['plan']
        self.assertEqual([i for i,pair in enumerate(zip(before,after)) if pair[0]!=pair[1]],[1])
        self.assertEqual(after[1]['artCue'],'松手回桌')
        self.assertLessEqual(before[1].items(),after[1].items())
        sd.change(self.doc,'undo')
        self.assertEqual(self.doc['plan'],before)
        sd.change(self.doc,'redo')
        self.assertEqual(self.doc['plan'],after)
        self.edit('第1章改用动态邮件')
        self.assertTrue(all('artCue' not in r and 'artTurn' not in r for r in self.doc['plan']))
        self.assertIn('连续动效',sd.propose(self.root,self.doc,dict(text=text))['message'])

    def test_motion_scope(self):
        self.edit('采用R1为分镜')
        self.edit('追加R2为下一章')
        original=self.doc['plan'].copy()
        self.edit('第2章改用动态邮件')
        self.assertEqual(self.doc['plan'][:4],original[:4])
        self.assertTrue(all(s['scene']=='mail' for s in self.doc['plan'][4:]))
        sd.change(self.doc,'undo')
        self.assertEqual(self.doc['plan'],original)
        sd.change(self.doc,'redo')
        self.assertEqual(sd.propose(self.root,self.doc,dict(text='第2章更新图解',preview=True))['message'],'分镜未改变')
        self.assertNotIn('pending',self.doc)
        for shot in self.doc['plan'][4:]:shot.pop('sceneVersion')
        self.edit('第2章更新图解')
        self.assertTrue(all(len(s['sceneVersion'])==64 for s in self.doc['plan'][4:]))
        self.edit('第2章改用纸面插画')
        self.assertEqual(self.doc['plan'],original)

    def test_sources_and_trim(self):
        self.doc['brief']='演绎\n公开资料'
        self.edit('采用R1为分镜')
        self.edit('删除第2、3句')
        self.edit('追加R2为下一章')
        self.assertEqual(len(set(s['id'] for s in self.doc['plan'])),6)
        self.edit('第1至2句引用第1条依据')
        self.edit('第3至6句引用第2条依据')
        self.edit('第6镜停留5.667秒')
        self.assertEqual(round(self.doc['plan'][-1]['end']*30),170)
        self.doc['brief']='演绎'
        self.assertEqual(sd.stale_shots(self.doc),[3,4,5,6])

    def test_append(self):
        self.edit('采用R1为分镜')
        before=self.doc['plan'].copy()
        self.edit('追加R2为下一章')
        plan=self.doc['plan']
        self.assertEqual(plan[:4],before)
        self.assertEqual(len({s['id'] for s in plan}),8)
        self.assertEqual(plan[6]['chapter'],2)
        with self.assertRaisesRegex(ValueError,'duplicate chapter'):self.edit('追加R2为下一章')
        self.edit('第8句改为先别急着关机')
        self.edit('第8镜停留6秒')
        self.assertEqual(self.doc['plan'][7]['end'],6)
        self.edit('第8句引用第1条依据')
        self.assertEqual(self.doc['plan'][7]['references'],['b0'])
        sd.change(self.doc,'undo')
        self.assertFalse(self.doc['plan'][7]['references'])
        self.doc['brief']='撤回'
        with self.assertRaisesRegex(ValueError,'evidence'):self.edit('追加R2为下一章')

    def test_speech_only_new_chapter(self):
        self.edit('采用R1为分镜')
        for r in self.doc['plan']:r['speech']='existing'
        with patch('narration_local.prepare') as voice:
            self.edit('追加R2为下一章')
            self.assertEqual([r['label'] for r in voice.call_args.args[1]],['举例','质疑','解释','余味'])
        self.assertEqual(self.doc['plan'][0]['speech'],'existing')

    def test_local_reject_fallback(self):
        self.edit('采用R1为分镜')
        self.doc['dialog'][1]=dict(engine=dict(model='local',grounding=dict(fallback=True)),plan=self.doc['plan'])
        with self.assertRaisesRegex(ValueError,'stale'):self.edit('追加R2为下一章')

    def test_single_direct_edit_keeps_prior_revision(self):
        self.edit('采用R1为分镜')
        sd.propose(self.root,self.doc,dict(text='第2句改成试一试'))
        self.assertEqual(self.doc['plan'][1]['label'],'试一试')
        sd.change(self.doc,'undo')
        self.assertEqual(self.doc['plan'][1]['label'],'承')
        sd.change(self.doc,'redo')
        self.assertEqual(self.doc['plan'][1]['label'],'试一试')

    def test_multiline_as_one_revision(self):
        self.edit('采用R1为分镜')
        self.edit('追加R2为下一章')
        before=self.doc['plan']
        self.edit('第2句改为提议\n第7句改成承诺')
        self.assertEqual([r['label'] for r in self.doc['plan']],['起','提议','转','合','举例','质疑','承诺','余味'])
        sd.change(self.doc,'undo')
        self.assertEqual(self.doc['plan'],before)
        sd.change(self.doc,'redo')
        self.assertEqual(self.doc['plan'][6]['label'],'承诺')

    def test_multiline_error_preserves_plan(self):
        self.edit('采用R1为分镜')
        for row in self.doc['plan']:row['speech']='token'
        with patch('narration_local.prepare') as voice:
            for tail in ['第5句改为越界','第1句改为重复','确认导出']:
                with self.assertRaises(ValueError):self.edit('第1句改为调查\n'+tail)
                self.assertEqual(self.doc['plan'][0]['label'],'起')
                self.assertNotIn('pending',self.doc)
            voice.assert_not_called()
            self.edit('第1句改为调查\n第3句改为转')
            self.assertEqual(len(voice.call_args.args[1]),1)
