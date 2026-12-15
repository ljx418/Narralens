#!/usr/bin/env python3
"""NL-012 V2 background candidate planner: read-only, offline, no media, no writes.

Merges the bound candidate windows (V2_BOUND_WINDOWS.json) onto the 43-paragraph
timeline of the existing NL-005 six-chapter source map, then fills every remaining
frame of every paragraph with reuse slices so each paragraph is covered exactly
once: no overlap, no gap.

Nothing is written. Nothing is decoded. No media file is opened, hashed or
probed; the byte digests come from the binding receipt. The plan is a candidate
for review, not an adopted timeline.

Usage:
    python3 docs/execution/nl-012-long-film-performance/plan-v2-backgrounds.py
    python3 docs/execution/nl-012-long-film-performance/plan-v2-backgrounds.py \
        --bindings /path/to/V2_BOUND_WINDOWS.next.json --ndjson
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
DEFAULT_BINDINGS = ROOT / "V2_BOUND_WINDOWS.json"
DEFAULT_BASELINE = REPO / "docs" / "execution" / "nl-005-full-film-continuation" / "fullfilm-source-map.json"

FILM_FPS = 30
MAX_SLICE_FRAMES = 240          # the baseline clip rhythm, reused as the fill cap
REUSE_SUBRANGE = True           # rotate inside a verified window instead of repeating it whole


# ----------------------------------------------------------------- helpers
def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def expand(path: str) -> str:
    """'~/x' -> '/home/user/x'. prepare-background-assets.py opens source_path
    directly, so the plan must carry an absolute path, not a tilde form."""
    return os.path.expanduser(path)


def source_key_for(path: str, digest: str) -> str:
    stem = Path(path).stem
    if stem and not (len(stem) == 64 and all(c in "0123456789abcdef" for c in stem)):
        return "v2-" + stem
    return "v2-obj-" + digest[:12]


def load_json(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as stream:
        return json.load(stream)


# ----------------------------------------------------------------- model
class Candidate:
    """One bound window: a verified media interval that may also be reused."""

    def __init__(self, index: int, row: dict):
        self.index = index                 # original window index inside the binding file
        self.uid = row["uid"]
        self.paragraph = row["paragraph"]
        self.span = [int(row["span"][0]), int(row["span"][1])]
        self.frames = self.span[1] - self.span[0]
        self.path = row["path"]
        self.path_abs = expand(row["path"])
        self.sha256 = row["sha256"]
        self.offset_seconds = float(row["offset_seconds"])
        self.crop = row.get("crop")
        self.sample_sha256 = row.get("sample_sha256")
        self.chapter = self.paragraph.split("-")[0]
        self.source_key = source_key_for(self.path, self.sha256)
        self.cursor = None                  # frames already consumed inside the current segment
        self.round = 0                     # current segment round
        self.used_round = 0                # the round the slice just taken came from

    @property
    def topic(self) -> str:
        """Topic proxy for 'same theme': the identity of the media file."""
        return self.sha256

    def take(self, wanted: int) -> tuple[int, int]:
        """Rotate through a verified interval, restarting before a tiny tail."""
        if self.cursor is None or self.cursor + wanted > self.frames:
            if self.cursor is not None:
                self.round += 1
            self.cursor = 0
        self.used_round = self.round
        start = self.cursor
        self.cursor += wanted
        return start, wanted


class Planner:
    def __init__(self, candidates: list[Candidate], baseline: dict):
        self.candidates = candidates
        self.by_paragraph: dict[str, list[Candidate]] = {}
        self.starts = {}
        self.last_uid = None
        self.uses = {}
        meta = {p["paragraph_id"]: p for p in baseline["paragraphs"]}
        for cand in candidates:
            para = meta.get(cand.paragraph)
            if not para or not (para["start_frame"] <= cand.span[0] < cand.span[1] <= para["end_frame"]):
                raise ValueError(f"binding outside paragraph: {cand.uid}")
            self.by_paragraph.setdefault(cand.paragraph, []).append(cand)
            self.starts[cand.span[0]] = cand.uid

    # ---- one paragraph ---------------------------------------------------
    def plan_paragraph(self, para: dict) -> dict:
        pid = para["paragraph_id"]
        start, end = int(para["start_frame"]), int(para["end_frame"])
        bound = sorted(self.by_paragraph.get(pid, []), key=lambda c: c.span[0])

        # the baseline lineage: which legacy clip covered which frame
        lineage = []
        for cut in para.get("background_slices", []):
            a = start + int(cut.get("paragraph_start_frame", 0))
            b = a + int(cut["duration_frames"])
            lineage.append((a, b, cut))

        def legacy_at(frame: int) -> dict:
            for a, b, cut in lineage:
                if a <= frame < b:
                    return {
                        "legacy_clip_id": cut.get("legacy_clip_id"),
                        "legacy_scene_id": cut.get("legacy_scene_id"),
                        "baseline_source_key": cut.get("source_key"),
                    }
            return {"legacy_clip_id": None, "legacy_scene_id": None, "baseline_source_key": None}

        # gaps = the complement of the bound windows inside the paragraph
        gaps = []
        cursor = start
        for cand in bound:
            if cand.span[0] > cursor:
                gaps.append([cursor, cand.span[0]])
            cursor = max(cursor, cand.span[1])
        if cursor < end:
            gaps.append([cursor, end])

        slices: list[dict] = []
        for cand in bound:
            slices.append(self.slice_from_candidate(cand, para, legacy_at(cand.span[0])))

        # fill the gaps left to right
        reuse_slices: list[dict] = []
        used_here = {c.uid for c in bound}
        for gap_start, gap_end in gaps:
            prev_uid = self.last_uid
            next_bound_uid = self.starts.get(gap_end)
            neighbour_topics: set[str] = set()
            for cand in bound:
                if cand.span[1] <= gap_start:
                    prev_uid = cand.uid
                    neighbour_topics.add(cand.topic)
                if cand.span[0] >= gap_end:
                    next_bound_uid = cand.uid
                    neighbour_topics.add(cand.topic)
                    break
            gap_left = gap_end - gap_start
            while gap_left > 0:
                fill_at = gap_end - gap_left
                blocked = {u for u in (prev_uid, next_bound_uid) if u}
                pool = [c for c in self.candidates if c.uid not in blocked]
                if not pool:
                    raise RuntimeError(f"no candidate left for {pid} at frame {fill_at}")

                def rank(c):
                    return (c.chapter != para["chapter_id"], c.frames < min(90, gap_left),
                            c.uid in used_here, c.topic not in neighbour_topics,
                            c.paragraph != pid, self.uses.get(c.uid, 0),
                            -min(c.frames, MAX_SLICE_FRAMES, gap_left))

                cand = min(pool, key=rank)
                self.uses[cand.uid] = self.uses.get(cand.uid, 0) + 1
                wanted = min(gap_left, MAX_SLICE_FRAMES, cand.frames)
                if 0 < gap_left - wanted < min(45, wanted):
                    wanted = gap_left // 2
                sub_start, granted = cand.take(wanted)
                if granted <= 0:
                    raise RuntimeError(f"candidate {cand.uid} produced no frames for {pid}")
                filled = self.slice_from_reuse(cand, sub_start, granted, para, legacy_at(fill_at))
                filled["film_start_frame"] = fill_at
                filled["film_end_frame"] = fill_at + granted
                filled["paragraph_start_frame"] = fill_at - start
                slices.append(filled)
                reuse_slices.append(filled)
                prev_uid = cand.uid
                used_here.add(cand.uid)
                gap_left -= granted

        slices.sort(key=lambda s: s["film_start_frame"])
        self.last_uid = slices[-1]["uid"]
        out = {
            "paragraph_id": pid,
            "chapter_id": para["chapter_id"],
            "text": para.get("text"),
            "spoken_text": para.get("spoken_text"),
            "utterance_ids": para.get("utterance_ids"),
            "start_frame": start,
            "end_frame": end,
            "chapter_start_frame": para.get("chapter_start_frame"),
            "duration_frames": int(para["end_frame"]) - start,
            "director_beat_id": para.get("director_beat_id"),
            "bound_window_count": len(bound),
            "reuse_slice_count": len(reuse_slices),
            "gap_frames_before_fill": sum(b - a for a, b in gaps),
            "background_slices": slices,
        }
        return out

    # ---- slice builders --------------------------------------------------
    def slice_from_candidate(self, cand: Candidate, para: dict, legacy: dict) -> dict:
        return {
            "origin": "bound_window",
            "reuse": False,
            "uid": cand.uid,
            "source_key": cand.source_key,
            "source_path": cand.path_abs,
            "source_path_receipt": cand.path,
            "source_sha256": cand.sha256,
            "source_offset_seconds": cand.offset_seconds,
            "duration_frames": cand.frames,
            "crop": cand.crop,
            "film_start_frame": cand.span[0],
            "film_end_frame": cand.span[1],
            "paragraph_start_frame": cand.span[0] - int(para["start_frame"]),
            "legacy_clip_id": legacy["legacy_clip_id"],
            "legacy_scene_id": legacy["legacy_scene_id"],
            "baseline_source_key": legacy["baseline_source_key"],
            "sample_sha256": cand.sample_sha256,
            "pending_review": False,
            "reuse_of": None,
            "reuse_round": None,
        }

    def slice_from_reuse(self, cand: Candidate, sub_start: int, granted: int,
                         para: dict, legacy: dict) -> dict:
        offset = cand.offset_seconds + sub_start / FILM_FPS if REUSE_SUBRANGE else cand.offset_seconds
        return {
            "origin": "reuse",
            "reuse": True,
            "uid": cand.uid,
            "source_key": cand.source_key,
            "source_path": cand.path_abs,
            "source_path_receipt": cand.path,
            "source_sha256": cand.sha256,
            "source_offset_seconds": round(offset, 9),
            "duration_frames": granted,
            "crop": cand.crop,
            "film_start_frame": 0,        # patched by the caller after the gap is known
            "film_end_frame": 0,
            "paragraph_start_frame": 0,   # patched by the caller after the gap is known
            "legacy_clip_id": legacy["legacy_clip_id"],
            "legacy_scene_id": legacy["legacy_scene_id"],
            "baseline_source_key": legacy["baseline_source_key"],
            "sample_sha256": cand.sample_sha256,
            "pending_review": True,
            "reuse_of": cand.index,                       # original window index
            "reuse_uid": cand.uid,
            "reuse_identity": {
                "uid": cand.uid,
                "sha256": cand.sha256,
                "path": cand.path,
                "sample_sha256": cand.sample_sha256,
            },
            "reuse_span_in_window": [sub_start, sub_start + granted],
            "reuse_window_frames": cand.frames,
            "reuse_round": cand.used_round,
            "reuse_counts_as_new_shot": False,
            "review_note": "复用既有候选区间补铺，非新镜；待逐段语义与机位复核",
        }


# ----------------------------------------------------------------- verification
def verify(plan: list[dict], paragraphs_meta: dict) -> list[dict]:
    """Structural gate. Returns a list of problems; empty means the plan passes."""
    problems = []
    previous = None
    for para in plan:
        pid = para["paragraph_id"]
        meta = paragraphs_meta[pid]
        start, end = int(meta["start_frame"]), int(meta["end_frame"])
        slices = para["background_slices"]
        if not slices:
            problems.append({"code": "EMPTY_PARAGRAPH", "paragraph": pid})
            continue
        if previous == slices[0]["uid"]:
            problems.append({"code": "ADJACENT_SAME_UID", "paragraph": pid, "slice": 0})
        previous = slices[-1]["uid"]
        cursor = start
        for index, slc in enumerate(slices):
            a, b = int(slc["film_start_frame"]), int(slc["film_end_frame"])
            if a < cursor:
                problems.append({"code": "OVERLAP", "paragraph": pid, "slice": index,
                                 "frames": [a, cursor]})
            elif a > cursor:
                problems.append({"code": "GAP", "paragraph": pid, "slice": index,
                                 "frames": [cursor, a]})
            if b - a != int(slc["duration_frames"]):
                problems.append({"code": "DURATION_MISMATCH", "paragraph": pid, "slice": index})
            if a < start or b > end:
                problems.append({"code": "OUT_OF_PARAGRAPH", "paragraph": pid, "slice": index})
            if slc["paragraph_start_frame"] != a - start:
                problems.append({"code": "PARAGRAPH_OFFSET_MISMATCH", "paragraph": pid, "slice": index})
            for field in ("source_key", "source_path", "source_sha256", "source_offset_seconds",
                          "duration_frames", "crop", "legacy_clip_id", "legacy_scene_id",
                          "paragraph_start_frame"):
                if field not in slc:
                    problems.append({"code": "MISSING_SLICE_FIELD", "paragraph": pid,
                                     "slice": index, "field": field})
            if slc["reuse"]:
                if slc.get("reuse_of") is None or not slc.get("reuse_identity"):
                    problems.append({"code": "REUSE_WITHOUT_PROVENANCE", "paragraph": pid, "slice": index})
                if slc.get("reuse_counts_as_new_shot") is not False:
                    problems.append({"code": "REUSE_COUNTED_AS_NEW_SHOT", "paragraph": pid, "slice": index})
                if not slc.get("pending_review"):
                    problems.append({"code": "REUSE_NOT_FLAGGED", "paragraph": pid, "slice": index})
            cursor = max(cursor, b)
        if cursor != end:
            problems.append({"code": "PARAGRAPH_NOT_FULLY_COVERED", "paragraph": pid,
                             "frames": [cursor, end]})
        for index in range(len(slices) - 1):
            if slices[index]["uid"] == slices[index + 1]["uid"]:
                problems.append({"code": "ADJACENT_SAME_UID", "paragraph": pid, "slice": index})
    return problems


def self_test(plan: list[dict], paragraphs_meta: dict) -> dict:
    """Counterexamples: prove the gate is not vacuous by feeding it broken plans."""
    import copy

    cases = []

    # pick targets that actually carry the feature each counterexample needs,
    # so the test never passes by mutating nothing
    reuse_target = next((i for i, para in enumerate(plan)
                         if any(s["reuse"] for s in para["background_slices"])), None)
    pair_target = next((i for i, para in enumerate(plan)
                         if len(para["background_slices"]) > 1), 0)

    def mutate(fn):
        broken = copy.deepcopy(plan)
        fn(broken)
        return broken

    def overlap(p):
        slc = p[0]["background_slices"][0]
        slc["duration_frames"] += 10
        slc["film_end_frame"] += 10

    def gap(p):
        slc = p[0]["background_slices"][0]
        slc["film_end_frame"] -= 10
        slc["duration_frames"] -= 10

    def out_of_range(p):
        slc = p[0]["background_slices"][0]
        slc["film_end_frame"] = p[0]["end_frame"] + 100
        slc["duration_frames"] = slc["film_end_frame"] - slc["film_start_frame"]

    def adjacent_same_uid(p):
        slcs = p[pair_target]["background_slices"]
        slcs[1]["uid"] = slcs[0]["uid"]

    def reuse_as_new_shot(p):
        if reuse_target is None:
            p[0]["background_slices"][0]["reuse"] = True
            p[0]["background_slices"][0]["reuse_counts_as_new_shot"] = True
            return
        for slc in p[reuse_target]["background_slices"]:
            if slc["reuse"]:
                slc["reuse_counts_as_new_shot"] = True
                break

    def reuse_without_provenance(p):
        if reuse_target is None:
            p[0]["background_slices"][0]["reuse"] = True
            p[0]["background_slices"][0]["reuse_of"] = None
            return
        for slc in p[reuse_target]["background_slices"]:
            if slc["reuse"]:
                slc["reuse_of"] = None
                break

    expectations = [
        ("OVERLAP", overlap, "OVERLAP"),
        ("GAP", gap, "GAP"),
        ("OUT_OF_PARAGRAPH", out_of_range, "OUT_OF_PARAGRAPH"),
        ("ADJACENT_SAME_UID", adjacent_same_uid, "ADJACENT_SAME_UID"),
        ("REUSE_COUNTED_AS_NEW_SHOT", reuse_as_new_shot, "REUSE_COUNTED_AS_NEW_SHOT"),
        ("REUSE_WITHOUT_PROVENANCE", reuse_without_provenance, "REUSE_WITHOUT_PROVENANCE"),
    ]
    for name, fn, expected in expectations:
        problems = verify(mutate(fn), paragraphs_meta)
        codes = {p["code"] for p in problems}
        cases.append({
            "case": name,
            "target_paragraph": (plan[reuse_target]["paragraph_id"] if reuse_target is not None
                                  else plan[pair_target]["paragraph_id"]),
            "expected_code": expected,
            "detected": expected in codes,
            "codes_seen": sorted(codes),
            "passes": expected in codes,
        })
    return {
        "cases": cases,
        "all_counterexamples_detected": all(c["passes"] for c in cases),
        "note": "每个反例都必须被门禁抓到，否则门禁视为无效。",
    }


# ----------------------------------------------------------------- main
def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--bindings", type=Path, default=None,
                        help="同结构绑定文件（增量全量：含既有全部窗）。默认 V2_BOUND_WINDOWS.json")
    parser.add_argument("--baseline", type=Path, default=DEFAULT_BASELINE,
                        help="既有 43 段时间线 fullfilm-source-map.json")
    parser.add_argument("--ndjson", action="store_true", help="每段一行 JSON")
    parser.add_argument("--no-self-test", action="store_true", help="跳过反例自验")
    args = parser.parse_args()

    bindings_path = args.bindings or DEFAULT_BINDINGS
    if not bindings_path.is_absolute():
        bindings_path = (Path.cwd() / bindings_path).resolve()

    bindings = load_json(bindings_path)
    rows = bindings["windows"]
    required = ("uid", "paragraph", "span", "path", "sha256", "offset_seconds")
    for index, row in enumerate(rows):
        missing = [k for k in required if k not in row]
        if missing:
            raise SystemExit(f"binding row {index} missing {missing}")

    baseline = load_json(args.baseline)
    candidates = [Candidate(index, row) for index, row in enumerate(rows)]
    planner = Planner(candidates, baseline)

    plan = [planner.plan_paragraph(para) for para in baseline["paragraphs"]]
    meta = {p["paragraph_id"]: p for p in baseline["paragraphs"]}

    problems = verify(plan, meta)
    counter = None if args.no_self_test else self_test(plan, meta)

    # ---- counts ----------------------------------------------------------
    total_frames = sum(p["duration_frames"] for p in plan)
    bound_slices = sum(1 for p in plan for s in p["background_slices"] if not s["reuse"])
    reuse_slices = sum(1 for p in plan for s in p["background_slices"] if s["reuse"])
    reuse_frames = sum(s["duration_frames"] for p in plan for s in p["background_slices"] if s["reuse"])
    bound_frames = sum(s["duration_frames"] for p in plan for s in p["background_slices"] if not s["reuse"])
    distinct_uids = sorted({s["uid"] for p in plan for s in p["background_slices"]})
    chapter_uids: dict[str, set] = {}
    for para in plan:
        for slc in para["background_slices"]:
            if not slc["reuse"]:
                chapter_uids.setdefault(para["chapter_id"], set()).add(slc["uid"])
    reuse_by_candidate: dict[str, int] = {}
    for para in plan:
        for slc in para["background_slices"]:
            if slc["reuse"]:
                reuse_by_candidate[slc["uid"]] = reuse_by_candidate.get(slc["uid"], 0) + 1
    adjacent_same_uid = 0
    adjacent_same_topic = 0
    all_slices = [s for para in plan for s in para["background_slices"]]
    for left, right in zip(all_slices, all_slices[1:]):
        adjacent_same_uid += left["uid"] == right["uid"]
        adjacent_same_topic += left["source_sha256"] == right["source_sha256"]

    document = {
        "format": "narralens.nl012-v2-plan-backgrounds@1",
        "generated_for": "task_5585dbe8f270",
        "status": "CANDIDATE_PLAN_NOT_ADOPTED",
        "authorization": "未获正式采用或发布授权。仅候选映射，未写入工程、未调用媒体、未采用。",
        "scope": {
            "in_scope": "把已绑定候选窗并入 43 段时间线，按段补足缺口，输出可复核的 slice 计划。",
            "out_of_scope": "下载、媒体执行、工程写入、渲染、登记、发布授权。",
            "method": "只读离线映射：仅读绑定回执与既有 source-map；不打开、不解码、不哈希任何媒体文件，字节摘要沿用绑定回执。",
        },
        "inputs": {
            "bindings": {
                "path": str(bindings_path),
                "sha256": sha256_file(bindings_path),
                "windows": len(rows),
                "base": bindings.get("base"),
                "previous": bindings.get("previous"),
                "note": "--bindings 接受同结构的增量全量文件：该文件应包含既有全部窗加新增窗。",
            },
            "baseline": {
                "path": str(args.baseline),
                "sha256": sha256_file(args.baseline),
                "paragraphs": len(baseline["paragraphs"]),
                "baseline_slices": sum(len(p["background_slices"]) for p in baseline["paragraphs"]),
            },
        },
        "merge_rules": {
            "keep_original_windows": "已绑定窗原位保留，不改其 offset、裁切与长度。",
            "fill_order": "排除紧邻 UID，优先同章、足长、段内未用、邻近同源、同段及低复用次数。",
            "adjacent_repeat": "任一窗的紧邻前后不得出现同一 UID（硬门禁）；同一素材文件相邻出现只计数不判失败，见 counts.adjacent_same_source_file_pairs。",
            "reuse_never_new_shot": "补铺一律标 reuse，reuse_counts_as_new_shot=false，不增加独立镜数。",
            "reuse_subrange": "复用取已核验窗内部的子区间（帧偏移 = offset + k/30），剩余不足时回到窗首，允许整窗复用；每次复用记 reuse_round 与 reuse_span_in_window。",
            "source_path_absolute": "source_path 展开为绝对路径：prepare-background-assets.py 直接打开该路径。",
            "legacy_ids": "legacy_clip_id / legacy_scene_id 取该帧位在既有 source-map 中的归属，无归属者为空。",
        },
        "counts": {
            "paragraphs": len(plan),
            "film_frames": total_frames,
            "film_frames_expected": 39095,
            "bound_windows": bound_slices,
            "reuse_slices": reuse_slices,
            "bound_frames": bound_frames,
            "reuse_frames": reuse_frames,
            "gap_frames_filled": reuse_frames,
            "distinct_uids": len(distinct_uids),
            "chapter_bound_uids": {c: len(v) for c, v in sorted(chapter_uids.items())},
            "reuse_times_per_uid": dict(sorted(reuse_by_candidate.items())),
            "new_shots_from_reuse": 0,
            "adjacent_same_uid_pairs": adjacent_same_uid,
            "adjacent_same_source_file_pairs": adjacent_same_topic,
            "adjacent_same_source_file_note": "同一素材文件相邻出现，非门禁失败，但需复核画面重复。",
        },
        "verification": {
            "problems": problems,
            "passes": not problems,
            "checks": ["每段从段首到段尾连续铺满", "无重叠", "无空档", "每 slice 时长与帧区间一致",
                       "每 slice 具备 prepare-background-assets.py 所需字段", "复用块带原窗索引与身份",
                       "复用块计为待复核且不计新镜", "紧邻 UID 不重复"],
        },
        "self_test": counter,
        "notes": [
            f"{reuse_slices} 条复用不增加镜数。{len(distinct_uids)} 个编号尚需按相近机位合并。",
            "本计划只解决帧位连续性；语义匹配与机位独立性未验证。",
        ],
        "paragraphs": plan,
        "limitations": [
            "本计划只证明帧位连续性；语义匹配与机位独立性仍是人工判断，门禁未覆盖。",
            "本计划因此只用已绑定候选的媒体补铺。",
            "复用会重复既有画面，重复次数见 counts.reuse_times_per_uid，全部标 pending_review。",
            "9 个 NASA 慢动作窗按正常播放速度计入，不能据此推断实际生产节拍。",
            "未取得采用与发布授权。",
        ],
    }

    if args.ndjson:
        for para in plan:
            sys.stdout.write(json.dumps(para, ensure_ascii=False) + "\n")
    else:
        sys.stdout.write(json.dumps(document, ensure_ascii=False, indent=1) + "\n")

    if problems:
        print("verification failed: %d problems" % len(problems), file=sys.stderr)
        return 1
    if counter and not counter["all_counterexamples_detected"]:
        print("self test failed", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
