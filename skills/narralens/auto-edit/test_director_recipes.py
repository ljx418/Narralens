"""作品私有配方命令层的脱敏测试。只用合成决定，不读真实作品，不跑模型，不联网。"""
import copy
import json
import unittest

import director_recipes as dr


def decision(number, **changes):
    record = dict(id='d%d' % number, source='本机已审配方库', version='1.0',
                  purpose='给表情留半秒', trigger='有真实反应且原片余量充足',
                  method='先留半秒再决定是否上梗', limits=['不打断对白'],
                  counter=['情绪认真时取消贴图'], verify='回看截取范围差异',
                  license='apache-2.0', commit_sha='abc123')
    record.update(changes)
    return record


def state(**changes):
    base = dict(scope='work', decisions=[decision(1)], candidates={}, recipes={}, history={},
                approved_tools=[], note='保留的无关键')
    base.update(changes)
    return base


class Contract(unittest.TestCase):
    def test_status_labels(self):
        for key,label in [('disabled','已禁用'),('active','已启用'),('pending','待确认'),('unknown','待核实')]:
            self.assertIn(label,dr._describe(decision(1,status=key)))

    def test_unmatched_is_none(self):
        for text in ('', '   ', '今天天气不错', '把片头再剪短一点', None, 12):
            self.assertIsNone(dr.apply_command(state(), text))

    def test_result_shape_and_no_mutation(self):
        for text in ('提炼成配方', '预览', '查看配方', '确认安装 c1', '禁用 r1', '回滚 r1',
                     '把它禁用', '提炼并安装', '联网下载安装 c1'):
            before = state(decisions=[decision(1)], candidates={'c1': dr._record_from_decision(decision(1), 'c1')[0]},
                           recipes={'r1': dict(id='r1', source='s', version='1', purpose='p', status='active')})
            snapshot = copy.deepcopy(before)
            result = dr.apply_command(before, text)
            self.assertIsNotNone(result, text)
            self.assertEqual(sorted(result), ['message', 'recipes'], text)
            self.assertIsInstance(result['message'], str)
            self.assertIsInstance(result['recipes'], dict)
            self.assertEqual(before, snapshot, text)
            self.assertIsNot(result['recipes'], before, text)

    def test_invalid_state(self):
        result = dr.apply_command('not a dict', '查看配方')
        self.assertEqual(result['recipes'], {})
        self.assertIn('不是字典', result['message'])
        broken = state()
        broken['recipes'] = []
        self.assertIn('结构无效', dr.apply_command(broken, '查看配方')['message'])


class Extract(unittest.TestCase):
    def test_extract_from_adopted_decisions(self):
        source = state(decisions=[decision(1), decision(2, version='1.1', purpose='先让现场声说话')])
        result = dr.apply_command(source, '把已采用的决定提炼成配方')
        candidates = result['recipes']['candidates']
        self.assertEqual(sorted(candidates), ['c1', 'c2'])
        self.assertEqual(candidates['c1']['from'], 'd1')
        self.assertEqual(candidates['c1']['status'], 'pending')
        self.assertEqual(candidates['c1']['scope'], 'work')
        for key in dr.REQUIRED:
            self.assertTrue(candidates['c1'][key])
        self.assertEqual(result['recipes']['recipes'], {})
        self.assertIn('需显式确认', result['message'])

    def test_private_fields_are_dropped_and_paths_refused(self):
        private = decision(1, audio_path='/mnt/c/private/voice.wav', dialog='原话内容',
                           face='人脸引用', transcript='转写原文')
        leaky = decision(2, method='见 https://example.invalid/recipe')
        result = dr.apply_command(state(decisions=[private, leaky]), '提炼成配方')
        candidates = result['recipes']['candidates']
        self.assertEqual(sorted(candidates), ['c1'])
        for key in ('audio_path', 'dialog', 'face', 'transcript'):
            self.assertNotIn(key, candidates['c1'])
        self.assertNotIn('原话内容', str(candidates['c1']))
        self.assertIn('已去掉字段', result['message'])
        self.assertIn('含路径或链接', result['message'])

    def test_missing_required_field_is_skipped(self):
        result = dr.apply_command(state(decisions=[decision(1, version=''), decision(2)]), '提炼成配方')
        self.assertEqual(sorted(result['recipes']['candidates']), ['c1'])
        self.assertIn('缺version', result['message'])

    def test_no_decisions_and_dedupe(self):
        empty = dr.apply_command(state(decisions=[]), '提炼成配方')
        self.assertIn('没有已采用决定', empty['message'])
        self.assertEqual(empty['recipes']['candidates'], {})
        once = dr.apply_command(state(), '提炼成配方')['recipes']
        twice = dr.apply_command(once, '提炼成配方')
        self.assertIn('已存在相同来源版本用途', twice['message'])
        self.assertEqual(sorted(twice['recipes']['candidates']), ['c1'])


