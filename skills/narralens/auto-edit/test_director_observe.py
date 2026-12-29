from test_studio_director import Director as _Base
import unittest
import subprocess
import studio as s
import folder_cut as fc


class Observe(unittest.TestCase):
    setUp=_Base.setUp
    act=_Base.act

    def test_local_motion_separates_pan_and_hard_cut(self):
        import numpy as np
        from perception_local import local_peaks
        path=self.a/'平移和局部运动.mp4'
        rng=np.random.default_rng(123)
        texture=rng.integers(0,256,(192,192),dtype=np.uint8)
        frames=[]
        for i in range(36):
            f=np.roll(texture,2*i,axis=1)
            if i>=12:f=255-f
            if i>=24:f[50:142,50:142]=np.roll(texture[50:142,50:142],4*i,axis=0)
            frames.append(f)
        subprocess.run(['ffmpeg','-v','error','-f','rawvideo','-s','192x192','-pix_fmt','gray',
                        '-r','6','-i','-','-threads','1',path],input=np.stack(frames).tobytes(),check=True)
        n,peaks=local_peaks(path,0,6)
        self.assertEqual(n,36)
        self.assertEqual(len(peaks),1)
        self.assertGreaterEqual(peaks[0][0],4)
        d=self.act('scan')
        ref=next(r for r in d['refs'] if 'mp4' in r['label'])
        d=self.act('chat',text='找局部运动',refs=[dict(id=ref['id'],start=1,end=6)])
        events=d['dialog'][-1]['observations']
        self.assertEqual(len(events),1)
        self.assertTrue(4<=events[0]['at']<=events[0]['end']<=6)

    def test_real_window(self):
        path=self.a/'画面.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=384x216:rate=30:duration=8',
                        '-vf','negate=enable=gte(t\\,4)','-threads','2',path],check=True)
        d=self.act('scan')
        ref=next(r for r in d['refs'] if 'mp4' in r['label'])
        span=dict(id=ref['id'],start=2,end=6)
        before=fc.sha(path)
        d=self.act('chat',text='找画面变化',refs=[span])
        events=d['dialog'][-1]['observations']
        self.assertTrue(any(abs(x['at']-4)<.4 for x in events),events)
        self.assertTrue(all(2<=x['start']<=x['at']<x['end']<=6 and not x['invalid'] for x in events))
        self.assertEqual(d['plan'],[])
        self.assertEqual(fc.sha(path),before)
        fc.write(self.a/'.narralens/notes.json',dict(notes=[dict(media=ref['id'],decision='exclude')]))
        self.assertTrue(s.info(self.a/'.narralens')['dialog'][-1]['observations'][0]['invalid'])
        with self.assertRaisesRegex(ValueError,'excluded'):
            self.act('chat',text='找画面变化',refs=[span])

    def test_scoped(self):
        r=dict(id='f-1',label='咀嚼声.mp4',start=2,end=6)
        events=[dict(id='f-1',sourceEpoch=e,at=t,label='亮度变化') for e,t in [('old',5),('new',3),('new',6)]]
        d=dict(source='new',dialog=[dict(observations=events)])
        scoped=s.director.scoped_evidence(d,[r],set())
        self.assertEqual(scoped,[dict(区间='2秒至6秒',采样变化=['3秒亮度变化'])])
        with self.assertRaisesRegex(ValueError,'excluded'):
            s.director.scoped_evidence(d,[r],{'f'})

    def test_fallback_is_not_plan(self):
        from unittest.mock import patch
        d=dict(mode='knowledge',plan=[],source=None)
        with patch.object(s.director,'references',return_value=[]),patch.object(s.director,'ask',
                return_value=dict(answer='缺少依据\n请核实',grounding=dict(fallback=True))):
            s.director.chat(self.a/'.narralens',d,dict(text='讲讲为什么'))
        self.assertFalse(d['plan'])
        self.assertTrue(d['dialog'][0]['engine']['grounding']['fallback'])

    def test_photo(self):
        with self.assertRaisesRegex(ValueError,'select video'):
            self.act('chat',text='找画面变化',refs=[self.d['refs'][0]])


del _Base


class PictureIndex(unittest.TestCase):
    def ranges(self,spans):
        source=dict(source_id='sample',probe=dict(time_base='1/90000'),
                    segments=[dict(start_pts=a,end_pts=b) for a,b in spans])
        return [(r['start_pts'],r['end_pts']) for r in fc.picture_ranges(source,540000)]

    def test_continuous_cut(self):
        self.assertEqual(self.ranges([(360000,540000),(0,360000)]),[(0,360000),(360000,540000)])
        self.assertEqual(self.ranges([(0,360000),(330000,600000)]),[(0,360000),(360000,540000)])

    def test_missing_tick_blocked(self):
        for spans in ([],[(1,540000)],[(0,539999)],[(0,360000),(360001,540000)]):
            with self.assertRaisesRegex(ValueError,'picture index gap'):
                self.ranges(spans)
