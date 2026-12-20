#!/usr/bin/env python3
"""om-pacing.py 的局部测试（stdlib unittest，匿名合成数据，无媒体、无网络、无写入）。

运行: python3 -B skills/narralens/auto-edit/test-om-pacing.py
"""

from __future__ import annotations

import sys

sys.dont_write_bytecode = True  # 不写 __pycache__

import importlib.util
import json
import random
import re
import subprocess
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
SCRIPT = HERE / "om-pacing.py"
UPSTREAM_ROOT = REPO_ROOT / "vendor" / "OpenMontage"
PINNED_COMMIT = "9327439db69021ab4b0e2776729bf3b58fdb5a87"

ENTRY_NAMES = {
    "verify_scene_pacing.step_duration",
    "verify_scene_pacing.trace",
    "verify_scene_pacing.assert_alignment",
    "scoring.ProductionPathScore.weighted_score",
}


def load_module():
    spec = importlib.util.spec_from_file_location("om_pacing_under_test", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


OM = load_module()


def synthetic_shots(seed=20261221, count=6, low=1.2, high=5.6):
    """匿名合成镜头：只有 S01.. 形式的 id 与确定性伪随机时长。"""
    rng = random.Random(seed)
    return [{"id": f"S{index:02d}", "duration": round(rng.uniform(low, high), 2)} for index in range(1, count + 1)]


def run_cli(payload, extra_args=()):
    return subprocess.run(
        [sys.executable, "-B", str(SCRIPT), *extra_args],
        input=payload if isinstance(payload, str) else json.dumps(payload),
        capture_output=True,
        text=True,
        cwd=str(REPO_ROOT),
        timeout=120,
    )


def diagnose(payload):
    parsed = OM.parse_payload(json.dumps(payload))
    upstream = OM.load_upstream(UPSTREAM_ROOT)
    return OM.diagnose(parsed, upstream)


class UpstreamBindingTests(unittest.TestCase):
    def test_upstream_pinned_and_entries_declared(self):
        upstream = OM.load_upstream(UPSTREAM_ROOT)
        self.assertEqual(upstream["commit"], PINNED_COMMIT, "vendor 版本漂移，需重新核对")
        self.assertEqual({f["module"] for f in upstream["files"]}, {"verify_scene_pacing", "scoring"})
        for item in upstream["files"]:
            self.assertRegex(item["sha256"], r"^[0-9a-f]{64}$")
        report = diagnose({"shots": synthetic_shots()})
        declared = {item["entry"] for item in report["upstream"]["entries_used"]}
        self.assertEqual(declared, ENTRY_NAMES)

    def test_thresholds_read_from_upstream_behaviour(self):
        upstream = OM.load_upstream(UPSTREAM_ROOT)
        thresholds = OM.detect_thresholds(upstream["modules"]["verify_scene_pacing"], 30)
        self.assertEqual(thresholds["overflow_seconds"], 0.5)
        self.assertEqual(thresholds["underfill_seconds"], 5.0)
        self.assertEqual(thresholds["probes"]["gap_-0.51"], "overflow")
        self.assertEqual(thresholds["probes"]["gap_+5.01"], "underfill")

    def test_model_duration_matches_input(self):
        pacing = OM.load_upstream(UPSTREAM_ROOT)["modules"]["verify_scene_pacing"]
        shots = synthetic_shots()
        steps, reveal, drift = OM.build_steps(shots, 30, pacing)
        self.assertEqual(drift, [])
        self.assertAlmostEqual(reveal, 0.1, places=6)
        for shot, step in zip(shots, steps):
            self.assertAlmostEqual(pacing.step_duration(step, 30), shot["duration"], places=9)

    def test_short_shot_is_reported_as_drift(self):
        pacing = OM.load_upstream(UPSTREAM_ROOT)["modules"]["verify_scene_pacing"]
        shots = [{"id": "S01", "duration": 0.05}, {"id": "S02", "duration": 2.0}]
        _, _, drift = OM.build_steps(shots, 30, pacing)
        self.assertEqual([item["shot"] for item in drift], ["S01"])
        self.assertGreater(drift[0]["delta"], 0)

    def test_scoring_uses_upstream_weights(self):
        report = diagnose({"shots": synthetic_shots(), "target_duration": 12.0})
        scoring = OM.load_upstream(UPSTREAM_ROOT)["modules"]["scoring"]
        for variant in report["variants"]:
            expected = scoring.ProductionPathScore(path_label="variant", **variant["scoring"]["dimensions"])
            self.assertAlmostEqual(variant["scoring"]["weighted_score"], round(expected.weighted_score, 6), places=6)


class DiagnosisTests(unittest.TestCase):
    def test_overflow_recommends_upstream_verified_variant(self):
        shots = [
            {"id": "S01", "duration": 3.4},
            {"id": "S02", "duration": 2.2},
            {"id": "S03", "duration": 5.6},
            {"id": "S04", "duration": 1.8},
            {"id": "S05", "duration": 4.4},
            {"id": "S06", "duration": 2.6},
        ]
        report = diagnose({"shots": shots, "target_duration": 12.0})
        check = report["baseline"]["upstream_check"]
        self.assertTrue(check["ran"])
        self.assertFalse(check["passed"])
        self.assertIn("overflow", {f["kind"] for f in check["findings"]})
        self.assertEqual(report["recommendation"]["action"], "apply_variant")
        best = report["variants"][0]
        self.assertTrue(best["result"]["upstream_check"]["passed"], "推荐变体必须经上游复验通过")
        self.assertLessEqual(best["result"]["model_cursor"], 12.0 + 0.5)
        self.assertTrue(any(c["selection_impact"] in {"drop", "in_out"} for c in best["changes"]))

    def test_drop_variant_marks_selection_impact(self):
        shots = [{"id": f"S{i:02d}", "duration": 4.0} for i in range(1, 6)]
        report = diagnose({"shots": shots, "target_duration": 8.0})
        drop = next(v for v in report["variants"] if v["name"] == "drop_to_window")
        self.assertTrue(drop["changes"])
        self.assertTrue(all(c["action"] == "drop" for c in drop["changes"]))
        self.assertTrue(all(c["selection_impact"] == "drop" for c in drop["changes"]))
        self.assertLess(len(drop["result"]["shots"]), len(shots))

    def test_underfill_extends_last_shot(self):
        shots = [{"id": "S01", "duration": 2.0}, {"id": "S02", "duration": 2.0}, {"id": "S03", "duration": 2.0}]
        report = diagnose({"shots": shots, "target_duration": 20.0})
        kinds = {f["kind"] for f in report["baseline"]["upstream_check"]["findings"]}
        self.assertIn("underfill", kinds)
        extend = next(v for v in report["variants"] if v["name"] == "extend_last_shot")
        self.assertEqual([c["shot"] for c in extend["changes"]], ["S03"])
        self.assertTrue(extend["result"]["upstream_check"]["passed"])
        self.assertAlmostEqual(extend["result"]["model_cursor"], 20.0, places=6)

    def test_cue_miss_snaps_cut_and_keeps_window(self):
        shots = [
            {"id": "S01", "duration": 3.4},
            {"id": "S02", "duration": 2.2},
            {"id": "S03", "duration": 5.6},
            {"id": "S04", "duration": 1.8},
            {"id": "S05", "duration": 4.4},
            {"id": "S06", "duration": 2.6},
        ]
        report = diagnose({"shots": shots, "target_duration": 12.0, "beats": [0.0, 4.0, 8.0]})
        self.assertIn("cue_miss", {f["kind"] for f in report["baseline"]["upstream_check"]["findings"]})
        combined = next(v for v in report["variants"] if v["name"] == "snap_then_fit")
        self.assertTrue(combined["result"]["upstream_check"]["passed"])
        cuts = [lm["cut_in"] for lm in combined["result"]["landmarks"]]
        for cue in (0.0, 4.0, 8.0):
            self.assertLessEqual(min(abs(cut - cue) for cut in cuts), 1.0)
        self.assertAlmostEqual(combined["result"]["model_cursor"], 12.0, places=6)

    def test_not_run_without_window_or_cues(self):
        report = diagnose({"shots": synthetic_shots()})
        check = report["baseline"]["upstream_check"]
        self.assertFalse(check["ran"])
        self.assertIsNone(check["passed"])
        self.assertIn("NOT_RUN", check["reason"])
        self.assertEqual(len(report["baseline"]["landmarks"]), 6)
        self.assertEqual(report["variants"], [])
        self.assertEqual(report["recommendation"]["action"], "none")

    def test_cues_only_uses_derived_window(self):
        shots = [{"id": "S01", "duration": 2.0}, {"id": "S02", "duration": 2.0}]
        report = diagnose({"shots": shots, "cues": [0.0, 2.0]})
        self.assertTrue(report["baseline"]["upstream_check"]["ran"])
        self.assertAlmostEqual(report["baseline"]["scene_end"], 4.0, places=6)
        self.assertTrue(report["baseline"]["upstream_check"]["passed"])

    def test_report_declares_limits_and_unrun_items(self):
        report = diagnose({"shots": synthetic_shots(), "target_duration": 10.0})
        self.assertEqual(report["scope"], "LOCAL_DIAGNOSTIC_ONLY")
        self.assertTrue(any("不是上游原生剪辑管线" in item for item in report["limitations"]))
        self.assertTrue(any("pipeline_loader" in item for item in report["not_run"]))
        self.assertTrue(any("scene_detect" in item for item in report["not_run"]))
        self.assertTrue(any("未运行" in item or "不运行" in item for item in report["limitations"]))


class CliTests(unittest.TestCase):
    def test_cli_minimal_input_emits_json(self):
        result = run_cli({"shots": [{"id": "S01", "duration": 3.4}, {"id": "S02", "duration": 2.0}]})
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["format"], "narralens.om-pacing@1")
        self.assertEqual(report["input"]["shot_count"], 2)
        self.assertEqual([lm["shot"] for lm in report["baseline"]["landmarks"]], ["S01", "S02"])
        self.assertTrue(report["limitations"] and report["not_run"])

    def test_cli_rejects_invalid_payloads(self):
        cases = [
            "not json",
            json.dumps({"shots": []}),
            json.dumps({"shots": [{"id": "S01", "duration": 0}]}),
            json.dumps({"shots": [{"id": "S01", "duration": "3.4"}]}),
            json.dumps({"shots": [{"id": "S01", "duration": 1.0}, {"id": "S01", "duration": 2.0}]}),
            json.dumps({"shots": [{"id": "S01", "duration": 1.0}], "fps": 0}),
        ]
        for payload in cases:
            with self.subTest(payload=payload):
                result = run_cli(payload)
                self.assertEqual(result.returncode, 2)
                self.assertEqual(json.loads(result.stdout)["error"]["kind"], "invalid_input")

    def test_cli_reports_missing_upstream(self):
        result = run_cli({"shots": [{"id": "S01", "duration": 1.0}]}, ["--upstream-root", str(REPO_ROOT / "docs")])
        self.assertEqual(result.returncode, 3)
        self.assertEqual(json.loads(result.stdout)["error"]["kind"], "upstream_unavailable")

    def test_cli_writes_no_files(self):
        cache = UPSTREAM_ROOT / "lib" / "__pycache__"
        watched = [HERE, UPSTREAM_ROOT / "lib", REPO_ROOT, cache]
        before = {path: sorted(p.name for p in path.iterdir()) if path.is_dir() else None for path in watched}
        result = run_cli({"shots": synthetic_shots(), "target_duration": 12.0})
        self.assertEqual(result.returncode, 0, result.stderr)
        after = {path: sorted(p.name for p in path.iterdir()) if path.is_dir() else None for path in watched}
        self.assertEqual(before, after, "CLI 不得写入任何文件（含 __pycache__）")
        # 上游 lib/__pycache__ 为历史遗留（gitignore），本次不得新增本工具装载的模块字节码
        for module in ("verify_scene_pacing", "scoring"):
            self.assertEqual(list(cache.glob(f"{module}.*.pyc")), [], f"不得为 {module} 写字节码")


if __name__ == "__main__":
    unittest.main(verbosity=2)
