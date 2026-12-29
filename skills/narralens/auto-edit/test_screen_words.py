from importlib.util import find_spec
import subprocess
import unittest
from test_studio_director import Director as _Base
import screen_words
import studio as studio
import folder_cut as fc


class Words(unittest.TestCase):
    setUp=_Base.setUp
    act=_Base.act

    def test_agreement(self):
        self.assertEqual(list(screen_words.changes([
            (1,{'alone':.99}), (2,{'first':.91}), (3,{'first':.95}),
            (4,{'first':.96})])),[(2,'first',.91)])

    @unittest.skipUnless(find_spec('rapidocr_onnxruntime'),'optional offline OCR')
    def test_no_audio(self):
        path=self.a/'silent.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=white:size=960x540:rate=10:duration=6',
                        '-vf',"drawtext=text=COFFEE:fontsize=84:x=230:y=200:enable='lt(t,3)',"
                        "drawtext=text=GARDEN:fontsize=84:x=230:y=200:enable='gte(t,3)'",
                        '-threads','2',path],check=True)
        d=self.act('scan')
        ref=next(r for r in d['refs'] if 'mp4' in r['label'])
        span=dict(id=ref['id'],start=0,end=6)
        d=self.act('chat',text='找画面文字',refs=[span])
        events=d['dialog'][-1]['observations']
        self.assertEqual(len(events),2,events)
        for i,w in enumerate(['COFFEE','GARDEN']):
            self.assertIn(w,events[i]['label'])
            self.assertTrue(i*3<=events[i]['at']<(i+1)*3)
        self.assertEqual(studio.director.scoped_evidence(d,[span],set())[0]['采样变化'],[])
        self.assertFalse(d['plan'])
        fc.write(self.a/'.narralens/notes.json',dict(notes=[dict(media=ref['id'],decision='exclude')]))
        self.assertTrue(all(x['invalid'] for x in studio.info(self.a/'.narralens')['dialog'][-1]['observations']))
        with self.assertRaisesRegex(ValueError,'excluded'):
            self.act('chat',text='找画面文字',refs=[span])

del _Base
