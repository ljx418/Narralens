"""实拍画面变化证据（observations）回跳、失效禁用、只读回放与宽窄屏脱敏浏览器测试。

不调用真实模型、不启动真实后端、不读 var 或私人数据。
运行：python3 -B skills/narralens/auto-edit/test_observation_ui.py
"""
import json
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parent
STUDIO_HTML = (BASE / "studio.html").read_text("utf-8")
DIR_JS = (BASE / "director-ui.js").read_text("utf-8")

STUB_ALBUM_HTML = """<!doctype html><html lang="zh"><meta charset="utf-8"><body>
<div id="stage">album-stub</div>
<script>
window.__jumps = [];
window.directorAnchor = () => ({ id: "clip-1", at: 4.0 });
window.directorJump = (ref, pause) => { window.__jumps.push({ ref, pause: Boolean(pause) }); };
window.studioPause = () => {};
</script></body></html>"""


def make_state():
    return {
        "last": "f_obs",
        "projects": [
            {
                "id": "f_obs",
                "title": "实拍证据回跳样例",
                "mode": "life",
                "managed": True,
                "album": True,
                "audio": False,
                "source": "epoch-src-01",
                "brief": "",
                "revision": "rev1234567",
                "pending": None,
                "staleShots": [],
                "links": [{"index": 1, "label": "clipDir", "online": True, "file": False}],
                "refs": [
                    {"id": "clip-1", "label": "街景片段1", "start": 0, "end": 20, "poster": "album/f_obs/a1b2-0.jpg"},
                    {"id": "clip-2", "label": "街景片段2", "start": 5, "end": 25, "poster": "album/f_obs/c3d4-0.jpg"},
                ],
                "plan": [{"id": "clip-1", "label": "街景片段1", "start": 0, "end": 8, "mute": True}],
                "films": [],
                "comments": [],
                "task": {"state": "idle", "phase": "", "message": ""},
                "dialog": [
                    {
                        "user": "找画面变化",
                        "answer": "找到以下估算画面变化候选，请点击回看核实。",
                        "refs": [],
                        "anchor": {"id": "clip-1", "at": 4.0},
                        "engine": "local-command",
                        "revision": "rev1234567",
                        "observations": [
                            {
                                "id": "clip-1",
                                "start": 2.0,
                                "end": 7.0,
                                "at": 4.5,
                                "label": "街景片段1 · 候选A",
                                "metric": "motion",
                                "value": 0.42,
                                "sourceEpoch": "epoch-src-01",
                            },
                            {
                                "id": "clip-2",
                                "start": 6.0,
                                "end": 12.0,
                                "at": 9.0,
                                "label": "街景片段2 · 候选B",
                                "metric": "brightness_change",
                                "value": 0.31,
                                "sourceEpoch": "epoch-src-01",
                            },
                            {
                                "id": "clip-1",
                                "start": 1.0,
                                "end": 5.0,
                                "at": 3.0,
                                "label": "旧来源候选",
                                "metric": "motion",
                                "value": 0.50,
                                "sourceEpoch": "epoch-OLD",
                            },
                            {
                                "id": "clip-1",
                                "start": 1.0,
                                "end": 5.0,
                                "at": 3.0,
                                "label": "显式标记失效候选",
                                "metric": "motion",
                                "value": 0.50,
                                "sourceEpoch": "epoch-src-01",
                                "invalid": True,
                            },
                            {
                                "id": "clip-1",
                                "start": 2.0,
                                "end": 7.0,
                                "at": 9.5,
                                "label": "估算点越界候选",
                                "metric": "brightness_change",
                                "value": 0.25,
                                "sourceEpoch": "epoch-src-01",
                            },
                            {
                                "id": "clip-missing",
                                "start": 1.0,
                                "end": 4.0,
                                "at": 2.0,
                                "label": "已撤权缺失引用",
                                "metric": "motion",
                                "value": 0.60,
                                "sourceEpoch": "epoch-src-01",
                            },
                        ],
                    }
                ],
            },
            {
                "id": "k_idea",
                "title": "观点对比项目",
                "mode": "knowledge",
                "managed": True,
                "album": False,
                "audio": False,
                "brief": "观点文本",
                "revision": "rev9999999",
                "pending": None,
                "staleShots": [],
                "links": [],
                "refs": [],
                "plan": [],
                "films": [],
                "comments": [],
                "task": {"state": "idle", "phase": "", "message": ""},
                "dialog": [],
            },
            {
                "id": "legacy_1",
                "title": "旧版非托管作品",
                "mode": "life",
                "managed": False,
                "album": True,
                "audio": False,
                "brief": "",
                "films": [],
                "comments": [],
            },
        ],
    }


