"""Bridge explicit, adopted operations to local-only creative preferences.

配方台账只属于本作品：doc 的编号与台账里的 project 标记不一致就拒绝，不跨作品带出。
撤销只接受整句「撤销配方」，不会重新启用已撤权的配方，候选编号也不回退。
提炼只认命令句指定的那一章，并且要求当前分镜仍然照做，撤权或损坏的记录一律不带出。
"""
import hashlib
from pathlib import Path
import copy
import re
from director_recipes import apply_command, active_constraints, used_candidate_number

from visual_methods import RULES, DRAWINGS, BY_METHOD, STYLE_SENTENCE
UNDO_SENTENCE=re.compile(r'^(?:撤销|撤回)\s*配方$')
UNDO_KEEP=5
MEANING=('recipes','candidates','history','candidate_seq')


def _rows(plan):
    """镜头表必须是全字典的非空列表；缺行、混入非字典或不是列表都算无法核对。"""
    if not isinstance(plan,list) or not plan:return None
    return plan if all(isinstance(r,dict) for r in plan) else None


def _chapter(row):
    number=row.get('chapter',1)
    return number if isinstance(number,int) and not isinstance(number,bool) else None


def _drawn(rows,number,kind):
    """只认命令指定的那一章：该章必须存在，且整章都是同一种画法。"""
    group=[r for r in rows if _chapter(r)==number]
    return bool(group) and all(r.get('scene')==kind for r in group)


def _retained(rows,current,number,kind):
    """Follow a whole chapter through renumbering, never an unrelated replacement."""
    if not _drawn(rows,number,kind):return False
    group=[r for r in rows if _chapter(r)==number]
    if all('id' not in r for r in group):
        return group==[r for r in current if _chapter(r)==number]
    keys=[(r.get('id'),r.get('origin')) for r in group]
    if not all(isinstance(k,str) and k for k,_ in keys):return False
    starts=[_chapter(r) for r in current if (r.get('id'),r.get('origin'))==keys[0]]
    if len(starts)!=1 or not starts[0] or not _drawn(current,starts[0],kind):return False
    return keys==[(r.get('id'),r.get('origin')) for r in current if _chapter(r)==starts[0]]


def _voiced(rows):
    return all(r.get('speech') for r in rows)


def _quiet(rows):
    return all(r.get('mute') and not r.get('speech') for r in rows)


def adopted(doc):
    """只提炼本作品真实采用、且当前分镜仍然照做的做法。

    真实采用：该轮 state 为 apply、engine 为 local-command、用户整句就是命令句，
    并且那一轮的分镜确实把命令指定的那一章整章改成了该画法。
    仍然照做：当前分镜中同组镜头仍是该画法，允许精剪重排章号。分镜被撤销、覆盖、删除或改回
    纸面插画后都不再提炼；当前分镜无法核对时一律不提炼，绝不按旧记录带出。
    """
    if not isinstance(doc,dict):return []
    dialog=doc.get('dialog')
    if not isinstance(dialog,list):return []
    current=_rows(doc.get('plan'))
    if current is None:return []
    found={}
    for i,t in enumerate(dialog,1):
        if not isinstance(t,dict):continue
        if t.get('state')!='apply' or t.get('engine')!='local-command':continue
        text=t.get('user')
        rows=_rows(t.get('plan'))
        if not isinstance(text,str) or rows is None:continue
        kind=None
        style=STYLE_SENTENCE.fullmatch(text)
        if style:
            number=int(style.group(1))
            kind=DRAWINGS.get(style.group(2))
            if kind and not _retained(rows,current,number,kind):kind=None
        elif (peak:=re.fullmatch(r'第([1-9][0-9]{0,2})镜原声限峰',text.strip().rstrip('。！'))):
            pos=int(peak[1])-1
            if (doc.get('audio') is True and doc.get('mode')!='knowledge'
                    and pos<min(len(rows),len(current)) and rows[pos]==current[pos]
                    and current[pos].get('limitPeak') is True and current[pos].get('mute') is False):
                kind='field_peak'
        elif text=='加入本机旁白' and _voiced(rows) and _voiced(current):kind='voice'
        elif text=='去掉纸页拟音' and _quiet(rows) and _quiet(current):kind='quiet'
        if kind:
            purpose,trigger,counter=RULES[kind]
            version='1'
            if kind in BY_METHOD:
                versions={r.get('sceneVersion') for r in rows if _chapter(r)==number
                          and isinstance(r.get('sceneVersion'),str)}
                if versions:
                    if len(versions)!=1:continue
                    version=drawing_version(kind,versions.pop())
                    if not version:continue
            found[kind]=dict(id='d'+str(i),source='本作品已采用 R'+str(i),version=version,purpose=purpose,
                             trigger=trigger,counter=[counter],method=kind,verify='先看差异，再确认采用')
    return list(found.values())


