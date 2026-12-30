"""Long draft narration: bounded batches, process-local reuse, streamed takes."""
import hashlib
import json
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import numpy as np

import narration_local as n


def _frame(text):
    """One worker answer for one line: a size header and 9600 bytes of PCM."""
    raw=hashlib.sha256(text.encode()).digest()*300
    return len(raw).to_bytes(4,'little')+raw


class LongDraft(unittest.TestCase):
    def setUp(self):
        td=tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.p=Path(td.name)
        self.calls=[]
        fake=patch.object(n.subprocess,'check_output',
                          side_effect=lambda *a,**k:self._speak(json.loads(k['input'])))
        fake.start()
        self.addCleanup(fake.stop)

    def _speak(self,lines):
        self.calls.append(list(lines))
        return b''.join(_frame(t) for t in lines)

    def draft(self,count):
        return [dict(id='idea%d'%i,label='第%d句'%i,start=i,end=i+4,mute=True)
                for i in range(count)]

    def test_project_binding_is_never_trusted(self):
        # A project may claim any digest for any text. Only this process may
        # assert what a recording says, so the claim must not skip synthesis.
        raw=b'\0\1'*4800
        digest=hashlib.sha256(raw).hexdigest()
        planted=self.p/('speech-'+digest+'.pcm')
        planted.write_bytes(raw)
        plan=[dict(id='idea0',label='第一句',start=0,end=4,
                   speech=digest,spoken='第一句',voiceFrames=12)]
        n.prepare(self.p,plan)
        self.assertEqual(self.calls,[['第一句']])
        self.assertNotEqual(plan[0]['speech'],digest)
        self.assertEqual(planted.read_bytes(),raw)
        # A malformed claim is no better. Each line is new text, so nothing in
        # this process can legitimately answer for it.
        for i,broken in enumerate((digest[:-1]+'Z','',None,7)):
            label='坏绑定第%d句'%i
            plan=[dict(id='idea%d'%i,label=label,start=0,end=4,
                       speech=broken,spoken=label,voiceFrames=12)]
            self.calls.clear()
            n.prepare(self.p,plan)
            self.assertEqual(self.calls,[[label]])
            self.assertNotEqual(plan[0]['speech'],broken)

    def test_prepare_keeps_six_line_contract(self):
        with self.assertRaisesRegex(ValueError,'draft lines'):
            n.prepare(self.p,self.draft(7))
        self.assertEqual(self.calls,[])

    def test_240_rows_cost_at_most_ten_processes(self):
        plan=self.draft(240)
        n.prepare_long(self.p,plan)
        self.assertLessEqual(len(self.calls),10)
        self.assertLessEqual(max(len(c) for c in self.calls),24)
        self.assertEqual([t for c in self.calls for t in c],[row['label'] for row in plan])
        self.assertEqual(len({row['speech'] for row in plan}),240)
        for row in plan:
            self.assertEqual(row['spoken'],row['label'])
            self.assertEqual(row['voiceFrames'],12)
            self.assertTrue((self.p/('speech-'+row['speech']+'.pcm')).is_file())

    def test_batches_do_not_grow_with_the_draft(self):
        plan=self.draft(50)
        n.prepare_long(self.p,plan)
        self.assertLessEqual(len(self.calls),3)
        self.assertEqual([t for c in self.calls for t in c],[row['label'] for row in plan])

    def test_reuse_costs_no_process(self):
        plan=self.draft(240)
        n.prepare_long(self.p,plan)
        before=[row['speech'] for row in plan]
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[])
        self.assertEqual([row['speech'] for row in plan],before)

    def test_one_edited_sentence_costs_one_process(self):
        plan=self.draft(240)
        n.prepare_long(self.p,plan)
        before=[row['speech'] for row in plan]
        plan[137]['label']='改后第137句'
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[['改后第137句']])
        for i,row in enumerate(plan):
            if i==137:
                self.assertEqual(row['spoken'],'改后第137句')
                self.assertNotEqual(row['speech'],before[i])
            else:
                self.assertEqual(row['speech'],before[i])

    def test_chapter_edit_costs_one_process(self):
        plan=self.draft(240)
        n.prepare_long(self.p,plan)
        before=[row['speech'] for row in plan]
        for i in range(120,126):
            plan[i]['label']='改后第%d句'%i
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[['改后第%d句'%i for i in range(120,126)]])
        self.assertEqual([row['speech'] for row in plan[:120]],before[:120])
        self.assertEqual([row['speech'] for row in plan[126:]],before[126:])

    def test_invalid_row_stops_before_any_synthesis(self):
        plan=self.draft(240)
        for bad in (dict(id='idea200',start=200,end=204,mute=True,label=''),
                    dict(id='idea200',start=200,end=204,mute=True,label='句'*49),
                    dict(id='idea200',start=200,end=204,mute=True,label=7),
                    None):
            plan[200]=bad
            with self.assertRaisesRegex(ValueError,'draft lines'):
                n.prepare_long(self.p,plan)
            self.assertEqual(self.calls,[])
        with self.assertRaisesRegex(ValueError,'draft lines'):
            n.prepare_long(self.p,[])
        self.assertEqual(self.calls,[])