class Install(unittest.TestCase):
    def prepared(self, **changes):
        record, _, _ = dr._record_from_decision(decision(1, **changes), 'c1')
        return state(candidates={'c1': record})

    def test_preview_never_installs(self):
        source = self.prepared()
        result = dr.apply_command(source, '预览 c1')
        self.assertEqual(result['recipes']['recipes'], {})
        self.assertIn('c1', result['recipes']['candidates'])
        for word in ('来源', '版本', '用途'):
            self.assertIn(word, result['message'])

    def test_install_needs_explicit_confirmation(self):
        source = self.prepared()
        refused = dr.apply_command(source, '安装 c1')
        self.assertIn('显式确认', refused['message'])
        self.assertEqual(refused['recipes']['recipes'], {})
        done = dr.apply_command(source, '确认安装 c1')
        recipes = done['recipes']['recipes']
        self.assertEqual(sorted(recipes), ['r1'])
        self.assertEqual(recipes['r1']['status'], 'active')
        self.assertEqual(recipes['r1']['scope'], 'work')
        self.assertEqual(recipes['r1']['from'], 'c1')
        self.assertEqual(recipes['r1']['origin_decision'], 'd1')
        self.assertEqual(done['recipes']['candidates'], {})

    def test_install_rejects_wrong_or_unknown_target(self):
        source = self.prepared()
        for text in ('确认安装 r1', '确认安装 c9'):
            result = dr.apply_command(source, text)
            self.assertEqual(result['recipes']['recipes'], {})
            self.assertTrue(result['message'])

    def test_install_refuses_duplicate_source_version_purpose(self):
        source = self.prepared()
        source['recipes'] = {'r1': dict(id='r1', source='本机已审配方库', version='1.0',
                                        purpose='给表情留半秒', status='active')}
        result = dr.apply_command(source, '确认安装 c1')
        self.assertIn('已安装', result['message'])
        self.assertEqual(sorted(result['recipes']['recipes']), ['r1'])

    def test_unapproved_tool_marks_unavailable(self):
        source = self.prepared(tools=['未审工具'])
        result = dr.apply_command(source, '确认安装 c1')
        record = result['recipes']['recipes']['r1']
        self.assertEqual(record['status'], 'unavailable')
        self.assertIn('未启用', result['message'])
        self.assertEqual(dr.active_constraints(result['recipes']), [])
        self.assertIn('不能试用', dr.apply_command(result['recipes'], '试用 r1')['message'])
        self.assertIn('只有启用中的配方可以更新', dr.apply_command(result['recipes'], '更新 r1')['message'])


class Lifecycle(unittest.TestCase):
    def installed(self, **changes):
        record, _, _ = dr._record_from_decision(decision(1, **changes), 'c1')
        source = state(candidates={'c1': record})
        return dr.apply_command(source, '确认安装 c1')['recipes']

    def test_disable_hides_constraints_and_blocks_rollback(self):
        source = self.installed()
        self.assertTrue(dr.active_constraints(source))
        off = dr.apply_command(source, '禁用 r1')
        self.assertEqual(off['recipes']['recipes']['r1']['status'], 'disabled')
        self.assertEqual(dr.active_constraints(off['recipes']), [])
        self.assertEqual(len(off['recipes']['history']['r1']), 1)
        back = dr.apply_command(off['recipes'], '回滚 r1')
        self.assertIn('不会重新启用', back['message'])
        self.assertEqual(back['recipes']['recipes']['r1']['status'], 'disabled')

    def test_update_then_rollback(self):
        source = self.installed()
        newer, _, _ = dr._record_from_decision(decision(2, version='1.1'), 'c2')
        source['candidates'] = {'c2': newer}
        updated = dr.apply_command(source, '更新 r1')
        self.assertEqual(updated['recipes']['recipes']['r1']['version'], '1.1')
        self.assertEqual(updated['recipes']['candidates'], {})
        self.assertEqual(len(updated['recipes']['history']['r1']), 1)
        rolled = dr.apply_command(updated['recipes'], '回滚 r1')
        self.assertEqual(rolled['recipes']['recipes']['r1']['version'], '1.0')
        self.assertEqual(rolled['recipes']['history']['r1'], [])

    def test_update_refusals(self):
        source = self.installed()
        self.assertIn('没有同一来源的可更新版本', dr.apply_command(source, '更新 r1')['message'])
        first, _, _ = dr._record_from_decision(decision(2, version='1.1'), 'c2')
        second, _, _ = dr._record_from_decision(decision(3, version='1.2'), 'c3')
        source['candidates'] = {'c2': first, 'c3': second}
        self.assertIn('多个候选版本', dr.apply_command(source, '更新 r1')['message'])
        self.assertIn('没有可回滚的历史版本', dr.apply_command(self.installed(), '回滚 r1')['message'])
        self.assertIn('没有这个配方', dr.apply_command(source, '禁用 r9')['message'])

    def test_query_and_trial_are_read_only(self):
        source = self.installed()
        for text in ('查看配方', '查询 r1', '试用 r1', '预览'):
            result = dr.apply_command(source, text)
            self.assertEqual(result['recipes'], source, text)
        self.assertIn('r1', dr.apply_command(source, '查看配方')['message'])
        self.assertIn('不写入状态', dr.apply_command(source, '试用 r1')['message'])
        self.assertIn('不能试用', dr.apply_command(source, '试用 c1')['message'])


