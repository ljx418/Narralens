#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""NL029 R8 — 本地可复用媒体 QC（Python 标准库 + ffmpeg/ffprobe）。

用法:
    python3 mv_qc.py FILE1 [FILE2 ...]

向 stdout 输出一个 JSON 数组，数组元素与输入文件一一对应（同序）。
每个文件做两次全解码：
  1) ffprobe -count_frames   -> 视频尺寸 / 帧数 / 流时长
  2) ffmpeg 全解码 + 滤镜    -> 黑帧、冻结、ebur128(LUFS/true peak)、静音、解码错误

约束:
  * 只用标准库；ffmpeg/ffprobe 通过 subprocess 列表参数调用，绝不经过 shell。
  * 线程数固定为 1（-threads / -filter_threads），可用环境变量 QC_THREADS 覆盖。
  * 文件名安全：输入一律转成绝对路径后再交给 ffmpeg/ffprobe，
    因此以 "-" 开头的文件名不会被当成选项；含空格/引号/换行的名字也安全。
  * 退出码：全部文件 ok 时为 0；有任一文件失败为 1；用法错误为 2。
    无论成功失败，stdout 都会输出完整 JSON 数组。

环境变量: QC_FFMPEG, QC_FFPROBE, QC_THREADS, QC_PROBE_TIMEOUT, QC_DECODE_TIMEOUT
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys

FFMPEG = os.environ.get("QC_FFMPEG", "ffmpeg")
FFPROBE = os.environ.get("QC_FFPROBE", "ffprobe")
THREADS = os.environ.get("QC_THREADS", "1")
PROBE_TIMEOUT = float(os.environ.get("QC_PROBE_TIMEOUT", "600"))
DECODE_TIMEOUT = float(os.environ.get("QC_DECODE_TIMEOUT", "3600"))

VIDEO_FILTERS = "blackdetect=d=0.1:pix_th=0.10,freezedetect=n=0.001:d=0.5"
AUDIO_FILTERS = "silencedetect=n=-50dB:d=0.5,ebur128=peak=true"

MAX_ERROR_LINES = 20
MAX_ERROR_LINE_LEN = 300

_NUM = r"(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|-?inf)"
_BLACK = re.compile(r"black_start:" + _NUM + r" black_end:" + _NUM + r" black_duration:" + _NUM)
_FREEZE_START = re.compile(r"freezedetect\.freeze_start: " + _NUM)
_FREEZE_END = re.compile(r"freezedetect\.freeze_end: " + _NUM)
_FREEZE_DUR = re.compile(r"freezedetect\.freeze_duration: " + _NUM)
_SIL_START = re.compile(r"silence_start: " + _NUM)
_SIL_END = re.compile(r"silence_end: " + _NUM)
_SIL_DUR = re.compile(r"silence_duration: " + _NUM)
_LUFS = re.compile(r"\bI:\s*" + _NUM + r"\s*LUFS")
_LRA = re.compile(r"\bLRA:\s*" + _NUM + r"\s*LU")
_TRUE_PEAK = re.compile(r"True peak:\s*\n?\s*Peak:\s*" + _NUM + r"\s*dBFS")
_ERR = re.compile(
    r"(?i)(error|invalid data|corrupt|missing picture|no frame|conceal|broken|"
    r"unrecognized|failed|cannot|unable|not supported)"
)


# --------------------------------------------------------------------------- 工具

def safe_path(path: str) -> str:
    """把用户给的路径转成可安全交给 ffmpeg/ffprobe 的绝对路径。"""
    if not isinstance(path, str) or path == "":
        raise ValueError("empty path")
    if "\x00" in path:
        raise ValueError("NUL byte in path")
    return os.path.abspath(path)


def build_probe_cmd(path: str) -> list:
    return [
        FFPROBE, "-hide_banner", "-v", "error",
        "-threads", THREADS,
        "-count_frames",
        "-show_format", "-show_streams",
        "-of", "json",
        "-i", safe_path(path),
    ]


