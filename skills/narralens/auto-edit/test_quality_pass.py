"""NL-022 quality_pass 自测：全部使用临时目录内的合成数据，不读取 var 或真实素材。

运行：python3 -B skills/narralens/auto-edit/test_quality_pass.py
"""
import json
import math
import random
import shutil
import subprocess
import sys
import tempfile
import unittest
import wave
from array import array
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import quality_pass as qp  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402
from screen_media import fingerprint  # noqa: E402

CONFIDENCES = {'high', 'medium', 'low', 'unmeasured', 'rejected'}


def photo(size, seed, tweak=None):
    """按种子生成块状图案；不同种子的图彼此可区分。"""
    rnd = random.Random(seed)
    width, height = size
    cols, rows = 6, 4
    im = Image.new('RGB', size)
    draw = ImageDraw.Draw(im)
    cw, ch = width // cols, height // rows
    for cy in range(rows):
        for cx in range(cols):
            v = rnd.randrange(20, 235)
            draw.rectangle([cx * cw, cy * ch, (cx + 1) * cw - 1, (cy + 1) * ch - 1],
                           fill=(v, (v * 3) % 256, (v * 7) % 256))
    if tweak is not None:
        draw.rectangle([0, 0, cw - 1, ch - 1], fill=tweak)
    return im


def write_thumb(im, path):
    t = im.copy()
    t.thumbnail((480, 480))
    t.save(path, quality=88, exif=b'')


def write_strip(frames, path):
    strip = Image.new('RGB', (192 * len(frames), 108))
    for i, frame in enumerate(frames):
        strip.paste(frame.resize((192, 108)), (192 * i, 0))
    strip.save(path, quality=88)


