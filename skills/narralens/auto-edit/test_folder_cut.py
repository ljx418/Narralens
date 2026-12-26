import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import folder_cut as fc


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

    def test_cache_and_integrity(self):
        self.assertEqual(fc.scan(self.w)['cached'],1)
        self.raw.write_bytes(b'changed')
        with self.assertRaises(ValueError):fc.check(self.w,self.cut)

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
