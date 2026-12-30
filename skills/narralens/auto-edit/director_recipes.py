"""作品私有配方的自然语句命令层。纯函数：不联网、不执行脚本、不写文件、不改传入对象。

state 是单个作品的私有配方文档，本模块只读它并返回新文档：
  decisions       已采用决定，提炼的唯一来源
  candidates      提炼出的候选，等待显式确认安装
  recipes         已安装配方
  history         每个配方的历史版本，用于回滚
  approved_tools  已审核工具名
  candidate_seq   已发放过的最大候选编号，保证编号永不复用
旧项目缺少 candidate_seq 时，从已安装与历史记录里的来源编号追回，编号仍不复用。
其余键原样保留。记录必须写明来源 source、版本 version、用途 purpose；
必填字段同样拒绝路径与链接，其余字段按白名单透传，
私人路径、对话原文、声音与人脸相关键一律丢弃。

作用域固定为本作品：任何指向其他作品、栏目、账号或全局的语句都拒绝。
安装只接受整句白名单，否定、疑问或带其他要求的句子都不改变状态。
"""
import copy
import math
import re

REQUIRED = ('source', 'version', 'purpose')
# 字段词汇沿用 04 视觉规范的 Recipe 合同与 02 架构的提炼要求。
PASSTHROUGH = ('upstream_repo', 'commit_sha', 'license', 'dependency_audit', 'summary',
               'trigger', 'method', 'limits', 'counter', 'verify',
               'required_inputs', 'data_contract', 'layers', 'reveal_steps',
               'duration_frames', 'editable_sources', 'render_adapter',
               'provenance', 'quality_checks', 'known_limits', 'tools')

INTENT_WORDS = (
    ('extract', ('提炼', '存成', '记成', '存为', '总结成', '生成配方')),
    ('preview', ('预览', '先看', '试看', '看候选', '看看候选')),
    ('install', ('安装', '装上', '装到')),
    ('disable', ('禁用', '停用', '关掉', '不要用', '别用')),
    ('update', ('更新', '升级')),
    ('rollback', ('回滚', '退回', '恢复到上一版', '恢复上一版')),
    ('query', ('查看', '列出', '查询', '有哪些', '列表')),
    ('trial', ('试用', '试一下', '先试')),
)
VAGUE_WORDS = ('它', '那个', '这条', '那条', '全部', '所有', '都', '随便', '刚才', '上一个', '上一条')
FORBIDDEN = (
    ('路径或链接', re.compile(r'https?://|ftp://|file://|~/|\.\./|(?:^|[\s:])/(?:mnt|home|usr|var|tmp|etc)/|[A-Za-z]:\\', re.I)),
    ('脚本或执行', re.compile(r'脚本|执行命令|运行命令|shell|bash|python\s+-c|curl|wget|安装钩子|hook', re.I)),
    ('联网或外发', re.compile(r'联网|下载|上传|外发|在线', re.I)),
    ('越出本作品', re.compile(r'其他作品|别的作品|另一作品|所有作品|全部作品|每个作品|跨作品|全局|其他项目|别的项目|系统级|账号级|栏目级|个人级|sudo|提权|管理员')),
)
PRIVATE_VALUE = re.compile(r'https?://|ftp://|file://|~/|\.\./|(?:^|[\s:])/(?:mnt|home|usr|var|tmp|etc)/|[A-Za-z]:\\', re.I)
RECIPE_ID = re.compile(r'(?<![A-Za-z0-9])r(\d{1,4})(?![A-Za-z0-9])')
CANDIDATE_ID = re.compile(r'(?<![A-Za-z0-9])c(\d{1,4})(?![A-Za-z0-9])')
RECIPE_WORD = re.compile(r'配方\s*(\d{1,4})')
CANDIDATE_WORD = re.compile(r'候选\s*(\d{1,4})')
# 整句白名单：多一个词、多一个问号或否定词都不算确认。
INSTALL_SENTENCE = re.compile(r'^(?:确认|确定|同意|批准)\s*安装\s*(?:c(\d{1,4})|候选\s*(\d{1,4}))\s*。?$')
INSTALL_REFUSAL = '安装只接受整句显式确认，例如 确认安装 c1；否定、疑问或带其他要求的句子不改变状态。'
NEEDS_ID = ('disable', 'update', 'rollback', 'trial')


