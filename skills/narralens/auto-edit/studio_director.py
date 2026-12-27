"""Director commands: read context, propose reversible ranges, export via folder_cut."""
import json, os, re, secrets, shutil, subprocess as sp, sys, threading, time, select
from pathlib import Path
import folder_cut as fc
from studio_sources import relative, plain, EXPORT
from studio_sources import roots

HERE=Path(__file__).resolve().parent
PROCESS=None
ACTIVE={}
MODEL=threading.Lock()


def cancel(key):
    job=ACTIVE.get(key)
    if job:
        if job is PROCESS:job.terminate()
        else:
            import signal
            os.killpg(job.pid,signal.SIGTERM)
    return {'message':'已请求中断' if job else '没有在运行的任务'}


def ask(data,text,scope):
    global PROCESS
    with MODEL:
        key=data['id']
        if not PROCESS or PROCESS.poll() is not None:
            PROCESS=sp.Popen(['node','agent.mjs'],cwd=HERE/'director',stdin=sp.PIPE,stdout=sp.PIPE,
                             stderr=sp.DEVNULL)
        agent=PROCESS
        ACTIVE[key]=agent
        try:
            req=dict(text=text[:800],scope=scope[:12],idea=data['mode']=='knowledge',
                     brief=data['brief'][:500],history=[[v['user'][:120],v['answer'][:160]] for v in data.get('dialog',[])[-3:]])
            agent.stdin.write((json.dumps(req,ensure_ascii=False)+'\n').encode())
            agent.stdin.flush()
            if not select.select([agent.stdout],[],[],150)[0]:
                agent.kill()
                raise ValueError('timeout')
            result=json.loads(agent.stdout.readline())
            fc.require(result.get('answer'),'no response')
            return result
        finally:
            ACTIVE.pop(key,None)


def references(p,d):
    refs=[]
    if d.get('book'):
        book=relative(p,d['book'])
        rows=fc.read(book.parent/'discovery.json')['items']
        for m in fc.read(book/'album.json')['media']:
            r=rows[m['ref']]
            refs.append(dict(id=m['id'],label=('外部 · ' if r['origin'] else '')+r['rel'],
                             start=m['first']/30,end=m['last']/30,mute=not m['sound'],
                             poster=f"album/{d['id']}/{m['poster']}"))
    for i,x in enumerate(d.get('versions',[])):
        refs.append(dict(id=f'v{i}',label=x['title'],kind='film'))
    if d['mode']=='knowledge':
        for i,shot in enumerate(d.get('plan',[])):
            refs.append(dict(id=shot['id'],label=f"第{i+1}节 · "+shot['label'],kind='brief'))
    if d.get('brief'):
        refs.append(dict(id='brief',label='观点 · '+d['brief'][:40],kind='brief'))
        for i,line in enumerate(d['brief'].splitlines()):
            if line.strip():refs.append(dict(id=f'b{i}',label='论据线索 · '+line[:60],kind='brief'))
    return refs


def decisions(p):
    if not (p/'notes.json').exists():return set(),set()
    notes=fc.read(p/'notes.json')['notes']
    active=[n for n in notes if not n.get('removed') and not n.get('revoked') and n.get('media')]
    return ({n['media'].split('-')[0] for n in active if n['decision']=='exclude'},
            {n['media'] for n in active if n['decision']=='silent'})


def save_plan(d,plan):
    d.setdefault('history',[]).append(d.get('plan',[]))
    d.update(plan=plan,future=[],revision=secrets.token_hex(5) if plan else '')


def change(d,action):
    src,dst=('history','future') if action=='undo' else ('future','history')
    fc.require(d.get(src),'no history')
    d.setdefault(dst,[]).append(d['plan'])
    plan=d[src].pop()
    d.update(plan=plan,revision=secrets.token_hex(5) if plan else '')
    return dict(message='已恢复分镜，旧版成片仍保留')