class Refusal(unittest.TestCase):
    def test_forbidden_sources(self):
        source = state(candidates={'c1': dr._record_from_decision(decision(1), 'c1')[0]})
        for text in ('从 https://example.invalid 安装 c1', '把 /mnt/c/x 装到 c1', '安装脚本 c1',
                     '联网下载安装 c1', '上传后安装 c1', '给所有作品安装 c1', '全局安装 c1',
                     'sudo 安装 c1', '安装钩子 c1'):
            result = dr.apply_command(source, text)
            self.assertIn('已拒绝', result['message'], text)
            self.assertEqual(result['recipes'], source, text)

    def test_ambiguity(self):
        source = state(candidates={'c1': dr._record_from_decision(decision(1), 'c1')[0]},
                       recipes={'r1': dict(id='r1', source='s', version='1', purpose='p', status='active'),
                                'r2': dict(id='r2', source='s', version='2', purpose='q', status='active')})
        for text, word in (('提炼并安装', '多个动作'), ('禁用 r1 和 r2', '多个编号'),
                           ('禁用 r1 和 c1', '同时出现'), ('禁用', '需要明确编号'),
                           ('把它禁用', '需要明确编号'), ('把那个配方回滚', '需要明确编号')):
            result = dr.apply_command(source, text)
            self.assertIn(word, result['message'], text)
            self.assertEqual(result['recipes'], source, text)


class Constraints(unittest.TestCase):
    def test_active_constraints(self):
        source = state(recipes={
            'r2': dict(id='r2', source='本机已审配方库', version='1.1', purpose='先让现场声说话',
                       status='active', limits=['不盖过对白'], counter=['无声段落不用']),
            'r1': dict(id='r1', source='本机已审配方库', version='1.0', purpose='给表情留半秒',
                       status='active', trigger='有真实反应', limits=['不打断对白']),
            'r3': dict(id='r3', source='s', version='1', purpose='p', status='disabled'),
            'r4': dict(id='r4', source='s', version='1', purpose='p', status='unavailable'),
            'r5': dict(id='r5', source='', version='1', purpose='p', status='active'),
            'r6': 'not a dict',
        })
        snapshot = copy.deepcopy(source)
        lines = dr.active_constraints(source)
        self.assertEqual(source, snapshot)
        self.assertEqual(lines[0], 'r1 · 给表情留半秒 · 来源 本机已审配方库 · 版本 1.0')
        self.assertIn('r1 · 触发：有真实反应', lines)
        self.assertIn('r1 · 边界：不打断对白', lines)
        self.assertIn('r2 · 反例：无声段落不用', lines)
        self.assertTrue(all(not line.startswith(('r3', 'r4', 'r5', 'r6')) for line in lines))
        self.assertEqual(dr.active_constraints({}), [])
        self.assertEqual(dr.active_constraints('nope'), [])
        self.assertEqual(dr.active_constraints({'recipes': []}), [])

    def test_deterministic(self):
        source = state(decisions=[decision(1), decision(2, version='1.1', purpose='另一用途')])
        first = dr.apply_command(source, '提炼成配方')
        second = dr.apply_command(source, '提炼成配方')
        self.assertEqual(first, second)


