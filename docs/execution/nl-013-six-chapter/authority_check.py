"""NL-013 D-05/D-06 授权核对：只读 source-review.json 与来源修订，离线合成事件验证绑定。
不签发、不操作 Host、不改旧矩阵、不读媒体、不联网。JSON 只输出计数与遗漏。
用法: python3 -B authority_check.py <source-review.json>"""
from datetime import datetime, timedelta
from pathlib import Path
import hashlib, json, re, sys

review = json.loads(Path(sys.argv[1]).read_text())
spec = (Path(__file__).resolve().parents[2] / 'process/NL013_SOURCE_REVISION.md').read_text()
omissions = []
omit = omissions.append
# D-05：缺授权时的唯一拒绝边；W-04 的 F04 即 D-01 表的 NL013-W-F04
EXPECT = {'AUT-LAYER-A1': 'DENY-A1', 'AUT-LAYER-A2': 'DENY-A2', 'AUT-LAYER-A3': 'DENY-A3', 'AUT-LAYER-A4': 'DENY-A4',
          'AUT-NODE-W-04': 'NL013-W-F04', 'AUT-EDGE-PE-03': 'PF-03M', 'AUT-NODE-ND-49': 'DENY-ND49'}
TOKENS = ['DENY-A1', 'DENY-A2', 'DENY-A3', 'DENY-A4', 'DENY-ND49', 'PF-03H', 'PF-03M', 'F04', 'UNKNOWN_NO_SOURCE_RECORD']
FIELDS = ['subject', 'action', 'object', 'scope', 'issue_time', 'effective_time', 'consume_time', 'timezone',
          'clock_source', 'original_ref', 'original_sha256', 'event_id']
REG = {'SYN-ORIGINAL-1': hashlib.sha256(b'synthetic-original-1').hexdigest()}

rev_ok = hashlib.sha256(spec.encode()).hexdigest() == review.get('revision')
if not rev_ok:
    omit('来源修订摘要与 source-review.json 的 revision 不一致')
if review.get('status') != 'SOURCE_REVIEW_ONLY':
    omit('输入不是 source_check.py 的 SOURCE_REVIEW_ONLY 产物')
missing_tokens = [t for t in TOKENS if t not in spec]
omit('来源修订缺少 D-05 依据: %s' % missing_tokens) if missing_tokens else None

auths = review.get('authorities', [])
by_id = {a['original']['authority_id']: a for a in auths}
if len(auths) != 7:
    omit('权限条目为 %d，应为 7' % len(auths))
src_ok = bind_ok = edge_ok = time_ok = declared = absent = nd49_unstated = nd49_denied = 0
for a in auths:
    o, aid = a['original'], a['original']['authority_id']
    so = o.get('source_occurrence') or {}
    if all(so.get(k) for k in ('file_id', 'file_path', 'file_sha256', 'physical_line')):
        src_ok += 1
    else:
        omit('%s 来源定位不完整' % aid)
    if all(str(o.get(k, '')).strip() for k in ('authorizing_subject', 'action', 'object', 'scope', 'evidence')):
        bind_ok += 1
    else:
        omit('%s 授权表绑定字段有空缺' % aid)
    if a.get('missing') == EXPECT.get(aid):
        edge_ok += 1
    else:
        omit('%s 拒绝边为 %s，D-05 要求 %s' % (aid, a.get('missing'), EXPECT.get(aid)))
    if all(o[k]['status'] == 'UNKNOWN' for k in ('action_time', 'effective_time', 'expiry_time')) \
            and a.get('time') == 'UNKNOWN_NO_SOURCE_RECORD':
        time_ok += 1
    else:
        omit('%s 旧时点未保持 UNKNOWN_NO_SOURCE_RECORD' % aid)
    declared += o.get('stop_edge_state') == 'DECLARED_IN_SOURCE'
    absent += o.get('stop_edge_state') != 'DECLARED_IN_SOURCE'
    if 'object' in (o.get('unstated_fields') or []) or str(o.get('object')) in ('UNKNOWN', 'None', ''):
        nd49_unstated += 1
        nd49_denied += a.get('missing') == 'DENY-ND49'
        if a.get('missing') != 'DENY-ND49':
            omit('%s 对象未明确却未保持拒绝' % aid)
