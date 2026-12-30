import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import wave

import emotion_reference as ref
import studio


class Reference(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        folder = Path(tmp.name) / 'demo_01'
        folder.mkdir()
        self.path = folder / 'handoff.json'
        self.wav = folder / 'test.wav'
        with wave.open(str(self.wav), 'wb') as f:
            f.setparams((1, 2, 24000, 0, 'NONE', 'NONE'))
            f.writeframes(bytes(range(240)) * 100)
        self.row = dict(id='test', speaker_id=folder.name, text='不进网页', emotion='warm',
                        intensity=1, version=1, consent=True, file=self.wav.name, selected=True, revoked=False,
                        scopes={k:k=='reference' for k in ref.SCOPES},
                        sha256=hashlib.sha256(self.wav.read_bytes()).hexdigest())
        self.save()

    def save(self):
        self.path.write_text(json.dumps(dict(format='draqiva.emotion@1', revision=1,
                                              takes=[self.row])))

    def test_live_check(self):
        report = ref.inspect(self.path)
        self.assertEqual(report['available'], ['温暖'])
        for key in ('speaker_id','file','sha256','text'):
            self.assertNotIn(self.row[key], str(report))
        self.row['revoked'] = True
        self.save()
        self.assertEqual(ref.inspect(self.path)['available'], [])

    def test_recorder_vocabulary(self):
        for key, name in zip(('neutral','warm','curious','bright','serious','reflective'),
                             ('平静','温暖','好奇','轻快','郑重','沉思'),strict=True):
            self.row['emotion']=key
            self.save()
            report=ref.inspect(self.path)
            self.assertEqual(report['available'],[name])
            self.assertIn(name,report['message'])

    def test_direct_is_not_reference(self):
        self.row['scopes'].update(reference=False, direct=True)
        self.save()
        self.assertEqual(ref.inspect(self.path)['available'], [])

    def test_damage(self):
        self.wav.write_bytes(b'x')
        with self.assertRaisesRegex(ValueError, 'emotion invalid'):
            ref.inspect(self.path)

    def test_path_state_and_identity(self):
        for k,v in [('file','../test.wav'),('selected',1),('consent',False),('revoked','false'),('speaker_id','else')]:
            with patch.dict(self.row,{k:v}):
                self.save()
                with self.assertRaises(ValueError):
                    ref.inspect(self.path)

    def test_browser_cannot_select_path(self):
        with patch.object(studio, 'choose_file') as choose:
            with self.assertRaises(ValueError):
                studio.desk('emotion', dict(id='abc', path=str(self.path)))
            choose.assert_not_called()

    def test_recorder_only_reveals_known_file(self):
        here = self.path.parent / 'repo/skills/narralens/auto-edit'
        rec = self.path.parent / 'Draqiva/recorder/Open-Recorder.cmd'
        rec.parent.mkdir(parents=True)
        with patch.object(studio,'HERE',here), patch.object(studio,'project',return_value=self.path.parent), \
             patch.object(studio.fc,'read',return_value=dict(id='abc',mode='knowledge')), \
             patch.object(studio.subprocess,'check_output',return_value='fixture') as convert, \
             patch.object(studio.subprocess,'Popen') as reveal:
            with self.assertRaises(ValueError):
                studio.desk('recorder',dict(id='abc',path='x'))
            self.assertIn('未找到',studio.desk('recorder',dict(id='abc'))['message'])
            reveal.assert_not_called()
            rec.touch()
            studio.desk('recorder',dict(id='abc'))
            convert.assert_called_once_with(['wslpath','-w',rec],text=True)
            reveal.assert_called_once_with(['explorer.exe','/select,','fixture'])
