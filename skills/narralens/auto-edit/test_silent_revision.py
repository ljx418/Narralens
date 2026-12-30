import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import studio_director as sd


class SilentRevision(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.doc=dict(mode='knowledge',brief='原稿',dialog=[],revision='base',plan=[
            dict(id=str(i),label=t,speech='old',spoken=t,voiceFrames=110,
                 mute=True,start=0,end=5,chapter=1,scene='keys')
            for i,t in enumerate(['先看秒表','桌上有信'])])

    def send(self,text):
        return sd.propose(self.root,self.doc,dict(text=text))

    def test_preview_and_restore(self):
        with patch('narration_local.prepare',side_effect=AssertionError):
            self.send('静默改稿\n第2句改为换个角度。')
        self.assertEqual(self.doc['revision'],'base')
        proposal=self.doc['pending']
        self.assertTrue(all('speech' not in x for x in proposal['plan']))
        self.assertIn('整片',self.doc['dialog'][-1]['answer'])
        sd.confirm(self.root,self.doc,proposal,'apply')
        self.assertEqual(self.doc['plan'][1]['label'],'换个角度。')
        sd.change(self.doc,'undo')
        self.assertEqual(self.doc['plan'][1]['speech'],'old')
        sd.change(self.doc,'redo')
        self.assertNotIn('speech',self.doc['plan'][0])

    def test_unchanged_and_invalid(self):
        self.send('静默改稿\n第1句改为先看秒表')
        with self.assertRaises(ValueError):
            self.send('静默改稿\n第1句改为换稿\n第1句改为再换')
        self.assertNotIn('pending',self.doc)
        self.assertEqual(self.doc['plan'][0]['speech'],'old')

    def test_scope(self):
        sd.check_scene_sources(self.doc)
        a,b=self.doc['plan']
        a['label']='工作中常见的写作任务'
        with self.assertRaisesRegex(ValueError,'writing evidence'):
            sd.check_scene_sources(self.doc)
        source='职业写作平均省了四成时间 https://news.mit.edu/2023/study-finds-chatgpt-boosts-worker-productivity-writing-0714'
        self.doc['brief']=source
        a.update(references=['b0'],sources=[hashlib.sha256(source.encode()).hexdigest()])
        b['chapter']=2
        sd.check_scene_sources(self.doc)
        a['label']='并没有平均省了四成时间'
        with self.assertRaisesRegex(ValueError,'writing evidence'):
            sd.check_scene_sources(self.doc)