class InstallWhitelist(unittest.TestCase):
    """Only a whole whitelisted sentence installs; anything else leaves the state alone."""

    def prepared(self):
        record, _, _ = dr._record_from_decision(decision(1), 'c1')
        return state(candidates={'c1': record})

    def test_accepted_sentences(self):
        for text in ('确认安装 c1', '确认安装c1', '确定安装 c1', '同意安装 c1', '批准安装 候选1',
                     '确认安装 候选 1', '确认安装 c1。'):
            source = self.prepared()
            result = dr.apply_command(source, text)
            self.assertEqual(sorted(result['recipes']['recipes']), ['r1'], text)
            self.assertEqual(result['recipes']['candidates'], {}, text)

    def test_negation_question_and_extra_requests_change_nothing(self):
        for text in ('不要确认安装 c1', '不确认安装 c1', '确认安装 c1 吗', '确认安装 c1？',
                     '确认安装 c1 吗？', '请确认安装 c1', '确认安装 c1 吧', '确认安装 c1 并导出',
                     '确认安装 c1 和 c2', '确认安装 c1 和 r1', '安装 c1', '确认安装', '确认装上 c1',
                     '确认安装 c1 谢谢'):
            source = self.prepared()
            snapshot = copy.deepcopy(source)
            result = dr.apply_command(source, text)
            self.assertIn('整句', result['message'], text)
            self.assertEqual(result['recipes'], snapshot, text)
            self.assertEqual(source, snapshot, text)

    def test_stale_reference_cannot_install_a_later_candidate(self):
        source = self.prepared()
        installed = dr.apply_command(source, '确认安装 c1')['recipes']
        self.assertEqual(sorted(installed['recipes']), ['r1'])
        self.assertEqual(installed['candidates'], {})
        later, _, _ = dr._record_from_decision(decision(2, version='2.0', purpose='另一用途'), None)
        installed['decisions'] = [decision(2, version='2.0', purpose='另一用途')]
        extracted = dr.apply_command(installed, '提炼成配方')
        self.assertEqual(sorted(extracted['recipes']['candidates']), ['c2'])
        self.assertEqual(extracted['recipes']['candidates']['c2']['purpose'], '另一用途')
        # The old sentence must now miss instead of installing the new candidate.
        stale = dr.apply_command(extracted['recipes'], '确认安装 c1')
        self.assertIn('没有这个候选', stale['message'])
        self.assertEqual(sorted(stale['recipes']['recipes']), ['r1'])
        self.assertEqual(stale['recipes']['candidates'], extracted['recipes']['candidates'])
        fresh = dr.apply_command(extracted['recipes'], '确认安装 c2')
        self.assertEqual(sorted(fresh['recipes']['recipes']), ['r1', 'r2'])

    def test_ids_keep_growing_after_update_and_manual_removal(self):
        source = self.prepared()
        installed = dr.apply_command(source, '确认安装 c1')['recipes']
        newer, _, _ = dr._record_from_decision(decision(2, version='1.1'), 'c2')
        installed['candidates'] = {'c2': newer}
        updated = dr.apply_command(installed, '更新 r1')['recipes']
        self.assertEqual(updated['candidates'], {})
        updated['decisions'] = [decision(3, version='1.2', purpose='第三用途')]
        again = dr.apply_command(updated, '提炼成配方')['recipes']
        self.assertEqual(sorted(again['candidates']), ['c3'])
        # Even a hand-emptied candidate table must not hand the old number back.
        emptied = dict(again, candidates={})
        emptied['decisions'] = [decision(4, version='1.3', purpose='第四用途')]
        self.assertEqual(sorted(dr.apply_command(emptied, '提炼成配方')['recipes']['candidates']), ['c4'])


class RequiredFields(unittest.TestCase):
    """Paths and links are refused in the required fields too, and never echoed back."""

    def test_decisions_with_paths_in_required_fields_are_skipped(self):
        for field, value in (('source', '/mnt/c/models/recipe'), ('version', 'https://example.invalid/v1'),
                             ('purpose', '见 C:\\models\\recipe'), ('purpose', '~/recipe')):
            source = state(decisions=[decision(1, **{field: value}), decision(2, version='9.9', purpose='可用用途')])
            result = dr.apply_command(source, '提炼成配方')
            candidates = result['recipes']['candidates']
            self.assertEqual(sorted(candidates), ['c1'], field)
            self.assertEqual(candidates['c1']['purpose'], '可用用途')
            self.assertIn('含路径或链接', result['message'])

    def test_hand_built_candidate_with_a_link_cannot_install(self):
        record, _, _ = dr._record_from_decision(decision(1), 'c1')
        record['purpose'] = '见 https://example.invalid/recipe'
        source = state(candidates={'c1': record})
        result = dr.apply_command(source, '确认安装 c1')
        self.assertIn('必填字段含路径或链接', result['message'])
        self.assertEqual(result['recipes']['recipes'], {})

    def test_private_required_fields_are_never_shown(self):
        source = state(recipes={
            'r1': dict(id='r1', source='/mnt/c/private', version='1', purpose='p', status='active'),
            'r2': dict(id='r2', source='本机已审配方库', version='1.0', purpose='给表情留半秒', status='active'),
        })
        snapshot = copy.deepcopy(source)
        self.assertEqual(dr.active_constraints(source), ['r2 · 给表情留半秒 · 来源 本机已审配方库 · 版本 1.0'])
        for text in ('查看配方', '查询 r1', '预览 r1', '试用 r1'):
            result = dr.apply_command(source, text)
            self.assertNotIn('/mnt/c/private', result['message'], text)
            self.assertEqual(result['recipes'], snapshot, text)
        self.assertIn('未显示', dr.apply_command(source, '查询 r1')['message'])
        self.assertEqual(source, snapshot)




