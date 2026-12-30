"""Isolated regression for narration_wave.decode. No files, no subprocesses, no network."""
import struct
import sys
import unittest
from unittest.mock import patch

import numpy as np

import narration_wave as nw

GUID = bytes.fromhex('0100000000001000800000aa00389b71')


def fmt_body(tag=1, channels=1, rate=48000, bits=16, align=None, byte_rate=None, extensible=False):
    align = channels * bits // 8 if align is None else align
    byte_rate = rate * align if byte_rate is None else byte_rate
    body = struct.pack('<HHIIHH', 0xFFFE if extensible else tag, channels, rate, byte_rate, align, bits)
    if extensible:
        body += struct.pack('<HHI', 22, bits, 3) + GUID
    return body


def chunk(cid, body, declared=None):
    size = len(body) if declared is None else declared
    return cid + struct.pack('<I', size) + body + (b'\0' if len(body) % 2 else b'')


def wav(payload, *, rate=48000, channels=1, bits=16, tag=1, align=None, byte_rate=None,
        declared=None, fmt_first=True, before=b'', tail=b'', extensible=False, fmt_size=None,
        drop_data=False, drop_fmt=False):
    body = fmt_body(tag, channels, rate, bits, align, byte_rate, extensible)
    fmtc = b'fmt ' + struct.pack('<I', len(body) if fmt_size is None else fmt_size) + body
    parts = b''
    if not drop_fmt:
        parts += fmtc if fmt_first else b''
    parts += before
    if not drop_data:
        parts += chunk(b'data', payload, declared)
    if not fmt_first and not drop_fmt:
        parts += fmtc
    inner = b'WAVE' + parts + tail
    return b'RIFF' + struct.pack('<I', len(inner)) + inner


def raw_wav(body, payload):
    inner = b'WAVE' + b'fmt ' + struct.pack('<I', len(body)) + body + chunk(b'data', payload)
    return b'RIFF' + struct.pack('<I', len(inner)) + inner


def with_riff_size(data, size):
    out = bytearray(data)
    out[4:8] = struct.pack('<I', size)
    return bytes(out)


def tone(frames, channels=1, rate=48000, amp=8000, freq=440):
    t = np.arange(frames) / rate
    v = (amp * np.sin(2 * np.pi * freq * t)).astype('<i2')
    if channels == 2:
        v = np.repeat(v.reshape(-1, 1), 2, axis=1).reshape(-1)
    return v.astype('<i2').tobytes()


def samples(data):
    return np.frombuffer(data, dtype='<i2')