def _text(value):
    return value.strip() if isinstance(value, str) else ''


def _refuse(message, state):
    return dict(message=message, recipes=state)


def _bad_required(record):
    """必填字段必须齐全，且不得带路径或链接。"""
    if not isinstance(record, dict):
        return '记录无效'
    for key in REQUIRED:
        value = _text(record.get(key))
        if not value:
            return '缺少来源、版本或用途'
        if PRIVATE_VALUE.search(value):
            return '必填字段含路径或链接'
    return None


def _number(value):
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else 0


def used_candidate_number(state):
    """已发放过的最大候选编号。序号、候选表、已安装与历史记录里的来源编号都算，
    旧项目即使没有 candidate_seq 也不会重发已经退役的编号。"""
    if not isinstance(state, dict):
        return 0
    used = _number(state.get('candidate_seq'))

    def note(value):
        found = re.fullmatch(r'c(\d{1,4})', value) if isinstance(value, str) else None
        return int(found.group(1)) if found else 0

    candidates = state.get('candidates')
    if isinstance(candidates, dict):
        for cid in candidates:
            used = max(used, note(cid))
    recipes = state.get('recipes')
    if isinstance(recipes, dict):
        for record in recipes.values():
            if isinstance(record, dict):
                used = max(used, note(record.get('from')))
    history = state.get('history')
    if isinstance(history, dict):
        for versions in history.values():
            if isinstance(versions, list):
                for record in versions:
                    if isinstance(record, dict):
                        used = max(used, note(record.get('from')))
    return used


def _next_candidate_id(new):
    """候选编号只增不减：旧句子不能指到后来提炼的别的候选。"""
    nxt = used_candidate_number(new) + 1
    new['candidate_seq'] = nxt
    return 'c%d' % nxt


def _next_recipe_id(recipes, history):
    """配方编号同样不复用：已从台账移除但留有历史的编号不再发放。"""
    used = 0
    for pool in (recipes, history):
        if not isinstance(pool, dict):
            continue
        for key in pool:
            found = re.fullmatch(r'r(\d{1,4})', str(key))
            if found:
                used = max(used, int(found.group(1)))
    return 'r%d' % (used + 1)


def _retire_candidate(new, candidates, cid):
    """编号退役后永不重发，即使候选字典里已经没有它。"""
    found = re.fullmatch(r'c(\d{1,4})', str(cid))
    if found:
        new['candidate_seq'] = max(_number(new.get('candidate_seq')), int(found.group(1)))
    candidates.pop(cid, None)


def _record_from_decision(decision, cid):
    """Copy only whitelisted, non-private fields. Returns (record, reason, dropped)."""
    if not isinstance(decision, dict):
        return None, '不是字典', []
    did = _text(decision.get('id'))
    if not did:
        return None, '缺编号', []
    record = dict(id=cid, **{'from': did}, status='pending', scope='work')
    for key in REQUIRED:
        value = _text(decision.get(key))
        if not value:
            return None, '缺' + key, []
        if PRIVATE_VALUE.search(value):
            return None, '含路径或链接', []
        record[key] = value
    dropped = []
    for key, value in decision.items():
        if not isinstance(key, str):
            dropped.append(str(key))
            continue
        if key in REQUIRED or key in ('id', 'status', 'from', 'scope'):
            continue
        if key not in PASSTHROUGH:
            dropped.append(key)
            continue
        if isinstance(value, str):
            if PRIVATE_VALUE.search(value):
                return None, '含路径或链接', dropped
            if value.strip():
                record[key] = value.strip()
        elif isinstance(value, (list, tuple)):
            items = []
            for item in value:
                if not isinstance(item, str):
                    return None, key + ' 含非文本项', dropped
                if PRIVATE_VALUE.search(item):
                    return None, '含路径或链接', dropped
                if item.strip():
                    items.append(item.strip())
            if items:
                record[key] = items
        elif isinstance(value, (int, float, bool)):
            if isinstance(value, float) and not math.isfinite(value):
                dropped.append(key)
                continue
            record[key] = value
        else:
            dropped.append(key)
    return record, None, sorted(set(dropped))


