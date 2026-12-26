"""Single-operator, local candidate entry. No agent SDK, network, or Host writes."""
import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import research_pack
from bind_research import bind, digest
from style_cut import read, write, BASE, SRC

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CANDIDATES = ROOT / 'var/main-transfer/NL-029'


def prepare(source, dest):
    receipt = research_pack.build(source, dest)
    with tempfile.TemporaryDirectory() as temp:
        cmd = ['node_modules/.bin/tsx', 'tools/import-conversation-brief.ts', '--input',
               str(dest / 'narralens-brief.json'), '--mode', 'short_film', '--store', temp]
        result = json.loads(subprocess.check_output(cmd, cwd=ROOT))
        if result['state'] != 'PREPARED_ONLY':
            raise ValueError('brief needs review')
    write(dest / 'preparation.json', result)
    return dict(state='prepared', counts=receipt['counts'], warnings=receipt['warnings'])


def check(pack, binding):
    b = read(pack / 'narralens-brief.json')
    p = read(pack / 'production.json')
    research_pack.validate_brief(b)
    warnings = []
    research_pack.validate_production(p, b, warnings)
    cut, proof = bind(b, p, read(binding))
    return dict(state='checked', account=cut['account']['id'], digest=digest([b,p]),
                frames=sum(s['frames'] for s in proof), shots=len(proof), warnings=warnings)


def map_slots(pack, account, topic, numbers, dest, j, l, mute):
    brief = read(pack/'narralens-brief.json')
    prod = read(pack/'production.json')
    if prod['account']['id'] != account:
        raise ValueError('account mismatch')
    base = read(SRC/BASE[topic]/'manifest.json')['clips']
    assets = {a['id']:a for a in prod['assets']}
    slots = {}
    for shot, number in zip(prod['shots'], numbers, strict=True):
        if not 1 <= number <= len(base):
            raise ValueError('unknown slot')
        asset_id, = shot['asset_ids']
        if asset_id in slots:
            raise ValueError('select a distinct local source per shot')
        span = assets[asset_id].get('source_seconds')
        if not isinstance(span, list) or len(span) != 2:
            raise ValueError('review local [start, end] before binding')
        offset = round((span[0]-base[number-1]['start'])*30)
        slots[asset_id] = dict(slot=number, offset=offset, frames=round(shot['seconds']*30),
                               mute=False, reason=shot['picture'])
    for position in [*j, *l, *mute]:
        if not 1 <= position <= len(slots):
            raise ValueError('invalid shot number')
    for position, shot in enumerate(slots.values(), 1):
        shot['mute'] = position in mute
        if position in j or position in l:
            if (position == len(slots) or position in mute or position+1 in mute
                    or (position in j and position in l)):
                raise ValueError('conflicting audio edit')
            shot['bridge'] = 'J' if position in j else 'L'
    binding = dict(account=prod['account'], collection=topic, slots=slots,
                   reviewed_digest=digest([brief, prod]))
    bind(brief, prod, binding)
    dest.mkdir()
    write(dest/'binding.json', binding)
    return dict(state='mapped', shots=len(slots))


def review(folder, left, right):
    from direct_review import package
    entries = []
    for i, src in enumerate([left, right] if right else [left]):
        topic = read(src/'edit.json')['collection']
        entries.append((topic+'-'+str(i), '主看' if not i else '对照', src, src/'mix.mp4' if (src/'mix.mp4').exists() else src/'openfilm/export.mp4'))
    package(folder, entries, [], [], '左侧默认发声。意见请在离开前导出。')
    return dict(state='review', file=str(folder/'acceptance.html'))


