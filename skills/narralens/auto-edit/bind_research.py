"""Bind reviewed research to local, independently selected slots. No URLs or paths from HTML."""
import argparse
import hashlib
import json
from pathlib import Path
from style_cut import validate, OUT, read, build, write
from flow_check import check


def digest(obj):
    data = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(data.encode()).hexdigest()


def bind(brief, plan, local):
    from research_pack import validate_brief, validate_production
    validate_brief(brief)
    validate_production(plan, brief, [])
    account = plan['account']
    if not account['id'] or account != local['account']:
        raise ValueError('review account, character and voice')
    if digest([brief, plan]) != local['reviewed_digest']:
        raise ValueError('changed research: recheck claim, evidence, covers and shots')
    assets = {a['id']: a for a in plan['assets']}
    shots = []
    for spec in plan['shots']:
        refs = spec['asset_ids']
        if len(refs) != 1 or refs[0] not in local['slots']:
            raise ValueError('select one local replacement before cutting')
        asset = assets[refs[0]]
        if (asset.get('platform') != 'local' or asset.get('url')
                or asset.get('rights') != '本机试剪'):
            raise ValueError('external lead is not an approved local clip')
        s = local['slots'][refs[0]].copy()
        if s['frames'] != round(spec['seconds'] * 30):
            raise ValueError('duration mismatch')
        chapter = spec['chapter']
        if type(chapter) is not int or not 1 <= chapter <= len(brief['draft']['outline']):
            raise ValueError('chapter')
        s.update(research=spec['id'], chapter=chapter, materials=spec['materials'],
                 sound_intent=spec['sound'], picture_intent=spec['picture'])
        shots.append(s)
    if len({s['slot'] for s in shots}) != len(shots):
        raise ValueError('repeated slot needs manual review')
    cut = dict(collection=local['collection'], origin='本机选材 · 可撤回导演稿',
               intent=brief['intent'], account=account, chapters=brief['draft']['outline'],
               research_digest=local['reviewed_digest'], shots=shots)
    selection = read(OUT / 'selection.json')
    base, _ = validate(cut, selection)
    proof = check(cut, base, selection)
    for spec, s in zip(plan['shots'], shots):
        start = base[s['slot'] - 1]['start'] + s['offset']/30
        bounds = assets[spec['asset_ids'][0]]['source_seconds']
        if not isinstance(bounds, list) or len(bounds) != 2 or start < bounds[0]-1e-6 or start+s['frames']/30 > bounds[1]+1e-6:
            raise ValueError('outside reviewed range')
    return cut, proof


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for name in ('pack', 'binding', 'destination'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    brief_path = args.pack / 'narralens-brief.json'
    import subprocess
    import tempfile
    with tempfile.TemporaryDirectory() as store:
        result = subprocess.check_output(['node_modules/.bin/tsx', 'tools/import-conversation-brief.ts',
                                          '--input', str(brief_path), '--store', store, '--mode', 'short_film'])
        if json.loads(result)['state'] != 'PREPARED_ONLY':
            raise ValueError('brief preparation')
    cut, proof = bind(read(brief_path), read(args.pack / 'production.json'), read(args.binding))
    build(cut, args.destination)
    write(args.destination / 'constraints.json', proof)