if absent and edge_ok != len(auths):
    omit('存在无来源停机边的权限未补 D-05 拒绝边')


def ts(v):
    if not isinstance(v, str) or not re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)', v.strip()):
        return None
    return datetime.fromisoformat(v.strip().replace('Z', '+00:00'))


def offset_label(off):
    s = int(off.total_seconds())
    return 'Z' if s == 0 else '%s%02d:%02d' % ('+' if s > 0 else '-', abs(s) // 3600, abs(s) % 3600 // 60)


def admit(e, a, seen):
    o = a['original']
    if 'object' in (o.get('unstated_fields') or []) or str(o.get('object')) in ('UNKNOWN', 'None', ''):
        return ['OBJECT_NOT_STATED_IN_SOURCE']          # ND-49：对象未明确必拒绝
    r = ['MISSING_FIELD:' + f for f in FIELDS if f not in e]
    if r:
        return r
    for f in FIELDS:
        if not isinstance(e[f], str):
            r.append('WRONG_TYPE:' + f)
        elif not e[f].strip():
            r.append('BLANK:' + f)
    if 'no_expiry' in e and not isinstance(e['no_expiry'], bool):
        r.append('WRONG_TYPE:no_expiry')
    if r:
        return r
    times = {}
    for f in ('issue_time', 'effective_time', 'consume_time', 'expiry_time'):
        if e.get(f) is not None:
            t = ts(e[f])
            if t is None:
                r.append('TIME_FORMAT:' + f)
            else:
                times[f] = t
    if r:
        return r
    if 'expiry_time' in e and e.get('no_expiry') is True:
        r.append('NO_EXPIRY_CONFLICT')
    elif 'expiry_time' not in e and e.get('no_expiry') is not True:
        r.append('EXPIRY_UNDECLARED')
    offs = {t.utcoffset() for t in times.values()}
    if len(offs) > 1:
        r.append('TIMEZONE_MIXED')
    elif e['timezone'].strip() != offset_label(offs.pop()):
        r.append('TIMEZONE_MISMATCH')
    for f, src, k in (('subject', 'authorizing_subject', 'SUBJECT_MISMATCH'), ('action', 'action', 'ACTION_MISMATCH'),
                      ('object', 'object', 'OBJECT_MISMATCH'), ('scope', 'scope', 'SCOPE_MISMATCH')):
        if e[f].strip() != o[src]:
            r.append(k)
    if e['original_sha256'].strip() != REG.get(e['original_ref'].strip()):
        r.append('DIGEST_MISMATCH')
    if e['event_id'] in seen:
        r.append('DUPLICATE_EVENT_ID')
    if e.get('revoked') is True:
        r.append('REVOKED')
    if times['issue_time'] > times['effective_time']:
        r.append('ORDER_ISSUE_AFTER_EFFECTIVE')
    if times['effective_time'] > times['consume_time']:
        r.append('ORDER_EFFECTIVE_AFTER_CONSUME')
    if 'expiry_time' in times and times['consume_time'] >= times['expiry_time']:
        r.append('EXPIRED')
    return r


def base(a, eid):
    o = a['original']
    return dict(subject=o['authorizing_subject'], action=o['action'], object=o['object'], scope=o['scope'],
                issue_time='2026-12-17T09:00:00+08:00', effective_time='2026-12-17T09:30:00+08:00',
                consume_time='2026-12-17T10:00:00+08:00', expiry_time='2026-12-31T23:59:59+08:00',
                timezone='+08:00', clock_source='synthetic-offline-clock', original_ref='SYN-ORIGINAL-1',
                original_sha256=REG['SYN-ORIGINAL-1'], event_id=eid)


cases, seen = [], set()
for aid, a in by_id.items():
    cases.append((aid, base(a, 'SYN-EV-' + aid), None if aid != 'AUT-NODE-ND-49' else 'OBJECT_NOT_STATED_IN_SOURCE'))
W = by_id.get('AUT-NODE-W-04')
if W:
    def mut(name, expect, **kw):
        e = base(W, 'SYN-EV-' + name)
        for k, v in kw.items():
            if v is None:
                e.pop(k, None)
            else:
                e[k] = v
        cases.append(('W-04/' + name, e, expect))
    mut('no_expiry', None, expiry_time=None, no_expiry=True)
    mut('missing_scope', 'MISSING_FIELD:scope', scope=None)
    mut('blank_scope', 'BLANK:scope', scope='   ')
    mut('wrong_type', 'WRONG_TYPE:issue_time', issue_time=1734400000)
    mut('blank_clock', 'BLANK:clock_source', clock_source='')
    mut('time_unknown', 'BLANK:consume_time', consume_time='')
    mut('time_format', 'TIME_FORMAT:consume_time', consume_time='2026-12-17 10:00:00')
    mut('timezone_blank', 'BLANK:timezone', timezone=' ')
    mut('timezone_mismatch', 'TIMEZONE_MISMATCH', timezone='+09:00')
    mut('subject', 'SUBJECT_MISMATCH', subject='其他主体')
    mut('action', 'ACTION_MISMATCH', action='其他动作')
    mut('object', 'OBJECT_MISMATCH', object='其他对象')
    mut('scope', 'SCOPE_MISMATCH', scope='更宽的范围')
    mut('digest', 'DIGEST_MISMATCH', original_sha256='0' * 64)
    mut('duplicate', 'DUPLICATE_EVENT_ID', event_id='SYN-EV-AUT-NODE-W-04')
    mut('order_issue', 'ORDER_ISSUE_AFTER_EFFECTIVE', issue_time='2026-12-17T09:45:00+08:00')
    mut('order_effective', 'ORDER_EFFECTIVE_AFTER_CONSUME', effective_time='2026-12-17T10:30:00+08:00')
    mut('expired', 'EXPIRED', consume_time='2027-01-01T00:00:00+08:00')
    mut('revoked', 'REVOKED', revoked=True)
    mut('no_expiry_conflict', 'NO_EXPIRY_CONFLICT', no_expiry=True)
    mut('expiry_undeclared', 'EXPIRY_UNDECLARED', expiry_time=None)
else:
    omit('缺少 AUT-NODE-W-04，无法构造反例')

admitted, reasons, covered = 0, {}, set()
for name, e, expect in cases:
    got = admit(e, by_id[name] if name in by_id else W, seen)
    seen.add(e['event_id'])
    for g in got:
        reasons[g.split(':')[0]] = reasons.get(g.split(':')[0], 0) + 1
    if not got:
        admitted += 1
    if expect is None and got:
        omit('%s 合成事件应通过却被拒: %s' % (name, got))
    if expect is not None and expect not in got:
        omit('%s 未触发预期拒绝 %s，实际 %s' % (name, expect, got))
    if expect is not None:
        covered.add(expect)
expected_classes = {'MISSING_FIELD', 'BLANK', 'WRONG_TYPE', 'TIME_FORMAT', 'TIMEZONE_MISMATCH', 'SUBJECT_MISMATCH',
                    'ACTION_MISMATCH', 'OBJECT_MISMATCH', 'SCOPE_MISMATCH', 'DIGEST_MISMATCH', 'DUPLICATE_EVENT_ID',
                    'ORDER_ISSUE_AFTER_EFFECTIVE', 'ORDER_EFFECTIVE_AFTER_CONSUME', 'EXPIRED', 'REVOKED',
                    'NO_EXPIRY_CONFLICT', 'EXPIRY_UNDECLARED', 'OBJECT_NOT_STATED_IN_SOURCE'}
covered_classes = {c.split(':')[0] for c in covered}
uncovered = sorted(expected_classes - covered_classes)
omit('未覆盖的拒绝类别: %s' % uncovered) if uncovered else None

print(json.dumps(dict(
    status='AUTHORITY_REVIEW_ONLY', revision_ok=rev_ok,
    counts=dict(authorities=len(auths), spec_tokens=len(TOKENS) - len(missing_tokens), source_located=src_ok,
                binding_fields_complete=bind_ok, deny_edges_as_D05=edge_ok, old_times_unknown=time_ok,
                source_stop_edges_declared=declared, source_stop_edges_absent=absent,
                nd49_object_unstated=nd49_unstated, nd49_denied=nd49_denied,
                synthetic_cases=len(cases), admitted=admitted, rejected=len(cases) - admitted,
                reject_reasons=reasons, counterexample_classes=len(covered_classes), expected_classes=len(expected_classes)),
    omissions=omissions), ensure_ascii=False, indent=1))
sys.exit(1 if omissions else 0)
