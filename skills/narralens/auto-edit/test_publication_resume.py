"""发布恢复隔离回归（不渲染、不联网、不读私有数据、不写工作树）。

覆盖 studio_director 的发布票据与恢复路径：
  1. 同一版本发布中断后重试：必须凭票据恢复，不得重新渲染，不得重复登记；
  2. 授权上下文变化：分镜或授权主体变了，恢复必须拒绝，且不得补发任何文件；
  3. 重复提交：同一 revision 再提交必须幂等，不重渲染、不重复登记版本。

重活一律替身：渲染子进程用假进程，只在目标目录里写两个小文件；
素材校验 fc.check 与注册表 roots 用替身，其余（票据、上下文哈希、恢复校验、发布与登记）走真实代码。
全部数据建在 TemporaryDirectory 里，只读仓库里的模块，不触碰任何真实作品目录。
运行：python3 -B skills/narralens/auto-edit/test_publication_resume.py
"""
import json
import os
import secrets
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import folder_cut as fc
import studio_director as dr

KEY = '0123456789ab'
REV = 'a1b2c3d4e5'
SOURCE = 'source-0123456789abcdef'


class FakeRender:
    """渲染子进程的替身：等待时在目标目录里写出成片与封面，每次内容都不同。"""

    calls = []

    def __init__(self, cmd, **kwargs):
        self.cmd = list(cmd)
        self.pid = 4242
        self.returncode = None
        self.target = Path(self.cmd[-1])
        FakeRender.calls.append(self)

    def cancel(self):
        pass

    def poll(self):
        return self.returncode

    def wait(self):
        (self.target / 'openfilm').mkdir(parents=True, exist_ok=True)
        (self.target / 'openfilm' / 'export.mp4').write_bytes(b'movie-' + secrets.token_hex(8).encode())
        (self.target / 'cover-wide').mkdir(parents=True, exist_ok=True)
        (self.target / 'cover-wide' / 'cover.jpg').write_bytes(b'cover-' + secrets.token_hex(8).encode())
        self.returncode = 0
        return 0


