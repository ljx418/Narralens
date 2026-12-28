"""Single-source reconnection, offline preservation and rescan recovery."""
import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image

import folder_cut as fc
import studio_sources as ss
import workspace as ws


class Sources(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.home = self.root / 'registry'
        self.home.mkdir()
        self.works = self.root / 'works'
        self.works.mkdir()
        env = patch.dict(os.environ, {'NARRALENS_REGISTRY': str(self.home)})
        env.start()
        self.addCleanup(env.stop)
        self.p = ws.create(self.home, '作品', self.works)
        self.key = json.loads((self.p / 'identity.json').read_text('utf-8'))['id']
        self.data = dict(id=self.key, title='作品', mode='life', brief='', comments=[],
                         position=0, plan=[], revision='')
        self.reg = self.home / (self.key + '.links.json')

    def media(self, folder, name, body=b'raw-bytes'):
        folder.mkdir(parents=True, exist_ok=True)
        file = folder / name
        file.write_bytes(body)
        return file

    def photo(self, folder, name):
        folder.mkdir(parents=True, exist_ok=True)
        file = folder / name
        Image.fromarray(np.random.RandomState(7).randint(0, 255, (120, 160, 3), dtype=np.uint8)).save(file)
        return file

    def scan(self, links, data=None, sound=False, progress=None):
        data = self.data if data is None else data
        ss.index(self.home, self.p, data, links, sound, progress)
        return data

    def items(self, data):
        return fc.read(self.p / data['source'] / 'discovery.json')['items']

    def sources(self):
        return sorted(x.name for x in self.p.iterdir() if x.name.startswith('source-'))

    def test_index_binds_full_digest_and_grants_one_epoch(self):
        clip = self.media(self.root / 'ext', 'clip.jpg', b'AAAA')
        data = self.scan(['', str(self.root / 'ext')])
        self.assertEqual(self.sources(), [data['source']])
        row = next(iter(self.items(data).values()))
        self.assertEqual(row['digest'], fc.sha(clip))
        self.assertEqual((row['origin'], row['rel']), (1, 'clip.jpg'))
        grants = json.loads(self.reg.read_text('utf-8'))
        self.assertEqual(grants['epoch'], data['source'].split('-')[1])
        self.assertEqual(grants['links'], ['', str(self.root / 'ext')])
        self.assertNotIn('relink', data)
        self.assertNotIn('previousSource', data)

    def test_relink_accepts_rename_with_identical_bytes(self):
        old = self.root / 'ext'
        self.media(old, 'clip.jpg', b'AAAA')
        data = self.scan(['', str(old)])
        previous = data['source']
        shutil.rmtree(old)
        new = self.root / 'new'
        moved = self.media(new, 'renamed.jpg', b'AAAA')
        data['relink'] = 1
        data['previousSource'] = previous
        self.scan(['', str(new)], data)
        self.assertNotEqual(data['source'], previous)
        row = next(iter(self.items(data).values()))
        self.assertEqual((row['rel'], row['origin'], row['digest']), ('renamed.jpg', 1, fc.sha(moved)))
        self.assertEqual(json.loads(self.reg.read_text('utf-8'))['links'], ['', str(new)])

    def test_relink_refuses_same_name_with_other_bytes(self):
        old = self.root / 'ext'
        self.media(old, 'clip.jpg', b'AAAA')
        data = self.scan(['', str(old)])
        previous, project, grants = data['source'], (self.p / 'project.json').read_bytes(), self.reg.read_bytes()
        shutil.rmtree(old)
        new = self.root / 'new'
        self.media(new, 'clip.jpg', b'BBBB')
        data['relink'] = 1
        data['previousSource'] = previous
        with self.assertRaises(ValueError) as caught:
            self.scan(['', str(new)], data)
        self.assertEqual(str(caught.exception), 'different source')
        self.assertEqual(self.sources(), [previous])
        self.assertEqual(self.reg.read_bytes(), grants)
        self.assertEqual((self.p / 'project.json').read_bytes(), project)
        self.assertEqual(data['source'], previous)

    def test_relink_compares_only_the_named_source(self):
        one, two = self.root / 'one', self.root / 'two'
        self.media(one, 'a.jpg', b'AAAA')
        self.media(two, 'b.jpg', b'BBBB')
        self.media(two, 'c.jpg', b'CCCC')
        data = self.scan(['', str(one), str(two)])
        previous = data['source']
        shutil.rmtree(one)
        (two / 'c.jpg').unlink()
        new = self.root / 'new'
        self.media(new, 'a.jpg', b'AAAA')
        data['relink'] = 1
        data['previousSource'] = previous
        self.scan(['', str(new), str(two)], data)
        rels = sorted(row['rel'] for row in self.items(data).values())
        self.assertEqual(rels, ['a.jpg', 'b.jpg'])

    def test_relink_refuses_binding_to_another_origin(self):
        ext = self.root / 'ext'
        self.media(ext, 'a.jpg', b'AAAA')
        data = self.scan(['', str(ext)])
        previous = data['source']
        shutil.rmtree(ext)
        self.media(self.p.parent, 'a.jpg', b'AAAA')
        empty = self.root / 'empty'
        empty.mkdir()
        data['relink'] = 1
        data['previousSource'] = previous
        with self.assertRaises(ValueError) as caught:
            self.scan(['', str(empty)], data)
        self.assertEqual(str(caught.exception), 'different source')
        self.assertEqual(self.sources(), [previous])

    def test_relink_index_must_be_a_live_source(self):
        ext = self.root / 'ext'
        self.media(ext, 'a.jpg', b'AAAA')
        data = self.scan(['', str(ext)])
        for bad in [True, False, 0, 2, -1, '1', 1.0, None]:
            data['relink'] = bad
            data['previousSource'] = data['source']
            with self.assertRaises(ValueError) as caught:
                self.scan(['', str(ext)], data)
            self.assertEqual(str(caught.exception), 'relink index')
        self.reg.unlink()
        data['relink'] = 1
        with self.assertRaises(ValueError) as caught:
            self.scan(['', str(ext)], data)
        self.assertEqual(str(caught.exception), 'link expired')

    def test_relink_refuses_an_offline_new_location(self):
        ext = self.root / 'ext'
        self.media(ext, 'a.jpg', b'AAAA')
        data = self.scan(['', str(ext)])
        data['relink'] = 1
        data['previousSource'] = data['source']
        with self.assertRaises(ValueError) as caught:
            self.scan(['', str(self.root / 'missing')], data)
        self.assertEqual(str(caught.exception), 'offline')

    def test_offline_source_stays_pending_and_keeps_its_bytes(self):
        one, two = self.root / 'one', self.root / 'two'
        self.media(one, 'a.jpg', b'AAAA')
        kept = self.media(two, 'b.jpg', b'BBBB')
        digest = fc.sha(kept)
        data = self.scan(['', str(one), str(two)])
        before = {row['digest']: row['rel'] for row in self.items(data).values()}
        shutil.rmtree(two)
        self.scan(['', str(one), str(two)], data)
        rows = self.items(data)
        self.assertEqual(len(rows), 2)
        pending = [row for row in rows.values() if row['origin'] == 2]
        self.assertEqual(len(pending), 1)
        self.assertEqual((pending[0]['status'], pending[0]['pending'], pending[0]['digest']),
                         ('offline', True, digest))
        self.assertEqual(before[pending[0]['digest']], 'b.jpg')
        w = self.p / data['source']
        g = fc.read(w / 'grant.json')
        with self.assertRaises(ValueError) as caught:
            ss.source(w, g, pending[0])
        self.assertEqual(str(caught.exception), 'offline source')
        with self.assertRaises(ValueError):
            ss.collect(self.p, data)
        self.assertFalse((self.p.parent / '收集素材').exists())
        self.assertTrue((one / 'a.jpg').is_file())

    def test_offline_source_recovers_through_its_own_relink(self):
        one, two = self.root / 'one', self.root / 'two'
        self.media(one, 'a.jpg', b'AAAA')
        self.media(two, 'b.jpg', b'BBBB')
        data = self.scan(['', str(one), str(two)])
        shutil.rmtree(two)
        self.scan(['', str(one), str(two)], data)
        pending = data['source']
        self.assertEqual([r['status'] for r in self.items(data).values()].count('offline'), 1)
        back = self.root / 'back'
        self.media(back, 'b.jpg', b'BBBB')
        data['relink'] = 2
        data['previousSource'] = pending
        self.scan(['', str(one), str(back)], data)
        rows = self.items(data)
        self.assertEqual(sorted(row['status'] for row in rows.values()), ['review', 'review'])
        self.assertTrue(all(not row.get('pending') for row in rows.values()))

    def test_relink_and_pending_offline_source_in_one_scan(self):
        one, two, three = self.root / 'one', self.root / 'two', self.root / 'three'
        self.media(one, 'a.jpg', b'AAAA')
        self.media(two, 'b.jpg', b'BBBB')
        self.media(three, 'c.jpg', b'CCCC')
        data = self.scan(['', str(one), str(two), str(three)])
        previous = data['source']
        shutil.rmtree(one)
        shutil.rmtree(three)
        new = self.root / 'new'
        self.media(new, 'a-renamed.jpg', b'AAAA')
        self.media(new, 'extra.jpg', b'DDDD')
        data['relink'] = 1
        data['previousSource'] = previous
        self.scan(['', str(new), str(two), str(three)], data)
        rows = self.items(data)
        self.assertEqual(sorted(row['rel'] for row in rows.values()),
                         ['a-renamed.jpg', 'b.jpg', 'c.jpg', 'extra.jpg'])
        self.assertEqual(sorted(row['status'] for row in rows.values()),
                         ['offline', 'review', 'review', 'review'])
        self.assertEqual([row['origin'] for row in rows.values() if row['status'] == 'offline'], [3])

    def test_removed_source_is_dropped_without_rebinding(self):
        one, two = self.root / 'one', self.root / 'two'
        first = self.media(one, 'a.jpg', b'AAAA')
        second = self.media(two, 'b.jpg', b'BBBB')
        data = self.scan(['', str(one), str(two)])
        self.scan(['', str(two)], data)
        rows = self.items(data)
        self.assertEqual({row['digest'] for row in rows.values()}, {fc.sha(second)})
        self.assertEqual([row['origin'] for row in rows.values()], [1])
        self.assertNotIn(fc.sha(first)[:20], rows)

    def test_failed_rescan_restores_grants_files_and_caller_data(self):
        ext = self.root / 'ext'
        self.media(ext, 'a.jpg', b'AAAA')
        data = self.scan(['', str(ext)])
        previous = data['source']
        (self.p / 'speech.json').write_text('{"kept":1}', 'utf-8')
        (self.p / 'selection.json').write_text('{"kept":2}', 'utf-8')
        project = (self.p / 'project.json').read_bytes()
        grants = self.reg.read_bytes()
        snapshot = json.dumps(data, sort_keys=True)
        real = fc.write

        def refuse(path, doc):
            if Path(path).name == 'project.json':
                raise ValueError('refused')
            return real(path, doc)

        with patch.object(fc, 'write', refuse):
            with self.assertRaises(ValueError):
                self.scan(['', str(ext)], data)
        self.assertEqual(self.sources(), [previous])
        self.assertEqual(self.reg.read_bytes(), grants)
        self.assertEqual((self.p / 'project.json').read_bytes(), project)
        self.assertEqual((self.p / 'speech.json').read_text('utf-8'), '{"kept":1}')
        self.assertEqual((self.p / 'selection.json').read_text('utf-8'), '{"kept":2}')
        self.assertEqual(json.dumps(data, sort_keys=True), snapshot)

    def test_failed_album_restores_notes_and_keeps_the_old_grant(self):
        ext = self.root / 'ext'
        self.photo(ext, 'keep.png')
        data = self.scan(['', str(ext)])
        previous = data['source']
        self.assertTrue(data['book'])
        (self.p / 'notes.json').write_text('{"session":"old"}', 'utf-8')
        notes = (self.p / 'notes.json').read_bytes()
        grants = self.reg.read_bytes()
        with patch.object(ss.album, 'build', side_effect=ValueError('album')):
            with self.assertRaises(ValueError):
                self.scan(['', str(ext)], data)
        self.assertEqual(self.sources(), [previous])
        self.assertEqual((self.p / 'notes.json').read_bytes(), notes)
        self.assertEqual(self.reg.read_bytes(), grants)
        w = self.p / previous
        self.assertEqual(ss.roots(w, fc.read(w / 'grant.json'))[1], ['', str(ext)])

    def test_traversal_links_junctions_and_nested_projects_are_refused(self):
        ext = self.root / 'ext'
        self.media(ext, 'a.jpg', b'AAAA')
        for bad in [str(self.root / 'ext' / '..' / 'ext'), 'ext']:
            with self.assertRaises(ValueError):
                self.scan(['', bad], self.data.copy())
        link = self.root / 'link'
        os.symlink(ext, link)
        with self.assertRaises(ValueError) as caught:
            self.scan(['', str(link)], self.data.copy())
        self.assertEqual(str(caught.exception), 'link')
        with patch.object(ss, '_linked', return_value=True):
            with self.assertRaises(ValueError) as caught:
                self.scan(['', str(ext)], self.data.copy())
        self.assertEqual(str(caught.exception), 'link')
        nested = self.root / 'nested'
        (nested / '.narralens').mkdir(parents=True)
        self.media(nested, 'a.jpg', b'AAAA')
        with self.assertRaises(ValueError) as caught:
            self.scan(['', str(nested)], self.data.copy())
        self.assertEqual(str(caught.exception), 'nested project')
        inside = self.p.parent / 'inside'
        self.media(inside, 'a.jpg', b'AAAA')
        with self.assertRaises(ValueError) as caught:
            self.scan(['', str(inside)], self.data.copy())
        self.assertEqual(str(caught.exception), 'nested project')
        self.assertEqual(self.sources(), [])

    def test_registry_split_brain_and_tampered_grant_are_refused(self):
        ext = self.root / 'ext'
        self.media(ext, 'a.jpg', b'AAAA')
        data = self.scan(['', str(ext)])
        with self.assertRaises(ValueError) as caught:
            ss.index(self.root / 'elsewhere', self.p, data, ['', str(ext)], False)
        self.assertEqual(str(caught.exception), 'registry mismatch')
        w = self.p / data['source']
        g = fc.read(w / 'grant.json')
        self.assertEqual(ss.roots(w, g)[1], ['', str(ext)])
        grants = json.loads(self.reg.read_text('utf-8'))
        grants['manifest'][1] = '0' * 64
        self.reg.write_text(json.dumps(grants), 'utf-8')
        with self.assertRaises(ValueError) as caught:
            ss.roots(w, g)
        self.assertEqual(str(caught.exception), 'changed source')

    def test_index_reports_discover_probe_and_finish(self):
        ext = self.root / 'ext'
        self.media(ext, 'a.jpg', b'AAAA')
        self.media(ext, 'b.jpg', b'BBBB')
        seen = []
        self.scan(['', str(ext)], progress=lambda phase, done, total, percent=None:
                  seen.append((phase, done, total, percent)))
        phases = [p for p, _, _, _ in seen]
        self.assertEqual(phases[0], 'discover')
        self.assertEqual(phases[-1], 'finish')
        self.assertEqual(phases.count('discover'), 1)
        self.assertEqual(phases.count('finish'), 1)
        self.assertEqual(phases.count('probe'), 2)
        self.assertNotIn('proxy', phases)
        self.assertTrue(all(total == 2 for _, _, total, _ in seen))
        self.assertEqual([d for p, d, _, _ in seen if p == 'probe'], [0, 1])
        self.assertTrue(all(percent is None for _, _, _, percent in seen))

    def test_index_forwards_only_the_proxy_phase_to_the_album(self):
        ext = self.root / 'ext'
        self.photo(ext, 'keep.png')
        seen = []
        data = self.scan(['', str(ext)], progress=lambda phase, done, total, percent=None:
                         seen.append((phase, done, total, percent)))
        self.assertTrue(data['book'])
        phases = [p for p, _, _, _ in seen]
        self.assertEqual(phases[0], 'discover')
        self.assertEqual(phases[-1], 'finish')
        self.assertEqual(phases.count('discover'), 1)
        self.assertEqual(phases.count('finish'), 1)
        self.assertIn('proxy', phases)
        self.assertLess(phases.index('probe'), phases.index('proxy'))
        self.assertTrue(all(percent is None or 0 <= percent <= 100 for _, _, _, percent in seen))

    def test_previous_epoch_loses_its_grant_after_a_new_scan(self):
        ext = self.root / 'ext'
        self.media(ext, 'a.jpg', b'AAAA')
        data = self.scan(['', str(ext)])
        stale = self.p / data['source']
        g = fc.read(stale / 'grant.json')
        self.scan(['', str(ext)], data)
        with self.assertRaises(ValueError) as caught:
            ss.roots(stale, g)
        self.assertEqual(str(caught.exception), 'link expired')


if __name__ == '__main__':
    unittest.main()
