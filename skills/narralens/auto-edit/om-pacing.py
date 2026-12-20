#!/usr/bin/env python3
"""剪辑节奏诊断（本地、纯时长序列；不读媒体、不联网、不写文件）。

stdin : {"shots":[{"id":"S01","duration":3.4}, ...]}
可选键: fps(默认 30) scene_start(默认 0) target_duration(秒) beats/cues([秒,...])
        tolerance(默认 1.0) min_shot_seconds(默认 0.5)
stdout: JSON 诊断结果（上游入口、结果、变体、推荐、限制、未运行项）。

真实调用固定版 vendor/OpenMontage 的纯本地函数：
  lib/verify_scene_pacing.py : step_duration / trace / assert_alignment
  lib/scoring.py             : ProductionPathScore.weighted_score（权重为上游常量）
镜头 -> out step 的映射、变体生成与维度取值是本工具的适配，不是上游原生剪辑管线。
本工具不运行 OpenMontage 的任何 pipeline / compose / publish / analysis 工具。
"""

from __future__ import annotations

import sys

sys.dont_write_bytecode = True  # 禁止在 vendor 或本目录写 __pycache__

import argparse
import hashlib
import importlib.util
import json
import math
import re
import statistics
from pathlib import Path
from typing import Any

FORMAT = "narralens.om-pacing@1"
SCRIPT_PATH = "skills/narralens/auto-edit/om-pacing.py"
REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_UPSTREAM_ROOT = REPO_ROOT / "vendor" / "OpenMontage"
UPSTREAM_MODULES = {
    "verify_scene_pacing": "lib/verify_scene_pacing.py",
    "scoring": "lib/scoring.py",
}
REVEAL_PROBE = {"kind": "out", "text": "", "holdSeconds": 0.0}
OVERFLOW_GUESS = 0.5  # 仅用于探针；实际阈值由 detect_thresholds 从上游行为读出
UNDERFILL_GUESS = 5.0


class InputError(ValueError):
    """输入不合法（退出码 2）。"""


class UpstreamError(RuntimeError):
    """上游模块不可用（退出码 3）。"""


