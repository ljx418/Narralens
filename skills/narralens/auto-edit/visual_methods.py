"""Single allowlist of built-in drawing adapters. No project code is imported."""
import re

RULES={
 'fridge':('把不同时间口径贴到冰箱上，移动信封解释登记边界','一份稿、一周、一个月的三张纸，或晚间回信是否计入月表的假设','示意长短不代表实测工时，不把个人演绎当作研究结论'),
 'units':('用纸尺分开百分比和分钟，演示假设用时的减法','相同数字、不同单位的六镜比较','实验变化需有出处，举例不能变成交付期限'),
 'press':('从等稿人的空版面到排字收包，分清等待与工作时间','排版交接与提前交稿的假设情境','没有收到完整稿件时不能画成已排完，不代替真实工时证据'),
 'commute':('用窗外列车和桌前动作区别交稿与离开','通勤与工作时间的假设场景','列车与人物为演绎，不能据此断言真实经历'),
 'parcel':('用地址签与复写单比较核对和照抄','组织效率评论与假设演绎','演绎订单不代指真实企业事件'),
 'stopwatch':('拆开内部决策和外部等待，用双表标示时间差','组织效率评论与假设演绎','不用表针位置虚构真实耗时'),
 'bamboo':('从实物细节展开，区分考古证据和制度解释','里耶简牍和县制研究','不把意象画面当出土原物'),
 'dispatch':('让纸鸟追随文书路径，逐步揭示地方层级变化','比较历史制度的沿革','没有史料支撑时不标注层级'),
 'door':('让门缝的光与鞋带的动作提示选择','门口与桌前之间的生活故事','没有相应场景或隐喻时不用'),
 'keys':('以钥匙串和剪纸动作讲选择成本','夜班与取舍故事','非职场故事不使用'),
 'mail':('邮件改稿用连续编辑窗，按句揭示改动','同一封邮件的取舍','脱离邮件场景不使用'),
 'time':('用时间账区分整段时间和实际可用时间，返程演绎可用车票拆分','有交稿、出发、发车和路上耗时的具体例子','没有时间依据时不用，虚构情景不当研究数据'),
 'history':('背景交代改用历史图解，按来龙去脉展开','需要讲清前因后果','不替代正文里已有的证据'),
 'review':('观点评述改用评论插画，给出评价与依据','需要给出判断和理由','纯事实陈述不使用'),
 'field_peak':('仅保护指定镜头的现场声峰值','原声获准且有过载风险时','不解除静音，不自动增益，不改变画面'),
 'voice':('观点分镜采用本机普通话旁白','文稿核实后才配音','不得朗读未核实的私人手记'),
 'quiet':('保留画面静默','需要停顿时','不覆盖已明确保护的原声'),
}
# 与 studio_director 的命令句一致；纸面插画是移除画法，只用于撤权复核，不提炼成配方。
DRAWINGS={'冰箱便条':'fridge','单位对照':'units','等稿排版':'press','窗外列车':'commute','动态邮件':'mail','时间账':'time','历史图解':'history','评论插画':'review','剪纸夜班':'keys','门口余光':'door','飞书问路':'dispatch','井底木简':'bamboo','双表计时':'stopwatch','包裹追踪':'parcel'}
BY_METHOD = {method: label for label, method in DRAWINGS.items()}
STYLE_SENTENCE = re.compile(
    r'第([1-9][0-9]{0,2})章(?:改用|使用)(' +
    '|'.join(map(re.escape, [*DRAWINGS, '纸面插画'])) + ')'
)


def chapter_review(rows, stale):
    """Structure diagnostics only. Do not infer narrative quality from metadata."""
    if not rows:
        return '先说一个你想反驳的常见说法，再选一段回应预览为分镜。'
    notes = ['本机结构检查 · 仅检查分镜和引用，未核实事实或听感。']
    if stale:
        notes.append('来源已变，第' + '、'.join(map(str, stale)) + '镜需重审。')
    chapters = {}
    for i, row in enumerate(rows, 1):
        chapters.setdefault(row.get('chapter', 1), []).append((i, row))
    # Summarize actual production choices; a common drawing adapter is not
    # evidence that the camera angle, rhythm or pixels repeat.
    static=[]
    spans=[]
    for n, group in chapters.items():
        missing=[str(i) for i,r in group if not r.get('references') or not r.get('sources')]
        if missing:
            notes.append(f'第{n}章 · 待补逐句来源的镜号 '+ '、'.join(missing))
        paper=[(i,r) for i,r in group if not r.get('scene')]
        if len(paper)==len(group):
            duration=sum(max(0,round((row.get('end',0)-row.get('start',0))*30)) for _,row in paper)
            static.append((n,paper[0][0],paper[-1][0],duration))
        else:
            kinds=list(dict.fromkeys(BY_METHOD.get(r.get('scene'),'其他画面') for _,r in group))
            notes.append(f'第{n}章 · '+ '、'.join(kinds)+f'，共{len(group)}镜。核对动作是否早于讲解泄露答案。')
    if static:
        for n,first,last,duration in static:
            if spans and first==spans[-1][2]+1:
                spans[-1][1]=n
                spans[-1][2]=last
                spans[-1][3]+=duration
            else:
                spans.append([n,n,last,duration])
        spans.sort(key=lambda span:-span[3])
        notes.append(f'共{len(static)}章全用静态底图。优先检查最长的连续段落。')
        for start,end,_,frames in spans[:3]:
            part=f'第{start}章' if start==end else f'第{start}至{end}章'
            notes.append(part+f' · 预计{frames/30:.1f}秒。')
        n,first,last,_=max(static,key=lambda x:x[-1])
        notes.append(f'先看第{n}章第{first}至{last}镜。哪一步变化可以让观众直接看见？')
    notes.append('开场的问题在结尾得到了什么不同的答案？先找一个能动摇结论的反例。')
    return '\n'.join(notes)


def browse(text):
    if text in ('找画法', '查看视觉配方'):
        return '本机内置 · ' + '、'.join(DRAWINGS) + '\n输入「找画法 历史」筛选，或「预览画法 井底木简」查看用途和反例。'
    match = re.fullmatch(r'(找画法|预览画法)\s+([^\n]{1,30})',text)
    if not match:
        return None
    hits = []
    for name, method in DRAWINGS.items():
        purpose, trigger, counter = RULES[method]
        if (match[2] == name if match[1] == '预览画法' else match[2] in name+purpose+trigger):
            hits.append(f'{name} · {purpose}。适合{trigger}。{counter}。\n试用请发「第1章改用{name}」，章号可改。')
    if not hits:
        return '没有匹配的内置画法。试试「找画法」。'
    return '\n'.join(hits) + '\n先预览分镜差异。采用后可说「把已采用的决定提炼成配方」。'
