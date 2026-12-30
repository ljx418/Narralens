"""Check the actual watch pane with an invalid clip and a playable silent fixture."""
import subprocess
import unittest
from playwright.sync_api import sync_playwright
from test_observation_ui import DIR_JS, STUDIO_HTML, make_state


class WatchAccessibility(unittest.TestCase):
    def test_playback_and_error_have_distinct_names(self):
        sample = subprocess.check_output([
            'ffmpeg', '-nostdin', '-loglevel', 'error', '-f', 'lavfi',
            '-i', 'color=blue:s=96x54:d=2', '-c:v', 'libvpx', '-f', 'webm', '-'])
        state = make_state()
        project = state['projects'][0]
        project.update(album=False, films=[
            dict(title=name, url=name, href=name) for name in ('bad.webm', 'good.webm')])

        def serve(route):
            path = route.request.url.split('/')[-1]
            if path == 'studio.html':
                return route.fulfill(content_type='text/html; charset=utf-8', body=STUDIO_HTML)
            if path == 'director-ui.js':
                return route.fulfill(content_type='application/javascript', body=DIR_JS)
            if path.endswith('.webm'):
                return route.fulfill(content_type='video/webm',
                                     body=sample if path == 'good.webm' else b'broken')
            if path == 'state':
                return route.fulfill(json=state)
            return route.fulfill(json={'project': project})

        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=['--mute-audio'])
            for width in (1440, 390):
                with self.subTest(width=width):
                    page = browser.new_page(viewport=dict(width=width, height=900))
                    page.set_default_timeout(4500)
                    page.route('**/*', serve)
                    page.goto('http://127.0.0.1:18996/studio.html')
                    page.click('#continueCard')
                    page.click('#tabWatch')
                    page.click('#filmStrip button:first-child')
                    page.wait_for_selector('#playerNote[role=alert]')
                    page.click('#filmStrip button:last-child')
                    page.wait_for_function('player.readyState >= 1 && !player.error')
                    self.assertTrue(page.is_hidden('#playerNote'))
                    self.assertEqual(page.get_attribute('#player', 'aria-label'), '成片播放器')
                    page.eval_on_selector('#player', 'v => v.play()')
                    page.wait_for_function('player.currentTime > 0.15')
                    page.close()
            browser.close()


if __name__ == '__main__':
    unittest.main()
