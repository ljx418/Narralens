"""Desensitized checks for the preview proxy. Synthetic lavfi fixtures only."""
import subprocess as sp
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

import preview_codec as pc


def _source(path, seconds=3.0, audio=True, codec='libx264', pix_fmt='yuv420p', extra=()):
    cmd=['ffmpeg','-v','error','-nostdin','-y','-f','lavfi','-i',
         f'testsrc=size=320x240:rate=30:duration={seconds}']
    if audio:
        cmd+=['-f','lavfi','-i',f'sine=frequency=440:duration={seconds}']
    cmd+=['-c:v',codec,'-preset','ultrafast','-pix_fmt',pix_fmt,*extra]
    if audio:cmd+=['-c:a','aac']
    cmd+=[str(path)]
    sp.run(cmd,check=True)
    return path


def _gray(path):
    raw=sp.check_output(['ffmpeg','-v','error','-nostdin','-i',str(path),'-frames:v','1',
                        '-f','rawvideo','-pix_fmt','gray','-'])
    video=pc._video(pc._probe(path))
    return np.frombuffer(raw,np.uint8).reshape(int(video['height']),int(video['width']))


def _content_ratio(path):
    frame=_gray(path)
    cols=np.where((frame>24).any(axis=0))[0]
    rows=np.where((frame>24).any(axis=1))[0]
    return (cols[-1]-cols[0]+1)/(rows[-1]-rows[0]+1)