class Reopen(unittest.TestCase):
    """序列化重开：编号与台账必须保真；旧项目缺序号时也不得重发编号。"""

    def roundtrip(self, state):
        # 与 screen_media.write 相同的参数：真实作品写盘就是这条路径。
        return json.loads(json.dumps(state, ensure_ascii=False, allow_nan=False))

    def test_numbers_survive_a_json_roundtrip(self):
        first = dr.apply_command(state(), '提炼成配方')['recipes']
        installed = dr.apply_command(first, '确认安装 c1')['recipes']
        reopened = self.roundtrip(installed)
        self.assertEqual(reopened['candidate_seq'], 1)
        self.assertEqual(sorted(reopened['recipes']), ['r1'])
        self.assertEqual(reopened['candidates'], {})
        reopened['decisions'] = [decision(2, version='2.0', purpose='另一用途')]
        again = dr.apply_command(reopened, '提炼成配方')['recipes']
        self.assertEqual(sorted(again['candidates']), ['c2'])
        self.assertIn('没有这个候选', dr.apply_command(again, '确认安装 c1')['message'])

    def test_legacy_book_without_seq_does_not_reissue(self):
        legacy = dict(scope='work', decisions=[decision(9, version='3.0', purpose='旧项目新决定')],
                      candidates={},
                      history={'r1': [dict(id='r1', source='s', version='1', purpose='p',
                                          status='active', **{'from': 'c2'})]},
                      recipes={'r1': dict(id='r1', source='s', version='1', purpose='p',
                                          status='active', **{'from': 'c3'})})
        result = dr.apply_command(self.roundtrip(legacy), '提炼成配方')['recipes']
        self.assertEqual(sorted(result['candidates']), ['c4'])
        self.assertEqual(result['candidate_seq'], 4)

    def test_retired_recipe_id_is_not_reused(self):
        source = state(candidates={'c1': dr._record_from_decision(decision(1), 'c1')[0]},
                       recipes={}, history={'r2': [dict(id='r2', source='s', version='1', purpose='p',
                                                        status='active')]})
        installed = dr.apply_command(source, '确认安装 c1')['recipes']
        self.assertEqual(sorted(installed['recipes']), ['r3'])
        self.assertEqual(installed['history']['r3'], [])
        self.assertEqual(len(installed['history']['r2']), 1)

    def test_book_stays_json_safe(self):
        odd = decision(1, duration_frames=float('nan'), layers=float('inf'))
        odd[7] = '非文本键'
        result = dr.apply_command(state(decisions=[odd]), '提炼成配方')
        self.assertEqual(sorted(result['recipes']['candidates']), ['c1'])
        for key in ('duration_frames', 'layers', '7'):
            self.assertNotIn(key, result['recipes']['candidates']['c1'])
        self.assertIn('已去掉字段', result['message'])
        # 会话层写盘前去掉决定；剩下的台账必须能被真实写盘参数序列化。
        book = dict(result['recipes'])
        book.pop('decisions', None)
        json.dumps(book, ensure_ascii=False, allow_nan=False)

    def test_used_candidate_number_reads_every_source(self):
        self.assertEqual(dr.used_candidate_number({}), 0)
        self.assertEqual(dr.used_candidate_number('nope'), 0)
        self.assertEqual(dr.used_candidate_number(dict(candidate_seq=5)), 5)
        self.assertEqual(dr.used_candidate_number(dict(candidate_seq='5')), 0)
        self.assertEqual(dr.used_candidate_number(dict(candidates={'c7': {}})), 7)
        self.assertEqual(dr.used_candidate_number(dict(recipes={'r1': {'from': 'c9'}})), 9)
        self.assertEqual(dr.used_candidate_number(dict(history={'r1': [{'from': 'c11'}]})), 11)


if __name__ == '__main__':
    unittest.main()