# --------------------------------------------------------------------------
# 上游装载（只读、按文件路径、记录摘要）
# --------------------------------------------------------------------------


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise UpstreamError(f"无法装载上游模块: {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def read_pinned_commit(root: Path) -> str:
    """只读解析 vendor 的 HEAD，不调用 git 子进程。"""
    try:
        git = root / ".git"
        if git.is_file():
            pointer = git.read_text(encoding="utf-8").strip()
            if not pointer.startswith("gitdir:"):
                return "UNKNOWN"
            gitdir = (root / pointer.split(":", 1)[1].strip()).resolve()
        else:
            gitdir = git
        head = (gitdir / "HEAD").read_text(encoding="utf-8").strip()
        if not head.startswith("ref: "):
            return head
        ref = head[5:].strip()
        ref_file = gitdir / ref
        if ref_file.is_file():
            return ref_file.read_text(encoding="utf-8").strip()
        packed = gitdir / "packed-refs"
        if packed.is_file():
            for line in packed.read_text(encoding="utf-8").splitlines():
                if line.endswith(" " + ref):
                    return line.split()[0]
        return "UNKNOWN"
    except (OSError, IndexError, UnicodeDecodeError):
        return "UNKNOWN"


def load_upstream(root: Path) -> dict[str, Any]:
    modules: dict[str, Any] = {}
    files: list[dict[str, Any]] = []
    for name, relative in UPSTREAM_MODULES.items():
        path = root / relative
        if not path.is_file():
            raise UpstreamError(f"缺少上游文件: {path}")
        modules[name] = _load_module(f"openmontage_{name}", path)
        files.append(
            {
                "module": name,
                "path": relative,
                "sha256": _sha256(path),
                "bytes": path.stat().st_size,
            }
        )
    pacing = modules["verify_scene_pacing"]
    for entry in ("step_duration", "trace", "assert_alignment"):
        if not callable(getattr(pacing, entry, None)):
            raise UpstreamError(f"上游缺少入口 verify_scene_pacing.{entry}")
    scoring = modules["scoring"]
    if not hasattr(scoring, "ProductionPathScore"):
        raise UpstreamError("上游缺少入口 scoring.ProductionPathScore")
    return {
        "root": str(root),
        "commit": read_pinned_commit(root),
        "files": files,
        "modules": modules,
    }


# --------------------------------------------------------------------------
# 输入校验
# --------------------------------------------------------------------------


def _number(doc: dict[str, Any], key: str, default: float, *, low: float, high: float) -> float:
    value = doc.get(key, default)
    if type(value) not in (int, float) or not math.isfinite(value):
        raise InputError(f"{key} 必须是有限数值")
    if not low <= float(value) <= high:
        raise InputError(f"{key} 必须在 [{low}, {high}] 内")
    return float(value)


def parse_payload(raw: str) -> dict[str, Any]:
    try:
        doc = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise InputError(f"stdin 不是合法 JSON: {exc}") from None
    if not isinstance(doc, dict):
        raise InputError("顶层必须是 JSON 对象")

    shots_raw = doc.get("shots")
    if not isinstance(shots_raw, list) or not shots_raw:
        raise InputError("shots 必须是非空数组")
    shots: list[dict[str, Any]] = []
    seen: set[str] = set()
    for index, item in enumerate(shots_raw, 1):
        if not isinstance(item, dict):
            raise InputError(f"shots[{index}] 必须是对象")
        sid = item.get("id")
        if not isinstance(sid, str) or not sid.strip():
            raise InputError(f"shots[{index}].id 必须是非空字符串")
        if sid in seen:
            raise InputError(f"重复的镜头 id: {sid}")
        seen.add(sid)
        duration = item.get("duration")
        if type(duration) not in (int, float) or not math.isfinite(duration) or duration <= 0:
            raise InputError(f"shots[{index}].duration 必须是有限正数")
        shots.append({"id": sid, "duration": float(duration)})

    fps = doc.get("fps", 30)
    if type(fps) is not int or not 1 <= fps <= 240:
        raise InputError("fps 必须是 1..240 的整数")

    cues_raw = doc.get("beats", doc.get("cues", []))
    if not isinstance(cues_raw, list):
        raise InputError("beats/cues 必须是数组")
    cues: list[float] = []
    for index, value in enumerate(cues_raw, 1):
        if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
            raise InputError(f"beats[{index}] 必须是有限非负数")
        cues.append(float(value))

    target = doc.get("target_duration")
    if target is not None:
        if type(target) not in (int, float) or not math.isfinite(target) or target <= 0:
            raise InputError("target_duration 必须是有限正数")
        target = float(target)

    return {
        "shots": shots,
        "fps": fps,
        "scene_start": _number(doc, "scene_start", 0.0, low=0.0, high=1e6),
        "target_duration": target,
        "cues": sorted(cues),
        "tolerance": _number(doc, "tolerance", 1.0, low=1e-6, high=1e3),
        "min_shot_seconds": _number(doc, "min_shot_seconds", 0.5, low=1e-3, high=1e3),
    }


# --------------------------------------------------------------------------
# 上游调用
# --------------------------------------------------------------------------


def detect_thresholds(pacing, fps: int) -> dict[str, Any]:
    """用四个最小探针读出上游 assert_alignment 的 overflow/underfill 阈值。"""
    step = {"kind": "out", "text": "probe", "holdSeconds": 0.0}
    cursor = pacing.step_duration(step, fps)

    def probe(gap: float) -> str | None:
        try:
            pacing.assert_alignment([step], 0.0, cursor + gap, [], fps=fps)
        except AssertionError as exc:
            return str(exc)
        return None

    over_fail = probe(-(OVERFLOW_GUESS + 0.01))
    over_ok = probe(-(OVERFLOW_GUESS - 0.01))
    under_fail = probe(UNDERFILL_GUESS + 0.01)
    under_ok = probe(UNDERFILL_GUESS - 0.01)
    overflow = OVERFLOW_GUESS if (over_fail and "overflow" in over_fail and over_ok is None) else None
    underfill = UNDERFILL_GUESS if (under_fail and "underfill" in under_fail and under_ok is None) else None
    return {
        "overflow_seconds": overflow,
        "underfill_seconds": underfill,
        "probes": {
            "gap_-0.51": "overflow" if over_fail and "overflow" in over_fail else "pass",
            "gap_-0.49": "pass" if over_ok is None else "error",
            "gap_+5.01": "underfill" if under_fail and "underfill" in under_fail else "pass",
            "gap_+4.99": "pass" if under_ok is None else "error",
        },
        "note": "阈值由探针实测读出；读不出时变体只瞄准零间隙，不假设上游常量。",
    }


def build_steps(shots: list[dict[str, Any]], fps: int, pacing) -> tuple[list[dict[str, Any]], float, list[dict[str, Any]]]:
    """把镜头映射为上游 out step，使 step_duration 精确等于镜头时长。"""
    reveal = pacing.step_duration(dict(REVEAL_PROBE), fps)
    steps: list[dict[str, Any]] = []
    drift: list[dict[str, Any]] = []
    for shot in shots:
        hold = shot["duration"] - reveal
        below = hold < 0
        step = {"kind": "out", "text": shot["id"], "holdSeconds": max(hold, 0.0)}
        model = pacing.step_duration(step, fps)
        steps.append(step)
        if below or abs(model - shot["duration"]) > 1e-9:
            drift.append(
                {
                    "shot": shot["id"],
                    "input_duration": round(shot["duration"], 6),
                    "model_duration": round(model, 6),
                    "delta": round(model - shot["duration"], 6),
                    "reason": "镜头短于上游 out step 的最小 reveal 帧时长，已按最小值建模",
                }
            )
    return steps, reveal, drift


def parse_findings(raw: str) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []
    for line in raw.splitlines():
        text = line.strip()
        if not text.startswith("- "):
            continue
        text = text[2:]
        kind = "unknown"
        if text.startswith("cue "):
            kind = "cue_miss"
        elif "overflow scene" in text:
            kind = "overflow"
        elif "underfill scene" in text:
            kind = "underfill"
        item: dict[str, Any] = {"kind": kind, "upstream_text": text}
        cue = re.match(
            r"cue ([0-9.]+)s \((.*?)\) has no visual within ±([0-9.]+)s — closest is (\w+) at ([0-9.]+)s \(([+-][0-9.]+)s off\)",
            text,
        )
        if cue:
            item.update(
                cue_time=float(cue.group(1)),
                cue_label=cue.group(2),
                tolerance=float(cue.group(3)),
                closest_kind=cue.group(4),
                closest_time=float(cue.group(5)),
                delta=float(cue.group(6)),
            )
        over = re.search(r"cursor ends at ([0-9.]+)s but scene_end is ([0-9.]+)s \(overflow ([0-9.]+)s\)", text)
        if over:
            item.update(cursor_end=float(over.group(1)), scene_end=float(over.group(2)), overflow=float(over.group(3)))
        under = re.search(r"underfill scene by ([0-9.]+)s", text)
        if under:
            item.update(underfill=float(under.group(1)))
        findings.append(item)
    return findings


def run_upstream_check(pacing, steps, scene_start, scene_end, cues, tolerance, fps) -> dict[str, Any]:
    cue_pairs = [(float(t), f"cue{index:02d}") for index, t in enumerate(cues, 1)]
    try:
        pacing.assert_alignment(steps, scene_start, scene_end, cue_pairs, tolerance=tolerance, fps=fps)
    except AssertionError as exc:
        raw = str(exc)
        return {"ran": True, "passed": False, "raw_error": raw, "findings": parse_findings(raw)}
    return {"ran": True, "passed": True, "raw_error": None, "findings": []}


def evaluate(pacing, shots, *, fps, scene_start, window, cues, tolerance) -> dict[str, Any]:
    """对一组镜头跑上游 trace + assert_alignment，返回结果与上游 landmark。"""
    steps, reveal, drift = build_steps(shots, fps, pacing)
    landmarks = pacing.trace(steps, scene_start, fps, quiet=True)
    cursor = sum(pacing.step_duration(step, fps) for step in steps)
    end_time = scene_start + cursor
    if window is None and not cues:
        check = {
            "ran": False,
            "passed": None,
            "raw_error": None,
            "findings": [],
            "reason": "未提供 target_duration 与 beats/cues，assert_alignment 不运行（NOT_RUN）",
        }
        scene_end = None
    else:
        scene_end = scene_start + (window if window is not None else cursor)
        check = run_upstream_check(pacing, steps, scene_start, scene_end, cues, tolerance, fps)
    return {
        "shots": [{"id": s["id"], "duration": round(s["duration"], 6)} for s in shots],
        "reveal_seconds": round(reveal, 6),
        "model_cursor": round(cursor, 6),
        "scene_end": None if scene_end is None else round(scene_end, 6),
        "end_time": round(end_time, 6),
        "landmarks": [
            {"shot": lm.text, "cut_in": lm.video_time, "kind": lm.kind, "source": "verify_scene_pacing.trace"}
            for lm in landmarks
        ],
        "model_drift": drift,
        "upstream_check": check,
    }


# --------------------------------------------------------------------------
# 变体生成（本工具适配；每个变体都重新送回上游校验）
# --------------------------------------------------------------------------


def _cut_times(durations: list[float], scene_start: float) -> list[float]:
    cuts, cursor = [], scene_start
    for duration in durations:
        cuts.append(cursor)
        cursor += duration
    return cuts


def variant_trim(shots, need, min_shot, start_index=0):
    out = [dict(s) for s in shots]
    remaining = need
    changes = []
    for index in sorted(range(start_index, len(out)), key=lambda i: -out[i]["duration"]):
        if remaining <= 1e-9:
            break
        room = out[index]["duration"] - min_shot
        if room <= 0:
            continue
        cut = min(room, remaining)
        before = out[index]["duration"]
        out[index]["duration"] = before - cut
        remaining -= cut
        changes.append(
            {
                "shot": out[index]["id"],
                "action": "trim",
                "from": round(before, 6),
                "to": round(out[index]["duration"], 6),
                "selection_impact": "in_out",
            }
        )
    return out, changes, remaining


def variant_drop(shots, need, underfill_slack):
    durations = [s["duration"] for s in shots]
    total = sum(durations)
    picked: list[int] = []
    single = [i for i, d in enumerate(durations) if need <= d <= need + max(underfill_slack - 0.5, 0.0)]
    if single:
        picked = [min(single, key=lambda i: durations[i])]
    else:
        order = sorted(range(len(shots)), key=lambda i: -durations[i])
        remaining = need
        for index in order:
            if remaining <= 1e-9 or len(picked) >= len(shots) - 1:
                break
            picked.append(index)
            remaining -= durations[index]
    kept = [dict(s) for index, s in enumerate(shots) if index not in picked]
    changes = [
        {
            "shot": shots[index]["id"],
            "action": "drop",
            "from": round(shots[index]["duration"], 6),
            "to": 0.0,
            "selection_impact": "drop",
        }
        for index in picked
    ]
    return kept, changes, total - sum(s["duration"] for s in kept)


def variant_extend(shots, deficit):
    out = [dict(s) for s in shots]
    if not out:
        return out, [], deficit
    before = out[-1]["duration"]
    out[-1]["duration"] = before + deficit
    change = {
        "shot": out[-1]["id"],
        "action": "extend",
        "from": round(before, 6),
        "to": round(out[-1]["duration"], 6),
        "selection_impact": "in_out",
    }
    return out, [change], 0.0


def anchored_cut_indices(durations, scene_start, cues, tolerance):
    """返回已落在 cue 容差内的切点下标；改动这些切点之前的镜头会破坏对齐。"""
    cuts = _cut_times(durations, scene_start)
    anchored = set()
    for cue in cues:
        index = min(range(len(cuts)), key=lambda i: abs(cuts[i] - cue))
        if abs(cuts[index] - cue) <= tolerance:
            anchored.add(index)
    return anchored


def variant_snap(shots, cues, scene_start, min_shot):
    durations = [s["duration"] for s in shots]
    changes: list[dict[str, Any]] = []
    notes: list[str] = []
    for cue in cues:
        cuts = _cut_times(durations, scene_start)
        index = min(range(len(cuts)), key=lambda i: abs(cuts[i] - cue))
        delta = cue - cuts[index]
        if abs(delta) <= 1e-9:
            continue
        if index == 0:
            notes.append(f"cue {cue:.2f}s 只能对齐首切点 {cuts[0]:.2f}s（固定在 scene_start），未移动")
            continue
        before = durations[index - 1]
        after = before + delta
        if after < min_shot:
            notes.append(f"cue {cue:.2f}s 需要把 {shots[index - 1]['id']} 改到 {after:.2f}s，低于最小镜头时长，未改")
            continue
        durations[index - 1] = after
        changes.append(
            {
                "shot": shots[index - 1]["id"],
                "action": "trim" if delta < 0 else "extend",
                "from": round(before, 6),
                "to": round(after, 6),
                "selection_impact": "in_out",
                "reason": f"把 {shots[index]['id']} 的入点从 {cuts[index]:.2f}s 移到 cue {cue:.2f}s",
            }
        )
    out = [{"id": s["id"], "duration": d} for s, d in zip(shots, durations)]
    return out, changes, notes


# --------------------------------------------------------------------------
# 本地统计与评分映射
# --------------------------------------------------------------------------


def rhythm_stats(shots) -> dict[str, Any]:
    durations = [s["duration"] for s in shots]
    total = sum(durations)
    mean = total / len(durations)
    median = statistics.median(durations)
    stdev = statistics.pstdev(durations) if len(durations) > 1 else 0.0
    return {
        "source": "local_computation",
        "count": len(durations),
        "total_seconds": round(total, 6),
        "mean_seconds": round(mean, 6),
        "median_seconds": round(median, 6),
        "min_seconds": round(min(durations), 6),
        "max_seconds": round(max(durations), 6),
        "stdev_seconds": round(stdev, 6),
        "cv": round(stdev / mean, 6) if mean else 0.0,
        "short_shots_lt_1s": sum(1 for d in durations if d < 1.0),
        "long_shots_gt_2x_median": sum(1 for d in durations if d > 2 * median),
    }


def score_variant(scoring, baseline_shots, variant_shots, check, window, cues, changes) -> dict[str, Any]:
    """用上游 ProductionPathScore 的权重给剪辑变体打分；维度取值是本工具映射。"""
    durations = [s["duration"] for s in variant_shots]
    total = sum(durations)
    mean = total / len(durations) if durations else 0.0
    stdev = statistics.pstdev(durations) if len(durations) > 1 else 0.0
    cv = stdev / mean if mean else 0.0
    changed = {c["shot"] for c in changes}
    base_by_id = {s["id"]: s["duration"] for s in baseline_shots}
    largest = max((abs(s["duration"] - base_by_id.get(s["id"], s["duration"])) for s in variant_shots), default=0.0)
    dropped = sum(1 for c in changes if c["action"] == "drop")

    if check["passed"] is True:
        delivery_fit, capability = 1.0, 1.0
    elif check["passed"] is False:
        delivery_fit, capability = 0.2, 0.6
    else:
        delivery_fit, capability = 0.5, 0.3

    aligned = 0
    if cues and check["ran"]:
        aligned = len(cues) - sum(1 for f in check["findings"] if f["kind"] == "cue_miss")
        cue_ratio = aligned / len(cues)
    else:
        cue_ratio = 1.0 if not cues else 0.5

    dimensions = {
        "delivery_fit": delivery_fit,
        "quality_fit": round(0.5 * cue_ratio + 0.5 * (1 - min(1.0, cv)), 6),
        "capability_confidence": capability,
        "fallback_integrity": 0.5 if dropped else 1.0,
        "budget_fit": round(1 - min(1.0, abs(total - window) / window), 6) if window else 0.5,
        "speed_fit": round(1 - min(1.0, len(changed) / max(1, len(baseline_shots))), 6),
        "controllability": round(1 - min(1.0, largest / max(total, 1e-9)), 6),
        "consistency_fit": round(1 - min(1.0, cv), 6),
    }
    score = scoring.ProductionPathScore(path_label="variant", **dimensions)
    return {
        "entry": "scoring.ProductionPathScore.weighted_score",
        "weights": "upstream_constants",
        "dimension_source": "local_mapping",
        "dimensions": dimensions,
        "weighted_score": round(score.weighted_score, 6),
    }


SCORING_MAPPING = [
    "delivery_fit = 上游 assert_alignment 是否通过（通过 1.0 / 未运行 0.5 / 失败 0.2）",
    "quality_fit = 0.5*cue 命中率 + 0.5*(1 - 时长变异系数)",
    "capability_confidence = 上游校验是否实际运行并通过（1.0 / 0.6 / 0.3）",
    "fallback_integrity = 是否丢弃镜头（丢镜 0.5，素材不可逆；只改时长 1.0）",
    "budget_fit = 与 target_duration 的接近程度（无目标 0.5）",
    "speed_fit = 改动镜头占比越少越高",
    "controllability = 单镜最大改动量占总时长比例越小越高",
    "consistency_fit = 1 - 时长变异系数",
]


# --------------------------------------------------------------------------
# 主流程
# --------------------------------------------------------------------------


def diagnose(payload: dict[str, Any], upstream: dict[str, Any]) -> dict[str, Any]:
    pacing = upstream["modules"]["verify_scene_pacing"]
    scoring = upstream["modules"]["scoring"]
    shots = payload["shots"]
    fps = payload["fps"]
    scene_start = payload["scene_start"]
    window = payload["target_duration"]
    cues = payload["cues"]
    tolerance = payload["tolerance"]
    min_shot = payload["min_shot_seconds"]

    thresholds = detect_thresholds(pacing, fps)
    overflow_slack = thresholds["overflow_seconds"] or 0.0
    underfill_slack = thresholds["underfill_seconds"] or 0.0

    baseline = evaluate(pacing, shots, fps=fps, scene_start=scene_start, window=window, cues=cues, tolerance=tolerance)
    base_check = baseline["upstream_check"]
    kinds = {f["kind"] for f in base_check["findings"]}
    numeric_overflow = window is not None and baseline["model_cursor"] > window + overflow_slack + 1e-9
    numeric_underfill = window is not None and baseline["model_cursor"] < window - underfill_slack - 1e-9
    if base_check["findings"] and not kinds & {"overflow", "underfill", "cue_miss"}:
        kinds = set()
        if numeric_overflow:
            kinds.add("overflow")
        if numeric_underfill:
            kinds.add("underfill")

    variants: list[dict[str, Any]] = []

    def add_variant(name: str, variant_shots, changes, notes=None) -> None:
        result = evaluate(
            pacing, variant_shots, fps=fps, scene_start=scene_start, window=window, cues=cues, tolerance=tolerance
        )
        variants.append(
            {
                "name": name,
                "changes": changes,
                "notes": notes or [],
                "result": result,
                "scoring": score_variant(scoring, shots, variant_shots, result["upstream_check"], window, cues, changes),
            }
        )

    need = baseline["model_cursor"] - window if window is not None else 0.0
    if "overflow" in kinds:
        trimmed, changes, remaining = variant_trim(shots, need, min_shot)
        trim_notes = [f"仍差 {remaining:.3f}s 未能裁完"] if remaining > 1e-9 else []
        add_variant("trim_to_window", trimmed, changes, trim_notes)
        dropped, drop_changes, removed = variant_drop(shots, need, underfill_slack)
        add_variant("drop_to_window", dropped, drop_changes, [f"共移除 {removed:.3f}s"])

    if "underfill" in kinds:
        extended, changes, _ = variant_extend(shots, window - baseline["model_cursor"])
        add_variant("extend_last_shot", extended, changes, ["上游提示：Add a closer pause（延长末镜）"])

    if "cue_miss" in kinds:
        snapped, changes, notes = variant_snap(shots, cues, scene_start, min_shot)
        add_variant("snap_cuts_to_cues", snapped, changes, notes)

    if len(kinds & {"overflow", "underfill", "cue_miss"}) > 1:
        working = [dict(s) for s in shots]
        notes: list[str] = []
        snap_changes: list[dict[str, Any]] = []
        if "cue_miss" in kinds:
            working, snap_changes, notes = variant_snap(working, cues, scene_start, min_shot)
        anchored = anchored_cut_indices([s["duration"] for s in working], scene_start, cues, tolerance)
        protect = max(anchored) if anchored else 0
        if protect:
            notes.append(f"前 {protect} 个镜头时长保持不变，以维持已对齐的 cue 切点")
        total = sum(s["duration"] for s in working)
        fit_changes: list[dict[str, Any]] = []
        if window is not None and total > window + 1e-9:
            working, fit_changes, remaining = variant_trim(working, total - window, min_shot, protect)
            if remaining > 1e-9:
                notes.append(f"保护段之后仅剩 {remaining:.3f}s 可裁，已放宽保护范围")
                working, extra, remaining = variant_trim(working, remaining, min_shot, 0)
                fit_changes += extra
            if remaining > 1e-9:
                notes.append(f"裁剪后仍差 {remaining:.3f}s")
        elif window is not None and total < window - 1e-9:
            working, fit_changes, _ = variant_extend(working, window - total)
        add_variant("snap_then_fit", working, snap_changes + fit_changes, [n for n in notes if n])

    def rank(item: dict[str, Any]) -> tuple[int, float]:
        passed = item["result"]["upstream_check"]["passed"]
        order = {True: 2, None: 1, False: 0}[passed]
        return (order, item["scoring"]["weighted_score"])

    variants.sort(key=rank, reverse=True)

    alternatives = [
        {
            "variant": item["name"],
            "upstream_passed": item["result"]["upstream_check"]["passed"],
            "weighted_score": item["scoring"]["weighted_score"],
        }
        for item in variants
    ]

    recommendations: list[dict[str, Any]] = []
    if base_check["passed"] is True:
        recommendation = {
            "variant": "baseline",
            "action": "no_change",
            "reason": "上游 assert_alignment 已通过，不建议改动选段",
            "alternatives": alternatives,
        }
    elif variants:
        best = variants[0]
        best_passed = best["result"]["upstream_check"]["passed"]
        recommendation = {
            "variant": best["name"],
            "action": "apply_variant" if best_passed else "review_only",
            "reason": (
                "该变体经上游 assert_alignment 复验通过"
                if best_passed
                else "没有变体通过上游校验，仅供人工复核"
            ),
            "changes": best["changes"],
            "alternatives": alternatives,
        }
        for change in best["changes"]:
            recommendations.append(
                {
                    "shot": change["shot"],
                    "action": change["action"],
                    "from": change["from"],
                    "to": change["to"],
                    "selection_impact": change["selection_impact"],
                    "upstream_evidence": best["result"]["upstream_check"]["raw_error"] or "upstream check passed",
                }
            )
    else:
        recommendation = {
            "variant": None,
            "action": "none",
            "reason": "上游校验未给出可自动化的改动方向，或未提供窗口与 cue",
        }

    for finding in base_check["findings"]:
        recommendations.append(
            {
                "action": "finding",
                "kind": finding["kind"],
                "upstream_evidence": finding["upstream_text"],
                "selection_impact": "drop" if finding["kind"] == "overflow" else "in_out",
            }
        )

    return {
        "format": FORMAT,
        "generated_by": SCRIPT_PATH,
        "scope": "LOCAL_DIAGNOSTIC_ONLY",
        "upstream": {
            "root": str(Path(upstream["root"])),
            "commit": upstream["commit"],
            "files": upstream["files"],
            "entries_used": [
                {
                    "entry": "verify_scene_pacing.step_duration",
                    "use": "读出 out step 的 reveal 帧时长，并逐镜核对模型时长",
                    "native_or_adapted": "native_call",
                },
                {
                    "entry": "verify_scene_pacing.trace",
                    "use": "取每个镜头入点的上游 landmark 时间（quiet=True）",
                    "native_or_adapted": "native_call",
                },
                {
                    "entry": "verify_scene_pacing.assert_alignment",
                    "use": "cue 对齐与场景溢出/欠填判定；阈值由探针实测",
                    "native_or_adapted": "native_call",
                },
                {
                    "entry": "scoring.ProductionPathScore.weighted_score",
                    "use": "给剪辑变体排序（权重为上游常量）",
                    "native_or_adapted": "adapted_call",
                },
            ],
            "thresholds": thresholds,
            "model_mapping": {
                "kind": "out",
                "note": "镜头 -> out step（reveal 帧 + holdSeconds）为本工具适配；非上游原生剪辑模型",
            },
        },
        "input": {
            "shot_count": len(shots),
            "fps": fps,
            "scene_start": scene_start,
            "target_duration": window,
            "cues": cues,
            "tolerance": tolerance,
            "min_shot_seconds": min_shot,
        },
        "baseline": baseline,
        "rhythm": rhythm_stats(shots),
        "variants": variants,
        "recommendation": recommendation,
        "recommendations": recommendations,
        "scoring_mapping": SCORING_MAPPING,
        "limitations": [
            "只诊断时长序列：不读媒体、不做切镜检测、内容理解、声音或画面分析。",
            "镜头到 out step 的映射、变体生成与评分维度取值是本工具适配，不是上游原生剪辑管线。",
            "未运行 OpenMontage 的任何 pipeline / compose / publish / tools/analysis 工具，不构成全管线复现。",
            "trace 的 landmark 时间由上游四舍五入到 0.01s；帧精确只体现在 reveal 帧数上。",
            "未提供 target_duration 与 beats/cues 时 assert_alignment 不运行（NOT_RUN），只有 step_duration/trace 结果。",
            "变体是建议，不写工程、不改源、未接入 EditProposal/C06，不等于正式采用。",
            "上游为 AGPL v3；本工具仅运行时调用，未复制上游代码，分发前需另行核对义务。",
            "未做人工或独审；不是 NL-021 对标结论。",
        ],
        "not_run": [
            "lib/pipeline_loader.py 及六条 pipeline",
            "tools/analysis 下 scene_detect.py / frame_sampler.py / audio_probe.py / audio_energy.py",
            "compose / publish / 正式工程写入 / 渲染导出",
            "真实素材、真实 cue（音乐节拍或旁白时码）",
        ],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="剪辑节奏诊断（本地、纯时长序列）")
    parser.add_argument("--upstream-root", type=Path, default=DEFAULT_UPSTREAM_ROOT)
    parser.add_argument("--compact", action="store_true", help="输出单行 JSON")
    args = parser.parse_args(argv)

    raw = sys.stdin.read()
    try:
        payload = parse_payload(raw)
        upstream = load_upstream(args.upstream_root)
        report = diagnose(payload, upstream)
    except InputError as exc:
        json.dump({"format": FORMAT, "error": {"kind": "invalid_input", "message": str(exc)}}, sys.stdout, ensure_ascii=False)
        sys.stdout.write("\n")
        print(f"invalid input: {exc}", file=sys.stderr)
        return 2
    except UpstreamError as exc:
        json.dump({"format": FORMAT, "error": {"kind": "upstream_unavailable", "message": str(exc)}}, sys.stdout, ensure_ascii=False)
        sys.stdout.write("\n")
        print(f"upstream unavailable: {exc}", file=sys.stderr)
        return 3

    json.dump(report, sys.stdout, ensure_ascii=False, indent=None if args.compact else 2)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
