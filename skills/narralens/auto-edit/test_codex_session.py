import json
import socket
import unittest
from unittest.mock import patch
import codex_session as relay


class Attended(unittest.TestCase):
    def test_turn_isolation(self):
        bound=None
        for i,scope in enumerate(('a','a','b')):
            client,server=socket.socketpair()
            with client,server,patch('builtins.print') as output,patch('sys.stdin') as stream,patch('select.select',return_value=([stream],[],[])):
                client.sendall((json.dumps(dict(prompt='公开',scope=scope,nonce=i))+'\n').encode())
                stream.readline.return_value='"回答"\n'
                bound=relay.serve_turn(server,bound)
                self.assertEqual(bound,'a')
                if scope=='a':
                    self.assertEqual(relay.read_line(client),dict(nonce=i,answer='回答'))
                else:
                    stream.readline.assert_not_called()
                    self.assertNotIn('公开',str(output.call_args))

    def test_cancel_does_not_consume_late_answer(self):
        client,server=socket.socketpair()
        with client,server,patch('builtins.print'),patch('sys.stdin') as stream,patch('select.select',return_value=([server],[],[])):
            client.sendall(b'{"prompt":"demo","scope":"a","nonce":1}\n')
            self.assertIsNone(relay.serve_turn(server,None))
            stream.readline.assert_not_called()
