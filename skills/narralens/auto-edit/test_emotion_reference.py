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
    def test_directions_are_local_and_cut_specific(self):
        doc = dict(id='p', revision='r', mode='knowledge', brief='依据',
                   plan=[dict(id='s1', label='开头。'), dict(id='s2', label='收尾。')])
        def say(text, rev='r'):
            studio.director.propose(None,doc,dict(text=text,baseRevision=rev))
        say('第1至2镜配音用温暖')
        say('第2镜配音用温暖，读法：不要改语速，轻一点。')
        notes = ref.active_directions(json.loads(json.dumps(doc)))
        self.assertIsNone(notes['1']['instruction'])
        self.assertEqual(notes['2']['instruction'], '不要改语速，轻一点。')
        for change in (dict(id='q'),dict(revision='v'),dict(brief='新依据'),
                       dict(plan=[dict(id='s1',label='改写。'),doc['plan'][1]])):
            self.assertFalse(ref.active_directions({**doc,**change}))
        with self.assertRaises(ValueError):
            say('撤回本版配音安排','old')
        self.path.write_text(json.dumps(dict(format='draqiva.emotion@1',revision=1,
                                             speaker_id='demo_01',takes=[self.row])))
        with patch.object(ref,'recorder_root',return_value=self.path.parent.parent):
            def jobs(end=2):
                return ref.reference_jobs(doc,'demo_01',1,end,'model','trial')
            self.assertEqual(jobs()[1]['instruction'],notes['2']['instruction'])
            whole=jobs()
            tail=ref.reference_jobs(doc,'demo_01',2,2,'model','trial')
            self.assertEqual(jobs(1)+tail,whole)
            self.assertEqual(tail[0]['run_id'],'trial-2')
            missing={**doc,'dialog':[]}
            studio.director.propose(None,missing,dict(text='第2镜配音用温暖',baseRevision='r'))
            with self.assertRaisesRegex(ValueError,'voice cue'):
                ref.reference_jobs(missing,'demo_01',1,2,'model','trial')
            self.row['revoked']=True
            self.path.write_text(json.dumps(dict(format='draqiva.emotion@1',revision=2,
                                                 speaker_id='demo_01',takes=[self.row])))
            with self.assertRaises(ValueError):
                jobs()
        say('撤回本版配音安排')
        self.assertFalse(ref.active_directions(doc))

    def test_partial_withdrawal_survives_replay(self):
        doc=dict(id='p', revision='r', mode='knowledge', brief='依据',
                 plan=[dict(id=str(i), label='台词') for i in range(4)])
        def say(text,rev='r'):
            studio.director.propose(None,doc,dict(text=text,baseRevision=rev))
        say('第1至4镜配音用温暖')
        before=ref.active_directions(doc)
        say('撤回第2至3镜配音安排')
        for text,rev in [('撤回第2镜配音安排','r'),('撤回第1镜配音安排','old'),
                         ('撤回第4至2镜配音安排','r'),('撤回第4至5镜配音安排','r')]:
            with self.assertRaises(ValueError):say(text,rev)
        self.assertIsNone(ref.direction(doc,'不要撤回第1镜配音安排'))
        self.assertEqual(len(doc['dialog']),2)
        self.assertEqual(ref.active_directions(json.loads(json.dumps(doc))),
                         {k:before[k] for k in ('1','4')})
        say('第2至3镜配音用温暖')
        self.assertEqual(ref.active_directions(doc),before)

    def test_reference_direction_exactness(self):
        cue = dict(emotion='warm', instruction='放轻。')
        ref.check_direction(cue,'warm',ref._hash('放轻。'))
        for mood, note in [('neutral','放轻。'),('warm','放轻'),('warm','')]:
            with self.assertRaises(ValueError):
                ref.check_direction(cue,mood,ref._hash(note))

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
        self.row.update(revoked=True,selected=False)
        self.save()
        self.assertEqual(ref.inspect(self.path)['available'], [])

    def test_copy_reports_categories_but_never_live(self):
        with patch.object(ref,'recorder_root',return_value=self.path.parent.parent):
            self.assertFalse(ref.inspect(self.path)['live'])
            doc=json.loads(self.path.read_text())
            doc['speaker_id']='demo_01'
            self.path.write_text(json.dumps(doc))
            self.assertTrue(ref.inspect(self.path)['live'])
        for location in (self.path.parent,self.path.parent/'absent'):
            with patch.object(ref,'recorder_root',return_value=location):
                result=ref.inspect(self.path)
                self.assertFalse(result['live'])
                self.assertIn('仅核对文件',result['message'])
                self.assertNotIn('demo_01',str(result))
                with self.assertRaises((ValueError,OSError)):
                    ref._resolve(self.path,'warm','reference')

    def test_preflight_and_production_reject_same_invalid_rows(self):
        with patch.object(ref,'recorder_root',return_value=self.path.parent.parent):
            for change in (dict(text='口播<|控制'),dict(text='字'*501),dict(revoked=True),
                           dict(version=0),dict(intensity=True)):
                self.path.write_text(json.dumps(dict(format='draqiva.emotion@1',revision=1,
                    speaker_id='demo_01',takes=[dict(self.row,**change)])))
                with self.assertRaises(ValueError):ref.inspect(self.path)
                with self.assertRaises(ValueError):ref._resolve(self.path,'warm','reference')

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

    def direct(self):
        return ref.direct_plan(self.path.parent.parent,
            [dict(id='line1',label=self.row['text'],start=0,end=2,mute=True)],
            self.path,[self.row['emotion']])

    def test_live_direct_recheck(self):
        import narration_import as ni
        root=self.path.parent.parent
        self.row['scopes'].update(direct=True,reference=False)
        with wave.open(str(self.wav),'wb') as w:
            w.setparams((1,2,24000,0,'NONE','NONE'))
            w.writeframes(bytes(range(240))*240)
        self.row['sha256']=hashlib.sha256(self.wav.read_bytes()).hexdigest()
        self.row['id']='take_'+'c'*32
        self.row['file']=self.row['id']+'.wav'
        self.wav=self.wav.rename(self.path.parent/self.row['file'])
        def save(rev):
            self.path.write_text(json.dumps(dict(format='draqiva.emotion@1',
                revision=rev,speaker_id=self.path.parent.name,takes=[self.row])))
        save(1)
        with patch.object(ref,'recorder_root',return_value=root):
            item=self.direct()[0]
            self.assertTrue(ni.verify(root,item))
            with ni.TakeCheck(root) as cache:
                ni.verify(root,item,_decoded=cache)
                for delta in [dict(selected=False),dict(revoked=True),dict(scopes=dict(self.row['scopes'],direct=False,reference=True))]:
                    with patch.dict(self.row,delta):
                        save(1)
                        with self.assertRaises(ValueError):ni.verify(root,item,_decoded=cache)
                        with self.assertRaises(ValueError):self.direct()
                save(2)
                with self.assertRaises(ValueError):ni.verify(root,item,_decoded=cache)
                updated=self.direct()[0]
                self.assertNotEqual(item['narrationImport']['authorization'],updated['narrationImport']['authorization'])
                self.assertTrue(ni.verify(root,updated))
                with self.assertRaises(ValueError):ni.verify(root,item)
                self.path.unlink()
                with self.assertRaises(ValueError):ni.verify(root,item,_decoded=cache)

    def test_refuse_http_path_and_missing_direct_grant(self):
        with patch.object(studio,'choose_file') as choose:
            with self.assertRaises(ValueError):
                studio.desk('direct-take',dict(id='abc',path=str(self.path),revision='r',moods=['warm']))
            choose.assert_not_called()
        with patch.object(ref,'recorder_root',return_value=self.path.parent.parent):
            self.path.write_text(json.dumps(dict(format='draqiva.emotion@1',
                revision=1,speaker_id=self.path.parent.name,takes=[self.row])))
            with self.assertRaises(ValueError):self.direct()
        self.assertFalse((self.path.parent.parent/'speech-import').exists())

    def test_two_lines_atomic_proposal_and_revocation_at_confirmation(self):
        import studio_director as director
        root=self.path.parent.parent
        rows=[]
        for i,mood in enumerate(['warm','curious']):
            key='take_'+str(i)*32
            audio=self.path.parent/(key+'.wav')
            with wave.open(str(audio),'wb') as f:
                f.setparams((1,2,24000,0,'NONE','NONE'))
                f.writeframes(bytes(range(240))* (240+i*10))
            rows.append(dict(self.row,id=key,file=audio.name,text='测试'+str(i),emotion=mood,
                scopes=dict(self.row['scopes'],direct=True),sha256=hashlib.sha256(audio.read_bytes()).hexdigest()))
        doc=dict(format='draqiva.emotion@1',revision=4,speaker_id=self.path.parent.name,takes=rows)
        self.path.write_text(json.dumps(doc))
        plan=[dict(id='idea'+str(i),label=r['text'],start=0,end=4,mute=True) for i,r in enumerate(rows)]
        with patch.object(ref,'recorder_root',return_value=root):
            for moods in [['warm','warm'],['warm','serious'],['curious','warm']]:
                with self.assertRaises(ValueError):ref.direct_plan(root,plan,self.path,moods)
            self.assertFalse((root/'speech-import').exists())
            result=ref.direct_plan(root,plan,self.path,['warm','curious'])
            director.check_imports(root,result)
            state=dict(mode='knowledge',revision='base',plan=plan,brief='',dialog=[])
            director.stage(root,state,dict(state,revision='new',plan=result),dict(preview=True),dict(message='测试'))
            rows[1].update(selected=False,revoked=True)
            doc['revision']+=1
            self.path.write_text(json.dumps(doc))
            with self.assertRaisesRegex(ValueError,'trial expired'):
                director.confirm(root,state,state['pending'],'apply')
            self.assertEqual(state['revision'],'base')
            self.assertEqual(state['plan'],plan)

    def test_reference_output_tracks_source_script_and_grant(self):
        import io
        import narration_import as ni
        root = self.path.parent.parent
        plan = [dict(id=f's{i}', label=f'新句{i}', start=i*2, end=i*2+2) for i in range(2)]
        def save(revision):
            self.path.write_text(json.dumps(dict(format='draqiva.emotion@1',
                revision=revision, speaker_id=self.path.parent.name, takes=[self.row])))
        def output(i):

            data = io.BytesIO()
            with wave.open(data, 'wb') as f:
                f.setparams((1, 2, 24000, 0, 'NONE', 'NONE'))
                f.writeframes(bytes(range(200)) * (150+i))
            audio = data.getvalue()
            return audio, dict(format='draqiva.reference@1', scope='local-preview',
                speaker_id='demo_01', take_id='test', revision=json.loads(self.path.read_text())['revision'],
                emotion='warm', handoff_sha256=hashlib.sha256(self.path.read_bytes()).hexdigest(),
                text_sha256=ref._hash(plan[i]['label']), instruction_sha256=ref._hash(''),
                shot_id=plan[i]['id'], model_id='fixture', run_id=f'test{i}',
                wav_sha256=hashlib.sha256(audio).hexdigest())
        save(1)
        with patch.object(ref, 'recorder_root', return_value=root):
            pair = [output(0), output(1)]
            with self.assertRaises(ValueError):
                ref.stage_synthesis(root, plan, reversed(pair), grant='test')
            with self.assertRaises(ValueError):
                ref.stage_synthesis(root, plan[:1], [(self.wav.read_bytes(), dict(pair[0][1], wav_sha256=self.row['sha256']))], grant='test')
            for change in [dict(scope='public'), dict(revision=True), dict(wav_sha256='0'*64),
                           dict(text_sha256='0'*64), dict(extra='bad'), dict(model_id='../')]:
                with self.assertRaises(ValueError):
                    ref.stage_synthesis(root, plan[:1], [(pair[0][0], dict(pair[0][1], **change))], grant='test')
            workspace=root/'.narralens'
            workspace.mkdir()
            (workspace/'write.lock').touch()
            doc=dict(id='demo',mode='knowledge',revision='v1',plan=plan)
            (workspace/'project.json').write_text(json.dumps(doc))
            for i,(audio,record) in enumerate(pair):
                (root/f'{i}.wav').write_bytes(audio)
                (root/f'{i}.json').write_text(json.dumps(record))
            with patch.object(studio,'project',return_value=workspace):
                def deliver(names,revision='v1'):
                    return ref.deliver('demo',revision,root,names)
                self.assertEqual(deliver(['0','1']),(1,2))
                marker=workspace/'narration-receipt.json'
                before=marker.stat().st_ino,marker.read_bytes()
                self.assertEqual(deliver(['0','1']),(1,2))
                with (workspace/'write.lock').open('a') as lock:
                    studio._lock(lock)
                    with self.assertRaisesRegex(ValueError,'busy'):deliver(['0','1'])
                for names in [['1','0'],['0'],['0','0'],['../0','1']]:
                    with self.assertRaises(ValueError):deliver(names)
                with self.assertRaisesRegex(ValueError,'stale'):deliver(['0','1'],'v0')
                self.assertEqual(before,(marker.stat().st_ino,marker.read_bytes()))
                self.assertEqual(json.loads((workspace/'project.json').read_text()),doc)
            receipt = ref.stage_synthesis(root, plan, pair, grant='test')
            rows = ni.bind(root, plan, receipt)
            for grant in ['ordinary', 'dqs-other']:
                with self.assertRaises(ValueError):
                    ni.bind(root, plan, dict(receipt, authorization=grant))
            with self.assertRaises(ValueError):
                ni.verify(root, dict(rows[0], id='else'))
            with ni.TakeCheck(root) as cache:
                for item in rows:
                    self.assertTrue(ni.verify(root, item, _decoded=cache))
                save(2)
                with self.assertRaises(ValueError):
                    ref.stage_synthesis(root, plan, pair, grant='test')
                for item in rows:
                    with self.assertRaises(ValueError):
                        ni.verify(root, item, _decoded=cache)
                renewed = ref.stage_synthesis(root, plan, [output(0), output(1)], grant='test')
                self.assertNotEqual(renewed, receipt)
                self.assertTrue(ni.verify(root, ni.bind(root, plan, renewed)[0]))
                with self.assertRaises(ValueError):
                    ni.verify(root, rows[0])
                self.row['scopes'].update(direct=True, reference=False)
                save(1)
                with self.assertRaises(ValueError):
                    ref.stage_synthesis(root, plan, [output(0), output(1)], grant='test')
                with self.assertRaises(ValueError):
                    ni.verify(root, rows[0], _decoded=cache)