def write_wav(path, segments, rate=8000):
    """segments: [(start, end, kind)]，kind 取 sine / silent / clip。"""
    total = max(e for _, e, _ in segments)
    data = array('h', bytes(2 * int(total * rate)))
    for start, end, kind in segments:
        for i in range(int(start * rate), min(len(data), int(end * rate))):
            if kind == 'sine':
                data[i] = int(12000 * math.sin(2 * math.pi * 440 * i / rate))
            elif kind == 'clip':
                data[i] = 32767 if (i // 40) % 2 == 0 else -32768
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(data.tobytes())


class Fixture:
    """临时 SRC/OUT 结构：授权根、索引行、selection 与本地缩略图。"""

    def __init__(self, root):
        self.tmp = Path(root)
        self.src = self.tmp / 'src'
        self.out = self.tmp / 'out'
        self.media = self.tmp / 'media'
        for d in (self.src, self.out, self.media / 'food', self.media / 'travel'):
            d.mkdir(parents=True, exist_ok=True)
        self.rows = {'food': [], 'travel': []}
        self.selection = {}
        self.write(self.src / 'metadata-sample.json',
                   {'food': {'root': str(self.media / 'food')},
                    'travel': {'root': str(self.media / 'travel')}})

    @staticmethod
    def write(path, data):
        path.write_text(json.dumps(data, ensure_ascii=False, sort_keys=True))

    def row(self, key, pid, path, duration, image, status='keep', start=0.0, end=None):
        ref = '%s-%d' % (key, pid)
        size = path.stat().st_size
        sample = fingerprint(path)
        self.rows[key].append({'id': pid, 'path': str(path), 'duration': duration,
                               'size': size, 'sample': sample})
        self.selection[ref] = {'image': image, 'status': status, 'sample': sample,
                               'start': start, 'end': duration if end is None else end}
        return ref

    def raw_row(self, key, pid, path, duration, size, sample, image, status='keep'):
        ref = '%s-%d' % (key, pid)
        self.rows[key].append({'id': pid, 'path': str(path), 'duration': duration,
                               'size': size, 'sample': sample})
        self.selection[ref] = {'image': image, 'status': status, 'sample': sample,
                               'start': 0.0, 'end': duration}
        return ref

    def commit(self):
        for key, rows in self.rows.items():
            self.write(self.src / (key + '.json'), rows)
        self.write(self.out / 'selection.json', self.selection)


class Base(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.fx = Fixture(self._tmp.name)
        self._src, self._out = qp.SRC, qp.OUT
        qp.SRC, qp.OUT = self.fx.src, self.fx.out
        self.addCleanup(self._restore)

    def _restore(self):
        qp.SRC, qp.OUT = self._src, self._out

    def quality(self):
        return qp.read(self.fx.out / 'quality.json')

    def assert_schema(self, entries):
        self.assertTrue(entries)
        for ref, e in entries.items():
            self.assertRegex(ref, r'^(food|travel)-[0-9]+$')
            self.assertLessEqual({'flags', 'intervals', 'related', 'confidence'}, set(e))
            self.assertIsInstance(e['flags'], list)
            self.assertTrue(all(isinstance(x, str) for x in e['flags']))
            self.assertIsInstance(e['related'], list)
            self.assertIsInstance(e['confidence'], str)
            self.assertIn(e['confidence'], CONFIDENCES)
            self.assertIsInstance(e['note'], str)
            for iv in e['intervals']:
                self.assertEqual(set(iv), {'start', 'end', 'reason'})
                self.assertLess(iv['start'], iv['end'])
                self.assertIsInstance(iv['reason'], str)


class QuickRelations(Base):
    """--quick：只用缩略图与照片文件头，不碰视频、音频与源指纹。"""

    def build(self):
        fx = self.fx
        food, travel = fx.media / 'food', fx.media / 'travel'

        base = photo((320, 240), 11)
        p1 = food / 'IMG_0001.jpg'
        base.save(p1, quality=92)
        fx.row('food', 1, p1, 0.0, True)
        write_thumb(base, fx.out / 'food-1.jpg')

        # 同名视频：占位文件即可，quick 模式不读内容
        v3 = food / 'IMG_0001.mp4'
        v3.write_bytes(bytes(4096))
        fx.row('food', 3, v3, 10.0, False)
        write_strip([photo((192, 108), 31), photo((192, 108), 32), photo((192, 108), 33)],
                    fx.out / 'food-3.jpg')

        # 缩略图字节完全一致
        p2 = food / 'IMG_0002.jpg'
        base.save(p2, quality=92)
        fx.row('food', 2, p2, 0.0, True)
        shutil.copyfile(fx.out / 'food-1.jpg', fx.out / 'food-2.jpg')

        # 近似重复：同一图案只改一格颜色
        near = photo((320, 240), 11, tweak=(250, 250, 250))
        p4 = food / 'IMG_0004.jpg'
        near.save(p4, quality=92)
        fx.row('food', 4, p4, 0.0, True)
        write_thumb(near, fx.out / 'food-4.jpg')

        # 未授权路径：位于授权根之外
        outside = fx.tmp / 'outside' / 'secret.jpg'
        outside.parent.mkdir(parents=True, exist_ok=True)
        outside.write_bytes(b'not authorized')
        fx.raw_row('food', 5, outside, 0.0, outside.stat().st_size, 'deadbeef', True)

        # EXIF 方向 6：源图竖幅，显示为横幅
        portrait = photo((240, 360), 21)
        p6 = food / 'IMG_0006.jpg'
        exif = Image.Exif()
        exif[274] = 6
        portrait.save(p6, quality=92, exif=exif)
        fx.row('food', 6, p6, 0.0, True)
        write_thumb(portrait.transpose(Image.Transpose.ROTATE_270), fx.out / 'food-6.jpg')

        # 无缩略图
        p7 = food / 'IMG_0007.jpg'
        photo((320, 240), 41).save(p7, quality=92)
        fx.row('food', 7, p7, 0.0, True)

        t1 = travel / 'TRIP_1.jpg'
        photo((320, 240), 51).save(t1, quality=92)
        fx.row('travel', 1, t1, 0.0, True)
        write_thumb(Image.open(t1), fx.out / 'travel-1.jpg')
        fx.commit()

    def run_quick(self):
        def forbidden(*_a, **_k):
            raise AssertionError('quick mode must not sample sources')

        saved = (qp.sample_video, qp.audio_probe, qp.fingerprint)
        qp.sample_video, qp.audio_probe, qp.fingerprint = forbidden, forbidden, forbidden
        try:
            return qp.run(quick=True)
        finally:
            qp.sample_video, qp.audio_probe, qp.fingerprint = saved

    def test_relations_flags_and_notes(self):
        self.build()
        before = {p.name: p.read_bytes() for p in self.fx.out.iterdir()}
        summary = self.run_quick()
        entries = self.quality()
        self.assert_schema(entries)
        self.assertEqual(set(entries), {'food-1', 'food-2', 'food-3', 'food-4', 'food-5',
                                        'food-6', 'food-7', 'travel-1'})
        self.assertEqual((summary['processed'], summary['cached'], summary['deferred']), (8, 0, 0))

        self.assertIn('DUPLICATE_THUMBNAIL', entries['food-1']['flags'])
        self.assertIn('food-2', entries['food-1']['related'])
        self.assertIn('DUPLICATE_THUMBNAIL', entries['food-2']['flags'])
        self.assertIn('NEAR_DUPLICATE', entries['food-4']['flags'])
        self.assertIn('food-1', entries['food-4']['related'])
        self.assertIn('SAME_NAME_PAIR', entries['food-1']['flags'])
        self.assertIn('food-3', entries['food-1']['related'])
        self.assertIn('SAME_NAME_PAIR', entries['food-3']['flags'])
        self.assertIn('food-1', entries['food-3']['related'])
        self.assertNotIn('SAME_NAME_PAIR', entries['food-6']['flags'])

        rejected = entries['food-5']
        self.assertEqual(rejected['flags'], ['REJECTED_UNAUTHORIZED'])
        self.assertEqual(rejected['confidence'], 'rejected')
        self.assertEqual(rejected['basis'], [])
        self.assertEqual(rejected['measured'], {})
        self.assertTrue(rejected['note'])

        missing = entries['food-7']
        self.assertIn('THUMBNAIL_MISSING', missing['flags'])
        self.assertEqual(missing['confidence'], 'low')
        self.assertIn('thumbnail', missing['note'])

        self.assertEqual(entries['travel-1']['flags'], [])
        self.assertEqual(entries['travel-1']['confidence'], 'medium')

        after = {p.name: p.read_bytes() for p in self.fx.out.iterdir()}
        self.assertEqual(set(after) - set(before), {'quality.json', 'quality-cache.json'})
        for name, blob in before.items():
            self.assertEqual(after[name], blob, name)

    def test_photo_exif_and_aspect(self):
        self.build()
        self.run_quick()
        e = self.quality()['food-6']
        self.assertIn('EXIF_ROTATED', e['flags'])
        self.assertNotIn('THUMBNAIL_ASPECT_MISMATCH', e['flags'])
        photo_info = e['measured']['photo']
        self.assertEqual(photo_info['orientation'], 6)
        self.assertEqual((photo_info['width'], photo_info['height']), (240, 360))
        self.assertEqual((photo_info['display_width'], photo_info['display_height']), (360, 240))
        self.assertAlmostEqual(photo_info['aspect'], 1.5, places=3)
        self.assertEqual(e['basis'], ['exif', 'thumbnail'])

    def test_limit_defers_and_resumes(self):
        self.build()
        first = qp.run(limit=2, quick=True)
        entries = self.quality()
        self.assert_schema(entries)
        self.assertEqual((first['processed'], first['deferred']), (2, 6))
        deferred = [e for e in entries.values() if e['flags'] == ['DEFERRED']]
        self.assertEqual(len(deferred), 6)
        for e in deferred:
            self.assertEqual(e['confidence'], 'unmeasured')
            self.assertTrue(e['note'])
        order = ['food-%s' % r['id'] for r in qp.read(self.fx.src / 'food.json')]
        self.assertEqual(set(qp.read(self.fx.out / 'quality-cache.json')), set(order[:2]))

        second = qp.run(limit=2, quick=True)
        self.assertEqual((second['processed'], second['cached']), (2, 2))
        self.assertEqual(second['deferred'], 4)

    def test_budget_defers_everything(self):
        self.build()
        saved = qp.TOTAL_BUDGET_S
        qp.TOTAL_BUDGET_S = 0.0
        try:
            summary = qp.run()
        finally:
            qp.TOTAL_BUDGET_S = saved
        self.assertEqual((summary['processed'], summary['deferred']), (0, 8))
        self.assertEqual(qp.read(self.fx.out / 'quality-cache.json'), {})
        for e in self.quality().values():
            self.assertEqual(e['flags'], ['DEFERRED'])
            self.assertEqual(e['confidence'], 'unmeasured')


class FullModeCache(Base):
    """完整模式的缓存复用与源校验：占位视频 + 打桩音频，不依赖 ffmpeg。"""

    def build(self):
        fx = self.fx
        v1 = fx.media / 'food' / 'CLIP_1.mp4'
        v1.write_bytes(bytes(8192))
        fx.row('food', 1, v1, 10.0, False)
        write_strip([photo((192, 108), 61), photo((192, 108), 62), photo((192, 108), 63)],
                    fx.out / 'food-1.jpg')
        p2 = fx.media / 'food' / 'STILL_2.jpg'
        photo((320, 240), 71).save(p2, quality=92)
        fx.row('food', 2, p2, 0.0, True)
        write_thumb(Image.open(p2), fx.out / 'food-2.jpg')
        fx.commit()

    def test_second_run_reuses_cache(self):
        self.build()
        calls = []

        def fake_audio(path, start, end, timeout_s):
            calls.append(str(path))
            return {'chunks': [], 'absent': False, 'error': 'stubbed', 'partial': False,
                    'intervals': [], 'flags': ['AUDIO_UNMEASURED']}

        def forbidden(*_a, **_k):
            raise AssertionError('short video must not be sampled internally')

        saved = (qp.audio_probe, qp.sample_video)
        qp.audio_probe, qp.sample_video = fake_audio, forbidden
        try:
            first = qp.run()
            first_quality = self.quality()
            second = qp.run()
        finally:
            qp.audio_probe, qp.sample_video = saved
        self.assertEqual(len(calls), 1)
        self.assertEqual((first['processed'], first['cached']), (2, 0))
        self.assertEqual((second['processed'], second['cached']), (0, 2))
        self.assertEqual(self.quality(), first_quality)
        self.assert_schema(first_quality)
        self.assertIn('AUDIO_UNMEASURED', first_quality['food-1']['flags'])
        self.assertIn('audio unmeasured', first_quality['food-1']['note'])
        self.assertEqual(first_quality['food-1']['confidence'], 'low')

    def test_changed_thumbnail_invalidates_cache(self):
        self.build()
        saved = qp.audio_probe
        qp.audio_probe = lambda *a, **k: {'chunks': [], 'absent': True, 'error': None,
                                           'partial': False, 'intervals': [],
                                           'flags': ['AUDIO_ABSENT']}
        try:
            qp.run()
            write_strip([photo((192, 108), 81), photo((192, 108), 82), photo((192, 108), 83)],
                        self.fx.out / 'food-1.jpg')
            again = qp.run()
        finally:
            qp.audio_probe = saved
        self.assertEqual((again['processed'], again['cached']), (1, 1))

    def test_source_change_is_reported(self):
        self.build()
        v1 = self.fx.media / 'food' / 'CLIP_1.mp4'
        v1.write_bytes(bytes(9000))
        saved = qp.audio_probe
        qp.audio_probe = lambda *a, **k: self.fail('changed source must not be probed')
        try:
            qp.run()
        finally:
            qp.audio_probe = saved
        e = self.quality()['food-1']
        self.assertIn('SOURCE_CHANGED', e['flags'])
        self.assertIn('AUDIO_UNMEASURED', e['flags'])
        self.assertEqual(e['confidence'], 'low')


@unittest.skipUnless(shutil.which('ffmpeg'), 'ffmpeg not available')
class RealSampling(Base):
    """完整模式：合成视频的内部黑场、静音与削波抽检。"""

    def make_video(self, path, parts, audio_segments):
        wav = path.with_suffix('.wav')
        write_wav(wav, audio_segments)
        inputs = []
        for kind, dur in parts:
            src = ('testsrc=size=320x180:rate=10:duration=%s' % dur if kind == 'test'
                   else 'color=black:size=320x180:rate=10:duration=%s' % dur)
            inputs += ['-f', 'lavfi', '-i', src]
        n = len(parts)
        cmd = ['ffmpeg', '-y', '-v', 'error'] + inputs + ['-i', str(wav),
               '-filter_complex',
               ''.join('[%d:v]' % i for i in range(n)) + 'concat=n=%d:v=1:a=0[v]' % n,
               '-map', '[v]', '-map', '%d:a' % n, '-c:v', 'mpeg4', '-q:v', '5',
               '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(path)]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        wav.unlink()

    def build(self):
        fx = self.fx
        long_video = fx.media / 'food' / 'LONG_1.mp4'
        self.make_video(long_video, [('test', 25), ('black', 10), ('test', 25)],
                        [(0, 25, 'sine'), (25, 35, 'silent'), (35, 60, 'sine')])
        fx.row('food', 1, long_video, 60.0, False)
        write_strip([photo((192, 108), 91), photo((192, 108), 92), photo((192, 108), 93)],
                    fx.out / 'food-1.jpg')

        clip_video = fx.media / 'food' / 'CLIP_2.mp4'
        self.make_video(clip_video, [('test', 50)],
                        [(0, 20, 'sine'), (20, 30, 'clip'), (30, 50, 'sine')])
        fx.row('food', 2, clip_video, 50.0, False)
        write_strip([photo((192, 108), 94), photo((192, 108), 95), photo((192, 108), 96)],
                    fx.out / 'food-2.jpg')
        fx.commit()

    def test_internal_black_and_audio_silence(self):
        self.build()
        summary = qp.run()
        self.assertEqual(summary['rejected'], 0)
        entries = self.quality()
        self.assert_schema(entries)
        e = entries['food-1']
        self.assertIn('INTERNAL_BLACK', e['flags'])
        black = [iv for iv in e['intervals'] if iv['reason'] == 'BLACK']
        self.assertTrue(black, e['intervals'])
        self.assertTrue(any(24.0 <= iv['start'] <= 27.0 and 33.0 <= iv['end'] <= 36.0
                            for iv in black), black)
        self.assertIn('AUDIO_SILENT', e['flags'])
        silence = [iv for iv in e['intervals'] if iv['reason'] == 'SILENCE']
        self.assertTrue(any(24.0 <= iv['start'] <= 28.0 for iv in silence), silence)
        self.assertEqual(e['basis'], ['audio', 'thumbnail', 'video'])
        self.assertEqual(e['confidence'], 'high')
        self.assertEqual(e['range'], [0.0, 60.0])
        self.assertGreaterEqual(e['measured']['video']['samples'], 8)

    def test_audio_clipping(self):
        self.build()
        qp.run()
        e = self.quality()['food-2']
        self.assertIn('AUDIO_CLIPPING', e['flags'])
        clip = [iv for iv in e['intervals'] if iv['reason'] == 'CLIPPING']
        self.assertTrue(clip, e['intervals'])
        self.assertGreaterEqual(e['measured']['audio']['clipped_samples'], 8)


class PureFunctions(unittest.TestCase):
    @staticmethod
    def s(t, **kw):
        base = dict(t=t, mean=120.0, std=40.0, sharp=200.0, occ=0.1,
                    motion=3.0, dx=0.2, dy=0.1, resp=0.5, shift=0.001)
        base.update(kw)
        return base

    def test_classify_reasons(self):
        samples = [
            self.s(0.0),
            self.s(1.0, mean=3.0, std=1.0),
            self.s(2.0, mean=250.0, std=2.0),
            self.s(3.0, occ=0.8, mean=110.0, std=30.0),
            self.s(4.0, sharp=10.0),
            self.s(5.0, motion=0.01),
            self.s(6.0, motion=0.02),
            self.s(7.0, motion=0.01),
            self.s(8.0, shift=0.05, resp=0.4, dx=6.0, dy=0.0),
            self.s(9.0, shift=0.06, resp=0.4, dx=-6.0, dy=0.0),
            self.s(10.0, motion=0.01),
        ]
        reasons, stats = qp.classify(samples)
        self.assertEqual(reasons, ['', 'BLACK', 'WHITE', 'OCCLUSION', 'BLUR', 'FREEZE',
                                   'FREEZE', 'FREEZE', 'SHAKE', 'SHAKE', ''])
        self.assertFalse(qp.shake_risk(stats))  # 抖动标志来自连续 SHAKE 段，不来自片段级估计
        self.assertAlmostEqual(stats['static_ratio'], 4 / 11, places=3)

    def test_single_static_sample_is_not_freeze(self):
        samples = [self.s(0.0), self.s(1.0, motion=0.01), self.s(2.0)]
        reasons, stats = qp.classify(samples)
        self.assertEqual(reasons, ['', '', ''])
        self.assertFalse(qp.shake_risk(stats))

    def test_shake_risk_from_reversals(self):
        samples = [self.s(t, shift=0.03, resp=0.4, dx=(6.0 if i % 2 == 0 else -6.0), dy=0.0)
                   for i, t in enumerate((0.0, 1.0, 2.0, 3.0, 4.0))]
        _, stats = qp.classify(samples)
        self.assertGreaterEqual(stats['reversals'], 3)
        self.assertTrue(qp.shake_risk(stats))

    def test_build_intervals_uses_midpoints(self):
        samples = [self.s(t) for t in (0.0, 2.0, 4.0, 6.0, 8.0)]
        reasons = ['', 'BLACK', 'BLACK', '', 'WHITE']
        out = qp.build_intervals(samples, reasons, 0.0, 8.0)
        self.assertEqual(out, [{'start': 1.0, 'end': 5.0, 'reason': 'BLACK'},
                               {'start': 7.0, 'end': 8.0, 'reason': 'WHITE'}])

    def test_edges_are_clamped_to_range(self):
        samples = [self.s(t) for t in (1.0, 2.0)]
        out = qp.build_intervals(samples, ['BLUR', 'BLUR'], 0.5, 3.0)
        self.assertEqual(out, [{'start': 0.5, 'end': 3.0, 'reason': 'BLUR'}])

    def test_hash_distance(self):
        a = photo((320, 240), 5)
        b = photo((320, 240), 6)
        near = photo((320, 240), 5, tweak=(250, 250, 250))
        ha, hb, hn = qp.dhash(a), qp.dhash(b), qp.dhash(near)
        self.assertEqual(qp.hamming(ha, ha), 0)
        self.assertLessEqual(qp.hamming(ha, hn), qp.PHOTO_DUP)
        self.assertGreater(qp.hamming(ha, hb), qp.PHOTO_SIM)
        self.assertEqual(qp.tile_distance([ha, hb], [ha, hb]), 0.0)

    def test_thumb_layout(self):
        with tempfile.TemporaryDirectory() as tmp:
            strip = Path(tmp) / 'strip.jpg'
            write_strip([photo((192, 108), 1), photo((192, 108), 2), photo((192, 108), 3)], strip)
            self.assertEqual(qp.load_thumb(strip, False)['layout'], 'strip')
            self.assertEqual(len(qp.load_thumb(strip, False)['hashes']), 3)
            single = Path(tmp) / 'single.jpg'
            write_thumb(photo((320, 240), 4), single)
            self.assertEqual(qp.load_thumb(single, True)['layout'], 'photo')
            self.assertEqual(len(qp.load_thumb(single, True)['hashes']), 1)

    def test_signature_tracks_inputs(self):
        row = {'id': 1, 'path': '/x/a.jpg', 'duration': 0.0, 'size': 10, 'sample': 's'}
        sel = {'status': 'keep', 'start': 0.0, 'end': 0.0, 'image': True}
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 't.jpg'
            p.write_bytes(b'x')
            s1 = qp.make_signature('food-1', 'food', row, sel, p, None)
            s2 = qp.make_signature('food-1', 'food', row, dict(sel, status='exclude'), p, None)
            s3 = qp.make_signature('food-1', 'food', dict(row, sample='other'), sel, p, None)
            self.assertEqual(len({s1, s2, s3}), 3)


if __name__ == '__main__':
    unittest.main(verbosity=2)
