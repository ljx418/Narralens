"""Draqiva narration WAV decoding. Pure memory, no file, subprocess or network access.

decode(data: bytes) -> bytes turns a local PCM16 WAV into 48 kHz mono s16le PCM bytes.
Supported: PCM16, mono or stereo, 16 / 22.05 / 24 / 44.1 / 48 kHz.
Refused with ValueError: anything else, a RIFF length that disagrees with the bytes,
truncated payloads, constant or digital silence (before and after resampling),
input above MAX_INPUT, duration outside 0.1 to 29 seconds, output above MAX_OUTPUT.
"""
import math
import struct

import numpy as np

RATE = 48000
RATES = (16000, 22050, 24000, 44100, 48000)
CHANNELS = (1, 2)
BITS = 16
MAX_SECONDS = 29
MAX_OUTPUT = 2800000
MAX_INPUT = 8 * 1024 * 1024
PCM_TAG = 1
EXTENSIBLE_TAG = 0xFFFE
PCM_GUID = bytes.fromhex('0100000000001000800000aa00389b71')


def _linear(mono, rate, target):
    """Fallback resampler: plain linear interpolation between neighbouring samples."""
    position = np.arange(target, dtype=np.float64) * (rate / RATE)
    left = np.floor(position).astype(np.int64)
    right = np.minimum(left + 1, len(mono) - 1)
    frac = position - left
    mixed = mono[left] * (1.0 - frac) + mono[right] * frac
    return np.clip(np.round(mixed), -32768, 32767).astype('<i2')


def _resample(mono, rate):
    """Return mono at RATE with exactly round(frames * RATE / rate) samples."""
    target = (len(mono) * RATE + rate // 2) // rate
    if rate == RATE:
        return mono
    try:
        from scipy.signal import resample_poly
    except Exception:
        return _linear(mono, rate, target)
    step = math.gcd(RATE, rate)
    wide = resample_poly(mono.astype(np.float64), RATE // step, rate // step)
    if len(wide) < target:
        wide = np.pad(wide, (0, target - len(wide)))
    return np.clip(np.round(wide[:target]), -32768, 32767).astype('<i2')


def _fmt(body):
    """Validate a fmt chunk body and return (channels, rate, block_align)."""
    if len(body) < 16:
        raise ValueError('unsupported')
    tag, channels, rate, _byte_rate, align, bits = struct.unpack_from('<HHIIHH', body, 0)
    if tag == EXTENSIBLE_TAG:
        # Accept only the complete PCM subtype GUID with 16 valid bits.
        if len(body) < 40 or body[24:40] != PCM_GUID or struct.unpack_from('<H', body, 18)[0] != BITS:
            raise ValueError('unsupported')
        tag = PCM_TAG
    if tag != PCM_TAG or bits != BITS or channels not in CHANNELS or rate not in RATES:
        raise ValueError('unsupported')
    if align != channels * BITS // 8:
        raise ValueError('unsupported')
    return channels, rate, align


def decode(data):
    """Decode a PCM16 WAV into 48 kHz mono s16le PCM bytes. Failures raise ValueError."""
    if not isinstance(data, (bytes, bytearray, memoryview)):
        raise ValueError('not bytes')
    raw = bytes(data)
    if not 44 <= len(raw) <= MAX_INPUT:
        raise ValueError('size')
    if raw[:4] != b'RIFF' or raw[8:12] != b'WAVE':
        raise ValueError('unsupported')
    declared = struct.unpack_from('<I', raw, 4)[0]
    if 8 + declared > len(raw):
        raise ValueError('truncated')
    if 8 + declared < len(raw):
        raise ValueError('size')
    layout = None
    payload = None
    pos = 12
    while pos + 8 <= len(raw):
        cid = raw[pos:pos + 4]
        size = struct.unpack_from('<I', raw, pos + 4)[0]
        start = pos + 8
        if start + size > len(raw):
            raise ValueError('truncated')
        if cid == b'fmt ':
            if layout is None:
                layout = _fmt(raw[start:start + size])
        elif cid == b'data':
            if layout is None:
                raise ValueError('unsupported')
            payload = raw[start:start + size]
            break
        pos = start + size + (size & 1)
    if layout is None:
        raise ValueError('unsupported')
    if payload is None:
        raise ValueError('truncated')
    channels, rate, align = layout
    if len(payload) % align:
        raise ValueError('truncated')
    frames = len(payload) // align
    if frames * 10 < rate or frames > MAX_SECONDS * rate:
        raise ValueError('duration')
    pcm = np.frombuffer(payload, dtype='<i2').reshape(-1, channels)
    if channels == 1:
        mono = pcm[:, 0]
    else:
        mono = (pcm.astype(np.int32).sum(axis=1) // 2).astype(np.int16)
    if mono.min() == mono.max():
        raise ValueError('silent')
    out = _resample(mono, rate)
    if len(out) * 2 > MAX_OUTPUT:
        raise ValueError('size')
    if out.min() == out.max():
        raise ValueError('silent')
    return out.astype('<i2').tobytes()
