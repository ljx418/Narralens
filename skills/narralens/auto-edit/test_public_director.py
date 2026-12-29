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