def chat(p,d,x):
    text=x['text'].strip().rstrip('。！')
    fc.require(len(text)<=4000,'text')
    refs=references(p,d)
    by={r['id']:r for r in refs}
    blocked,silent=decisions(p)
    media=[r for r in refs if 'start' in r and r['id'].split('-')[0] not in blocked]
    anchor=x.get('anchor') or {}
    chosen=x.get('refs') or []
    target=anchor.get('id')
    if not chosen and re.search('上一条|刚才那|前一段',text):
        target=anchor.get('previous')
        fc.require(target in by,'ambiguous')
    num=re.search('第([0-9]+)镜',text)
    if not chosen and num:
        i=int(num[1])-1
        fc.require(0<=i<len(d.get('plan',[])),'unknown shot')
        target=d['plan'][i]['id']
    if not chosen and target in by and text not in ('试剪','换序'):chosen=[dict(id=target)]
    picks=[]
    for c in chosen:
        fc.require(c['id'] in by,'stale')
        r=dict(by[c['id']])
        if 'start' in r:
            a,b=c.get('start',r['start']),c.get('end',r['end'])
            fc.require(r['start']<=a<b<=r['end'],'range')
            r.update(start=a,end=b)
        picks.append(r)
    selected=[r for r in picks if 'start' in r]
    cmd=re.fullmatch(r'(播放|暂停|下一条|上一条|回放|再?往前[五5]秒|退回[五5]秒|跳转)[。！ ]*',text.strip('@ '))
    if cmd:
        fc.require(picks,'select source')
        r=dict(picks[0])
        if cmd[1]=='下一条':
            fc.require(by[r['id']] in media,'select source')
            i=media.index(by[r['id']])
            fc.require(i+1<len(media),'last')
            r=media[i+1]
        if '秒' in text:r['start']=max(r.get('start',0),anchor.get('at',0)-5)
        return dict(message='本机播放控制',jump=r,pause=cmd[1]=='暂停')
    if text in ('撤销','我收回刚才的话','恢复'):
        return change(d,'redo' if text=='恢复' else 'undo')
    if text.startswith(('记下','记录','补充构思')):
        d['brief']=(d.get('brief','')+'\n'+text).strip()
        return dict(message='已记录到作品构思')
    op=re.search('不要用|排除|删除|去掉原声|静音|保留|开头|试剪|只用|缩短|剪短|换序|恢复原声|加到|加入|留用',text)
    answer=None
    provenance={}
    if op and d['mode']!='knowledge' and not media:raise ValueError('excluded')
    if op and media and d['mode']!='knowledge' and not re.search('不要静音|不要去掉|别|是不是|要不要|[?？]|不确定',text):
        fc.require(selected or not chosen and ('试剪' in text or '换序' in text),'select source')
        ids={r['id'] for r in selected}
        fc.require(not any(k.split('-')[0] in blocked for k in ids) or '排除' in text,'excluded')
        old=[r for r in (d.get('plan') or media[:12]) if r['id'].split('-')[0] not in blocked]
        rest=[dict(r) for r in old if r['id'] not in ids]
        if '排除' in text or '删除' in text or '不要用' in text:plan=rest
        elif '换序' in text:plan=old[::-1]
        elif '静音' in text or '原声' in text or '短' in text:
            plan=[dict(r) for r in old]
            fc.require(ids<=set(r['id'] for r in old),'shot not selected')
            for r in plan:
                if r['id'] in ids:
                    if '短' in text:r['end']=max(r['start']+.3,r['end']-1)
                    else:r['mute']='恢复原声' not in text or by[r['id']]['mute']
        elif '开头' in text:plan=selected+rest
        elif '加入' in text or '加到' in text:plan=rest+selected
        else:plan=selected or old
        fc.require(plan,'empty')
        plan=[dict(r,mute=True) if r['id'] in silent else r for r in plan]
        save_plan(d,plan)
        answer=f'本机分镜建议已更新，共 {len(plan)} 镜。点击分镜回看，确认后导出。'
    else:
        provenance=ask(d,text,[r['label'] for r in picks])
        answer=provenance.pop('answer')
        if d['mode']=='knowledge':
            lines=[re.sub(r'^[\d.、\s*-]+','',s).strip() for s in answer.splitlines() if s.strip()]
            if 2<=len(lines)<=6:
                save_plan(d,[dict(id='idea'+str(i),label=line,start=0,end=4,mute=True) for i,line in enumerate(lines)])
    d.setdefault('dialog',[]).append(dict(user=text,answer=answer,refs=chosen,anchor=anchor,engine=provenance or 'local-command'))
    return dict(message='本机模型' if provenance else '本机指令')


