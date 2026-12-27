import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import workspace as ws


class Workspace(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.root = root
        self.home = root / 'home'
        self.parent = root / 'parent'
        self.parent.mkdir()

    def make(self, title='大阪旅行'):
        inner = ws.create(self.home, title, self.parent)
        return inner.parent, inner

    @staticmethod
    def key_of(inner):
        return json.loads((inner / 'identity.json').read_text('utf-8'))['id']

    def test_create_writes_identity_only(self):
        outer, inner = self.make()
        self.assertEqual(inner, outer / '.narralens')
        self.assertEqual(os.listdir(inner), ['identity.json'])
        doc = json.loads((inner / 'identity.json').read_text('utf-8'))
        self.assertRegex(doc['id'], r'^[0-9a-f]{12}$')
        self.assertEqual(ws.entries(self.home), {doc['id']: str(outer)})
        self.assertEqual(os.listdir(self.home), ['workspaces.json'])

    def test_create_is_unique(self):
        first, _ = self.make()
        second, _ = self.make()
        self.assertNotEqual(first, second)
        self.assertEqual(second.name, '大阪旅行-2')
        self.assertEqual(len(ws.entries(self.home)), 2)

    def test_create_rejects_unsafe_title(self):
        for title in ['../evil', 'a/b', 'a\\b', 'CON', '   ', '..', 7]:
            with self.assertRaises(ValueError):
                ws.create(self.home, title, self.parent)
        self.assertEqual(os.listdir(self.parent), [])

    def test_create_uses_default_parent(self):
        ws.set_default(self.home, self.parent)
        outer, _ = self.make()
        self.assertEqual(outer.parent, self.parent)
        self.assertEqual(ws.default(self.home), self.parent)

    def test_open_folder_initialises_and_reconnects(self):
        folder = self.parent / 'legacy'
        folder.mkdir()
        (folder / 'clip.mp4').write_bytes(b'x')
        inner = ws.open_folder(self.home, folder)
        key = self.key_of(inner)
        self.assertEqual(sorted(os.listdir(folder)), ['.narralens', 'clip.mp4'])
        self.assertEqual(os.listdir(inner), ['identity.json'])
        self.assertEqual(ws.resolve(self.home, key), inner)
        self.assertEqual(ws.open_folder(self.home, folder), inner)
        self.assertEqual(ws.entries(self.home), {key: str(folder)})

    def test_open_folder_conflict_while_original_online(self):
        outer, inner = self.make()
        key = self.key_of(inner)
        moved = self.parent / 'moved'
        shutil.copytree(outer, moved)
        with self.assertRaises(ValueError):
            ws.open_folder(self.home, moved)
        self.assertEqual(ws.entries(self.home), {key: str(outer)})
        shutil.rmtree(outer)
        self.assertEqual(ws.open_folder(self.home, moved), moved / '.narralens')
        self.assertEqual(ws.entries(self.home), {key: str(moved)})

    def test_open_folder_rejects_lost_or_foreign_identity(self):
        folder = self.parent / 'legacy'
        folder.mkdir()
        inner = ws.open_folder(self.home, folder)
        (inner / 'identity.json').unlink()
        with self.assertRaises(ValueError):
            ws.open_folder(self.home, folder)
        (inner / 'identity.json').write_text(json.dumps(
            {'format': ws.IDENTITY_FORMAT, 'id': 'b' * 12, 'title': 'x'}), 'utf-8')
        reg = {'format': ws.REGISTRY_FORMAT, 'default': None,
               'workspaces': {'a' * 12: {'path': str(folder), 'title': 'x'}}}
        (self.home / 'workspaces.json').write_text(json.dumps(reg), 'utf-8')
        with self.assertRaises(ValueError):
            ws.open_folder(self.home, folder)

    def test_resolve_rejects_bad_keys(self):
        _, inner = self.make()
        key = self.key_of(inner)
        for bad in ['../workspaces.json', 'A' * 12, 'abc', key.upper(), key + '0', '', None, 12]:
            with self.assertRaises(ValueError):
                ws.resolve(self.home, bad)
        self.assertEqual(ws.resolve(self.home, key), inner)

    def test_resolve_rejects_identity_mismatch(self):
        _, inner = self.make()
        key = self.key_of(inner)
        (inner / 'identity.json').write_text(json.dumps(
            {'format': ws.IDENTITY_FORMAT, 'id': 'b' * 12, 'title': 'x'}), 'utf-8')
        with self.assertRaises(ValueError):
            ws.resolve(self.home, key)

    def test_resolve_rejects_links(self):
        outer, inner = self.make()
        key = self.key_of(inner)
        real = inner / 'real.json'
        real.write_text((inner / 'identity.json').read_text('utf-8'), 'utf-8')
        (inner / 'identity.json').unlink()
        os.symlink(real, inner / 'identity.json')
        with self.assertRaises(ValueError):
            ws.resolve(self.home, key)
        (inner / 'identity.json').unlink()
        real.rename(inner / 'identity.json')
        self.assertEqual(ws.resolve(self.home, key), inner)
        moved = outer / 'inner-real'
        os.rename(inner, moved)
        os.symlink(moved, inner)
        with self.assertRaises(ValueError):
            ws.resolve(self.home, key)
        os.unlink(inner)
        moved.rename(inner)
        target = self.parent / 'target'
        os.rename(outer, target)
        os.symlink(target, outer)
        with self.assertRaises(ValueError):
            ws.resolve(self.home, key)

    def test_resolve_rejects_junction_and_traversal(self):
        outer, inner = self.make()
        key = self.key_of(inner)
        with patch.object(ws, '_reparse', return_value=True):
            with self.assertRaises(ValueError):
                ws.resolve(self.home, key)
        self.assertEqual(ws.resolve(self.home, key), inner)
        reg = json.loads((self.home / 'workspaces.json').read_text('utf-8'))
        reg['workspaces'][key]['path'] = str(self.parent / '..' / 'parent' / outer.name)
        (self.home / 'workspaces.json').write_text(json.dumps(reg), 'utf-8')
        with self.assertRaises(ValueError):
            ws.resolve(self.home, key)
        with self.assertRaises(ValueError):
            ws.entries(self.home)

    def test_entries_keep_offline_and_remove_only_unlists(self):
        outer, inner = self.make()
        key = self.key_of(inner)
        shutil.rmtree(outer)
        self.assertEqual(ws.entries(self.home), {key: str(outer)})
        with self.assertRaises(ValueError):
            ws.resolve(self.home, key)
        ws.remove(self.home, key)
        self.assertEqual(ws.entries(self.home), {})
        with self.assertRaises(ValueError):
            ws.remove(self.home, key)
        self.assertFalse(outer.exists())

    def test_remove_keeps_folder(self):
        outer, inner = self.make()
        key = self.key_of(inner)
        ws.remove(self.home, key)
        self.assertEqual(ws.entries(self.home), {})
        self.assertTrue((inner / 'identity.json').is_file())
        self.assertTrue(outer.is_dir())
        with self.assertRaises(ValueError):
            ws.resolve(self.home, key)

    def test_default_resolves_windows_my_videos(self):
        with patch.object(ws, "videos_wsl", return_value=self.parent / "Videos"):
            self.assertEqual(ws.default(self.home), self.parent / "Videos" / "Narralens")
        with patch.object(ws, '_on_windows', return_value=True), \
                patch.dict(os.environ, {'USERPROFILE': str(self.parent)}):
            self.assertEqual(ws.default(self.home), self.parent / 'Videos' / 'Narralens')
        with self.assertRaises(ValueError):
            ws.set_default(self.home, self.parent / 'missing')
        ws.set_default(self.home, self.parent)
        self.assertEqual(ws.default(self.home), self.parent)

    def test_links_and_junctions_above_the_folder_are_rejected(self):
        real = self.root / 'real'
        real.mkdir()
        link = self.root / 'link'
        os.symlink(real, link)
        with self.assertRaises(ValueError):
            ws.create(self.home, '作品', link)
        with self.assertRaises(ValueError):
            ws.set_default(self.home, link)
        folder = link / 'inner'
        folder.mkdir()
        with self.assertRaises(ValueError):
            ws.open_folder(self.home, folder)
        self.assertEqual(os.listdir(real), ['inner'])
        outer, inner = self.make()
        with patch.object(ws, '_reparse', return_value=True):
            with self.assertRaises(ValueError):
                ws.resolve(self.home, self.key_of(inner))

    def test_nested_workspaces_are_rejected(self):
        outer, inner = self.make()
        with self.assertRaises(ValueError):
            ws.create(self.home, '内层', outer)
        self.assertEqual(os.listdir(outer), ['.narralens'])
        (outer / 'sub').mkdir()
        with self.assertRaises(ValueError):
            ws.open_folder(self.home, outer / 'sub')
        self.assertEqual(os.listdir(outer / 'sub'), [])
        self.assertEqual(ws.resolve(self.home, self.key_of(inner)), inner)

    def test_registry_rejects_nested_or_duplicate_folders(self):
        outer, inner = self.make()
        key = self.key_of(inner)
        reg = {'format': ws.REGISTRY_FORMAT, 'default': None, 'workspaces': {
            key: {'path': str(outer), 'title': 'x'},
            'b' * 12: {'path': str(outer / 'sub'), 'title': 'y'}}}
        (self.home / 'workspaces.json').write_text(json.dumps(reg), 'utf-8')
        with self.assertRaises(ValueError):
            ws.entries(self.home)
        reg['workspaces']['b' * 12]['path'] = str(outer)
        (self.home / 'workspaces.json').write_text(json.dumps(reg), 'utf-8')
        with self.assertRaises(ValueError):
            ws.entries(self.home)

    def test_registry_corruption_is_rejected(self):
        self.home.mkdir()
        (self.home / 'workspaces.json').write_text('{"format":"other"}', 'utf-8')
        with self.assertRaises(ValueError):
            ws.entries(self.home)


if __name__ == '__main__':
    unittest.main()