class Decode(unittest.TestCase):
    def test_48k_mono_passthrough_is_exact(self):
        payload = tone(4800)
        out = nw.decode(wav(payload))
        self.assertEqual(out, payload)
        self.assertEqual(len(out), 9600)

    def test_supported_rates_and_channels(self):
        for rate in nw.RATES:
            for channels in nw.CHANNELS:
                frames = rate // 10
                out = nw.decode(wav(tone(frames, channels, rate), rate=rate, channels=channels))
                expect = (frames * nw.RATE + rate // 2) // rate
                self.assertEqual(len(out), expect * 2, (rate, channels))
                self.assertLessEqual(len(out), nw.MAX_OUTPUT)
                self.assertTrue(np.isfinite(samples(out)).all())

    def test_stereo_downmix_is_exact_at_48k(self):
        index = np.arange(4800)
        left = (1000 + index % 7).astype('<i2')
        right = (2000 - index % 5).astype('<i2')
        payload = np.stack([left, right], axis=1).reshape(-1).tobytes()
        out = nw.decode(wav(payload, channels=2))
        expect = ((left.astype(np.int32) + right) // 2).astype('<i2')
        self.assertTrue(np.array_equal(samples(out), expect))

    def test_extensible_pcm16_is_accepted(self):
        out = nw.decode(wav(tone(4800), extensible=True))
        self.assertEqual(len(out), 9600)

    def test_extra_chunks_are_skipped(self):
        list_chunk = chunk(b'LIST', b'INFO' + b'x' * 5)
        data = wav(tone(4800), before=list_chunk, tail=chunk(b'fact', b'\0' * 4))
        self.assertEqual(nw.decode(data), tone(4800))

    def test_bytearray_and_memoryview_accepted(self):
        payload = tone(4800)
        self.assertEqual(nw.decode(bytearray(wav(payload))), payload)
        self.assertEqual(nw.decode(memoryview(wav(payload))), payload)

    def test_deterministic(self):
        data = wav(tone(2205, 2, 22050), rate=22050, channels=2)
        self.assertEqual(nw.decode(data), nw.decode(data))

    def test_full_scale_stays_in_int16(self):
        out = nw.decode(wav(tone(22050, 1, 22050, amp=32767), rate=22050))
        values = samples(out)
        self.assertGreaterEqual(int(values.min()), -32768)
        self.assertLessEqual(int(values.max()), 32767)

    def test_no_filesystem_access(self):
        with patch('builtins.open', side_effect=AssertionError('file access')):
            self.assertEqual(len(nw.decode(wav(tone(4800)))), 9600)

    def test_linear_fallback_when_scipy_missing(self):
        mono = samples(tone(2205, 1, 22050))
        target = (len(mono) * nw.RATE + 22050 // 2) // 22050
        self.assertEqual(len(nw._linear(mono, 22050, target)), target)
        self.assertEqual(len(nw._resample(mono, 22050)), target)
        with patch.dict(sys.modules, {'scipy.signal': None}):
            out = nw.decode(wav(tone(2205, 1, 22050), rate=22050))
        self.assertEqual(len(out), target * 2)

    # ---------------------------------------------------------------- refusals
    def test_rejects_non_bytes(self):
        for bad in ('abc', None, 123, [1, 2], 1.5):
            with self.assertRaisesRegex(ValueError, 'not bytes'):
                nw.decode(bad)

    def test_rejects_non_wav(self):
        for bad in (b'', b'RIFF', b'ID3' + b'\0' * 60, b'RIFF' + b'\0' * 4 + b'AVI ' + b'\0' * 40,
                    bytes(range(64))):
            with self.assertRaises(ValueError):
                nw.decode(bad)

    def test_rejects_unsupported_rates(self):
        for rate in (8000, 11025, 32000, 96000, 0):
            with self.assertRaisesRegex(ValueError, 'unsupported'):
                nw.decode(wav(tone(4800), rate=rate))

    def test_rejects_unsupported_formats(self):
        for kwargs in (dict(bits=8), dict(bits=24), dict(bits=32), dict(tag=3), dict(tag=6),
                       dict(tag=7), dict(channels=3), dict(channels=0), dict(align=1),
                       dict(align=8)):
            with self.assertRaisesRegex(ValueError, 'unsupported'):
                nw.decode(wav(tone(4800 * max(1, kwargs.get('channels', 1))), **kwargs))

    def test_rejects_incomplete_or_foreign_subtype(self):
        good = fmt_body(extensible=True)
        for offset, bad in ((24, bytes.fromhex('0200000000001000800000aa00389b71')),
                            (24, bytes.fromhex('0100000000001000800000aa00389b70')),
                            (24, bytes.fromhex('0100000000002000800000aa00389b71')),
                            (18, struct.pack('<H', 12))):
            body = bytearray(good)
            body[offset:offset + len(bad)] = bad
            with self.assertRaisesRegex(ValueError, 'unsupported'):
                nw.decode(raw_wav(bytes(body), tone(4800)))

    def test_rejects_short_extensible_body(self):
        with self.assertRaisesRegex(ValueError, 'unsupported'):
            nw.decode(raw_wav(fmt_body(extensible=True)[:24], tone(4800)))

    def test_rejects_short_fmt_chunk(self):
        with self.assertRaisesRegex(ValueError, 'unsupported'):
            nw.decode(wav(tone(4800), fmt_size=14))

    def test_rejects_missing_fmt_or_data(self):
        with self.assertRaisesRegex(ValueError, 'unsupported'):
            nw.decode(wav(tone(4800), drop_fmt=True))
        with self.assertRaisesRegex(ValueError, 'truncated'):
            nw.decode(wav(tone(4800), drop_data=True, tail=chunk(b'fact', b'\0' * 4)))

    def test_rejects_data_before_fmt(self):
        with self.assertRaisesRegex(ValueError, 'unsupported'):
            nw.decode(wav(tone(4800), fmt_first=False))

    def test_rejects_truncated_payload(self):
        payload = tone(4800)
        with self.assertRaisesRegex(ValueError, 'truncated'):
            nw.decode(wav(payload[:-2], declared=len(payload)))
        with self.assertRaisesRegex(ValueError, 'duration'):
            nw.decode(wav(payload[:-2]))
        with self.assertRaisesRegex(ValueError, 'truncated'):
            nw.decode(wav(payload[:-1]))
        with self.assertRaisesRegex(ValueError, 'truncated'):
            nw.decode(wav(payload, before=b'LIST' + struct.pack('<I', 4096) + b'short'))

    def test_rejects_silence(self):
        with self.assertRaisesRegex(ValueError, 'silent'):
            nw.decode(wav(bytes(9600)))
        with self.assertRaisesRegex(ValueError, 'silent'):
            nw.decode(wav(bytes(19200), channels=2))
        cancel = np.stack([np.full(4800, 1000, dtype='<i2'),
                           np.full(4800, -1000, dtype='<i2')], axis=1).reshape(-1).tobytes()
        with self.assertRaisesRegex(ValueError, 'silent'):
            nw.decode(wav(cancel, channels=2))

    def test_duration_bounds(self):
        for rate in nw.RATES:
            frames = rate // 10
            self.assertEqual(len(nw.decode(wav(tone(frames, 1, rate), rate=rate))), frames * nw.RATE // rate * 2)
            with self.assertRaisesRegex(ValueError, 'duration'):
                nw.decode(wav(tone(frames - 1, 1, rate), rate=rate))
        long_frames = nw.MAX_SECONDS * 48000
        out = nw.decode(wav(tone(long_frames)))
        self.assertEqual(len(out), 2784000)
        self.assertLessEqual(len(out), nw.MAX_OUTPUT)
        with self.assertRaisesRegex(ValueError, 'duration'):
            nw.decode(wav(tone(long_frames + 1)))
        with self.assertRaisesRegex(ValueError, 'duration'):
            nw.decode(wav(bytes(0)))

    def test_rejects_oversized_input(self):
        with self.assertRaisesRegex(ValueError, 'size'):
            nw.decode(wav(bytes(nw.MAX_INPUT)))
        with self.assertRaisesRegex(ValueError, 'size'):
            nw.decode(b'RIFF' + b'\0' * nw.MAX_INPUT)

    def test_rejects_wrong_magic(self):
        good = bytearray(wav(tone(4800)))
        for pos, bad in ((0, b'RIFX'), (8, b'AVI ')):
            data = bytearray(good)
            data[pos:pos + 4] = bad
            with self.assertRaisesRegex(ValueError, 'unsupported'):
                nw.decode(bytes(data))

    def test_rejects_wrong_bit_depth_with_valid_align(self):
        for bits in (8, 24, 32):
            with self.assertRaisesRegex(ValueError, 'unsupported'):
                nw.decode(wav(tone(4800), bits=bits, align=2))

    def test_overshoot_is_clipped_to_int16_bounds(self):
        frames = 22050
        step = np.where(np.arange(frames) < frames // 2, 32767, -32768).astype('<i2')
        values = samples(nw.decode(wav(step.tobytes(), rate=22050)))
        self.assertEqual(int(values.max()), 32767)
        self.assertEqual(int(values.min()), -32768)

    def test_overshoot_is_saturated_not_wrapped(self):
        try:
            from scipy.signal import resample_poly
        except Exception:
            self.skipTest('scipy unavailable')
        frames = 22050
        step = np.where(np.arange(frames) < frames // 2, 32767, -32768).astype('<i2')
        out = samples(nw.decode(wav(step.tobytes(), rate=22050)))
        wide = np.round(resample_poly(step.astype(np.float64), 320, 147))[:len(out)]
        over = np.abs(wide) > 32767
        self.assertTrue(over.any())
        self.assertTrue(np.all(np.abs(out[over].astype(np.int32)) >= 32767))

    def test_rejects_riff_length_mismatch(self):
        good = wav(tone(4800))
        with self.assertRaisesRegex(ValueError, 'truncated'):
            nw.decode(with_riff_size(good, len(good) - 8 + 2))
        with self.assertRaisesRegex(ValueError, 'size'):
            nw.decode(with_riff_size(good, len(good) - 8 - 2))
        self.assertEqual(nw.decode(good), tone(4800))

    def test_rejects_constant_direct_current(self):
        for value in (1000, -32768):
            with self.assertRaisesRegex(ValueError, 'silent'):
                nw.decode(wav(np.full(4800, value, dtype='<i2').tobytes()))
        steady = np.stack([np.full(4800, 1500, dtype='<i2'),
                           np.full(4800, 500, dtype='<i2')], axis=1).reshape(-1).tobytes()
        with self.assertRaisesRegex(ValueError, 'silent'):
            nw.decode(wav(steady, channels=2))

    def test_rejects_silence_after_resampling(self):
        for replacement in (np.zeros(4800, dtype='<i2'), np.full(4800, 500, dtype='<i2')):
            with patch.object(nw, '_resample', lambda mono, rate, r=replacement: r):
                with self.assertRaisesRegex(ValueError, 'silent'):
                    nw.decode(wav(tone(4800)))

    def test_output_cap_constant(self):
        self.assertEqual(nw.MAX_OUTPUT, 2800000)
        self.assertEqual(nw.RATE, 48000)
        self.assertLessEqual(nw.MAX_SECONDS * nw.RATE * 2, nw.MAX_OUTPUT)


if __name__ == '__main__':
    unittest.main(verbosity=2)