class StreamedTake(unittest.TestCase):
    CUTS=[0,1.015,2.0,3.0]

    def setUp(self):
        td=tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root=Path(td.name)
        self.samples=(np.cos(np.arange(168000)/17)*9000).astype('<i2')

    def take(self):
        import narration_import
        folder=self.root/'speech-import'
        folder.mkdir(exist_ok=True)
        path=folder/'take.wav'
        with wave.open(str(path),'wb') as wav:
            wav.setparams((1,2,48000,0,'NONE',''))
            wav.writeframes(self.samples.tobytes())
        digest=hashlib.sha256(path.read_bytes()).hexdigest()
        rows=[dict(id='r%d'%i,label='第%d句'%i,start=0,end=4) for i in range(len(self.CUTS)-1)]
        lines=[dict(id=r['id'],file=path.name,sha256=digest,text=r['label'],start=a,end=b)
               for r,a,b in zip(rows,self.CUTS,self.CUTS[1:])]
        bound=narration_import.bind(self.root,rows,dict(format='narralens.import@1',
              scope='local-preview',authorization='local',lines=lines))
        n.align_takes(bound)
        return bound

    def expected(self,bound,lengths):
        """The whole take padded in one buffer, built straight from the source."""
        import paper_foley
        pieces=[]
        for row in bound:
            src=row['narrationImport']['source']
            pieces.append(self.samples[round(src['start']*48000):round(src['end']*48000)])
        joined=np.concatenate(pieces)
        buf=np.zeros(sum(lengths)*1600,dtype='<i2')
        buf[4800:4800+len(joined)]=joined
        stereo=buf.repeat(2)
        start=0
        for row,count in zip(bound,lengths,strict=True):
            if row.get('paperAccent'):
                end=start+round((row['end']-row['start'])*30)*3200
                paper_foley.accent(stereo[start:end].reshape(-1,2))
            start+=count*3200
        return stereo.tobytes()

    def rendered(self,bound,lengths,name):
        path=self.root/name
        n.write(self.root,path,bound,lengths)
        with wave.open(str(path)) as wav:
            self.assertEqual(wav.getnframes(),sum(lengths)*1600)
            self.assertEqual(wav.getnchannels(),2)
            return wav.readframes(wav.getnframes())

    def test_take_crosses_a_row_boundary_and_stays_byte_identical(self):
        bound=self.take()
        lengths=[row['voiceFrames'] for row in bound]
        self.assertEqual(lengths,[33,30,36])
        # The first slice runs 720 samples past its own row window.
        first=round(bound[0]['narrationImport']['source']['end']*48000)
        self.assertGreater(4800+first,lengths[0]*1600)
        self.assertEqual(self.rendered(bound,lengths,'clean.wav'),self.expected(bound,lengths))

    def test_accent_stays_inside_its_own_row(self):
        bound=self.take()
        lengths=[row['voiceFrames'] for row in bound]
        clean=self.rendered(bound,lengths,'clean.wav')
        bound[1]['paperAccent']=True
        fx=self.rendered(bound,lengths,'accent.wav')
        self.assertEqual(fx,self.expected(bound,lengths))
        self.assertNotEqual(fx,clean)
        plain=np.frombuffer(clean,dtype='<i2')
        accented=np.frombuffer(fx,dtype='<i2')
        lo=lengths[0]*3200
        hi=lo+lengths[1]*3200
        self.assertEqual(accented[:lo].tobytes(),plain[:lo].tobytes())
        self.assertEqual(accented[hi:].tobytes(),plain[hi:].tobytes())
        self.assertNotEqual(accented[lo:hi].tobytes(),plain[lo:hi].tobytes())

    def test_guards_survive_streaming(self):
        bound=self.take()
        lengths=[row['voiceFrames'] for row in bound]
        with self.assertRaisesRegex(ValueError,'changed take'):
            n.write(self.root,self.root/'a.wav',bound,[lengths[0]+1]+lengths[1:])
        for name,part in (('b.wav',b'\1\0'*200000),('c.wav',b''),('d.wav',b'\1')):
            with patch.object(n,'verify_slice',return_value=part):
                with self.assertRaisesRegex(ValueError,'narration'):
                    n.write(self.root,self.root/name,bound,lengths)
        # A continuous row with no group behind it is refused before any read.
        with self.assertRaisesRegex(ValueError,'incomplete take'):
            n.write(self.root,self.root/'e.wav',[bound[2]],[lengths[2]])


if __name__=='__main__':
    unittest.main()
