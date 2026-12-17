"""NL-014 需求覆盖核对：只读 REQUIREMENT_INTAKE.json 与 EVIDENCE_RECONCILIATION_EARLY.json，
输出中文核对摘要 JSON 到 stdout。旧证据状态原样保留、不升格；媒体文件只查大小，不读内容。
缺失或清单不符即失败（退出码 1）。git 仅用于只读定位历史版本，不写任何文件、不提交。
用法: python3 -B coverage.py"""
from collections import Counter
from pathlib import Path
import hashlib, json, subprocess, sys

ROOT = Path(__file__).resolve().parents[3]
DIR = ROOT / 'docs/execution/nl-014-consolidated-acceptance'
INTAKE, EARLY = DIR / 'REQUIREMENT_INTAKE.json', DIR / 'EVIDENCE_RECONCILIATION_EARLY.json'
REL = 'docs/execution/nl-014-consolidated-acceptance/REQUIREMENT_INTAKE.json'
EXPECT_SHA = '1f35664b1dfd8aeef9be9b3183e0499dbed7669af3a6e1d5a4bd3373211c4094'
MEDIA = {'.mp4', '.mov', '.mkv', '.avi', '.webm', '.wav', '.mp3', '.m4a', '.aac', '.flac',
         '.png', '.jpg', '.jpeg', '.webp', '.gif'}
fails, plain = [], []
fail, say = fails.append, plain.append

intake = json.loads(INTAKE.read_text())
early = json.loads(EARLY.read_text())
actual_sha = hashlib.sha256(INTAKE.read_bytes()).hexdigest()
if actual_sha != EXPECT_SHA:
    fail('需求登记摘要不符：实际 %s，期望 %s' % (actual_sha, EXPECT_SHA))
si = early.get('source_intake', {})
if si.get('sha256') != EXPECT_SHA:
    fail('早期对账声明的登记摘要为 %s，与期望不符' % si.get('sha256'))
if si.get('path') != REL:
    fail('早期对账声明的登记路径不符')

rows, p1 = early['individual_requirements'], early['original_p1']
if len(rows) != 40 or len(p1) != 6:
    fail('早期对账条目数为 %d/%d，应为 40/6' % (len(rows), len(p1)))
rc = early.get('row_counts', {})
if (rc.get('individual_requirements'), rc.get('original_p1'), rc.get('total')) != (len(rows), len(p1), len(rows) + len(p1)):
    fail('早期对账 row_counts 与实际条目数不符')
intake_by_id = {r['id']: r for r in intake['individual_requirements']}
if len(intake['individual_requirements']) != 40 or len(intake['original_p1']) != 6:
    fail('需求登记条目数不是 40/6')


def item(row, intake_state, index):
    return {'编号': row.get('id') or 'P1-%02d' % index, '原编号': row.get('original_id_in_intake'),
            '发布': row.get('release'), '范围': row.get('scope'), '登记状态': intake_state,
            '旧证据状态': row['state'],
            '子条款': [{'条款': c['clause'], '发布': c.get('release'), '状态': c['state'],
                        '证据文件数': len(c.get('evidence_files', []))} for c in row.get('clauses', [])],
            '剩余验收': row.get('remaining_acceptance', []), '证据文件': row.get('evidence_files', [])}


items, p1_items = [], []
for r in rows:
    src = intake_by_id.get(r['id'])
    if src is None:
        fail('早期对账行 %s 在需求登记中不存在' % r['id'])
        continue
    if src['scope'] != r['scope'] or src['release'] != r['release']:
        fail('%s 的范围或发布与需求登记不一致' % r['id'])
    items.append(item(r, src['evidence_state'], 0))
for i, r in enumerate(p1, 1):
    src = intake['original_p1'][i - 1]
    if src['scope'] != r['scope']:
        fail('原 P1 第 %d 行范围与需求登记不一致' % i)
    p1_items.append(item(r, src['evidence_state'], i))

# 引用文件：路径限定仓内，越界即拒绝且不再访问文件系统；媒体只查大小
files = sorted({f for r in rows + p1 for f in r['evidence_files']})
records, hashed, media, outside = [], 0, 0, 0
for rel in files:
    p = Path(rel)
    ok_scope = not p.is_absolute() and '..' not in p.parts
    if ok_scope:
        try:
            ok_scope = (ROOT / p).resolve().is_relative_to(ROOT)
        except OSError:
            ok_scope = False
    if not ok_scope:
        outside += 1
        fail('引用路径越出仓内: %s' % rel)
        records.append({'路径': rel, '存在': None, '类型': p.suffix or '无扩展名', '说明': '路径越界已拒绝，未访问文件系统'})
        continue
    target = ROOT / p
    exists = target.is_file()
    rec = {'路径': rel, '存在': exists, '类型': p.suffix or '无扩展名'}
    if not exists:
        fail('引用文件缺失: %s' % rel)
        records.append(rec)
        continue
    rec['字节'] = target.stat().st_size
    if p.suffix.lower() in MEDIA:
        media += 1
        rec['实际哈希'] = None
        rec['说明'] = '媒体不接触，仅查大小'
    else:
        with target.open('rb') as fh:
            rec['实际哈希'] = hashlib.file_digest(fh, 'sha256').hexdigest()
        hashed += 1
    records.append(rec)
