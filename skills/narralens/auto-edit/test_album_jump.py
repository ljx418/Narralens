"""album.js 区间播放（冷加载定位、段尾不跳下条、同片原地 seek、防过期回调、短代理未覆盖保留源时刻并按需请求）脱敏实测。

使用 ffmpeg lavfi 合成纯色静音 MP4 到临时目录，零真实素材、零 var/、零模型、零提交。
运行：python3 -B skills/narralens/auto-edit/test_album_jump.py
"""
import functools
import http.server
import json
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parent
ALBUM_HTML = (BASE / "album.html").read_text("utf-8")
ALBUM_JS = (BASE / "album.js").read_text("utf-8")


def _synth_mp4(dest: Path, seconds: int, color: str):
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "lavfi", "-i", f"color=c={color}:s=320x180:r=15:d={seconds}",
        "-f", "lavfi", "-i", f"anullsrc=r=44100:cl=mono",
        "-t", str(seconds),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        "-c:a", "aac", "-b:a", "64k",
        str(dest),
    ]
    subprocess.run(cmd, check=True)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_GET(self):
        rel = self.path.split("?")[0].lstrip("/")
        if rel == "notes" or rel.endswith("/notes"):
            payload = json.dumps({"doc": None, "files": []}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        if rel.endswith(".mp4"):
            fp = Path(self.directory) / rel
            if not fp.is_file():
                self.send_error(404)
                return
            data = fp.read_bytes()
            total = len(data)
            rng = self.headers.get("Range")
            if rng and rng.startswith("bytes="):
                s, e = rng[6:].split("-", 1)
                start = int(s) if s else 0
                end = int(e) if e else total - 1
                end = min(end, total - 1)
                chunk = data[start : end + 1]
                self.send_response(206)
                self.send_header("Content-Type", "video/mp4")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
                self.send_header("Content-Length", str(len(chunk)))
                self.end_headers()
                self.wfile.write(chunk)
                return
            self.send_response(200)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(total))
            self.end_headers()
            self.wfile.write(data)
            return
        super().do_GET()

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length:
            self.rfile.read(length)
        payload = json.dumps({"ok": True}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


class AlbumJumpTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.root = Path(cls._tmp.name)
        _synth_mp4(cls.root / "c1.mp4", 6, "0x1f3d2f")
        _synth_mp4(cls.root / "c2.mp4", 7, "0x36544a")
        _synth_mp4(cls.root / "c3-short0.mp4", 3, "0x6a4e2f")
        _synth_mp4(cls.root / "c3-short16.mp4", 6, "0x2b4a5e")

        album_data = {
            "account": "local_test",
            "session": "sess_jump_test",
            "context": "脱敏区间回跳样例",
            "progressive": True,
            "route": {"default": {"focus": "主线", "pace": "平缓"}},
            "media": [
                {"id": "c1", "photo": False, "first": 0, "last": 180, "url": "c1.mp4", "poster": "", "group": 0, "state": "ready", "previewSound": True, "sound": False},
                {"id": "c2", "photo": False, "first": 0, "last": 210, "url": "c2.mp4", "poster": "", "group": 0, "state": "ready", "previewSound": True, "sound": False},
                {"id": "c3", "photo": False, "first": 0, "last": 900, "url": "c3-short0.mp4", "poster": "", "group": 0, "state": "short", "offset": 0, "previewSound": True, "sound": False},
            ],
        }
        (cls.root / "data.js").write_text("const album = " + json.dumps(album_data, ensure_ascii=False) + ";\n", encoding="utf-8")
        (cls.root / "album.html").write_text(ALBUM_HTML, encoding="utf-8")
        (cls.root / "album.js").write_text(ALBUM_JS, encoding="utf-8")
        (cls.root / "host.html").write_text(
            """<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0"><iframe id="f" src="album.html" style="width:100vw;height:100vh;border:0;display:block"></iframe>
<script>
window.__queueCalls = [];
window.studioQueueAction = (op, item, at) => {
  window.__queueCalls.push({ op, item, at });
  return Promise.resolve(null);
};
const f = document.getElementById('f');
f.addEventListener('DOMContentLoaded', () => {});
Object.defineProperty(f.contentWindow, 'studio', { value: true, configurable: true });
</script></body></html>""",
            encoding="utf-8",
        )

        handler = functools.partial(QuietHandler, directory=str(cls.root))
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls._tmp.cleanup()

    def test_interval_playback_guards_and_short_proxy_coverage(self):
        errors = []
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            ctx = browser.new_context(viewport={"width": 900, "height": 640})
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            # Expose window.studio=true before album.js executes
            page.add_init_script("""
              window.studio = true;
              window.__queueCalls = [];
              if (window.parent === window) {
                window.studioQueueAction = (op, item, at) => {
                  window.__queueCalls.push({ op, item, at });
                  return Promise.resolve(null);
                };
              }
            """)
            # Route studioQueueAction through window.parent mock using self-hosted iframe
            page.goto(f"http://127.0.0.1:{self.port}/host.html", wait_until="networkidle")
            frame = page.frame(url=f"http://127.0.0.1:{self.port}/album.html")
            self.assertIsNotNone(frame)
            frame.wait_for_function("() => typeof window.directorJump === 'function'")
            frame.evaluate("""() => {
              const v = document.getElementById('clip');
              v.muted = true;
              window.__loadStarts = 0;
              v.addEventListener('loadstart', () => { window.__loadStarts++; });
            }""")

            # 1. Cold load jump to c2 [4.0, 5.1] -> seeks to ~4.0 (NOT 0.0) and pauses around 5.1
            frame.evaluate("() => window.directorJump({ id: 'c2', start: 4.0, end: 5.1 })")
            frame.wait_for_function("() => document.getElementById('clip').readyState >= 1 && document.getElementById('clip').currentTime >= 3.7", timeout=6000)
            frame.wait_for_function("() => document.getElementById('clip').paused && document.getElementById('clip').currentTime >= 4.9", timeout=6000)
            s1 = frame.evaluate("() => ({ id: window.directorAnchor().id, at: window.directorAnchor().at, t: document.getElementById('clip').currentTime, paused: document.getElementById('clip').paused })")
            self.assertEqual(s1["id"], "c2")
            self.assertTrue(s1["paused"])
            self.assertGreaterEqual(s1["t"], 4.9)
            self.assertLessEqual(s1["t"], 5.6)

            # 2. Same-clip in-place jump on c2 [1.2, 2.1] -> ZERO loadstart reloads!
            loads_before = frame.evaluate("() => window.__loadStarts")
            frame.evaluate("() => window.directorJump({ id: 'c2', start: 1.2, end: 2.1 })")
            frame.wait_for_function("() => document.getElementById('clip').paused && document.getElementById('clip').currentTime >= 1.9 && document.getElementById('clip').currentTime <= 2.6", timeout=6000)
            loads_after = frame.evaluate("() => window.__loadStarts")
            self.assertEqual(loads_after, loads_before, "Same-clip jump must seek in place without reloading v.src")

            # 3. End-of-clip bounded jump on c1 [5.1, 6.0] (full duration=6.0s) -> MUST stop on c1, NOT advance to c2!
            frame.evaluate("() => window.directorJump({ id: 'c1', start: 5.1, end: 6.0 })")
            frame.wait_for_function("() => window.directorAnchor().id === 'c1' && document.getElementById('clip').readyState >= 1 && document.getElementById('clip').currentTime >= 4.9", timeout=6000)
            frame.wait_for_function("() => document.getElementById('clip').paused", timeout=6000)
            page.wait_for_timeout(350)
            s3 = frame.evaluate("() => ({ id: window.directorAnchor().id, t: document.getElementById('clip').currentTime, paused: document.getElementById('clip').paused })")
            self.assertEqual(s3["id"], "c1", "Bounded jump reaching clip end must NOT advance to next clip")
            self.assertTrue(s3["paused"])

            # 4. Rapid double jump (c1 then immediately c2) -> stale c1 callback must NOT override c2!
            frame.evaluate("""() => {
              window.directorJump({ id: 'c1', start: 1.0, end: 2.0 });
              window.directorJump({ id: 'c2', start: 3.4, end: 4.2 });
            }""")
            frame.wait_for_function("() => window.directorAnchor().id === 'c2' && document.getElementById('clip').paused && document.getElementById('clip').currentTime >= 3.9", timeout=6000)
            s4 = frame.evaluate("() => ({ id: window.directorAnchor().id, t: document.getElementById('clip').currentTime })")
            self.assertEqual(s4["id"], "c2")
            self.assertGreaterEqual(s4["t"], 3.9)
            self.assertLessEqual(s4["t"], 4.8)

            # 5. Short proxy does NOT cover target: c3 short covers 0..3s, jump to [18.0, 19.0]
            frame.evaluate("() => window.directorJump({ id: 'c3', start: 18.0, end: 19.0 })")
            frame.wait_for_function("() => window.parent.__queueCalls.some(c => c.op === 'preview' && c.item === 'c3' && Math.abs(c.at - 18.0) < 0.05)", timeout=6000)
            s5_wait = frame.evaluate("() => ({ id: window.directorAnchor().id, at: window.directorAnchor().at, paused: document.getElementById('clip').paused })")
            self.assertEqual(s5_wait["id"], "c3")
            self.assertAlmostEqual(s5_wait["at"], 18.0, delta=0.1)
            self.assertTrue(s5_wait["paused"])

            # Deliver covering short proxy (offset=16.0, dur=6.0 -> covers 16..22s) via albumApplyQueue
            frame.evaluate("""() => window.albumApplyQueue({
              active: false, paused: false,
              items: [
                { id: 'c1', state: 'ready', url: 'c1.mp4', offset: 0 },
                { id: 'c2', state: 'ready', url: 'c2.mp4', offset: 0 },
                { id: 'c3', state: 'short', url: 'c3-short16.mp4', offset: 16.0 }
              ]
            })""")
            frame.wait_for_function("() => document.getElementById('clip').readyState >= 1 && document.getElementById('clip').currentTime >= 1.8", timeout=6000)
            frame.wait_for_function("() => document.getElementById('clip').paused && document.getElementById('clip').currentTime >= 2.8", timeout=6000)
            s5_done = frame.evaluate("() => ({ id: window.directorAnchor().id, at: window.directorAnchor().at, t: document.getElementById('clip').currentTime, paused: document.getElementById('clip').paused })")
            self.assertEqual(s5_done["id"], "c3")
            self.assertTrue(s5_done["paused"])
            self.assertGreaterEqual(s5_done["at"], 18.8)
            self.assertLessEqual(s5_done["at"], 19.6)

            # 6. Wide (900x640 ~1280x720 iframe) & narrow (374x750 ~390x850 iframe) layout checks
            for w, h in [(900, 640), (374, 750)]:
                page.set_viewport_size({"width": w, "height": h})
                page.wait_for_timeout(120)
                sw = frame.evaluate("() => document.documentElement.scrollWidth")
                self.assertLessEqual(sw, w + 2, f"Overflow at {w}x{h}: {sw}")

            self.assertEqual(errors, [])
            browser.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
