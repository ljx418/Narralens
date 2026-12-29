"""Bridge explicit, adopted operations to local-only creative preferences."""
import copy
import re
from director_recipes import apply_command, active_constraints

RULES={
 'mail':('邮件改稿用连续编辑窗，按句揭示改动','同一封邮件的取舍','脱离邮件场景不使用'),
 'voice':('观点分镜采用本机普通话旁白','文稿核实后才配音','不得朗读未核实的私人手记'),
 'quiet':('保留画面静默','需要停顿时','不覆盖已明确保护的原声'),
}

def adopted(doc):
    found={}
    for i,t in enumerate(doc.get('dialog',[]),1):
        if t.get('state')!='apply' or not t.get('plan') or t.get('engine')!='local-command':
            continue
        text=t['user']
        kind=None
        if re.fullmatch(r'第[1-9][0-9]?章(?:改用|使用)动态邮件',text) and any(s.get('scene')=='mail' for s in t['plan']):
            kind='mail'
        elif text=='加入本机旁白' and all(s.get('speech') for s in t['plan']):kind='voice'
        elif text=='去掉纸页拟音' and all(s.get('mute') and not s.get('speech') for s in t['plan']):kind='quiet'
        if kind:
            purpose,trigger,counter=RULES[kind]
            found[kind]=dict(id='d'+str(i),source='本作品已采用 R'+str(i),version='1',purpose=purpose,
                             trigger=trigger,counter=[counter],method=kind,verify='先看差异，再确认采用')
    return list(found.values())


def handle(doc,text):
    if '配方' not in text and not re.fullmatch(r'(?:确认安装|预览|试用|禁用|更新|回滚|查询)\s*[rc]\d{1,4}',text):
        return
    if re.search(r'禁用|更新|回滚|升级|停用|关掉|退回|恢复',text) and not re.fullmatch(
            r'(?:禁用|更新|回滚)\s*(?:配方\s*)?r\d{1,4}',text):
        return dict(message='未改动配方。请单独输入禁用、更新或回滚以及编号。')
    state=copy.deepcopy(doc.get('recipeBook',{}))
    state.update(scope='work',decisions=adopted(doc),approved_tools=[])
    result=apply_command(state,text)
    if not result:return dict(message='可以说「把已采用的决定提炼成配方」或「查看配方」。')
    book=result['recipes']
    book.pop('decisions',None)
    doc['recipeBook']=book
    doc.setdefault('dialog',[]).append(dict(user=text,answer=result['message'],refs=[],engine='local-command'))
    return dict(message='本作品配方 · 已记录反馈')


def context(doc):
    return active_constraints(doc.get('recipeBook',{}))
