"""Resolve an agent's editorial choices into a portable OpenFilm scene input."""
import argparse
import json
from pathlib import Path
import re

# Four beats: establish, inspect, count, reconsider. Relative time, not a project timeline.
STYLES = {
    "paper": ("灯箱来信", ["#f3e8ce","#112e33","#cd3823","#477d79"], "grain", "prints", "slide", [4,4,5,3], "纸声，轻键音"),
    "rain": ("雨夜长镜", ["#061528","#fff1c8","#ff5946","#559fbb"], "rain", "cinema", "fade", [6,3,3,4], "近雨，远车，收尾留静"),
    "press": ("套色快报", ["#ffdf42","#231837","#fa4524","#fff6d9"], "dots", "comic", "cut", [2,3,6,5], "短打击，反应前停拍"),
    "survey": ("测绘手记", ["#082c54","#efffec","#fed957","#5dbac9"], "grid", "draft", "scan", [3,4,6,3], "点测音，少量底噪"),
}
FIELDS = ("name","palette","texture","layout","transition","beats","sound")
OPTIONS = {k:{s[i] for s in STYLES.values()} for i,k in enumerate(FIELDS) if k in ("texture","layout","transition")}


def resolve(account, base, note, parent=None, **changes):
    if not re.fullmatch(r'[a-z][a-z0-9_]{0,39}',account) or not note.strip():
        raise ValueError('account and creator direction required')
    if parent is not None:
        if parent['account'] != account or base or parent['version'] != 1:
            raise ValueError('choose one same-account parent or a base')
        base = parent['base']
    settings = dict(zip(FIELDS, STYLES[base]))
    if parent:
        settings.update(parent['settings'])
    edits = {k:v for k,v in changes.items() if v is not None}
    settings.update(edits)
    if set(settings)!=set(FIELDS) or any(settings[k] not in opts for k,opts in OPTIONS.items()):
        raise ValueError('unsupported style dimension')
    colors = settings['palette']
    if len(colors)!=4 or not all(re.fullmatch('#[a-fA-F0-9]{6}',s) for s in colors):
        raise ValueError('four hex colors required')
    beats = settings['beats']
    if len(beats)!=4 or not all(type(v) is int and 1<=v<=60 for v in beats):
        raise ValueError('four positive integer beats required')
    if not all(isinstance(settings[k],str) and settings[k].strip() for k in ('name','sound')):
        raise ValueError('empty style name or sound direction')
    return dict(version=1,account=account,base=base,scope='candidate',settings=settings,
                history=(parent['history'] if parent else [])+[dict(note=note,edits=edits)])


# Scope is an ordered prefix of account / series / work / chapter / shot.
# A revision contains art direction only. Source grants stay in folder_cut.
DIRECTIONS = ('story','light','illustration','camera','chart','motion','type',
              'humor','character','title','cover')
LEVELS = ('personal','account','series','work','chapter','shot')


def revision(account, base, note, parent=None, scope='work', path=None,
             origin='default', confirmed=False, **changes):
    if scope not in LEVELS or origin not in ('creator','inference','default','simulation','constraint'):
        raise ValueError('invalid scope or provenance')
    if scope in LEVELS[:3] and (origin!='creator' or confirmed is not True):
        raise ValueError('persistent choices need explicit creator confirmation')
    # Legacy unscoped proofs remain temporary candidates.
    legacy = scope=='work' and path is None and not (parent or {}).get('path')
    if legacy and parent and parent.get('scope')!='candidate':
        raise ValueError('explicit work path required for inheritance')
    ids = (path or '').split('/') if path else []
    if (not legacy and len(ids)!=max(0,LEVELS.index(scope)-1)) or any(
            not re.fullmatch(r'[\w.-]{1,64}',x) or x in ('.','..') for x in ids):
        raise ValueError('expected series/work/chapter/shot prefix')
    locked={}
    if parent:
        old=parent.get('path',[])
        if parent.get('scope')=='candidate' and scope in LEVELS[:3]:
            raise ValueError('start a fresh confirmed profile')
        if ids[:len(old)]!=old or (parent.get('scope') in LEVELS and
                LEVELS.index(scope)<LEVELS.index(parent['scope'])):
            raise ValueError('scope mismatch')
        locked=parent.get('locked',{})
    supplied={k:v for k,v in changes.items() if v is not None}
    if any(k in supplied and supplied[k]!=v for k,v in locked.items()):
        raise ValueError('protected direction')
    notes={k:changes.pop(k) for k in DIRECTIONS if changes.get(k) is not None}
    if not all(isinstance(v,str) and v.strip() for v in notes.values()):
        raise ValueError('empty direction')
    result=resolve(account,base,note,parent,**changes)
    if legacy:
        scope='candidate'
    result.update(scope=scope,path=ids,direction={**(parent or {}).get('direction',{}),**notes},
                  locked={**locked,**(supplied if origin=='constraint' else {})})
    result['history'][-1].update(origin=origin,confirmed=confirmed,scope=scope,
                                 path=ids,direction=notes)
    return result


def command(root):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('account')
    p.add_argument('out',type=Path)
    src=p.add_mutually_exclusive_group(required=True)
    src.add_argument('--base',choices=STYLES)
    src.add_argument('--parent',type=Path)
    p.add_argument('--note',required=True)
    p.add_argument('--scope',choices=LEVELS,default='work')
    p.add_argument('--path',help='series/work/chapter/shot, up to selected scope')
    p.add_argument('--origin',default='default')
    p.add_argument('--confirmed',action='store_true')
    for key in DIRECTIONS:
        p.add_argument('--'+key)
    p.add_argument('--proof',action='store_true',help='bundle a local red umbrella composition')
    p.add_argument('--name')
    p.add_argument('--sound')
    p.add_argument('--beats',type=int,nargs=4)
    p.add_argument('--palette',nargs=4)
    for key,opts in OPTIONS.items():
        p.add_argument('--'+key,choices=sorted(opts))
    import sys
    args=vars(p.parse_args(sys.argv[2:]))
    proof=args.pop('proof')
    out=args.pop('out').resolve()
    parent=args.pop('parent')
    root=root.resolve(strict=True)
    for path in [out]+([parent.resolve(strict=True)] if parent else []):
        if not path.is_relative_to(root) or path.suffix!='.json':
            raise ValueError('candidate JSON only')
    raw=parent.read_bytes() if parent else None
    result=revision(**args,parent=json.loads(raw) if parent else None)
    if parent:
        import hashlib
        result['parent']={'file':str(parent.resolve().relative_to(root)),
                          'sha256':hashlib.sha256(raw).hexdigest()}
    out.parent.mkdir(exist_ok=True,parents=True)
    target=out.with_suffix('.scene')
    if proof and (target.exists() or target.is_symlink()):
        raise ValueError('choose a fresh scene path')
    with out.open('x',encoding='utf-8') as f:
        json.dump(result,f,ensure_ascii=False,indent=2)
    if proof:
        import shutil
        target.mkdir()
        for js in ('style-scene.js','style-umbrella.js'):
            shutil.copyfile(Path(__file__).with_name(js),target/js)
        (target/'spec.js').write_text('const spec='+json.dumps(result['settings']).replace('<',r'\u003c'),encoding='utf-8')
        (target/'index.html').write_text(
            '<!doctype html><meta charset=utf-8><style>body{margin:0}canvas{display:block}</style>'
            '<canvas width=1280 height=720></canvas><script src="spec.js"></script>'
            '<script src="style-scene.js"></script><script src="style-umbrella.js"></script>',encoding='utf-8')
    return dict(file=str(out),settings=result['settings'],scene=str(target/'index.html') if proof else None)
