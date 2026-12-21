"""NL-023 voice_patch 自测：仅标准库，python3 test_voice_patch.py。"""
import copy
import unittest

from voice_patch import patch

NEW_TEXT = "先把问题摆出来，再挑画面解释它。"
NEW_EMPHASIS = ["问题", "解释"]


def utterance(uid, slot, **kw):
    row = {
        "section_id": uid.split("-")[0],
        "utterance_id": uid,
        "shot_slot": slot,
        "spoken_text": f"原句 {uid}。",
        "delivery_intent": {
            "tone": "平实，有思考感",
            "pace": "前半句稍慢，后半句自然推进",
            "emphasis": ["原句"],
            "pause_notes": "逗号处轻停",
            "pronunciation_notes": [],
        },
        "estimated_duration_seconds": 4.2,
        "actual_duration_seconds": None,
        "audio_asset_id": None,
    }
    row.update(kw)
    return row


def draft(**kw):
    doc = {
        "format": "narralens.voice-intent.draft.v1",
        "status": "CONTENT_HANDOFF_DRAFT_NOT_SERVICE_API",
        "script_version": "example-v1",
        "utterances": [utterance("s1-u1", 1), utterance("s1-u2", 2), utterance("s2-u1", 3)],
        "service_binding": None,
        "generation_status": "NOT_REQUESTED",
        "timing_rule": "没有真实音频时不生成实测帧长或精确字幕验收事实",
    }
    doc.update(kw)
    return doc


def run(**kw):
    return patch(draft(**kw), "s1-u2", NEW_TEXT, NEW_EMPHASIS)


class LocalityTest(unittest.TestCase):
    def test_only_target_text_emphasis_and_estimate_change(self):
        before = draft()
        after = patch(before, "s1-u2", NEW_TEXT, NEW_EMPHASIS)
        target = after["utterances"][1]
        self.assertEqual(target["spoken_text"], NEW_TEXT)
        self.assertEqual(target["delivery_intent"]["emphasis"], NEW_EMPHASIS)
        self.assertIsNone(target["estimated_duration_seconds"])
        self.assertEqual({k: v for k, v in target.items()
                          if k not in ("spoken_text", "delivery_intent", "estimated_duration_seconds")},
                         {k: v for k, v in before["utterances"][1].items()
                          if k not in ("spoken_text", "delivery_intent", "estimated_duration_seconds")})
        self.assertEqual({k: v for k, v in target["delivery_intent"].items() if k != "emphasis"},
                         {k: v for k, v in before["utterances"][1]["delivery_intent"].items()
                          if k != "emphasis"})

    def test_other_utterances_and_top_level_untouched(self):
        before = draft()
        after = patch(before, "s1-u2", NEW_TEXT, NEW_EMPHASIS)
        self.assertEqual(after["utterances"][0], before["utterances"][0])
        self.assertEqual(after["utterances"][2], before["utterances"][2])
        self.assertEqual({k: v for k, v in after.items() if k != "utterances"},
                         {k: v for k, v in before.items() if k != "utterances"})
        self.assertEqual([u["shot_slot"] for u in after["utterances"]], [1, 2, 3])
        self.assertEqual([u["utterance_id"] for u in after["utterances"]], ["s1-u1", "s1-u2", "s2-u1"])

    def test_input_not_mutated_and_result_independent(self):
        before = draft()
        snapshot = copy.deepcopy(before)
        after = patch(before, "s1-u2", NEW_TEXT, NEW_EMPHASIS)
        self.assertEqual(before, snapshot)
        after["utterances"][0]["spoken_text"] = "改坏了"
        after["utterances"][1]["delivery_intent"]["emphasis"].append("问题")
        self.assertEqual(before, snapshot)

    def test_empty_emphasis_allowed(self):
        after = patch(draft(), "s2-u1", "只留一句。", [])
        self.assertEqual(after["utterances"][2]["delivery_intent"]["emphasis"], [])


class RejectTest(unittest.TestCase):
    def assert_rejected(self, doc, text=NEW_TEXT, emphasis=NEW_EMPHASIS, uid="s1-u2"):
        snapshot = copy.deepcopy(doc)
        with self.assertRaises(ValueError):
            patch(doc, uid, text, emphasis)
        self.assertEqual(doc, snapshot)

    def test_text_must_be_non_empty_string(self):
        for bad in ("", "   ", None, 12, ["问题"]):
            with self.subTest(text=bad):
                self.assert_rejected(draft(), text=bad)

    def test_emphasis_must_be_string_list(self):
        for bad in ("问题", None, ["问题", 3], [" "], {"问题"}):
            with self.subTest(emphasis=bad):
                self.assert_rejected(draft(), emphasis=bad)

    def test_emphasis_must_appear_in_new_text(self):
        self.assert_rejected(draft(), emphasis=["问题", "画面里没有的词"])

    def test_target_must_exist(self):
        for bad in ("s9-u9", "", None, ["s1-u2"]):
            with self.subTest(uid=bad):
                self.assert_rejected(draft(), uid=bad)

    def test_utterance_ids_must_be_present_and_unique(self):
        dup = draft()
        dup["utterances"][2]["utterance_id"] = "s1-u1"
        self.assert_rejected(dup)
        blank = draft()
        blank["utterances"][0]["utterance_id"] = "  "
        self.assert_rejected(blank)
        missing = draft()
        del missing["utterances"][0]["utterance_id"]
        self.assert_rejected(missing)

    def test_shot_slot_must_be_positive_integer(self):
        for bad in (0, -1, 1.5, True, "2", None):
            with self.subTest(slot=bad):
                doc = draft()
                doc["utterances"][1]["shot_slot"] = bad
                self.assert_rejected(doc)
        doc = draft()
        del doc["utterances"][1]["shot_slot"]
        self.assert_rejected(doc)

    def test_generation_status_must_be_not_requested(self):
        for bad in ("REQUESTED", "DONE", None):
            with self.subTest(status=bad):
                self.assert_rejected(draft(generation_status=bad))

    def test_service_binding_blocks_patch(self):
        self.assert_rejected(draft(service_binding={"service": "voice", "id": "b1"}))

    def test_real_voice_and_measured_duration_block_patch(self):
        bound = draft()
        bound["utterances"][1]["audio_asset_id"] = "audio-1"
        self.assert_rejected(bound)
        measured = draft()
        measured["utterances"][1]["actual_duration_seconds"] = 3.9
        self.assert_rejected(measured)

    def test_structure_must_match_contract(self):
        for bad in (None, [], {"utterances": []}, {"utterances": "s1-u1"}):
            with self.subTest(draft=bad):
                with self.assertRaises(ValueError):
                    patch(bad, "s1-u2", NEW_TEXT, NEW_EMPHASIS)
        no_intent = draft()
        no_intent["utterances"][1]["delivery_intent"] = None
        self.assert_rejected(no_intent)


if __name__ == "__main__":
    unittest.main()