def _describe(record):
    status={'pending':'待确认','active':'已启用','disabled':'已禁用','unavailable':'工具不可用','outdated':'版本待核对'}.get(
        str(record.get('status')),'待核实')
    return '%s · 来源 %s · 版本 %s · 用途 %s · 状态 %s' % (
        record.get('id'), record.get('source'), record.get('version'),
        record.get('purpose'), status)


def _lines(record, prefix):
    out = []
    for key, label in (('trigger', '触发'), ('method', '手法'), ('verify', '验证')):
        value = _text(record.get(key))
        if value:
            out.append('%s%s：%s' % (prefix, label, value))
    for key, label in (('limits', '边界'), ('counter', '反例')):
        values = record.get(key)
        if isinstance(values, str):
            values = [values]
        for value in values or []:
            if isinstance(value, str) and value.strip():
                out.append('%s%s：%s' % (prefix, label, value.strip()))
    return out


def active_constraints(state):
    """启用中的配方作为导演上下文约束。纯读取，不改传入；来源、版本、用途逐条写明。"""
    if not isinstance(state, dict):
        return []
    recipes = state.get('recipes')
    if not isinstance(recipes, dict):
        return []
    lines = []
    for rid in sorted(recipes):
        record = recipes[rid]
        if not isinstance(record, dict) or record.get('status') != 'active':
            continue
        if _bad_required(record):
            continue
        lines.append('%s · %s · 来源 %s · 版本 %s' % (
            rid, _text(record.get('purpose')), _text(record.get('source')), _text(record.get('version'))))
        lines.extend(_lines(record, rid + ' · '))
    return lines


def apply_command(state, text):
    """返回 None 表示未命中；命中或拒绝都返回 dict(message=str, recipes=dict)。"""
    if not isinstance(text, str) or not text.strip():
        return None
    if not isinstance(state, dict):
        return _refuse('配方状态不是字典，未处理。', {})
    intents = [name for name, words in INTENT_WORDS if any(word in text for word in words)]
    if not intents:
        return None
    if len(intents) > 1:
        return _refuse('一句话里有多个动作（%s），请分开说。' % '、'.join(intents), copy.deepcopy(state))
    intent = intents[0]
    for label, pattern in FORBIDDEN:
        if pattern.search(text):
            return _refuse('已拒绝：语句涉及%s，本作品配方不接受。' % label, copy.deepcopy(state))

    new = copy.deepcopy(state)
    recipes = new.setdefault('recipes', {})
    candidates = new.setdefault('candidates', {})
    history = new.setdefault('history', {})
    if not isinstance(recipes, dict) or not isinstance(candidates, dict) or not isinstance(history, dict):
        return _refuse('配方状态结构无效，未处理。', copy.deepcopy(state))

    if intent == 'install':
        # Only a whole whitelisted sentence counts; nothing else may change state.
        found = INSTALL_SENTENCE.match(text.strip())
        if not found:
            return _refuse(INSTALL_REFUSAL, copy.deepcopy(state))
        return _install(new, recipes, candidates, history, 'c' + (found.group(1) or found.group(2)))

    recipe_ids = sorted(set(RECIPE_ID.findall(text)) | set(RECIPE_WORD.findall(text)))
    candidate_ids = sorted(set(CANDIDATE_ID.findall(text)) | set(CANDIDATE_WORD.findall(text)))
    if recipe_ids and candidate_ids:
        return _refuse('同时出现配方与候选编号，请只指一个。', copy.deepcopy(state))
    if len(recipe_ids) > 1 or len(candidate_ids) > 1:
        return _refuse('出现多个编号，请只指一个。', copy.deepcopy(state))
    target = ('r' + recipe_ids[0]) if recipe_ids else (('c' + candidate_ids[0]) if candidate_ids else None)

    if intent in NEEDS_ID:
        if target is None:
            return _refuse('需要明确编号，例如 r1 或 c1。', copy.deepcopy(state))
        if any(word in text for word in VAGUE_WORDS):
            return _refuse('语句含糊，请只指明一个编号。', copy.deepcopy(state))

    if intent == 'extract':
        return _extract(new, recipes, candidates)
    if intent == 'preview':
        return _refuse(_preview(recipes, candidates, target), new)
    if intent == 'query':
        return _refuse(_query(recipes, target), new)
    if intent == 'trial':
        return _refuse(_trial(recipes, target), new)
    if intent == 'disable':
        return _disable(new, recipes, history, target)
    if intent == 'update':
        return _update(new, recipes, candidates, history, target)
    return _rollback(new, recipes, history, target)


