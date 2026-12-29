"""selection_scope 自测：只用合成夹具与临时目录，不读任何真实索引或私人文件。

覆盖 resolve 的合同（None 或只含 first/last/mute/required 的 dict）、30fps 向内取整与
last 排他、以及全部拒绝项：越界、链接、同名、含糊、尺寸或 sample 不匹配、非 keep、
空区间、异常字段。另测两处纪律：样本摘要只做初筛，mute 缺省按 True 且从不充当原声授权。

运行：python3 -B skills/narralens/auto-edit/test_selection_scope.py
"""
import copy
import hashlib
import math
import os
import tempfile
import unittest
from pathlib import Path

from screen_media import fingerprint
from selection_scope import FPS, SCOPE_KEYS, resolve

KEYS = {'first', 'last', 'mute', 'required'}


def blob(size, seed=0):
    return bytes(((i * 7 + seed * 13) % 251) for i in range(size))


class ScopeTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.root = self.base / 'collection'
        self.root.mkdir()
        self._next = 0

    # ------------------------------------------------------------------ 夹具
    def add(self, name, size=4096, seed=0, duration=4.0, rid=None, where=None):
        path = (where or self.root) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(blob(size, seed))
        if rid is None:
            rid = self._next
            self._next += 1
        return dict(id=rid, path=str(path), size=size,
                    sample=fingerprint(path), duration=duration)

    def entry(self, row, start=0.0, end=None, **extra):
        item = dict(status='keep', reasons=['CLEAN'], override=None, image=False,
                    sample=row['sample'], duration=row['duration'],
                    start=start, end=row['duration'] if end is None else end)
        item.update(extra)
        return item

    def call(self, rows, entries, path, collection='food', root=None):
        selection = {collection + '-' + str(k): v for k, v in entries.items()}
        return resolve(root or self.root, rows, selection, collection, path)

    def good(self, **kw):
        row = self.add('clip.mp4', **kw)
        return row, self.call([row], {row['id']: self.entry(row)}, row['path'])

    # ------------------------------------------------------------------ 合同
    def test_keeps_a_clean_clip_and_returns_only_four_keys(self):
        row, scope = self.good(duration=4.0)
        self.assertIsNotNone(scope)
        self.assertEqual(set(scope), KEYS)
        self.assertEqual(tuple(scope), SCOPE_KEYS)
        self.assertEqual(scope, {'first': 0, 'last': 120, 'mute': True, 'required': False})
        for key in ('first', 'last'):
            self.assertIsInstance(scope[key], int)
            self.assertNotIsInstance(scope[key], bool)
        self.assertIsInstance(scope['mute'], bool)
        self.assertIsInstance(scope['required'], bool)

    def test_last_is_exclusive(self):
        row = self.add('clip.mp4', duration=2.0)
        scope = self.call([row], {row['id']: self.entry(row)}, row['path'])
        self.assertEqual((scope['first'], scope['last']), (0, 60))
        self.assertEqual(scope['last'] - scope['first'], 60)
        self.assertEqual(scope['last'], round(row['duration'] * FPS))

    def test_rounding_is_inward_at_30fps(self):
        row = self.add('clip.mp4', duration=4.0)
        for start, end in [(0.05, 2.05), (0.1, 3.7), (1.0 / 3, 3.0), (0.7, 2.4), (0.0, 3.999)]:
            scope = self.call([row], {row['id']: self.entry(row, start, end)}, row['path'])
            self.assertIsNotNone(scope, (start, end))
            self.assertEqual(scope['first'], math.ceil(start * FPS))
            self.assertEqual(scope['last'], math.floor(end * FPS))
            self.assertGreaterEqual(scope['first'], start * FPS)
            self.assertLessEqual(scope['last'], end * FPS)
            # 区间收在批准区间之内，一帧都不外放
            self.assertGreaterEqual(scope['first'] / FPS, start - 1e-9)
            self.assertLessEqual(scope['last'] / FPS, end + 1e-9)

    def test_repeatable_and_inputs_untouched(self):
        row = self.add('clip.mp4', duration=4.0)
        rows = [row]
        entries = {row['id']: self.entry(row, 0.2, 3.4, mute=False, required=True)}
        before = (copy.deepcopy(rows), copy.deepcopy(entries))
        first = self.call(rows, entries, row['path'])
        second = self.call(rows, entries, row['path'])
        self.assertEqual(first, second)
        self.assertEqual((rows, entries), before)

    # ------------------------------------------------------------------ 空区间与越界
    def test_empty_interval_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        for start, end in [(0.01, 0.02), (2.0, 2.0), (3.0, 2.0), (0.0, 0.03)]:
            self.assertIsNone(self.call([row], {row['id']: self.entry(row, start, end)}, row['path']),
                              (start, end))

    def test_out_of_range_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        for start, end in [(-0.1, 2.0), (0.0, 4.1), (3.9, 5.0), (0.0, float('inf'))]:
            self.assertIsNone(self.call([row], {row['id']: self.entry(row, start, end)}, row['path']),
                              (start, end))

    # ------------------------------------------------------------------ 非 keep 与过期
    def test_non_keep_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        for status in ('review', 'exclude', 'KEEP', '', None, 1):
            item = self.entry(row)
            item['status'] = status
            self.assertIsNone(self.call([row], {row['id']: item}, row['path']), status)
        item = self.entry(row)
        del item['status']
        self.assertIsNone(self.call([row], {row['id']: item}, row['path']))

    def test_stale_selection_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        for field, value in (('sample', 'deadbeef'), ('duration', 3.5), ('duration', '4.0')):
            item = self.entry(row)
            item[field] = value
            self.assertIsNone(self.call([row], {row['id']: item}, row['path']), (field, value))
        item = self.entry(row)
        del item['duration']
        self.assertIsNone(self.call([row], {row['id']: item}, row['path']))

    def test_missing_selection_entry_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        self.assertIsNone(self.call([row], {}, row['path']))
        self.assertIsNone(resolve(self.root, [row], {}, 'food', row['path']))
        self.assertIsNone(resolve(self.root, [row], {'travel-' + str(row['id']): self.entry(row)},
                                  'food', row['path']))

    # ------------------------------------------------------------------ 尺寸与样本摘要
    def test_size_mismatch_is_rejected(self):
        row = self.add('clip.mp4', size=4096, duration=4.0)
        row['size'] = 4095
        self.assertIsNone(self.call([row], {row['id']: self.entry(row)}, row['path']))

    def test_sample_mismatch_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        row['sample'] = 'x' * 64
        self.assertIsNone(self.call([row], {row['id']: self.entry(row)}, row['path']))

    def test_change_in_a_sampled_region_is_caught(self):
        row = self.add('clip.mp4', size=300000, duration=4.0)
        path = Path(row['path'])
        data = bytearray(path.read_bytes())
        data[0] ^= 0xFF
        path.write_bytes(bytes(data))
        self.assertIsNone(self.call([row], {row['id']: self.entry(row)}, row['path']))

    def test_change_outside_sampled_regions_only_passes_the_prefilter(self):
        # 样本摘要只覆盖 head / 中段 / tail 各 64KB；未覆盖处的改动 resolve 查不出来，
        # 导出环节必须另验整片摘要。
        row = self.add('clip.mp4', size=300000, duration=4.0)
        path = Path(row['path'])
        whole_before = hashlib.sha256(path.read_bytes()).hexdigest()
        data = bytearray(path.read_bytes())
        data[100000] ^= 0xFF
        path.write_bytes(bytes(data))
        self.assertNotEqual(hashlib.sha256(path.read_bytes()).hexdigest(), whole_before)
        self.assertEqual(fingerprint(path), row['sample'])
        self.assertIsNotNone(self.call([row], {row['id']: self.entry(row)}, row['path']))

    # ------------------------------------------------------------------ 链接与越界
    def test_linked_record_cannot_authorize_its_target(self):
        row = self.add('clip.mp4')
        link = self.root / 'alias.mp4'
        os.symlink(row['path'], link)
        self.assertIsNone(self.call([dict(row, path=str(link))], {row['id']: self.entry(row)}, row['path']))

    def test_bad_duration_fails_closed(self):
        row = self.add('clip.mp4', duration=10**500)
        self.assertIsNone(self.call([row], {row['id']: self.entry(row)}, row['path']))

    def test_symlinked_file_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        link = self.root / 'link.mp4'
        os.symlink(row['path'], link)
        self.assertIsNone(self.call([row], {row['id']: self.entry(row)}, link))

    def test_symlinked_directory_is_rejected(self):
        real = self.base / 'elsewhere'
        real.mkdir()
        row = self.add('clip.mp4', duration=4.0, where=real)
        link = self.root / 'linked'
        os.symlink(real, link)
        self.assertIsNone(self.call([row], {row['id']: self.entry(row)}, link / 'clip.mp4'))

    def test_outside_root_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0, where=self.base)
        self.assertIsNone(self.call([row], {row['id']: self.entry(row)}, row['path']))
        self.assertIsNone(self.call([row], {row['id']: self.entry(row)}, row['path'], root=self.base / 'nope'))

    def test_dotdot_escape_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        (self.root / 'sub').mkdir()
        self.assertIsNone(self.call([row], {row['id']: self.entry(row)},
                                    self.root / 'sub' / '..' / 'clip.mp4'))

    # ------------------------------------------------------------------ 同名与含糊
    def test_unknown_file_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        other = self.add('other.mp4', seed=5, duration=4.0)
        self.assertIsNone(self.call([row, other], {row['id']: self.entry(row)}, other['path']))

    def test_duplicate_name_is_rejected(self):
        first = self.add('clip.mp4', seed=1, duration=4.0, where=self.root / 'a')
        second = self.add('clip.mp4', seed=2, duration=4.0, where=self.root / 'b')
        self.assertIsNone(self.call([first, second], {first['id']: self.entry(first)}, first['path']))

    def test_duplicate_path_is_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        twin = dict(row, id=row['id'] + 1)
        self.assertIsNone(self.call([row, twin], {row['id']: self.entry(row)}, row['path']))

    def test_duplicate_id_is_rejected(self):
        first = self.add('one.mp4', seed=1, duration=4.0, rid=7)
        second = self.add('two.mp4', seed=2, duration=4.0, rid=7)
        self.assertIsNone(self.call([first, second], {7: self.entry(first)}, first['path']))

    # ------------------------------------------------------------------ 异常字段
    def test_malformed_record_rejects_the_whole_call(self):
        good = self.add('clip.mp4', duration=4.0)
        entries = {good['id']: self.entry(good)}
        for bad in ['not a dict', None, 42, {}, dict(good, id=True), dict(good, id=-1),
                    dict(good, id='1'), dict(good, path='relative.mp4'), dict(good, path=None),
                    dict(good, path=7), dict(good, size=True), dict(good, size=-1),
                    dict(good, size=1.5), dict(good, sample=''), dict(good, sample=7),
                    dict(good, duration=0), dict(good, duration=-1),
                    dict(good, duration=float('nan')), dict(good, duration=True),
                    dict(good, duration='4')]:
            self.assertIsNone(self.call([good, bad], entries, good['path']), bad)

    def test_malformed_selection_fields_are_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        cases = [
            ('image', True), ('image', None), ('image', 0), ('image', 'false'),
            ('start', True), ('start', '0'), ('start', None), ('start', float('nan')),
            ('end', True), ('end', None), ('end', float('inf')),
            ('mute', 0), ('mute', 1), ('mute', 'yes'), ('mute', None),
            ('required', 0), ('required', 'yes'), ('required', None),
        ]
        for field, value in cases:
            item = self.entry(row)
            item[field] = value
            self.assertIsNone(self.call([row], {row['id']: item}, row['path']), (field, value))
        for field in ('image', 'start', 'end', 'sample'):
            item = self.entry(row)
            del item[field]
            self.assertIsNone(self.call([row], {row['id']: item}, row['path']), field)

    def test_bad_collection_and_containers_are_rejected(self):
        row = self.add('clip.mp4', duration=4.0)
        entries = {row['id']: self.entry(row)}
        for collection in ('Food', '', 'food-1', 'food_1', '1food', 7, None, 'food/../x'):
            self.assertIsNone(resolve(self.root, [row], {'food-' + str(row['id']): entries[row['id']]},
                                      collection, row['path']), collection)
        for records in (None, {}, 'rows', (row,), 7):
            self.assertIsNone(resolve(self.root, records, {'food-' + str(row['id']): entries[row['id']]},
                                      'food', row['path']), records)
        for selection in (None, [], 'x', 7):
            self.assertIsNone(resolve(self.root, [row], selection, 'food', row['path']), selection)
        for path in (None, 7, 'clip.mp4', '', 'a\x00b', []):
            self.assertIsNone(resolve(self.root, [row], {'food-' + str(row['id']): entries[row['id']]},
                                      'food', path), path)
        for root in (None, 7, 'collection', self.base / 'missing', self.root / 'clip.mp4'):
            self.assertIsNone(resolve(root, [row], {'food-' + str(row['id']): entries[row['id']]},
                                      'food', row['path']), root)

    def test_garbage_never_raises(self):
        row = self.add('clip.mp4', duration=4.0)
        junk = [None, 0, '', [], {}, float('nan'), b'x', object()]
        for a in junk:
            for b in junk:
                try:
                    out = resolve(a, b, b, a, b)
                except Exception as exc:  # noqa: BLE001 - 合同要求永不抛
                    self.fail('resolve 抛了 %r：%r %r' % (exc, a, b))
                self.assertTrue(out is None or set(out) == KEYS)
        self.assertIsNone(resolve(self.root, [row], {row['id']: self.entry(row)}, 'food', row['path'] + '/'))

    # ------------------------------------------------------------------ 照片与开关
    def test_photo_is_out_of_scope(self):
        row = self.add('still.jpg', duration=4.0)
        item = self.entry(row)
        item['image'] = True
        self.assertIsNone(self.call([row], {row['id']: item}, row['path']))
        item['image'] = False
        self.assertIsNone(self.call([row], {row['id']: item}, row['path']))

    def test_prior_avoid_intersection(self):
        from selection_scope import retained_windows
        scope=dict(first=3,last=117)
        row=dict(kind='video',status='keep',start=.01,end=4.2,
                 avoid=[[2.01,3.01],[1.9,2.2],[.91,1.22]])
        self.assertEqual(retained_windows(scope,row),[(3,27),(37,57),(91,117)])
        self.assertEqual(retained_windows(scope,dict(row,avoid=[[0,5]])),[])
        for bad in (None,[[0]],[[1,0]],[[0,float('nan')]],[[False,1]]):
            self.assertEqual(retained_windows(scope,dict(row,avoid=bad)),[])
        self.assertEqual(retained_windows(scope,dict(row,status='exclude')),[])

    def test_mute_defaults_to_true_and_never_authorizes_audio(self):
        row = self.add('clip.mp4', duration=4.0)
        plain = self.call([row], {row['id']: self.entry(row)}, row['path'])
        self.assertIs(plain['mute'], True, '没有记录就按静音处理')
        loud = self.call([row], {row['id']: self.entry(row, mute=False)}, row['path'])
        self.assertIs(loud['mute'], False)
        quiet = self.call([row], {row['id']: self.entry(row, mute=True)}, row['path'])
        self.assertIs(quiet['mute'], True)
        # scope 只有四个键，不含任何原声授权信号
        for scope in (plain, loud, quiet):
            self.assertEqual(set(scope), KEYS)
            for banned in ('audio', 'audio_origin', 'voice', 'authorized', 'license'):
                self.assertNotIn(banned, scope)

    def test_required_passthrough(self):
        row = self.add('clip.mp4', duration=4.0)
        self.assertIs(self.call([row], {row['id']: self.entry(row)}, row['path'])['required'], False)
        self.assertIs(self.call([row], {row['id']: self.entry(row, required=True)},
                                row['path'])['required'], True)
        self.assertIs(self.call([row], {row['id']: self.entry(row, required=False)},
                                row['path'])['required'], False)


if __name__ == '__main__':
    unittest.main()
