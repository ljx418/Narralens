"""Director commands: read context, propose reversible ranges, export via folder_cut."""
import importlib.util
import copy, hashlib, json, os, re, secrets, shutil, subprocess as sp, sys, threading, time, select
from pathlib import Path
import folder_cut as fc
from visual_methods import BY_METHOD as _DRAWINGS, STYLE_SENTENCE, browse, chapter_review
from studio_sources import relative, plain, EXPORT, absent
from studio_sources import roots

HERE=Path(__file__).resolve().parent
MAX_IDEA_SHOTS=999  # Three-digit grammar: every shot and chapter command below accepts 1-999.
PROCESS=None
ACTIVE={}
MODEL=threading.Lock()
ENCODER=threading.Lock()
_spec=importlib.util.spec_from_file_location('review_pressure',HERE.parents[2]/'tools/review_pressure.py')
review_pressure=importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(review_pressure)



CANCELLING=set()
RUNNING=set()
_RENDER_STARTS={}
EXPORTING=set()
_SHOT_PROGRESS={}
_ART_PROGRESS={}  # Ephemeral paths of the currently supervised process only.


def art_progress(path,shots):
    """Chapters report completion only after frame and digest checks."""
    from illustrated_chapter import sections
    stages=[]
    for _,items in sections(shots):
        i,first=next(items)
        if first.get('scene') in _DRAWINGS:
            stages.append(path/(first['scene']+'-'+str(i)))
    return tuple(stages)


def art_message(stages):
    if not stages:return ''
    done=0
    for stage in stages:
        if not (stage/'reuse.json').is_file():break
        done+=1
    if done==len(stages):
        return f'图解 {done}/{done} 已就绪，正在合成与核验。'
    return f'正在制作第 {done+1} 个图解段，已完成 {done}/{len(stages)}。'



def shot_message(p, active=None):
    active=active or _SHOT_PROGRESS.get(p)
    if not active:return ''
    target,total=active
    report=target/'shot-progress.json'
    try:
        if report.is_symlink() or not report.is_file() or report.stat().st_size>100:return ''
        row=fc.read(report)
        done=row.get('prepared') if isinstance(row,dict) else None
    except (OSError,ValueError):
        return ''
    if type(done) is not int or not 0<done<=total:return ''
    if done==total:
        # Each attempt owns a fresh target. Intermediate files indicate stages only.
        proxy=target/'proxy-index'
        for name,phase in (('cost.json','正在核验导出与登记版本'),
                           ('mix.mp4','正在混音与核验声画'),
                           ('ranges.json','正在核对区间与合成画面'),
                           ('manifest.json','正在核对节奏与画面索引')):
            marker=target/name
            if not marker.is_symlink() and marker.is_file():
                if name=='manifest.json' and not proxy.is_symlink():
                    if proxy.is_dir():
                        index=proxy/'segment-index.json'
                        phase=('正在核对画面区间和时间基' if not index.is_symlink() and index.is_file()
                               else '正在复用索引并分析变化镜头')
                    else:
                        pictures=target/'picture'
                        if not pictures.is_symlink() and pictures.is_dir():
                            phase='正在拆分无声画面轨并核对摘要'
                return f'{total} 个镜头已备好，{phase}。'
        return f'{total} 个镜头已备好，正在合成与核验。'
    return f'已备好 {done}/{total} 个镜头，随后合成与核验。'


def status(p):
    receipt=p/'render-status.json'
    if not receipt.exists():return dict(state='idle',message='')
    ticket=fc.read(plain(receipt))
    task={k:ticket[k] for k in ('state','phase','message') if k in ticket}
    if task['state']=='done' and re.fullmatch('[a-f0-9]{10}',str(ticket.get('revision',''))):
        task['revision']=ticket['revision']
    if task['state']=='running' and p not in RUNNING:
        with (p/'write.lock').open('a') as lock:
            import fcntl
            try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:
                # Another host may own the live export. Read progress only from
                # the registered attempt, without claiming it or changing locks.
                name=ticket.get('source')
                total=ticket.get('shotCount')
                if (task.get('phase')=='encoding' and isinstance(name,str)
                    and re.fullmatch(r'(?:idea-[a-f0-9]{8}/work|source-[a-f0-9]+)/cut-[a-f0-9]{10}',name)
                    and type(total) is int and total>0):
                    try:
                        message=shot_message(p,(relative(p,name),total))
                        if message:task['message']=message
                    except (ValueError,OSError):
                        pass
                return task
            if ticket.get('phase')=='registering' or (ticket.get('phase')=='encoding' and completed_worker(p,ticket)):
                return dict(state='interrupted',message='上次渲染已留下回执。再次确认导出将先校验原版本和授权。')
            return dict(state='interrupted',message='上次任务未完成，确认分镜后重试。')
    started=_RENDER_STARTS.get(p)
    if task['state']=='running' and started is not None:
        task['elapsedSeconds']=max(0,int(time.monotonic()-started))
    if task.get('phase')=='encoding' and task['state']=='running':
        active=_SHOT_PROGRESS.get(p)
        if active and not active[0].is_dir():
            # The supervisor can retry preflight without ever starting the renderer.
            return dict(task,phase='waiting',message='正在核对本机资源，就绪后自动开始。')
        try:message=shot_message(p) or art_message(_ART_PROGRESS.get(p,()))
        except OSError:message=''
        if message:task['message']=message
    return task


def acquire_encoder(p,key,delay=2):
    """One render per service. No speech or model lock held while waiting."""
    previous=None
    last=None
    while True:
        fc.require(key not in CANCELLING,'interrupted')
        point=review_pressure.sample()
        reason=review_pressure.decision(point,previous,review_pressure.REVIEW_RSS)
        previous=point
        if reason in ('unknown','ok'):
            if MODEL.acquire(False):
                try:
                    if ENCODER.acquire(False):return
                finally:MODEL.release()
                reason='encoding'
            else:reason='model'
        if reason!=last:
            why={'encoding':'另一条导出正在运行','model':'本机导演正在回答',
                 'pressure':'系统正频繁等待内存','paging':'系统正在频繁换页',
                 'falling':'可用内存正在快速下降','memory':'可用内存不足'}[reason]
            fc.write(p/'render-status.json',dict(state='running',phase='waiting',reason=reason,
                     message=why+'。恢复后自动继续，可取消等待。'))
            last=reason
        time.sleep(delay)


def produce(p,d,x):
    key=d['id']
    x={k:v for k,v in x.items() if k!='_prior_cover'}
    fc.require(x.get('revision') and x['revision']==d.get('revision'),'stale')
    if d['mode']=='knowledge':
        fc.require(not stale_shots(d),'evidence')
    check_imports(p,d.get('plan',[]))
    for v in d.get('versions',[]):
        if v.get('revision')==x['revision']:
            rel=EXPORT+'/'+x['revision']
            fc.require(v['path']==rel+'.mp4' and v['cover']==rel+'.jpg','collision')
            fc.require(not absent(p.parent/v['path']) and not absent(p.parent/v['cover']) and
                       fc.sha(relative(p.parent,v['path']))==v['sha'] and
                       relative(p.parent,v['cover']).is_file(),'changed movie')
            return dict(message='此版已导出')
    receipt=p/'render-status.json'
    if receipt.exists():
        ticket=fc.read(plain(receipt))
        if (ticket.get('phase')=='encoding' and ticket.get('revision')==x['revision']
                and ticket.get('state')=='running' and ticket.get('context')==publication_context(p,d)):
            proof=completed_worker(p,ticket)
            if proof:
                ticket=dict(ticket,phase='registering',hashes=proof,message='正在恢复成片和封面登记。')
                fc.write(receipt,ticket)
        if ticket.get('phase')=='registering' and ticket.get('revision')==x['revision'] and ticket.get('source'):
            return resume_publication(p,d,ticket)
        if (ticket.get('phase')=='invalidated' and ticket.get('revision')==d['revision']
                and ticket.get('context')==publication_context(p,d)):
            x=dict(x,_prior_cover=ticket.get('coverHash'))
    _RENDER_STARTS[p]=time.monotonic()
    RUNNING.add(p)
    EXPORTING.add(key)
    CANCELLING.discard(key)
    try:
        acquire_encoder(p,key)
        try:
            fc.require(key not in CANCELLING,'interrupted')
            fc.write(receipt,dict(state='running',phase='encoding',message='正在准备导出，可中断。'))
            result=export(p,d,x)
        finally:ENCODER.release()
        return result
    except Exception as exc:
        if receipt.exists() and fc.read(receipt).get('phase')=='registering':raise
        stopped=key in CANCELLING
        fc.write(receipt,dict(state='interrupted' if stopped else 'failed',
                              message='保留分镜，可重试。' if stopped else
                              '导出进程超过内存预算，已安全停止。分镜已保留，无需更新图解。' if str(exc)=='render memory limit' else
                              '本机内存不足，分镜已保留，内存释放后可重试。' if str(exc)=='memory busy' else
                              '图解版本已变，未登记成片。请发送「更新过期图解」，核对差异并确认后重新导出。' if str(exc)=='scene changed' else
                              '未登记成片，请核对来源与权限后重试。'))
        if stopped:raise ValueError('interrupted') from None
        raise
    finally:
        CANCELLING.discard(key)
        _RENDER_STARTS.pop(p,None)
        RUNNING.discard(p)
        EXPORTING.discard(key)


_TURN_LOCK=threading.Lock()


class _LocalTurn:
    def __init__(self):
        self.agent=None
        self.cancelled=False

    def cancel(self):
        self.cancelled=True
        if self.agent is not None and self.agent.poll() is None:
            self.agent.terminate()


class _NarrationTurn:
    def __init__(self,total):
        self.total=total
        self.done=0
        self.cancelled=False

    def cancel(self):
        self.cancelled=True


def prepare_voice(key,p,plan):
    import narration_local as voice
    turn=_NarrationTurn(len(plan))
    with _TURN_LOCK:
        fc.require(key not in ACTIVE,'busy')
        ACTIVE[key]=turn
    try:
        for start in range(0,len(plan),voice._LONG_BATCH):
            fc.require(not turn.cancelled,'interrupted')
            group=plan[start:start+voice._LONG_BATCH]
            try:voice.prepare_long(p,group)
            except (ValueError,OSError) as error:
                if str(error)=='draft lines':raise
                raise ValueError(f'narration {start+1}-{start+len(group)}') from error
            turn.done+=len(group)
        with _TURN_LOCK:
            fc.require(not turn.cancelled,'interrupted')
            ACTIVE.pop(key,None)
    finally:
        with _TURN_LOCK:
            if ACTIVE.get(key) is turn:ACTIVE.pop(key)


def cancel(key):
    with _TURN_LOCK:
        job=ACTIVE.get(key)
        if isinstance(job,_NarrationTurn):
            job.cancel()
            return {'message':'已请求停止配音，本批结束后释放资源。未采用的改动不会写入分镜。'}
        if isinstance(job,_LocalTurn):
            job.cancel()
            return {'message':'已请求中断本机回答'}
    if key in EXPORTING:CANCELLING.add(key)
    if job:
        if hasattr(job,"cancel"):job.cancel()
        elif job is PROCESS:job.terminate()
        else:
            import signal
            try:os.killpg(job.pid,signal.SIGTERM)
            except ProcessLookupError:pass
    return {'message':'已请求中断' if job or key in EXPORTING else '没有在运行的任务'}


def model_env():
    env=os.environ.copy()
    env.setdefault('NARRALENS_GGUF','/mnt/c/ComfyUI-aki-v2/ComfyUI/models/LLM/qwen3.8/Huihui-Qwen3.8-27B-abliterated-Q4_K.gguf')
    if Path('/dev/dxg').exists() and (HERE/'director/node_modules/@node-llama-cpp/linux-x64-cuda').is_dir():
        env.setdefault('NARRALENS_GPU','cuda')
    if env.get('NARRALENS_GPU')=='cuda':
        import site
        base=Path(site.getusersitepackages())/'nvidia'
        paths=[base/'cublas/lib',base/'cuda_runtime/lib',Path('/usr/lib/wsl/lib'),
               HERE/'director/node_modules/@node-llama-cpp/linux-x64-cuda/bins/linux-x64-cuda']
        env['LD_LIBRARY_PATH']=':'.join([str(p) for p in paths if p.is_dir()]+
                                        [x for x in env.get('LD_LIBRARY_PATH','').split(':') if x])
    return env


_LIVE_PHASES={'boot','wait','load','context','inference','repair','fallback','end','idle','release'}