ev = early.get('evidence_path_verification', {})
present = sum(1 for r in records if r['存在'])
if ev.get('additional_paths_checked') != len(files) or ev.get('additional_paths_present') != present:
    fail('早期对账声明的引用文件数 %s/%s 与实际 %d/%d 不符' % (ev.get('additional_paths_checked'), ev.get('additional_paths_present'), len(files), present))
states = Counter(r['state'] for r in rows + p1)
declared = {k: v for k, v in early.get('summary_by_state', {}).items() if isinstance(v, int)}
if declared and declared != dict(states):
    fail('早期对账状态分布 %s 与实际 %s 不符' % (declared, dict(states)))


# git 只读定位与早期声明 SHA 匹配的需求登记历史版本
def git(*args):
    return subprocess.run(['git', '-C', str(ROOT), *args], capture_output=True)


history = {'方式': 'git 只读 rev-list/cat-file/ls-files/check-ignore', '声明摘要': EXPECT_SHA, '匹配': False,
           '候选对象数': 0, '跟踪状态': None, '排除规则': None, '历史一致': None, '现行差异': []}
listing = git('rev-list', '--all', '--objects').stdout.decode(errors='replace').splitlines()
cands = [l.split(' ', 1) for l in listing if ' ' in l
         and Path(l.split(' ', 1)[1]).name.lower() == INTAKE.name.lower()]
history['候选对象数'] = len(cands)
history['跟踪状态'] = '已跟踪' if git('ls-files', '-s', '--', REL).stdout.strip() else '未跟踪'
ign = git('check-ignore', '-v', '--', REL).stdout.decode(errors='replace').strip()
history['排除规则'] = ign or None
hist = None
for sha, path in cands:
    blob = git('cat-file', 'blob', sha).stdout
    if hashlib.sha256(blob).hexdigest() == EXPECT_SHA:
        hist, history['匹配'], history['匹配对象'] = json.loads(blob.decode('utf8')), True, {'blob': sha, '路径': path}
        break
if hist is None:
    say('git 历史中未找到与早期声明 SHA %s 匹配的需求登记版本（候选对象 %d 个；该登记%s%s），无法做历史一致与现行差异的精确区分'
        % (EXPECT_SHA[:16], len(cands), history['跟踪状态'], '，被排除规则覆盖' if ign else ''))
else:
    def by_id(doc):
        return {r['id']: r for r in doc['individual_requirements']}
    h, c = by_id(hist), by_id(intake)
    same = sum(1 for r in rows if r['id'] in h and h[r['id']]['scope'] == r['scope'] and h[r['id']]['release'] == r['release'])
    history['历史一致'] = {'与早期对账逐条一致': same, '总条目': len(rows)}
    for rid in sorted(set(h) | set(c)):
        a, b = h.get(rid), c.get(rid)
        if a is None or b is None:
            history['现行差异'].append({'id': rid, '字段': '整行', '历史值': '存在' if a else None, '现行值': '存在' if b else None})
            continue
        for f in ('release', 'scope', 'evidence_state'):
            if a.get(f) != b.get(f):
                history['现行差异'].append({'id': rid, '字段': f, '历史值': a.get(f), '现行值': b.get(f)})
    for i, (a, b) in enumerate(zip(hist['original_p1'], intake['original_p1']), 1):
        for f in ('scope', 'evidence_state'):
            if a.get(f) != b.get(f):
                history['现行差异'].append({'id': 'P1-%02d' % i, '字段': f, '历史值': a.get(f), '现行值': b.get(f)})
    say('已定位历史版本：与早期对账一致 %d/%d 条；现行差异 %d 处（id 与字段见 历史版本核对.现行差异）'
        % (same, len(rows), len(history['现行差异'])))

print(json.dumps({
    '状态': '失败' if fails else '通过',
    '输入': {'需求登记': REL, '登记摘要期望': EXPECT_SHA, '登记摘要实际': actual_sha,
             '早期对账': str(EARLY.relative_to(ROOT)), '对账声明登记摘要': si.get('sha256'),
             '对账日期': early.get('prepared_at'), '人工验收': early.get('human_acceptance')},
    '计数': {'需求条目': len(items), '原P1条目': len(p1_items), '引用文件': len(files), '引用文件存在': present,
             '已算实际哈希': hashed, '媒体未哈希': media, '路径越界': outside,
             '登记状态分布': dict(Counter(r['登记状态'] for r in items + p1_items)),
             '旧证据状态分布': dict(states),
             '剩余验收非空条目': sum(1 for r in items + p1_items if r['剩余验收'])},
    '失败': fails,
    '明报': plain,
    '历史版本核对': history,
    '说明': '旧证据状态按原样保留，未升格；媒体文件只查大小，不读内容；现行不一致保持非零退出。',
    '需求条目': items,
    '原P1条目': p1_items,
    '引用文件': records,
}, ensure_ascii=False, indent=1))
sys.exit(1 if fails else 0)
