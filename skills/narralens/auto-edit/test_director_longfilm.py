"""NL-029 long film: shot and chapter commands must work past 99, up to at least 240 shots.

No model, no service, no network, no desktop. Every plan is synthetic and every
command runs through the real propose/confirm path.
"""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import recipe_session
import studio_director as sd
import visual_methods as vm


class LongFilm(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.doc = dict(id='long', mode='knowledge', revision='', dialog=[], plan=[],
                        brief='第一条依据\n第二条依据\n第三条依据')

    def rows(self, count, per=6, scene=None):
        digest = sd.evidence(self.doc)
        rows = []
        for i in range(count):
            row = dict(id='idea%d' % i, label='第%d句' % (i + 1), start=0, end=4, mute=True,
                       chapter=i // per + 1, evidence=digest, references=[], origin='local-R1')
            if scene:
                row['scene'] = scene
            rows.append(row)
        return rows

    def say(self, text, doc=None):
        doc = self.doc if doc is None else doc
        result = sd.propose(self.root, doc, dict(text=text, preview=True))
        if doc.get('pending'):
            sd.confirm(self.root, doc, doc['pending'], 'apply')
        return result

    def test_capacity_allows_240_and_refuses_past_the_three_digit_grammar(self):
        self.doc['plan'] = self.rows(240)
        self.doc['revision'] = 'r0'
        sd.stage_chapter(self.root, self.doc, dict(text='追加R1为下一章', preview=True),
                         ['新一句', '新二句'], 'local-R9', True)
        self.assertEqual(len(self.doc['pending']['plan']), 242)
        sd.confirm(self.root, self.doc, self.doc['pending'], 'apply')
        self.assertEqual(len(self.doc['plan']), 242)
        self.doc['plan'] = self.rows(998)
        with self.assertRaisesRegex(ValueError, 'long draft'):
            sd.stage_chapter(self.root, self.doc, dict(text='追加R1为下一章', preview=True),
                             ['新一句', '新二句'], 'local-R9', True)

    def test_append_continues_ids_past_one_hundred(self):
        self.doc['plan'] = self.rows(238)
        self.doc['revision'] = 'r0'
        sd.stage_chapter(self.root, self.doc, dict(text='追加R1为下一章', preview=True),
                         ['新一句', '新二句'], 'local-R9', True)
        sd.confirm(self.root, self.doc, self.doc['pending'], 'apply')
        self.assertEqual([row['id'] for row in self.doc['plan'][-2:]], ['idea238', 'idea239'])
        self.assertEqual(len(self.doc['plan']), 240)

    def test_citation_binds_a_range_past_one_hundred(self):
        self.doc['plan'] = self.rows(240)
        self.say('第120至130句引用第2条依据')
        bound = [i for i, row in enumerate(self.doc['plan'], 1) if row.get('references')]
        self.assertEqual(bound, list(range(120, 131)))
        self.assertEqual(self.doc['plan'][119]['references'], ['b1'])
        self.assertEqual(self.doc['plan'][119]['sources'],
                         [sd.hashlib.sha256('第二条依据'.encode()).hexdigest()])
        self.assertEqual(sd.stale_shots(self.doc), [])

    def test_local_edit_past_one_hundred(self):
        self.doc['plan'] = self.rows(240)
        self.say('第120镜改为新的说法')
        self.assertEqual(self.doc['plan'][119]['label'], '新的说法')
        self.assertEqual(self.doc['plan'][118]['label'], '第119句')
        self.assertEqual(self.doc['plan'][120]['label'], '第121句')

    def test_trim_past_one_hundred(self):
        self.doc['plan'] = self.rows(240)
        self.say('删除第120句')
        self.assertEqual(len(self.doc['plan']), 239)
        self.assertEqual([row['label'] for row in self.doc['plan'][118:120]], ['第119句', '第121句'])

    def test_timing_past_one_hundred(self):
        self.doc['plan'] = self.rows(240)
        self.say('第120镜停留3秒')
        self.assertEqual(self.doc['plan'][119]['end'], 3.0)
        self.assertEqual(self.doc['plan'][118]['end'], 4)

    def test_chapter_refresh_past_one_hundred(self):
        self.doc['plan'] = self.rows(240, per=2, scene='history')
        self.say('第120章更新图解')
        self.assertEqual(self.doc['plan'][238]['sceneVersion'], sd.fc.sha(sd.HERE / 'history-scene.js'))
        self.assertNotIn('sceneVersion', self.doc['plan'][236])

    def test_withdrawal_marks_and_rebinds_across_one_hundred(self):
        self.doc['plan'] = self.rows(240)
        self.say('第120至130句引用第2条依据')
        self.assertEqual(sd.stale_shots(self.doc), [])
        # Withdrawing the evidence changes the whole brief digest, so every shot
        # goes stale: unbound rows by digest, bound rows by their cited line.
        self.doc['brief'] = '第一条依据\n第二条依据已撤回\n第三条依据'
        self.assertEqual(sd.stale_shots(self.doc), list(range(1, 241)))
        # Rebinding repairs only the cited range; the rest still need a recheck.
        self.say('第120至130句引用第2条依据')
        self.assertEqual(sd.stale_shots(self.doc),
                         [i for i in range(1, 241) if not 120 <= i <= 130])

    def test_two_digit_and_chinese_commands_still_work(self):
        self.doc['plan'] = self.rows(120)
        self.say('第9镜改为甲')
        self.say('第九镜改为乙')
        self.say('第99镜改为丙')
        self.assertEqual(self.doc['plan'][8]['label'], '乙')
        self.assertEqual(self.doc['plan'][98]['label'], '丙')
        self.assertEqual(self.doc['plan'][0]['label'], '第1句')

    def test_four_digit_shot_number_is_refused_not_silently_applied(self):
        self.doc['plan'] = self.rows(240)
        before = [row['label'] for row in self.doc['plan']]
        with self.assertRaisesRegex(ValueError, 'text'):
            sd.propose(self.root, self.doc, dict(text='第1000镜改为新句子', preview=True))
        self.assertEqual([row['label'] for row in self.doc['plan']], before)
        self.assertNotIn('pending', self.doc)

    def test_recipe_adoption_past_one_hundred(self):
        rows = [dict(id='s%d' % i, label='镜%d' % (i + 1), chapter=1, mute=True) for i in range(240)]
        rows[119].update(mute=False, limitPeak=True)
        doc = dict(id='clip', mode='clip', audio=True, plan=rows, dialog=[
            dict(user='第120镜原声限峰', answer='仅调整这一镜', state='apply',
                 engine='local-command', plan=[dict(row) for row in rows])])
        found = recipe_session.adopted(doc)
        self.assertEqual([item['method'] for item in found], ['field_peak'])

    def test_style_sentence_accepts_a_three_digit_chapter(self):
        match = vm.STYLE_SENTENCE.fullmatch('第120章改用历史图解')
        self.assertIsNotNone(match)
        self.assertEqual(match.group(1), '120')
        self.assertIsNone(vm.STYLE_SENTENCE.fullmatch('第1000章改用历史图解'))

    def test_no_command_reaches_the_model(self):
        self.doc['plan'] = self.rows(240)
        with patch.object(sd, 'ask', side_effect=AssertionError('a shot command must stay local')):
            self.say('第120至130句引用第2条依据')
            self.say('第120镜改为新的说法')
            self.say('第120镜停留3秒')


if __name__ == '__main__':
    unittest.main()