def main():
    if sys.argv[1:2]==['voice']:
        import voice_review
        return voice_review.command(CANDIDATES,sys.argv[2:])
    if sys.argv[1:2]==['album']:
        from album import command
        return command(CANDIDATES,sys.argv[2:])
    if sys.argv[1:2]==['style']:
        from visual_style import command
        return command(CANDIDATES)
    if sys.argv[1:2]==['folder']:
        import time
        cmd=[sys.executable,'-B',str(HERE/'folder_cut.py'),*sys.argv[2:]]
        if sys.argv[3:4] in (['scan'],['run']):
            w=Path(sys.argv[2]).resolve(strict=True)
            if not w.is_relative_to(CANDIDATES.resolve()):
                raise ValueError('local workspace')
            log=w/(sys.argv[3]+'-'+str(time.time_ns())+'.resources')
            cmd=[sys.executable,'tools/run-resource-bounded.py','--profile','heavy',
                 '--allow-windows-paging','--observe-cache-disk-only','--cache',
                 'var/main-transfer/NL-019/cache','--log',str(log),'--',*cmd]
        sys.exit(subprocess.call(cmd,cwd=ROOT))
    parser = argparse.ArgumentParser(description=__doc__,epilog='Generic directory: direct.py folder WORK --help')
    commands = parser.add_subparsers(dest='action', required=True)
    for name, fields in [('prepare', ['source','out']), ('check', ['pack','binding']),
                         ('cut', ['pack','binding','out'])]:
        sub = commands.add_parser(name)
        for field in fields:
            sub.add_argument(field, type=Path)
    mapping = commands.add_parser('map')
    mapping.add_argument('pack',type=Path)
    mapping.add_argument('account')
    mapping.add_argument('topic',choices=sorted(BASE))
    mapping.add_argument('out',type=Path)
    mapping.add_argument('slots',type=int,nargs='+')
    for name in ('j-cut', 'l-cut', 'mute'):
        mapping.add_argument('--'+name, type=int, action='append', default=[],
                             help='output shot number, starting at 1. Repeat for additional shots.')
    art = commands.add_parser('cover')
    art.add_argument('folder',type=Path)
    art.add_argument('title')
    art.add_argument('kicker')
    art.add_argument('seconds',type=float)
    art.add_argument('--variant',default='wide')
    art.add_argument('--palette',default='cool')
    page = commands.add_parser('review')
    page.add_argument('folder',type=Path)
    page.add_argument('left',type=Path)
    page.add_argument('right',nargs='?',type=Path)
    args = parser.parse_args()
    if args.action == 'cover':
        from folder_cover import cover
        folder=args.folder.resolve(strict=True)
        if not folder.is_relative_to(CANDIDATES.resolve()):raise ValueError('local candidate only')
        return dict(file=str(cover(folder,args.title,args.kicker,args.seconds,args.variant,args.palette)))
    if args.action == 'review':
        root = args.folder.resolve(strict=True)
        if not root.is_relative_to(CANDIDATES.resolve(strict=True)):
            raise ValueError('review outside local candidate root')
        return review(root,args.left,args.right)
    if hasattr(args,'out'):
        out = args.out.resolve()
        if not out.is_relative_to(CANDIDATES.resolve(strict=True)) or out.exists():
            raise ValueError('choose a fresh candidate path inside var/main-transfer/NL-029')
        out.parent.mkdir(parents=True, exist_ok=True)
    if args.action == 'prepare':
        return prepare(args.source.resolve(strict=True), out)
    pack = args.pack.resolve(strict=True)
    if args.action == 'map':
        return map_slots(pack,args.account,args.topic,args.slots,out,args.j_cut,args.l_cut,args.mute)
    binding = args.binding.resolve(strict=True)
    report = check(pack, binding)
    if args.action == 'cut':
        log = out.with_suffix(out.suffix+'.resources')
        if log.exists():
            raise ValueError('choose a new output name and preserve prior logs')
        cmd = [sys.executable,'tools/run-resource-bounded.py','--profile','heavy',
               '--allow-windows-paging','--observe-cache-disk-only','--cache',
               'var/main-transfer/NL-019/cache','--log',str(log),'--',sys.executable,
               '-B',str(HERE/'bind_research.py'),str(pack),str(binding),str(out)]
        subprocess.run(cmd, cwd=ROOT, check=True, stdout=sys.stderr)
        report.update(state='candidate', file=str(out/'openfilm/export.mp4'))
    return report


if __name__ == '__main__':
    try:
        print(json.dumps(main(), ensure_ascii=False))
    except research_pack.PackError as error:
        sys.exit(error.code)
