"""NL-029 flow_check 自测：仅标准库与合成夹具，python3 -B test_flow_check.py。"""
import copy
import unittest

from flow_check import KEYS, check


def base_clips():
    return [
        dict(id=1, frames=150, start=0.0, caption=''),
        dict(id=2, frames=120, start=10.0, caption='有字幕'),
        dict(id=3, frames=90, start=20.0, caption=''),
    ]


def selection_rows():
    return {
        'demo-1': dict(status='keep', image=False, start=0.0, end=5.0),
        'demo-2': dict(status='keep', image=False, start=10.0, end=14.0, mute=True),
        'demo-3': dict(status='keep', image=False, start=20.0, end=23.0),
        'demo-4': dict(status='keep', image=True,
                        purpose='补充细节', style='pip', required=True),
        'demo-5': dict(status='keep', image=True),
        'demo-6': dict(status='exclude', image=False, start=0.0, end=9.0),
    }


def edit():
    return dict(collection='demo', origin='合成夹具', shots=[
        dict(slot=1, offset=0, frames=90, mute=False,
             photo=dict(ref='demo-4', style='pip', at=18, frames=30, purpose='补充细节')),
        dict(slot=2, offset=0, frames=60, mute=True),
        dict(slot=3, offset=10, frames=60, mute=False,
             photo=dict(ref='demo-5', style='push', at=0, frames=40, purpose='记忆定格')),
    ])


