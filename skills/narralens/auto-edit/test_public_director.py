from unittest import TestCase
from unittest.mock import patch
import public_director as pd
import studio_director as dr


class Public(TestCase):
    def setUp(self):
        self.x=dict(text='建议',publicPrompt='建议',approvedPublic=True,provider='minimax',
                    requestId='test-request-0001',refs=[],anchor=None)
        self.d=dict(id='t',brief='PRIVATE',dialog=[],plan=[])

    def test_scope(self):
        req=pd.public_request(dict(self.x,brief='PRIVATE',history=['SECRET']))
        self.assertEqual(req,dict(prompt='建议',scope='redacted-public',provider='minimax'))
        with patch.object(pd,'ask_public') as api:
            for change in [dict(approvedPublic=False),dict(provider='unknown'),dict(provider='codex',approvedPublic=False),
                           dict(refs=[{'id':'private'}]),dict(text='private'),dict(publicPrompt='C:/x')]:
                with self.assertRaises(ValueError):
                    dr.propose(None,self.d,dict(self.x,**change))
            api.assert_not_called()

    def test_replay(self):
        with patch.object(pd,'ask_public',return_value=dict(answer='示例',provider='minimax')) as api:
            for _ in range(2):
                dr.propose(None,self.d,self.x)
            self.assertEqual(1,api.call_count)
            self.assertEqual(1,len(self.d['dialog']))
            self.assertFalse(self.d['plan'])
            with self.assertRaises(ValueError):
                dr.propose(None,self.d,dict(self.x,provider='deepseek'))

    def test_explicit_history(self):
        second=dict(self.x,requestId='test-request-0002',publicHistoryIds=[self.x['requestId']])
        with patch.object(pd,'ask_public',side_effect=lambda *_:dict(answer='答复',provider='minimax')) as api:
            pd.public_turn(self.d,self.x,{})
            for change in [dict(provider='deepseek'),dict(publicHistoryIds=['not-an-id-0001']),
                           dict(publicHistoryIds=second['publicHistoryIds']*2)]:
                with self.assertRaises(ValueError):
                    pd.public_turn(self.d,dict(second,**change),{})
            self.assertEqual(api.call_count,1)
            pd.public_turn(self.d,second,{})
            payload=api.call_args.args[0]
            self.assertEqual(payload['history'],[dict(role='user',content='建议'),dict(role='assistant',content='答复')])
            self.assertNotIn('PRIVATE',str(payload))
            with self.assertRaises(ValueError):
                pd.public_turn(self.d,dict(second,publicHistoryIds=[]),{})

    def test_partial_stream_does_not_commit(self):
        import json
        active={}
        with patch.object(pd.subprocess,'check_output',return_value='bridge'),patch.object(pd.subprocess,'Popen') as launch:
            proc=launch.return_value
            proc.returncode=1
            for code,why in [('budget','budget'),('length','length'),('incomplete','incomplete'),(401,'auth'),
                             (403,'auth'),(429,'limit'),(500,'unavailable')]:
                raw='{"delta":"unfinished"}\n'+json.dumps(dict(error=code))
                proc.communicate.return_value=(raw.encode(),None)
                with self.assertRaisesRegex(ValueError,'provider '+why):
                    pd.public_turn(self.d,self.x,active)
                self.assertFalse(self.d['dialog'])
                self.assertFalse(active)

    def test_first_content_is_measured_not_inferred(self):
        import json
        with patch.object(pd.subprocess,'check_output',return_value='bridge'),patch.object(pd.subprocess,'Popen') as launch:
            proc=launch.return_value
            proc.returncode=0
            for answer,raw,expected in [('正文',74,74),('正文',None,None),
                                        ('正文',True,None),('正文',3000,None),
                                        ('<think>隐藏</think>正文',2,None)]:
                events=[dict(delta=answer),dict(model='demo',done=True,firstContentMs=raw)]
                proc.communicate.return_value=('\n'.join(map(json.dumps,events)).encode(),None)
                with patch.object(pd.time,'monotonic',side_effect=[10,11]):
                    result=pd.ask_public(dict(provider='minimax'),{},'key')
                self.assertEqual(result['first_content_ms'],expected)
                self.assertEqual(result['wall_ms'],1000)
                self.assertEqual(result['answer'],'正文')

    def test_broken_bridge_cannot_publish_partial_text(self):
        from copy import deepcopy
        active={}
        before=deepcopy(self.d)
        ok=b'{"done":true,"model":"demo"}'
        part=b'{"delta":"partial"}\n'
        with patch.object(pd.subprocess,'check_output',return_value='bridge'),patch.object(pd.subprocess,'Popen') as launch:
            proc=launch.return_value
            proc.returncode=0
            for broken in (b'{"error":"incomplete"}\n'+ok,ok+b'\n'+ok,b'[]',
                           b'{"done":"false","model":"demo"}', b'{"done":true}',
                           b'{"delta":3}\n'+ok, b'{"delta":"truncated', b'\xff'):
                proc.communicate.return_value=(part+broken,None)
                with self.assertRaisesRegex(ValueError,'^provider (unavailable|incomplete)$'):
                    pd.public_turn(self.d,self.x,active)
                self.assertEqual(before,self.d)
                self.assertFalse(active)
            proc.communicate.return_value=(b'{"delta":"retry"}\n'+ok,None)
            pd.public_turn(self.d,self.x,active)
            calls=launch.call_count
            pd.public_turn(self.d,self.x,active)
            self.assertEqual(launch.call_count,calls)
            self.assertEqual([t['answer'] for t in self.d['dialog']],['retry'])