class ObservationUiTest(unittest.TestCase):
    def test_pending_chapter_preview(self):
        state = make_state()
        state["last"] = "k_idea"
        state["projects"][1]["plan"] = [
            dict(label=line, chapter=1, scene="commute", sceneVersion="a"*64,
                 start=0, end=3, id=f"idea{i}", mute=True)
            for i, line in enumerate(["他接过去了", "到站台赶上了车", "坐到窗边"])
        ]
        project=state["projects"][1]
        project["pending"]=dict(token="review", changes=["画面"]*3, plan=project["plan"])
        project["plan"]=[{k:v for k,v in row.items() if k not in ("scene","sceneVersion")}
                         for row in project["plan"]]
        def route(r):
            name = r.request.url.rsplit("/", 1)[-1]
            if name == "studio.html":
                return r.fulfill(content_type="text/html; charset=utf-8", body=STUDIO_HTML)
            if name == "director-ui.js":
                return r.fulfill(content_type="application/javascript", body=DIR_JS)
            if name.startswith("commute-"):
                return r.fulfill(content_type="application/javascript", body=(BASE / "commute-scene.js").read_text("utf-8"))
            r.fulfill(json=state)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
            page = browser.new_page()
            page.route("http://127.0.0.1:18996/**", route)
            page.goto("http://127.0.0.1:18996/studio.html")
            page.click("#continueCard")
            page.set_default_timeout(4000)
            page.get_by_text("预览第1章新画面",exact=True).click()
            page.get_by_label("第1章提案选镜").select_option(index=2)
            self.assertEqual(page.locator(".scene-preview output").inner_text(),"第3镜 · 6.0 秒")
            self.assertTrue(page.get_by_text("仅换画面",exact=False).is_visible())
            self.assertFalse(page.locator(".nl-pending-list").is_visible())
            browser.close()

    def test_chapter_reading_and_replace(self):
        state = make_state()
        state["last"] = "k_idea"
        project = state["projects"][1]
        project.update(plan=[dict(label=f"台词{i}", chapter=i//3+1, start=0, end=3,
                                  id=f"idea{i}", mute=True) for i in range(6)],
                       voiceDirections={"2": dict(emotion="warm", instruction="自然"),
                                        "3": dict(emotion="bright", instruction="轻松")})
        def route(r):
            name = r.request.url.rsplit("/", 1)[-1]
            if name == "studio.html":
                return r.fulfill(content_type="text/html; charset=utf-8", body=STUDIO_HTML)
            if name == "director-ui.js":
                return r.fulfill(content_type="application/javascript", body=DIR_JS)
            r.fulfill(json=state)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
            page = browser.new_page()
            page.route("http://127.0.0.1:18996/**", route)
            page.goto("http://127.0.0.1:18996/studio.html")
            page.click("#continueCard")
            page.click("#tabBrief")
            page.get_by_label("第2镜配音读法", exact=True).click()
            page.get_by_text("下一个未安排", exact=True).click()
            self.assertEqual(page.get_by_label("起始镜号").input_value(), "4")
            page.get_by_label("选择整章配音范围").select_option("1-3")
            save = page.get_by_text("记下安排", exact=True)
            self.assertTrue(save.is_disabled())
            page.get_by_label("同意替换其中 2 镜已有的读法").check()
            self.assertTrue(save.is_enabled())
            page.get_by_label("配音读法", exact=True).fill("新读法")
            self.assertTrue(save.is_disabled())
            page.locator(".nl-cue-index button").last.click()
            self.assertEqual(page.get_by_label("配音读法", exact=True).input_value(), "轻松")
            page.get_by_text("撤回安排", exact=True).click()
            self.assertTrue(page.get_by_text("撤回本版安排", exact=True).is_disabled())
            self.assertTrue(page.get_by_text("仅撤回第3镜读法", exact=True).is_enabled())
            page.get_by_label("选择整章配音范围").select_option("1-3")
            page.get_by_text("撤回安排", exact=True).click()
            self.assertTrue(page.get_by_text("仅撤回第1–3镜读法", exact=True).is_hidden())
            browser.close()

    def test_motion_jump_matches_script_across_cut(self):
        state = make_state()
        state["last"] = "k_idea"
        state["projects"][1]["plan"] = [
            dict(label=line, chapter=1, scene="commute", sceneVersion="a"*64,
                 start=0, end=3, id=f"idea{i}", mute=True)
            for i, line in enumerate(["他接过去了", "到站台赶上了车", "坐到窗边"])
        ]
        project=state["projects"][1]
        project.update(revision='a'*10,shotPlayback=dict(revision='a'*10,film=0,starts=[0,90,180],end=270))
        requests=[]
        def route(r):
            if r.request.url.endswith('/shot-review'):
                requests.append(r.request.post_data_json)
                if requests[-1].get('shot')==1:
                    return r.fulfill(json=dict(rows=[dict(shot=1,frame=4,hypothesis='A door handle.'),
                                                     dict(shot=1,frame=45,hypothesis='A key.')]))
                return r.fulfill(json=dict(rows=[] if not requests[-1]['analyse'] else [
                    dict(shot=1,frame=45,hypothesis='A person with a ticket.'),
                    dict(shot=2,frame=135,hypothesis='No train is visible.'),
                    dict(shot=3,frame=225,hypothesis='<img src=x>')]))
            name = r.request.url.rsplit("/", 1)[-1]
            if name == "studio.html":
                return r.fulfill(content_type="text/html; charset=utf-8", body=STUDIO_HTML)
            if name == "director-ui.js":
                return r.fulfill(content_type="application/javascript", body=DIR_JS)
            if name.startswith("commute-"):
                return r.fulfill(content_type="application/javascript", body=(BASE / "commute-scene.js").read_text("utf-8"))
            r.fulfill(json=state)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
            page = browser.new_page()
            page.route("http://127.0.0.1:18996/**", route)
            page.goto("http://127.0.0.1:18996/studio.html")
            page.click("#continueCard")
            page.click("#tabBrief")
            self.assertEqual(requests,[])
            page.get_by_label("第2镜配音读法",exact=True).click()
            note=page.get_by_label("配音读法",exact=True)
            note.fill("放慢，稍停。")
            page.get_by_label("第1镜配音读法",exact=True).click()
            self.assertEqual(note.input_value(),"")
            page.get_by_label("第2镜配音读法",exact=True).click()
            self.assertEqual(note.input_value(),"放慢，稍停。")
            self.assertEqual(page.get_by_label("起始镜号").input_value(),"2")
            self.assertEqual(page.get_by_label("结束镜号").input_value(),"2")
            page.locator('.nl-voice-ref > summary').click()
            page.get_by_text("查看本章本机识读",exact=True).click()
            page.get_by_text("本机识读本章",exact=True).click()
            captions=page.locator('.shot-observation summary')
            self.assertEqual(captions.nth(1).inner_text(),'查看模型原文')
            self.assertIn('人物',captions.first.inner_text())
            self.assertEqual([q['analyse'] for q in requests],[False,True])
            captions.last.click()
            self.assertEqual(page.locator('.shot-observation img').count(),0)
            self.assertEqual(page.locator('.shot-observation small').last.inner_text(),'<img src=x>')
            page.get_by_text("收起本机识读",exact=True).click()
            self.assertEqual(captions.count(),0)
            sample=page.get_by_label('识读取样范围')
            sample.select_option('1')
            page.get_by_text('查看单镜本机识读',exact=True).click()
            page.get_by_text('可能误认',exact=False).wait_for(timeout=3000)
            self.assertIn('钥匙',captions.last.inner_text())
            self.assertFalse(requests[-1]['analyse'])
            sample.select_option('')
            self.assertEqual(captions.count(),0)
            self.assertEqual(page.get_by_text('可能误认',exact=False).count(),0)
            page.get_by_text("预览本章动效", exact=True).click()
            for width, shot, beat in [(1440, 3, "ride"), (390, 2, "platform"), (390, 1, "handoff")]:
                page.set_viewport_size({"width": width, "height": 844})
                page.get_by_label(f"预览第{shot}镜动效").click()
                self.assertEqual(page.locator("[data-beat]").get_attribute("data-beat"), beat)
                self.assertEqual(page.locator('.script-line[aria-current="time"] span').first.inner_text(),
                                 state["projects"][1]["plan"][shot-1]["label"])
                self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), width+1)
            browser.close()

    def test_many_versions_scroll_inside_player_column(self):
        state = make_state()
        state["last"] = "k_idea"
        state["projects"][1]["films"] = [
            {"title": f"知识长片镜头修订第{i}版", "url": f"film/test-{i}"} for i in range(1, 10)
        ]
        def route(r):
            name = r.request.url.rsplit("/", 1)[-1]
            if name == "studio.html":
                return r.fulfill(content_type="text/html; charset=utf-8", body=STUDIO_HTML)
            if name == "director-ui.js":
                return r.fulfill(content_type="application/javascript", body=DIR_JS)
            r.fulfill(json=state)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--mute-audio"])
            page = browser.new_page()
            page.route("http://127.0.0.1:18996/**", route)
            page.goto("http://127.0.0.1:18996/studio.html")
            page.click("#continueCard")
            page.click("#tabWatch")
            strip = page.locator("#filmStrip")
            for width in (1440, 900, 390):
                page.set_viewport_size({"width": width, "height": 850})
                self.assertTrue(strip.evaluate("s => s.clientWidth > 0 && s.scrollWidth > s.clientWidth"), width)
                strip.locator("button").last.scroll_into_view_if_needed()
                self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), width + 1)
                self.assertLessEqual(page.locator("#player").evaluate("v => v.getBoundingClientRect().right"), width)
            browser.close()

    def test_brief_save_refreshes_export_without_overwriting_later_drafts(self):
        from playwright.sync_api import expect
        state=make_state()
        project=state['projects'][0]
        project.update(mode='knowledge',album=False,brief='观点\n依据',dialog=[],refs=[],links=[])
        pending=[]
        def route(r):
            name=r.request.url.rsplit('/',1)[-1]
            if name=='studio.html':
                return r.fulfill(content_type='text/html; charset=utf-8',body=STUDIO_HTML)
            if name=='director-ui.js':
                return r.fulfill(content_type='application/javascript',body=DIR_JS)
            if name=='state':return r.fulfill(json=state)
            if name=='brief':
                pending.append(r)
                return
            r.fulfill(json=dict(project=project))
        with sync_playwright() as pw:
            browser=pw.chromium.launch(headless=True,args=['--mute-audio'])
            page=browser.new_page(viewport=dict(width=1440,height=900))
            page.route('http://127.0.0.1:18996/**',route)
            page.goto('http://127.0.0.1:18996/studio.html')
            page.click('#continueCard')
            page.click('#tabBrief')
            field=page.locator('#briefText')
            send=page.get_by_role('button',name='确认导出',exact=True)
            chat=page.get_by_label('与导演交流',exact=True)
            chat.fill('保留草稿')
            expect(send).to_be_enabled()
            for text,stale in [('观点',[1]),('观点\n依据',[])]:
                field.fill(text)
                page.click('#briefSave')
                for _ in range(40):
                    if pending:break
                    page.wait_for_timeout(50)
                req=pending.pop()
                self.assertEqual(req.request.post_data_json['brief'],text)
                if stale:field.fill('下一份草稿')
                project.update(brief=text,staleShots=stale)
                req.fulfill(json=project)
                if stale:
                    expect(send).to_be_disabled()
                    expect(field).to_have_value('下一份草稿')
                else:
                    expect(send).to_be_enabled()
                expect(chat).to_have_value('保留草稿')
            browser.close()

    def test_load_progress_never_claims_a_reply(self):
        state=make_state()
        status={'phase':'load','loadPercent':6}
        pending=[]
        def route(r):
            name=r.request.url.rsplit('/',1)[-1]
            if name=='studio.html':
                return r.fulfill(content_type='text/html; charset=utf-8',body=STUDIO_HTML)
            if name=='director-ui.js':
                return r.fulfill(content_type='application/javascript',body=DIR_JS)
            if name=='state':return r.fulfill(json=state)
            if '/inference/' in r.request.url:return r.fulfill(json=status)
            if name=='chat':
                pending.append(r)
                return
            r.fulfill(json=dict(project=state['projects'][0]))
        with sync_playwright() as pw:
            browser=pw.chromium.launch(headless=True,args=['--mute-audio'])
            page=browser.new_page(viewport=dict(width=1440,height=900))
            page.route('http://127.0.0.1:18996/**',route)
            page.goto('http://127.0.0.1:18996/studio.html')
            page.click('#continueCard')
            panel=page.locator('#nl-dir')
            panel.locator('.nl-ta').fill('只讨论开场')
            panel.get_by_role('button',name='发送',exact=True).click()
            for phase,value,text in [('load',6,'本机模型加载 6%'),('load',100,'正在完成模型初始化'),
                                     ('context',100,'正在准备本轮上下文'),('inference',100,'本机导演正在构思')]:
                status.update(phase=phase,loadPercent=value)
                panel.get_by_text(text,exact=False).first.wait_for(timeout=6000)
                self.assertEqual(len(pending),1)
            pending[0].fulfill(json=dict(project=state['projects'][0]))
            browser.close()

    def test_gpu_wait_uses_frozen_turn_and_respects_cancel(self):
        state=make_state()
        calls=[]
        def route(r):
            name=r.request.url.rsplit('/',1)[-1]
            if name=='studio.html':
                return r.fulfill(content_type='text/html; charset=utf-8',body=STUDIO_HTML)
            if name=='director-ui.js':
                return r.fulfill(content_type='application/javascript',body=DIR_JS)
            if name=='state':
                return r.fulfill(json=state)
            if name=='chat':
                calls.append(r.request.post_data_json)
                if len(calls)!=2:
                    return r.fulfill(status=400,json=dict(error='gpu_wait',retrySnapshot='a'*64))
            r.fulfill(json=dict(project=state['projects'][0]))
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            page=browser.new_page(viewport=dict(width=1440,height=900))
            page.route('http://127.0.0.1:18996/**',route)
            page.goto('http://127.0.0.1:18996/studio.html')
            page.click('#continueCard')
            panel=page.locator('#nl-dir')
            field=panel.locator('.nl-ta')
            for turn in ('从哪个镜头开始','试试别的表达'):
                field.fill(turn)
                panel.get_by_role('button',name='发送',exact=True).click()
                panel.get_by_text('等待显存',exact=False).first.wait_for(timeout=4000)
                if len(calls)==3:
                    panel.get_by_role('button',name='中断',exact=True).click()
                page.wait_for_timeout(11000)
            self.assertEqual(len(calls),3)
            self.assertEqual(calls[1],dict(calls[0],retrySnapshot='a'*64))
            self.assertEqual(field.input_value(),turn)
            browser.close()

    def test_observations_jump_guards_replay_and_responsive(self):
        state = make_state()
        project = state['projects'][0]
        project['shotPlayback'] = dict(revision=project['revision'],film=1,starts=[0,43],end=55)
        project['dialog'][0].update(state='apply',matchesExport=True,plan=project['plan']*2)
        errors = []
        chat_calls = []

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))

            def handle_route(route):
                url = route.request.url
                if url.endswith("/studio.html"):
                    route.fulfill(status=200, content_type="text/html; charset=utf-8", body=STUDIO_HTML)
                elif url.endswith("/director-ui.js"):
                    route.fulfill(status=200, content_type="application/javascript; charset=utf-8", body=DIR_JS)
                elif "/album/" in url and url.endswith("/album.html"):
                    route.fulfill(status=200, content_type="text/html; charset=utf-8", body=STUB_ALBUM_HTML)
                elif url.endswith("/state"):
                    route.fulfill(status=200, content_type="application/json", body=json.dumps(state))
                elif url.endswith("/import-status"):
                    route.fulfill(status=200, content_type="application/json", body=json.dumps({"active": False}))
                elif url.endswith("/pick"):
                    body = json.loads(route.request.post_data or "{}")
                    proj = next((x for x in state["projects"] if x["id"] == body.get("id")), state["projects"][0])
                    route.fulfill(status=200, content_type="application/json", body=json.dumps({"project": proj}))
                elif url.endswith("/desk/chat"):
                    chat_calls.append(json.loads(route.request.post_data or "{}"))
                    route.fulfill(status=200, content_type="application/json", body=json.dumps({"project": state["projects"][0], "message": "本机指令"}))
                else:
                    route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True}))

            page.route("http://127.0.0.1:18996/**", handle_route)
            page.goto("http://127.0.0.1:18996/studio.html", wait_until="networkidle")
            page.click("#continueCard")
            page.wait_for_selector("#nl-dir:not(.nl-hide)")
            page.wait_for_timeout(150)

            # 1. Quick action chip 「找画面变化」 exists in footage mode and fills input
            chip = page.locator("#nl-dir .nl-chip-s", has_text="找画面变化")
            tools = page.locator("#nl-dir .nl-tools summary")
            self.assertFalse(chip.is_visible())
            tools.press("Enter")
            self.assertTrue(chip.is_visible())
            page.locator("#nl-dir .nl-chip-s", has_text="找画面文字").click()
            self.assertEqual(page.input_value("#nl-dir .nl-ta"), "找画面文字")
            page.fill("#nl-dir .nl-ta","")
            tools.click()
            page.locator("#nl-dir .nl-chip-s", has_text="找人物入镜").click()
            self.assertEqual(page.input_value("#nl-dir .nl-ta"), "找人物入镜")
            page.fill("#nl-dir .nl-ta","")
            tools.click()
            chip.click()
            self.assertEqual(page.input_value("#nl-dir .nl-ta"), "找画面变化")

            # 2. Metric wording: neutral 画面变化 / 亮度变化, NEVER claims motion is 人物动作
            obs_btns = page.locator("#nl-dir .nl-log .nl-obs-btn")
            self.assertEqual(obs_btns.count(), 6)
            b0_txt = obs_btns.nth(0).inner_text()
            b1_txt = obs_btns.nth(1).inner_text()
            self.assertIn("画面变化 0.42", b0_txt)
            self.assertIn("亮度变化 0.31", b1_txt)
            self.assertNotIn("人物动作", b0_txt)
            self.assertNotIn("人物动作", b1_txt)

            # First 2 valid & enabled; last 4 invalid & disabled for exact reasons
            self.assertFalse(obs_btns.nth(0).is_disabled())
            self.assertFalse(obs_btns.nth(1).is_disabled())
            for idx, reason in [(2, "来源已变更"), (3, "已标记失效"), (4, "估算点越界"), (5, "引用已失效")]:
                self.assertTrue(obs_btns.nth(idx).is_disabled(), f"obs {idx} must be disabled")
                self.assertIn(reason, obs_btns.nth(idx).inner_text())

            # 3. Clicking valid observation jumps cleanly to album iframe with exact range & poster
            obs_btns.nth(0).click()
            page.wait_for_timeout(100)
            jumps = page.evaluate("() => document.getElementById('reviewFrame').contentWindow.__jumps")
            self.assertEqual(len(jumps), 1)
            self.assertEqual(jumps[0]["ref"]["id"], "clip-1")
            self.assertEqual(jumps[0]["ref"]["start"], 2.0)
            self.assertEqual(jumps[0]["ref"]["end"], 7.0)
            self.assertEqual(jumps[0]["ref"]["at"], 4.5)
            self.assertEqual(jumps[0]["ref"]["poster"], "album/f_obs/a1b2-0.jpg")

            # 4. studio.html dirHost.jump guard rejects invalid / out-of-bounds media refs
            page.evaluate("() => window.dirHost.jump({ id: 'clip-missing', start: 1, end: 3 })")
            page.evaluate("() => window.dirHost.jump({ id: 'clip-1', start: 2, end: 5, at: 8 })")
            page.wait_for_timeout(80)
            jumps_after_bad = page.evaluate("() => document.getElementById('reviewFrame').contentWindow.__jumps")
            self.assertEqual(len(jumps_after_bad), 1, "Invalid jumps must be blocked")

            # 5. Read-only replay shows observations as static divs (zero jump buttons, zero jumps)
            page.locator("#nl-dir .nl-rbtn", has_text="R1").click()
            page.wait_for_selector("#nl-dir.is-replay")
            self.assertEqual(page.locator("#nl-dir .nl-replay-card .nl-obs-btn").count(), 0)
            self.assertEqual(page.locator("#nl-dir .nl-replay-card .nl-obs-ro").count(), 6)
            page.locator("#nl-dir .nl-replay-card .nl-obs-ro").nth(0).click()
            page.wait_for_timeout(80)
            self.assertEqual(len(page.evaluate("() => document.getElementById('reviewFrame').contentWindow.__jumps")), 1)
            page.evaluate('() => {window.saved=window.dirHost.jump;window.dirHost.jump=r=>window.clicked=r}')
            page.locator('#nl-dir .nl-replay-card button[aria-label^="查看对应成片第2镜"]').click(timeout=3000)
            self.assertEqual(page.evaluate('window.clicked'),dict(id='v1',start=43/30))
            page.evaluate('() => {window.dirHost.jump=window.saved}')
            page.locator("#nl-dir .nl-replay-bar button", has_text="返回当前").click()

            # 6. Wide & narrow checks (1440x900, 1280x720, 390x850) + narrow click auto-collapses drawer
            for w, h in [(1440, 900), (1280, 720)]:
                page.set_viewport_size({"width": w, "height": h})
                page.wait_for_timeout(100)
                self.assertLessEqual(page.evaluate("() => document.documentElement.scrollWidth"), w + 1)
            page.set_viewport_size({"width": 390, "height": 850})
            page.wait_for_timeout(150)
            self.assertLessEqual(page.evaluate("() => document.documentElement.scrollWidth"), 391)
            self.assertTrue(page.evaluate("() => document.getElementById('nl-dir').classList.contains('nl-hide')"))
            page.click("#nl-tab")
            page.wait_for_timeout(100)
            obs_btns.nth(1).click()
            page.wait_for_timeout(100)
            self.assertTrue(page.evaluate("() => document.getElementById('nl-dir').classList.contains('nl-hide')"), "Narrow jump should collapse drawer to reveal player")
            self.assertEqual(len(page.evaluate("() => document.getElementById('reviewFrame').contentWindow.__jumps")), 2)

            # 7. Knowledge mode does NOT show 「找画面变化」; legacy non-managed project unaffected
            page.set_viewport_size({"width": 1440, "height": 900})
            page.click("#btnBack")
            page.locator("#projectList .work", has_text="观点对比项目").click()
            page.wait_for_selector("#nl-dir:not(.nl-hide)")
            self.assertFalse(page.locator("#nl-dir .nl-chip-s", has_text="找画面变化").is_visible())

            page.click("#btnBack")
            page.locator("#projectList .work", has_text="旧版非托管作品").click()
            page.wait_for_timeout(150)
            self.assertTrue(page.locator("#reviewFrame").is_visible())
            self.assertTrue(page.evaluate("() => document.getElementById('nl-dir').classList.contains('nl-hide')"))

            self.assertEqual(errors, [])
            self.assertEqual(chat_calls, [])
            browser.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
