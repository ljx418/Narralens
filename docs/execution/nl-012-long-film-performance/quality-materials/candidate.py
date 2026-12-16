"""Offline candidate only: reorder existing source windows, preserve durations/credits.
No Host calls, media encoding or edits to submitted inputs. Python 3.11+.
"""
from pathlib import Path
import argparse, copy, hashlib, json, subprocess
from collections import Counter
D = Path(__file__).resolve().parent.parent
ROOT = Path.home()/'.local/state/narralens-nl012-edit-4jR6Ka20'
CACHE = Path.home()/'.cache/narralens-nl012-v2-shots'
load = lambda path: json.loads(Path(path).read_text())
def sha(path):
    with Path(path).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()
def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n')

# Global zero-based slice positions -> reviewed source-window positions. Indices
# bind to the exact trial inputs below. The source cannot be another reuse.
REPLACE = {
    # C1. Industrial process, crossing, ordinary life and historical references.
    2:157, 4:151, 6:93, 12:170, 15:253, 19:46, 23:257,
    29:35,30:253,32:35,33:13,37:211,38:225,41:253,
    # C2. Production cycle, workshop, routing, then workers and productivity.
    44:64,47:27,53:149,57:157,59:27,60:73,63:27,
    65:170,66:257,67:143,68:151,70:157,72:253,
    76:157,77:253,82:253,84:170,87:267,91:253,92:157,
    94:106,97:35,98:143,99:151,
    # C3. People and sample calculations. Keep genuine views of participants
    # where they are more relevant than a high-resolution traffic cutaway.
    101:35,102:253,103:170,105:35,108:106,110:35,
    119:35,126:253,133:35,135:253,146:56,154:192,164:73,
    # C4. Household spending, employment, output and fiscal comparison.
    169:35,184:253,186:64,188:151,189:157,191:79,194:257,
    203:35,
    # C5. Comparison and production; cut 220 has a burned-in interview chyron.
    212:13,214:151,216:170,220:106,221:73,234:151,238:64,
    249:267,251:157,
    # C6. Use cargo / roads instead of market or DIY interview inserts.
    261:157,263:250,265:35,268:157,274:253,275:157,280:257,
    282:170,283:35,284:13,286:157,294:257,295:35,297:253,
    299:143,300:35,303:106,306:35,307:253,
}
# Same effective 480 x 270 crop, shift up 20px. No additional scaling.
REFRAME = {128,130,231,239,289}
def identity(row):
    obj=dict(version=1,paragraph=row,width=1920,height=1080,fps=30,extra_tail_frames=1,
             graphics=False,subtitles=False,audio=False)
    return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