class Preview(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.src=_source(self.root/'clip.mp4')
        self.dest=self.root/'out.mp4'
        self.before=self.src.read_bytes()

    def test_software_plan_keeps_range_audio_and_integer_progress(self):
        seen=[]
        with patch.object(pc,'_hardware_ready',return_value=False):
            plan=pc.make(self.src,self.dest,0.0,1.0,True,seen.append,lambda: False)
        self.assertEqual(plan,'software')
        info=pc._probe(self.dest)
        self.assertIsNotNone(pc._video(info))
        self.assertIsNotNone(pc._audio(info))
        self.assertLessEqual(float(info['format']['duration']),1.0+pc.SLACK)
        self.assertTrue(all(isinstance(p,int) and 0<=p<=100 for p in seen))
        self.assertEqual(seen,sorted(seen))
        self.assertEqual(seen[-1],100)
        self.assertEqual(self.src.read_bytes(),self.before)

    def test_software_keeps_aspect_with_letterbox(self):
        with patch.object(pc,'_hardware_ready',return_value=False):
            plan=pc.make(self.src,self.dest,0.5,1.0,False,None,None)
        self.assertEqual(plan,'software')
        video=pc._video(pc._probe(self.dest))
        self.assertEqual((int(video['width']),int(video['height'])),(960,540))
        self.assertAlmostEqual(_content_ratio(self.dest),320/240,delta=0.03)

    def test_hardware_keeps_aspect_without_stretching(self):
        if not pc._hardware_ready():
            self.skipTest('no NVDEC, scale_cuda or NVENC on this host')
        plan=pc.make(self.src,self.dest,0.5,1.0,False,None,None)
        self.assertEqual(plan,'nvenc')
        video=pc._video(pc._probe(self.dest))
        self.assertLessEqual(int(video['width']),960)
        self.assertLessEqual(int(video['height']),540)
        self.assertAlmostEqual(int(video['width'])/int(video['height']),320/240,delta=0.02)

    def test_rotation_is_adapted_on_the_software_plan(self):
        base=_source(self.root/'rot-base.mp4',seconds=2.0,audio=False)
        rot=self.root/'rot.mp4'
        sp.run(['ffmpeg','-v','error','-nostdin','-y','-display_rotation:v:0','90','-i',str(base),
                '-c','copy',str(rot)],check=True)
        self.assertNotEqual(pc._rotation(pc._video(pc._probe(rot))),0)
        plan=pc.make(rot,self.dest,0.5,1.0,False,None,None)
        self.assertEqual(plan,'software')
        self.assertAlmostEqual(_content_ratio(self.dest),240/320,delta=0.03)

    def test_hdr_uses_tone_mapping_or_is_refused(self):
        hdr=_source(self.root/'hdr.mp4',seconds=2.0,audio=False,codec='libx265',
                   pix_fmt='yuv420p10le',
                   extra=('-color_primaries','bt2020','-color_trc','smpte2084',
                          '-colorspace','bt2020nc'))
        self.assertTrue(pc._hdr(pc._video(pc._probe(hdr))))
        with patch.object(pc,'_tonemap_ready',return_value=False):
            with self.assertRaises(ValueError) as caught:
                pc.make(hdr,self.dest,0.0,1.0,False,None,None)
            self.assertEqual(str(caught.exception),'HDR source needs tone mapping')
        self.assertFalse(self.dest.exists())
        if not pc._tonemap_ready():
            self.skipTest('this build has no zscale and tonemap chain')
        plan=pc.make(hdr,self.dest,0.0,1.0,False,None,None)
        self.assertEqual(plan,'hdr')
        video=pc._video(pc._probe(self.dest))
        self.assertEqual(video['pix_fmt'],'yuv420p')
        self.assertNotIn(video.get('color_transfer'),('smpte2084','arib-std-b67'))

    def test_verify_rejects_short_unauthorized_and_missing_audio(self):
        quiet=dict(format=dict(duration='1.0'),streams=[dict(codec_type='video',codec_name='h264')])
        loud=dict(format=dict(duration='1.0'),streams=[dict(codec_type='video',codec_name='h264'),
                                                          dict(codec_type='audio',codec_name='aac')])
        short=dict(format=dict(duration='0.4'),streams=[dict(codec_type='video',codec_name='h264')])
        over=dict(format=dict(duration='3.0'),streams=[dict(codec_type='video',codec_name='h264')])
        with patch.object(pc,'_probe',return_value=quiet):
            pc._verify(self.dest,1.0,False,True)
        for info,why in [(short,'shorter'),(loud,'unauthorized'),(over,'exceeds')]:
            with patch.object(pc,'_probe',return_value=info):
                with self.assertRaises(ValueError) as caught:
                    pc._verify(self.dest,1.0,False,True)
                self.assertIn(why,str(caught.exception))
        with patch.object(pc,'_probe',return_value=quiet):
            with self.assertRaises(ValueError) as caught:
                pc._verify(self.dest,1.0,True,True)
            self.assertIn('lost its audio',str(caught.exception))

    def test_sound_false_writes_no_audio(self):
        with patch.object(pc,'_hardware_ready',return_value=False):
            pc.make(self.src,self.dest,0.0,1.0,False,None,None)
        info=pc._probe(self.dest)
        self.assertIsNone(pc._audio(info))
        self.assertIsNotNone(pc._video(info))

    def test_range_is_clamped_to_the_source(self):
        with patch.object(pc,'_hardware_ready',return_value=False):
            plan=pc.make(self.src,self.dest,2.0,30.0,True,None,None)
        self.assertEqual(plan,'software')
        duration=float(pc._probe(self.dest)['format']['duration'])
        self.assertLessEqual(duration,1.0+pc.SLACK)

    def test_whole_compatible_source_is_remuxed(self):
        with patch.object(pc,'_hardware_ready',return_value=False):
            plan=pc.make(self.src,self.dest,0.0,30.0,True,None,None)
        self.assertEqual(plan,'remux')
        info=pc._probe(self.dest)
        self.assertIsNotNone(pc._audio(info))
        self.assertAlmostEqual(float(info['format']['duration']),3.0,delta=pc.SLACK)

    def test_partial_range_never_remuxes(self):
        with patch.object(pc,'_hardware_ready',return_value=False):
            plan=pc.make(self.src,self.dest,0.5,1.0,True,None,None)
        self.assertEqual(plan,'software')

    def test_hardware_plan_is_preferred_and_keeps_audio(self):
        seen=[]

        def fake_run(cmd,seconds,progress,cancel):
            seen.append(cmd)
            Path(cmd[-1]).write_bytes(b'x')

        with patch.object(pc,'_hardware_ready',return_value=True),\
             patch.object(pc,'_run',fake_run),\
             patch.object(pc,'_verify',lambda *a,**k: None):
            plan=pc.make(self.src,self.dest,0.5,1.0,True,None,None)
        self.assertEqual(plan,'nvenc')
        joined=' '.join(seen[0])
        self.assertIn('-hwaccel cuda',joined)
        self.assertIn('-hwaccel_output_format cuda',joined)
        self.assertIn('scale_cuda=960:540:force_original_aspect_ratio=decrease:force_divisible_by=2:format=nv12',joined)
        self.assertIn('h264_nvenc',joined)
        self.assertIn('-preset p2',joined)
        self.assertNotIn('-pix_fmt',joined)
        self.assertNotIn('setsar',joined)
        self.assertIn('-map 0:a:0 -c:a aac',joined)
        self.assertIn('-ss 0.500000',joined)
        self.assertIn('-t 1.000000',joined)
        self.assertTrue(self.dest.is_file())

    def test_hardware_command_shape_is_stable(self):
        cmd=pc._command('nvenc',self.src,self.dest,0.5,1.0,True)
        joined=' '.join(cmd)
        self.assertIn('force_original_aspect_ratio=decrease',joined)
        self.assertIn('format=nv12',joined)
        self.assertNotIn('-pix_fmt',joined)
        software=' '.join(pc._command('software',self.src,self.dest,0.5,1.0,True))
        self.assertIn('scale=960:540:force_original_aspect_ratio=decrease:force_divisible_by=2',software)
        self.assertIn('pad=960:540:(ow-iw)/2:(oh-ih)/2,setsar=1',software)
        self.assertIn('-pix_fmt yuv420p',software)
        hdr=' '.join(pc._command('hdr',self.src,self.dest,0.5,1.0,False,dict(color_transfer='smpte2084')))
        self.assertIn('zscale=tin=smpte2084:t=linear',hdr)
        self.assertIn('tonemap=tonemap=hable',hdr)

    def test_ten_bit_hevc_source_previews_without_forcing_pix_fmt(self):
        ten=_source(self.root/'ten.mp4',seconds=2.0,codec='libx265',pix_fmt='yuv420p10le')
        self.assertEqual(pc._video(pc._probe(ten))['pix_fmt'],'yuv420p10le')
        if not pc._hardware_ready():
            self.skipTest('no NVDEC, scale_cuda or NVENC on this host')
        before=ten.read_bytes()
        plan=pc.make(ten,self.dest,0.5,1.0,True,None,None)
        self.assertIn(plan,('nvenc','software'))
        info=pc._probe(self.dest)
        self.assertIsNotNone(pc._video(info))
        self.assertIsNotNone(pc._audio(info))
        self.assertEqual(pc._video(info)['pix_fmt'],'yuv420p')
        self.assertLessEqual(float(info['format']['duration']),1.0+pc.SLACK)
        self.assertEqual(ten.read_bytes(),before)

    def test_failed_plan_falls_back_to_the_next_one(self):
        attempts=[]

        def fake_run(cmd,seconds,progress,cancel):
            attempts.append(cmd)
            if len(attempts)==1:
                raise ValueError('boom')
            Path(cmd[-1]).write_bytes(b'x')

        with patch.object(pc,'_hardware_ready',return_value=True),\
             patch.object(pc,'_run',fake_run),\
             patch.object(pc,'_verify',lambda *a,**k: None):
            plan=pc.make(self.src,self.dest,0.5,1.0,True,None,None)
        self.assertEqual(plan,'software')
        self.assertEqual(len(attempts),2)

    def test_cancel_interrupts_and_leaves_no_output(self):
        calls={'n':0}

        def cancel():
            calls['n']+=1
            return calls['n']>1

        with patch.object(pc,'_hardware_ready',return_value=False):
            with self.assertRaises(InterruptedError):
                pc.make(self.src,self.dest,0.0,1.0,True,None,cancel)
        self.assertFalse(self.dest.exists())
        self.assertEqual([p.name for p in self.root.iterdir() if p.name.startswith('.')],[])
        self.assertEqual(self.src.read_bytes(),self.before)

    def test_every_plan_failing_leaves_no_output(self):
        with patch.object(pc,'_hardware_ready',return_value=False),\
             patch.object(pc,'_run',side_effect=ValueError('boom')):
            with self.assertRaises(ValueError):
                pc.make(self.src,self.dest,0.5,1.0,True,None,None)
        self.assertFalse(self.dest.exists())
        self.assertEqual([p.name for p in self.root.iterdir() if p.name.startswith('.')],[])

    def test_silent_source_still_previews(self):
        quiet=_source(self.root/'quiet.mp4',audio=False)
        with patch.object(pc,'_hardware_ready',return_value=False):
            plan=pc.make(quiet,self.dest,0.0,1.0,True,None,None)
        self.assertEqual(plan,'software')
        self.assertIsNone(pc._audio(pc._probe(self.dest)))

    def test_invalid_arguments_are_refused(self):
        for args in [(self.root/'missing.mp4',self.dest,0.0,1.0,True),
                     (self.src,self.root/'out.mkv',0.0,1.0,True),
                     (self.src,self.src,0.0,1.0,True),
                     (self.src,self.dest,-1.0,1.0,True),
                     (self.src,self.dest,0.0,0,True),
                     (self.src,self.dest,0.0,True,True),
                     (self.src,self.dest,5.0,1.0,True)]:
            with self.assertRaises(ValueError):
                pc.make(*args)
        self.assertFalse(self.dest.exists())


if __name__=='__main__':
    unittest.main()
