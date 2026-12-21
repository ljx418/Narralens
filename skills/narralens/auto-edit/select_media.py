"""Build the local review desk and the allowlist consumed by material_candidates."""
import argparse, re
import json
from pathlib import Path
from screen_media import read, write, SRC, OUT, fingerprint
from range_filter import decide, _kind

def select(row, scan, manual):
    image=scan['image']
    if not scan['points'] or scan['sample']!=row['sample']:
        if manual is not None: raise ValueError('unavailable source')
        return dict(status='review', reasons=['UNAVAILABLE'],sample=None, image=image)
    if manual is not None and (not isinstance(manual,dict) or manual.get('sample')!=row['sample']):
        raise ValueError('stale decision')
    if image:
        p=scan['points'][0]
        reasons=['PAIR'] if scan['pair'] else []
        bad=_kind(p['mean'],p['std'],p['sharp'])
        if bad: reasons.append(bad)
        action=manual['action'] if manual is not None else None
        if action not in (None,'keep','exclude'): raise ValueError('invalid photo action')
        result=dict(status=action or ('review' if reasons else 'keep'),reasons=reasons or ['CLEAN'],override=action)
    else:
        result=decide(row['duration'],scan['points'],manual)
        result['duration']=row['duration']
    if manual:
        for flag in ('required','mute'):
            if flag in manual and type(manual[flag])!=bool: raise ValueError('invalid switch')
        if manual.get('required') and result['status']!='keep': raise ValueError('conflicting decision')
        if manual.get('mute') and image: raise ValueError('photo has no audio')
        if manual.get('style') and (not image or manual['style'] not in ('full','pip','push')):
            raise ValueError('invalid style')
        if manual.get('purpose') and (not image or manual['purpose'] not in ('补充细节','场景停顿','记忆定格','交代地点','收束')):
            raise ValueError('invalid purpose')
        result.update({k:manual[k] for k in ('required','mute','style','purpose') if k in manual})
    return dict(result,image=image,sample=row['sample'])

def build(actions):
    data={}
    urls={}
    for k in ('food','travel'):
        index=read(OUT/(k+'-samples.json'))
        root=Path(read(SRC/'metadata-sample.json')[k]['root']).resolve(strict=True)
        for row in read(SRC/(k+'.json')):
            ref=k+'-'+str(row['id'])
            if not re.fullmatch(r'(food|travel)-[0-9]+',ref) or ref in data: raise ValueError('invalid ref')
            p=Path(row['path']).resolve()
            if not p.is_relative_to(root): raise ValueError('outside collection')
            scan=index[ref]
            if p.parts[:3]==('/','mnt','j'):
                urls[ref]='file:///J:/'+p.as_uri().split('/mnt/j/',1)[1]
            try:
                if p.stat().st_size!=row['size'] or fingerprint(p)!=row['sample']: scan=dict(scan,points=[])
            except OSError: scan=dict(scan,points=[])
            data[ref]=select(row,scan,actions.get(ref))
        group=[v for key,v in data.items() if key.startswith(k)]
        print(k,len(group),{s:sum(x['status']==s for x in group) for s in ('keep','review','exclude')},
              'photo_keep',sum(x['image'] and x['status']=='keep' for x in group),
              'trim',sum(x.get('start',0)>0 or x.get('end')!=x.get('duration') for x in group))
    if actions.keys()-data.keys(): raise ValueError('unknown ref')
    diagnostic=OUT/'quality.json'
    findings=read(diagnostic) if diagnostic.exists() else {}
    usage={}
    for folder in sorted((OUT/'studio').glob('*/manifest.json')):
        version=folder.parent.name
        if version not in ('travel-full','travel-memory-r2','travel-walk-r2','food-table'):continue
        for i,c in enumerate(read(folder)['clips'],1):
            refs=[version.split('-')[0]+'-'+str(c['id'])]
            if c.get('photo'):refs.append(c['photo']['ref'])
            for ref in refs:usage.setdefault(ref,[]).append(f'{version} 第{i}镜')
    html=Path(__file__).with_name('screening.html').read_text()
    (OUT/'review.html').write_text(html.replace('__DATA__',json.dumps({k:dict(v,usage=usage.get(k,[]),url=urls.get(k),quality=findings.get(k,{})) for k,v in data.items()}).replace('<',r'\u003c')))
    previous=OUT/'selection.json'
    if previous.exists() and read(previous)!=data:
        import hashlib
        backup=OUT/('selection-'+hashlib.sha256(previous.read_bytes()).hexdigest()[:16]+'.json')
        if not backup.exists():write(backup,read(previous))
    write(previous,data)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--decisions',type=Path)
    parser.add_argument('--reset',action='store_true')
    args=parser.parse_args()
    previous=OUT/'selection.json'
    actions={}
    if previous.exists() and not args.reset:
        for ref,x in read(previous).items():
            if x.get('override'): actions[ref]=dict(x,action=x['override'])
    if args.decisions:
        for ref,item in read(args.decisions).items():
            if item.get('action')=='reset':
                if not previous.exists() or read(previous)[ref]['sample']!=item['sample']: raise ValueError('stale reset')
                actions.pop(ref,None)
            else: actions[ref]=item
    build(actions)