def _extract(new, recipes, candidates):
    decisions = new.get('decisions')
    if not isinstance(decisions, list) or not decisions:
        return _refuse('没有已采用决定，无法提炼。', new)
    seen = set()
    for pool in (recipes, candidates):
        for record in pool.values():
            if isinstance(record, dict):
                seen.add((_text(record.get('source')), _text(record.get('version')), _text(record.get('purpose'))))
    added, skipped = [], []
    for decision in decisions:
        record, reason, dropped = _record_from_decision(decision, None)
        if record is None:
            did = _text(decision.get('id')) if isinstance(decision, dict) else '?'
            skipped.append('%s（%s）' % (did or '?', reason))
            continue
        key = (record['source'], record['version'], record['purpose'])
        if key in seen:
            skipped.append('%s（已存在相同来源版本用途）' % record['from'])
            continue
        cid = _next_candidate_id(new)
        record['id'] = cid
        seen.add(key)
        candidates[cid] = record
        added.append(cid)
        if dropped:
            skipped.append('%s 已去掉字段 %s' % (record['from'], '、'.join(dropped)))
    if not added:
        return _refuse('没有可提炼的决定：' + '；'.join(skipped) + '。', new)
    message = '已提炼候选 ' + '、'.join(added) + '，需显式确认才安装。'
    if skipped:
        message += ' 跳过或去字段：' + '；'.join(skipped) + '。'
    return dict(message=message, recipes=new)


def _preview(recipes, candidates, target):
    if target is None:
        if not candidates:
            return '当前没有候选。'
        shown, hidden = [], 0
        for cid in sorted(candidates):
            if _bad_required(candidates[cid]):
                hidden += 1
            else:
                shown.append(_describe(candidates[cid]))
        note = '' if not hidden else ' 另有 %d 条记录未显示。' % hidden
        return ('候选：' + '；'.join(shown) + '。' + note) if shown else ('候选记录不可显示。' + note)
    pool = candidates if target.startswith('c') else recipes
    record = pool.get(target)
    if not isinstance(record, dict):
        return '没有这个编号：%s。' % target
    problem = _bad_required(record)
    if problem:
        return '该记录%s，未显示。' % problem
    return '预览 ' + _describe(record) + '。' + ' '.join(_lines(record, ''))


def _query(recipes, target):
    if target is not None:
        record = recipes.get(target)
        if not isinstance(record, dict):
            return '没有这个配方：%s。' % target
        problem = _bad_required(record)
        if problem:
            return '该记录%s，未显示。' % problem
        return _describe(record) + '。' + ' '.join(_lines(record, ''))
    if not recipes:
        return '本作品还没有已安装配方。'
    shown, hidden = [], 0
    for rid in sorted(recipes):
        if _bad_required(recipes[rid]):
            hidden += 1
        else:
            shown.append(_describe(recipes[rid]))
    note = '' if not hidden else ' 另有 %d 条记录未显示。' % hidden
    return (('已安装：' + '；'.join(shown) + '。') if shown else '没有可显示的配方。') + note


def _trial(recipes, target):
    if target.startswith('c'):
        return '候选尚未安装，不能试用；请先预览并显式确认安装。'
    record = recipes.get(target)
    if not isinstance(record, dict):
        return '没有这个配方：%s。' % target
    if record.get('status')=='outdated':return '版本待核对，不能试用。'
    if record.get('status') != 'active':
        return '该配方状态为 %s，不能试用。' % record.get('status')
    problem = _bad_required(record)
    if problem:
        return '该记录%s，不能试用。' % problem
    return '试用 %s（不写入状态）。' % _describe(record) + ' '.join(_lines(record, ''))


