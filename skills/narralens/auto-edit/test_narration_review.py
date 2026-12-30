import hashlib
import io
import unittest
import wave

from narration_review import inspect_trial


class Trial(unittest.TestCase):
    def setUp(self):
        buf = io.BytesIO()
        with wave.open(buf, 'wb') as f:
            f.setparams((1, 2, 48000, 0, 'NONE', ''))
            f.writeframes(bytes(9600)+b'\x00\x04\x00\xfc'*19200+bytes(9600))
        self.wav = buf.getvalue()
        self.lines = [dict(id='L01', text='提前'), dict(id='L02', text='省下')]
        self.receipt = dict(sha256=hashlib.sha256(self.wav).hexdigest(),
                            lines=[dict(self.lines[0], start=.1, end=.4),
                                   dict(self.lines[1], start=.6, end=.9)])

    def test_no_automatic_adoption(self):
        r = inspect_trial(self.wav, self.receipt, self.lines)
        self.assertEqual(r['status'], 'review-only')
        self.assertEqual((r['leadingMs'], r['trailingMs'], r['clipped']), (100, 100, 0))
        self.assertEqual(r['alignmentEstimates'][1]['gapMs'], 200)
        self.assertNotIn('text', str(r))

    def test_mismatch(self):
        for wav, lines in [(self.wav[:-8], self.lines), (self.wav, self.lines[:1]),
                           (self.wav, self.lines[::-1])]:
            with self.assertRaises(ValueError):
                inspect_trial(wav, self.receipt, lines)

    def test_bad_timing_or_wording(self):
        for change in [dict(start=.2), dict(end=1.3), dict(end=float('nan')),
                       dict(start=None), dict(text='手下')]:
            rows = self.receipt['lines']
            with self.assertRaises(ValueError):
                inspect_trial(self.wav, dict(self.receipt, lines=[rows[0], dict(rows[1], **change)]), self.lines)

    def test_window_selected_by_reviewer(self):
        from narration_review import review_window
        script = dict(fps=30, lines=self.lines)
        for start, end in [(0, 2), (1, 3), (2, 1), (2, 2)]:
            with self.assertRaises(ValueError):
                review_window(self.wav, self.receipt, script, start, end)
        self.assertEqual(review_window(self.wav, self.receipt, script, 1, 2)['seconds'], 1)