def _foreign(doc,book):
    """台账记着作品编号时必须与当前作品一致；无法核对归属就拒绝。"""
    if 'account' in doc or 'account' in book:
        account=doc.get('account')
        if not isinstance(account,str) or not re.fullmatch(r'[a-z][a-z0-9_]{0,39}',account):
            return 'account'
        if book and (book.get('account')!=account or not book.get('project')):
            return 'account'
        if not isinstance(doc.get('id'),str) or not doc['id']:
            return 'account'
    marked=book.get('project')
    if not (isinstance(marked,str) and marked):return None
    owner=doc.get('id')
    if not (isinstance(owner,str) and owner):return marked
    return None if marked==owner else marked


def _stamp(doc,book):
    owner=doc.get('id')
    if isinstance(owner,str) and owner:book['project']=owner
    if 'account' in doc:book['account']=doc['account']


def owns_book(doc,book):
    return bool(isinstance(book,dict) and doc.get('id') and book.get('project')==doc['id']
                and not _foreign(doc,book))


def _note(doc,text,answer):
    doc.setdefault('dialog',[]).append(dict(user=text,answer=answer,refs=[],engine='local-command'))


def _stack(book):
    stack=book.get('undo')
    return [s for s in stack if isinstance(s,dict)] if isinstance(stack,list) else []


def _undo(doc,book,text):
    if not UNDO_SENTENCE.match(text.strip()):
        return dict(message='撤销只接受整句：撤销配方。')
    stack=_stack(book)
    if not stack:
        return dict(message='没有可撤销的配方改动。')
    previous=stack[-1]
    if _foreign(doc,previous):return dict(message="撤销记录属于另一作品或账号不符，未改动。")
    current=book.get('recipes') if isinstance(book.get('recipes'),dict) else {}
    restored=previous.get('recipes') if isinstance(previous.get('recipes'),dict) else {}
    for rid in sorted(restored):
        now=current.get(rid)
        if isinstance(now,dict) and now.get('status')=='disabled' and isinstance(restored[rid],dict) \
                and restored[rid].get('status')!='disabled':
            return dict(message='%s 已撤权，撤销不会重新启用。' % rid)
    new=copy.deepcopy(previous)
    new['candidate_seq']=max(used_candidate_number(book),used_candidate_number(previous))
    rest=stack[:-1]
    if rest:new['undo']=rest
    else:new.pop('undo',None)
    _stamp(doc,new)
    doc['recipeBook']=new
    _note(doc,text,'已撤销上一步配方改动。')
    return dict(message='已撤销上一步配方改动。')


def drawing_version(method,scene=None):
    if not isinstance(method,str) or method not in BY_METHOD:return None
    try:blob=Path(__file__).with_name(method+'-scene.js').read_bytes()
    except OSError:return None
    if scene is not None and hashlib.sha256(blob).hexdigest()!=scene:return None
    digest=hashlib.sha256(blob)
    for value in (method,*RULES[method]):
        digest.update(b'\0'+value.encode())
    return digest.hexdigest()[:16]


