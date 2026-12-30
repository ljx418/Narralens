import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import folder_cut as fc


class NarrationGain(unittest.TestCase):
    def test_retake_never_raises_gain_above_current_safe_limit(self):
        self.assertEqual(fc._voice_gain(-10.9, -1.2, -5.5), -5.5)
        self.assertEqual(fc._voice_gain(-8, -1, -5.5), -8)
        self.assertEqual(fc._voice_gain(-22, -0.1, -1), -1.9)
        for stale in (-32, False, float('nan'), 'loud', None, 2):
            self.assertEqual(fc._voice_gain(-10, -2, stale), -6)


class DirectoryTrial(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.w=Path(tmp.name)/'demo'
        self.w.mkdir()
        root=self.w.parent/'raw'
        root.mkdir()
        self.raw=root/'record.mov'
        self.raw.write_bytes(b'video')
        self.g=dict(root=str(root),audio=True,scope='local-preview',account='any',evidence='local test')
        fc.write(self.w/'grant.json',self.g)
        with patch.object(fc,'probe',return_value=dict(status='keep',start=0,end=8,sound=True)):
            fc.scan(self.w)
        self.ref=fc.query(self.w,[])[0]['ref']
        self.cut=self.plan()

    def plan(self):
        return fc.propose(self.w,'walk','walk',[dict(seconds=[2],purpose='test')])

    def test_avoid_middle_keeps_valid_side_and_mute(self):
        path=self.w/'discovery.json'
        data=fc.read(path)
        row=data['items'][self.ref]
        row.update(mute=True,avoid=[[2.02,5.99],[3,4]])
        fc.write(path,data)
        edit=self.plan()
        shot=edit['shots'][0]
        self.assertEqual(shot['offset'],0)
        self.assertTrue(shot['mute'])
        fc.check(self.w,edit)
        with self.assertRaises(ValueError):
            fc.check(self.w,dict(edit,shots=[dict(shot,offset=1)]))
        row['avoid']=[[1.99,5.98]]
        fc.write(path,data)
        self.assertEqual(self.plan()['shots'][0]['offset'],180)
        row['avoid']=[[1.99,6.01]]
        fc.write(path,data)
        with self.assertRaisesRegex(ValueError,'no eligible shot'):self.plan()

    def test_cache_and_integrity(self):
        self.assertEqual(fc.scan(self.w)['cached'],1)
        self.raw.write_bytes(b'changed')
        with self.assertRaises(ValueError):fc.check(self.w,self.cut)

    def test_many_windows_resolve_once_per_check(self):
        shot=self.cut['shots'][0]
        edit=dict(self.cut,shots=[dict(shot,offset=i,frames=30) for i in (0,60,120)])
        with patch.object(fc,'resolve_source',wraps=fc.resolve_source) as resolve:
            fc.check(self.w,edit)
            self.assertEqual(resolve.call_count,1)
            with self.assertRaises(ValueError):
                fc.check(self.w,dict(edit,shots=edit['shots']+[edit['shots'][1]]))
            self.raw.write_bytes(b'other')
            with self.assertRaises(ValueError):
                fc.check(self.w,edit)
            self.assertEqual(resolve.call_count,3)

    def test_exclude_and_undo(self):
        fc.choose(self.w,{self.ref:dict(exclude=True,reason='误拍')})
        with self.assertRaises(ValueError):self.plan()
        with self.assertRaises(ValueError):fc.check(self.w,self.cut)
        fc.choose(self.w,{self.ref:None})
        fc.check(self.w,self.cut)

    def test_trim_tags_and_mute(self):
        fc.choose(self.w,{self.ref:dict(start=1,end=3,mute=True,tags=['门'],reason='去头尾')})
        fc.scan(self.w)
        self.assertEqual(len(fc.query(self.w,['门'])),1)
        e=self.plan()
        self.assertEqual(e['shots'][0]['offset'],30)
        fc.check(self.w,e)
        for k,v in [('frames',61),('offset',29),('mute',False)]:
            with self.assertRaises(ValueError):
                fc.check(self.w,dict(e,shots=[dict(e['shots'][0],**{k:v})]))

    def test_account(self):
        fc.write(self.w/'grant.json',dict(self.g,account='another'))
        with self.assertRaises(ValueError):fc.check(self.w,self.cut)

    def test_required(self):
        fc.choose(self.w,{self.ref:dict(required=True,reason='must')})
        with self.assertRaises(ValueError):
            fc.choose(self.w,{self.ref:dict(exclude=True,reason='exclude')})
        with self.assertRaises(ValueError):
            fc.check(self.w,dict(self.plan(),shots=[]))

    def test_photo(self):
        self.assertTrue(fc.allowed(dict(status='keep',kind='photo'),0,96))
        self.assertFalse(fc.allowed(dict(status='keep',kind='photo'),1,96))

    def test_restrictions(self):
        for change in [dict(start=-1),dict(end=9),dict(mute=1),dict(status='keep')]:
            with self.assertRaises(ValueError):
                fc.choose(self.w,{self.ref:dict(change,reason='test')})