def export(p,d,x):
    key=d['id']
    rev=x['revision']
    fc.require(rev and rev==d['revision'] and d['plan'],'stale')
    if any(v.get('revision')==rev for v in d.get('versions',[])):
        return dict(message='此版已导出')
    fc.require(re.fullmatch('[a-f0-9]{10}',rev),'revision')
    if d['mode']=='knowledge':
        from idea_frames import draw
        w=p/('idea-'+secrets.token_hex(4))
        w.mkdir()
        imgs=w/'frames'
        imgs.mkdir()
        frames=draw(imgs,d['title'],[i['label'] for i in d['plan']])
        work=w/'work'
        work.mkdir()
        fc.write(work/'grant.json',dict(scope='local-preview',account='local_'+key,audio=False,root=str(imgs),evidence='local outline'))
        w=work
        fc.scan(w)
        rows=fc.catalog(w)[2]
        ids={r['rel']:k for k,r in rows.items()}
        shots=[dict(ref=ids[path.name],offset=0,frames=120,mute=True,chapter=1,reason='outline') for path in frames]
    else:
        w=relative(p,d['source'])
        grant=fc.read(plain(w/'grant.json'))
        fc.require(grant.get('owner')==key,'unregistered workspace')
        roots(w,grant)
        if (w/'cache').exists():plain(w/'cache')
        media={m['id']:m for m in fc.read(plain(w/'album/album.json'))['media']}
        shots=[]
        blocked,silent=decisions(p)
        for r in d['plan']:
            fc.require(r['id'] in media,'stale')
            m=media[r['id']]
            fc.require(m['ref'] not in blocked and (r['mute'] or m['sound'] and r['id'] not in silent),'excluded')
            a,b=round(r['start']*30),round(r['end']*30)
            fc.require(m['first']<=a<b<=m['last'],'outside')
            shots.append(dict(ref=m['ref'],offset=a,frames=(b-a)//3*3,mute=r['mute'],chapter=1,reason='confirmed storyboard'))
    edit=dict(collection=d['mode'],account='local_'+key,grant=fc.sha(w/'grant.json'),
              discovery=fc.sha(w/'discovery.json'),shots=shots,intent=d['brief'])
    fc.check(w,edit)
    target=w/('cut-'+secrets.token_hex(5))
    src=target.with_suffix('.json')
    fc.write(src,edit)
    cmd=[sys.executable,'tools/run-resource-bounded.py','--profile','heavy','--allow-windows-paging',
         '--observe-cache-disk-only','--cache','var/main-transfer/NL-019/cache','--log',str(target)+'.resources',
         '--',sys.executable,'-B',HERE/'studio_director.py',w,src,target]
    with target.with_suffix('.log').open('xb') as log:
        proc=sp.Popen(cmd,cwd=HERE.parents[2],stdout=log,stderr=log,start_new_session=True)
        ACTIVE[key]=proc
        try:fc.require(proc.wait()==0,'export')
        finally:ACTIVE.pop(key,None)
    movie=target/'openfilm/export.mp4'
    cover=target/'cover-wide/cover.jpg'
    folder=p.parent/EXPORT
    folder.mkdir(exist_ok=True)
    plain(folder)
    files=[]
    for origin in (movie,cover):
        dest=folder/(rev+origin.suffix)
        if dest.exists():fc.require(fc.sha(dest)==fc.sha(origin),'collision')
        else:
            with dest.open('xb') as out,origin.open('rb') as stream:shutil.copyfileobj(stream,out)
        files.append(str(dest.relative_to(p.parent)))
    d.setdefault('versions',[]).append(dict(title='试剪 '+rev,path=files[0],cover=files[1],sha=fc.sha(movie),revision=rev,
                                           source=str(target.relative_to(p))))
    return dict(message='成片和封面已保存到叙镜导出')


if __name__=='__main__':
    from folder_cover import cover
    w,src,dest=map(Path,sys.argv[1:])
    base=w.parent.parent if w.name=='work' else w.parent
    key=fc.read(base/'identity.json')['id']
    import workspace
    fc.require(workspace.resolve(Path(os.environ.get('NARRALENS_REGISTRY',fc.ROOT/'NL-029/studio')),key)==base
               and src.parent==dest.parent==w and src==dest.with_suffix('.json'),'scope')
    grant=fc.read(plain(w/'grant.json'))
    if w.name=='work':
        fc.require(plain(Path(grant['root']))==w.parent/'frames','scope')
    else:
        fc.require(grant.get('owner')==key,'scope')
        roots(w,grant)
    fc.run(w,fc.read(src),dest)
    doc=fc.read(base/'project.json')
    cover(dest,doc['title'][:10],doc['mode'],0)