def matches(doc,record):
    """Compare legacy imported pins and local decision snapshots without executing an old script."""
    if not isinstance(record,dict):return False
    method=record.get('method')
    if not isinstance(method,str):return False
    if method not in BY_METHOD:return True
    version=record.get('version')
    current=drawing_version(method)
    if not current:return False
    if version==current:return True
    source=record.get('source','')
    if version!='1':return False
    # Legacy local decisions were labelled 1. Verify against the recorded scene if available.
    origin=re.fullmatch(r'本作品已采用 R([1-9][0-9]{0,5})',str(source))
    if not origin:return False
    n=int(origin[1])
    turns=doc.get('dialog',[])
    if not isinstance(turns,list) or n>len(turns) or not isinstance(turns[n-1],dict):return False
    turn=turns[n-1]
    style=STYLE_SENTENCE.fullmatch(str(turn.get('user','')))
    if turn.get('state')!='apply' or turn.get('engine')!='local-command':return False
    if not style or DRAWINGS.get(style[2])!=method:return False
    rows=_rows(turn.get('plan')) or []
    group=[r for r in rows if _chapter(r)==int(style[1])]
    return bool(group) and all(r.get('scene')==method and
        ('sceneVersion' not in r or (isinstance(r['sceneVersion'],str) and
         drawing_version(method,r['sceneVersion'])==current)) for r in group)