def build_decode_cmd(path: str) -> list:
    return [
        FFMPEG, "-hide_banner", "-nostdin", "-nostats", "-v", "info",
        "-threads", THREADS,
        "-filter_threads", THREADS,
        "-i", safe_path(path),
        "-map", "0:V:0?", "-map", "0:a:0?",
        "-vf", VIDEO_FILTERS,
        "-af", AUDIO_FILTERS,
        "-f", "null", "-",
    ]


def _run(cmd: list, timeout: float):
    """返回 (returncode|None, stdout, stderr)。超时返回 None + 说明。"""
    try:
        p = subprocess.run(
            cmd,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        return None, "", "timeout after %ss: %s" % (timeout, cmd[0])
    return (
        p.returncode,
        p.stdout.decode("utf-8", "replace"),
        p.stderr.decode("utf-8", "replace"),
    )


def _f(value):
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    if v != v or v in (float("inf"), float("-inf")):
        return None
    return round(v, 3)


# --------------------------------------------------------------------------- 解析

def parse_intervals(text, start_re, end_re, dur_re, total):
    """解析 start/end/duration 三元组日志，返回 (总时长, 事件列表)。

    未闭合的区间（只有 start）按 total - start 收尾；total 未知则记 0。
    """
    events = []
    pending = None
    total_time = 0.0
    for line in text.splitlines():
        m = start_re.search(line)
        if m:
            pending = _f(m.group(1))
            continue
        m = end_re.search(line)
        if m and pending is not None:
            end = _f(m.group(1))
            md = dur_re.search(line)
            dur = _f(md.group(1)) if md else None
            if dur is None:
                dur = max(0.0, (end or 0.0) - pending) if end is not None else 0.0
            events.append({"start": pending, "end": end, "duration": round(dur, 3)})
            total_time += dur
            pending = None
    if pending is not None:
        dur = max(0.0, (total or 0.0) - pending) if total else 0.0
        events.append({"start": pending, "end": total, "duration": round(dur, 3)})
        total_time += dur
    return round(total_time, 3), events


def parse_black(text, total=None):
    total_time = 0.0
    events = []
    for m in _BLACK.finditer(text):
        start, end, dur = (_f(m.group(i)) for i in (1, 2, 3))
        dur = dur if dur is not None else max(0.0, (end or 0.0) - (start or 0.0))
        events.append({"start": start, "end": end, "duration": round(dur, 3)})
        total_time += dur
    return round(total_time, 3), events


def parse_freeze(text, total=None):
    return parse_intervals(text, _FREEZE_START, _FREEZE_END, _FREEZE_DUR, total)


def parse_silence(text, total=None):
    return parse_intervals(text, _SIL_START, _SIL_END, _SIL_DUR, total)


def parse_ebur128(text):
    """返回 (integrated LUFS, LRA, true peak dBFS)。"""
    idx = text.rfind("Summary:")
    tail = text[idx:] if idx >= 0 else ""
    if not tail:
        return None, None, None

    def grab(rx):
        m = rx.search(tail)
        return _f(m.group(1)) if m else None

    return grab(_LUFS), grab(_LRA), grab(_TRUE_PEAK)


def parse_errors(text):
    out = []
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("Input #") or not _ERR.search(line):
            continue
        if len(line) > MAX_ERROR_LINE_LEN:
            line = line[:MAX_ERROR_LINE_LEN] + "..."
        if line not in out:
            out.append(line)
        if len(out) >= MAX_ERROR_LINES:
            break
    return out


# --------------------------------------------------------------------------- 主流程

def _pick_stream(streams, kind):
    for s in streams:
        if s.get("codec_type") == kind and not s.get("disposition", {}).get("attached_pic"):
            return s
    return None


def _duration(stream, fmt):
    d = _f((stream or {}).get("duration"))
    if d is None:
        d = _f((fmt or {}).get("duration"))
    return d


def check_file(path: str) -> dict:
    """对单个文件做完整 QC，返回结果 dict（不抛异常，失败写进 error 字段）。"""
    res = {
        "file": path,
        "ok": False,
        "error": None,
        "video": None,
        "audio": None,
        "av_duration_diff": None,
        "black_time": None,
        "freeze_time": None,
        "silence_time": None,
        "lufs_i": None,
        "lra": None,
        "true_peak_dbfs": None,
        "decode_exit_code": None,
        "decode_errors": [],
        "events": {"black": [], "freeze": [], "silence": []},
    }

    try:
        real = safe_path(path)
    except ValueError as exc:
        res["error"] = "unsafe path: %s" % exc
        return res

    if not os.path.isfile(real):
        res["error"] = "not a regular file: %s" % real
        return res
    if not os.access(real, os.R_OK):
        res["error"] = "file not readable: %s" % real
        return res

    # ---- 1) ffprobe：尺寸 / 帧数 / 流时长（-count_frames 即全解码计数）
    fmt = {}
    streams = []
    probe_rc, probe_out, probe_err = _run(build_probe_cmd(path), PROBE_TIMEOUT)
    res["probe_exit_code"] = probe_rc
    if probe_rc is None:
        res["error"] = probe_err.strip() or "ffprobe timeout"
        return res
    try:
        info = json.loads(probe_out or "{}")
        fmt = info.get("format") or {}
        streams = info.get("streams") or []
    except ValueError:
        res["error"] = "ffprobe output not JSON: %s" % (probe_err.strip()[:200] or "exit %s" % probe_rc)
        return res

    v = _pick_stream(streams, "video")
    a = _pick_stream(streams, "audio")
    if v is not None:
        frames = v.get("nb_read_frames") or v.get("nb_frames")
        try:
            frames = int(frames)
        except (TypeError, ValueError):
            frames = None
        res["video"] = {
            "width": v.get("width"),
            "height": v.get("height"),
            "frames": frames,
            "codec": v.get("codec_name"),
            "pix_fmt": v.get("pix_fmt"),
            "r_frame_rate": v.get("r_frame_rate"),
            "duration": _duration(v, fmt),
        }
    if a is not None:
        res["audio"] = {
            "codec": a.get("codec_name"),
            "sample_rate": a.get("sample_rate"),
            "channels": a.get("channels"),
            "duration": _duration(a, fmt),
        }

    vdur = (res["video"] or {}).get("duration")
    adur = (res["audio"] or {}).get("duration")
    if vdur is not None and adur is not None:
        res["av_duration_diff"] = round(abs(adur - vdur), 3)

    # ---- 2) ffmpeg：全解码 + 滤镜
    rc, _out, err = _run(build_decode_cmd(path), DECODE_TIMEOUT)
    res["decode_exit_code"] = rc
    total = _f(fmt.get("duration")) or vdur or adur

    res["black_time"], res["events"]["black"] = parse_black(err, total)
    res["freeze_time"], res["events"]["freeze"] = parse_freeze(err, total)
    res["silence_time"], res["events"]["silence"] = parse_silence(err, total)
    lufs, lra, peak = parse_ebur128(err)
    res["lufs_i"], res["lra"], res["true_peak_dbfs"] = lufs, lra, peak

    errs = parse_errors(err)
    if rc is None:
        errs.append(err.strip() or "ffmpeg timeout")
    elif rc != 0:
        errs.append("ffmpeg exited with code %d" % rc)
    if probe_rc != 0:
        errs.append("ffprobe exited with code %d" % probe_rc)
    res["decode_errors"] = errs[:MAX_ERROR_LINES]

    res["ok"] = bool(rc == 0 and probe_rc == 0 and not res["decode_errors"])
    if not res["ok"] and res["error"] is None:
        res["error"] = res["decode_errors"][0] if res["decode_errors"] else "decode failed"
    return res


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if any(x in ("-h", "--help") for x in argv):
        sys.stdout.write(__doc__.strip() + "\n")
        return 0
    if not argv:
        sys.stderr.write("usage: python3 mv_qc.py FILE1 [FILE2 ...]\n")
        return 2
    for tool in (FFMPEG, FFPROBE):
        if shutil.which(tool) is None and not os.path.isfile(tool):
            sys.stderr.write("missing required tool: %s\n" % tool)
            return 2

    results = [check_file(p) for p in argv]
    json.dump(results, sys.stdout, indent=2, ensure_ascii=False)
    sys.stdout.write("\n")
    sys.stdout.flush()
    return 0 if all(r.get("ok") for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())
