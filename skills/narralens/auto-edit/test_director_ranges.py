"""studio_director.py 选段指令自测：只用与试剪原语义、追加与替换的差异预览。

零私人素材、零模型、零联网、不写固定路径、不导出。
运行：python3 -B skills/narralens/auto-edit/test_director_ranges.py
"""
import copy
import unittest
from pathlib import Path
from unittest.mock import patch
from tempfile import TemporaryDirectory
import studio_director as dr


class Ranges(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.p=Path(tmp.name)
        self.d=dict(mode='food',plan=[],revision='',brief='')
        refs=patch.object(dr,'references',return_value=[dict(id='a-0',label='A',start=0,end=60,mute=True)])
        refs.start()
        self.addCleanup(refs.stop)

    def say(self,text,**kw):
        dr.propose(self.p,self.d,dict(text=text,preview=True,**kw))
        dr.confirm(self.p,self.d,self.d['pending'],'apply')

    def test_isolated(self):
        self.say('只用2到7秒、12到18秒',anchor={'id':'a-0'})
        self.say('换序')
        self.say('第二镜剪短一秒')
        self.assertEqual([(r['start'],r['end'],r['mute']) for r in self.d['plan']],[(12,18,True),(2,6,True)])
        dr.change(self.d,'undo')
        self.assertEqual(self.d['plan'][1]['end'],7)
        dr.change(self.d,'redo')
        self.assertEqual(self.d['plan'][1]['end'],6)
        self.say('第二镜作为开头')
        self.assertEqual([r['start'] for r in self.d['plan']],[2,12])

    def test_invalid(self):
        for text in ['只用1到5秒、50到61秒','只用8到7秒']:
            with self.assertRaises(ValueError):
                self.say(text,anchor={'id':'a-0'})
            self.assertNotIn('pending',self.d)

    def test_adopt(self):
        self.d.update(id='test',mode='knowledge',brief='问题\n依据\n反例',dialog=[dict(
            requestId='unique',answer='开场\n反例\n收束',engine=dict(provider='minimax'))])
        self.say('采用R1为分镜')
        self.assertEqual(self.d['plan'][1]['label'],'反例')
        self.say('第1句引用第1条依据')
        self.say('第2句引用第3条依据')
        self.say('第3句引用第2条依据')
        self.d['brief']='问题\n依据'
        self.assertEqual(dr.stale_shots(self.d),[2])
        with self.assertRaisesRegex(ValueError,'evidence'):
            dr.produce(self.p,self.d,self.d)
        self.d['brief']='反例\n依据\n问题'
        self.assertEqual(dr.stale_shots(self.d),[1,2])

    def test_first_outline_and_repair(self):
        self.d.update(id='test',mode='knowledge',brief='原依据\n独立依据')
        with patch.object(dr,'ask',return_value=dict(model='fixture',answer='开场\n反例\n回扣')):
            self.say('拟三段大纲。根据已保存的构思，用三行分别写出开场、反例和回扣。每行不超过48字，不编造事实。')
        self.say('第1镜引用第1条依据')
        self.say('第2至3镜引用第2条依据')
        self.d['brief']='已核实的依据\n独立依据'
        self.assertEqual(dr.stale_shots(self.d),[1])
        req=dict(text='第1镜引用第1条依据',preview=True,baseRevision=self.d['revision'],expectedSource='已核实的依据')
        for overrides in [dict(baseRevision='old'),dict(expectedSource='原依据')]:
            with self.assertRaisesRegex(ValueError,'stale'):
                dr.propose(self.p,self.d,dict(req,**overrides))
            self.assertNotIn('pending',self.d)
        dr.propose(self.p,self.d,req)
        self.assertIn('同一行依据内容已更新',self.d['pending']['changes'][0])
        dr.confirm(self.p,self.d,self.d['pending'],'apply')
        self.assertEqual(dr.stale_shots(self.d),[])
        dr.change(self.d,'undo')
        self.assertEqual(dr.stale_shots(self.d),[1])

    def test_paper(self):
        self.d.update(mode='knowledge',dialog=[dict(requestId='id',answer='一页\n三页',engine=dict(provider='codex'))])
        self.say('采用R1为分镜')
        self.say('第二镜停留5.3秒')
        self.say('加入纸页拟音')
        import paper_foley, wave
        import numpy as np
        out=self.p/'test.wav'
        paper_foley.write(out,[round(s['end']*30) for s in self.d['plan']])
        with wave.open(str(out)) as f:
            self.assertEqual(f.getnframes(),446400)
            self.assertGreater(np.max(np.frombuffer(f.readframes(446400),dtype='<i2')),500)
        dr.change(self.d,'undo')
        self.assertFalse(self.d['plan'][0].get('foley'))
        self.assertEqual(self.d['plan'][1]['end'],5.3)


# 两条注册来源：A 未授权原声，B 已授权原声。
REFS=[dict(id='a-0',label='A',start=0,end=60,mute=True),
      dict(id='b-0',label='B',start=0,end=40,mute=False)]


class Spans(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.p=Path(tmp.name)
        self.d=dict(mode='food',plan=[],revision='',brief='')
        refs=patch.object(dr,'references',return_value=[dict(r) for r in REFS])
        refs.start()
        self.addCleanup(refs.stop)

    def preview(self,text,**kw):
        return dr.propose(self.p,self.d,dict(text=text,preview=True,**kw))

    def say(self,text,**kw):
        result=self.preview(text,**kw)
        dr.confirm(self.p,self.d,self.d['pending'],'apply')
        return result

    def spans(self):
        return [(r['id'],r['start'],r['end'],r['mute']) for r in self.d['plan']]

    # ---------------------------------------------------------------- 差异预览
    def test_append_previews_before_touching_the_plan(self):
        result=self.preview('追加12到18秒、23到30秒',anchor={'id':'a-0'})
        self.assertIn('预览待确认',result['message'])
        self.assertEqual(self.d['plan'],[])
        self.assertEqual(len(self.d['pending']['changes']),2)
        self.assertIn('第1镜',self.d['pending']['changes'][0])
        self.assertIn('第2镜',self.d['pending']['changes'][1])
        dr.confirm(self.p,self.d,self.d['pending'],'discard')
        self.assertEqual(self.d['plan'],[])
        self.assertNotIn('pending',self.d)

    def test_append_same_source_multi_ranges(self):
        self.say('追加12到18秒、23到30秒',anchor={'id':'a-0'})
        self.assertEqual(self.spans(),[('a-0',12.0,18.0,True),('a-0',23.0,30.0,True)])

    def test_append_across_sources_and_touching_ranges(self):
        self.say('追加12到18秒',anchor={'id':'a-0'})
        self.say('追加18到24秒',anchor={'id':'a-0'})
        self.say('追加5到9秒',anchor={'id':'b-0'})
        self.assertEqual(self.spans(),[('a-0',12.0,18.0,True),('a-0',18.0,24.0,True),('b-0',5.0,9.0,False)])

    def test_append_uses_a_single_reference_window(self):
        self.say('追加12到15秒',refs=[dict(id='a-0',start=10,end=20)])
        self.assertEqual(self.spans(),[('a-0',12.0,15.0,True)])

    # ---------------------------------------------------------------- 原声限制
    def test_replace_keeps_the_stricter_sound_rule(self):
        self.say('追加5到9秒',anchor={'id':'b-0'})
        self.say('追加12到18秒',anchor={'id':'a-0'})
        self.assertEqual(self.spans(),[('b-0',5.0,9.0,False),('a-0',12.0,18.0,True)])
        # 原镜有原声、新来源也有授权：保持原声。
        self.say('把第1镜替换为20到26秒',anchor={'id':'b-0'})
        self.assertEqual(self.spans(),[('b-0',20.0,26.0,False),('a-0',12.0,18.0,True)])
        # 原镜有原声、新来源未授权：从严静音。
        self.say('第1镜替换成40到46秒',anchor={'id':'a-0'})
        self.assertEqual(self.spans(),[('a-0',40.0,46.0,True),('a-0',12.0,18.0,True)])
        # 原镜静音、新来源有授权：仍保持静音。
        self.say('把第2镜替换为20到26秒',anchor={'id':'b-0'})
        self.assertEqual(self.spans(),[('a-0',40.0,46.0,True),('b-0',20.0,26.0,True)])

    def test_keep_sound_is_not_a_mute_or_a_grant(self):
        self.say('只用1到3秒、6到9秒',anchor={'id':'b-0'})
        before=copy.deepcopy(self.d)
        self.preview('第一镜保留原声')
        self.assertEqual(before,self.d)
        self.say('第一镜静音')
        self.say('第一镜保留原声，第二镜缩短一秒')
        self.assertEqual(self.spans(),[('b-0',1,3,False),('b-0',6,8,False)])
        dr.change(self.d,'undo')
        self.assertEqual(self.spans(),[('b-0',1,3,True),('b-0',6,9,False)])
        for cmd in ['第一镜不要恢复原声','第二镜别去掉原声','第一镜先不保留原声']:
            self.preview(cmd)
            self.assertNotIn('pending',self.d)
        self.say('追加1到3秒',anchor={'id':'a-0'})
        for cmd in ['第三镜恢复原声','第一镜缩短一秒，第三镜保留原声']:
            with self.assertRaisesRegex(ValueError,'sound protected'):self.preview(cmd)
            self.assertNotIn('pending',self.d)
        self.assertEqual(self.d['plan'][0]['end'],3)
        self.assertTrue(self.d['plan'][2]['mute'])

    def test_keep_sound_after_note_and_freeze_pending(self):
        self.say('只用1到3秒',anchor={'id':'b-0'})
        self.preview('第一镜静音')
        before=copy.deepcopy(self.d['pending'])
        for text in ['第二版可以，但别动声音，先别导出','暂时不要导出；不要调整音频','这版挺好，原声不变']:
            self.preview(text)
            self.assertEqual(self.d['dialog'][-1]['user'],text)
        self.assertEqual(self.d['pending'],before)
        self.assertFalse(self.d['plan'][0]['mute'])
        self.assertNotIn('versions',self.d)
        dr.confirm(self.p,self.d,before,'discard')
        (self.p/'notes.json').write_text('{"notes":[{"media":"b-0","decision":"silent"}]}')
        with self.assertRaisesRegex(ValueError,'sound protected'):self.preview('第一镜保留原声')

    def test_silent_decision_forces_mute(self):
        import folder_cut as fc
        fc.write(self.p/'notes.json',dict(notes=[dict(media='b-0',decision='silent')]))
        self.say('追加5到9秒',anchor={'id':'b-0'})
        self.assertEqual(self.spans(),[('b-0',5.0,9.0,True)])

    # ---------------------------------------------------------------- 拒绝
    def test_rejections_leave_the_plan_untouched(self):
        self.say('追加12到18秒、23到30秒',anchor={'id':'a-0'})
        before=copy.deepcopy(self.d['plan'])
        revision=self.d['revision']
        dialog=copy.deepcopy(self.d['dialog'])
        cases=[
            ('overlap','追加20到25秒、22到30秒',dict(anchor={'id':'a-0'})),
            ('overlap','追加15到20秒',dict(anchor={'id':'a-0'})),
            ('overlap','把第1镜替换为25到28秒',dict(anchor={'id':'a-0'})),
            ('range','追加8到7秒',dict(anchor={'id':'a-0'})),
            ('range','追加70到80秒',dict(anchor={'id':'a-0'})),
            ('range','追加30到36秒',dict(refs=[dict(id='a-0',start=10,end=20)])),
            ('range','追加70到80秒',dict(refs=[dict(id='a-0',start=0,end=100)])),
            ('range','追加30到36秒',dict(refs=[dict(id='a-0',start=30,end=20)])),
            ('stale','追加30到36秒',dict(anchor={'id':'z-9'})),
            ('stale','追加30到36秒',dict(refs=[dict(id='a-0',path='/etc/passwd')])),
            ('stale','追加30到36秒',dict(refs=[dict(id='../a-0')])),
            ('select source','追加30到36秒',dict(refs=[dict(id='a-0'),dict(id='b-0')])),
            ('select source','追加30到36秒',dict()),
            ('unknown shot','把第5镜替换为30到36秒',dict(anchor={'id':'a-0'})),
            ('ambiguous','把第1镜替换成三十秒',dict(anchor={'id':'a-0'})),
            ('ambiguous','追加一点点',dict(anchor={'id':'a-0'})),
        ]
        for why,text,kw in cases:
            with self.assertRaisesRegex(ValueError,why):
                self.preview(text,**kw)
            self.assertNotIn('pending',self.d)
        self.assertEqual(self.d['plan'],before)
        self.assertEqual(self.d['revision'],revision)
        self.assertEqual(self.d['dialog'],dialog)

    def test_overlapping_request_is_refused_on_an_empty_plan(self):
        for text in ['追加20到25秒、22到30秒','追加20到25秒、20到25秒','追加20到25秒、18到22秒']:
            with self.assertRaisesRegex(ValueError,'overlap'):
                self.preview(text,anchor={'id':'a-0'})
            self.assertEqual(self.d['plan'],[])
            self.assertNotIn('pending',self.d)
        self.say('追加20到25秒、25到30秒',anchor={'id':'a-0'})
        self.assertEqual(self.spans(),[('a-0',20.0,25.0,True),('a-0',25.0,30.0,True)])

    def test_excluded_source_is_refused(self):
        import folder_cut as fc
        self.say('追加12到18秒',anchor={'id':'a-0'})
        before=copy.deepcopy(self.d['plan'])
        fc.write(self.p/'notes.json',dict(notes=[dict(media='a-0',decision='exclude')]))
        with self.assertRaisesRegex(ValueError,'excluded'):
            self.preview('追加30到36秒',anchor={'id':'a-0'})
        self.assertEqual(self.d['plan'],before)
        self.assertNotIn('pending',self.d)

    # ---------------------------------------------------------------- 同源多镜局改
    def test_local_edit_touches_only_one_shot(self):
        self.say('追加12到18秒、23到30秒',anchor={'id':'a-0'})
        self.say('第二镜剪短一秒')
        self.assertEqual(self.spans(),[('a-0',12.0,18.0,True),('a-0',23.0,29.0,True)])

    # ---------------------------------------------------------------- 撤销恢复与重开
    def test_undo_and_redo_restore_both_ways(self):
        self.say('追加12到18秒',anchor={'id':'a-0'})
        self.say('追加23到30秒',anchor={'id':'a-0'})
        dr.change(self.d,'undo')
        self.assertEqual(self.spans(),[('a-0',12.0,18.0,True)])
        dr.change(self.d,'redo')
        self.assertEqual(self.spans(),[('a-0',12.0,18.0,True),('a-0',23.0,30.0,True)])
        dr.change(self.d,'undo')
        dr.change(self.d,'undo')
        self.assertEqual(self.d['plan'],[])
        with self.assertRaisesRegex(ValueError,'no history'):
            dr.change(self.d,'undo')

    def test_reopened_project_keeps_the_plan_and_keeps_working(self):
        self.say('追加12到18秒、23到30秒',anchor={'id':'a-0'})
        reopened=copy.deepcopy(self.d)
        self.assertNotIn('pending',reopened)
        self.assertEqual(reopened['revision'],self.d['revision'])
        dr.propose(self.p,reopened,dict(text='追加30到36秒',preview=True,anchor={'id':'a-0'}))
        dr.confirm(self.p,reopened,reopened['pending'],'apply')
        self.assertEqual([(r['start'],r['end']) for r in reopened['plan']],[(12,18),(23,30),(30,36)])

    # ---------------------------------------------------------------- 不导出、不越界
    def test_nothing_is_exported(self):
        self.say('追加12到18秒',anchor={'id':'a-0'})
        self.say('把第1镜替换为30到36秒',anchor={'id':'a-0'})
        self.assertEqual(self.d.get('versions',[]),[])
        self.assertEqual(sorted(x.name for x in self.p.iterdir()),[])

    def test_only_use_and_trial_cut_keep_their_meaning(self):
        self.say('追加12到18秒、23到30秒',anchor={'id':'a-0'})
        self.say('只用2到7秒',anchor={'id':'a-0'})
        self.assertEqual(self.spans(),[('a-0',2.0,7.0,True)])
        self.say('试剪20到26秒',anchor={'id':'a-0'})
        self.assertEqual(self.spans(),[('a-0',20.0,26.0,True)])
        self.say('追加30到36秒',anchor={'id':'a-0'})
        self.assertEqual(self.spans(),[('a-0',20.0,26.0,True),('a-0',30.0,36.0,True)])

    def test_knowledge_mode_is_untouched(self):
        d=dict(mode='knowledge',plan=[],revision='',brief='问题\n依据',dialog=[])
        with patch.object(dr,'ask',side_effect=ValueError('model')):
            with self.assertRaisesRegex(ValueError,'model'):
                dr.propose(self.p,d,dict(text='追加12到18秒',preview=True,anchor={'id':'a-0'}))
        self.assertEqual(d['plan'],[])
        self.assertNotIn('pending',d)


if __name__=='__main__':
    unittest.main()
