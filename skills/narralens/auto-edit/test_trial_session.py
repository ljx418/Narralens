"""Session boundaries. The importer has separate real-file fixtures."""
import json
from contextlib import nullcontext
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import Mock,patch

import narration_local
import studio_director as sd


class TrialSession(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.doc=dict(mode='knowledge',id='local',plan=[dict(
            label='手里这封信',id='idea1',mute=True,start=0,end=2)],
            revision='0123456789',dialog=[],brief='公开稿')
        self.importer=Mock()
        self.importer.TakeCheck.side_effect=lambda root:nullcontext({})
        self.importer.bind.side_effect=lambda root,rows,info:[
            dict(row,narrationImport={'test':1},voiceFrames=15) for row in rows]
        self.importer.verify.return_value=b'\x01\x00'*9600
        mock=patch.dict(sys.modules,narration_import=self.importer)
        mock.start()
        self.addCleanup(mock.stop)

    def say(self,text):
        return sd.propose(self.root,self.doc,dict(text=text))

    def stage(self):
        (self.root/'narration-receipt.json').write_text(json.dumps({'fixture':1}))
        self.say('预览已授权试配')
        self.assertNotIn('narrationImport',self.doc['plan'][0])
        self.assertIn('本机试配',str(self.doc['pending']['changes']))

    def apply(self):
        sd.confirm(self.root,self.doc,self.doc['pending'],'apply')

    def test_paper_accent_requires_confirmation_and_live_trial(self):
        with self.assertRaisesRegex(ValueError,'narration'):
            self.say('第1镜加入轻翻纸声')
        self.stage()
        self.apply()
        self.say('第1镜加入轻翻纸声')
        self.assertFalse(self.doc['plan'][0].get('paperAccent'))
        self.assertIn('轻翻纸',str(self.doc['pending']['changes']))
        self.apply()
        f=self.root/'fx.wav'
        narration_local.write(self.root,f,self.doc['plan'],[60])
        with wave.open(str(f)) as audio:
            self.assertEqual(audio.getnframes(),96000)
            self.assertTrue(any(audio.readframes(48000)))
            self.assertFalse(any(audio.readframes(48000)))
        self.say('第1镜去掉轻翻纸声')
        self.apply()
        self.assertNotIn('paperAccent',self.doc['plan'][0])
        self.importer.verify.side_effect=ValueError
        with self.assertRaisesRegex(ValueError,'trial expired'):
            sd.change(self.doc,'undo',self.root)

    def test_auto_match_does_not_guess(self):
        plan=[dict(id=str(i),label='同一句') for i in range(4)]
        def find(ids,text='同一句'):
            return sd.receipt_span(plan,dict(lines=[dict(id=i,text=text) for i in ids]))
        self.assertEqual(find(['1','2']),(1,3))
        for ids in [[],['3','2'],['0','2'],['0','0'],['4'],[True]]:
            with self.assertRaisesRegex(ValueError,'trial mismatch'):find(ids)
        with self.assertRaisesRegex(ValueError,'trial mismatch'):find(['2'],'改稿')
        plan[1]['id']='0'
        with self.assertRaisesRegex(ValueError,'trial mismatch'):find(['0'])

    def test_only_local_receipt(self):
        with self.assertRaisesRegex(ValueError,'trial missing'):
            sd.propose(self.root,self.doc,dict(text='预览已授权试配',receipt={'fake':1}))
        self.importer.bind.assert_not_called()

    def test_revoked_before_apply(self):
        self.stage()
        self.importer.verify.side_effect=ValueError
        with self.assertRaisesRegex(ValueError,'trial expired'):self.apply()
        self.assertEqual(self.doc['revision'],'0123456789')
        sd.confirm(self.root,self.doc,self.doc['pending'],'discard')

    def test_revoke_after_apply(self):
        self.stage()
        self.apply()
        path=self.root/'voice.wav'
        narration_local.write(self.root,path,self.doc['plan'],[60])
        with wave.open(str(path)) as wav:
            self.assertEqual(wav.getnframes(),96000)
            self.assertFalse(any(wav.readframes(4800)))
            self.assertEqual(wav.readframes(1),b'\1\0\1\0')
        with self.assertRaisesRegex(ValueError,'remove narration'):self.say('第1句改为错稿')
        with self.assertRaisesRegex(ValueError,'remove narration'):self.say('加入本机旁白')
        self.importer.verify.side_effect=ValueError
        with self.assertRaisesRegex(ValueError,'trial expired'):
            sd.produce(self.root,self.doc,dict(revision=self.doc['revision']))
        self.say('去掉本机旁白')
        self.apply()
        restored=self.doc['revision']
        with self.assertRaisesRegex(ValueError,'trial expired'):self.say('撤销')
        self.assertEqual(restored,self.doc['revision'])
        self.assertNotIn('narrationImport',self.doc['plan'][0])
        self.assertTrue(self.doc['history'][-1][0]['narrationImport'])

    def test_silent_removes_binding(self):
        self.stage()
        self.apply()
        self.say('静默改稿\n第1句改为另起一行。')
        self.apply()
        self.assertNotIn('narrationImport',self.doc['plan'][0])


class ImportIntegration(unittest.TestCase):
    def test_real_wav_and_authorization(self):
        import hashlib
        import studio
        import numpy as np
        with tempfile.TemporaryDirectory() as name:
            root=Path(name)
            folder=root/'speech-import'
            folder.mkdir()
            path=folder/'take.wav'
            with wave.open(str(path),'wb') as wav:
                wav.setparams((1,2,24000,0,'NONE',''))
                wav.writeframes((np.sin(np.arange(24000)/13)*12000).astype('<i2').tobytes())
            doc=dict(mode='knowledge',id='trial',brief='观点',revision='1234567890',
                     plan=[dict(id='idea0',label='开场',start=0,end=.3,mute=True)],
                     dialog=[],versions=[])
            line=dict(id='idea0',file=path.name,sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                      start=0,end=1,text='开场')
            receipt=dict(format='narralens.import@1',scope='local-preview',authorization='local',lines=[line])
            sd.fc.write(root/'narration-receipt.json',receipt)
            sd.propose(root,doc,dict(text='预览已授权试配'))
            sd.confirm(root,doc,doc['pending'],'apply')
            row=doc['plan'][0]
            self.assertEqual(row['voiceFrames'],39)
            self.assertAlmostEqual(row['end'],1.3)
            narration_local.write(root,root/'mix.wav',doc['plan'],[39])
            sd.fc.write(root/'project.json',doc)
            view=studio.info(root)
            self.assertIs(view['plan'][0]['narrationImport'],True)
            self.assertNotIn('take.wav',json.dumps(view))
            path.unlink()
            with self.assertRaisesRegex(ValueError,'trial expired'):
                sd.produce(root,doc,dict(revision=doc['revision']))

    def test_connected_slices_preserve_samples(self):
        import hashlib
        import numpy as np
        import narration_import
        with tempfile.TemporaryDirectory() as name:
            root=Path(name)
            folder=root/'speech-import'
            folder.mkdir()
            path=folder/'take.wav'
            samples=(np.cos(np.arange(96000)/17)*9000).astype('<i2').tobytes()
            with wave.open(str(path),'wb') as wav:
                wav.setparams((1,2,48000,0,'NONE',''))
                wav.writeframes(samples)
            digest=hashlib.sha256(path.read_bytes()).hexdigest()
            rows=[dict(id='a',label='开场',start=0,end=4),dict(id='b',label='收束',start=0,end=4)]
            lines=[dict(id=r['id'],file=path.name,sha256=digest,text=r['label'],start=a,end=b)
                   for r,a,b in zip(rows,[0,1.015],[1.015,2])]
            bound=narration_import.bind(root,rows,dict(format='narralens.import@1',
                    scope='local-preview',authorization='local',lines=lines))
            narration_local.align_takes(bound)
            lengths=[r['voiceFrames'] for r in bound]
            self.assertEqual(sum(lengths),69)
            with self.assertRaisesRegex(ValueError, 'overlap'):
                narration_import.bind(root, rows[1:], dict(format='narralens.import@1',
                    scope='local-preview', authorization='local', lines=[dict(lines[1], start=0.7)]),
                    retained=bound[:1])
            sd.fc.write(root/'narration-receipt.json', {})
            with self.assertRaisesRegex(ValueError, 'trial group'):
                sd.propose(root, dict(mode='knowledge', plan=bound, brief='', dialog=[], revision='v'),
                           dict(text='预览第2镜重配'))
            sd.check_imports(root,bound)
            narration_local.write(root,root/'out.wav',bound,lengths)
            with wave.open(str(root/'out.wav')) as w:
                self.assertEqual(w.getnframes(),69*1600)
                w.setpos(4800)
                self.assertEqual(np.frombuffer(w.readframes(96000),dtype='<i2')[::2].tobytes(),samples)
            # A continuous take spans the cut. Accent only the chosen frame range.
            bound[1]['paperAccent']=True
            narration_local.write(root,root/'accent.wav',bound,lengths)
            with wave.open(str(root/'out.wav')) as clean, wave.open(str(root/'accent.wav')) as fx:
                self.assertEqual(clean.getnframes(),fx.getnframes())
                boundary=lengths[0]*1600
                self.assertEqual(clean.readframes(boundary),fx.readframes(boundary))
                self.assertNotEqual(clean.readframes(48000),fx.readframes(48000))
                self.assertEqual(clean.readframes(96000),fx.readframes(96000))
            with self.assertRaises(ValueError):sd.check_imports(root,bound[::-1])
            bound[0]['end']+=1
            with self.assertRaises(ValueError):sd.check_imports(root,bound)

    def test_retake_range_only_and_revocation(self):
        import hashlib
        import numpy as np
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            folder = root / 'speech-import'
            folder.mkdir()
            doc = dict(mode='knowledge', id='trial', brief='演绎', revision='base',
                       plan=[dict(id=f'idea{i}', label=f'第{i}句', start=0, end=2, mute=True)
                             for i in range(3)], dialog=[], versions=[])
            def receipt(indices, offset):
                lines = []
                for i in indices:
                    row = doc['plan'][i]
                    path = folder / f'tone{i+offset}.wav'
                    with wave.open(str(path), 'wb') as w:
                        w.setparams((1, 2, 24000, 0, 'NONE', ''))
                        w.writeframes((np.sin(np.arange(24000 if not offset else 72000)/(8+i+offset))*9000).astype('<i2').tobytes())
                    lines.append(dict(id=row['id'], file=path.name, text=row['label'], start=0,
                                      end=3 if offset else 1, sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
                sd.fc.write(root/'narration-receipt.json', dict(format='narralens.import@1',
                            scope='local-preview', authorization='local', lines=lines))
            def say(text):
                sd.propose(root, doc, dict(text=text))
            def apply():
                sd.confirm(root, doc, doc['pending'], 'apply')
            receipt(range(3), 0)
            say('预览本次试配')
            apply()
            say('第2镜加入轻翻纸声')
            apply()
            old = doc['plan']
            receipt([1], 5)
            with self.assertRaisesRegex(ValueError, 'trial expired'):
                say('预览第1镜重配')
            with self.assertRaisesRegex(ValueError, 'stale'):
                sd.propose(root, doc, dict(text='预览第2镜重配', baseRevision='base'))
            with self.assertRaisesRegex(ValueError, 'stale'):
                sd.propose(root, doc, dict(text='预览本次试配', baseRevision='base'))
            say('预览本次试配')
            self.assertEqual(doc['plan'], old)
            self.assertEqual(len(doc['pending']['changes']), 1)
            apply()
            updated = doc['plan']
            self.assertEqual(updated[::2], old[::2])
            self.assertTrue(updated[1]['paperAccent'])
            self.assertGreater(updated[1]['end'], 3)
            sd.change(doc, 'undo', root)
            self.assertEqual(doc['plan'], old)
            sd.change(doc, 'redo', root)
            self.assertEqual(doc['plan'], updated)
            receipt([1], 0)
            say('预览第2镜重配')
            apply()
            self.assertEqual(doc['plan'][1]['end'], 2)
            sd.change(doc, 'undo', root)
            say('第2镜停留3.3秒')
            apply()
            self.assertNotIn('voiceBaseEnd', doc['plan'][1])
            say('预览第2镜重配')
            apply()
            self.assertEqual(doc['plan'][1]['end'], 3.3)
            updated = doc['plan']
            receipt([1, 2], 8)
            say('预览第2至3镜重配')
            (folder/'tone0.wav').unlink()
            with self.assertRaisesRegex(ValueError, 'trial expired'):
                apply()
            self.assertEqual(doc['plan'], updated)
