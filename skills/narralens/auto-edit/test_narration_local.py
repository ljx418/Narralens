import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import narration_local as n
import studio_director as d


class Narration(unittest.TestCase):
    def setUp(self):
        td=tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.p=Path(td.name)
        ledger=patch.object(n,'LEDGER',self.p/'unused.json')
        ledger.start()
        self.addCleanup(ledger.stop)
        self.plan=[dict(label=t,start=0,end=4,mute=True,id='idea'+str(i)) for i,t in enumerate(['今天','明天'])]
        raw=(b'\0\1'*48000)*5
        self.pipe=(len(raw).to_bytes(4,'little')+raw)*2

    def test_verified_reuse_only(self):
        with patch.object(n.subprocess,'check_output',return_value=self.pipe) as run:
            n.prepare(self.p,self.plan)
            n.prepare(self.p,self.plan)
            run.assert_called_once()
            self.plan[1]['label']='新句'
            run.return_value=self.pipe[:len(self.pipe)//2]
            n.prepare(self.p,self.plan)
            self.assertEqual(n.json.loads(run.call_args.kwargs['input']),['新句'])
            next(self.p.glob('speech-*.pcm')).write_bytes(b'tamper')
            run.return_value=self.pipe
            with self.assertRaisesRegex(ValueError,'narration'):n.prepare(self.p,self.plan)
            self.assertEqual(run.call_count,3)

    def test_voice_length_and_digest(self):
        with patch.object(n.subprocess,'check_output',return_value=self.pipe):
            n.prepare(self.p,self.plan)
        self.assertEqual(self.plan[0]['voiceFrames'],159)
        path=self.p/'test.wav'
        n.write(self.p,path,self.plan,[159,159])
        with wave.open(str(path)) as wav:
            self.assertEqual(wav.getnframes(),318*1600)
            self.assertEqual(wav.getnchannels(),2)
        with self.assertRaisesRegex(ValueError,'narration'):
            n.write(self.p,path,self.plan,[158,159])
        self.plan[0]['label']='改稿'
        with self.assertRaisesRegex(ValueError,'narration'):
            n.write(self.p,path,self.plan,[159,159])
        self.plan[0]['label']='今天'
        next(self.p.glob('speech-*.pcm')).write_bytes(b'invalid')
        with self.assertRaisesRegex(ValueError,'narration'):
            n.write(self.p,path,self.plan,[159,159])

    def test_confirm_undo_restore(self):
        doc=dict(mode='knowledge',plan=self.plan,revision='123456789a',brief='test',dialog=[])
        with patch.object(n.subprocess,'check_output',return_value=self.pipe),patch.object(d,'stale_shots',return_value=[]):
            d.propose(self.p,doc,dict(text='加入本机旁白'))
        self.assertNotIn('speech',doc['plan'][0])
        d.confirm(self.p,doc,doc['pending'],'apply')
        with self.assertRaisesRegex(ValueError,'short narration'):
            d.propose(self.p,doc,dict(text='第一镜停留3秒'))
        d.change(doc,'undo')
        self.assertNotIn('speech',doc['plan'][0])
        d.change(doc,'redo')
        self.assertIn('speech',doc['plan'][0])

        first=doc['plan'][0].copy()
        with patch.object(n.subprocess,'check_output',return_value=self.pipe[:len(self.pipe)//2]),patch.object(d,'stale_shots',return_value=[]):
            d.propose(self.p,doc,dict(text='第二句改为后天',preview=True))
        self.assertEqual(doc['pending']['plan'][0],first)
        self.assertEqual(doc['pending']['plan'][1]['spoken'],'后天')
        self.assertEqual(doc['plan'][1]['spoken'],'明天')

    def test_non_integral_duration(self):
        import folder_cut as fc
        f=self.p/'exact.wav'
        for missing in (0,1):
            with wave.open(str(f),'wb') as out:
                out.setparams((1,2,48000,0,'NONE','not compressed'))
                out.writeframes(bytes((1324*1600-missing)*2))
            row=dict(fc.probe(f,'audio'),kind='audio')
            self.assertEqual(fc.allowed(row,0,1324),missing==0)
