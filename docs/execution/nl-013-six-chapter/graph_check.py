"""NL-013 D-01..D-04 离线图检查。只读：不写文件、不联网、不运行 Host、不改矩阵与计划。
用法: python3 -B graph_check.py"""
from collections import defaultdict
from pathlib import Path
import hashlib, json, re, sys

BASE = Path(__file__).resolve().parents[1]
R = BASE / 'nl-014-consolidated-acceptance/NL013_MATRIX_FULL_REBUILD_CANDIDATE_R1_20261213_R2'
SPEC = BASE.parent / 'process/NL013_SOURCE_REVISION.md'
W, H = 'HOST_WRITE_DAG_SOURCE', 'HISTORY_EXECUTION_DAG'
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
m = json.loads((R / 'matrix-source.json').read_text())
spec = SPEC.read_text()
fails, diffs = [], []


def topology(es):
    adj, indeg = defaultdict(list), defaultdict(int)
    for e in es:
        adj[e['from_node']].append(e['to_node'])
        indeg[e['to_node']] += 1
    return adj, indeg, set(adj) | set(indeg)


def reach(adj, s):
    seen, st = {s}, [s]
    while st:
        x = st.pop()
        for y in adj.get(x, ()):
            if y not in seen:
                seen.add(y)
                st.append(y)
    return seen


def cycles(adj):
    color, found = {}, []

    def dfs(u, st):
        color[u] = 1
        st.append(u)
        for v in adj.get(u, ()):
            if color.get(v) == 1:
                found.append(st[st.index(v):] + [v])
            elif color.get(v, 0) == 0:
                dfs(v, st)
        st.pop()
        color[u] = 2

    for u in sorted(set(adj) | {v for vs in adj.values() for v in vs}):
        if color.get(u, 0) == 0:
            dfs(u, [])
    return found


# 1 摘要
if sha(R / 'matrix-source.json') != 'c136e4cc048439505b4a5373ee4d9148d5170f8bdf6185cddce6226e044ac633':
    fails.append('matrix-source.json 摘要不符')
bad = [f['file_id'] for f in m['files'] if not (R / f['path']).exists() or sha(R / f['path']) != f['sha256']]
if bad:
    fails.append('来源文件摘要不符: %s' % bad)

# 2 索引
nodes, edges = defaultdict(dict), defaultdict(list)
for n in m['nodes']:
    nodes[n['graph_id']][n['node_id']] = n
for e in m['edges']:
    edges[e['graph_id']].append(e)
declared_nodes = {g['graph_id']: g['node_count'] for g in m['graphs']}

# 3 D-01/D-04：按修订表在内存中替换 W 后继
rows = []
for line in spec.splitlines():
    mm = re.match(r'^\|(\d{3}) (W-\d\d)\|(.*?)\|(S\d\d) → (W-[A-Z0-9]+)\|(F\d\d)\|$', line)
    if mm:
        rows.append((mm[2], sorted(set(re.findall(r'\b(?:AR|EXT)-[A-Z0-9-]+\b', mm[3]))),
                     'NL013-W-' + mm[4], mm[5], 'NL013-W-' + mm[6]))
if len(rows) != 8:
    fails.append('D-01 表解析 %d 行，应为 8' % len(rows))
corrected, gaps = [], {}
for origin, required, sid, target, fid in rows:
    corrected += [(origin, target, 'SUCCESS', sid), (origin, 'W-STOP', 'FAILURE', fid)]
    o, t = nodes[W][origin], nodes[W][target]
    if not set(o['output_artifacts']) <= set(t['precondition_artifacts']):
        fails.append('%s→%s 前置未消费该行输出' % (origin, target))
    have = set(o['precondition_artifacts']) | set(o['input_artifacts'])
    if set(required) - have:
        gaps[origin] = sorted(set(required) - have)
adj_c, _, _ = topology([dict(from_node=a, to_node=b) for a, b, _, _ in corrected])
adj_s, _, _ = topology([dict(from_node=a, to_node=b) for a, b, k, _ in corrected if k == 'SUCCESS'])
normal, full = reach(adj_s, 'W-01'), reach(adj_c, 'W-01')
if normal != {('W-%02d' % i) for i in range(1, 9)} | {'W-END'}:
    fails.append('D-01 正常路径未覆盖八个动作与 W-END')
if full != set(nodes[W]):
    fails.append('D-01 修正后 W 图未全覆盖')
if any(k != 'FAILURE' for _, b, k, _ in corrected if b == 'W-STOP'):
    fails.append('W-STOP 存在非失败入边')
if cycles(adj_c):
    fails.append('修正后 W 图存在环')

# 4 D-02：内存中补历史终点
h_in = {t: sorted((e['from_node'], e['source_edge_id']) for e in edges[H] if e['to_node'] == t)
        for t in ('H-END', 'H-STOP')}
if h_in['H-END'] != [('H-09', 'HE-09')]:
    fails.append('H-END 入边不符合 D-02')
if h_in['H-STOP'] != sorted(('H-%02d' % i, 'HF-%02d' % i) for i in range(1, 10)):
    fails.append('H-STOP 入边不符合 D-02')
added = []
for tid, kind in (('H-END', 'END'), ('H-STOP', 'STOP')):
    if tid not in nodes[H]:
        added.append(tid)
    nodes[H][tid] = dict(node_id=tid, node_class='TERMINAL', terminal_kind=kind, graph_id=H,
                         output_artifacts=[], precondition_artifacts=[], input_artifacts=[])
    if any(e['from_node'] == tid for e in m['edges']):
        fails.append('%s 在来源中有后继，违反 D-02' % tid)
