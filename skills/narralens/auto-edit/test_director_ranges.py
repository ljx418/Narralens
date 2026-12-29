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
