"""Long draft narration: bounded batches, restart reuse, streamed takes."""
import hashlib
import json
import os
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
        self.p=Path(td.name)/'project'
        self.p.mkdir()
        store=tempfile.TemporaryDirectory()
        self.addCleanup(store.cleanup)
        self.store=Path(store.name)
        ledger=patch.object(n,'LEDGER',self.store/'narration'/'bindings.json')
        ledger.start()
        self.addCleanup(ledger.stop)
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

    def restart(self):
        """A new process: nothing this process remembered survives."""
        n._RECENT.clear()

    def test_project_binding_is_never_trusted(self):
        # A project may claim any digest for any text. Only this tool may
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

    def test_restart_reuses_unchanged_sentences(self):
        plan=self.draft(240)
        n.prepare_long(self.p,plan)
        self.assertEqual(len(self.calls),10)
        before=[row['speech'] for row in plan]
        # A restarted session reloads the project without any binding on it.
        fresh=[]
        for row in plan:
            row=dict(row)
            for key in ('speech','spoken','voiceFrames'):
                row.pop(key,None)
            fresh.append(row)
        self.restart()
        self.calls.clear()
        n.prepare_long(self.p,fresh)
        self.assertEqual(self.calls,[])
        self.assertEqual([row['speech'] for row in fresh],before)
        for row in fresh:
            self.assertEqual(row['spoken'],row['label'])
            self.assertEqual(row['voiceFrames'],12)

    def test_restart_resynthesizes_only_the_edited_sentence(self):
        plan=self.draft(240)
        n.prepare_long(self.p,plan)
        self.restart()
        self.calls.clear()
        plan[137]['label']='改后第137句'
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[['改后第137句']])

    def test_restart_still_ignores_a_project_claim(self):
        raw=b'\0\1'*4800
        digest=hashlib.sha256(raw).hexdigest()
        (self.p/('speech-'+digest+'.pcm')).write_bytes(raw)
        n.prepare_long(self.p,[dict(id='idea0',label='已合成句',start=0,end=4)])
        self.restart()
        self.calls.clear()
        claim=[dict(id='idea0',label='另一句',start=0,end=4,
                    speech=digest,spoken='另一句',voiceFrames=12)]
        n.prepare_long(self.p,claim)
        self.assertEqual(self.calls,[['另一句']])
        self.assertNotEqual(claim[0]['speech'],digest)

    def test_ledger_needs_the_matching_take(self):
        plan=self.draft(2)
        n.prepare_long(self.p,plan)
        labels=[row['label'] for row in plan]
        for row in plan:
            (self.p/('speech-'+row['speech']+'.pcm')).unlink()
        self.restart()
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[labels])
        # A replaced take is never written over and never reused, even when
        # the replacement has the same usable size.
        for row in plan:
            (self.p/('speech-'+row['speech']+'.pcm')).write_bytes(b'\0\1'*4800)
        self.restart()
        self.calls.clear()
        with self.assertRaisesRegex(ValueError,'narration'):
            n.prepare_long(self.p,plan)

    def test_ledger_inside_a_project_is_never_used(self):
        with patch.object(n,'LEDGER',self.p/'bindings.json'):
            plan=self.draft(3)
            n.prepare_long(self.p,plan)
            self.assertFalse((self.p/'bindings.json').exists())
            self.restart()
            self.calls.clear()
            n.prepare_long(self.p,plan)
            self.assertEqual(self.calls,[[row['label'] for row in plan]])

    def test_ledger_must_be_a_private_regular_file(self):
        plan=self.draft(2)
        n.prepare_long(self.p,plan)
        labels=[row['label'] for row in plan]
        real=n.LEDGER
        # Bind each line to the other line's real take: what a project would
        # like to claim, and what only this tool's own record may decide.
        digests=[row['speech'] for row in plan]
        forged=self.store/'forged.json'
        forged.write_text(json.dumps(dict(format=n._LEDGER_FORMAT,
            model=list(n.FILES.values()),
            bindings={n._entry(self.p,t):d
                      for t,d in zip(labels,digests[::-1])})))
        real.unlink()
        os.symlink(forged,real)
        self.restart()
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[labels])
        self.assertTrue(real.is_symlink())
        # A second name for the same record is not this tool's either.
        real.unlink()
        self.restart()
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[labels])
        os.link(real,self.store/'copy.json')
        self.restart()
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[labels])

    def test_ledger_of_another_model_is_ignored(self):
        plan=self.draft(2)
        n.prepare_long(self.p,plan)
        data=json.loads(n.LEDGER.read_text('utf-8'))
        data['model']=['0'*64]*3
        n.LEDGER.write_text(json.dumps(data),'utf-8')
        self.restart()
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[[row['label'] for row in plan]])

    def test_ledger_stays_bounded(self):
        plan=self.draft(600)
        n.prepare_long(self.p,plan)
        self.assertLessEqual(len(self.calls),25)
        data=json.loads(n.LEDGER.read_text('utf-8'))
        self.assertLessEqual(len(data['bindings']),512)

    def test_ledger_write_never_follows_a_planted_scratch_link(self):
        plan=self.draft(2)
        n.prepare_long(self.p,plan)
        victim=self.store/'victim.bin'
        victim.write_bytes(b'keep me')
        real=n.LEDGER
        real.unlink()
        # The scratch name an attacker could predict, planted as a link.
        os.symlink(victim,real.with_name('%s.%d.tmp'%(real.name,os.getpid())))
        self.restart()
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[[row['label'] for row in plan]])
        self.assertEqual(victim.read_bytes(),b'keep me')
        self.assertTrue(real.is_file())
        self.assertEqual(json.loads(real.read_text('utf-8'))['format'],n._LEDGER_FORMAT)

    def test_ledger_write_cleans_only_its_own_scratch(self):
        plan=self.draft(2)
        n.prepare_long(self.p,plan)
        real=n.LEDGER
        keep=real.parent/'keep.txt'
        keep.write_text('mine')
        real.unlink()
        self.restart()
        self.calls.clear()
        with patch.object(n.os,'replace',side_effect=OSError):
            n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[[row['label'] for row in plan]])
        self.assertEqual(keep.read_text(),'mine')
        self.assertEqual([f.name for f in real.parent.glob('*.tmp')],[])
        self.assertFalse(real.exists())

    def test_oversized_ledger_is_not_read(self):
        plan=self.draft(2)
        n.prepare_long(self.p,plan)
        real=n.LEDGER
        data=json.loads(real.read_text('utf-8'))
        for i in range(4000):
            data['bindings']['%064x'%i]='0'*64
        real.write_text(json.dumps(data),'utf-8')
        self.assertGreater(real.stat().st_size,n._LEDGER_MAX_BYTES)
        self.restart()
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[[row['label'] for row in plan]])

    def test_bindings_are_scoped_to_one_work(self):
        plan=self.draft(2)
        n.prepare_long(self.p,plan)
        other=self.store/'other-work'
        other.mkdir()
        for row in plan:
            take=self.p/('speech-'+row['speech']+'.pcm')
            (other/take.name).write_bytes(take.read_bytes())
        self.restart()
        self.calls.clear()
        twin=[]
        for row in plan:
            row=dict(row)
            for key in ('speech','spoken','voiceFrames'):
                row.pop(key,None)
            twin.append(row)
        n.prepare_long(other,twin)
        self.assertEqual(self.calls,[[row['label'] for row in plan]])

    def test_ledger_parent_link_is_refused(self):
        plan=self.draft(2)
        n.prepare_long(self.p,plan)
        real=n.LEDGER
        moved=self.store/'elsewhere'
        os.rename(real.parent,moved)
        os.symlink(moved,real.parent)
        before=(moved/'bindings.json').read_bytes()
        self.restart()
        self.calls.clear()
        n.prepare_long(self.p,plan)
        self.assertEqual(self.calls,[[row['label'] for row in plan]])
        self.assertTrue(real.parent.is_symlink())
        self.assertEqual((moved/'bindings.json').read_bytes(),before)

    def test_cache_hit_needs_a_usable_take(self):
        plan=self.draft(1)
        n.prepare_long(self.p,plan)
        row=plan[0]
        real=n.LEDGER
        # 9598 bytes is even but under the floor; 21 bytes is odd.
        for bad in (b'\1\0'*4799,b'\1\0'*10+b'\1'):
            digest=hashlib.sha256(bad).hexdigest()
            (self.p/('speech-'+digest+'.pcm')).write_bytes(bad)
            data=json.loads(real.read_text('utf-8'))
            data['bindings'][n._entry(self.p,row['label'])]=digest
            real.write_text(json.dumps(data),'utf-8')
            self.restart()
            self.calls.clear()
            n.prepare_long(self.p,plan)
            self.assertEqual(self.calls,[[row['label']]])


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
        # Stereo s16: one voice frame is 1600 samples per channel, so a row
        # boundary sits at 3200 samples, which is 6400 bytes of the file.
        plain=np.frombuffer(clean,dtype='<i2')
        accented=np.frombuffer(fx,dtype='<i2')
        lo=lengths[0]*3200
        hi=lo+lengths[1]*3200
        self.assertEqual(lo*2,lengths[0]*6400)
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