def _install(new, recipes, candidates, history, target):
    candidate = candidates.get(target)
    if not isinstance(candidate, dict):
        return _refuse('没有这个候选：%s。' % target, new)
    problem = _bad_required(candidate)
    if problem:
        return _refuse('候选%s，不能安装。' % problem, new)
    for record in recipes.values():
        if isinstance(record, dict) and all(
                _text(record.get(key)) == _text(candidate.get(key)) for key in REQUIRED):
            return _refuse('相同来源、版本与用途的配方已安装。', new)
    rid = _next_recipe_id(recipes, history)
    tools = candidate.get('tools')
    tools = list(tools) if isinstance(tools, (list, tuple)) else []
    approved = new.get('approved_tools')
    approved = set(approved) if isinstance(approved, (list, tuple, set)) else set()
    missing = [t for t in tools if isinstance(t, str) and t not in approved]
    record = {k: v for k, v in candidate.items() if k not in ('id', 'status', 'from')}
    record.update(id=rid, status='unavailable' if missing else 'active', scope='work', **{'from': target})
    if _text(candidate.get('from')):
        record['origin_decision'] = _text(candidate.get('from'))
    recipes[rid] = record
    history.setdefault(rid, [])
    _retire_candidate(new, candidates, target)
    if missing:
        return dict(message='已安装 %s，但缺少已审核工具 %s，标记未启用。' % (rid, '、'.join(missing)),
                    recipes=new)
    return dict(message='已安装 %s：%s。' % (rid, _describe(record)), recipes=new)


def _disable(new, recipes, history, target):
    record = recipes.get(target)
    if not isinstance(record, dict):
        return _refuse('没有这个配方：%s。' % target, new)
    if record.get('status') == 'disabled':
        return _refuse('该配方已是禁用状态。', new)
    history.setdefault(target, []).append(copy.deepcopy(record))
    record['status'] = 'disabled'
    return dict(message='已禁用 %s，历史版本保留。' % target, recipes=new)


def _update(new, recipes, candidates, history, target):
    record = recipes.get(target)
    if not isinstance(record, dict):
        return _refuse('没有这个配方：%s。' % target, new)
    if record.get('status') != 'active':
        return _refuse('只有启用中的配方可以更新。', new)
    matches = [cid for cid in sorted(candidates)
               if isinstance(candidates[cid], dict)
               and _text(candidates[cid].get('source')) == _text(record.get('source'))
               and _text(candidates[cid].get('version')) != _text(record.get('version'))]
    if not matches:
        return _refuse('没有同一来源的可更新版本。', new)
    if len(matches) > 1:
        return _refuse('同一来源有多个候选版本（%s），请先明确。' % '、'.join(matches), new)
    cid = matches[0]
    candidate = candidates[cid]
    problem = _bad_required(candidate)
    if problem:
        return _refuse('候选%s，不能更新。' % problem, new)
    history.setdefault(target, []).append(copy.deepcopy(record))
    updated = {k: v for k, v in candidate.items() if k not in ('id', 'status', 'from')}
    updated.update(id=target, status='active', scope='work', **{'from': cid})
    if _text(candidate.get('from')):
        updated['origin_decision'] = _text(candidate.get('from'))
    recipes[target] = updated
    _retire_candidate(new, candidates, cid)
    return dict(message='已更新 %s：%s。' % (target, _describe(updated)), recipes=new)


def _rollback(new, recipes, history, target):
    record = recipes.get(target)
    if not isinstance(record, dict):
        return _refuse('没有这个配方：%s。' % target, new)
    versions = history.get(target)
    if not isinstance(versions, list) or not versions:
        return _refuse('没有可回滚的历史版本。', new)
    if record.get('status') == 'disabled':
        return _refuse('该配方已禁用，回滚不会重新启用。', new)
    previous = versions[-1]
    if not isinstance(previous, dict) or previous.get('status') == 'disabled':
        return _refuse('历史版本已撤权，不重执行。', new)
    versions.pop()
    restored = copy.deepcopy(previous)
    restored.update(id=target, scope='work')
    recipes[target] = restored
    return dict(message='已回滚 %s：%s。' % (target, _describe(restored)), recipes=new)
