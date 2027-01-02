"""连续公开对话历史（默认不携带、同提供方同工程、最多3轮按序）与只读回放脱敏浏览器测试。

不调用真实模型、不启动真实后端、不读 var 或私人数据。
运行：python3 -B skills/narralens/auto-edit/test_public_history_ui.py
"""
import json
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parent
STUDIO_HTML = (BASE / "studio.html").read_text("utf-8")
DIR_JS = (BASE / "director-ui.js").read_text("utf-8")

ALLOWED_EXT_KEYS = {
    "id",
    "provider",
    "publicPrompt",
    "approvedPublic",
    "text",
    "refs",
    "anchor",
    "preview",
    "requestId",
    "publicHistoryIds",
}


def make_state():
    return {
        "last": "p_ai",
        "projects": [
            {
                "id": "p_ai",
                "title": "AI时代人为什么更累",
                "mode": "knowledge",
                "managed": True,
                "album": False,
                "audio": False,
                "brief": "核心主张：工具变快后，返工与并发反而让人更累。",
                "revision": "rev1122334",
                "pending": None,
                "staleShots": [],
                "links": [],
                "refs": [],
                "plan": [{"id": "idea0", "label": "开场：工具变快为何更累", "start": 0, "end": 4, "mute": True}],
                "films": [],
                "comments": [],
                "task": {"state": "idle", "phase": "", "message": ""},
                "dialog": [
                    {
                        "user": "给出开场反问角度",
                        "answer": "从单次改稿变快但全天更忙切入。",
                        "requestId": "req_minimax_0001",
                        "refs": [],
                        "anchor": None,
                        "engine": {"provider": "minimax", "model": "MiniMax-M2.5"},
                        "revision": "rev1122334",
                    },
                    {
                        "user": "补充一个反例思路",
                        "answer": "流程清晰的团队能准时下班。",
                        "requestId": "req_minimax_0002",
                        "refs": [],
                        "anchor": None,
                        "engine": {"provider": "minimax", "model": "MiniMax-M2.5"},
                        "revision": "rev1122334",
                    },
                    {
                        "user": "DeepSeek 独立讨论",
                        "answer": "不同提供方不应混入 MiniMax 上文。",
                        "requestId": "req_deepseek_0003",
                        "refs": [],
                        "anchor": None,
                        "engine": {"provider": "deepseek", "model": "deepseek-chat"},
                        "revision": "rev1122334",
                    },
                    {
                        "user": "采用R1为分镜",
                        "answer": "请核对分镜差异。",
                        "refs": [],
                        "anchor": None,
                        "engine": "local-command",
                        "revision": "rev1122334",
                        "state": "apply",
                    },
                    {
                        "user": "继续收束结尾边界",
                        "answer": "保留为个人观察，不做普遍断言。",
                        "requestId": "req_minimax_0005",
                        "refs": [],
                        "anchor": None,
                        "engine": {"provider": "minimax", "model": "MiniMax-M2.5"},
                        "revision": "rev1122334",
                    },
                    {
                        "user": "第四轮 MiniMax 公开追问",
                        "answer": "再压短开场到十秒以内。",
                        "requestId": "req_minimax_0006",
                        "publicHistoryIds": ["req_minimax_0001", "req_minimax_0002"],
                        "refs": [],
                        "anchor": None,
                        "engine": {"provider": "minimax", "model": "MiniMax-M2.5", "first_content_ms": 74, "wall_ms": 190, "tokens": None},
                        "revision": "rev1122334",
                    },
                ],
            },
            {
                "id": "p_other",
                "title": "另一部独立作品",
                "mode": "knowledge",
                "managed": True,
                "album": False,
                "audio": False,
                "brief": "独立构思。",
                "revision": "rev9988776",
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
        ],
    }


class PublicHistoryUiTest(unittest.TestCase):
    def test_action_from_reply_requires_choice_and_renders_before_apply(self):
        from playwright.sync_api import expect
        state=make_state()
        project=state['projects'][0]
        project['dialog']=[dict(answer='手在门把上停住',engine=dict(model='test'),visualOptions=['门把停顿','松手回桌'])]
        requests=[]
        def route(r):
            name=r.request.url.rsplit('/',1)[-1]
            if name=='studio.html':
                return r.fulfill(content_type='text/html; charset=utf-8',body=STUDIO_HTML)
            if name=='director-ui.js' or name.startswith('door-'):
                script=DIR_JS if name=='director-ui.js' else (BASE/'door-scene.js').read_text()
                return r.fulfill(content_type='application/javascript',body=script)
            if name=='state':return r.fulfill(json=state)
            if name=='chat':
                requests.append(r.request.post_data_json)
                row=dict(project['plan'][0],scene='door',sceneVersion='a'*64,artCue='门把停顿',artTurn=1)
                project['pending']=dict(plan=[row],token='test',changes=['仅画面'])
            r.fulfill(json=dict(project=project))
        with sync_playwright() as pw:
            browser=pw.chromium.launch(headless=True,args=['--mute-audio'])
            page=browser.new_page(viewport=dict(width=1440,height=900))
            page.set_default_timeout(4000)
            page.route('http://127.0.0.1:18996/**',route)
            page.goto('http://127.0.0.1:18996/studio.html')
            page.click('#continueCard')
            page.get_by_text('借用这个动作 · 只改画面').click()
            button=page.get_by_role('button',name='门把停顿',exact=True)
            button.click()
            self.assertEqual(requests,[])
            page.get_by_label('R1 选择镜头').select_option('1')
            button.click()
            page.locator('.nl-pending .scene-preview button').click()
            expect(page.locator('.nl-pending svg[data-shot-motif="interrupted-exit"]')).to_be_visible()
            self.assertEqual(len(requests),1)
            self.assertEqual(requests[0]['baseRevision'],project['revision'])
            self.assertEqual(requests[0]['provider'],'local')
            self.assertEqual(requests[0]['text'],'第1镜借用R1的门把停顿，声音不变')
            self.assertTrue(page.get_by_text('确认采用改动',exact=True).is_enabled())
            browser.close()

    def test_withdraw_keeps_later_citations_and_freezes_export(self):
        state = make_state()
        state['projects'][0]['plan'].append(dict(id='idea1',chapter=2,label='检查 AI 原稿',start=0,end=6,mute=True))
        project=state['projects'][0]
        project['brief']='原观点\n研究资料\n反例'
        project['plan'][0]['references']=['b1']
        project['plan'][1]['references']=['b2']
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=['--mute-audio'])
            page = browser.new_page()
            page.set_default_timeout(3500)
            def handle(route):
                name=route.request.url.rsplit('/',1)[-1]
                if name=='studio.html':
                    route.fulfill(content_type='text/html; charset=utf-8',body=STUDIO_HTML)
                elif name=='director-ui.js':
                    route.fulfill(content_type='application/javascript',body=DIR_JS)
                else:
                    route.fulfill(json=state if name=='state' else {})
            page.route('**/*',handle)
            page.goto('http://127.0.0.1:18997/studio.html')
            page.click('#continueCard')
            page.click('#tabBrief')
            page.click('[data-line-idx="1"]')
            page.click('.brief-impact button')
            self.assertEqual(page.input_value('#briefText'),'原观点\n\n反例')
            export=page.get_by_role('button',name='确认导出',exact=True)
            self.assertTrue(export.is_disabled())
            page.click('#briefRevert')
            self.assertTrue(export.is_enabled())
            self.assertEqual(page.input_value('#briefText'),project['brief'])
            browser.close()

    def test_search_preserves_draft_and_only_focuses_script(self):
        state = make_state()
        state['projects'][0]['plan'].append(dict(id='idea1',chapter=2,label='检查 AI 原稿',start=0,end=6,mute=True))
        plan=state['projects'][0]['plan']
        plan[0].update(chapter=1,scene='press')
        plan.append(dict(id='idea2',chapter=3,label='回到桌边',start=0,end=8,mute=True))
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=['--mute-audio'])
            page = browser.new_page()
            page.set_default_timeout(3500)
            def handle(route):
                name=route.request.url.rsplit('/',1)[-1]
                if name=='studio.html':
                    route.fulfill(content_type='text/html; charset=utf-8',body=STUDIO_HTML)
                elif name=='director-ui.js':
                    route.fulfill(content_type='application/javascript',body=DIR_JS)
                else:
                    route.fulfill(json=state if name=='state' else {})
            page.route('**/*',handle)
            page.goto('http://127.0.0.1:18997/studio.html')
            page.click('#continueCard')
            page.click('#tabBrief')
            draft=page.get_by_label('与导演交流',exact=True)
            draft.fill('这份草稿不发送')
            page.click('.chapter-strip button:last-child')
            self.assertEqual(page.input_value('#scriptReader select'),'3')
            page.get_by_role('button',name='最长静态段 · 约 0:14').click()
            self.assertEqual(page.locator('.chapter-strip [aria-current]').inner_text(),'2')
            self.assertEqual(page.evaluate('document.activeElement.dataset.scriptNumber'),'2')
            self.assertEqual(draft.input_value(),'这份草稿不发送')
            page.click('.script-search summary')
            q=page.locator('.script-search input')
            q.fill('不存在的词')
            self.assertIn('没有匹配',page.inner_text('.script-search'))
            q.fill('ai原稿')
            q.evaluate("e=>e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true}))")
            self.assertTrue(q.is_visible())
            page.set_viewport_size(dict(width=390,height=844))
            self.assertTrue(page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
            q.press('Enter')
            self.assertIn('检查 AI 原稿',page.evaluate('document.activeElement.textContent'))
            self.assertEqual(page.input_value('#scriptReader select'),'2')
            self.assertEqual(draft.input_value(),'这份草稿不发送')
            page.click('.script-search summary')
            q.press('Escape')
            self.assertTrue(page.locator('.script-search summary:focus').count())
            state["projects"][0]["task"]=dict(state="running",phase="encoding",elapsedSeconds=190)
            page.reload()
            page.click("#continueCard")
            self.assertIn("累计 3:1",page.locator(".nl-task .nl-tm").text_content())
            browser.close()

    def test_public_history_contract_replay_and_responsive_layout(self):
        state = make_state()
        state["projects"].append(dict(state["projects"][0], id="other_p_ai", dialog=[
            {"engine":{"model":"Qwen-27B"}, "answer":"已回复"},
            {"engine":{"provider":"codex","model":"other","grounding":{"fallback":True}}, "answer":"提示"}
        ]))
        state["projects"][0]["plan"][0].update(narrationImport=True, paperAccent=True)
        state["projects"][0]["dialog"][5]["plan"] = state["projects"][0]["plan"]
        state['projects'][0]['task'] = dict(state='done',revision='oldversion',message='旧版已完成')
        state['projects'][0]['shotPlayback'] = dict(revision='oldversion',film=0,starts=[0],end=120)
        chat_calls = []
        errors = []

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
                elif url.endswith("/state"):
                    route.fulfill(status=200, content_type="application/json", body=json.dumps(state))
                elif url.endswith("/import-status"):
                    route.fulfill(status=200, content_type="application/json", body=json.dumps({"active": False}))
                elif url.endswith("/pick"):
                    body = json.loads(route.request.post_data or "{}")
                    proj = next((x for x in state["projects"] if x["id"] == body.get("id")), state["projects"][0])
                    route.fulfill(status=200, content_type="application/json", body=json.dumps({"project": proj}))
                elif url.endswith("/desk/chat"):
                    body = json.loads(route.request.post_data or "{}")
                    chat_calls.append(body)
                    proj = json.loads(json.dumps(state["projects"][0]))
                    proj["dialog"].append(
                        {
                            "user": body["publicPrompt"],
                            "answer": "脱敏模拟回复",
                            "requestId": body["requestId"],
                            "publicHistoryIds": body.get("publicHistoryIds", []),
                            "refs": [],
                            "anchor": None,
                            "engine": {"provider": body["provider"], "model": "mock-m"},
                            "revision": proj["revision"],
                        }
                    )
                    route.fulfill(status=200, content_type="application/json", body=json.dumps({"project": proj, "message": "公开讨论"}))
                else:
                    route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True}))

            page.route("http://127.0.0.1:18997/**", handle_route)
            page.goto("http://127.0.0.1:18997/studio.html", wait_until="networkidle")
            for width in (390,1440):
                page.set_viewport_size({"width":width, "height":900})
                labels=page.locator(".work").evaluate_all("a=>a.map(b=>b.getAttribute('aria-label'))")
                self.assertIn("MiniMax",labels[0])
                self.assertIn("本机 27B",labels[-1])
                self.assertNotIn("Codex",labels[-1])
                self.assertNotEqual(labels[0].split('#')[-1],labels[-1].split('#')[-1])
                self.assertTrue(page.evaluate("document.documentElement.scrollWidth<=innerWidth"))
            page.click("#continueCard")
            page.wait_for_selector("#nl-dir:not(.nl-hide)")

            self.assertIn('当前修改尚未导出',page.locator('.nl-task').inner_text())
            self.assertEqual(page.locator('#scriptReader [aria-label^="回看第"]').count(),0)
            self.assertEqual(page.locator(".nl-plan .nl-mute").first.text_content(), "本机试配＋轻翻纸")
            self.assertIn("1 镜轻翻纸",page.locator(".nl-rev").inner_text())

            state['projects'][0]['task']['revision']=state['projects'][0]['revision']
            page.reload(wait_until='networkidle')
            page.click('#continueCard')
            # A receipt alone doesn't prove the exported film was registered.
            self.assertIn('当前修改尚未导出',page.locator('.nl-task').inner_text())
            state['projects'][0]['films']=[dict(url='film/p_ai/0',revision=state['projects'][0]['revision'])]
            page.reload(wait_until='networkidle')
            page.click('#continueCard')
            self.assertIn('导出完成',page.locator('.nl-task').inner_text())
            page.click('#tabBrief')

            # 1. Switch to MiniMax: history toggle is UNCHECKED by default, sending omits publicHistoryIds & extra keys
            page.locator("#nl-dir .nl-pbtn", has_text="MiniMax").click()
            hist_toggle = page.locator("#nl-dir .nl-pub-hist-toggle")
            self.assertTrue(hist_toggle.is_visible())
            self.assertFalse(hist_toggle.is_checked())

            page.fill("#nl-dir .nl-pub-ta", "默认不携带上文测试")
            page.check("#nl-dir .nl-pub-approve")
            page.locator("#nl-dir button", has_text="MiniMax（公开）").click()
            page.wait_for_timeout(120)
            self.assertEqual(len(chat_calls), 1)
            c0 = chat_calls[0]
            self.assertNotIn("publicHistoryIds", c0)
            self.assertTrue(set(c0.keys()).issubset(ALLOWED_EXT_KEYS), c0.keys())

            # 2. Check history toggle -> ONLY same-provider (MiniMax) turns listed (5 turns: R1,R2,R5,R6 + new R7; NOT R3 DeepSeek, NOT R4 local)
            hist_toggle.check()
            cbs = page.locator("#nl-dir .nl-pub-hitem-cb")
            self.assertEqual(cbs.count(), 5)
            rids = [cbs.nth(i).get_attribute("data-rid") for i in range(5)]
            self.assertEqual(rids[:4], ["req_minimax_0001", "req_minimax_0002", "req_minimax_0005", "req_minimax_0006"])
            self.assertEqual(rids[4], c0["requestId"])
            # Auto-selected latest 3 (R5, R6, R7) in chronological order; R1 & R2 unchecked & disabled due to max 3 cap
            self.assertFalse(cbs.nth(0).is_checked())
            self.assertTrue(cbs.nth(0).is_disabled())
            self.assertFalse(cbs.nth(1).is_checked())
            self.assertTrue(cbs.nth(1).is_disabled())
            self.assertTrue(cbs.nth(2).is_checked() and cbs.nth(3).is_checked() and cbs.nth(4).is_checked())

            # Uncheck R5 & R7, then check R2 & R1 -> selected chronological order MUST be [0001, 0002, 0006]
            cbs.nth(2).uncheck()
            cbs.nth(4).uncheck()
            cbs.nth(1).check()
            cbs.nth(0).check()
            page.fill("#nl-dir .nl-pub-ta", "携带三轮同提供方公开上文")
            page.check("#nl-dir .nl-pub-approve")
            page.locator("#nl-dir button", has_text="MiniMax（公开）").click()
            page.wait_for_timeout(120)
            self.assertEqual(len(chat_calls), 2)
            c1 = chat_calls[1]
            self.assertEqual(c1.get("publicHistoryIds"), ["req_minimax_0001", "req_minimax_0002", "req_minimax_0006"])
            self.assertTrue(set(c1.keys()).issubset(ALLOWED_EXT_KEYS), c1.keys())
            # After send, resets back to unchecked default
            self.assertFalse(page.locator("#nl-dir .nl-pub-hist-toggle").is_checked())

            # 3. Switching to DeepSeek lists ONLY DeepSeek turn (R3), never MiniMax turns
            page.locator("#nl-dir .nl-pbtn", has_text="DeepSeek").click()
            self.assertFalse(page.locator("#nl-dir .nl-pub-hist-toggle").is_checked())
            page.locator("#nl-dir .nl-pub-hist-toggle").check()
            ds_cbs = page.locator("#nl-dir .nl-pub-hitem-cb")
            self.assertEqual(ds_cbs.count(), 1)
            self.assertEqual(ds_cbs.nth(0).get_attribute("data-rid"), "req_deepseek_0003")

            # 4. Read-only replay shows publicHistoryIds chain (R1 -> R2), 源自 R1, filter & sends 0 requests
            calls_before_replay = len(chat_calls)
            page.locator("#nl-dir .nl-rbtn", has_text="R6").click()
            page.wait_for_selector("#nl-dir.is-replay")
            r6_txt = page.locator("#nl-dir .nl-replay-card").inner_text()
            self.assertIn("本机试配＋轻翻纸", r6_txt)
            self.assertIn("本轮延续的公开上文", r6_txt)
            self.assertIn("R1 → R2", r6_txt)
            self.assertIn("接口首段 74 ms · 整轮 190 ms", r6_txt)
            self.assertNotIn("tokens", r6_txt)
            page.locator("#nl-dir .nl-rbtn", has_text="R4").click()
            r4_txt = page.locator("#nl-dir .nl-replay-card").inner_text()
            self.assertIn("源自 R1", r4_txt)
            # Filter to public only hides local R4 in rail once exited
            page.locator("#nl-dir .nl-replay-bar button", has_text="返回当前").click()
            page.locator("#nl-dir .nl-rfilter").click()
            self.assertEqual(page.locator("#nl-dir .nl-rbtn", has_text="R4").count(), 0)
            self.assertEqual(len(chat_calls), calls_before_replay)

            # 5. Switching to another project isolates history completely (0 eligible turns)
            page.click("#btnBack")
            page.locator("#projectList .work", has_text="另一部独立作品").click()
            page.wait_for_selector("#nl-dir:not(.nl-hide)")
            page.locator("#nl-dir .nl-pbtn", has_text="MiniMax").click()
            self.assertEqual(page.locator("#nl-dir .nl-pub-hist-toggle").count(), 0)

            # 6. Wide & narrow responsive checks (1440x900, 1280x720, 390x850)
            page.click("#btnBack")
            page.get_by_role("button",name=labels[0],exact=True).click()
            page.wait_for_selector("#nl-dir:not(.nl-hide)")
            page.locator("#nl-dir .nl-pbtn", has_text="MiniMax").click()
            page.locator("#nl-dir .nl-pub-hist-toggle").check()
            for w, h in [(1440, 900), (1280, 720)]:
                page.set_viewport_size({"width": w, "height": h})
                page.wait_for_timeout(100)
                sw = page.evaluate("() => document.documentElement.scrollWidth")
                self.assertLessEqual(sw, w + 1)
            page.set_viewport_size({"width": 390, "height": 850})
            page.wait_for_timeout(150)
            self.assertTrue(page.evaluate("() => document.getElementById('nl-dir').classList.contains('nl-hide')"))
            self.assertLessEqual(page.evaluate("() => document.documentElement.scrollWidth"), 391)
            page.click("#nl-tab")
            page.wait_for_timeout(120)
            self.assertTrue(page.locator("#nl-dir .nl-pub-hist").is_visible())

            self.assertEqual(errors, [])
            browser.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
