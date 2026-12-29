import unittest
import subprocess
from importlib.util import find_spec
from pathlib import Path

import screen_presence as sp
from test_studio_director import Director as Base


class Presence(unittest.TestCase):
    setUp=Base.setUp
    act=Base.act

    def test_isolated_detections(self):
        self.assertEqual(list(sp.spans(list(enumerate([True,False,True,True,False,True])))),[(2,3,2)])

    @unittest.skipUnless(find_spec('skimage'),'optional local classifier')
    def test_silent_video(self):
        import skimage
        pic=Path(skimage.__file__).parent/'data/astronaut.png'
        if not pic.exists():
            self.skipTest('NASA sample not installed')
        path=self.a/'silent.mp4'
        subprocess.run(['ffmpeg','-v','error','-loop','1','-framerate','6','-i',pic,'-t','8',
                        '-vf','drawbox=color=black:t=fill:enable=not(between(t\\,2\\,5))',
                        '-pix_fmt','yuv420p','-threads','2',path],check=True)
        d=self.act('scan')
        ref=next(r for r in d['refs'] if 'mp4' in r['label'])
        span=dict(id=ref['id'])
        d=self.act('chat',text='找人物入镜',refs=[span])
        events=d['dialog'][-1]['observations']
        self.assertEqual(len(events),1,events)
        event=events[0]
        self.assertTrue(ref['start']<=event['at']<=3 and 4<=event['end']<=ref['end'],event)
        self.assertFalse(event['invalid'])
        self.assertFalse(d['plan'])
        self.assertEqual(event['metric'],'presence')

del Base
