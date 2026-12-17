"""Seek the compiled OpenFilm scenes at the actual reveal boundaries. No Host or export."""
from pathlib import Path
import hashlib, json, sys
import io
from PIL import Image, ImageChops

def pixels(data):
    return Image.open(io.BytesIO(data)).convert("RGB")
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
source = root / 'source'
board = json.loads((source/'draft-plan.json').read_text())['storyboard']
scenes = board['explainer_scenes']
assert len(scenes) == 14
report = []
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={'width':1920, 'height':1080}, device_scale_factor=1)
    page.route('**/*', lambda r: r.continue_() if r.request.url.startswith('file:') else r.abort())
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    for scene in scenes:
        index = next(i for i,s in enumerate(board['shots'],1) if s['shot_id']==scene['shot_id'])
        file = source / f'scenes/{index:03}.html'
        page.goto(file.as_uri())
        page.evaluate('window.film.ready')
        last = scene['duration_frames']-1
        points = sorted({0,last} | {min(last,max(0,step[k]+offset)) for step in scene['reveal_steps'] for offset in (-1,0)
                                    for k in ('start_frame','end_frame')})
        assert points[-1] == last
        def capture(frame):
            page.evaluate('n => window.film.frame(n/30)',frame)
            return page.screenshot()
        hashes, images = {}, {}
        for frame in points:
            data = capture(frame)
            images[frame] = pixels(data)
            hashes[frame] = hashlib.sha256(images[frame].tobytes()).hexdigest()
        if index in (30,94):
            (root / f'proof-{index}.png').write_bytes(data)
        hd = ImageChops.difference(images[points[-2]],images[last])
        hold = hd.getextrema()
        hold_pixels = sum(hd.convert('L').histogram()[1:])
        if any(m for _,m in hold): print('hold',index,hold,flush=True)
        assert not hd.getbbox(), scene['scene_id']
        deviations = {}
        for frame in reversed(points):
            diff = ImageChops.difference(pixels(capture(frame)),images[frame])
            if diff.getbbox():
                deviations[frame] = dict(rgb=diff.getextrema(),pixels=sum(diff.convert('L').histogram()[1:]))
                print(index,frame,diff.getbbox(),diff.getextrema(),flush=True)
        assert not deviations, (scene['scene_id'],deviations)
        assert len(set(hashes.values()))>=3
        report.append(dict(scene=scene['scene_id'],html_sha=hashlib.sha256(file.read_bytes()).hexdigest(),
                           frames=hashes,hold_pixels=hold_pixels,hold_delta=hold,seek_delta=deviations,distinct=len(set(hashes.values()))))
    browser.close()
    assert not errors, errors
(root/'seek-check.json').write_text(json.dumps(report,indent=2))
print(len(report),sum(len(r['frames']) for r in report),'forward and reverse boundaries')
