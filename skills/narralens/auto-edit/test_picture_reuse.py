"""Real SegmentIndex runs on generated silent clips. No user media or UI."""
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
import time

import picture_reuse as pr


class PictureReuse(unittest.TestCase):
    def test_incremental_analysis(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp).resolve()/'.narralens'
            old = project/'idea-12345678/work/cut-1234567890'
            pictures = old/'picture'
            pictures.mkdir(parents=True)
            script = Path(__file__).with_name('beat-index.ts').resolve()

            def generate(name, color):
                path = pictures/name
                subprocess.run(['ffmpeg','-nostdin','-y','-v','error','-f','lavfi','-i',
                                f'color={color}:s=160x90:r=30:d=1','-threads','1',path],check=True)
                return pr.digest(path.read_bytes())

            def run(folder, version):
                start = time.monotonic()
                hashes = {pr.digest(f.read_bytes()) for f in pictures.iterdir()}
                seeded = pr.seed(project, version, folder, hashes)
                subprocess.run(['node_modules/.bin/tsx',script,folder,'proxy',pictures],check=True)
                log = json.loads((folder/'proxy-index/run-log.json').read_bytes())
                print('picture index', seeded, log['reused_count'], log['executed_count'],
                      round(time.monotonic()-start,2), flush=True)
                return log['reused_count'],log['executed_count']

            red = generate('a.mp4','red')
            generate('b.mp4','green')
            self.assertEqual(run(old,{}),(0,4))
            proof = pr.record(old)
            version = dict(source=old.relative_to(project).as_posix(),pictureAnalysis=proof)
            self.assertEqual(run(project/'warm',version),(4,0))
            generate('b.mp4','blue')
            self.assertEqual(run(project/'modified',version),(2,2))
            self.assertEqual(pr.seed(project,dict(version,source='../other'),project/'deny',{red}),0)
            bad = next(k for k,v in proof.items() if v[0]==red)
            file = old/'proxy-index/cache'/(bad+'.json')
            original = file.read_bytes()
            file.write_bytes(original+b' ')
            self.assertEqual(pr.seed(project,version,project/'changed',{red}),1)
            file.write_bytes(original)
            artifact = old/'proxy-index'/json.loads(original)['artifacts'][0]['path']
            artifact.unlink()
            artifact.symlink_to(file)
            self.assertEqual(pr.seed(project,version,project/'links',{red}),1)


if __name__ == '__main__':
    unittest.main()

class StillReuse(unittest.TestCase):
    def test_verified_muted_picture_only(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            source='idea-12345678/work/cut-1234567890'
            cut=root/source
            (cut/'sources').mkdir(parents=True)
            sha=pr.digest(b'encoded')
            cached=cut/'sources'/(sha+'.mp4')
            cached.write_bytes(b'encoded')
            clip=dict(still=True,mute=True,encoderVersion='v',posterDigest='A',frames=60,sha256=sha)
            raw=json.dumps(dict(clips=[clip])).encode()
            (cut/'manifest.json').write_bytes(raw)
            version=dict(source=source,manifestSha=pr.digest(raw))
            prior=pr.still_proxies(root,version,'v')
            dest=root/'out'
            self.assertFalse(pr.restore_still(prior,'B',60,dest))
            self.assertFalse(pr.restore_still(prior,'A',61,dest))
            self.assertTrue(pr.restore_still(prior,'A',60,dest))
            self.assertEqual(dest.read_bytes(),b'encoded')
            cached.write_bytes(b'changed')
            self.assertFalse(pr.restore_still(prior,'A',60,root/'other'))
            self.assertFalse(pr.still_proxies(root,version,'new'))
            (cut/'manifest.json').write_bytes(raw+b' ')
            self.assertFalse(pr.still_proxies(root,version,'v'))
