import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import illustrated_chapter as chapter


class Revision(TestCase):
    def test_cached_old_revision_without_running_old_code(self):
        with TemporaryDirectory() as tmp:
            base=Path(tmp).resolve()/'.narralens'
            work=base/'idea'/'work'
            script=Path(chapter.__file__).with_name('mail-scene.js')
            old=chapter.fc.sha(script)
            edit=dict(collection='knowledge',shots=[dict(chapter=1,mute=True,scene='mail',
                       sceneCopy='发送',frames=90,sceneVersion=old)])
            probe=json.dumps(dict(streams=[dict(width=1920,height=1080,r_frame_rate='30/1',nb_frames='90')]))
            def prepare(name,**opts):
                dest=work/name
                dest.mkdir(parents=True)
                return chapter.prepare(dest,edit,**opts)[0][0]
            def render(args,check):
                (args[-1]/'chapter.mp4').write_bytes(b'original')
            sha=chapter.fc.sha
            with patch.object(chapter.sp,'check_output',return_value=probe), patch.object(
                    chapter.sp,'run',side_effect=render) as run:
                self.assertEqual(prepare('one').read_bytes(),b'original')
                self.assertTrue(chapter.prepare(work/'probe',edit,probe_only=True))
                self.assertFalse((work/'probe').exists())
                self.assertEqual(prepare('cached',cache_only=True).read_bytes(),b'original')
                with patch.object(chapter.fc,'sha',side_effect=lambda p:'a'*64 if p==script else sha(p)):
                    self.assertEqual(prepare('two').read_bytes(),b'original')
                    next((base/'scene-cache').glob('*.mp4')).write_bytes(b'bad')
                    with self.assertRaisesRegex(ValueError,'stale'):prepare('three')
                    edit['shots'][0]['sceneCopy']='不同文案'
                    with self.assertRaisesRegex(ValueError,'stale'):prepare('four')
                self.assertFalse(chapter.prepare(work/'probe',edit,probe_only=True))
                with self.assertRaisesRegex(ValueError,'chapter cache expired'):
                    prepare('no-fallback',cache_only=True)
                run.assert_called_once()

    def test_standalone_cue_never_replaces_neighboring_paper(self):
        with TemporaryDirectory() as tmp:
            dest=Path(tmp)
            single=dict(chapter=1,mute=True,scene='door',artCue='门把停顿',sceneCopy='旁白',frames=90)
            edit=dict(collection='knowledge',shots=[dict(chapter=1),single,dict(chapter=1)])
            probe=json.dumps(dict(streams=[dict(width=1920,height=1080,r_frame_rate='30/1',nb_frames='90')]))
            def render(args,check):
                self.assertEqual(json.loads((args[-1]/'copy.json').read_text())['artCue'],'门把停顿')
                (args[-1]/'chapter.mp4').write_bytes(b'preview')
            with patch.object(chapter.sp,'check_output',return_value=probe),patch.object(chapter.sp,'run',side_effect=render):
                self.assertEqual(list(chapter.prepare(dest,edit)),[1])
                single['artCue']='unknown'
                with self.assertRaisesRegex(ValueError,'scene'):
                    chapter.prepare(dest,edit,probe_only=True)
