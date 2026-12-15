"""Reconstruct the local review evidence index. Never change registration facts."""
import hashlib
import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parent
formal = root.parent / 'nl-005-full-film-continuation/formal'


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def check(condition, field):
    if not condition:
        raise ValueError(field)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def index(rows):
    frozen = load(root / 'V2_RESEARCH_INTAKE_CHECK.json')
    stripped = [{k:v for k,v in row.items() if k != 'path'} for row in rows]
    check(digest(json.dumps(stripped, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode())
          == frozen['declaration_digest'], 'declarations changed')
    source = load(root / 'V2_PORT_REPLACEMENTS.json')
    pages = load(root / 'V2_SOURCE_PAGES.json')['pages']
    credits = load(root / 'V2_IMPORT_PREFLIGHT.json')
    shots = source['proof']['source_keys_by_shot']
    files = {key: (sha,size) for key,sha,size,_ in source['proof']['videos']}
    audio, origins = {}, {}
    for row in rows:
        key = row['key']
        path = Path(row['path'])
        check(digest(path.read_bytes()) == row['sha256'], key)
        if key.startswith('voice-'):
            receipt = formal / ('registration-'+key+'.json')
            record = load(receipt)
            original = record['response']
            check(record['http_status'] == 200 and record['key'] == key
                  and original['sha256'] == row['sha256'] and original['bytes'] == path.stat().st_size
                  and original['recording_origin'] == row['recording_origin'] == 'synthetic'
                  and original['license'] == record['request']['input']['license']
                  and original['license']['status'] == 'cleared'
                  and original['license']['commercial_use'] is False
                  and record['request']['input']['source'] == row['source'], key)
            audio[key] = dict(sha256=row['sha256'], receipt=receipt.name, receipt_sha256=digest(receipt.read_bytes()),
                              scope=original['license']['label'], frames=original['media']['duration_frames'])
            continue
        check(files[key] == (row['sha256'],path.stat().st_size), key)
        for ref in shots[key]:
            check(ref != '18', 'Cork excluded')
            page = pages[int(ref)] if ref.isdecimal() else source['sources'][ref]
            line = credits['credits'][ref]
            check(line in row['source']['label'] and page['permalink'] in line, ref)
            entry = origins.setdefault(ref, {k: page[k] for k in
                ('credit','mark','license_links','permalink','html_sha256')})
            entry.setdefault('shots', []).append(key)
            if page.get('pending_review_notice'):
                matches = [r for r in credits['usda'] if r['url'] in page['upstream_links']]
                check(len(matches) == 1, ref)
                entry['original'] = matches[0]
                entry['notice'] = '原站有公有领域标记，Commons 待核'
            if ref == 'Leichtern':
                entry['notice'] = credits['rhine_note']
    check(len(audio) == 3 and len(origins) == 26 and len(shots) == 126, 'coverage')
    flagged = sorted({key for entry in origins.values() if 'notice' in entry for key in entry['shots']})
    return dict(scope='六章本机非商业功能审片。素材裁切、静音、缩放、转帧，保留署名及相同方式共享要求。仅核对历史证据，未登记、采用或发布。',
                frozen_declarations=frozen['declaration_digest'], prior_local_audio=audio,
                source_count=len(origins), flagged_shots=flagged, sources=origins)


if __name__ == '__main__':
    print(json.dumps(index(load(Path(sys.argv[1]))['declarations']), ensure_ascii=False, indent=2))
