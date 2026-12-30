"""Seed only verified picture analysis in a fresh knowledge cut, never its grants or ranges."""
import hashlib
import json
import re
import stat

from studio_sources import plain

CUT = re.compile(r'idea-[0-9a-f]{8}/work/cut-[0-9a-f]{10}')
KEY = re.compile(r'[0-9a-f]{64}')
MISS = (OSError, ValueError, TypeError, AttributeError, KeyError, RecursionError)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load(path, limit=1024*1024):
    info = plain(path).stat()
    if not stat.S_ISREG(info.st_mode) or info.st_size > limit:
        raise ValueError('invalid picture cache')
    return path.read_bytes()


def record(cut):
    """Bind analysis receipts to the version at publication. Old versions stay cold."""
    root = cut/'proxy-index'
    try:
        calls = json.loads(load(root/'run-log.json', 8*1024*1024))['tool_calls']
        records = {}
        for call in calls:
            key = call['key']
            if not call['ok'] or not KEY.fullmatch(key):
                continue
            data = load(root/'cache'/(key+'.json'))
            identity = json.loads(data)['identity']
            if identity['tool'] in ('frame_sampler','scene_detect'):
                records[key] = [identity['source_sha256'], digest(data)]
        return records
    except MISS:
        return {}


def seed(project, previous, cut, pictures):
    source = previous.get('source')
    records = previous.get('pictureAnalysis')
    if not isinstance(source, str) or not CUT.fullmatch(source) or not isinstance(records, dict):
        return 0
    old = project/source/'proxy-index'
    new = cut/'proxy-index'
    if new.exists() or new.is_symlink():
        return 0
    count = 0
    for key, pair in records.items():
        try:
            if not KEY.fullmatch(key) or not isinstance(pair, list) or len(pair)!=2:
                continue
            picture, expected = pair
            if picture not in pictures or not KEY.fullmatch(picture):
                continue
            data = load(old/'cache'/(key+'.json'))
            if digest(data) != expected:
                continue
            entry = json.loads(data)
            tool = entry['identity']['tool']
            if entry['key'] != key or entry['identity']['source_sha256'] != picture:
                continue
            prefix = 'artifacts/src_'+picture[:32]+'/'
            if tool == 'frame_sampler':
                pattern = prefix+'frame_sampler/'+key+r'/frame_[0-9]+\.jpg'
                paths = [f['path'] for f in entry['result']['frames']]
            elif tool == 'scene_detect':
                pattern = prefix+'scene_detect/'+key+r'\.json'
                paths = [entry['result']['output']]
            else:
                continue
            artifacts = entry['artifacts']
            if not 1 <= len(paths) <= 8 or paths != [a['path'] for a in artifacts]:
                continue
            blobs = {}
            for item in artifacts:
                name = item['path']
                if not re.fullmatch(pattern,name):
                    raise ValueError('unexpected artifact')
                content = load(old/name, 8*1024*1024)
                if len(content)!=item['bytes'] or digest(content)!=item['sha256']:
                    raise ValueError('changed artifact')
                blobs[name] = content
            # Publish the cache entry last. SegmentIndex checks tool versions,
            # options, source and artifact hashes again before accepting it.
            blobs['cache/'+key+'.json'] = data
            for name, content in blobs.items():
                output = new/name
                output.parent.mkdir(parents=True,exist_ok=True)
                with (plain(output.parent)/output.name).open('xb') as f:
                    f.write(content)
            count += 1
        except MISS:
            continue
    return count


def still_proxies(project, previous, version):
    """Only same-project, authenticated still renders. Never copy a source or permission."""
    try:
        source = previous['source']
        if not CUT.fullmatch(source):
            return {}
        cut = project/source
        raw = load(cut/'manifest.json', 8*1024*1024)
        if digest(raw) != previous['manifestSha']:
            return {}
        clips = json.loads(raw)['clips']
        return {(c['posterDigest'], c['frames']): (cut, c['sha256'])
                for c in clips if c.get('still') is True and c.get('mute') is True
                and c.get('encoderVersion') == version and KEY.fullmatch(c['sha256'])}
    except MISS:
        return {}


def restore_still(index, poster, frames, output):
    try:
        cut, expected = index[(poster, frames)]
        raw = load(cut/'sources'/(expected+'.mp4'), 16*1024*1024)
        if digest(raw) != expected:
            return False
    except MISS:
        return False
    with output.open('xb') as stream:
        stream.write(raw)
    return True


def poster_renderer():
    """Identity of the loaded paper illustrator, library and chosen font files."""
    import idea_frames as art
    from PIL import __version__
    from folder_cut import sha
    return [art.PAPER_SOURCE,__version__,*[sha(art._font_file(r)) for r in ('body','title')]]


def poster_key(renderer,title,lines):
    # Paper layout and semantic palette can depend on neighbouring sentences.
    return digest(json.dumps([renderer,title,lines],ensure_ascii=False).encode())


def poster_group(project,previous,key,count):
    """Verify the entire group before returning any pixels, never reuse permissions."""
    try:
        source=previous['source']
        if not CUT.fullmatch(source) or not 2<=count<=6:return None
        first,hashes=previous['paperGroups'][key]
        if type(first) is not int or not 1<=first<=1000-count:return None
        if not isinstance(hashes,list) or len(hashes)!=count:return None
        folder=(project/source).parents[1]/'frames'
        blobs=[]
        for i,expected in enumerate(hashes,first):
            raw=load(folder/f'idea-{i:03d}.jpg',4*1024*1024)
            if digest(raw)!=expected:return None
            blobs.append(raw)
        return blobs
    except MISS:
        return None