if added:
    diffs.append('来源 nodes[] 缺 %s（声明 %d 个节点），仅在内存中补齐，产物未声明故记未知'
                 % (added, declared_nodes[H]))

# 5 各图可达性与环
for gid, g in declared_nodes.items():
    adj, indeg, pts = topology(edges[gid])
    entries = sorted(x for x in pts if indeg[x] == 0)
    per_entry = {e: len(reach(adj, e)) for e in entries}
    reached = set().union(*[reach(adj, e) for e in entries]) if entries else set()
    cyc = cycles(adj)
    print('图 %-28s 节点记录=%d/%d 边=%d 入口可达=%s 并集可达=%d 不可达=%s 环=%d'
          % (gid, len(nodes[gid]), g, len(edges[gid]), per_entry, len(reached), sorted(pts - reached), len(cyc)))
    if pts - set(nodes[gid]):
        diffs.append('%s 边端点缺节点记录: %s' % (gid, sorted(pts - set(nodes[gid]))))
    if len(nodes[gid]) != g:
        diffs.append('%s 声明节点数 %d 与记录 %d 不一致' % (gid, g, len(nodes[gid])))
    if len(entries) != 1:
        diffs.append('%s 入口不唯一: %s' % (gid, entries))
    if pts - reached:
        diffs.append('%s 不可达: %s' % (gid, sorted(pts - reached)))
    if cyc:
        diffs.append('%s 存在环: %s' % (gid, cyc))

# 6 产物生产消费双向差集
prod, cons = defaultdict(lambda: defaultdict(set)), defaultdict(lambda: defaultdict(set))
for gid, ns in nodes.items():
    for n in ns.values():
        for a in n.get('output_artifacts', []):
            prod[gid][a].add(n['node_id'])
        for a in n.get('precondition_artifacts', []):
            cons[gid][a].add(n['node_id'])
        for a in n.get('input_artifacts', []):
            cons[gid][a].add(n['node_id'])
for gid in sorted(set(prod) | set(cons)):
    P, C = set(prod[gid]), set(cons[gid])
    if P - C:
        diffs.append('%s 产出未在本图消费: %s' % (gid, sorted(P - C)))
    if C - P:
        diffs.append('%s 消费但本图无生产者: %s' % (gid, sorted(C - P)))

# Reconcile registry roles in both directions, retaining cross-graph links.
for key, role, column in [('input_artifacts','CONSUMED','consumers'),
                          ('precondition_artifacts','PRECONDITION','consumers'),
                          ('output_artifacts',None,'producers')]:
    recorded = {(a['artifact_id'], r['graph_id'], r['node_id'])
                for a in m['artifacts'] for r in a[column] if r.get('role') == role}
    actual = {(a, n['graph_id'], n['node_id']) for n in m['nodes'] for a in n[key]}
    if recorded != actual:
        fails.append(f'{key} registry-only={sorted(recorded-actual)} nodes-only={sorted(actual-recorded)}')

# 7 D-03：STOP_RECORD 分图
sr = next(a for a in m['artifacts'] if a['artifact_id'] == 'STOP_RECORD')
split = [(p['graph_id'], p['node_id']) for p in sr['producers']]
if len(split) != 2 or len({g for g, _ in split}) != 2:
    fails.append('STOP_RECORD 生产者不是分属两图的两处')
if sr['consumers'] or any('STOP_RECORD' in cons[g] for g in cons):
    fails.append('STOP_RECORD 存在消费，违反不得跨图消费')
if sr['identity_status'] != 'RESOLVED':
    diffs.append('STOP_RECORD 登记身份 %s；本次仅按图在内存中拆分，运行号来源未给故不生成' % sr['identity_status'])

# 8 报告
print('摘要 matrix=%s files=%d bad=%d' % (sha(R / 'matrix-source.json')[:16], len(m['files']), len(bad)))
ar50 = next(a for a in m['artifacts'] if a['artifact_id'] == 'AR-50')
print('AR-50 缺口：D-01 要求 %s 消费，冻结矩阵节点前置/输入均无该记录'
      % '、'.join('%s(缺 %s)' % (k, v) for k, v in gaps.items() if 'AR-50' in v))
print('  AR-50 生产者=%s；登记消费者=%s；W 图内无生产者'
      % ([(p['graph_id'], p['node_id']) for p in ar50['producers']],
         [(c['graph_id'], c['node_id']) for c in ar50['consumers']]))
pair = next(p for p in m['artifact_identity']['pairs'] if p['right'] == 'AR-50')
print('  身份 %s/%s=%s merged=%s（未合并，不推断交接）' % (pair['left'], pair['right'], pair['state'], pair['merged']))
missing = sorted(k for k, v in gaps.items() if 'AR-50' in v)
if missing != ['W-07', 'W-08']:
    fails.append(f'AR-50 缺口与冻结反例不符 {missing}')
if missing:
    diffs.insert(0, f'AR-50 在 {missing} 无消费记录，D-01 列为必需输入')
print('D-01 修正边=%d 正常路径=%d 全可达=%d 环=%d；D-02 内存补终点=%s' % (len(corrected), len(normal), len(full), len(cycles(adj_c)), added))
print('STOP_RECORD 分图=%s 消费=%d' % (split, len(sr['consumers'])))
print('差异 %d 项：' % len(diffs))
for d in diffs:
    print('  DIFF ' + d)
print('失败 %d 项：' % len(fails))
for d in fails:
    print('  FAIL ' + d)
print('SUMMARY fails=%d diffs=%d' % (len(fails), len(diffs)))
sys.exit(1 if fails else 0)
