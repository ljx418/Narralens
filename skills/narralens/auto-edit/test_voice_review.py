import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import folder_cut as fc
from voice_review import analyse, locate, meaning, parse
from voice_use import extract
from reaction import transcribe


class VoiceTests(unittest.TestCase):
    def test_clues(self):
        self.assertEqual(meaning('这段去掉原声，我们等了好久，终于吃到了。'),
                         ('silent', ['expectation', 'contrast']))
        for text in ('要不要静音？', '不用静音', '静音还是作为开头', '当时真紧张'):
            self.assertEqual(meaning(text)[0], 'review')

    def test_clock(self):
        m = {'a': dict(first=0,last=150)}
        x = {'at':95,'from':1,'playing':True,'rate':2,'media':'a'}
        self.assertEqual(locate({'trace':[x]},95500,96500,m)['from'],2)
        self.assertIsNone(locate({'trace':[x,dict(x,at=96,event='seeked')]},95500,96500,m))
        self.assertIsNone(locate({},1000,1500,m))
        self.assertEqual(list(parse('1\n00:01:35,840 --> 00:01:38,880\n保留')),[(95840,98880,'保留')])

    def test_private(self):
        for note in [dict(uses=[]),dict(uses=['录屏画面']),dict(uses=['录音'],revoked=True)]:
            with self.assertRaises(ValueError):
                extract(note,'录音',0,1000,None)

    def test_no_network_fallback(self):
        with tempfile.TemporaryDirectory() as d, patch.dict('os.environ', NARRALENS_SENSEVOICE_DIR=d), \
                patch('subprocess.run') as run, self.assertRaises(ValueError):
            self.addCleanup(run.assert_not_called)
            transcribe('data:audio/wav;base64,AA==')

    def test_revocation_and_rollback(self):
        with tempfile.TemporaryDirectory() as d, patch('voice_review.verify',return_value={}):
            w=Path(d)
            path=w/'notes.json'
            doc=dict(session='s',account='a',notes=[])
            for i in [1,2]:
                path.write_text(json.dumps(dict(doc,round=i)))
                analyse(w,'album',path,w/str(i))
            path.write_text(json.dumps(dict(doc,round=1)))
            with self.assertRaises(ValueError):
                analyse(w,'album',path,w/'old')
            self.assertNotEqual(fc.read(w/'voice-s.json')['digest'],fc.sha(path))
