import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import os
import studio as s
import folder_cut as fc
from PIL import Image


class Director(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root=Path(tmp.name)
        home=root/'registry'
        home.mkdir()
        self.a=root/'实拍 空格'
        self.b=root/'同名素材'
        for folder,color in [(self.a,'orange'),(self.b,'blue')]:
            folder.mkdir()
            Image.effect_noise((800,600),60).convert('RGB').save(folder/'原片.jpg')
        for p in [patch.object(s,'HOME',home),patch.dict(os.environ,NARRALENS_REGISTRY=str(home))]:
            p.start()
            self.addCleanup(p.stop)
        with patch.object(s,'choose_folder',return_value=self.a):
            self.d=s.desk('open',dict(mode='food'))['project']
        self.key=self.d['id']

    def act(self,op,**args):
        return s.desk(op,dict(id=self.key,**args))['project']

    def test_roots(self):
        with patch.object(s,'choose_folder',return_value=self.b):
            d=self.act('link')
        self.assertEqual(len(d['refs']),2)
        ref=d['refs'][1]['id']
        self.act('chat',text='保留',refs=[dict(id=ref)])
        self.assertEqual(self.act('scan')['plan'][0]['id'],ref)
        (self.b/'原片.jpg').rename(self.b/'移动.jpg')
        self.assertIn('移动',self.act('scan')['plan'][0]['label'])
        self.act('collect')
        self.assertEqual(len(self.act('unlink')['refs']),2)
        self.assertTrue((self.b/'移动.jpg').is_file())
        s.action('pick',dict(id=self.key))
        self.assertEqual(fc.read(s.HOME/'recent.json')['last'],self.key)

    def test_revoke_and_reconnect(self):
        with patch.object(s,'choose_folder',return_value=self.b):
            ref=self.act('link')['refs'][1]
        self.act('chat',text='只用',refs=[ref])
        d=self.act('unlink')
        with self.assertRaisesRegex(ValueError,'stale'):
            self.act('render',revision=d['revision'])
        self.assertEqual(self.act('undo')['plan'],[])
        self.assertEqual(self.act('redo')['plan'],d['plan'])

    def test_bad_refs(self):
        with self.assertRaises(ValueError):
            s.sources.relative(self.a,'../同名素材/原片.jpg')
        (self.a/'link').symlink_to(self.b)
        self.assertEqual(len(self.act('scan')['refs']),1)
        r=self.d['refs'][0]
        with self.assertRaisesRegex(ValueError,'range'):
            self.act('chat',refs=[dict(r,end=20)],text='保留')
        fc.write(self.a/'.narralens/notes.json',dict(notes=[dict(media=r['id'],decision='exclude')]))
        self.assertIn(r['id'].split('-')[0],s.director.decisions(self.a/'.narralens')[0])
