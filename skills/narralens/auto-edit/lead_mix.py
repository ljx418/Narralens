"""分段主声源混音：按 segments 指定的主声轨保持原样，把另一轨压到 gap dB 以下。

    mix(real, music, segments, sr=48000) -> (stereo float32 ndarray, report dict)

real / music  等长 (samples, 2) float32。
segments      连续、全覆盖的列表，每项含 start / end（秒）、lead（'music' 或 'real'）、
              gap（dB，辅轨相对主声的下沉量，必须 >= 0）。

规则
  * 主声轨增益恒为 1，只在段边界做 FADE_S 秒平滑渐变。
  * 辅轨按 WIN_S 分窗（HOP_S 步进）实测 RMS，降到主声以下 gap dB；主声在该窗静音时
    退回该段整体 RMS 作为参照。
  * 只降不升：增益上限 1.0；辅轨窗内静音（低于 SILENCE_FLOOR）直接置 0，不抬高静音。
  * 过载保护：先在窗内按峰值给辅轨留余量；合成后仍超 CEILING 时只压辅轨（主声不动）；
    只有主声自身超限才整体等比压缩，并在报告里如实标注。

纯函数：不读文件、不改入参。报告可直接 json.dumps。
"""

from __future__ import annotations

import math

import numpy as np
from scipy.ndimage import uniform_filter1d

HOP_S = 0.05
WIN_S = 0.2
FADE_S = 0.4
SILENCE_FLOOR = 1e-5  # 约 -100 dBFS RMS，以下视为静音
CEILING = 0.98
CHUNK = 960000  # 分块处理，内存占用与总长度无关
LEADS = ("real", "music")


def _db(value):
    return round(20.0 * math.log10(max(float(value), 1e-9)), 3)


def _all_finite(x):
    for a in range(0, x.shape[0], CHUNK):
        if not bool(np.isfinite(x[a:a + CHUNK]).all()):
            return False
    return True


def _rms_peak(x, a, b):
    """[a, b) 样本范围内两声道合并的 RMS 与峰值。"""
    total = 0.0
    peak = 0.0
    for s in range(a, b, CHUNK):
        blk = x[s:min(b, s + CHUNK)].astype(np.float64)
        if not blk.size:
            continue
        total += float(np.dot(blk.ravel(), blk.ravel()))
        peak = max(peak, float(np.abs(blk).max()))
    return math.sqrt(total / max((b - a) * 2, 1)), peak