def handle(doc,text):
    incoming=re.fullmatch(r'导入画法 (.+?) v1-([a-f0-9]{16})',text)
    if text.startswith('导入画法') and not incoming:
        return dict(message='仅接受完整的内置画法指令，请重新取出。')
    if not incoming and '配方' not in text and not re.fullmatch(r'(?:确认安装|预览|试用|禁用|更新|回滚|查询)\s*[rc]\d{1,4}',text):
        return
    if re.search(r'禁用|更新|回滚|升级|停用|关掉|退回|恢复',text) and not re.fullmatch(
            r'(?:禁用|更新|回滚)\s*(?:配方\s*)?r\d{1,4}',text):
        return dict(message='未改动配方。请单独输入禁用、更新或回滚以及编号。')
    if not isinstance(doc.get('dialog', []), list):
        return dict(message='对话记录已损坏，未改动配方。')
    stored=doc.get('recipeBook')
    if stored is not None and not isinstance(stored,dict):
        return dict(message='本作品配方台账已损坏，未改动。')
    book=copy.deepcopy(stored) if isinstance(stored,dict) else {}
    if any(not isinstance(book.get(key,{}),dict) for key in ('recipes','candidates','history')):
        return dict(message='本作品配方台账已损坏，未改动。')
    if _foreign(doc,book):
        return dict(message='配方台账属于另一作品或账号不符，未改动。')
    if re.search('撤销|撤回',text):
        return _undo(doc,book,text)
    state=copy.deepcopy(book)
    state.update(scope='work',decisions=adopted(doc),approved_tools=[])
    check=re.fullmatch(r'检查配方 (r[1-9][0-9]{0,3})',text)
    if check:
        rid=check[1]
        row=state.get('recipes',{}).get(rid)
        if not isinstance(row,dict) or row.get('status')!='active' or row.get('scope')!='work' or row.get('id')!=rid:
            return dict(message='需要本作品已启用的画法。')
        method=row.get('method')
        version=drawing_version(method)
        if not version or not row.get('source') or doc.get('mode')!='knowledge':
            return dict(message='当前没有可核对的本机画法。')
        if matches(doc,row):return dict(message='画法与本机版本一致。')
        purpose,trigger,counter=RULES[method]
        state['decisions']=[dict(id='refresh-'+rid,source=row['source'],version=version,
            purpose=purpose,trigger=trigger,counter=[counter],method=method,
            verify='仅供本作品更新，试用后另行确认改片')]
    if incoming:
        name=incoming[1]
        kind=DRAWINGS.get(name)
        if not kind or doc.get('mode')!='knowledge' or not doc.get('id'):
            return dict(message='只能在观点作品中导入内置画法。')
        if transfer_command(name)!=text:
            return dict(message='内置版本已变化，未导入。请重新预览画法。')
        purpose,trigger,counter=RULES[kind]
        state['decisions']=[dict(id='builtin-'+kind,source='内置画法 '+name,version=incoming[2],
                                 purpose=purpose,trigger=trigger,counter=[counter],method=kind,
                                 verify='仅本片，先试用指定章节，再确认差异')]
    # An obsolete candidate must not block a later, current update of the same method.
    if text.startswith('更新'):
        candidates=state.get('candidates',{})
        for cid,candidate in list(candidates.items()):
            if (isinstance(candidate,dict) and candidate.get('method') in DRAWINGS.values()
                    and not matches(doc,candidate)):
                del candidates[cid]
    paused={}
    if text.startswith(('查看','查询','试用','预览')):
        for rid,row in state.get('recipes',{}).items():
            if (isinstance(row,dict) and row.get('status')=='active' and
                    row.get('method') in DRAWINGS.values() and not matches(doc,row)):
                paused[rid]=book['recipes'][rid]
                row['status']='outdated'
    result=apply_command(state,'提炼配方' if incoming or check else text)
    if text.startswith('更新'):
        for cid,candidate in book.get('candidates',{}).items():
            if cid not in candidates:
                result['recipes'].setdefault('candidates',{}).setdefault(cid,candidate)
    if check:
        options=result['recipes'].get('candidates',{})
        cid=next((k for k,v in options.items() if isinstance(v,dict) and
                  v.get('source')==row['source'] and v.get('version')==version),None)
        if cid:
            result['message']=f'已备好新版候选 {cid}。请先发送「预览 {cid}」，再决定是否「更新 {rid}」。旧镜头保持原样。'
    if incoming and result['message'].startswith('已提炼候选'):
        result['message']=result['message'].replace('已提炼候选','已导入候选')
    if not result:return dict(message='可以说「把已采用的决定提炼成配方」或「查看配方」。')
    after=result['recipes']
    if not isinstance(after,dict):return dict(message='配方状态结构无效，未改动。')
    for rid,original in paused.items():
        after['recipes'][rid]=original
        result['message']+=f' {rid} 版本不一致，已暂停使用。请发送「检查配方 {rid}」。'
    for rid,row in after.get('recipes',{}).items():
        if (row!=book.get('recipes',{}).get(rid) and isinstance(row,dict) and
                row.get('status')=='active' and row.get('method') in DRAWINGS.values()
                and not matches(doc,row)):
            if text.startswith('回滚'):
                result['message']=f'已回滚 {rid}。旧画法已不在本机，已保留历史记录，暂不可试用。'
            else:return dict(message='画法版本已变化，未安装或更新。请重新获取候选。')
    after.pop('decisions',None)
    _stamp(doc,after)
    stack=_stack(book)
    if any(after.get(k)!=book.get(k) for k in MEANING):
        stack=(stack+[copy.deepcopy({k:v for k,v in book.items() if k!='undo'})])[-UNDO_KEEP:]
    if stack:after['undo']=stack
    else:after.pop('undo',None)
    doc['recipeBook']=after
    _note(doc,text,result['message'])
    return dict(message=result['message'])


def context(doc):
    book=doc.get('recipeBook')
    if not isinstance(book,dict) or _foreign(doc,book):return []
    rows=book.get('recipes')
    if not isinstance(rows,dict):return []
    return active_constraints(dict(book,recipes={k:v for k,v in rows.items() if matches(doc,v)}))


def transfer_command(name):
    # Public built-in identifiers only. Never copy project fields or evaluate input.
    method=DRAWINGS[name]
    version=drawing_version(method)
    if not version:raise ValueError('drawing unavailable')
    return f'导入画法 {name} v1-{version}'
