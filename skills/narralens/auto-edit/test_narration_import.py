"""Isolated regression for narration_import. Synthetic fixtures only; no real recordings."""
import copy
import hashlib
import json
import math
import os
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np

import narration_import as ni
import narration_wave as nw


def tone(frames, rate=48000, amp=8000, freq=440.0, channels=1, sweep=37.0):
    """A swept tone: no two ranges of the same take share bytes."""
    t = np.arange(frames) / rate
    v = np.round(amp * np.sin(2 * np.pi * (freq * t + sweep * t * t / 2))).astype('<i2')
    if channels == 2:
        v = np.repeat(v.reshape(-1, 1), 2, axis=1).reshape(-1)
    return v.astype('<i2').tobytes()


def wav(payload, rate=48000, channels=1):
    align = channels * 2
    body = struct.pack('<HHIIHH', 1, channels, rate, rate * align, align, 16)
    chunks = b'fmt ' + struct.pack('<I', len(body)) + body
    chunks += b'data' + struct.pack('<I', len(payload)) + payload
    if len(payload) % 2:
        chunks += b'\0'
    inner = b'WAVE' + chunks
    return b'RIFF' + struct.pack('<I', len(inner)) + inner


class ScriptHandoff(unittest.TestCase):
    def test_freeze_real_shot_ids(self):
        plan = [dict(id='shot7', label='起', chapter=1, scene='door'),
                dict(id='shot2', label='落', chapter=1, scene='door')]
        cues = [dict(id='L01', old='起', text='开场', chapter=1, scene='door'),
                dict(id='L02', old='落', text='结束', chapter=1, scene='door')]
        before = copy.deepcopy((plan, cues))
        self.assertEqual(ni.prepare_script_handoff(plan, cues), [
            dict(id='shot7', cue='L01', text='开场'), dict(id='shot2', cue='L02', text='结束')])
        self.assertEqual(before, (plan, cues))
        for bad in (cues[::-1], cues[:1], [cues[0], dict(cues[1], id='L01')],
                    [dict(cues[0], scene='mail'), cues[1]], [dict(cues[0], chapter=2), cues[1]]):
            with self.assertRaises(ValueError):
                ni.prepare_script_handoff(plan, bad)
        with self.assertRaises(ValueError):
            ni.prepare_script_handoff([plan[0], dict(plan[1], id='shot7')], cues)