def _validate(real, music, segments, sr):
    if not isinstance(sr, int) or isinstance(sr, bool) or sr <= 0:
        raise ValueError("sr must be a positive integer")
    tracks = []
    for name, x in (("real", real), ("music", music)):
        arr = np.asarray(x, dtype=np.float32)
        if arr.ndim != 2 or arr.shape[1] != 2 or arr.shape[0] == 0:
            raise ValueError(f"{name} must be a non-empty (samples, 2) array")
        if not _all_finite(arr):
            raise ValueError(f"{name} contains non-finite samples")
        tracks.append(arr)
    if tracks[0].shape != tracks[1].shape:
        raise ValueError("real and music must have the same length")
    n = tracks[0].shape[0]
    if not isinstance(segments, (list, tuple)) or not segments:
        raise ValueError("segments must be a non-empty list")
    tol = 1.0 / sr
    duration = n / sr
    segs = []
    for i, seg in enumerate(segments):
        if not isinstance(seg, dict):
            raise ValueError(f"segment {i} must be a dict")
        try:
            start = float(seg["start"])
            end = float(seg["end"])
            gap = float(seg["gap"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"segment {i} needs numeric start/end/gap") from exc
        lead = seg.get("lead")
        if lead not in LEADS:
            raise ValueError(f"segment {i} lead must be 'music' or 'real': {lead!r}")
        if not (math.isfinite(start) and math.isfinite(end) and math.isfinite(gap)):
            raise ValueError(f"segment {i} has non-finite values")
        if end <= start:
            raise ValueError(f"segment {i} must have end > start")
        if gap < 0:
            raise ValueError(f"segment {i} gap must be >= 0 dB; the auxiliary track is never boosted")
        if i == 0 and abs(start) > tol:
            raise ValueError("segments must start at 0")
        if i and abs(start - segs[-1]["end"]) > tol:
            raise ValueError(f"segment {i} is not contiguous with the previous one")
        segs.append({"start": start, "end": end, "lead": lead, "gap": gap})
    if segs[-1]["end"] < duration - tol or segs[-1]["end"] > duration + tol:
        raise ValueError("segments must cover the whole duration exactly")
    return tracks[0], tracks[1], segs, n


def _bounds(segs, n, sr):
    return [(min(max(int(round(s["start"] * sr)), 0), n),
             min(max(int(round(s["end"] * sr)), 0), n)) for s in segs]


def _block_stats(x, hop):
    """每 hop 个样本一块：平方和、峰值、样本数（两声道合并）。"""
    n = x.shape[0]
    nb = -(-n // hop)
    sums = np.zeros(nb, dtype=np.float64)
    peaks = np.zeros(nb, dtype=np.float64)
    counts = np.zeros(nb, dtype=np.float64)
    full = n // hop
    step = max(1, CHUNK // hop) * hop
    for a in range(0, full * hop, step):
        b = min(full * hop, a + step)
        blk = x[a:b].astype(np.float64).reshape(-1, hop, 2)
        sums[a // hop:b // hop] = np.einsum("ijk,ijk->i", blk, blk)
        peaks[a // hop:b // hop] = np.abs(blk).max(axis=(1, 2))
    counts[:full] = hop * 2
    if n > full * hop:
        tail = x[full * hop:].astype(np.float64)
        sums[full] = float(np.dot(tail.ravel(), tail.ravel()))
        peaks[full] = float(np.abs(tail).max())
        counts[full] = tail.size
    return sums, peaks, counts


def _window_stats(x, hop, w):
    """长度 w 块的分窗 RMS、峰值与窗中心（样本）。"""
    sums, peaks, counts = _block_stats(x, hop)
    nb = len(sums)
    cs = np.concatenate(([0.0], np.cumsum(sums)))
    cc = np.concatenate(([0.0], np.cumsum(counts)))
    idx = np.arange(0, max(1, nb - w + 1))
    end = np.minimum(idx + w, nb)
    rms = np.sqrt(np.maximum((cs[end] - cs[idx]) / np.maximum(cc[end] - cc[idx], 1.0), 0.0))
    peak = np.zeros(len(idx), dtype=np.float64)
    for k in range(w):
        peak = np.maximum(peak, peaks[np.minimum(idx + k, nb - 1)])
    centers = (idx + (end - idx) / 2.0) * hop
    return rms, peak, centers


def _smooth(gain, fade):
    out = uniform_filter1d(gain, size=fade, mode="nearest")
    out = uniform_filter1d(out, size=fade, mode="nearest")
    out = np.clip(out, 0.0, 1.0)
    return np.where(np.abs(out - 1.0) < 1e-9, 1.0, out)  # 主声内部保持精确 1.0


def _plan(real, music, segs, bounds, sr):
    hop = max(1, int(round(HOP_S * sr)))
    w = max(1, int(round(WIN_S / HOP_S)))
    fade = max(1, int(round(FADE_S / HOP_S)))
    rms_r, pk_r, centers = _window_stats(real, hop, w)
    rms_m, pk_m, _ = _window_stats(music, hop, w)
    starts = np.array([a for a, _ in bounds], dtype=np.float64)
    nseg = len(segs)
    seg_id = np.clip(np.searchsorted(starts, centers, side="right") - 1, 0, nseg - 1)
    lead_real = np.array([s["lead"] == "real" for s in segs], dtype=bool)[seg_id]
    gaps = np.array([s["gap"] for s in segs], dtype=np.float64)[seg_id]
    seg_lead = np.array([
        _rms_peak(real if s["lead"] == "real" else music, a, b)[0]
        for s, (a, b) in zip(segs, bounds)
    ])
    lead_rms = np.where(lead_real, rms_r, rms_m)
    aux_rms = np.where(lead_real, rms_m, rms_r)
    lead_pk = np.where(lead_real, pk_r, pk_m)
    aux_pk = np.where(lead_real, pk_m, pk_r)
    ref = np.where(lead_rms > SILENCE_FLOOR, lead_rms, seg_lead[seg_id])
    target = ref * np.power(10.0, -gaps / 20.0)
    gain = np.where(aux_rms > SILENCE_FLOOR,
                    np.minimum(1.0, target / np.maximum(aux_rms, 1e-12)), 0.0)
    room = np.maximum(CEILING - lead_pk, 0.0)
    gain = np.minimum(gain, np.where(aux_pk > SILENCE_FLOOR,
                                     room / np.maximum(aux_pk, 1e-12), 0.0))
    g_real = _smooth(np.where(lead_real, 1.0, gain), fade)
    g_music = _smooth(np.where(lead_real, gain, 1.0), fade)
    return centers, g_real, g_music


def gain_curves(real, music, segments, sr=48000):
    """诊断用：返回 (窗中心样本, real 增益, music 增益)，均为分窗平滑后的曲线。"""
    real_a, music_a, segs, n = _validate(real, music, segments, sr)
    return _plan(real_a, music_a, segs, _bounds(segs, n, sr), sr)


def _parts(real, music, starts, lead_real_seg, centers, g_real, g_music, a, b, sr):
    pos = np.arange(a, b, dtype=np.float64) + 0.5
    gr = np.interp(pos, centers, g_real).astype(np.float32)[:, None]
    gm = np.interp(pos, centers, g_music).astype(np.float32)[:, None]
    sid = np.clip(np.searchsorted(starts, pos, side="right") - 1, 0, len(lead_real_seg) - 1)
    return real[a:b] * gr, music[a:b] * gm, lead_real_seg[sid][:, None]


def _peak_scaled(out, aux, k):
    """lead + k * aux 的峰值，其中 out = lead + aux。"""
    peak = 0.0
    for a in range(0, out.shape[0], CHUNK):
        blk = out[a:a + CHUNK] + np.float32(k - 1.0) * aux[a:a + CHUNK]
        peak = max(peak, float(np.abs(blk).max()))
    return peak


def _fit(out, aux, ceiling):
    """只压辅轨：二分出最大的 k，使 lead + k * aux 不超过 ceiling。"""
    lo, hi = 0.0, 1.0
    for _ in range(24):
        mid = 0.5 * (lo + hi)
        if _peak_scaled(out, aux, mid) <= ceiling:
            lo = mid
        else:
            hi = mid
    return lo


def mix(real, music, segments, sr=48000):
    """返回 (立体声 float32 混音, 可 json 序列化的报告)。"""
    real_a, music_a, segs, n = _validate(real, music, segments, sr)
    bounds = _bounds(segs, n, sr)
    starts = np.array([a for a, _ in bounds], dtype=np.float64)
    lead_real_seg = np.array([s["lead"] == "real" for s in segs], dtype=bool)
    nseg = len(segs)
    centers, g_real, g_music = _plan(real_a, music_a, segs, bounds, sr)

    out = np.empty((n, 2), dtype=np.float32)
    aux = np.empty((n, 2), dtype=np.float32)
    peak_out = peak_lead = 0.0
    for a in range(0, n, CHUNK):
        b = min(n, a + CHUNK)
        rl, mu, mask = _parts(real_a, music_a, starts, lead_real_seg, centers, g_real, g_music, a, b, sr)
        lead_part = np.where(mask, rl, mu)
        aux_part = np.where(mask, mu, rl)
        out[a:b] = lead_part + aux_part
        aux[a:b] = aux_part
        peak_out = max(peak_out, float(np.abs(out[a:b]).max()))
        peak_lead = max(peak_lead, float(np.abs(lead_part).max()))

    lead_overload = peak_lead > CEILING
    scale = CEILING / peak_lead if lead_overload else 1.0
    aux_scale = 1.0 if lead_overload else (_fit(out, aux, CEILING) if peak_out > CEILING else 1.0)
    del aux

    sq_lead = np.zeros(nseg)
    sq_aux = np.zeros(nseg)
    pk_lead = np.zeros(nseg)
    pk_aux = np.zeros(nseg)
    sq_track = {"real": 0.0, "music": 0.0}
    pk_track = {"real": 0.0, "music": 0.0}
    peak_out = 0.0
    for a in range(0, n, CHUNK):
        b = min(n, a + CHUNK)
        rl, mu, mask = _parts(real_a, music_a, starts, lead_real_seg, centers, g_real, g_music, a, b, sr)
        lead_part = np.where(mask, rl, mu) * np.float32(scale)
        aux_part = np.where(mask, mu, rl) * np.float32(aux_scale * scale)
        chunk = lead_part + aux_part
        out[a:b] = chunk
        peak_out = max(peak_out, float(np.abs(chunk).max()))
        sid = np.repeat(np.clip(np.searchsorted(starts, np.arange(a, b) + 0.5, side="right") - 1,
                                0, nseg - 1), 2)
        sq_lead += np.bincount(sid, weights=(lead_part.astype(np.float64) ** 2).ravel(), minlength=nseg)
        sq_aux += np.bincount(sid, weights=(aux_part.astype(np.float64) ** 2).ravel(), minlength=nseg)
        np.maximum.at(pk_lead, sid, np.abs(lead_part).ravel())
        np.maximum.at(pk_aux, sid, np.abs(aux_part).ravel())
        for name, part in (("real", np.where(mask, lead_part, aux_part)),
                           ("music", np.where(mask, aux_part, lead_part))):
            f64 = part.astype(np.float64)
            sq_track[name] += float(np.dot(f64.ravel(), f64.ravel()))
            pk_track[name] = max(pk_track[name], float(np.abs(f64).max()))

    counts = np.maximum(np.array([(b - a) * 2 for a, b in bounds], dtype=np.float64), 1.0)
    seg_report = []
    for i, (seg, (a, b)) in enumerate(zip(segs, bounds)):
        lead_in = _rms_peak(real_a if seg["lead"] == "real" else music_a, a, b)
        aux_in = _rms_peak(music_a if seg["lead"] == "real" else real_a, a, b)
        lead_out = math.sqrt(sq_lead[i] / counts[i])
        aux_out = math.sqrt(sq_aux[i] / counts[i])
        sel = np.clip(np.searchsorted(starts, centers, side="right") - 1, 0, nseg - 1) == i
        aux_g = (g_music if seg["lead"] == "real" else g_real)[sel]
        lead_g = (g_real if seg["lead"] == "real" else g_music)[sel]
        seg_report.append({
            "index": i,
            "start": seg["start"],
            "end": seg["end"],
            "lead": seg["lead"],
            "gap_db": seg["gap"],
            "lead_in_rms_db": _db(lead_in[0]),
            "aux_in_rms_db": _db(aux_in[0]),
            "lead_out_rms_db": _db(lead_out),
            "aux_out_rms_db": _db(aux_out),
            "measured_gap_db": round(_db(lead_out) - _db(aux_out), 3) if aux_out > 0 else None,
            "lead_out_peak": round(float(pk_lead[i]), 6),
            "aux_out_peak": round(float(pk_aux[i]), 6),
            "lead_gain_min": round(float(lead_g.min()) if lead_g.size else 1.0, 6),
            "aux_gain_min": round(float(aux_g.min()) if aux_g.size else 0.0, 6),
            "aux_gain_max": round(float(aux_g.max()) if aux_g.size else 0.0, 6),
        })

    tracks = {}
    for name, arr in (("real", real_a), ("music", music_a)):
        rms_in, peak_in = _rms_peak(arr, 0, n)
        curve = g_real if name == "real" else g_music
        tracks[name] = {
            "input_rms_db": _db(rms_in),
            "input_peak": round(peak_in, 6),
            "out_rms_db": _db(math.sqrt(sq_track[name] / max(n * 2, 1))),
            "out_peak": round(pk_track[name], 6),
            "gain_min": round(float(curve.min()), 6),
            "gain_max": round(float(curve.max()), 6),
        }

    total = float(sq_lead.sum() + sq_aux.sum())
    report = {
        "sr": sr,
        "samples": int(n),
        "duration_s": round(n / sr, 6),
        "ceiling": CEILING,
        "window_s": WIN_S,
        "hop_s": HOP_S,
        "fade_s": FADE_S,
        "tracks": tracks,
        "mix": {
            "peak": round(peak_out, 6),
            "rms_db": _db(math.sqrt(total / max(n * 2, 1))),
            "lead_overload": bool(lead_overload),
            "lead_preserved": not lead_overload,
            "lead_trim_db": _db(scale),
            "aux_trim_db": _db(aux_scale),
        },
        "segments": seg_report,
    }
    return out, report
