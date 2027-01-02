"""Isolated UI contracts. No desktop, model, microphone or real workspace."""
import unittest

from playwright.sync_api import sync_playwright, expect
from test_public_history_ui import DIR_JS, STUDIO_HTML, make_state


class Journey(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True, args=['--mute-audio'])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def open(self, width=1440, **fields):
        state = make_state()
        project = state['projects'][0]
        project.update(fields)
        calls, errors = [], []

        def serve(route):
            name = route.request.url.split('/')[-1]
            if name == 'studio.html':
                return route.fulfill(content_type='text/html; charset=utf-8', body=STUDIO_HTML)
            if name == 'director-ui.js':
                return route.fulfill(content_type='application/javascript', body=DIR_JS)
            if name == 'state':
                return route.fulfill(json=state)
            if name == 'chat':
                calls.append(route.request.post_data_json)
            route.fulfill(json=dict(project=project))

        page = self.browser.new_page(viewport=dict(width=width,height=860))
        self.addCleanup(page.close)
        self.addCleanup(self.assertEqual, errors, [])
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.set_default_timeout(2500)
        page.route('**/*', serve)
        page.goto('http://127.0.0.1:18996/studio.html')
        page.click('#continueCard')
        expect(page.locator('#briefText')).to_be_visible()
        self.assertEqual(calls, [])
        return page, project, calls

    def test_first_step(self):
        for width in (390,1440):
            page, project, calls = self.open(width, plan=[], dialog=[], revision='')
            self.assertTrue(page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
            page.fill('#briefText','不同的构思')
            expect(page.locator('#startOutline')).to_be_disabled()
            page.fill('#briefText',project['brief'])
            with page.expect_request('**/chat'):
                page.click('#startOutline')
            page.wait_for_load_state('networkidle')
            self.assertIn('三段大纲',calls[0]['text'])
            self.assertEqual(calls[0].get('provider','local'),'local')
            self.assertTrue(calls[0]['preview'])

    def test_return_after_failure(self):
        page, _, _ = self.open(task=dict(state='failed'), films=[dict(url='film/p_ai/0', revision='0123456789')])
        retry = page.get_by_role('button',name='重试导出',exact=True)
        expect(retry).to_be_enabled()
        page.fill('#briefText','未保存')
        expect(retry).to_be_disabled()
        page.click('#tabWatch')
        expect(page.locator('#watchNotice')).to_contain_text('上次导出未完成')

    def test_source_repair(self):
        page, project, calls = self.open(staleShots=[1],brief='旧行\n新依据')
        page.select_option('#repairLine','2')
        with page.expect_request('**/chat'):
            page.click('#repairSource')
        page.wait_for_load_state('networkidle')
        self.assertEqual(calls[0]['baseRevision'], project['revision'])
        self.assertEqual(calls[0]['expectedSource'], '新依据')
        self.assertEqual(calls[0]['text'], '第1镜引用第2条依据')
        self.assertTrue(calls[0]['preview'])

    def test_trial_status(self):
        page, project, calls = self.open(trialPresent=False)
        page.click('.nl-voice-ref > summary')
        preview = page.get_by_role('button',name='预览本次试配',exact=True).first
        expect(preview).to_be_disabled()
        project['trialPresent'] = True
        page.get_by_role('button',name='检查试配进度').click()
        expect(preview).to_be_enabled()
        page.fill('#briefText','改稿')
        expect(preview).to_be_disabled()
        expect(page.locator('.nl-block-reason')).to_contain_text('尚未保存')
        self.assertEqual(calls, [])

    def test_existing_draft(self):
        page, _, calls = self.open(plan=[],dialog=[],revision='')
        page.fill('.nl-ta','我还在写')
        page.click('#startOutline')
        self.assertEqual(page.input_value('.nl-ta'),'我还在写')
        self.assertEqual(calls, [])

    def test_pending_and_old_version(self):
        page, _, _ = self.open(390,pending=dict(token='review',plan=[],changes=['删去一句']),
                               films=[dict(url='film/p_ai/0', revision='0123456789')])
        expect(page.get_by_text('确认采用改动',exact=True)).to_be_visible()
        page.get_by_role('button',name='收起',exact=True).first.click()
        page.click('#tabWatch')
        expect(page.locator('#watchNotice')).to_contain_text('待确认')
        page.click('#watchNotice button')
        expect(page.get_by_text('确认采用改动',exact=True)).to_be_visible()

    def test_old_export_with_done_receipt(self):
        page, _, _ = self.open(task=dict(state='done',revision='0123456789'),
                               films=[dict(url='film/p_ai/0',revision='0123456789')])
        expect(page.locator('.nl-task')).to_contain_text('当前修改尚未导出')
        page.click('#tabWatch')
        expect(page.locator('#watchNotice')).to_contain_text('与当前方案不同')
