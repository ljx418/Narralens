"""Real local pipes, synthetic replies. No inference, credentials or network."""
import subprocess
import sys
import unittest

from studio_director import read_model_reply


class ModelPipe(unittest.TestCase):
    def worker(self, script):
        process = subprocess.Popen([sys.executable,'-u','-c',script],stdout=subprocess.PIPE,
                                   stdin=subprocess.PIPE)
        self.addCleanup(process.stdout.close)
        self.addCleanup(process.stdin.close)
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        return process

    def test_missing_newline_does_not_bypass_deadline(self):
        process = self.worker('import time,sys;print(1);sys.stdin.readline();print("partial",end="");time.sleep(30)')
        self.assertEqual(process.stdout.read(1),b'1')
        process.stdout.read(1)
        process.stdin.write(b"ok\n")
        process.stdin.flush()
        with self.assertRaisesRegex(ValueError,'timeout'):
            read_model_reply(process,0.15)
        self.assertIsNotNone(process.poll())

    def test_invalid_responses_do_not_reach_next_turn(self):
        for raw in (b'{"answer":"partial"}',b'[]\n',b'{"answer":true}\n',b'{"answer":" "}\n',
                    b'{"error":true,"answer":"partial"}\n',b'{"answer":"a"}\n{"answer":"b"}\n'):
            with self.subTest(raw=raw):
                process = self.worker('import os;os.write(1,'+repr(raw)+')')
                with self.assertRaisesRegex(ValueError,'no response'):
                    read_model_reply(process,3)
                self.assertIsNotNone(process.poll())

    def test_late_refusal_returns_to_existing_resource_guard(self):
        for code, reason in [(75,'gpu busy'), (76,'memory busy'), (1,'no response')]:
            process = self.worker(f'raise SystemExit({code})')
            with self.assertRaisesRegex(ValueError, reason):
                read_model_reply(process, 3)
        process = self.worker('print("partial",end="");raise SystemExit(75)')
        with self.assertRaisesRegex(ValueError,'no response'):
            read_model_reply(process, 3)

    def test_chunked_unicode_and_hot_session(self):
        process = self.worker('import os,sys,json\nfor line in sys.stdin:\n'
                              ' data=json.dumps({"answer":line.strip()},ensure_ascii=False).encode()\n'
                              ' os.write(1,data[:13]);os.write(1,data[13:]+b"\\n")')
        for text in ('回答','下一个问题'*6000):
            process.stdin.write((text+'\n').encode())
            process.stdin.flush()
            self.assertEqual(read_model_reply(process,3)['answer'],text)