class FlowCheckTest(unittest.TestCase):
    def setUp(self):
        self.base = base_clips()
        self.selection = selection_rows()
        self.cut = edit()

    def run_check(self, cut=None, base=None, selection=None):
        return check(cut if cut is not None else self.cut,
                     base if base is not None else self.base,
                     selection if selection is not None else self.selection)

    def assertRejected(self, needle=None, **kw):
        with self.assertRaises(ValueError) as caught:
            self.run_check(**kw)
        if needle:
            self.assertIn(needle, str(caught.exception))

    def test_returns_one_desensitized_record_per_shot(self):
        flow = self.run_check()
        self.assertEqual(len(flow), 3)
        for record in flow:
            self.assertEqual(tuple(record), KEYS)
            self.assertEqual(set(record), {'slot', 'at_frame', 'frames', 'mute', 'photo_style', 'required'})
            self.assertIs(type(record['slot']), int)
            self.assertIs(type(record['at_frame']), int)
            self.assertIs(type(record['frames']), int)
            self.assertIs(type(record['mute']), bool)
            self.assertIs(type(record['required']), bool)
            self.assertIn(record['photo_style'], (None, 'pip', 'full', 'push'))
        self.assertEqual(flow, [
            dict(slot=1, at_frame=0, frames=90, mute=False, photo_style='pip', required=True),
            dict(slot=2, at_frame=90, frames=60, mute=True, photo_style=None, required=False),
            dict(slot=3, at_frame=150, frames=60, mute=False, photo_style='push', required=False),
        ])

    def test_output_carries_no_source_detail(self):
        flow = self.run_check()
        blob = repr(flow)
        for leak in ('demo-', '/mnt/', 'sha256', 'caption', 'purpose', '补充细节', '记忆定格'):
            self.assertNotIn(leak, blob)

    def test_at_frame_follows_shot_order(self):
        cut = edit()
        cut['shots'] = [cut['shots'][2], cut['shots'][1], cut['shots'][0]]
        flow = self.run_check(cut=cut)
        self.assertEqual([(r['slot'], r['at_frame']) for r in flow], [(3, 0), (2, 60), (1, 120)])

    def test_required_follows_main_source(self):
        self.selection['demo-1']['required'] = True
        self.selection['demo-4']['required'] = False
        flow = self.run_check()
        self.assertEqual([r['required'] for r in flow], [True, False, False])

    def test_required_photo_counts_as_kept(self):
        cut = edit()
        cut['shots'][0].pop('photo')
        self.assertRejected('required', cut=cut)

    def test_required_main_source_missing_is_rejected(self):
        self.selection['demo-3']['required'] = True
        cut = edit()
        cut['shots'] = cut['shots'][:2]
        self.assertRejected('required', cut=cut)

    def test_other_collection_required_is_ignored(self):
        self.selection['other-9'] = dict(status='keep', image=False, start=0.0, end=1.0, required=True)
        self.assertEqual(len(self.run_check()), 3)

    def test_does_not_touch_inputs(self):
        before = copy.deepcopy((self.cut, self.base, self.selection))
        self.run_check()
        self.assertEqual((self.cut, self.base, self.selection), before)

    def test_slot_must_be_in_base(self):
        for slot in (0, 4, -1):
            cut = edit()
            cut['shots'][1]['slot'] = slot
            self.assertRejected('slot', cut=cut)

    def test_numeric_fields_must_be_plain_ints(self):
        for field, value in (('slot', True), ('slot', 1.0), ('frames', 60.0), ('offset', 0.0)):
            cut = edit()
            cut['shots'][1][field] = value
            self.assertRejected('not int', cut=cut)

    def test_frame_range_must_stay_inside_clip(self):
        for field, value in (('frames', 0), ('frames', -30), ('offset', -1), ('frames', 121)):
            cut = edit()
            cut['shots'][1][field] = value
            self.assertRejected('proxy range', cut=cut)
        cut = edit()
        cut['shots'][2].update(offset=31, frames=60)
        self.assertRejected('proxy range', cut=cut)

    def test_shot_must_stay_inside_selection_interval(self):
        cut = edit()
        cut['shots'][0].update(offset=30, frames=120)
        self.selection['demo-1']['end'] = 4.5
        self.assertRejected('trim demo-1', cut=cut)
        self.selection['demo-1'].update(start=1.0, end=5.0)
        self.assertRejected('trim demo-1')
        self.selection['demo-1'].update(start=0.0, end=5.0)
        self.selection['demo-3']['end'] = 22.0
        self.assertRejected('trim demo-3')

    def test_selection_must_keep_the_used_source(self):
        self.selection['demo-2']['status'] = 'review'
        self.assertRejected('excluded or changed demo-2')
        self.selection['demo-2']['status'] = 'keep'
        self.selection['demo-2']['image'] = True
        self.assertRejected('excluded or changed demo-2')
        self.selection['demo-2']['image'] = False
        self.selection.pop('demo-2')
        self.assertRejected('unknown source demo-2')

    def test_source_id_must_match_collection(self):
        cut = edit()
        cut['shots'][0]['photo']['ref'] = 'demo-x'
        self.assertRejected('source id', cut=cut)
        cut['shots'][0]['photo']['ref'] = 'other-4'
        self.assertRejected('source id', cut=cut)

    def test_mute_rules(self):
        cut = edit()
        cut['shots'][1]['mute'] = False
        self.assertRejected('mute demo-2', cut=cut)
        cut['shots'][1]['mute'] = 1
        self.assertRejected('mute switch', cut=cut)
        cut['shots'][1]['mute'] = 'yes'
        self.assertRejected('mute switch', cut=cut)

    def test_photo_purpose_and_style_must_agree_with_selection(self):
        cut = edit()
        cut['shots'][0]['photo']['purpose'] = '场景停顿'
        self.assertRejected('purpose conflict', cut=cut)
        cut = edit()
        cut['shots'][0]['photo']['style'] = 'full'
        self.assertRejected('style conflict', cut=cut)

    def test_photo_overlay_must_be_legal(self):
        for patch in (dict(at=-1), dict(frames=0), dict(at=61), dict(frames=90), dict(style='zoom'),
                      dict(purpose=''), dict(purpose=None), dict(at=1.0), dict(frames=30.0)):
            cut = edit()
            cut['shots'][0]['photo'].update(patch)
            self.assertRejected(None, cut=cut)

    def test_photo_on_captioned_clip_is_rejected(self):
        cut = edit()
        cut['shots'][1]['photo'] = dict(ref='demo-5', style='full', at=0, frames=30, purpose='场景停顿')
        self.assertRejected('overlay', cut=cut)

    def test_photo_must_be_a_kept_image(self):
        self.selection['demo-4']['image'] = False
        self.assertRejected('excluded or changed demo-4')
        self.selection['demo-4']['image'] = True
        self.selection['demo-4']['status'] = 'exclude'
        self.assertRejected('excluded or changed demo-4')

    def test_photo_field_and_time_must_be_finite(self):
        cut = edit()
        cut['shots'][0]['photo'] = ['demo-4']
        self.assertRejected('photo', cut=cut)
        self.selection['demo-1']['end'] = float('nan')
        self.assertRejected('bad time')

    def test_structure_guards(self):
        self.assertRejected('input shape', cut=[])
        self.assertRejected('input shape', base={})
        self.assertRejected('input shape', selection=[])
        self.assertRejected('collection', cut=dict(collection='Demo', shots=edit()['shots']))
        self.assertRejected('collection', cut=dict(shots=edit()['shots']))
        self.assertRejected('empty', cut=dict(collection='demo', shots=[]))
        self.assertRejected('empty', cut=dict(collection='demo'))
        self.assertRejected('base', base=[])
        cut = edit()
        cut['shots'][1] = 'shot'
        self.assertRejected('shot', cut=cut)
        cut = edit()
        cut['shots'][1].pop('offset')
        self.assertRejected('missing shot offset', cut=cut)
        base = base_clips()
        base[1].pop('caption')
        self.assertRejected('missing base caption', base=base)


if __name__ == '__main__':
    unittest.main()
