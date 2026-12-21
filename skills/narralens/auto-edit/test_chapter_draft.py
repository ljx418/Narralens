import copy
import unittest

from chapter_draft import prepare
from voice_patch import patch


class Chapters(unittest.TestCase):
    def setUp(self):
        self.manifest = dict(clips=[dict(caption=True),dict(caption=False,photo=dict(style="full"))])
        line = dict(shot_slot=2, photo=True, spoken_text="等一下。", emphasis="等",
                    tone="轻声", pace="慢", pause="停", picture_task="照片")
        self.outline = dict(version="v1", sections=[dict(
            id="a", question="为什么停？", purpose="留白", last_slot=2, lines=[line])])

    def test_round_trip(self):
        before = prepare(self.manifest, self.outline)
        new = patch(before, "a-2", "等两秒。", ["两秒"])
        self.assertEqual(before, patch(new, "a-2", "等一下。", ["等"]))
        self.assertIsNone(new["utterances"][0]["actual_duration_seconds"])

    def test_reject_changed_picture_and_bounds(self):
        for changes in [dict(photo=False),dict(shot_slot=1),dict(shot_slot=3)]:
            plan = copy.deepcopy(self.outline)
            plan["sections"][0]["lines"][0].update(changes)
            with self.assertRaises(ValueError):
                prepare(self.manifest, plan)
        self.manifest["clips"].append({})
        with self.assertRaises(ValueError):
            prepare(self.manifest, self.outline)