def run(plan, target, root, cache):
    target.mkdir(exist_ok=True,parents=True)
    trial=load(D/'V2_TRIAL_CHANGE.json')
    prov=load(D/'V2_WINDOW_PROVENANCE.json')
    prereq=load(D/'V2_IMPORT_PREFLIGHT.json')
    ports=load(D/'V2_PORT_REPLACEMENTS.json')
    extra=load(D/'V2_TRIAL_TAKES.json')
    declarations=load(root/'evidence/local-review-129.json')
    assert declarations['project_id']==trial['project_id']
    decl={i['key']:i for i in declarations['declarations']}
    assert len(decl)==129
    orig=load(plan)
    src=[c for p in orig['paragraphs'] for c in p['background_slices']]
    assert len(src)==308 and len(orig['paragraphs'])==126 and orig['total_frames']==39095
    basis=copy.deepcopy(orig)
    dst=[c for p in basis['paragraphs'] for c in p['background_slices']]
    look={}
    for n,item in enumerate(prov['windows']):
        look[(item['uid'],item['sha256'],item['offset'])]=(str(item['page_index']),n,item['offset'],item['span'][1]-item['span'][0])
    for item in ports['windows']:
        key=item['source']
        old=next(i for i,v in enumerate(prov['windows']) if v['uid']==item['replaces'])
        look[(item['uid'],ports['sources'][key]['sha256'],item['offset_seconds'])]=(key,old,item['offset_seconds'],item['frames'])
    for item in extra['windows']:
        look[(item['uid'],item['source_sha256'],item['seconds'])]=(str(item['page']),None,item['seconds'],item['frames'])
    def lookup(c):
        matches=[data for (uid,sha256,offset),data in look.items()
                 if uid==c['uid'] and sha256==c['source_sha256']
                 and -1e-5<=(c['source_offset_seconds']-offset)*30<=data[-1]-c['duration_frames']+1e-5]
        assert len(matches)==1,(c['uid'],matches)
        key,n,off,frames=matches[0]
        start=(c['source_offset_seconds']-off)*30
        assert start >= -1e-5 and start+c['duration_frames']<=frames+1e-5,(c['uid'],start,frames)
        return key,n
    def tags(row):
        return sorted({lookup(c)[0] for c in row['background_slices']})
    def notices(keys):
        return [k for k in keys if k in ['7','14','Leichtern']]
    def attribution(keys,record):
        ids=' | '.join(prereq['credits'][k] for k in keys)
        first=keys[0]
        page=(prov['pages'][int(first)] if first.isdigit() else ports['sources'][first])['page']
        left,right=record['license']['label'].split(record['source']['label'])
        assert left.startswith('NL-012 local noncommercial review only.')
        return {'source':{'kind':'licensed','label':ids,'uri':page},
                'license':{'commercial_use':False,'label':left+ids+right}}
    dimensions={}
    for c in src:
        f=c['source_path'];digest=c['source_sha256']
        if digest not in dimensions:
            assert sha(f)==digest
            cmd=['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',f]
            dimensions[digest]=list(map(int,subprocess.check_output(cmd).decode().strip().split(',')))
    def height(c):
        w,h=c['crop'][2:] if c['crop'] else dimensions[c['source_sha256']]
        return min(h,w*9/16)
    used=Counter()
    changes=[]
    for i,c in enumerate(dst):
        if i in REPLACE:
            donor=src[REPLACE[i]]
            assert c['reuse'] or (i==220 and c['uid']=='AX-08')
            assert not donor['reuse'] and height(donor)>=1080 and not notices([lookup(donor)[0]])
            length=c['duration_frames'];limit=donor['duration_frames']
            assert length<=limit,(i,length,REPLACE[i],limit)
            for k in ['uid','source_key','source_path','source_path_receipt','source_sha256','sample_sha256','crop']:
                c[k]=donor[k]
            _,n=lookup(donor)
            assert n is not None
            start=(used[n]*length)%(limit-length+1)
            c.update(origin='reuse',reuse=True,reuse_uid=c['uid'],reuse_of=n,
                     reuse_identity=dict(uid=c['uid'],sha256=c['source_sha256'],path=c['source_path_receipt'],sample_sha256=c['sample_sha256']),
                     source_offset_seconds=round(donor['source_offset_seconds']+start/30,9),
                     reuse_span_in_window=[start,start+length],reuse_window_frames=limit,
                     reuse_round=used[n],reuse_counts_as_new_shot=False,pending_review=True,
                     review_note='本地已登记区间的重复补画，非新增机位。')
            if i==220:
                assert basis['paragraphs'][88]['camera_group']=='AX-08'
                basis['paragraphs'][88]['camera_group']=None
        if i in REFRAME:
            assert c['crop']==[80,68,480,270]
            c.update(crop=[80,48,480,270],pending_review=True)
        if c['reuse']: used[lookup(c)[1]]+=1
        # Preserve later offsets from the first prepared version when replacing its repeated cut.
        if i==263: used[lookup(src[253])[1]]+=1
        if src[i]!=c:
            changes.append(dict(slice=i,film_start=c['film_start_frame'],frames=c['duration_frames'],
                                before=src[i]['uid'],after=c['uid'],donor=REPLACE.get(i),crop=c['crop']))
    assert all(c['uid']!='AX-08' for c in dst)
    for a,b in zip(dst,dst[1:]):
        assert a['film_end_frame']==b['film_start_frame']
    assert all(c['film_end_frame']-c['film_start_frame']==c['duration_frames'] for c in dst)
    assert dst[0]['film_start_frame']==0 and dst[-1]['film_end_frame']==39095
    check={}; changed=[];rollup=[]
    for j,(row,new) in enumerate(zip(orig['paragraphs'],basis['paragraphs'])):
        pid=row['paragraph_id'];rec=decl[pid]
        receipt=load(cache/('alternate80' if pid in trial['changed_shots'] else '')/'backgrounds'/(pid+'.json'))
        assert identity(row)==receipt['input_digest'],pid
        assert sha(next((root/'inputs').glob('nl012-'+pid+'-*.mp4')))==rec['sha256']==receipt['sha256'],pid
        before=tags(row);after=tags(new)
        assert set(rec['source']['label'].split(' | '))=={prereq['credits'][k] for k in before},(pid,before)
        assert notices(before)==notices(after),(pid,before,after)
        credits=attribution(after,rec) if before!=after else {'source':rec['source'],'license':{k:rec['license'][k] for k in ['commercial_use','label']}}
        assert not credits['license']['commercial_use']
        assert len(credits['license']['label'])<=1024,(pid,len(credits['license']['label']))
        check[pid]=dict(old_sha256=rec['sha256'],changed=row!=new,keys=after,notice=notices(after),**credits)
        if row!=new:changed.append(pid)
        rollup.append(dict(shot=pid,start_frame=row['start_frame'],end_frame=row['end_frame'],
                        before=before,after=after,notice=notices(after),changed=row!=new))
    assert len([i for i in rollup if i['notice']])==19
    def stats(cuts):
        return {str(h):sum(c['duration_frames'] for c in cuts if height(c)<h) for h in [1080,541]}
    summary=dict(scope='Offline candidate only, not rendered, adopted, signed or licensed for publication.',
                 baseline_sha256=sha(plan),raw_sources_verified=len(dimensions),trial_inputs_verified=len(rollup),
                 exposure_frames_below_effective_height={'before':stats(src),'candidate':stats(dst)},
                 changed_shots=changed,changed_slices=changes,
                 notices=[r['shot'] for r in rollup if r['notice']],shots=rollup)
    write(target/'plan.json',basis)
    write(target/'credits.json',check)
    summary.update(candidate_sha256=sha(target/'plan.json'),credits_sha256=sha(target/'credits.json'))
    write(target/'summary.json',summary)
    print('candidate',len(changed),'shots',len(changes),'slices',summary['exposure_frames_below_effective_height'])
if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('trial_plan',type=Path)
    cli.add_argument('out',type=Path)
    cli.add_argument('--root',type=Path,default=ROOT)
    cli.add_argument('--cache',type=Path,default=CACHE)
    args=cli.parse_args()
    if not __debug__:
        raise SystemExit('Run without Python optimization to retain read-only checks.')
    run(args.trial_plan,args.out,args.root,args.cache)
