import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import json

import studio


class Studio(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.home = self.root/'studio'
        self.home.mkdir()
        context = patch.multiple(studio, HOME=self.home, ROOT=self.root)
        context.start()
        self.addCleanup(context.stop)
        self.server = studio.ThreadingHTTPServer(('127.0.0.1',0),studio.Handler)
        self.server.prefix='/session/'
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.origin=f'http://127.0.0.1:{self.server.server_port}'
        self.url=self.origin+self.server.prefix

    def post(self,name,body):
        with urlopen(Request(self.url+name,json.dumps(body).encode(),
                             {'Origin':self.origin,'Content-Type':'application/json'})) as r:
            return json.load(r)

    def test_reopen_while_importing(self):
        ready=threading.Event()
        release=threading.Event()
        def work():
            with studio.LOCK:
                studio.progress('proxy',1,3,42)
                ready.set()
                release.wait(6)
        worker=threading.Thread(target=studio.importing,args=('scan',work))
        worker.start()
        try:
            self.assertTrue(ready.wait(2))
            for route in ('','state','import-status'):
                with urlopen(self.url+route,timeout=2) as response:
                    body=response.read()
            status=json.loads(body)
            self.assertEqual((status['done'],status['total'],status['percent']),(1,3,42))
            self.assertNotIn(str(self.root),str(status))
            with self.assertRaises(HTTPError):
                self.post('desk/open',{})
        finally:
            release.set()
            worker.join()
        self.assertFalse(studio.import_status()['active'])

    def test_failed_import_releases_slot(self):
        with self.assertRaises(ValueError):
            studio.importing('open',lambda: int('bad'))
        self.assertFalse(studio.import_status()['active'])
        self.assertEqual(studio.importing('scan',lambda: 1),1)

    def test_isolation(self):
        with self.assertRaises(HTTPError):
            urlopen(self.origin+'/state')
        with self.assertRaises(HTTPError):
            urlopen(Request(self.url+'create',b'{}',{'Origin':'https://invalid.test','Content-Type':'application/json'}))
        with self.assertRaises(HTTPError):
            self.post('brief',dict(id='..',brief='bad'))
        with self.assertRaises(HTTPError):
            urlopen(self.url+'album/000000000000/../../README.md')

    def test_continue(self):
        key=self.post('create',dict(title='观点',mode='knowledge'))['id']
        self.post('brief',dict(id=key,brief='反例'))
        clip=self.root/'first.mp4'
        clip.write_bytes(b'xyz')
        studio.register(key,None,clip,'first')
        with urlopen(Request(self.url+'film/'+key+'/0',headers={'Range':'bytes=1-2'})) as r:
            self.assertEqual(r.read(),b'yz')
        self.post('comment',dict(id=key,text='剪短',at=1,film='film/'+key+'/0'))
        with urlopen(self.url+'state') as r:
            data=json.load(r)
            self.assertEqual(data['last'],key)
            self.assertEqual(data['projects'][0]['comments'][0]['text'],'剪短')
            self.assertEqual(data['projects'][0]['brief'],'反例')
        clip.write_bytes(b'new')
        with self.assertRaises(HTTPError):
            urlopen(self.url+'film/'+key+'/0')
