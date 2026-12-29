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
            for code,why in [('length','length'),('incomplete','incomplete'),(401,'auth'),
                             (403,'auth'),(429,'limit'),(500,'unavailable')]:
                raw='{"delta":"unfinished"}\n'+json.dumps(dict(error=code))
                proc.communicate.return_value=(raw.encode(),None)
                with self.assertRaisesRegex(ValueError,'provider '+why):
                    pd.public_turn(self.d,self.x,active)
                self.assertFalse(self.d['dialog'])
                self.assertFalse(active)