def watch_model(agent):
    # Drain stderr without persisting model diagnostics or exposing arbitrary text.
    with agent.stderr as stream:
        for line in iter(lambda:stream.readline(2048),b''):
            if line.startswith(b'studio-load ') and getattr(agent,'studio_phase',None)=='load':
                raw=line[12:].rstrip()
                if raw.isdigit() and len(raw)<=3 and int(raw)<=100:
                    agent.load_percent=int(raw)
                continue
            if not line.startswith(b'studio-phase '):continue
            phase=line[13:].rstrip().decode('ascii','replace')
            if phase in _LIVE_PHASES:agent.studio_phase=phase


def model_progress(key):
    proc=ACTIVE.get(key)
    if isinstance(proc,_NarrationTurn):
        return dict(phase='narration',done=proc.done,total=proc.total,stopping=proc.cancelled)
    if isinstance(proc,_LocalTurn):
        if proc.cancelled:return {}
        if proc.agent is None:return {'phase':'boot'}
        proc=proc.agent
    if proc is None or proc is not PROCESS or proc.poll() is not None:return {}
    phase=getattr(proc,'studio_phase','boot')
    percent=getattr(proc,'load_percent',None)
    if phase=='load' and type(percent) is int and 0<=percent<=100:
        return {'phase':phase,'loadPercent':percent}
    return {'phase':phase} if phase in _LIVE_PHASES else {}


def prepare_model():
    """Start the product's read-only inference pipe. No input until an explicit question."""
    global PROCESS
    if PROCESS:
        if PROCESS.poll() is None:return False
        PROCESS.stdin.close()
        PROCESS.stdout.close()
        PROCESS=None
    env=model_env()
    model=Path(env['NARRALENS_GGUF'])
    fc.require(model.is_file(),'model unavailable')
    point=review_pressure.sample()
    size=model.stat().st_size
    if env.get('NARRALENS_GPU')=='cuda':
        # A conservative lower bound only. KV and runtime use extra device memory.
        try:
            free=sp.check_output(['nvidia-smi','--query-gpu=memory.free','--format=csv,noheader,nounits'],
                                 timeout=3,stderr=sp.DEVNULL,text=True)
            if len(free.splitlines())==1 and free.strip().isdigit():
                fc.require(int(free.strip())*1024**2>=size,'gpu busy')
        except (OSError,sp.SubprocessError):
            pass
    elif point:
        fc.require(point['available']>size,'memory busy')
    fc.require(review_pressure.decision(point,None,review_pressure.REVIEW_RSS) in ('ok','unknown'),'memory busy')
    env['NARRALENS_STAGE_EVENTS']='1'
    PROCESS=sp.Popen(['node','agent.mjs'],cwd=HERE/'director',stdin=sp.PIPE,stdout=sp.PIPE,
                     stderr=sp.PIPE,env=env)
    threading.Thread(target=watch_model,args=(PROCESS,),daemon=True).start()
    return True


def model_history(data):
    turns=data.get('dialog',[])
    if data.get('mode')=='knowledge':
        digest=evidence(data)
        turns=[v for v in turns if v.get('contextDigest')==digest and v.get('state') not in ('discard','pending')]
    return [[v['user'][:120],v['answer'][:160]] for v in turns[-3:]]


def read_model_reply(agent,timeout,nonce=None):
    """One newline-terminated response per turn. Bound the whole read, not just first byte."""
    deadline=time.monotonic()+timeout
    data=bytearray()
    empty_eof=False
    failure="no response"
    try:
        while len(data)<1024*1024:
            left=deadline-time.monotonic()
            if left<=0 or not select.select([agent.stdout],[],[],left)[0]:
                raise TimeoutError()
            chunk=os.read(agent.stdout.fileno(),65536)
            if not chunk:
                empty_eof=not data
                break
            data.extend(chunk)
            if b'\n' in chunk:
                if not data.endswith(b'\n') or data.count(b'\n')!=1:break
                result=json.loads(data)
                if (nonce and isinstance(result,dict) and set(result)=={'turnNonce','error'}
                        and result['turnNonce']==nonce):
                    if result['error']=='context_memory':failure='context memory'
                    if result['error']=='context_setup':failure='context setup'
                    break
                if (isinstance(result,dict) and 'error' not in result
                        and result.pop('turnNonce',None)==nonce
                        and isinstance(result.get('answer'),str) and result['answer'].strip()):
                    return result
                break
    except TimeoutError:
        phase=getattr(agent,'studio_phase',None)
        if agent.poll() is None:agent.kill()
        agent.wait()
        # Report only known startup phases, never raw model diagnostics.
        if phase in ('wait','load','context'):
            raise ValueError('timeout '+phase) from None
        raise ValueError('timeout') from None
    except (OSError,ValueError,RecursionError):
        pass
    # Do not allow late bytes from an incomplete response to reach a later turn.
    if empty_eof and isinstance(agent,sp.Popen):
        # Node repeats resource admission after imports. A concurrent workload
        # can claim VRAM between the Python check and the actual model load.
        try:
            code=agent.wait(timeout=1)
            if code==75:raise ValueError('gpu busy')
            if code==76:raise ValueError('memory busy')
        except sp.TimeoutExpired:
            pass
    if agent.poll() is None:agent.kill()
    agent.wait()
    raise ValueError(failure) from None


def ask(data,text,scope):
    key=data['id']
    turn=_LocalTurn()
    with _TURN_LOCK:
        fc.require(key not in ACTIVE,'busy')
        ACTIVE[key]=turn
    try:
        with MODEL:
            fc.require(not turn.cancelled,'model cancelled')
            start=time.monotonic()
            fc.require(not ENCODER.locked() or (PROCESS is not None and PROCESS.poll() is None),'busy')
            cold=prepare_model()
            agent=PROCESS
            with _TURN_LOCK:
                if turn.cancelled:
                    if cold and agent.poll() is None:
                        agent.kill()
                        agent.wait()
                    raise ValueError('model cancelled')
                turn.agent=agent
            try:
                import recipe_session
                req=dict(turnNonce=secrets.token_hex(16),
                         discussion=data['mode']=='knowledge' and (discussion_only(text) or bool(asks_for_advice(text))),
                         style=recipe_session.context(data),mode=data["mode"],text=text[:800],scope=scope[:12],idea=data['mode']=='knowledge',
                         brief=data['brief'][:500],history=model_history(data))
                try:
                    agent.stdin.write((json.dumps(req,ensure_ascii=False)+'\n').encode())
                    agent.stdin.flush()
                except BrokenPipeError:
                    raise ValueError('no response') from None
                result=read_model_reply(agent,900 if cold else 150,req['turnNonce'])
                result.update(cold=cold,wall_ms=round(1000*(time.monotonic()-start)))
            finally:
                # Complete or cancel atomically before another project can use this pipe.
                with _TURN_LOCK:
                    ACTIVE.pop(key,None)
                    cancelled=turn.cancelled
                if cancelled:
                    if agent.poll() is None:agent.kill()
                    agent.wait()
                    raise ValueError('model cancelled') from None
            return result
    finally:
        with _TURN_LOCK:
            if ACTIVE.get(key) is turn:ACTIVE.pop(key,None)


