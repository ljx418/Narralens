import os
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

    def test_review_pick_preserves_personal_last(self):
        route = self.root/'创作验收'/'本机27B'
        route.mkdir(parents=True)
        project=studio.ws.create(self.home,'测试工程',route)
        key=studio.fc.read(project/'identity.json')['id']
        studio.fc.write(project/'project.json',dict(id=key,title='测试工程',mode='knowledge',plan=[],dialog=[],brief='',comments=[]))
        studio.fc.write(self.home/'recent.json',dict(last='personal'))
        with patch.object(studio,'HERE',self.root/'skills/narralens/auto-edit'):
            self.assertEqual(studio.action('pick',dict(id=key))['reviewRoute'],'本机27B')
            self.assertEqual(studio.fc.read(self.home/'recent.json')['last'],'personal')
            self.assertIsNone(studio.review_route(self.root/'本机27B/测试工程/.narralens'))

    def test_shot_playback_requires_same_export_and_contiguous_manifest(self):
        q=self.root/'.narralens'
        rev='b'*10
        src='idea-a/work/cut-b'
        (q/src).mkdir(parents=True)
        path=studio.sources.EXPORT+'/'+rev+'.mp4'
        (self.root/path).parent.mkdir()
        (self.root/path).touch()
        data=dict(mode='knowledge',revision=rev,plan=[{},{}],
                  versions=[{},dict(source=src,path=path,revision=rev)])
        clips=[dict(output_frame=0,frames=43),dict(output_frame=43,frames=12)]
        manifest=q/src/'manifest.json'
        studio.fc.write(manifest,dict(clips=clips))
        self.assertEqual(studio.shot_playback(q,data),dict(revision=rev,film=1,starts=[0,43],end=55))
        for change in (dict(revision='a'*10),dict(plan=[{}]),dict(staleShots=[2]),dict(mode='food')):
            self.assertIsNone(studio.shot_playback(q,dict(data,**change)))
        clips[1]['output_frame']=44
        studio.fc.write(manifest,dict(clips=clips))
        self.assertIsNone(studio.shot_playback(q,data))

    def test_review_rechecks_new_images_and_reindexes_partial_results(self):
        import shot_review
        images=[self.root/f'{i}.png' for i in range(3)]
        for i,path in enumerate(images):
            path.write_bytes(bytes([i]))
        prior=[dict(index=i,hypothesis='before',sha256=studio.fc.sha(f)) for i,f in enumerate(images)]
        with patch('shot_review.subprocess.check_output') as infer:
            self.assertEqual(shot_review.analyse(images,prior),(prior,0))
            infer.assert_not_called()
            images[1].write_bytes(b'changed')
            infer.return_value=json.dumps([prior[0]])
            with self.assertRaises(ValueError):
                shot_review.analyse(images,prior)
            infer.return_value=json.dumps([dict(index=0,hypothesis='after',sha256=studio.fc.sha(images[1]))])
            result,count=shot_review.analyse(images,prior)
            self.assertEqual(count,1)
            self.assertEqual([r['index'] for r in result],[0,1,2])
            self.assertEqual([r['hypothesis'] for r in result],['before','after','before'])

    def test_local_review_is_bound_to_film_and_script(self):
        import shot_review
        p=studio.ws.create(self.home,'试读',self.root)
        key=studio.fc.read(p/'identity.json')['id']
        cut=p/'idea-a/work/cut-b'
        cut.mkdir(parents=True)
        studio.fc.write(cut/'manifest.json',dict(clips=[dict(output_frame=0,frames=75)]))
        movie=cut/'movie.mp4'
        pic=cut/'cover.jpg'
        movie.write_bytes(b'movie')
        pic.write_bytes(b'cover')
        rev='b'*10
        doc=dict(id=key,mode='knowledge',revision=rev,plan=[dict(label='例句',chapter=1)])
        studio.director.publish(p,doc,cut,pic,movie)
        studio.fc.write(p/'project.json',doc)
        request=dict(id=key,revision=rev,chapter=1)
        def get():
            return self.post('shot-review',request)['rows']
        self.assertEqual(get(),[])
        film,bind,path=shot_review.identity(key,rev,1)
        row=dict(index=0,hypothesis='test',sha256='c'*64)
        studio.fc.write(path,dict(binding=bind,frames=[row]))
        self.assertEqual(get(),[dict(shot=1,frame=37,hypothesis='test')])
        self.assertEqual(shot_review.run(key,rev,1),'cached')
        _,sample,record=shot_review.identity(key,rev,1,shot=1)
        self.assertNotEqual(record,path)
        self.assertEqual(sample['points'],[[1,i] for i in [3,18,37,56,71]])
        self.assertEqual(self.post('shot-review',dict(request,shot=1))['rows'],[])
        for invalid in [True,0,-1,2,'1']:
            with self.assertRaises(HTTPError):
                self.post('shot-review',dict(request,shot=invalid))
        studio.fc.write(record,dict(binding=sample,frames=[dict(row,index=i) for i in range(5)]))
        self.assertEqual(len(self.post('shot-review',dict(request,shot=1))['rows']),5)
        self.assertEqual(shot_review.run(key,rev,1,shot=1),'cached')
        with patch('shot_review.subprocess.run') as invoke:
            with studio.director.ENCODER, self.assertRaises(HTTPError):
                self.post('shot-review',dict(request,analyse=True))
            self.assertEqual(self.post('shot-review',dict(request,analyse=True))['rows'],get())
            invoke.assert_not_called()
        with self.assertRaises(ValueError):
            shot_review.verify([dict(row,index=1)],bind['points'])
        doc['plan'][0]['label']='改稿'
        studio.fc.write(p/'project.json',doc)
        self.assertEqual(get(),[])
        doc['plan'][0]['label']='例句'
        studio.fc.write(p/'project.json',doc)
        film.write_bytes(b'wrong')
        with self.assertRaises(HTTPError):get()
        film.write_bytes(b'movie')
        doc['plan'][0]['evidence']='invalid'
        studio.fc.write(p/'project.json',doc)
        with self.assertRaises(HTTPError):get()
        studio.ws.remove(self.home,key)
        with self.assertRaises(HTTPError):get()

    def test_published_shot_times_require_original_manifest(self):
        p=self.root/'.narralens'
        cut=p/'idea-a/work/cut-b'
        cut.mkdir(parents=True)
        manifest=cut/'manifest.json'
        studio.fc.write(manifest,dict(clips=[dict(output_frame=0,frames=75)]))
        movie=cut/'movie.mp4'
        pic=cut/'cover.jpg'
        movie.write_bytes(b'movie')
        pic.write_bytes(b'cover')
        data=dict(id='test',mode='knowledge',revision='b'*10,plan=[dict(voiceFrames=75)])
        studio.director.publish(p,data,cut,pic,movie)
        self.assertEqual(studio.shot_playback(p,data)['end'],75)
        data['plan'][0]['voiceFrames']=76
        self.assertIsNone(studio.shot_playback(p,data))
        data['plan'][0]['voiceFrames']=75
        studio.fc.write(manifest,dict(clips=[dict(output_frame=0,frames=75,id='other')]))
        self.assertIsNone(studio.shot_playback(p,data))
        manifest.unlink()
        self.assertIsNone(studio.shot_playback(p,data))

    def test_footage_playback_checks_identity_offset_and_current_permissions(self):
        q=self.root/'.narralens'
        rev='b'*10
        src='source-a/cut-b'
        (q/src).mkdir(parents=True)
        path=studio.sources.EXPORT+'/'+rev+'.mp4'
        (self.root/path).parent.mkdir()
        (self.root/path).touch()
        row=dict(id='a-1',start=2,end=4,mute=False)
        data=dict(mode='food',source='source-a',revision=rev,plan=[row],audio=True,refs=[dict(row)],
                  versions=[dict(source=src,path=path,revision=rev)])
        clip=dict(id='a',base=60,output_frame=0,frames=60,mute=False)
        for patch_ in (dict(id='b'),dict(base=61),dict(frames=57),dict(mute=True),{}):
            studio.fc.write(q/src/'manifest.json',dict(clips=[dict(clip,**patch_)]))
            self.assertEqual(bool(studio.shot_playback(q,data)),not patch_)
        for change in (dict(source='source-b'),dict(audio=False),dict(refs=[]),dict(revision='c'*10)):
            self.assertIsNone(studio.shot_playback(q,dict(data,**change)))
        for action in ('exclude','silent'):
            studio.fc.write(q/'notes.json',dict(notes=[dict(media='a-1',decision=action)]))
            self.assertIsNone(studio.shot_playback(q,data))

    def test_review_requires_matching_receipt_and_visible_media(self):
        q=self.root/'.narralens'
        export=self.root/studio.sources.EXPORT
        export.mkdir()
        rev='a'*10
        src='idea-12345678/work/cut-1234567890'
        (q/src).mkdir(parents=True)
        v=dict(source=src,revision=rev,sha='b'*64,path=studio.sources.EXPORT+'/'+rev+'.mp4',cover=studio.sources.EXPORT+'/'+rev+'.jpg')
        data=dict(versions=[v],revision=rev,plan=[{}])
        for key in ('path','cover'):(self.root/v[key]).write_bytes(b'sample')
        receipt=dict(revision=rev,frames=5400,unique=1,sha=v['sha'],probe=dict(streams=[dict(codec_name='aac')]))
        for bad in (dict(frames=360),dict(sha='c'*64),dict(probe=dict(streams=[]))):
            studio.fc.write(q/src/'main-review.json',dict(receipt,**bad))
            self.assertFalse(studio.has_review(q,data))
        studio.fc.write(q/src/'main-review.json',receipt)
        self.assertTrue(studio.has_review(q,data))
        with patch.object(studio,'review_route',return_value='混合智能内部复核'):
            data.update(mode='knowledge',brief='',plan=[dict(start=0,end=7)])
            self.assertFalse(studio.has_review(q,data))
            studio.fc.write(q/src/'main-review.json',dict(receipt,frames=210,fullDecode=True))
            self.assertTrue(studio.has_review(q,data))
            data['plan'][0]['evidence']='obsolete'
            self.assertFalse(studio.has_review(q,data))
        (self.root/v['path']).unlink()
        self.assertFalse(studio.has_review(q,data))

    def test_reopen_keeps_matched_client_during_upgrade(self):
        with patch.object(studio,'HERE',self.root):
            page=self.root/'studio.html'
            script=self.root/'director-ui.js'
            py=self.root/'studio.py'
            page.write_bytes(b'<body>original</body>')
            script.write_bytes(b'original')
            py.write_bytes(b'old')
            self.server.desktop_assets=studio.desktop_assets()
            def read(route):
                with urlopen(self.url+route,timeout=2) as response:
                    return response.read()
            self.assertEqual(read(''),page.read_bytes())
            py.write_bytes(b'updated')
            self.assertIn('本机工作台文件已变化'.encode(),read(''))
            page.write_bytes(b'<body>updated</body>')
            script.unlink()
            self.assertIn(b'original',read(''))
            self.assertEqual(read('director-ui.js'),b'original')
            script.write_bytes(b'updated')
            self.assertEqual(read('director-ui.js'),b'original')
            self.server.desktop_assets=studio.desktop_assets()
            self.assertEqual(read(''),page.read_bytes())
            self.assertEqual(read('director-ui.js'),b'updated')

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

    def test_watch_rapid_version_switch(self):
        import subprocess
        import time
        try:
            from playwright.sync_api import sync_playwright
        except ImportError:
            self.skipTest('requires Playwright Chromium')

        def ready(page, condition):
            for _ in range(100):
                if page.evaluate(condition):
                    return
                time.sleep(.05)
            self.fail(condition)

        key = studio.action('create', dict(title='版本换片', brief='测试', mode='food'))['id']
        for color in ('blue', 'green'):
            movie = self.root / (color + '.mp4')
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
                            f'color={color}:s=320x180:r=24:d=9', '-c:v', 'libx264', movie], check=True)
            studio.register(key, None, movie, color)
        with sync_playwright() as pw:
            if not Path(pw.chromium.executable_path).exists():
                self.skipTest('requires Chromium')
            browser = pw.chromium.launch()
            for width in (1440, 390):
                with self.subTest(width=width):
                    page = browser.new_page(viewport=dict(width=width, height=860))
                    page.set_default_timeout(5000)
                    page.goto(self.url)
                    page.click('#continueCard')
                    page.click('#tabWatch')
                    ready(page, 'player.readyState>=1')
                    page.evaluate('player.currentTime=5.5')
                    ready(page, '!player.seeking && player.currentTime>5')
                    # Switch again before the first loadedmetadata event.
                    positions = page.evaluate("""() => {
                        const [a,b] = document.querySelectorAll('#filmStrip button');
                        b.click();
                        const first = dirHost.anchor();
                        a.click();
                        return [first, dirHost.anchor()];
                    }""")
                    self.assertEqual(positions, [dict(id='v1', at=5.5), dict(id='v0', at=5.5)])
                    ready(page, 'player.readyState>=1 && !player.seeking')
                    self.assertAlmostEqual(page.evaluate('player.currentTime'), 5.5)
                    self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), width)
                    page.close()
            browser.close()

    def test_film_range_cache_checks_returned_bytes(self):
        key = self.post('create', dict(title='测试', mode='knowledge'))['id']
        clip = self.root / 'range.mp4'
        block = studio._FILM_BLOCK
        clip.write_bytes(b'a' * block + b'b' * block + b'c')
        studio.register(key, None, clip, 'cut')
        def get(start, end):
            req = Request(self.url + 'film/' + key + '/0',
                          headers={'Range': f'bytes={start}-{end}'})
            with urlopen(req) as r:
                self.assertEqual(r.status, 206)
                return r.read()

        before = studio._film_hashes.cache_info()
        self.assertEqual(get(block-1, block+1), b'abb')
        self.assertEqual(get(2*block, 2*block), b'c')
        after = studio._film_hashes.cache_info()
        self.assertEqual(after.misses - before.misses, 1)
        self.assertEqual(after.hits - before.hits, 1)
        with clip.open('rb') as stream:
            stamp = studio._stamp(stream)
        with clip.open('r+b') as stream:
            stream.seek(block)
            stream.write(b'X')
        # Even a filesystem reporting unchanged metadata must not serve the edit.
        with patch.object(studio, '_stamp', return_value=stamp):
            with self.assertRaises(HTTPError):
                get(block, block)
        with self.assertRaises(HTTPError):
            get(0, 0)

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

    def managed(self):
        parent=self.root/'videos'
        parent.mkdir(exist_ok=True)
        studio.ws.set_default(self.home,parent)
        key=self.post('desk/new',dict(title='观点',mode='knowledge'))['project']['id']
        return key,studio.ws.resolve(self.home,key)

    def seed(self,p,**changes):
        doc=json.loads((p/'project.json').read_text())
        doc.update(brief='观点',revision='one',
                   plan=[dict(id='idea0',label='邮件',start=0,end=4,mute=True,chapter=1)])
        doc.update(changes)
        (p/'project.json').write_text(json.dumps(doc,ensure_ascii=False))

    def test_ticket_cover_has_independent_title_and_replay(self):
        key,p=self.managed()
        rev="b"*10
        path=f"{studio.sources.EXPORT}/{rev}.mp4"
        movie=p.parent/path
        movie.parent.mkdir(exist_ok=True)
        movie.write_bytes(b"unchanged")
        self.seed(p,revision=rev,plan=[dict(scene="keys",label="车票",id="idea0",start=0,end=4)],
                  versions=[dict(revision=rev,path=path,title="试剪")])
        for text in ["试做车票封面：只讨论，先别改", "试做车票封面：票价，谁定？", "试做车票封面：票价，谁定？"]:
            self.post("desk/chat",dict(id=key,text=text))
        doc=studio.fc.read(p/"project.json")
        self.assertEqual(len(doc["dialog"]),1)
        self.assertEqual(doc["dialog"][0]["coverPreview"]["revision"],rev)
        self.assertEqual(movie.read_bytes(),b"unchanged")

    def test_cover_preview_replay_is_scoped_and_immutable(self):
        key,p=self.managed()
        rev='a'*10
        path=f'{studio.sources.EXPORT}/{rev}.mp4'
        movie=p.parent/path
        movie.parent.mkdir(exist_ok=True)
        movie.write_bytes(b'no media access needed')
        version=dict(revision=rev,path=path,title='初版')
        self.seed(p,revision=rev,plan=[dict(scene='door',label='门',id='idea0',start=0,end=4)],versions=[version])
        read=lambda: studio.fc.read(p/'project.json')
        cmd=dict(id=key,text='试做门光封面：谁说了算？')
        self.post('desk/chat',dict(id=key,text='试做门光封面：只讨论，先别改'))
        self.assertFalse(list(movie.parent.glob('*.jpg')))
        for _ in range(2):self.post('desk/chat',cmd)
        doc=read()
        self.assertEqual(doc['versions'],[version])
        self.assertEqual(len(doc['dialog']),1)
        digest=doc['dialog'][0]['coverPreview']['sha']
        url=self.url+'cover/'+key+'/'+digest
        with urlopen(url) as res:
            self.assertEqual(res.headers['Content-Type'],'image/jpeg')
            self.assertTrue(res.read().startswith(bytes.fromhex('ffd8')))
        self.assertEqual(read(),doc)
        self.assertEqual(movie.read_bytes(),b'no media access needed')
        pic=movie.with_name(f'{rev}-cover-{digest}.jpg')
        pic.write_bytes(b'changed')
        with self.assertRaises(HTTPError):urlopen(url)
        with self.assertRaises(HTTPError):self.post('desk/chat',cmd)
        self.assertEqual(pic.read_bytes(),b'changed')
        self.seed(p,revision=rev,plan=[dict(scene='door',label='门',id='idea0',start=0,end=4,sources=['withdrawn'])])
        self.post('desk/chat',dict(id=key,text='试做门光封面：新标题'))
        self.assertEqual(len(read()['dialog']),1)

    def test_watch_position_is_not_an_edit_and_expires_on_replacement(self):
        key,p=self.managed()
        rev='a'*10
        item=dict(revision=rev,title='第一版',sha='b'*64,path=studio.sources.EXPORT+'/'+rev+'.mp4')
        self.seed(p,revision=rev,versions=[item])
        film=lambda: studio.info(p)['films'][-1]
        raw=(p/'project.json').read_bytes()
        self.assertEqual(film()['revision'],rev)
        studio.fc.write(p/'render-status.json',dict(state='done',revision=rev))
        self.assertEqual(studio.info(p)['task']['revision'],rev)
        arg=dict(id=key,key=film()['watchKey'],seconds=33)
        self.assertTrue(self.post('watch-position',arg)['saved'])
        self.assertEqual(film()['resumeAt'],33)
        for change in (dict(seconds=-2),dict(seconds=True),dict(seconds=86400),dict(key='x')):
            with self.assertRaises(HTTPError):self.post('watch-position',dict(arg,**change))
        self.assertEqual((p/'project.json').read_bytes(),raw)
        self.assertEqual(film()['resumeAt'],33)
        self.seed(p,revision=rev,versions=[dict(item,sha='c'*64)])
        self.assertEqual(film()['resumeAt'],0)
        with self.assertRaises(HTTPError):self.post('watch-position',arg)
        (p/'watch-position.json').write_text('{')
        self.assertEqual(film()['resumeAt'],0)

    def test_unreadable_notes_marks_events_invalid(self):
        key,p=self.managed()
        self.seed(p,dialog=[dict(user='看画面变化',answer='已采样',refs=[],engine='local-command',
                                 observations=[dict(id='v0',at=1.0,label='变化',sourceEpoch=None)])])
        # 旧格式手记缺 decision：派生标注失败，但已提交的待确认不得被隐藏或报成失败。
        (p/'notes.json').write_text(json.dumps(dict(notes=[dict(media='v0-1',uses=[])],round=1),ensure_ascii=False))
        res=self.post('desk/chat',dict(id=key,text='第1章改用动态邮件',preview=True))
        self.assertTrue(res['project']['pending']['token'])
        self.assertTrue(json.loads((p/'project.json').read_text())['pending']['token'])
        # 手记不可读：观察事件一律标失效，不得留下看似可用的旧事件。
        events=[e for turn in res['project']['dialog'] for e in turn.get('observations',[])]
        self.assertTrue(events)
        self.assertTrue(all(e['invalid'] is True for e in events))
        with urlopen(self.url+'state') as response:
            data=json.load(response)
        snap=next(x for x in data['projects'] if x['id']==key)
        self.assertTrue(snap['pending']['token'])
        self.assertNotIn('offline',snap)

    def test_brief_save_preserves_pending_and_rejects_old_draft(self):
        key,p=self.managed()
        for changes,message in [({},'构思已在别处更新'),(dict(pending=dict(token='keep')),'请先确认或放弃')]:
            self.seed(p,**changes)
            before=(p/'project.json').read_bytes()
            with self.assertRaises(HTTPError) as err:
                self.post('brief',dict(id=key,brief='新',expectedBrief='观点' if changes else '旧'))
            self.assertIn(message,json.loads(err.exception.read())['message'])
            self.assertEqual(before,(p/'project.json').read_bytes())

    def test_busy_lock_reports_busy(self):
        key,p=self.managed()
        self.seed(p)
        entered=threading.Event()
        release=threading.Event()
        real=studio.director.propose
        def slow(project,doc,x):
            entered.set()
            release.wait(10)
            return real(project,doc,x)
        studio.director.propose=slow
        self.addCleanup(setattr,studio.director,'propose',real)
        box={}
        worker=threading.Thread(target=lambda: box.update(res=self.post('desk/chat',dict(id=key,text='第1章改用动态邮件',preview=True))))
        worker.start()
        try:
            self.assertTrue(entered.wait(5))
            with self.assertRaises(HTTPError) as caught:
                self.post('brief',dict(id=key,brief='观点2'))
            self.assertEqual(json.loads(caught.exception.read())['message'],'作品正在处理，请稍后再试。')
        finally:
            release.set()
            worker.join(10)
        self.assertTrue(box['res']['project']['pending']['token'])

    def test_gpu_retry_requires_unchanged_work_and_local_preflight(self):
        key,p=self.managed()
        self.seed(p)
        req=dict(id=key,text='谈谈结构')
        with patch.object(studio.director,'propose',side_effect=ValueError('gpu busy')) as propose:
            with self.assertRaises(HTTPError) as caught:
                self.post('desk/chat',req)
            detail=json.load(caught.exception)
            self.assertEqual(detail['error'],'gpu_wait')
            req['retrySnapshot']=detail['retrySnapshot']
            with self.assertRaises(studio.WaitingForGPU):
                studio.desk('chat',req)
            with self.assertRaisesRegex(ValueError,'stale'):
                studio.desk('chat',dict(req,provider='minimax'))
            self.seed(p,dialog=[dict(user='新内容')])
            with self.assertRaisesRegex(ValueError,'stale'):
                studio.desk('chat',req)
            self.assertEqual(propose.call_count,2)
        for reason,provider in [('gpu busy','deepseek'),('timeout','local')]:
            with patch.object(studio.director,'propose',side_effect=ValueError(reason)):
                with self.assertRaises(HTTPError) as caught:
                    self.post('desk/chat',dict(id=key,text='讨论',provider=provider))
                self.assertNotIn('retrySnapshot',json.load(caught.exception))

    def test_registration_crash_never_reports_success(self):
        key,p=self.managed()
        self.seed(p)
        def render(path,doc,request):
            doc['versions']=[dict(revision='one',title='test')]
            return dict(message='ok')
        write=studio.fc.write
        def interrupted(path,value):
            if path==p/'project.json':raise OSError('simulated full disk')
            write(path,value)
        with patch.object(studio.director,'export',side_effect=render),patch.object(
                studio.director.review_pressure,'decision',return_value='ok'),patch.object(
                studio.director.review_pressure,'sample',return_value={}),patch.object(
                studio.fc,'write',side_effect=interrupted):
            with self.assertRaisesRegex(OSError,'simulated full disk'):
                studio.desk('render',dict(id=key,revision='one'))
        self.assertFalse(studio.fc.read(p/'project.json').get('versions'))
        self.assertEqual(studio.director.status(p)['state'],'interrupted')

    def test_supervisor_holds_writer(self):
        import subprocess
        key,p=self.managed()
        self.seed(p)
        children=[]
        def supervise(folder,doc,x):
            studio.fc.write(folder/'render-status.json',dict(state='running'))
            self.assertEqual(x['_writer'].name,str(p/'write.lock'))
            children.append(subprocess.Popen(['sleep','10'],pass_fds=(x['_writer'].fileno(),)))
            raise ValueError('interrupted')
        with patch.object(studio.director,'produce',side_effect=supervise):
            with self.assertRaisesRegex(ValueError,'interrupted'):
                studio.desk('render',dict(id=key,revision='one',_writer='untrusted'))
        try:
            self.assertEqual(studio.director.status(p)['state'],'running')
            with self.assertRaisesRegex(ValueError,'busy'):
                studio.desk('undo',dict(id=key))
        finally:
            children[0].terminate()
            children[0].wait()
        self.assertEqual(studio.director.status(p)['state'],'interrupted')

    def test_snapshot_failure_is_not_silently_dropped(self):
        key,p=self.managed()
        self.seed(p)
        real=studio.director.references
        def broken(project,doc):raise OSError('album unreadable')
        studio.director.references=broken
        self.addCleanup(setattr,studio.director,'references',real)
        # 派生字段失败不得丢键让客户端保留旧授权；这里必须整体失败。
        with self.assertRaises(HTTPError) as caught:
            self.post('desk/chat',dict(id=key,text='第1章改用动态邮件',preview=True))
        self.assertEqual(json.loads(caught.exception.read())['error'],'unavailable')

    def test_trial_present_is_presence_only_and_never_leaks(self):
        key,p=self.managed()
        self.seed(p)
        receipt=p/'narration-receipt.json'
        raw=(p/'project.json').read_bytes()
        before=sorted(x.name for x in p.iterdir())
        view=studio.info(p)
        self.assertIs(view['trialPresent'],False)
        # Present means pending verification, not success: content is not read.
        receipt.write_text('not json at all')
        handoff=receipt.read_bytes()
        view=studio.info(p)
        self.assertIs(view['trialPresent'],True)
        self.assertIs(type(view['trialPresent']),bool)
        self.assertEqual(receipt.read_bytes(),handoff)
        # A link is refused, so nothing behind it is opened either.
        target=self.root/'handover.wav'
        target.write_bytes(b'RIFF')
        receipt.unlink()
        os.symlink(target,receipt)
        view=studio.info(p)
        self.assertIs(view['trialPresent'],False)
        # Read only: no state written, nothing else touched, no path exposed.
        self.assertEqual((p/'project.json').read_bytes(),raw)
        self.assertEqual(target.read_bytes(),b'RIFF')
        self.assertEqual(sorted(x.name for x in p.iterdir()),sorted([*before,'narration-receipt.json']))
        body=json.dumps(view,ensure_ascii=False)
        self.assertNotIn('narration-receipt',body)
        self.assertNotIn('handover.wav',body)

    def test_trial_present_does_not_touch_other_works(self):
        legacy=self.post('create',dict(title='旧作品',mode='knowledge'))
        self.assertNotIn('trialPresent',legacy)
        parent=self.root/'videos2'
        parent.mkdir()
        studio.ws.set_default(self.home,parent)
        other=self.post('desk/new',dict(title='美食',mode='food'))['project']
        self.assertNotIn('trialPresent',other)

    def test_user_visible_trial_phrase_is_unified(self):
        source=Path(studio.__file__).read_text('utf-8')
        self.assertNotIn('预览已授权试配',source)
        self.assertIn('预览本次试配',source)