class Import(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name)
        self.folder = self.root / ni.FOLDER
        self.folder.mkdir()
        self.audio = {}
        self.stage('take-01.wav', wav(tone(48000 * 4, freq=440.0)))
        self.stage('take-02.wav', wav(tone(48000 * 3, freq=660.0)))
        self.plan = [dict(id='idea0', label='第一句', start=0, end=4, mute=True, chapter=1,
                          origin='author-R1'),
                     dict(id='idea1', label='第二句', start=4, end=8, mute=True, chapter=1,
                          speech='a' * 64, spoken='第二句', voiceFrames=100, foley=True)]
        self.receipt = dict(format=ni.FORMAT, authorization='AUTH-2026-0001', scope='local-preview',
                            lines=[dict(id='idea0', text='第一句', file='take-01.wav',
                                        sha256=self.digest('take-01.wav'), start=0.5, end=3.5),
                                   dict(id='idea1', text='第二句', file='take-02.wav',
                                        sha256=self.digest('take-02.wav'), start=0.0, end=2.5)])

    def test_each_request_verifies_one_take_and_all_grants(self):
        import studio_director
        from unittest.mock import patch
        one = self.receipt['lines'][0]
        self.receipt['lines'][1].update(file=one['file'], sha256=one['sha256'], start=3.5, end=4)
        plan = self.bind()
        with patch.object(ni,'_read',wraps=ni._read) as read:
            studio_director.check_imports(self.root,plan)
            self.assertEqual(read.call_count,1)
            studio_director.check_imports(self.root,plan)
            self.assertEqual(read.call_count,2)
        note = self.folder / (plan[1]['narrationImport']['digest']+'.json')
        note.write_text(json.dumps(dict(json.loads(note.read_text()),revoked=True)))
        with self.assertRaises(ValueError):
            studio_director.check_imports(self.root,plan)

    def test_warm_proof_never_grants_access_or_replaces_file_checks(self):
        from unittest.mock import patch
        import studio_director as sd
        row = self.bind()[0]
        grant = row['narrationImport']
        with patch.object(ni, '_proofs', ni.OrderedDict()), patch.object(ni, 'decode', wraps=ni.decode) as decode:
            sd.check_imports(self.root, [row])
            sd.check_imports(self.root, [row])
            self.assertEqual(decode.call_count, 1)
            source = self.folder / grant['source']['file']
            pcm = self.folder / (grant['digest']+'.pcm')
            for path in (source, pcm):
                original = path.read_bytes()
                path.write_bytes(original[:-1]+bytes([original[-1]^1]))
                with self.assertRaises(ValueError):
                    sd.check_imports(self.root, [row])
                path.write_bytes(original)
            note = self.note(row)
            record = json.loads(note.read_text())
            record['source']['start'] += 0.1
            grant['source']['start'] += 0.1
            note.write_text(json.dumps(record))
            with self.assertRaises(ValueError):
                sd.check_imports(self.root, [row])
            self.assertEqual(decode.call_count, 2)

    def test_decode_reuse_rechecks_bytes_and_revocation(self):
        from unittest.mock import patch
        row=self.bind()[0]
        decoded={}
        with patch.object(ni,'decode',wraps=ni.decode) as decode:
            ni.verify(self.root,row,_decoded=decoded)
            ni.verify(self.root,row,_decoded=decoded)
            self.assertEqual(decode.call_count,1)
            self.stage('take-01.wav',wav(tone(48000*4,freq=550)))
            with self.assertRaisesRegex(ValueError,'source changed'):
                ni.verify(self.root,row,_decoded=decoded)
            note=self.note(row)
            note.write_text(json.dumps(dict(json.loads(note.read_text()),revoked=True)))
            with self.assertRaisesRegex(ValueError,'revoked'):
                ni.verify(self.root,row,_decoded=decoded)

    def stage(self, name, data):
        self.audio[name] = data
        (self.folder / name).write_bytes(data)
        return hashlib.sha256(data).hexdigest()

    def digest(self, name):
        return hashlib.sha256(self.audio[name]).hexdigest()

    def bind(self, plan=None, receipt=None):
        return ni.bind(self.root, self.plan if plan is None else plan,
                       self.receipt if receipt is None else receipt)

    def line(self, index, **changes):
        receipt = copy.deepcopy(self.receipt)
        receipt['lines'][index].update(changes)
        return receipt

    def expected(self, name, start, end):
        pcm = nw.decode(self.audio[name])
        return pcm[round(start * 48000) * 2:round(end * 48000) * 2]

    def note(self, row):
        return self.folder / (row['narrationImport']['digest'] + '.json')

    def cache(self, row):
        return self.folder / (row['narrationImport']['digest'] + '.pcm')

    def rewrite(self, path, **changes):
        data = json.loads(path.read_text('utf8'))
        data.update(changes)
        path.write_text(json.dumps(data, ensure_ascii=False), 'utf8')

    # ------------------------------------------------------------------ binding
    def test_bind_keeps_fields_and_clears_speech(self):
        rows = self.bind()
        self.assertEqual([r['id'] for r in rows], ['idea0', 'idea1'])
        self.assertEqual(rows[0]['origin'], 'author-R1')
        self.assertEqual((rows[0]['chapter'], rows[0]['mute'], rows[0]['label']), (1, True, '第一句'))
        self.assertEqual(rows[1]['label'], '第二句')
        for row in rows:
            self.assertNotIn('speech', row)
            self.assertNotIn('spoken', row)
            self.assertIs(row['foley'], False)
            self.assertNotIn('narrationImport', self.plan[0])
        self.assertEqual(self.plan[1]['speech'], 'a' * 64)
        self.assertEqual(self.plan[1]['spoken'], '第二句')
        self.assertIs(self.plan[1]['foley'], True)

    def test_binding_fields_and_files(self):
        rows = self.bind()
        binding = rows[0]['narrationImport']
        self.assertEqual(set(binding), ni.BINDING_KEYS)
        self.assertEqual(binding['text'], '第一句')
        self.assertEqual(binding['authorization'], 'AUTH-2026-0001')
        self.assertEqual(binding['scope'], 'local-preview')
        self.assertEqual(binding['source'], dict(file='take-01.wav', sha256=self.digest('take-01.wav'),
                                               start=0.5, end=3.5))
        raw = self.expected('take-01.wav', 0.5, 3.5)
        self.assertEqual(binding['digest'], hashlib.sha256(raw).hexdigest())
        self.assertEqual(binding['bytes'], len(raw))
        self.assertEqual(binding['frames'], math.ceil(len(raw) / 3200) + 9)
        self.assertEqual(binding['seconds'], round(len(raw) / 96000, 3))
        self.assertEqual(self.cache(rows[0]).read_bytes(), raw)
        record = json.loads(self.note(rows[0]).read_text('utf8'))
        self.assertEqual(record, dict(format=ni.FORMAT, digest=binding['digest'], text='第一句',
                                      source=binding['source'], authorization='AUTH-2026-0001',
                                      scope='local-preview', bytes=len(raw), frames=binding['frames'],
                                      seconds=binding['seconds'], revoked=False))
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), [ni.FOLDER])
        self.assertEqual(sorted(p.suffix for p in self.folder.iterdir()),
                         ['.json', '.json', '.pcm', '.pcm', '.wav', '.wav'])

    def test_frames_and_end_convention(self):
        plan = [dict(id='idea0', label='第一句', start=1, end=1.2, mute=True)]
        receipt = dict(self.receipt, lines=[self.receipt['lines'][0]])
        row = self.bind(plan, receipt)[0]
        size = row['narrationImport']['bytes']
        need = math.ceil(size / 3200) + 9
        self.assertEqual(row['voiceFrames'], need)
        self.assertEqual(row['end'], 1 + need / 30)
        self.assertEqual(row['start'], 1)
        longer = self.bind([dict(plan[0], end=30)], receipt)[0]
        self.assertEqual(longer['end'], 30)

    def test_bind_is_idempotent(self):
        first = self.bind()
        before = {p.name: p.read_bytes() for p in self.folder.iterdir()}
        second = self.bind()
        self.assertEqual(first, second)
        self.assertEqual(before, {p.name: p.read_bytes() for p in self.folder.iterdir()})

    def test_inputs_are_not_mutated(self):
        plan = copy.deepcopy(self.plan)
        receipt = copy.deepcopy(self.receipt)
        self.bind(plan, receipt)
        self.assertEqual(plan, self.plan)
        self.assertEqual(receipt, self.receipt)

    def test_verify_returns_the_authorized_slice(self):
        rows = self.bind()
        self.assertEqual(ni.verify(self.root, rows[0]), self.expected('take-01.wav', 0.5, 3.5))
        self.assertEqual(ni.verify(self.root, rows[1]), self.expected('take-02.wav', 0.0, 2.5))

    def test_verify_is_read_only(self):
        rows = self.bind()
        before = {p.name: p.read_bytes() for p in self.folder.iterdir()}
        ni.verify(self.root, rows[0])
        ni.verify(self.root, rows[1])
        self.assertEqual(before, {p.name: p.read_bytes() for p in self.folder.iterdir()})

    def test_resampled_stereo_source(self):
        data = wav(tone(44100 * 2, rate=44100, channels=2, freq=520.0), rate=44100, channels=2)
        self.stage('take-03.wav', data)
        plan = [dict(id='idea0', label='第一句', start=0, end=6, mute=True)]
        receipt = dict(self.receipt, lines=[dict(id='idea0', text='第一句', file='take-03.wav',
                                                     sha256=self.digest('take-03.wav'), start=0.2, end=1.4)])
        row = self.bind(plan, receipt)[0]
        out = ni.verify(self.root, row)
        self.assertEqual(out, self.expected('take-03.wav', 0.2, 1.4))
        self.assertEqual(len(out), row['narrationImport']['bytes'])

    def test_longest_slice_is_accepted(self):
        frames = nw.MAX_SECONDS * 48000
        self.stage('long.wav', wav(tone(frames, freq=300.0)))
        plan = [dict(id='idea0', label='第一句', start=0, end=30, mute=True)]
        receipt = dict(self.receipt, lines=[dict(id='idea0', text='第一句', file='long.wav',
                                                     sha256=self.digest('long.wav'), start=0, end=29)])
        row = self.bind(plan, receipt)[0]
        self.assertEqual(row['narrationImport']['bytes'], 2784000)
        self.assertEqual(row['voiceFrames'], 879)
        self.assertEqual(len(ni.verify(self.root, row)), 2784000)

    # ------------------------------------------------------------------ receipt refusals
    def test_rejects_web_authorization(self):
        keyed = dict(self.receipt)
        keyed['http://example.com'] = 'x'
        listed = dict(self.receipt, notes=['see https://example.com'])
        for receipt in (dict(self.receipt, authorization='https://example.com/a'),
                        dict(self.receipt, scope='http://example.com'),
                        dict(self.receipt, note='see HTTPS://example.com'),
                        self.line(0, url='https://example.com'),
                        self.line(0, text='第一句 http'), keyed, listed):
            with self.assertRaisesRegex(ValueError, 'web authorization'):
                self.bind(receipt=receipt)

    def test_rejects_bad_receipt_header(self):
        for receipt, why in ((dict(self.receipt, format='narralens.use@1'), 'format'),
                             (dict(self.receipt, authorization='bad id!'), 'authorization'),
                             (dict(self.receipt, authorization='../x'), 'authorization'),
                             (dict(self.receipt, authorization=7), 'authorization'),
                             (dict(self.receipt, scope='Local'), 'scope'),
                             (dict(self.receipt, scope='local_preview'), 'scope'),
                             (dict(self.receipt, scope=''), 'scope'),
                             (dict(self.receipt, lines=self.receipt['lines'][:1]), 'line count'),
                             (dict(self.receipt, lines='x'), 'line count')):
            with self.assertRaisesRegex(ValueError, why):
                self.bind(receipt=receipt)

    def test_rejects_bad_line_data(self):
        extra = copy.deepcopy(self.receipt)
        extra['lines'][0]['note'] = 'x'
        missing = copy.deepcopy(self.receipt)
        del missing['lines'][0]['end']
        for receipt, why in ((extra, 'line data'), (missing, 'line data'),
                             (self.line(0, id='idea9'), 'line id'),
                             (self.line(0, id='../x'), 'line id'),
                             (self.line(0, id=3), 'line id'),
                             (self.line(0, text='改稿'), 'script changed'),
                             (self.line(0, text=''), 'script changed'),
                             (self.line(0, text='   '), 'script changed'),
                             (self.line(0, text=None), 'script changed'),
                             (self.line(0, sha256='abc'), 'source digest'),
                             (self.line(0, sha256=self.digest('take-02.wav')), 'source changed')):
            with self.assertRaisesRegex(ValueError, why):
                self.bind(receipt=receipt)

    def test_rejects_duplicate_ids_and_audio(self):
        plan = [self.plan[0], dict(self.plan[1], id='idea0')]
        receipt = dict(self.receipt, lines=[self.receipt['lines'][0],
                                            dict(self.receipt['lines'][1], id='idea0')])
        with self.assertRaisesRegex(ValueError, 'line id'):
            self.bind(plan, receipt)
        twin = dict(self.receipt['lines'][1], file='take-01.wav', sha256=self.digest('take-01.wav'),
                    start=0.5, end=3.5)
        with self.assertRaisesRegex(ValueError, 'duplicate audio'):
            self.bind(receipt=dict(self.receipt, lines=[self.receipt['lines'][0], twin]))

    def test_rejects_bad_plan(self):
        for plan in ([], 'x', None, [1]):
            with self.assertRaisesRegex(ValueError, 'plan'):
                ni.bind(self.root, plan, self.receipt)
        with self.assertRaisesRegex(ValueError, 'line count'):
            ni.bind(self.root, [dict(label='第一句')], self.receipt)
        for row, why in ((dict(self.plan[0], start=-1), 'timing'),
                         (dict(self.plan[0], end=0), 'timing'),
                         (dict(self.plan[0], start=None), 'timing'),
                         (dict(self.plan[0], end=float('nan')), 'timing'),
                         (dict(self.plan[0], end=True), 'timing')):
            with self.assertRaisesRegex(ValueError, why):
                self.bind([row], dict(self.receipt, lines=[self.receipt['lines'][0]]))

    def test_rejects_untrusted_paths(self):
        for name in ('../take-01.wav', '/etc/passwd', 'sub/take-01.wav', 'C:\\take-01.wav', '..',
                     'take-01.WAV', 'take 01.wav', '', 'take-01.wav ', '.take-01.wav', 3, None):
            with self.assertRaisesRegex(ValueError, 'source name'):
                self.bind(receipt=self.line(0, file=name))
        (self.folder / 'link.wav').symlink_to(self.folder / 'take-01.wav')
        with self.assertRaisesRegex(ValueError, 'source file'):
            self.bind(receipt=self.line(0, file='link.wav'))
        (self.folder / 'dir.wav').mkdir()
        with self.assertRaisesRegex(ValueError, 'source file'):
            self.bind(receipt=self.line(0, file='dir.wav'))

    def test_rejects_missing_or_linked_folder(self):
        (self.root / 'empty').mkdir()
        with self.assertRaisesRegex(ValueError, 'import folder'):
            ni.bind(self.root / 'empty', self.plan, self.receipt)
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        other = Path(holder.name)
        (other / ni.FOLDER).symlink_to(self.folder)
        with self.assertRaisesRegex(ValueError, 'import folder'):
            ni.bind(other, self.plan, self.receipt)
        with self.assertRaisesRegex(ValueError, 'root'):
            ni.bind(self.root / 'missing', self.plan, self.receipt)
        with self.assertRaisesRegex(ValueError, 'root'):
            ni.bind(7, self.plan, self.receipt)

    def test_rejects_bad_range_and_slice(self):
        for changes, why in ((dict(start=-0.1), 'range'), (dict(start=-0.00001), 'range'),
                             (dict(start=2.0, end=2.0), 'range'),
                             (dict(start=3.0, end=1.0), 'range'), (dict(end=9.0), 'range'),
                             (dict(start='0.5'), 'range'), (dict(end=None), 'range'),
                             (dict(start=True), 'range'), (dict(end=float('inf')), 'range'),
                             (dict(start=0.0, end=0.05), 'size')):
            with self.assertRaisesRegex(ValueError, why):
                self.bind(receipt=self.line(0, **changes))
        quiet = bytes(48000 * 2) + tone(48000 * 2, freq=440.0)
        self.stage('quiet.wav', wav(quiet))
        with self.assertRaisesRegex(ValueError, 'silent'):
            self.bind(receipt=self.line(0, file='quiet.wav', sha256=self.digest('quiet.wav'),
                                        start=0.0, end=0.5))

    # ------------------------------------------------------------------ verification
    def test_revocation_blocks_verify_and_rebind(self):
        rows = self.bind()
        self.rewrite(self.note(rows[0]), revoked=True)
        with self.assertRaisesRegex(ValueError, 'revoked'):
            ni.verify(self.root, rows[0])
        with self.assertRaisesRegex(ValueError, 'revoked'):
            self.bind()
        self.assertEqual(ni.verify(self.root, rows[1]), self.expected('take-02.wav', 0.0, 2.5))

    def test_replay_cannot_reissue_missing_grant(self):
        rows = self.bind()
        self.cache(rows[0]).unlink()
        self.note(rows[1]).unlink()
        with self.assertRaisesRegex(ValueError, 'missing authorization'):
            self.bind()
        self.assertFalse(self.note(rows[1]).exists())
        self.assertFalse(self.cache(rows[0]).exists())

    def test_interrupted_cache_write_is_recoverable(self):
        from unittest.mock import patch
        create = ni._create

        def interrupt(path, data):
            if path.suffix == '.pcm':
                self.assertTrue(path.with_suffix('.json').is_file())
                raise OSError('interrupted')
            create(path, data)

        with patch.object(ni, '_create', interrupt), self.assertRaises(OSError):
            self.bind()
        row = self.bind()[0]
        self.assertEqual(ni.verify(self.root, row), self.expected('take-01.wav', 0.5, 3.5))

    def test_missing_or_broken_record(self):
        rows = self.bind()
        self.note(rows[0]).unlink()
        with self.assertRaisesRegex(ValueError, 'authorization'):
            ni.verify(self.root, rows[0])
        self.note(rows[1]).write_text('{not json', 'utf8')
        with self.assertRaisesRegex(ValueError, 'authorization'):
            ni.verify(self.root, rows[1])
        self.note(rows[1]).write_text('[]', 'utf8')
        with self.assertRaisesRegex(ValueError, 'authorization'):
            ni.verify(self.root, rows[1])

    def test_record_must_match_the_row(self):
        rows = self.bind()
        for changes in (dict(text='改稿'), dict(source=dict(rows[0]['narrationImport']['source'], start=0.6)),
                        dict(authorization='AUTH-2026-0002'), dict(scope='public'),
                        dict(bytes=9600), dict(frames=10), dict(seconds=0.1), dict(note='x'),
                        dict(digest='0' * 64)):
            self.rewrite(self.note(rows[0]), **changes)
            with self.assertRaisesRegex(ValueError, 'authorization changed'):
                ni.verify(self.root, rows[0])

    def test_script_change_is_refused(self):
        rows = self.bind()
        for label in ('改稿', '', '第一句 ', None):
            with self.assertRaisesRegex(ValueError, 'script changed'):
                ni.verify(self.root, dict(rows[0], label=label))

    def test_row_references_must_match_the_record(self):
        rows = self.bind()
        binding = rows[0]['narrationImport']
        for changes, why in ((dict(source=dict(binding['source'], start=0.6)), 'authorization changed'),
                             (dict(source=dict(binding['source'], file='take-02.wav')), 'authorization changed'),
                             (dict(authorization='AUTH-2026-0002'), 'authorization changed'),
                             (dict(scope='public'), 'authorization changed'),
                             (dict(digest='0' * 64), 'authorization'),
                             (dict(source=dict(binding['source'], start=-0.00001)), 'range'),
                             (dict(bytes=binding['bytes'] + 2), 'frames'),
                             (dict(frames=binding['frames'] + 1), 'frames'),
                             (dict(seconds=binding['seconds'] + 0.1), 'frames'),
                             (dict(bytes=True), 'bytes'),
                             (dict(source=[1]), 'source')):
            with self.assertRaisesRegex(ValueError, why):
                ni.verify(self.root, dict(rows[0], narrationImport=dict(binding, **changes)))

    def test_binding_shape_is_strict(self):
        rows = self.bind()
        binding = rows[0]['narrationImport']
        with self.assertRaisesRegex(ValueError, 'narration'):
            ni.verify(self.root, dict(rows[0], narrationImport=None))
        with self.assertRaisesRegex(ValueError, 'narration'):
            ni.verify(self.root, {k: v for k, v in rows[0].items() if k != 'narrationImport'})
        with self.assertRaisesRegex(ValueError, 'narration'):
            ni.verify(self.root, 'x')
        with self.assertRaisesRegex(ValueError, 'binding'):
            ni.verify(self.root, dict(rows[0], narrationImport=dict(binding, note='x')))
        with self.assertRaisesRegex(ValueError, 'binding'):
            ni.verify(self.root, dict(rows[0], narrationImport={k: v for k, v in binding.items()
                                                                      if k != 'scope'}))
        with self.assertRaisesRegex(ValueError, 'digest'):
            ni.verify(self.root, dict(rows[0], narrationImport=dict(binding, digest='zz')))
        with self.assertRaisesRegex(ValueError, 'source'):
            ni.verify(self.root, dict(rows[0], narrationImport=dict(binding, source=dict(binding['source'],
                                                                                    extra=1))))
        for size in ('9600', 9600.0):
            with self.assertRaisesRegex(ValueError, 'bytes'):
                ni.verify(self.root, dict(rows[0], narrationImport=dict(binding, bytes=size)))
        with self.assertRaisesRegex(ValueError, 'source digest'):
            ni.verify(self.root, dict(rows[0], narrationImport=dict(
                binding, source=dict(binding['source'], sha256='abc'))))

    def test_frames_and_timing_are_rechecked(self):
        rows = self.bind()
        need = rows[0]['voiceFrames']
        with self.assertRaisesRegex(ValueError, 'frames'):
            ni.verify(self.root, dict(rows[0], voiceFrames=need + 1))
        with self.assertRaisesRegex(ValueError, 'frames'):
            ni.verify(self.root, {k: v for k, v in rows[0].items() if k != 'voiceFrames'})
        with self.assertRaisesRegex(ValueError, 'short narration'):
            ni.verify(self.root, dict(rows[0], end=rows[0]['start'] + (need - 1) / 30))
        with self.assertRaisesRegex(ValueError, 'timing'):
            ni.verify(self.root, dict(rows[0], end=rows[0]['start']))
        with self.assertRaisesRegex(ValueError, 'timing'):
            ni.verify(self.root, dict(rows[0], start='0'))

    def test_source_change_is_refused(self):
        rows = self.bind()
        (self.folder / 'take-01.wav').write_bytes(wav(tone(48000 * 4, freq=445.0)))
        with self.assertRaisesRegex(ValueError, 'source changed'):
            ni.verify(self.root, rows[0])

    def test_cache_substitution_is_refused(self):
        rows = self.bind()
        other = self.expected('take-01.wav', 0.0, 3.0)
        self.cache(rows[0]).write_bytes(other)
        with self.assertRaisesRegex(ValueError, 'cache replaced'):
            ni.verify(self.root, rows[0])
        self.cache(rows[0]).write_bytes(other[:-2])
        with self.assertRaisesRegex(ValueError, 'cache replaced'):
            ni.verify(self.root, rows[0])
        self.cache(rows[0]).unlink()
        with self.assertRaisesRegex(ValueError, 'cache'):
            ni.verify(self.root, rows[0])

    def test_rewritten_cache_and_record_are_refused(self):
        """A consistent rewrite of cache, record and row still fails against the source range."""
        rows = self.bind()
        row = rows[0]
        binding = row['narrationImport']
        other = self.expected('take-01.wav', 0.0, 3.0)
        digest = hashlib.sha256(other).hexdigest()
        self.assertEqual(len(other), binding['bytes'])
        self.note(row).unlink()
        self.cache(row).unlink()
        (self.folder / (digest + '.pcm')).write_bytes(other)
        record = dict(format=ni.FORMAT, digest=digest, text=binding['text'], source=binding['source'],
                      authorization=binding['authorization'], scope=binding['scope'],
                      bytes=binding['bytes'], frames=binding['frames'], seconds=binding['seconds'],
                      revoked=False)
        (self.folder / (digest + '.json')).write_text(json.dumps(record, ensure_ascii=False), 'utf8')
        forged = dict(row, narrationImport=dict(binding, digest=digest))
        with self.assertRaisesRegex(ValueError, 'cache changed'):
            ni.verify(self.root, forged)

    def test_linked_cache_or_record_is_refused(self):
        rows = self.bind()
        target = self.cache(rows[0])
        data = target.read_bytes()
        target.unlink()
        (self.root / 'elsewhere.pcm').write_bytes(data)
        target.symlink_to(self.root / 'elsewhere.pcm')
        with self.assertRaisesRegex(ValueError, 'cache'):
            ni.verify(self.root, rows[0])
        note = self.note(rows[1])
        text = note.read_text('utf8')
        note.unlink()
        (self.root / 'elsewhere.json').write_text(text, 'utf8')
        note.symlink_to(self.root / 'elsewhere.json')
        with self.assertRaisesRegex(ValueError, 'authorization'):
            ni.verify(self.root, rows[1])
    def test_rebinding_conflicting_record_is_refused(self):
        self.bind()
        plan = [dict(self.plan[0], label='改稿'), self.plan[1]]
        receipt = dict(self.receipt, scope='local-preview',
                       lines=[dict(self.receipt['lines'][0], text='改稿'), self.receipt['lines'][1]])
        with self.assertRaisesRegex(ValueError, 'authorization changed'):
            self.bind(plan, receipt)
        with self.assertRaisesRegex(ValueError, 'authorization changed'):
            self.bind(receipt=dict(self.receipt, authorization='AUTH-2026-0002'))
        rows = self.bind()
        self.assertEqual(ni.verify(self.root, rows[0]), self.expected('take-01.wav', 0.5, 3.5))

    def test_tampered_cache_blocks_rebind(self):
        rows = self.bind()
        self.cache(rows[0]).write_bytes(self.expected('take-01.wav', 0.0, 3.0))
        with self.assertRaisesRegex(ValueError, 'cache changed'):
            self.bind()

    def test_verify_rejects_forged_web_reference(self):
        rows = self.bind()
        for row, key, value in ((rows[0], 'authorization', 'https://example.com/a'),
                                (rows[1], 'scope', 'http://x')):
            binding = row['narrationImport']
            self.rewrite(self.note(row), **{key: value})
            forged = dict(row, narrationImport=dict(binding, **{key: value}))
            with self.assertRaisesRegex(ValueError, key):
                ni.verify(self.root, forged)
    def test_rebinding_linked_record_is_refused(self):
        rows = self.bind()
        note = self.note(rows[0])
        text = note.read_text('utf8')
        note.unlink()
        (self.root / 'elsewhere.json').write_text(text, 'utf8')
        note.symlink_to(self.root / 'elsewhere.json')
        with self.assertRaisesRegex(ValueError, 'authorization'):
            self.bind()

    def test_dangling_links_are_refused(self):
        raw = self.expected('take-01.wav', 0.5, 3.5)
        digest = hashlib.sha256(raw).hexdigest()
        (self.folder / (digest + '.pcm')).symlink_to(self.root / 'gone.pcm')
        with self.assertRaisesRegex(ValueError, 'cache'):
            self.bind()
        (self.folder / (digest + '.pcm')).unlink()
        (self.folder / (digest + '.json')).symlink_to(self.root / 'gone.json')
        with self.assertRaisesRegex(ValueError, 'authorization'):
            self.bind()

    def test_dangling_tmp_is_untouched(self):
        raw = self.expected('take-01.wav', 0.5, 3.5)
        digest = hashlib.sha256(raw).hexdigest()
        (self.folder / (digest + '.json.tmp')).symlink_to(self.root / 'gone.tmp')
        rows = self.bind()
        self.assertEqual(ni.verify(self.root, rows[0]), raw)
        self.assertTrue((self.folder / (digest + '.json.tmp')).is_symlink())


    def test_scope_and_preflight(self):
        for edit in (dict(scope='public'),dict(revoked=True)):
            with self.assertRaises(ValueError):
                self.bind(receipt=dict(self.receipt, **edit))
        one,two=self.receipt['lines']
        overlap=dict(two,file=one['file'],sha256=one['sha256'],start=1,end=2)
        with self.assertRaisesRegex(ValueError,'overlap'):
            self.bind(receipt=dict(self.receipt,lines=[one,overlap]))
        self.assertFalse(list(self.folder.glob('*.pcm')))
        self.assertFalse(list(self.folder.glob('*.json')))


if __name__ == '__main__':
    unittest.main(verbosity=2)
