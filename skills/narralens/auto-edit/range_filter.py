"""NL-022 素材筛选：按帧采样给出可用区间建议；只建议，不自动删除。
"""
import math

BLACK_MEAN, WHITE_MEAN, UNIFORM_STD, BLUR_SHARP = 16.0, 239.0, 24.0, 15.0
MIN_SAMPLES, MIN_USABLE, MAX_GAP_RATIO = 3, 1.0, 0.5
REASON_CODES = ("CLEAN", "LOW_EVIDENCE", "ALL_BAD", "TOO_SHORT", "MANUAL_KEEP",
                "MANUAL_EXCLUDE", "MANUAL_TRIM",
                *(f"{pos}_{kind}" for pos in ("HEAD", "TAIL", "MID")
                  for kind in ("BLACK", "WHITE", "BLUR")))


def _num(value, name, low=None, high=None):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{name} must be a finite number")
    if (low is not None and value < low) or (high is not None and value > high):
        raise ValueError(f"{name} out of range [{low}, {high}]")
    return float(value)


def _kind(mean, std, sharp):
    if std <= UNIFORM_STD and (mean <= BLACK_MEAN or mean >= WHITE_MEAN):
        return "BLACK" if mean <= BLACK_MEAN else "WHITE"
    return "BLUR" if sharp < BLUR_SHARP else None


def _override(override, total):
    if override is None:
        return None
    if not isinstance(override, dict) or override.get("action") not in ("keep", "exclude", "trim"):
        raise ValueError("override.action must be keep, exclude or trim")
    if override["action"] != "trim":
        return override["action"], 0.0, total
    start = _num(override.get("start"), "override.start", 0.0, total)
    end = _num(override.get("end"), "override.end", 0.0, total)
    if start >= end:
        raise ValueError("override.trim needs start < end")
    return "trim", start, end


def decide(duration, samples, override=None):
    """返回 {status, start, end, reasons, override}；无人工指定时 override 为 None。"""
    total = _num(duration, "duration", 0.0)
    if total <= 0:
        raise ValueError("duration must be positive")
    manual = _override(override, total)
    rows = []
    for row in samples or []:
        if not isinstance(row, dict):
            raise ValueError("sample must be a dict")
        rows.append((_num(row.get("t"), "t", 0.0, total),
                     _kind(_num(row.get("mean"), "mean", 0.0, 255.0),
                           _num(row.get("std"), "std", 0.0),
                           _num(row.get("sharp"), "sharp", 0.0))))
    if any(b[0] < a[0] for a, b in zip(rows, rows[1:])):
        raise ValueError("samples must be time-ordered")
    times = [0.0, *[t for t, _ in rows], total]
    gaps = [b - a for a, b in zip(times, times[1:])]
    reasons, start, end = [], 0.0, total
    if len(rows) < MIN_SAMPLES or max(gaps) > total * MAX_GAP_RATIO:
        reasons.append("LOW_EVIDENCE")
    good = [i for i, (_, kind) in enumerate(rows) if kind is None]
    if rows and not good:
        reasons.append("ALL_BAD")
    elif good:
        first, last = good[0], good[-1]
        for pos, lo, hi in (("HEAD", 0, first), ("MID", first + 1, last), ("TAIL", last + 1, len(rows))):
            kinds = {rows[i][1] for i in range(lo, hi) if rows[i][1] is not None}
            reasons.extend(f"{pos}_{kind}" for kind in sorted(kinds))
        start = (rows[first - 1][0] + rows[first][0]) / 2 if first else 0.0
        end = (rows[last][0] + rows[last + 1][0]) / 2 if last < len(rows) - 1 else total
        if end - start < MIN_USABLE:
            reasons.append("TOO_SHORT")
    if manual:
        action, start, end = manual
        return {"status": "exclude" if action == "exclude" else "keep", "start": start, "end": end,
                "reasons": (reasons or ["CLEAN"]) + ["MANUAL_" + action.upper()], "override": action}
    blocking = [r for r in reasons if r in ("LOW_EVIDENCE", "ALL_BAD", "TOO_SHORT") or r.startswith("MID_")]
    if blocking:
        start, end = 0.0, total
    return {"status": "review" if blocking else "keep", "start": start, "end": end,
            "reasons": reasons or ["CLEAN"], "override": None}
