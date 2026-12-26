"""Package local source candidates with the shared review UI. No agent or server."""
import json
from pathlib import Path
from style_cut import sha, read


def package(root, entries, pairs, links, note, leads=None):
    versions = []
    root = root.resolve()

    def url(p):
        return p.resolve(strict=True).relative_to(root).as_posix()

    for key, title, folder, movie in entries:
        edit = read(folder/'edit.json')
        topic = edit['collection']
        if not key.startswith(topic+'-'):
            raise ValueError('topic mismatch')
        shots = []
        for c in read(folder/'manifest.json')['clips']:
            shots.append(dict(ref=topic+'-'+str(c['id']), at=c['output_frame']/30,
                              base=c['base']/30, duration=c['frames']/30,
                              photo=(c.get('photo') or {}).get('purpose','')))
        versions.append(dict(id=key,collection=topic,title=title,sha=sha(movie),url=url(movie),shots=shots,lead=(leads or {}).get(key,[])))
    payload = dict(films=versions, pairs=pairs, flow=True, note=note,
                   links=[dict(title=t,url=url(p)) for t,p in links])
    template = Path(__file__).with_name('acceptance-template.html').read_text()
    with (root/'acceptance.html').open('x') as file:
        file.write(template.replace('__PACKAGE__',json.dumps(payload,ensure_ascii=False).replace('<',r'\u003c')))
