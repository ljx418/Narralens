"""Bridge explicit, adopted operations to local-only creative preferences.

配方台账只属于本作品：doc 的编号与台账里的 project 标记不一致就拒绝，不跨作品带出。
撤销只接受整句「撤销配方」，不会重新启用已撤权的配方，候选编号也不回退。
提炼只认命令句指定的那一章，并且要求当前分镜仍然照做，撤权或损坏的记录一律不带出。
"""
import copy
import re
from director_recipes import apply_command, active_constraints, used_candidate_number

RULES={
 'parcel':('用地址签与复写单比较核对和照抄','组织效率评论与假设演绎','演绎订单不代指真实企业事件'),
 'stopwatch':('拆开内部决策和外部等待，用双表标示时间差','组织效率评论与假设演绎','不用表针位置虚构真实耗时'),
 'bamboo':('从实物细节展开，区分考古证据和制度解释','里耶简牍和县制研究','不把意象画面当出土原物'),
 'dispatch':('让纸鸟追随文书路径，逐步揭示地方层级变化','比较历史制度的沿革','没有史料支撑时不标注层级'),
 'door':('让门缝的光与鞋带的动作提示选择','门口与桌前之间的生活故事','没有相应场景或隐喻时不用'),
 'keys':('以钥匙串和剪纸动作讲选择成本','夜班与取舍故事','非职场故事不使用'),
 'mail':('邮件改稿用连续编辑窗，按句揭示改动','同一封邮件的取舍','脱离邮件场景不使用'),
 'time':('时间线改用时间账画法，逐段标出先后与时长','需要交代先后顺序与跨度','没有时间依据的段落不使用'),
 'history':('背景交代改用历史图解，按来龙去脉展开','需要讲清前因后果','不替代正文里已有的证据'),
 'review':('观点评述改用评论插画，给出评价与依据','需要给出判断和理由','纯事实陈述不使用'),
 'field_peak':('仅保护指定镜头的现场声峰值','原声获准且有过载风险时','不解除静音，不自动增益，不改变画面'),
 'voice':('观点分镜采用本机普通话旁白','文稿核实后才配音','不得朗读未核实的私人手记'),
 'quiet':('保留画面静默','需要停顿时','不覆盖已明确保护的原声'),
}
# 与 studio_director 的命令句一致；纸面插画是移除画法，只用于撤权复核，不提炼成配方。
DRAWINGS={'动态邮件':'mail','时间账':'time','历史图解':'history','评论插画':'review','剪纸夜班':'keys','门口余光':'door','飞书问路':'dispatch','井底木简':'bamboo','双表计时':'stopwatch','包裹追踪':'parcel'}
STYLE_SENTENCE=re.compile(r'第([1-9][0-9]?)章(?:改用|使用)(动态邮件|时间账|历史图解|评论插画|剪纸夜班|门口余光|飞书问路|井底木简|双表计时|包裹追踪|纸面插画)')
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


def _voiced(rows):
    return all(r.get('speech') for r in rows)


def _quiet(rows):
    return all(r.get('mute') and not r.get('speech') for r in rows)


def adopted(doc):
    """只提炼本作品真实采用、且当前分镜仍然照做的做法。

    真实采用：该轮 state 为 apply、engine 为 local-command、用户整句就是命令句，
    并且那一轮的分镜确实把命令指定的那一章整章改成了该画法。
    仍然照做：当前 doc['plan'] 里同一章仍是该画法。分镜被撤销、覆盖、删除或改回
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
            if kind and not (_drawn(rows,number,kind) and _drawn(current,number,kind)):kind=None
        elif (peak:=re.fullmatch(r'第([1-9][0-9]?)镜原声限峰',text.strip().rstrip('。！'))):
            pos=int(peak[1])-1
            if (doc.get('audio') is True and doc.get('mode')!='knowledge'
                    and pos<min(len(rows),len(current)) and rows[pos]==current[pos]
                    and current[pos].get('limitPeak') is True and current[pos].get('mute') is False):
                kind='field_peak'
        elif text=='加入本机旁白' and _voiced(rows) and _voiced(current):kind='voice'
        elif text=='去掉纸页拟音' and _quiet(rows) and _quiet(current):kind='quiet'
        if kind:
            purpose,trigger,counter=RULES[kind]
            found[kind]=dict(id='d'+str(i),source='本作品已采用 R'+str(i),version='1',purpose=purpose,
                             trigger=trigger,counter=[counter],method=kind,verify='先看差异，再确认采用')
    return list(found.values())


def _foreign(doc,book):
    """台账记着作品编号时必须与当前作品一致；无法核对归属就拒绝。"""
    marked=book.get('project')
    if not (isinstance(marked,str) and marked):return None
    owner=doc.get('id')
    if not (isinstance(owner,str) and owner):return marked
    return None if marked==owner else marked


def _stamp(doc,book):
    owner=doc.get('id')
    if isinstance(owner,str) and owner:book['project']=owner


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
    if _foreign(doc,previous):return dict(message="撤销记录属于另一作品，未改动。")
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


def handle(doc,text):
    if '配方' not in text and not re.fullmatch(r'(?:确认安装|预览|试用|禁用|更新|回滚|查询)\s*[rc]\d{1,4}',text):
        return
    if re.search(r'禁用|更新|回滚|升级|停用|关掉|退回|恢复',text) and not re.fullmatch(
            r'(?:禁用|更新|回滚)\s*(?:配方\s*)?r\d{1,4}',text):
        return dict(message='未改动配方。请单独输入禁用、更新或回滚以及编号。')
    stored=doc.get('recipeBook')
    if stored is not None and not isinstance(stored,dict):
        return dict(message='本作品配方台账已损坏，未改动。')
    book=copy.deepcopy(stored) if isinstance(stored,dict) else {}
    if _foreign(doc,book):
        return dict(message='配方台账属于另一作品，未改动。')
    if re.search('撤销|撤回',text):
        return _undo(doc,book,text)
    state=copy.deepcopy(book)
    state.update(scope='work',decisions=adopted(doc),approved_tools=[])
    result=apply_command(state,text)
    if not result:return dict(message='可以说「把已采用的决定提炼成配方」或「查看配方」。')
    after=result['recipes']
    if not isinstance(after,dict):return dict(message='配方状态结构无效，未改动。')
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
    return active_constraints(book)