class PublicationResumeTests(unittest.TestCase):
    def setUp(self):
        FakeRender.calls = []
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve() / 'registry'
        self.p = self.home / KEY
        self.source = self.p / SOURCE
        (self.source / 'album').mkdir(parents=True)
        fc.write(self.source / 'grant.json', dict(scope='local-preview', owner=KEY, epoch='e1',
                                                   account='local_' + KEY, audio=False, root=str(self.source)))
        fc.write(self.source / 'discovery.json', dict(key='k', rows={}))
        fc.write(self.source / 'album' / 'album.json',
                 dict(media=[dict(id='m1', ref='r1', first=0, last=300, sound=True, state='ready')]))
        self.d = dict(id=KEY, mode='review', revision=REV, brief='一段说明', source=SOURCE, audio=False,
                      plan=[dict(id='m1', start=0.0, end=2.0, mute=True, label='镜头一')])
        self.x = dict(revision=REV)
        # 模拟项目文件：studio.desk 只在 produce 正常返回后才落盘，中断时盘上仍是这一份。
        self.snapshot = json.loads(json.dumps(self.d))
        self.folder = self.p.parent / dr.EXPORT

        for ctx in (patch.object(dr, 'acquire_encoder', lambda p, key, delay=2: dr.ENCODER.acquire()),
                    patch.object(dr.sp, 'Popen', FakeRender),
                    patch.object(dr.fc, 'check', lambda w, edit: None),
                    patch.object(dr, 'roots', lambda w, g: (w.parent, ['']))):
            ctx.start()
            self.addCleanup(ctx.stop)
        for name in ('CANCELLING', 'RUNNING', 'EXPORTING'):
            getattr(dr, name).clear()
            self.addCleanup(getattr(dr, name).clear)

    # ------------------------------------------------------------------ 工具
    def test_worker_finishes_after_host_exit(self):
        self._interrupt_while_publishing()
        ticket=self._ticket()
        target=self.p/ticket['source']
        hashes=ticket.pop('hashes')
        ticket['phase']='encoding'
        fc.write(self.p/'render-status.json',ticket)
        fc.write(target/'render-complete.json',dict(edit=ticket['edit'],output=ticket['output'],hashes=hashes))
        report=target.with_suffix('.resources')
        self.assertIsNone(dr.completed_worker(self.p,ticket))
        fc.write(report,dict(event='finished',exit_code=1,resource_stop=[]))
        self.assertIsNone(dr.completed_worker(self.p,ticket))
        fc.write(report,dict(event='finished',exit_code=0,resource_stop=[]))
        self.assertEqual(dr.completed_worker(self.p,ticket),hashes)
        self.assertIn('回执',dr.status(self.p)['message'])
        with patch.object(dr,'RUNNING',{self.p}):
            self.assertEqual(set(dr.status(self.p)),{'phase','state','message'})
        reopened=self._reopened()
        dr.produce(self.p,reopened,self.x)
        self.assertEqual(len(FakeRender.calls),1)
        self.assertEqual(len(reopened['versions']),1)

    def _interrupt_while_publishing(self):
        """渲染成功、票据已写好，发布到第二个文件时被打断。"""
        real_link = os.link
        state = {'n': 0}

        def flaky(src, dst, *args, **kwargs):
            state['n'] += 1
            if state['n'] == 2:
                raise RuntimeError('simulated interruption while publishing')
            return real_link(src, dst, *args, **kwargs)

        with patch.object(dr.os, 'link', flaky):
            with self.assertRaises(RuntimeError):
                dr.produce(self.p, self.d, self.x)
        self.assertEqual(len(FakeRender.calls), 1)

    def _ticket(self):
        return fc.read(self.p / 'render-status.json')

    def _reopened(self):
        return json.loads(json.dumps(self.snapshot))

    # ------------------------------------------------------------------ 一、同一版本发布中断重试
    def test_interrupted_publish_resumes_without_rerendering(self):
        self._interrupt_while_publishing()
        # 现场：封面已发布、成片未发布、票据还在、版本未登记。
        self.assertTrue((self.folder / (REV + '.jpg')).is_file())
        self.assertFalse((self.folder / (REV + '.mp4')).exists())
        self.assertEqual(self._ticket()['phase'], 'registering')
        self.assertEqual(self.d.get('versions', []), [])

        reopened = self._reopened()
        result = dr.produce(self.p, reopened, self.x)

        self.assertEqual(len(FakeRender.calls), 1, '恢复不得重新渲染')
        self.assertIn('已保存', result['message'])
        self.assertTrue((self.folder / (REV + '.mp4')).is_file())
        self.assertTrue((self.folder / (REV + '.jpg')).is_file())
        versions = reopened.get('versions', [])
        self.assertEqual(len(versions), 1, '恢复只登记一次')
        self.assertEqual(versions[0]['revision'], REV)
        self.assertEqual(versions[0]['path'], dr.EXPORT + '/' + REV + '.mp4')
        self.assertEqual(versions[0]['cover'], dr.EXPORT + '/' + REV + '.jpg')
        self.assertEqual(versions[0]['sha'], fc.sha(self.p / self._ticket()['source'] / self._ticket()['output']))

    def test_interrupted_publish_twice_still_registers_once(self):
        self._interrupt_while_publishing()
        # 第二次提交在恢复途中又被取消：成片仍未发布，票据仍在。
        dr.CANCELLING.add(KEY)
        with self.assertRaises(ValueError) as ctx:
            dr.produce(self.p, self._reopened(), self.x)
        self.assertEqual(str(ctx.exception), 'interrupted')
        dr.CANCELLING.clear()
        self.assertFalse((self.folder / (REV + '.mp4')).exists())

        reopened = self._reopened()
        dr.produce(self.p, reopened, self.x)
        self.assertEqual(len(FakeRender.calls), 1)
        self.assertEqual(len(reopened['versions']), 1)

    # ------------------------------------------------------------------ 二、授权上下文变化
    def test_plan_change_between_attempts_blocks_resume(self):
        self._interrupt_while_publishing()
        changed = self._reopened()
        changed['plan'][0]['end'] = 1.5
        with self.assertRaises(ValueError) as ctx:
            dr.produce(self.p, changed, self.x)
        self.assertEqual(str(ctx.exception), 'stale')
        self.assertEqual(len(FakeRender.calls), 1, '上下文变了不得重新渲染，也不得沿用旧渲染')
        self.assertFalse((self.folder / (REV + '.mp4')).exists(), '不得补发成片')
        self.assertEqual(changed.get('versions', []), [], '不得登记版本')

    def test_grant_owner_change_blocks_resume(self):
        self._interrupt_while_publishing()
        grant = fc.read(self.source / 'grant.json')
        grant['owner'] = 'ffffffffffff'
        fc.write(self.source / 'grant.json', grant)
        with self.assertRaises(ValueError) as ctx:
            dr.produce(self.p, self._reopened(), self.x)
        self.assertEqual(str(ctx.exception), 'unregistered workspace')
        self.assertEqual(len(FakeRender.calls), 1)
        self.assertFalse((self.folder / (REV + '.mp4')).exists())
        self.assertEqual(self._ticket()['phase'], 'registering', '票据必须留着，不能被失败回执覆盖')

    def test_tampered_render_output_blocks_resume(self):
        self._interrupt_while_publishing()
        ticket = self._ticket()
        movie = self.p / ticket['source'] / ticket['output']
        movie.write_bytes(b'tampered')
        with self.assertRaises(ValueError) as ctx:
            dr.produce(self.p, self._reopened(), self.x)
        self.assertEqual(str(ctx.exception), 'changed movie')
        self.assertEqual(len(FakeRender.calls), 1)

    # ------------------------------------------------------------------ 三、重复提交
    def test_duplicate_submission_is_idempotent(self):
        first = dr.produce(self.p, self.d, self.x)
        self.assertIn('已保存', first['message'])
        self.assertEqual(len(self.d['versions']), 1)
        renders = len(FakeRender.calls)

        second = dr.produce(self.p, self.d, self.x)
        self.assertEqual(second['message'], '此版已导出')
        self.assertEqual(len(FakeRender.calls), renders, '重复提交不得重新渲染')
        self.assertEqual(len(self.d['versions']), 1, '不得重复登记版本')

    def test_duplicate_submission_with_uncleared_ticket_does_not_double_register(self):
        dr.produce(self.p, self.d, self.x)
        # produce 自己不清票据（由 studio.desk 落盘后写 done）；此时票据仍是 registering。
        self.assertEqual(self._ticket()['phase'], 'registering')
        again = dr.produce(self.p, self.d, self.x)
        self.assertEqual(again['message'], '此版已导出')
        self.assertEqual(len(self.d['versions']), 1)
        self.assertEqual(len(FakeRender.calls), 1)

    def test_duplicate_submission_after_version_file_is_lost_is_refused(self):
        dr.produce(self.p, self.d, self.x)
        (self.folder / (REV + '.mp4')).unlink()
        with self.assertRaises(ValueError) as ctx:
            dr.produce(self.p, self.d, self.x)
        self.assertEqual(str(ctx.exception), 'changed movie')
        self.assertEqual(len(self.d['versions']), 1, '已登记版本不得被重复登记')

    def test_invalidated_partial_render_needs_explicit_retry(self):
        self._interrupt_while_publishing()
        ticket = self._ticket()
        movie = self.p / ticket['source'] / ticket['output']
        movie.write_bytes(b'truncated')
        with self.assertRaisesRegex(ValueError,'changed movie'):
            dr.produce(self.p, self._reopened(), self.x)
        self.assertEqual(len(FakeRender.calls), 1)
        self.assertEqual(self._ticket()['phase'], 'invalidated')
        fresh = self._reopened()
        dr.produce(self.p, fresh, self.x)
        self.assertEqual(len(FakeRender.calls), 2)
        self.assertEqual(len(fresh['versions']),1)
        self.assertEqual(fc.sha(self.folder/(REV+'.jpg')),ticket['hashes'][0])


if __name__ == '__main__':
    unittest.main(verbosity=2)