def references(p,d):
    refs=[]
    if d.get('book'):
        book=relative(p,d['book'])
        rows=fc.read(book.parent/'discovery.json')['items']
        for m in fc.read(book/'album.json')['media']:
            if m.get('last',0)<=m['first'] or m.get('state') in ('failed','offline','cancelled'):continue
            r=rows[m['ref']]
            refs.append(dict(id=m['id'],label=('外部 · ' if r['origin'] else '')+r['rel'],
                             start=m['first']/30,end=m['last']/30,mute=not (d.get('audio') is True and m['sound']),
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


_SPAN=r'\d+(?:\.\d+)?(?:至|到|-)\d+(?:\.\d+)?秒'
_SPANS=_SPAN+r'(?:[、，,和]\s*'+_SPAN+r'){0,11}'


def span_source(p,d,x):
    """追加与替换只认注册表里的引用：一条引用、一个来源，绝不解析路径。"""
    refs=x.get('refs') or [dict(id=(x.get('anchor') or {}).get('id'))]
    fc.require(isinstance(refs,list) and len(refs)==1 and isinstance(refs[0],dict) and refs[0].get('id'),'select source')
    for key in ('path','file','url','href','src','dir','folder'):
        fc.require(key not in refs[0],'stale')
    fc.require('/' not in str(refs[0]['id']) and '\\' not in str(refs[0]['id']),'stale')
    by={r['id']:r for r in references(p,d)}
    fc.require(refs[0]['id'] in by,'stale')
    row=dict(by[refs[0]['id']])
    fc.require('start' in row,'select source')
    lo,hi=refs[0].get('start',row['start']),refs[0].get('end',row['end'])
    fc.require(row['start']<=lo<hi<=row['end'],'range')
    blocked,silent=decisions(p)
    fc.require(row['id'].split('-')[0] not in blocked,'excluded')
    return row,(lo,hi),silent


def span_rows(row,window,silent,intervals,keep_mute=False):
    """文案里的秒区间变成镜头行：越界、超选区、重叠一律拒绝。"""
    fc.require(intervals,'range')
    for a,b in intervals:
        fc.require(a>=window[0] and b<=window[1] and b-a>=.3,'range')
    for i,(a,b) in enumerate(intervals):
        for c,e in intervals[i+1:]:
            fc.require(b<=c or e<=a,'overlap')
    # 授权从严：来源未授权、已被记为静音、或原镜本身静音，任一成立都保持静音。
    mute=bool(row['mute'] or row['id'] in silent or keep_mute)
    return [dict(row,start=a,end=b,mute=mute) for a,b in intervals]


def span_free(plan,rows):
    """新镜头不得与分镜里同一来源的旧镜头重叠。"""
    for r in rows:
        for o in plan:
            if o['id']==r['id']:
                fc.require(r['end']<=o['start'] or o['end']<=r['start'],'overlap')


def save_plan(d,plan):
    d.setdefault('history',[]).append(d.get('plan',[]))
    d.update(plan=plan,future=[],revision=secrets.token_hex(5) if plan else '')


def check_imports(p,plan):
    if not any('narrationImport' in row for row in plan):return
    fc.require(p and all('narrationImport' in row and not row.get('speech') and not row.get('foley') for row in plan),'narration')
    import narration_local
    try:
        import narration_import
        with narration_import.TakeCheck(p) as decoded:
            for row in plan:narration_local.verify_slice(p,row,decoded)
        narration_local.validate_timing(plan)
    except (OSError,ValueError,TypeError,KeyError):raise ValueError('trial expired') from None


def change(d,action,p=None):
    src,dst=('history','future') if action=='undo' else ('future','history')
    fc.require(d.get(src),'no history')
    check_imports(p,d[src][-1])
    d.setdefault(dst,[]).append(d['plan'])
    plan=d[src].pop()
    d.update(plan=plan,revision=secrets.token_hex(5) if plan else '')
    return dict(message='已恢复分镜，旧版成片仍保留')


def evidence(d):
    return hashlib.sha256(d.get('brief','').encode()).hexdigest()


def stale_shots(d):
    if d.get('mode')!='knowledge':return []
    current=evidence(d)
    sources={'b'+str(i):hashlib.sha256(t.strip().encode()).hexdigest()
             for i,t in enumerate(d.get('brief','').splitlines()) if t.strip()}
    def stale(row):
        if 'sources' not in row:
            return row.get('evidence',current)!=current
        refs=row.get('references')
        if not isinstance(refs,list) or not refs or not all(isinstance(k,str) and k in sources for k in refs):
            return True
        return [sources[k] for k in refs]!=row['sources']
    return [i for i,row in enumerate(d.get('plan',[]),1) if stale(row)]


def draft_from_turn(p,d,x,number,append=False):
    fc.require(1<=number<=len(d.get('dialog',[])),'stale')
    turn=d['dialog'][number-1]
    engine=turn.get('engine')
    fc.require(isinstance(engine,dict) and not engine.get('grounding',{}).get('fallback'),'stale')
    public=engine.get('provider') in ('minimax','deepseek','codex') and turn.get('requestId')
    local=not engine.get('provider') and engine.get('model') and turn.get('plan')
    fc.require(public or local,'stale')
    if local:
        fc.require(not stale_shots(dict(d,plan=turn['plan'])),'evidence')
    if public and 'contextDigest' in turn:
        fc.require(turn['contextDigest']==evidence(d),'evidence')
    origin=turn['requestId'] if public else 'local-R'+str(number)
    lines=([s.strip() for s in turn['answer'].splitlines() if s.strip()] if public else
           [r['label'] for r in turn['plan']])
    return stage_chapter(p,d,x,lines,origin,append,turn['plan'] if local else None)


def trim_chapters(p,d,x,text):
    """Remove whole groups only. Preserve shot identity and existing sound bindings."""
    match=re.fullmatch(r'预览删去第([1-9][0-9]{0,2}(?:、[1-9][0-9]{0,2})*)章',text)
    fc.require(match,'trim chapters')
    prior=d.get('plan',[])
    fc.require(prior and not stale_shots(d),'evidence')
    chapters=sorted({s.get('chapter',1) for s in prior})
    remove=[int(i) for i in match[1].split('、')]
    fc.require(len(set(remove))==len(remove) and set(remove)<set(chapters),'trim chapters')
    keep={n:i for i,n in enumerate((n for n in chapters if n not in remove),1)}
    plan=[dict(s,chapter=keep[s.get('chapter',1)]) for s in prior if s.get('chapter',1) in keep]
    check_imports(p,plan)
    import narration_local
    narration_local.validate_timing(plan)
    changes=[]
    for n in remove:
        group=[s for s in prior if s.get('chapter',1)==n]
        changes.append(f"删第{n}章 · {len(group)}镜 · {group[0]['label']} … {group[-1]['label']}")
    seconds=sum(round((s['end']-s['start'])*30) for s in plan)/30
    note=f'保留 {len(keep)} 章、{len(plan)} 镜，共 {seconds:.1f} 秒。保留镜头的原声、时长与依据不变，章节顺序重新编号。'
    work=copy.deepcopy(d)
    save_plan(work,plan)
    work.setdefault('dialog',[]).append(dict(user=x['text'],answer=note,refs=[],engine='local-command'))
    result=stage(p,d,work,dict(x,preview=True),dict(message=note))
    d['pending']['changes']=changes
    return result


def stage_manuscript(p,d,x):
    """Local text only. Each blank-line group is one chapter, optionally sourced."""
    header,_,body=x['text'].strip().partition('\n')
    fc.require(header=='预览长稿' and body.strip() and len(body)<=64000,'manuscript')
    groups=re.split(r'\n[ \t\r]*\n+',body.strip())
    sources=d.get('brief','').splitlines()
    plan=[]
    origin='manuscript-R'+str(len(d.get('dialog',[]))+1)
    for chapter,group in enumerate(groups,1):
        lines=[s.strip() for s in group.splitlines() if s.strip()]
        refs=[]
        if lines and (match:=re.fullmatch(r'依据第([1-9][0-9]{0,3})行',lines[0])):
            lines.pop(0)
            idx=int(match[1])-1
            fc.require(idx<len(sources) and sources[idx].strip(),'evidence')
            refs=['b'+str(idx)]
        fc.require(2<=len(lines)<=6 and all(len(s)<=48 for s in lines),'manuscript')
        fc.require(len(plan)+len(lines)<=MAX_IDEA_SHOTS,'long draft')
        for line in lines:
            shot=dict(id='idea'+str(len(plan)),label=line,start=0,end=4,mute=True,
                      chapter=chapter,evidence=evidence(d),references=refs.copy(),origin=origin)
            if refs:shot['sources']=[hashlib.sha256(sources[idx].strip().encode()).hexdigest()]
            plan.append(shot)
    work=copy.deepcopy(d)
    save_plan(work,plan)
    note=f'{len(groups)} 章，共 {len(plan)} 镜。请核对来源、段落和读法。'
    if d.get('plan'):note+='确认后将整稿替换当前分镜及声音，旧版可撤销恢复。'
    work.setdefault('dialog',[]).append(dict(user=x['text'],answer=note,refs=[],engine='local-command'))
    return stage(p,d,work,dict(x,preview=True),dict(message=note))


def stage_chapter(p,d,x,lines,origin,append,source_plan=None):
    fc.require(2<=len(lines)<=6 and all(0<len(s)<=48 for s in lines),'draft lines')
    proposal=copy.deepcopy(d)
    plan=proposal['plan'] if append else []
    if append:
        fc.require(plan and not stale_shots(d),'evidence')
        fc.require(all(r.get('origin')!=origin for r in plan),'duplicate chapter')
        fc.require(len(plan)+len(lines)<=MAX_IDEA_SHOTS,'long draft')
    chapter=plan[-1].get('chapter',1)+1 if plan else 1
    first=max((int(s['id'][4:]) for s in plan if re.fullmatch('idea[0-9]+',s['id'])),default=-1)+1
    extra=[dict(id='idea'+str(i+first),label=t,start=0,end=4,mute=True,chapter=chapter,
                evidence=evidence(d),references=source_plan[i].get('references',[]) if source_plan else [],
                origin=origin) for i,t in enumerate(lines)]
    if source_plan:
        for row,original in zip(extra,source_plan):
            if original.get('sources'):
                row['sources']=list(original['sources'])
    fc.require(not any('narrationImport' in s for s in plan),'remove narration')
    if plan and all(s.get('speech') for s in plan):
        import narration_local
        narration_local.prepare(p,extra)
    elif plan and all(s.get('foley') for s in plan):
        for item in extra:item['foley']=True
    plan.extend(extra)
    save_plan(proposal,plan)
    proposal.setdefault('dialog',[]).append(dict(user=x['text'],answer='逐句预览。请核实事实、反例和出处。',
                                   refs=[],engine='local-command'))
    return stage(p,d,proposal,dict(x,preview=True),dict(message='追加新章节' if append else '讨论稿转为本机分镜'))


def describe(before,after):
    changes=[]
    for i in range(max(len(before),len(after))):
        a=before[i] if i<len(before) else None
        b=after[i] if i<len(after) else None
        if a==b:continue
        def describe_one(r):
            if not r:return '空'
            return (f"R{r['artTurn']} · {r['artCue']} · " if r.get('artTurn') else '')+('配方 '+r['sceneVersion'][:8]+' · ' if r.get('sceneVersion') else '')+(_DRAWINGS[r['scene']]+' · ' if r.get('scene') in _DRAWINGS else '')+('依据 '+','.join(r['references'])+' · ' if r.get('references') else '')+f"{r['label']} {r['start']:.1f}–{r['end']:.1f}s "+('本机试配＋轻翻纸' if r.get('paperAccent') else '本机试配' if 'narrationImport' in r else '本机旁白' if r.get('speech') else '纸页拟音' if r.get('foley') else '静音' if r['mute'] else '原声限峰' if r.get('limitPeak') else '原声')
        old=(a or {}).get('narrationImport')
        new=(b or {}).get('narrationImport')
        note='同一行依据内容已更新' if a and b and a.get('references')==b.get('references') and a.get('sources')!=b.get('sources') else ''
        if isinstance(old,dict) and isinstance(new,dict) and old!=new:
            note='音频不变，更新授权记录' if old['digest']==new['digest'] else '替换录音'
        changes.append(f'第{i+1}镜 '+(note+' · ' if note else '')+describe_one(a)+' → '+describe_one(b))
    return changes


def confirm(p,d,x,action):
    pending=d.get('pending')
    fc.require(pending and pending['token']==x.get('token'),'stale')
    if action=='apply':
        fc.require(d['revision']==pending['base'] and evidence(d)==pending['brief'],'stale')
        fc.require(pending['notes']==notes_key(p),'stale')
        # Allow repairing stale references one at a time, never introduce new ones.
        if d.get('mode')=='knowledge':
            previous={d['plan'][i-1]['id'] for i in stale_shots(d)}
            candidate=pending['plan']
            check_imports(p,candidate)
            fc.require(all(candidate[i-1]['id'] in previous for i in stale_shots(dict(d,plan=candidate))),'evidence')
        save_plan(d,pending['plan'])
    for turn in reversed(d.get('dialog',[])):
        if turn.get('proposal')==pending['token']:
            turn.update(state=action,revision=d.get('revision',''))
            break
    d.pop('pending')
    return dict(message='已应用，可撤销' if action=='apply' else '已放弃，原分镜保留')


def notes_key(p):
    f=p/'notes.json'
    return fc.sha(f) if f.exists() else ''





def drawing_request(doc,text):
    """Carry only a built-in drawing instruction, never a project link or stored prompt."""
    match=re.fullmatch(r'取出画法 (r[1-9]\d{0,3})|第([1-9][0-9]{0,2})章试用配方 (r[1-9]\d{0,3})',text)
    if not match:return None,None
    from recipe_session import owns_book, matches
    rid=match[1] or match[3]
    book=doc.get('recipeBook')
    recipes=book.get('recipes') if isinstance(book,dict) else None
    row=recipes.get(rid) if isinstance(recipes,dict) else None
    method=row.get('method') if isinstance(row,dict) else None
    if not (doc.get('mode')=='knowledge' and doc.get('id') and book and
            owns_book(doc,book) and isinstance(method,str) and method in _DRAWINGS
            and row.get('scope')=='work' and row.get('status')=='active' and row.get('id')==rid):
        return None,dict(message='需要本作品已启用的图解配方。')
    if not matches(doc,row):
        return None,dict(message=f'画法已变化，未沿用新版本。请先发送「检查配方 {rid}」，预览后决定是否更新。')
    name=_DRAWINGS[method]
    if match[1]:
        from recipe_session import transfer_command
        reply=f'单次试用「第1章改用{name}」。跨片复用请在目标作品发送「{transfer_command(name)}」，预览后单独确认安装。仅带内置方法及适用条件。'
        doc.setdefault('dialog',[]).append(dict(user=text,answer=reply,refs=[],engine='local-command'))
        return None,dict(message=reply)
    return f'第{match[2]}章改用{name}',None


def asks_for_advice(text):
    # Advice can quote editing verbs and sound constraints without selecting a shot.
    return re.search(r'是不是|要不要|[?？]|不确定|为什么|怎么(?:剪|选|安排|配合)|如何|哪种|哪一个|'
                     r'你推荐|建议哪|给个建议|只谈|只讨论|先讨论|说说|请说明|请解释|说下|首行只写',text)


def discussion_only(text):
    # A question inside quoted narration is part of the script.
    prompt=re.sub(r'“[^”]*”|「[^」]*」|"[^"]*"','',text)
    return bool(re.search(r'只讨论|只谈|先讨论|仅讨论|(?:别|不要|暂不|先不)(?:直接)?(?:修改|改动|动|改|写入|执行|应用|替换)',prompt)
                or re.search(r'(?:怎么样|好不好|可以吗|是否合适|如何)[?？]?$',prompt))


def cover_bytes(p,d,sha):
    fc.require(p.name=='.narralens' and re.fullmatch('[a-f0-9]{64}',sha),'cover')
    info=next((row['coverPreview'] for row in reversed(d.get('dialog',[]))
               if row.get('coverPreview',{}).get('sha')==sha),None)
    fc.require(info and re.fullmatch('[a-f0-9]{10}',info['revision']),'cover')
    rev=info['revision']
    fc.require(any(v.get('revision')==rev and v.get('path')==f'{EXPORT}/{rev}.mp4'
                   for v in d.get('versions',[])),'cover')
    path=relative(p.parent,f'{EXPORT}/{rev}-cover-{sha}.jpg')
    with path.open('rb') as stream:
        data=stream.read(4194305)
    fc.require(len(data)<=4194304 and hashlib.sha256(data).hexdigest()==sha,'cover')
    return data


def preview_cover(p,d,text):
    import tempfile
    from folder_cover import illustrated_jpeg
    match=re.fullmatch(r'试做(?:门光|车票)封面[：:](.{1,16})',text)
    if not match or not match[1].isprintable() or not match[1].strip():
        return dict(message='请输入「试做门光封面：短标题」或「试做车票封面：短标题」，标题最多 16 字。')
    ticket=text.startswith('试做车票')
    rev=d.get('revision') or ''
    v=d['versions'][-1] if d.get('versions') else {}
    if not (p.name=='.narralens' and d.get('plan') and d['plan'][0].get('scene') in (('keys','time','commute') if ticket else ('door',))
            and not stale_shots(d) and re.fullmatch('[a-f0-9]{10}',rev)
            and v.get('revision')==rev and v.get('path')==f'{EXPORT}/{rev}.mp4'
            and relative(p.parent,v['path']).is_file()):
        return dict(message='请先核对来源并导出以剪纸夜班、时间账或窗外列车开场的当前版本。' if ticket else '请先核对来源并导出以门光开场的当前版本。')
    check_imports(p,d['plan'])
    turns=d.setdefault('dialog',[])
    last=turns[-1] if turns else {}
    if last.get('user')==text and last.get('coverPreview',{}).get('revision')==rev:
        cover_bytes(p,d,last['coverPreview']['sha'])
        return dict(message=last['answer'])
    with tempfile.TemporaryDirectory(dir=p) as folder:
        pic=illustrated_jpeg(Path(folder),match[1].strip(),'ticket' if ticket else 'door')
        sha=hashlib.sha256(pic.read_bytes()).hexdigest()
        dest=f'{EXPORT}/{rev}-cover-{sha}.jpg'
        try:os.link(pic,p.parent/dest)
        except FileExistsError:
            with relative(p.parent,dest).open('rb') as existing:
                fc.require(existing.read(4194305)==pic.read_bytes(),'cover')
    reply='已生成独立备选封面，原封面和影片保持不变。'
    turns.append(dict(user=text,answer=reply,refs=[],engine='local-command',
                      coverPreview=dict(revision=rev,sha=sha)))
    return dict(message=reply)


def suggested_actions(turn,digest):
    engine=turn.get('engine')
    if (not isinstance(engine,dict) or engine.get('grounding',{}).get('fallback')
            or not (engine.get('model') or (engine.get('provider') in ('minimax','deepseek','codex') and turn.get('requestId')))
            or turn.get('contextDigest')!=digest):
        return ()
    answer=turn.get('answer','')
    if isinstance(answer,str) and re.search('门把|把手',answer) and re.search('停|松|犹豫|收回',answer):
        return ('门把停顿','松手回桌')
    return ()


def receipt_span(plan,receipt):
    """Locate only an unambiguous contiguous range. bind() still checks the full grant."""
    lines=receipt.get('lines') if isinstance(receipt,dict) else None
    fc.require(isinstance(lines,list) and 0<len(lines)<=len(plan),'trial mismatch')
    positions={}
    for i,row in enumerate(plan):
        key=row.get('id')
        fc.require(isinstance(key,str) and key and key not in positions,'trial mismatch')
        positions[key]=i
    first=None
    for offset,line in enumerate(lines):
        fc.require(isinstance(line,dict) and isinstance(line.get('id'),str),'trial mismatch')
        index=positions.get(line['id'])
        if offset==0:first=index
        fc.require(index is not None and index==first+offset and
                   line.get('text')==plan[index].get('label'),'trial mismatch')
    return first,first+len(lines)


def propose(p,d,x):
    if x.get('provider') not in (None,'local'):
        from public_director import public_turn
        return public_turn(d,x,ACTIVE)
    work=copy.deepcopy(d)
    text=x['text'].strip().rstrip('。！')
    if d.get('mode')=='knowledge':
        note=chapter_review(d.get('plan',[]),stale_shots(d)) if text=='检查长片' else browse(text)
        if note:
            d.setdefault('dialog',[]).append(dict(user=text,answer=note,refs=[],engine='local-command'))
            return dict(message=note)
    if text in ('撤销','恢复','我收回刚才的话'):
        if d.get('pending'):
            confirm(p,d,d['pending'],'discard')
            return dict(message='已撤回待确认的改动')
        result=chat(p,d,x)
        d.pop('pending',None)
        return result
    clauses=[part.strip() for part in re.split(r'[，,；;。]|(?:而且|但是|并且)',text) if part.strip()]
    freeze_sound=r'(?:但)?(?:(?:先)?(?:别|不要|不用)(?:改动|动|改|调整)(?:声音|音频|原声)|(?:保持)?(?:声音|音频|原声)不变)'
    defer_export=r'(?:先|暂时)?(?:别|不要|不用|暂不|不)导出'
    preference=r'(?:第[一二三四五六七八九0-9]+版|这版)(?:可以|不错|行|挺好)'
    if (any(re.fullmatch(freeze_sound,c) for c in clauses)
            and all(re.fullmatch(freeze_sound,c) or re.fullmatch(defer_export,c)
                    or re.fullmatch(preference,c) for c in clauses)):
        # Approval of a direction does not accept a pending edit or grant any use.
        reply='已保留当前声音，未采用改动，也未导出。'
        if d.get('pending'):reply+='现有提案仍待确认，请核对原声差异。'
        d.setdefault('dialog',[]).append(dict(user=text,answer=reply,refs=[],engine='local-command'))
        return dict(message=reply)
    if d.get('pending') and text not in ('播放','暂停','下一条','上一条','回放','跳转'):
        raise ValueError('pending')
    cue_command=('镜配音用' in text or text=='撤回本版配音安排' or
                 (text.startswith('撤回第') and text.endswith('镜配音安排')))
    if d['mode']=='knowledge' and cue_command and not discussion_only(text.partition('，读法：')[0]):
        import emotion_reference as er
        fc.require(d.get('plan') and not stale_shots(d),'evidence')
        fc.require(x.get('baseRevision',d['revision'])==d['revision'],'stale')
        result=er.direction(d,x['text'].strip() if '，读法：' in text else text)
        if result:return result
    if d['mode']=='knowledge' and text.splitlines()[:1]==['预览长稿']:
        return stage_manuscript(p,d,x)
    if d['mode']=='knowledge' and text.startswith('预览删去第') and not discussion_only(text):
        return trim_chapters(p,d,x,text)
    if d['mode']=='knowledge' and text.startswith(('试做门光封面','试做车票封面')):
        if discussion_only(text):return dict(message='仅讨论，未生成封面。')
        return preview_cover(p,d,x['text'].strip())
    # Only explicit, user-selected visual cues. Never execute the discussion text.
    cue=re.fullmatch(r'第([1-9][0-9]{0,2})镜(?:借用|采用)R([1-9][0-9]{0,4})的(门把停顿|松手回桌)(?:，声音不变)?',text)
    if d['mode']=='knowledge' and cue:
        index,number=int(cue[1])-1,int(cue[2])
        fc.require(index<len(d['plan']) and number<=len(d['dialog']),'unknown shot')
        turn=d['dialog'][number-1]
        fc.require(cue[3] in suggested_actions(turn,evidence(d)) and not stale_shots(d),'evidence')
        fc.require(x.get('baseRevision',d.get('revision'))==d.get('revision'),'stale')
        row=work['plan'][index]
        if any(r.get('scene') and not r.get('artCue') for r in work['plan']
               if r.get('chapter',1)==row.get('chapter',1)):
            return dict(message='本章已有连续动效。为保留邻镜，请先切回纸面插画再试。')
        row.update(scene='door',sceneVersion=fc.sha(HERE/'door-scene.js'),artCue=cue[3],artTurn=number)
        work['revision']=secrets.token_hex(5)
        note=f'第{index+1}镜借用R{number}的{cue[3]}。只作情景演绎，保留台词、依据、时长和声音。'
        work['dialog'].append(dict(user=text,answer=note,refs=[],engine='local-command'))
        return stage(p,d,work,dict(x,preview=True),dict(message=note))
    if d['mode']=='knowledge' and discussion_only(text):
        return stage(p,d,work,x,chat(p,work,x))
    import recipe_session
    trial=re.fullmatch(r'取出声音处理 (r[1-9][0-9]{0,3})|第([1-9][0-9]{0,2})镜试用配方 (r[1-9][0-9]{0,3})',text)
    if trial:
        rid=trial[1] or trial[3]
        book=d.get('recipeBook')
        recipes=book.get('recipes') if isinstance(book,dict) else None
        item=recipes.get(rid) if isinstance(recipes,dict) else None
        if not (isinstance(item,dict) and d.get('mode')!='knowledge' and d.get('id')
                and recipe_session.owns_book(d,book) and item.get('scope')=='work'
                and item.get('id')==rid and item.get('status')=='active' and item.get('method')=='field_peak'):
            return dict(message='需要本作品已启用的原声限峰配方。')
        if trial[1]:
            reply='在目标作品中核实原声用途后输入「第1镜原声限峰」，按需换镜号。先看差异再采用。'
            d.setdefault('dialog',[]).append(dict(user=text,answer=reply,refs=[],engine='local-command'))
            return dict(message=reply)
        # Only reuse the built-in operation. Keep the actual utterance for replay.
        text=f'第{trial[2]}镜原声限峰'
    drawing,response=drawing_request(d,text)
    if response:return response
    response=None if drawing else recipe_session.handle(d,text)
    if response:return response
    # Compose only explicit editing clauses. A failed clause leaves the original intact.
    if d['mode']=='knowledge':
        refresh=re.fullmatch(r'第([1-9][0-9]{0,2})章更新图解',text)
        if text=='更新过期图解':
            fc.require(not stale_shots(d),'evidence')
            changed=set()
            versions={}
            for row in work['plan']:
                scene=row.get('scene')
                if not scene:continue
                fc.require(scene in _DRAWINGS,'unknown shot')
                if scene not in versions:versions[scene]=fc.sha(HERE/(scene+'-scene.js'))
                if row.get('sceneVersion')!=versions[scene]:
                    row['sceneVersion']=versions[scene]
                    changed.add(row.get('chapter',1))
            if not changed:return dict(message='已是当前图解版本。')
            work['revision']=secrets.token_hex(5)
            note='更新第'+'、'.join(map(str,sorted(changed)))+'章图解，保留原文、声音和时长。'
            work.setdefault('dialog',[]).append(dict(user=text,answer=note,refs=[],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True),dict(message=note))
        if refresh:
            fc.require(not stale_shots(d),'evidence')
            group=[r for r in work['plan'] if r.get('chapter',1)==int(refresh[1])]
            fc.require(group and all(r.get('scene') in _DRAWINGS for r in group),'unknown shot')
            for r in group:
                r['sceneVersion']=fc.sha(HERE/(r['scene']+'-scene.js'))
            work['revision']=secrets.token_hex(5)
            work.setdefault('dialog',[]).append(dict(user=text,answer='使用当前图解版本，原旁白和时长保留。',refs=[],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True),dict(message='更新章节图解'))
        citation=re.fullmatch(r'第([一二三四五六七八九]|[1-9][0-9]{0,2})(?:至([1-9][0-9]{0,2}))?([镜句])引用第([1-9][0-9]{0,4})条依据',text)
        if citation:
            fc.require(x.get('baseRevision',d.get('revision'))==d.get('revision'),'stale')
            first=int(citation[1].translate(str.maketrans('一二三四五六七八九','123456789')))
            last=int(citation[2] or first)
            ref=int(citation[4])-1
            lines=d['brief'].splitlines()
            fc.require(first<=last<=len(work['plan']) and ref<len(lines) and lines[ref].strip(),'evidence')
            fc.require(x.get('expectedSource',lines[ref].strip())==lines[ref].strip(),'stale')
            key='b'+str(ref)
            digest=hashlib.sha256(lines[ref].strip().encode()).hexdigest()
            for row in work['plan'][first-1:last]:
                row.update(references=[key],sources=[digest])
            work['revision']=secrets.token_hex(5)
            work.setdefault('dialog',[]).append(dict(user=text,answer='仅绑定来源，事实仍须核实。',
                    refs=[dict(id=key)],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True),dict(message='来源绑定'))
        trim=re.fullmatch(r'删除第([1-9][0-9]{0,2}(?:、[1-9][0-9]{0,2}){0,11})句',text)
        if trim:
            indexes={int(n) for n in trim[1].split('、')}
            original=work['plan']
            fc.require(max(indexes)<=len(original),'unknown shot')
            plan=[r for i,r in enumerate(original,1) if i not in indexes]
            from collections import Counter
            sizes=Counter(r.get('chapter',1) for r in plan)
            fc.require(plan and min(sizes.values())>=2,'draft lines')
            save_plan(work,plan)
            work.setdefault('dialog',[]).append(dict(user=text,answer='删除选中句及对应旁白，保留其他镜头与时长。',refs=[],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True),dict(message='精简文稿'))
        style=STYLE_SENTENCE.fullmatch(drawing or text)
        if style:
            plan=copy.deepcopy(work['plan'])
            group=[r for r in plan if r.get('chapter',1)==int(style[1])]
            fc.require(group and not stale_shots(d),'unknown shot')
            for row in group:
                row.pop('artCue',None)
                row.pop('artTurn',None)
                row.pop('sceneVersion',None)
                name=recipe_session.DRAWINGS.get(style[2])
                if name:row['scene']=name
                else:row.pop('scene',None)
                if 'scene' in row:
                    row['sceneVersion']=fc.sha(HERE/(row['scene']+'-scene.js'))
            save_plan(work,plan)
            work['dialog'].append(dict(user=text,answer='仅修改本章画面，保留时间与声音。',refs=[],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True),dict(message='章节画面调整'))
        timing=re.fullmatch(r'第([一二三四五六七八九]|[1-9][0-9]{0,2})镜(?:停留|改为)([1-9]\d?(?:\.\d{1,3})?)秒',text)
        accent=re.fullmatch(r'第([1-9][0-9]{0,2})镜(加|加入|去掉)轻翻纸声',text)
        if accent:
            plan=work['plan']
            index=int(accent[1])-1
            fc.require(index<len(plan),'unknown shot')
            fc.require(all('narrationImport' in r for r in plan),'narration')
            row=plan[index]
            enable=accent[2]!='去掉'
            fc.require(bool(row.get('paperAccent'))!=enable,'unchanged')
            if enable:row['paperAccent']=True
            else:row.pop('paperAccent',None)
            message=f'仅第{index+1}镜'+('加入轻翻纸声' if enable else '移除轻翻纸声')+'，保留原试配和镜长。'
            work['revision']=secrets.token_hex(5)
            work.setdefault('dialog',[]).append(dict(user=text,answer=message,refs=[],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True),dict(message=message))
        retake=re.fullmatch(r'预览第([1-9][0-9]{0,2})(?:至第?([1-9][0-9]{0,2}))?[镜句]重配',text)
        auto_trial=text=='预览本次试配'
        if auto_trial or text=='预览已授权试配' or retake:
            fc.require(x.get('baseRevision',d.get('revision'))==d.get('revision'),'stale')
            import narration_import
            fc.require(work.get('plan') and not stale_shots(d),'evidence')
            # Only the trusted local producer can stage this fixed receipt.
            try:receipt=fc.read(plain(p/'narration-receipt.json'))
            except (OSError,ValueError):raise ValueError('trial missing') from None
            plan=work['plan']
            first,last=0,len(plan)
            if auto_trial:
                first,last=receipt_span(plan,receipt)
                retake=(first,last)!=(0,len(plan))
            elif retake:
                first,last=int(retake[1])-1,int(retake[2] or retake[1])
            from emotion_reference import active_directions
            notes=active_directions(d)
            if notes:
                fc.require(all(first<int(k)<=last for k in notes) and
                           str(receipt.get('authorization','')).startswith('dqs-'),'voice mismatch')
            if retake:
                fc.require(0<=first<last<=len(plan),'unknown shot')
                fc.require(all('narrationImport' in row for row in plan),'trial base')
                import narration_local
                # A continuous take has padding at its outer boundaries only.
                for a,b in narration_local._groups(plan):
                    fc.require(not (a<first<b or a<last<b),'trial group')
            try:
                if retake:
                    patch=narration_import.bind(p,plan[first:last],receipt,retained=plan[:first]+plan[last:])
                else:
                    patch=narration_import.bind(p,plan,receipt)
            except (OSError,ValueError,KeyError,TypeError):raise ValueError('trial expired') from None
            import narration_local
            narration_local.align_takes(patch)
            candidate=plan[:first]+patch+plan[last:]
            if retake:
                for before,after in zip(plan[first:last],patch):
                    if before.get('paperAccent'):after['paperAccent']=True
                fc.require(candidate!=plan,'unchanged')
                delta=sum(round((r['end']-r['start'])*30) for r in patch)-sum(
                    round((r['end']-r['start'])*30) for r in plan[first:last])
                span=str(last) if last==first+1 else f'{first+1}至{last}'
                timing=f'总时长变化 {delta/30:+.2f} 秒，后续镜头随之移动。' if delta else '总时长不变。'
                message=f'仅重配第{span}镜，保留其余旁白及翻纸声。'+timing
            else:
                message='按已授权试配调整镜长，替换原旁白和拟音。请核对差异。'
            check_imports(p,candidate)
            if isinstance(receipt,dict) and receipt.get('authorization','').startswith('dqs-'):
                from emotion_reference import verify_synthesis
                import narration_import as ni
                folder=ni._folder(p)
                moods=[]
                for index,row in enumerate(patch,first+1):
                    binding=row['narrationImport']
                    moods.append(verify_synthesis(folder,binding['authorization'],binding['source'],
                                                  row['label'],row['id'],cue=notes.get(str(index))))
                from collections import Counter
                summary='、'.join(f'{name} {count} 镜' for name,count in Counter(moods).items())
                message+=f'参考情绪：{summary}。仅标记录音选择，实际语气待听辨。'
            save_plan(work,candidate)
            work.setdefault('dialog',[]).append(dict(user=text,answer=message,refs=[],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True),dict(message=message))
        if timing or text in ('加入纸页拟音','去掉纸页拟音','加入本机旁白','去掉本机旁白'):
            plan=work['plan']
            fc.require(plan,'unknown shot')
            if timing:
                idx=int(timing[1].translate(str.maketrans('一二三四五六七八九','123456789')))-1
                fc.require(idx<len(plan) and float(timing[2])<=30,'range')
                fc.require(not plan[idx].get('continuousVoice'),'remove narration')
                fc.require(round(float(timing[2])*30)>=plan[idx].get('voiceFrames',0),'short narration')
                plan[idx].pop('voiceBaseEnd',None)
                plan[idx]['end']=float(timing[2])
                message='只调整这一镜的停留时间，拟音跟随切点。'
            elif text=='加入本机旁白':
                fc.require(not any('narrationImport' in s for s in plan),'remove narration')
                import narration_local
                fc.require(not stale_shots(d),'evidence')
                prepare_voice(d.get('id'),p,plan)
                message='用本机预置普通话音色朗读分镜文案，替换拟音，长句延长画面。'
            elif text=='去掉本机旁白':
                for shot in plan:
                    for k in ('speech','spoken','voiceFrames','voiceBaseEnd','narrationImport','continuousVoice','paperAccent'):shot.pop(k,None)
                message='移除旁白，保留镜头时长。'
            else:
                fc.require(not any(s.get('speech') or 'narrationImport' in s for s in plan),'remove narration')
                for shot in plan:
                    shot['foley']=text.startswith('加入')
                message='仅使用本机合成的翻纸与落桌声，不读取录音。' if plan[0]['foley'] else '恢复无拟音分镜。'
            work['revision']=secrets.token_hex(5)
            work.setdefault('dialog',[]).append(dict(user=text,answer=message,refs=[],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True),dict(message=message))
        if text.startswith('追加我的旁白'):
            header,*lines=x['text'].strip().splitlines()
            fc.require(header.strip().rstrip('：:')=='追加我的旁白','draft lines')
            return stage_chapter(p,d,x,[v.strip() for v in lines if v.strip()],
                                 'author-R'+str(len(d.get('dialog',[]))+1),True)
        continuation=re.fullmatch(r'追加R([1-9][0-9]{0,5})为下一章',text)
        if continuation:return draft_from_turn(p,d,x,int(continuation[1]),append=True)
        if re.match(r'追加\s*R\d',text,re.I):
            return dict(message='请按「追加R13为下一章」的格式填写已有轮次。没有调用模型或修改分镜。')
        adoption=re.fullmatch(r'采用R([1-9][0-9]{0,5})为分镜',text)
        if adoption:return draft_from_turn(p,d,x,int(adoption[1]))
        silent_edit=text.startswith('静默改稿\n')
        edits=x['text'].strip().partition('\n')[2] if silent_edit else text
        if silent_edit or re.match(r'第[一二三四五六七八九0-9]+[镜节句]改[为成]',edits):
            # A pasted list is one proposal. Reject ambiguous or incomplete rows before synthesis.
            lines=edits.splitlines()
            fc.require(0<len(lines)<=MAX_IDEA_SHOTS,'long draft')
            plan=copy.deepcopy(work['plan'])
            changed={}
            for raw in lines:
                line=re.fullmatch(r'第([一二三四五六七八九]|[1-9][0-9]{0,2})[镜节句]改(?:为|成)[：: ]?(.{1,48})',raw.strip())
                fc.require(line and line[2].strip(),'text')
                i=int(line[1].translate(str.maketrans('一二三四五六七八九','123456789')))-1
                fc.require(i<len(plan),'unknown shot')
                fc.require(i not in changed,'ambiguous')
                changed[i]=line[2].strip()
            speech=[]
            for i,label in changed.items():
                if plan[i]['label']==label:continue
                plan[i]['label']=label
                if plan[i].get('speech'):speech.append(plan[i])
            if not any(work['plan'][i]['label']!=label for i,label in changed.items()):
                # Work and the candidate plan are separate copies.
                return dict(message='分镜未改变')
            if silent_edit:
                # A continuous narration may span adjacent cuts. Never mix voices
                # or synthesize replacements implicitly during a script review.
                for row in plan:
                    for key in ('speech','spoken','voiceFrames','voiceBaseEnd','narrationImport','continuousVoice','paperAccent'):
                        row.pop(key,None)
                    row.update(foley=False,mute=True)
                save_plan(work,plan)
                message='静默改稿，整片暂移除旁白与拟音，保留原镜长。确认后可撤销恢复。'
                work.setdefault('dialog',[]).append(dict(user=text,answer=message,refs=[],engine='local-command'))
                return stage(p,d,work,dict(x,preview=True),dict(message=message))
            fc.require(not any('narrationImport' in s for s in plan),'remove narration')
            if speech:
                import narration_local
                fc.require(not stale_shots(d),'evidence')
                for offset in range(0,len(speech),6):
                    narration_local.prepare(p,speech[offset:offset+6])
            save_plan(work,plan)
            work.setdefault('dialog',[]).append(dict(user=text,answer='请核对原文和修改。',refs=[],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True) if len(lines)>1 else x,dict(message='逐句修改'))
    if d['mode']!='knowledge' and asks_for_advice(text):
        return stage(p,d,work,x,chat(p,work,x))
    # Ranges are source seconds; preserve occurrence order even on a single take.
    spans=re.fullmatch(r'(?:只用|试剪|选取)\s*(\d+(?:\.\d+)?(?:至|到|-)\d+(?:\.\d+)?秒(?:[、，,和]\s*\d+(?:\.\d+)?(?:至|到|-)\d+(?:\.\d+)?秒){0,11})',text)
    if spans and d['mode']!='knowledge':
        refs=x.get('refs') or [dict(id=(x.get('anchor') or {}).get('id'))]
        fc.require(len(refs)==1,'select source')
        intervals=[(float(a),float(b)) for a,b in re.findall(r'(\d+(?:\.\d+)?)(?:至|到|-)(\d+(?:\.\d+)?)秒',text)]
        fc.require(all(a>=refs[0].get('start',0) and b<=refs[0].get('end',float('inf')) and b-a>=.3 for a,b in intervals),'range')
        request=dict(x,text='只用',refs=[dict(id=refs[0]['id'],start=a,end=b) for a,b in intervals])
        result=chat(p,work,request)
        work['dialog'][-1]['user']=text
        return stage(p,d,work,dict(x,preview=True),result)
    # 追加与替换只对当前单素材或单引用生效：同源可多段，也可换来源；只出差异预览，不改导出。
    if d['mode']!='knowledge':
        peak=re.fullmatch(r'第([1-9][0-9]{0,2})镜(取消)?原声限峰',text)
        if peak:
            i=int(peak[1])-1
            plan=copy.deepcopy(work['plan'])
            fc.require(0<=i<len(plan),'unknown shot')
            row=plan[i]
            blocked,silent=decisions(p)
            fc.require(d.get('audio') is True and not row['mute'] and row['id'] not in silent
                       and row['id'].split('-')[0] not in blocked,'excluded')
            if peak[2]:row.pop('limitPeak',None)
            else:row['limitPeak']=True
            save_plan(work,plan)
            note='仅调整这一镜的原声峰值保护，不改画面和时间。'
            work.setdefault('dialog',[]).append(dict(user=x['text'],answer=note,refs=[],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True),dict(message=note))
        append=re.fullmatch(r'追加\s*('+_SPANS+r')',text)
        replace=re.fullmatch(r'(?:把)?第([一二三四五六七八九]|[1-9][0-9]{0,2})镜替换(?:为|成)\s*('+_SPANS+r')',text)
        if append or replace:
            row,window,silent=span_source(p,d,x)
            intervals=[(float(a),float(b)) for a,b in re.findall(r'(\d+(?:\.\d+)?)(?:至|到|-)(\d+(?:\.\d+)?)秒',text)]
            plan=[dict(r) for r in work.get('plan',[])]
            if replace:
                i=int(replace[1].translate(str.maketrans('一二三四五六七八九','123456789')))-1
                fc.require(0<=i<len(plan),'unknown shot')
                rows=span_rows(row,window,silent,intervals,keep_mute=plan[i].get('mute'))
                span_free(plan[:i]+plan[i+1:],rows)
                plan=plan[:i]+rows+plan[i+1:]
                note=f'第{i+1}镜替换为 {len(rows)} 镜，请核对逐镜差异。'
            else:
                rows=span_rows(row,window,silent,intervals)
                span_free(plan,rows)
                plan=plan+rows
                note=f'已拟追加 {len(rows)} 镜，请核对逐镜差异。'
            fc.require(plan,'empty')
            save_plan(work,plan)
            work.setdefault('dialog',[]).append(dict(user=text,answer=note,refs=[dict(id=row['id'])],engine='local-command'))
            return stage(p,d,work,dict(x,preview=True),dict(message=note))
        # 说得像追加或替换却解析不出区间：拒绝，不猜、不问模型。
        if re.match(r'追加(?!\s*R\d)',text) or '替换' in text:
            raise ValueError('ambiguous')
    chunks=[s.strip() for s in re.split(r'(?:然后|接着|[，,；、]|再把)',text) if s.strip()]
    multi=(d['mode']!='knowledge' and 1<len(chunks)<=8 and
           all(re.search('静音|恢复原声|保留原声|剪短|缩短|作为开头|换序|去掉原声|排除',s) for s in chunks)
           and not re.search('不要|别|[?？]|是不是|不确定',text))
    if len(chunks)>1 and not multi and re.fullmatch('(?:这段|当前|刚才那段)?(?:去掉原声|静音)',chunks[0]) and not any(
            re.search('剪|静音|原声|排除|取消|不|别|[?？]|换序|保留|去掉',part) for part in chunks[1:]):
        chunks=[text]  # command followed by a local memory; preserve full utterance
    if d['mode']!='knowledge' and len(chunks)>1 and not multi and any(
            re.search('静音|恢复原声|保留原声|剪短|缩短|换序|排除',part) for part in chunks):
        raise ValueError('ambiguous')
    if multi:
        for s in chunks:
            request=dict(x,text=s)
            if re.search('第[一二三四五六七八九0-9]+镜',s):request['refs']=[]
            result=chat(p,work,request)
        work['dialog']=d.get('dialog',[])+[dict(user=text,answer='组合调整已拟好，请核对逐镜差异。',
                    refs=x.get('refs',[]),anchor=x.get('anchor'),engine='local-command')]
    else:
        result=chat(p,work,x)
        if work['mode']=='knowledge' and work.get('revision')!=d.get('revision'):
            x=dict(x,preview=True)
    return stage(p,d,work,x,result)


def stage(p,d,work,x,result):
    if work.get('revision')!=d.get('revision') and x.get('preview') is True:
        # Source repairs can span several proposals. Do not block a repair
        # because a different line is still stale. Export always rechecks all.
        if any(r.get('scene')=='units' for r in work['plan']) and not stale_shots(work):
            def unit_inputs(doc):
                return [(r.get('chapter'),r.get('label'),r.get('sources'),r.get('sceneVersion'))
                        for r in doc['plan'] if r.get('scene')=='units']
            if stale_shots(d) or unit_inputs(work)!=unit_inputs(d):
                check_units(work)
        if any(r.get('scene')=='fridge' for r in work['plan']) and not stale_shots(work):
            check_ledger(work)
        changes=describe(d.get('plan',[]),work['plan'])
        if not changes:return dict(message='分镜未改变')
        d['pending']=dict(plan=work['plan'],changes=changes,token=secrets.token_hex(12),
                          base=d.get('revision',''),brief=evidence(d),notes=notes_key(p))
        d['dialog']=work.get('dialog',[])
        if d['dialog']:
            d['dialog'][-1].update(revision=d.get('revision',''),plan=copy.deepcopy(work['plan']),
                                    proposal=d['pending']['token'],state='pending')
        return dict(message=result['message']+' · 预览待确认')
    d.update(work)
    return result


def observe(p,d,ref,anchor,*,words=False,presence=False,peaks=False):
    """Resolve the registered media, never accept a path or client measurements."""
    import perception_local
    import progressive
    from studio_sources import source
    w=relative(p,d['source'])
    grant,_,rows=fc.catalog(w)
    fc.require(grant.get('owner')==d['id'] and d['book']==w.name+'/album','scope')
    item=next((v for v in fc.read(relative(w,'album/album.json'))['media'] if v['id']==ref['id']),None)
    fc.require(item and not item['photo'] and item['ref'] in rows,'select video')
    row=rows[item['ref']]
    fc.require(row['kind']=='video' and row.get('status') not in ('exclude','offline','failed'),'excluded')
    local=bool(grant.get('progressive') and row.get('origin')==0)
    path=progressive.local(w,row) if local else source(w,grant,row)
    a,b=ref['start'],ref['end']
    if anchor.get('id')==ref['id'] and b-a>30:
        at=anchor.get('at',a)
        fc.require(type(at) in (float,int) and a<=at<=b,'range')
        a=max(a,min(at-5,b-30))
    b=min(b,a+30)
    fc.require(b-a>=.5,'range')
    try:
        if peaks:
            count,points=perception_local.local_peaks(path,a,b)
        elif presence:
            import screen_presence
            timeline=screen_presence.sample(path,a,b)
        elif words:
            import screen_words
            timeline=screen_words.sample(path,a,b)
        else:
            result=perception_local.analyse(path,start=a,seconds=b-a,every=.25,budget=120)
    except ValueError as exc:
        if str(exc) in ('ocr unavailable','presence unavailable'):raise
        raise ValueError('sample failed') from None
    except (OSError,sp.SubprocessError):
        raise ValueError('sample failed') from None
    roots(w,grant)
    fc.require(progressive.stamp(path)==row['stamp'] and item['ref'] not in decisions(p)[0],'changed source')
    if peaks:
        fc.require(count>=3,'sample failed')
        events=[dict(id=item['id'],sourceEpoch=w.name,start=max(a,t-.75),end=min(b,t+1.25),
                     label='局部运动候选',metric='motion',at=t,value=v) for t,v in points]
        return events,(f'抽查 {count} 帧，扣除整体平移后有 {len(events)} 处连续局部变化值得回看。'
                       '推拉、旋转和遮挡也会触发，不判断人物行为。')
    if presence:
        fc.require(len(timeline)>=2,'sample failed')
        events=[dict(id=item['id'],sourceEpoch=w.name,start=max(a,t-.5),end=min(b,last+.5),
                     label='正脸入镜候选',metric='presence',at=t,value=n)
                for t,last,n in screen_presence.spans(timeline)]
        return events,(f'本机抽查 {len(timeline)} 帧，找到 {len(events)} 段连续出现的正脸候选。'
                       '不识别身份、动作或情绪。可能误检或漏掉侧脸，请回看核实。')
    if words:
        fc.require(len(timeline)>=2,'sample failed')
        events=[dict(id=item['id'],sourceEpoch=w.name,start=max(a,t-.5),end=min(b,t+1.5),
                     label='画面文字候选「'+label+'」',metric='ocr',at=t,value=score)
                for t,label,score in screen_words.changes(timeline)]
        return events,(f'本机抽查 {len(timeline)} 帧，找到 {len(events)} 处连续两次出现的文字。'
                       '请点回原片核实，短暂出现的字可能漏掉。')
    candidates=[]
    for action in result['actions']:
        t=action['t']
        if not a<=t<b:continue
        light=action['type']=='brightness_change'
        value=action['values']['delta' if light else 'motion']
        candidates.append(dict(id=item['id'],sourceEpoch=w.name,start=max(a,t-1),end=min(b,t+1.5),
                               label='亮度变化' if light else '像素变化',metric=action['type'],at=t,value=value))
    chosen=[]
    for event in sorted(candidates,key=lambda v:-v['value']):
        if all(abs(event['at']-v['at'])>=2.5 for v in chosen):
            chosen.append(event)
            if len(chosen)==3:break
    chosen.sort(key=lambda v:v['at'])
    count=result['sampling']['frames']
    fc.require(count>=2,'sample failed')
    answer=f'在 {a:.2f}–{b:.2f} 秒抽看了 {count} 帧。'
    answer+=('可先回看这些变化点，时间为估算值。' if chosen else '没发现明显变化，细微动作可能漏掉。')
    answer+='镜头晃动也会造成变化，未分析声音或人物。'
    return chosen,answer


def scoped_evidence(d,picks,blocked):
    """Send timing observations only for live, selected intervals to the local model."""
    result=[]
    for item in picks[:12]:
        if 'start' not in item:
            if d['mode']=='knowledge':
                result.append(item['label'])
            continue
        fc.require(item['id'].split('-')[0] not in blocked,'excluded')
        start,end=item['start'],item['end']
        times={}
        for turn in reversed(d.get('dialog',[])):
            for ev in turn.get('observations',[]):
                if (ev.get('metric')!='ocr' and not ev.get('invalid') and ev.get('sourceEpoch')==d.get('source') and d.get('source')
                    and ev.get('id')==item['id'] and start<=ev['at']<end):
                    times[ev['at']]=ev['label']
            if times:break
        result.append(dict(区间=f'{start}秒至{end}秒',
                           采样变化=[f'{at}秒{label}' for at,label in sorted(times.items())]))
    return result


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
    num=re.search('第([0-9]+)镜',text.translate(str.maketrans('一二三四五六七八九','123456789')))
    shot_index=None
    if not chosen and num:
        i=int(num[1])-1
        fc.require(0<=i<len(d.get('plan',[])),'unknown shot')
        shot_index=i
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
    words=text in ('找画面文字','识别画面文字','读画面上的字')
    presence=text in ('找人物入镜','找正脸','找正脸入镜')
    peaks=text in ("找局部运动","找动作峰值")
    if (peaks or presence or words or text in ('找画面变化','看看画面变化','找变化点')) and d['mode']!='knowledge':
        fc.require(len(selected)==len(picks)==1,'select source')
        fc.require(selected[0]['id'].split('-')[0] not in blocked,'excluded')
        events,answer=observe(p,d,selected[0],anchor,words=words,presence=presence,peaks=peaks)
        d.setdefault('dialog',[]).append(dict(user=text,answer=answer,observations=events,
            refs=[{k:selected[0][k] for k in ('id','start','end')}],engine='local-observation'))
        return dict(message='本机画面观察，未改变剪辑')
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
        return change(d,'redo' if text=='恢复' else 'undo',p)
    readonly=d['mode']=='knowledge' and discussion_only(text)
    if not readonly and text.startswith(('记下','记录','补充构思')):
        d['brief']=(d.get('brief','')+'\n'+text).strip()
        return dict(message='已记录到作品构思')
    advice=asks_for_advice(text)
    if not advice and d['mode']!='knowledge' and '原声' in text:
        if re.search('(?:别|不要|不用|不必|暂不|先不)(?:再)?(?:去掉|恢复|保留|删除)原声',text):
            return dict(message='已保持原有声音设置，未修改分镜')
        if ('恢复原声' in text or '保留原声' in text) and re.search('静音|去掉原声|删除|排除|剪短|缩短|换序|开头',text):
            raise ValueError('ambiguous')
    op=None if advice else re.search('不要用|排除|删除|去掉原声|静音|保留|开头|试剪|只用|缩短|剪短|换序|恢复原声|加到|加入|留用',text)
    answer=None
    provenance={}
    if op and d['mode']!='knowledge' and not media:raise ValueError('excluded')
    if op and media and d['mode']!='knowledge' and not re.search('不要静音|不要去掉|别',text):
        fc.require(selected or not chosen and ('试剪' in text or '换序' in text),'select source')
        ids={r['id'] for r in selected}
        fc.require(not any(k.split('-')[0] in blocked for k in ids) or '排除' in text,'excluded')
        old=[r for r in (d.get('plan') or media[:12]) if r['id'].split('-')[0] not in blocked]
        if shot_index is not None:
            fc.require(len(old)==len(d['plan']) and target not in blocked,'excluded')
            selected=[dict(old[shot_index])]
            ids={target}
        def matches(i,r):
            return i==shot_index if shot_index is not None else r['id'] in ids
        if shot_index is None and any(sum(r['id']==k for r in old)>1 for k in ids) and re.search('短|静音|原声|开头|删除',text):
            raise ValueError('ambiguous')
        rest=[dict(r) for i,r in enumerate(old) if not matches(i,r)]
        if '排除' in text or '删除' in text or '不要用' in text:plan=rest
        elif '换序' in text:plan=old[::-1]
        elif '静音' in text or '原声' in text or '短' in text:
            plan=[dict(r) for r in old]
            fc.require(ids<=set(r['id'] for r in old),'shot not selected')
            for i,r in enumerate(plan):
                if matches(i,r):
                    if '短' in text:
                        amount=re.search(r'短(?:了)?([0-9.]+)秒',text.translate(str.maketrans('一二三四五六七八九','123456789')))
                        delta=float(amount[1]) if amount else 1
                        fc.require(delta>0 and r['end']-delta>=r['start']+.3,'range')
                        r['end']=round(r['end']-delta,3)
                    elif '保留原声' in text or '恢复原声' in text:
                        fc.require(not by[r['id']]['mute'] and r['id'] not in silent,'sound protected')
                        r['mute']=False
                    elif '静音' in text or '去掉原声' in text:
                        r['mute']=True
                    else:
                        raise ValueError('ambiguous')
        elif '开头' in text:plan=selected+rest
        elif '加入' in text or '加到' in text:plan=rest+selected
        else:plan=selected or old
        fc.require(plan,'empty')
        plan=[dict(r,mute=True) if r['id'] in silent else r for r in plan]
        save_plan(d,plan)
        answer=f'本机分镜建议共 {len(plan)} 镜，请检查取舍。'
    else:
        provenance=ask(d,text,scoped_evidence(d,picks,blocked))
        answer=provenance.pop('answer')
        if provenance.get('grounding',{}).get('fallback'):
            d.setdefault('dialog',[]).append(dict(user=text,answer=answer,refs=chosen,anchor=anchor,engine=provenance))
            return dict(message='模型回答依据不足，显示本机提示，未修改分镜')
        # Never infer a request to replace a cut from the shape of a reply.
        draft_requested=re.search(r'大纲|分镜|旁白|讲稿|口播|脚本|写.{0,3}句|重写|拟稿',text)
        if d['mode']=='knowledge' and not (readonly or advice) and (not d.get('plan') or draft_requested):
            # Strip list markers only. A date or a quantity can open the spoken sentence.
            lines=[re.sub(r'^(?:[0-9]{1,2}[.、)）](?![0-9])|[-*] +)\s*','',s.strip())
                   for s in answer.splitlines() if s.strip()]
            if 2<=len(lines)<=6 and all(0<len(line)<=48 for line in lines):
                refs=[c['id'] for c in picks]
                metadata=dict(references=refs,evidence=evidence(d))
                if refs and all(re.fullmatch(r'b[0-9]+',k) for k in refs):
                    brief=d['brief'].splitlines()
                    cited=[brief[int(k[1:])].strip() for k in refs]
                    metadata['sources']=[hashlib.sha256(t.encode()).hexdigest() for t in cited]
                    # Don't silently replace narration with a bibliography or a different claim.
                    quantities=r'(?:[0-9]+(?:\.[0-9]+)?|[零一二两三四五六七八九十百千万亿]+)(?:秒|分钟|小时|次|人|%|％|倍|镜|年)'
                    supported=set(re.findall(quantities,'\n'.join(cited)))
                    if set(re.findall(quantities,answer))-supported:
                        d.setdefault('dialog',[]).append(dict(user=text,answer=answer,refs=chosen,
                                                             anchor=anchor,engine=provenance))
                        return dict(message='引用依据未覆盖稿中数字，已保留回答，未修改分镜')
                save_plan(d,[dict(id='idea'+str(i),label=line,start=0,end=4,mute=True,
                                  origin='local-R'+str(len(d.get('dialog',[]))+1),**metadata)
                             for i,line in enumerate(lines)])
    d.setdefault('dialog',[]).append(dict(user=text,answer=answer,refs=chosen,anchor=anchor,engine=provenance or 'local-command'))
    return dict(message='本机模型' if provenance else '本机指令')


def chapter_frames(imgs,title,plan,progress=None,*,previous=None,groups=None):
    from itertools import groupby
    from idea_frames import draw
    from picture_reuse import poster_renderer, poster_key, poster_group
    renderer=poster_renderer() if groups is not None else None
    frames=[]
    for _,items in groupby(plan,key=lambda s:s.get('chapter',1)):
        start=len(frames)
        labels=[s['label'] for s in items]
        key=poster_key(renderer,title,labels)
        blobs=poster_group(imgs.parent.parent,previous,key,len(labels)) if previous and renderer else None
        if blobs:
            for blob in blobs:
                path=imgs/f'idea-{len(frames)+1:03d}.jpg'
                with path.open('xb') as out:out.write(blob)
                frames.append(path)
        else:
            dest=imgs/('section-'+str(start))
            dest.mkdir()
            for image in draw(dest,title,labels):
                path=imgs/f'idea-{len(frames)+1:03d}.jpg'
                image.rename(path)
                frames.append(path)
            dest.rmdir()
        if groups is not None:
            groups[key]=[start+1,[fc.sha(f) for f in frames[start:]]]
        if progress:progress(len(frames))
    return frames


def check_units(doc):
    """Validate the same manuscript interpreter as preview, using only the shipped module."""
    groups={}
    for row in doc.get('plan',[]):
        if row.get('scene')=='units':
            groups.setdefault(row.get('chapter',1),[]).append(row)
    if not groups:return
    fc.require(doc.get('mode')=='knowledge' and not stale_shots(doc),'evidence')
    sources=doc.get('brief','').splitlines()
    for rows in groups.values():
        fc.require(len(rows)==6 and all(r.get('sources') for r in rows),'unit evidence')
        payload=json.dumps([r['label'] for r in rows],ensure_ascii=False)
        try:
            data=json.loads(sp.check_output(['node','-e',
                "require('./units-scene.js');process.stdout.write(JSON.stringify(globalThis.parseUnits(JSON.parse(require('fs').readFileSync(0,'utf8')))))"],
                cwd=HERE,input=payload.encode(),stderr=sp.DEVNULL,timeout=5))
        except (OSError,sp.SubprocessError,ValueError):
            raise ValueError('unit evidence') from None
        base,rate,left=data['base'],data['rate'],data['left']
        for row in rows[1:4]:
            cited=[sources[int(ref[1:])] for ref in row['references']]
            def valid(line):
                if not re.search(r'示例|举例|假设',line):return False
                if not re.search(rf'(?<![.0-9]){base}[×*]0[.]{10-rate}={left}(?![.0-9])',line):return False
                if re.search(r'\b10\.1126/science\.adh2586(?![A-Za-z0-9/])',line):
                    return rate==4 and left==18
                return bool(re.search(rf'质量评分提高{left}%',line) and
                            re.search(rf'用时减少{rate*10}%',line) and 'https://' in line)
            fc.require(any(valid(line) for line in cited),'unit evidence')


def check_ledger(doc):
    groups={}
    for row in doc.get('plan',[]):
        if row.get('scene')=='fridge':
            fc.require(row.get('references') and row.get('sources'),'evidence')
            groups.setdefault(row.get('chapter',1),[]).append(row['label'])
    if not groups:return
    fc.require(doc.get('mode')=='knowledge' and not stale_shots(doc),'evidence')
    try:
        sp.run(['node','-e',"require('./fridge-scene.js');JSON.parse(require('fs').readFileSync(0,'utf8')).forEach(globalThis.ledgerBeats)"],
               cwd=HERE,input=json.dumps(list(groups.values())).encode(),stderr=sp.DEVNULL,timeout=5,check=True)
    except (OSError,sp.SubprocessError):
        raise ValueError('ledger evidence') from None


def check_scene_sources(doc):
    """Do not silently attach the writing experiment to unrelated estimates."""
    check_units(doc)
    check_ledger(doc)
    sources=doc.get('brief','').splitlines()
    for row in doc.get('plan',[]):
        if row.get('scene')!='stopwatch':continue
        comparison=re.fullmatch(r'[^，。]{1,12}组，完成任务平均少花了([一二三四五六七八九])成时间。',row.get('label',''))
        if not comparison:continue
        fc.require(doc.get('mode')=='knowledge' and row.get('references') and row.get('sources')
                   and not stale_shots(doc),'evidence')
        fraction=comparison[1]
        percent='一二三四五六七八九'.index(fraction)*10+10
        pattern=rf'(?:平均用时|平均耗时|平均时间)(?:下降|减少|缩短)(?:{fraction}成|{percent}[%％])'
        fc.require(any(re.search(pattern,sources[int(ref[1:])]) for ref in row['references']),'evidence')
    shots=[r for r in doc.get('plan',[]) if r.get('scene')=='keys']
    marker=r'职业写作|工作中常见的写作任务'
    studies={r.get('chapter',1) for r in shots if re.search(marker,r['label'])}
    for row in shots:
        label=row['label']
        claim=bool(re.search('四成|40[%％]',label) and (row.get('chapter',1) in studies or
                   re.search('时间|用时|增加|多花|平均|减少|省了',label)))
        if not claim and (row.get('chapter',1) not in studies or
                          not re.search(marker+'|实验|秒表|桌上',label)):
            continue
        refs=row.get('references',[])
        digests=row.get('sources',[])
        cited=False
        for ref,digest in zip(refs,digests):
            if not re.fullmatch(r'b[0-9]{1,5}',ref):continue
            number=int(ref[1:])
            if number>=len(sources):continue
            line=sources[number].strip()
            if (hashlib.sha256(line.encode()).hexdigest()==digest
                and 'https://news.mit.edu/2023/study-finds-chatgpt-boosts-worker-productivity-writing-0714' in re.split(r'[。；，：\s]+',line)
                and '职业写作' in line and ('四成' in line or '40%' in line)):
                cited=True
        fc.require(cited and (not claim or (
            re.search(r'平均(?:省了四成时间|用时减少了四成)',label) and
            not re.search(r'没有|并非|不是|并不|未能|并未|增加|多花|多用|上涨|翻倍|[?？]',label))),'writing evidence')


def export(p,d,x):
    key=d['id']
    rev=x['revision']
    fc.require(rev and rev==d['revision'] and d['plan'],'stale')
    check_imports(p,d['plan'])
    if any(v.get('revision')==rev for v in d.get('versions',[])):
        return dict(message='此版已导出')
    fc.require(re.fullmatch('[a-f0-9]{10}',rev),'revision')
    foley=voice=False
    if d['mode']=='knowledge':
        fc.require(not stale_shots(d),'evidence')
        check_scene_sources(d)
        w=p/('idea-'+secrets.token_hex(4))
        w.mkdir()
        imgs=w/'frames'
        imgs.mkdir()
        def progress(count):
            fc.require(key not in CANCELLING,'interrupted')
            if p in RUNNING:
                fc.write(p/'render-status.json',dict(state='running',phase='encoding',
                    message=f"分镜底图已完成 {count}/{len(d['plan'])}。" if count<len(d['plan'])
                    else '底图已就绪，正在校验旁白与素材。'))
        groups={}
        frames=chapter_frames(imgs,d['title'],d['plan'],progress,
                              previous=(d.get('versions') or [None])[-1],groups=groups)
        lengths=[round((r['end']-r['start'])*30) for r in d['plan']]
        foley=all(r.get('foley') is True for r in d['plan'])
        voice=any(r.get('speech') or 'narrationImport' in r for r in d['plan'])
        if voice:
            import narration_local
            narration_local.write(p,imgs/'voice.wav',d['plan'],lengths)
        elif foley:
            import paper_foley
            paper_foley.write(imgs/'paper.wav',lengths)
        work=w/'work'
        work.mkdir()
        fc.write(work/'grant.json',dict(scope='local-preview',account='local_'+key,audio=foley or voice,root=str(imgs),evidence='local outline'))
        w=work
        fc.scan(w)
        rows=fc.catalog(w)[2]
        ids={r['rel']:k for k,r in rows.items()}
        shots=[dict(ref=ids[path.name],offset=0,frames=n,mute=True,chapter=shot.get('chapter',1),reason='outline') for path,n,shot in zip(frames,lengths,d['plan'],strict=True)]
        for shot,row in zip(shots,d['plan'],strict=True):
            if row.get('scene') in _DRAWINGS:
                if row.get('artCue'):shot['artCue']=row['artCue']
                shot.update(scene=row['scene'],sceneCopy=row['label'],
                            sceneVersion=row.get('sceneVersion') or fc.sha(HERE/(row['scene']+'-scene.js')))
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
            if grant.get('progressive'):
                fc.require(m.get('state')=='ready' and fc.catalog(w)[2][m['ref']].get('digest'),'verifying')
            fc.require(m['ref'] not in blocked and (r['mute'] or d.get('audio') is True and m['sound'] and r['id'] not in silent),'excluded')
            a,b=round(r['start']*30),round(r['end']*30)
            fc.require(m['first']<=a<b<=m['last'],'outside')
            shots.append(dict(ref=m['ref'],offset=a,frames=(b-a)//3*3,mute=r['mute'],chapter=1,reason='confirmed storyboard'))
            if r.get('limitPeak') and not r['mute']:shots[-1]['limitPeak']=True
    edit=dict(collection=d['mode'],account='local_'+key,grant=fc.sha(w/'grant.json'),
              discovery=fc.sha(w/'discovery.json'),shots=shots,intent=d['brief'])
    if foley or voice:
        name='voice.wav' if voice else 'paper.wav'
        edit['soundtrack']=dict(ref=ids[name],sha256=fc.sha(imgs/name),
            purpose='local approved narration' if 'narrationImport' in d['plan'][0] else 'local preset narration' if voice else 'local paper foley',offset=0,
            segments=[dict(start=0,end=sum(lengths)/30,lead='voice' if voice else 'music',gap=10)])
    if voice and d.get('versions') and d['plan'][0].get('narrationImport'):
        previous=d['versions'][-1]
        prior=previous.get('voiceProof') or []
        if (len(prior)==len(d['plan']) and
                all(a.get('id')==b['id'] for a,b in zip(prior,d['plan'])) and
                any(a.get('narrationImport')==b['narrationImport'] for a,b in zip(prior,d['plan']))):
            gain=previous.get('voiceGainDB')
            if type(gain) in (int,float) and -100<=gain<=0:
                edit['soundtrack']['previousGainDB']=gain
    fc.check(w,edit)
    target=w/('cut-'+secrets.token_hex(5))
    src=target.with_suffix('.json')
    fc.write(src,edit)
    # Browser rendering is forbidden in review-encode. Keep the native heavy guard intact.
    native=any('sceneCopy' in shot for shot in shots)
    cached=False
    if native:
        from illustrated_chapter import prepare
        cached=prepare(target,edit,probe_only=True)
    profile=['heavy'] if native and not cached else ['review-encode','--adaptive-review']
    cmd=[sys.executable,'tools/run-resource-bounded.py','--profile',*profile,'--allow-windows-paging',
         '--observe-cache-disk-only','--cache','var/main-transfer/NL-019/cache','--log',str(target)+'.resources',
         '--',sys.executable,'-B',HERE/'studio_director.py',w,src,target]
    if cached:cmd.append('--cached-only')
    movie=target/('mix.mp4' if foley or voice or any(s.get('limitPeak') for s in shots) else 'openfilm/export.mp4')
    attempt=dict(revision=rev,context=publication_context(p,d),source=str(target.relative_to(p)),shotCount=len(shots),
                 edit=fc.sha(src),output=str(movie.relative_to(target)))
    if d['mode']=='knowledge':attempt['paperGroups']=groups
    with target.with_suffix('.log').open('xb') as log:
        fc.require(key not in CANCELLING,'interrupted')
        while True:
            fc.require(key not in CANCELLING,'interrupted')
            # The resource supervisor can outlive the UI server. Retain the same
            # flock until it exits so reopening cannot start a second export.
            if p in RUNNING:
                fc.write(p/'render-status.json',dict(state='running',phase='encoding',**attempt,message='正在处理镜头和合成，完成后将核验导出。'))
            writer=x.get('_writer')
            proc=sp.Popen(cmd,cwd=HERE.parents[2],stdout=log,stderr=log,start_new_session=True,
                          pass_fds=(writer.fileno(),) if writer is not None else ())
            ACTIVE[key]=proc
            if key in CANCELLING:cancel(key)
            try:
                _SHOT_PROGRESS[p]=(target,len(shots))
                if native:_ART_PROGRESS[p]=art_progress(target,shots)
                code=proc.wait()
            finally:
                _SHOT_PROGRESS.pop(p,None)
                _ART_PROGRESS.pop(p,None)
                ACTIVE.pop(key,None)
            if code==0:break
            resource=Path(str(target)+'.resources')
            # Only retry a guard refusal before launch, never a child exit 75.
            event={}
            if resource.is_file():
                with resource.open() as stream:
                    for line in stream:event=json.loads(line)
            heavy_wait=(native and code==3 and event.get('event')=='preflight'
                        and event.get('blocked')==['WSL_MEMORY_RESERVE'])
            if not heavy_wait and (code!=75 or event.get('event')!='deferred'):
                if 'OWNED_TREE_RSS_LIMIT' in event.get('resource_stop',[]):
                    raise ValueError('render memory limit')
                if any(r.startswith('WSL_MEMORY_') for r in event.get('resource_stop',[])):
                    raise ValueError('memory busy')
                if native and any(r.get('scene') in _DRAWINGS and r.get('sceneVersion') and
                                  fc.sha(HERE/(r['scene']+'-scene.js'))!=r['sceneVersion']
                                  for r in d['plan']):
                    raise ValueError('scene changed')
                raise ValueError('export')
            fc.write(p/'render-status.json',dict(state='running',phase='waiting',
                     message='启动前内存压力升高，稍后自动继续。'))
            for _ in range(5):
                fc.require(key not in CANCELLING,'interrupted')
                time.sleep(1)
            fc.check(w,edit)
            fc.write(p/'render-status.json',dict(state='running',phase='encoding',message='重新检查导出条件。'))
    cover=target/'cover-wide/cover.jpg'
    fc.check(w,edit)
    # A prior attempt can have published its verified cover before interruption.
    existing=p.parent/EXPORT/(rev+'.jpg')
    if x.get('_prior_cover') and not absent(existing) and fc.sha(plain(existing))==x['_prior_cover']:
        cover=existing
    # Register the verified render before publishing either of its two files.
    ticket=dict(state='running',phase='registering',**attempt,message='正在登记成片和封面。',
                hashes=[fc.sha(f) for f in (cover,movie)])
    fc.write(p/'render-status.json',ticket)
    result=publish(p,d,target,cover,movie)
    if d['mode']=='knowledge':d['versions'][-1]['paperGroups']=groups
    return result


def publication_context(p,d):
    view=[d['id'],d['revision'],d['mode'],d['plan'],evidence(d),notes_key(p),d.get('audio'),d.get('source')]
    return hashlib.sha256(json.dumps(view,sort_keys=True).encode()).hexdigest()


def completed_worker(p,ticket):
    # A worker can outlive its HTTP host. Never guess by directory age or size.
    try:
        name=ticket['source']
        if not re.fullmatch(r'(?:idea-[a-f0-9]{8}/work|source-[a-f0-9]+)/cut-[a-f0-9]{10}',name):
            return None
        dest=relative(p,name)
        proof=fc.read(plain(dest/'render-complete.json'))
        if proof['edit']!=ticket['edit'] or proof['output']!=ticket['output']:return None
        with plain(dest.with_suffix('.resources')).open('rb') as stream:
            stream.seek(max(0,os.fstat(stream.fileno()).st_size-4096))
            finished=json.loads(stream.read().splitlines()[-1])
        if finished.get('event')!='finished' or finished.get('exit_code')!=0 or finished.get('resource_stop')!=[]:
            return None
        hashes=proof['hashes']
        if isinstance(hashes,list) and len(hashes)==2 and all(re.fullmatch('[a-f0-9]{64}',v) for v in hashes):
            return hashes
    except (IndexError,AttributeError,KeyError,ValueError,OSError,TypeError):
        return None


def resume_publication(p,d,ticket):
    fc.require(re.fullmatch('[a-f0-9]{10}',d['revision']) and ticket.get('context')==publication_context(p,d),'stale')
    idea=d['mode']=='knowledge'
    prefix=r'idea-[a-f0-9]{8}/work' if idea else r'source-[a-f0-9]+'
    fc.require(re.fullmatch(prefix+r'/cut-[a-f0-9]{10}',ticket['source']),'collision')
    target=relative(p,ticket['source'])
    w=target.parent
    src=plain(target.with_suffix('.json'))
    fc.require(fc.sha(src)==ticket['edit'],'stale')
    if idea:check_scene_sources(d)
    else:
        fc.require(w==relative(p,d['source']),'stale')
        grant=fc.read(plain(w/'grant.json'))
        fc.require(grant.get('owner')==d['id'],'unregistered workspace')
        roots(w,grant)
    fc.check(w,fc.read(src))
    fc.require(ticket['output'] in ('mix.mp4','openfilm/export.mp4'),'collision')
    cover=target/'cover-wide/cover.jpg'
    existing=p.parent/EXPORT/(d['revision']+'.jpg')
    if not absent(existing) and fc.sha(plain(existing))==ticket['hashes'][0]:
        cover=existing
    movie=target/ticket['output']
    if (absent(cover) or absent(movie) or
            [fc.sha(plain(f)) for f in (cover,movie)]!=ticket['hashes']):
        # Fail this request. Only a subsequent explicit retry may re-render.
        fc.write(p/'render-status.json',dict(state='failed',phase='invalidated',
                 revision=d['revision'],context=ticket['context'],coverHash=ticket['hashes'][0],message='中间产物缺失或已变化，重试将重新渲染。'))
        raise ValueError('changed movie')
    result=publish(p,d,target,cover,movie)
    if idea and ticket.get('paperGroups'):d['versions'][-1]['paperGroups']=ticket['paperGroups']
    return result


def publish(p,d,target,cover,movie):
    check_imports(p,d['plan'])
    rev=d['revision']
    folder=p.parent/EXPORT
    folder.mkdir(exist_ok=True)
    plain(folder)
    files=[]
    fc.require(movie.stat().st_size and cover.stat().st_size,'export')
    analysis=None
    if d['mode']=='knowledge':
        from picture_reuse import record
        analysis=record(target)
    manifest=target/'manifest.json'
    manifest_sha=None if absent(manifest) else fc.sha(plain(manifest))
    fc.require(d['id'] not in CANCELLING,'interrupted')
    EXPORTING.discard(d["id"])  # publishing is no longer interruptible
    for origin in (cover,movie):
        dest=folder/(rev+origin.suffix)
        if dest.exists():fc.require(fc.sha(plain(dest))==fc.sha(origin),'collision')
        else:
            tmp=folder/('.'+secrets.token_hex(10)+'.part')
            try:
                with tmp.open('xb') as out,origin.open('rb') as stream:shutil.copyfileobj(stream,out)
                fc.require(fc.sha(tmp)==fc.sha(origin),'incomplete')
                check_imports(p,d['plan'])
                os.link(tmp,dest)
            finally:tmp.unlink(missing_ok=True)
        files.append(str(dest.relative_to(p.parent)))
    d.setdefault('versions',[]).append(dict(title='试剪 '+rev,path=files[1],cover=files[0],sha=fc.sha(movie),revision=rev,
                                           source=str(target.relative_to(p))))
    if any('narrationImport' in r for r in d['plan']):
        d['versions'][-1]['voiceProof']=copy.deepcopy(d['plan'])
        report=target/'mix.json'
        if not absent(report):
            gain=fc.read(plain(report)).get('gainDB')
            if type(gain) in (int,float) and -100<=gain<=0:
                d['versions'][-1]['voiceGainDB']=gain
    if manifest_sha:d['versions'][-1]['manifestSha']=manifest_sha
    if analysis:d['versions'][-1]['pictureAnalysis']=analysis
    return dict(message='成片和封面已保存到叙镜导出')


if __name__=='__main__':
    from folder_cover import cover
    cache_only=sys.argv[4:]==['--cached-only']
    fc.require(len(sys.argv)==4 or cache_only,'arguments')
    w,src,dest=map(Path,sys.argv[1:4])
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
    previous=None
    if w.name=='work':
        doc=fc.read(plain(base/'project.json'))
        if doc['mode']=='knowledge' and doc.get('versions'):
            previous=doc['versions'][-1]
    fc.run(w,fc.read(src),dest,cache_only=cache_only,previous=previous)
    doc=fc.read(base/'project.json')
    design=doc['mode']
    if design=='knowledge' and doc['plan'][0].get('scene') in ('history','review','keys','door','dispatch','bamboo','stopwatch','parcel'):
        design=doc['plan'][0]['scene']
    cover(dest,doc['title'][:16 if design in ('history','review','keys','door','dispatch','bamboo','stopwatch','parcel') else 10],design,0,offline_svg=True)

    # Only persist a completion proof. Registration remains under the studio lock.
    attempt=fc.read(plain(base/'render-status.json'))
    if attempt.get('source')==str(dest.relative_to(base)) and attempt.get('output') in ('mix.mp4','openfilm/export.mp4'):
        outputs=(dest/'cover-wide/cover.jpg',dest/attempt['output'])
        fc.write(dest/'render-complete.json',dict(edit=fc.sha(src),output=attempt['output'],
                 hashes=[fc.sha(plain(file)) for file in outputs]))
