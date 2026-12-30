"""Only a separately approved public prompt reaches the fixed Windows bridge."""
from pathlib import Path
import json
import re
import subprocess
import time

SCRIPT = Path(__file__).resolve().parents[3] / 'tools/windows/Director-Public.ps1'


def public_request(x):
    provider = x.get('provider')
    text = x.get('publicPrompt')
    if (provider not in ('minimax', 'deepseek','codex') or x.get('approvedPublic') is not True
            or not isinstance(text, str) or not 0 < len(text.strip()) <= 1600 or len(text)>1600
            or re.search(r'(?i)sk-|://|[a-z]:[\\/]|[/\\]|data:|@|[\x00-\x08]', text)):
        raise ValueError('public scope')
    if re.match(r'^(?:确认安装|导入画法|取出画法|取出声音处理|查看配方|撤销配方|预览画法|检查长片|找画法|把已采用的决定提炼成配方|第[0-9]+[章节镜]试用配方|(?:预览|更新|试用|禁用|回滚)\s*[rc]\d)', text.strip()):
        raise ValueError('public scope')
    return dict(provider=provider, prompt=text.strip(), scope='redacted-public')


def with_history(dialog, request, ids):
    """Only reconstruct the explicit ordered selection. Never ingest client history."""
    if not isinstance(ids,list) or len(ids)>3 or not all(isinstance(i,str) and
            re.fullmatch(r'[a-zA-Z0-9_-]{12,80}',i) for i in ids) or len(set(ids))!=len(ids):
        raise ValueError('public scope')
    if not ids:
        return request
    turns=[t for t in dialog if t.get('requestId') in ids]
    if [t['requestId'] for t in turns]!=ids:
        raise ValueError('stale')
    history=[]
    for t in turns:
        engine=t.get('engine')
        if (not isinstance(engine,dict) or engine.get('provider')!=request['provider']
                or t.get('refs')!=[] or t.get('anchor') is not None):
            raise ValueError('public scope')
        for role,field in [('user','user'),('assistant','answer')]:
            item=public_request(dict(approvedPublic=True,provider=request['provider'],publicPrompt=t.get(field)))
            history.append(dict(role=role,content=item['prompt']))
    return dict(request,history=history)


def ask_public(request, active, key):
    if request["provider"]=="codex":raise ValueError("codex unavailable")
    script = subprocess.check_output(['wslpath','-w',str(SCRIPT)],text=True).strip()
    start=time.monotonic()
    proc = subprocess.Popen(['powershell.exe','-NoProfile','-NonInteractive','-File',script],
                            stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                            start_new_session=True)
    active[key]=proc
    try:
        raw,_=proc.communicate((json.dumps(request)+'\n').encode(),timeout=60)
        try:
            events=[json.loads(line) for line in raw.splitlines() if line.strip()]
        except (ValueError, RecursionError):
            raise ValueError('provider unavailable') from None
        if not events or any(not isinstance(e,dict) for e in events):
            raise ValueError('provider unavailable')
        # Only allow the Windows bridge's delta* -> one final receipt.
        # A trailing "done" must never override an earlier failed turn.
        for event in events:
            if 'error' in event:
                code=event['error']
                reason={'429':'limit','401':'auth','403':'auth','length':'length',
                        'budget':'budget','incomplete':'incomplete'}.get(str(code),'unavailable')
                raise ValueError('provider '+reason)
        final=events[-1]
        if (proc.returncode or final.get('done') is not True or 'delta' in final
                or not isinstance(final.get('model'),str) or not final['model'].strip()
                or any(set(e)!={'delta'} or not isinstance(e['delta'],str) for e in events[:-1])):
            raise ValueError('provider unavailable')
        content=''.join(e['delta'] for e in events[:-1])
        # Timing is at the provider bridge, not the time to interactive display.
        first=events[-1].get('firstContentMs')
        elapsed=round((time.monotonic()-start)*1000)
        if type(first) is not int or not 0<=first<=elapsed or '<think>' in content:
            first=None
        content=re.sub(r'<think>.*?</think>', '',content,flags=re.S).strip()
        if not content or '<think>' in content:
            raise ValueError('provider unavailable')
        return dict(answer=content,provider=request['provider'],model=events[-1]['model'],
                    tokens=events[-1].get('tokens'),chunks=len(events)-1,
                    first_content_ms=first,wall_ms=elapsed)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()
        raise ValueError('provider timeout') from None
    finally:
        active.pop(key,None)


def public_turn(d,x,active):
    """Read-only turn. Keep an in-project receipt but never serialize the project to a provider."""
    request=public_request(x)
    rid=x.get('requestId')
    if not isinstance(rid,str) or not re.fullmatch(r'[a-zA-Z0-9_-]{12,80}',rid):
        raise ValueError('public scope')
    if x.get('refs') or x.get('anchor') or x.get('text','').strip()!=request['prompt']:
        raise ValueError('public scope')
    ids=x.get('publicHistoryIds',[])
    for turn in d.get('dialog',[]):
        if turn.get('requestId')==rid:
            if turn.get('publicHistoryIds',[])!=ids or turn['user']!=request['prompt'] or turn['engine']['provider']!=request['provider']:
                raise ValueError('stale')
            return dict(message='已保留原回答，不重复请求')
    request=with_history(d.get('dialog',[]),request,ids)
    if request['provider']=='codex':
        import codex_session
        result=codex_session.ask(request,active,d['id'])
    else:
        result=ask_public(request,active,d['id'])
    reply=result.pop('answer')
    d.setdefault('dialog',[]).append(dict(user=request['prompt'],answer=reply,requestId=rid,
        engine=result,publicHistoryIds=ids,refs=[],anchor=None,revision=d.get('revision','')))
    return dict(message='公开讨论 · 未修改作品')
