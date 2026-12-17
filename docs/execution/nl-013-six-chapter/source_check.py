"""Read-only source reconciliation. No Host execution, writes only a local evidence file."""
from pathlib import Path
from partition import RULES, FALLBACK, W_TARGETS, decide
import hashlib,itertools,json,sys
base=Path(__file__).resolve().parents[1]
r=base/'nl-014-consolidated-acceptance/NL013_MATRIX_FULL_REBUILD_CANDIDATE_R1_20261213_R2'
spec=base.parent/'process/NL013_SOURCE_REVISION.md'
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
assert sha(r/'matrix-source.json')=='c136e4cc048439505b4a5373ee4d9148d5170f8bdf6185cddce6226e044ac633'
m=json.loads((r/'matrix-source.json').read_text())
for f in m['files']:
 if f['role']=='AUTHORITATIVE_SOURCE':assert sha(r/f['path'])==f['sha256']
nodes={n['node_id']:n for n in m['nodes'] if n['graph_id']=='HOST_WRITE_DAG_SOURCE'}
host=[]
available=set()
external_links={'AR-48':('ND-48',['W-01'])}
for artifact,(producer,targets) in external_links.items():
 a=next(a for a in m['artifacts'] if a['artifact_id']==artifact)
 assert a['producers']==[dict(graph_id='R8_CANDIDATE_DAG',node_id=producer)]
 assert artifact in next(n['output_artifacts'] for n in m['nodes'] if n['node_id']==producer)
# FILE-06 §5.3 is a second occurrence, not an implicit transfer from ND-50.
file06=r/'inputs/NL013_B2_MATRIX_B_DAG_CLAIM_MAP_R2.md'
assert sha(file06)=='fdb503fbd157ecb6963fcaedcc35c1fc6024d25bb8204eef79fa51b1a1b7e0c9'
lines=file06.read_text().splitlines()
binding=[]
for producer,consumers,refs in [('ND-50',['ND-51','ND-52'],[258,259,260]),('W-06',['W-07','W-08'],[559])]:
 text=' '.join(lines[i-1] for i in refs)
 assert all(x in text for x in [producer,*consumers,'AR-50'])
 binding.append(dict(artifact='AR-50',producer=producer,consumers=consumers,
                     lines=refs,file_sha256=sha(file06),runtime_receipt=None))
assert 'AR-W06' in lines[544] and 'EXT-HW-4' in lines[557]
for i in range(1,9):
 k=f'W-{i:02}';n=nodes[k];target=f'W-{i+1:02}' if i<8 else 'W-END'
 for artifact,(_,targets) in external_links.items():
  if k in targets:available.add(artifact)
 required=set(n['precondition_artifacts'])
 if k in binding[1]['consumers']:
  assert 'AR-W06' in required
  required.add('AR-50')
 assert required<=available
 if k==binding[1]['producer']:available.add('AR-50')
 available.update(n['output_artifacts'])
 assert n['output_artifacts'][0] in nodes[target]['precondition_artifacts']
 row=next(x for x in spec.read_text().splitlines() if x.startswith(f'|{539+i} {k}|'))
 assert row.endswith(f'|S{i:02} → {target}|F{i:02}|')
 for ok in (True,False):
  cases=[v for v in itertools.product([True,False,None],repeat=5) if all(v)==ok]
  host.append(dict(edge=f"NL013-W-{'S' if ok else 'F'}{i:02}",origin=k,target=target if ok else 'W-STOP',required_on_success=sorted(required),count=len(cases),example=cases[0],source=n['source_occurrence'],rule=row))
for h in host:
 k=h['origin']
 assert W_TARGETS[h['edge']]==h['target']
 assert decide(k,dict(zip(RULES[k],h['example'])))==h['edge']
assert {h['target'] for h in host}|{'W-01'}==set(nodes)
historical={t:[e['from_node'] for e in m['edges'] if e['to_node']==t] for t in ['H-END','H-STOP']}
assert historical=={'H-END':['H-09'],'H-STOP':[f'H-{i:02}' for i in range(1,10)]}
origins=[]
for a in m['artifacts']:
 owners=a['producers']+a['external_origins']
 assert len(owners)==(2 if a['artifact_id']=='STOP_RECORD' else 1)
 for owner in owners:origins.append(dict(id=a['artifact_id'],owner=owner,consumers=a['consumers'],source=a['source_occurrences']))
auth=[]
for a in m['authorities']:
 assert all(a[k]['status']=='UNKNOWN' for k in ['action_time','effective_time','expiry_time'])
 key=a['authority_id']
 auth.append(dict(original=a,missing={'AUT-EDGE-PE-03':'PF-03M','AUT-NODE-W-04':'NL013-W-F04','AUT-NODE-ND-49':'DENY-ND49'}.get(key,'DENY-'+key.split('-')[-1]),time='UNKNOWN_NO_SOURCE_RECORD'))
# Reproduce all original classifications. Remove only the display cap on missing witnesses in memory.
evaluator=r/'validation/model_guards.py'
assert sha(evaluator)=='e543202c49d2448243e052fa5130c90a12b21a2f242c6170ce775a38b4be31dd'
ns={}
exec(compile(evaluator.read_text().replace('if len(unclassified) < 8:', 'if True:'),str(evaluator),'exec'),ns)
counter=[]
for t in m['decision_tables']:
 k=t['node_id']
 if not k.startswith('P-'):continue
 guards=[g for g in m['guards'] if g['guard_id'] in t['compiled_guard_ids']]
 pre=next(n['precondition_artifacts'] for n in m['nodes'] if n['node_id']==k)
 rebuilt=ns['build_decision_table'](k,guards,pre)
 assert all(rebuilt[x]==t[x] for x in ['rows','overlap_count','unclassified_count','evaluated_assignments']),k
 fallback=next(x for x in spec.read_text().splitlines() if x.startswith('|'+k+'|')).split('|')[-2]
 assert FALLBACK[k]==fallback
 # Historical witnesses do not carry a validated new binding.
 assert decide(k,dict.fromkeys(RULES[k],True))==fallback
 for c in rebuilt['overlaps']+rebuilt['unclassified']:
  counter.append(dict(**c,proposed_stop=fallback))
assert len(counter)==105
out=dict(status='SOURCE_REVIEW_ONLY',revision=sha(spec),external_links=external_links,ar50_source_occurrences=binding,host=host,history=historical,artifacts=origins,authorities=auth,counterexamples=counter)
Path(sys.argv[1]).write_text(json.dumps(out,ensure_ascii=False,indent=2))
print(len(host),len(origins),len(auth),len(counter),out['revision'])
