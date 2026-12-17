"""Read-only baseline comparison. Never opens Host or writes source media."""
from pathlib import Path
import sys, json, hashlib, subprocess
r=Path.home()/'.local/state/narralens-quality-1216'
dest=Path(sys.argv[1])
def load(f):return json.loads(f.read_text())
def sha(f):
    with f.open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def save(key,obj):(dest/(key+'.json')).write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n')
m=Path('docs/execution/nl-014-consolidated-acceptance/NL013_MATRIX_FULL_REBUILD_CANDIDATE_R1_20261213_R2')
assert sha(m/'matrix-source.json')=='c136e4cc048439505b4a5373ee4d9148d5170f8bdf6185cddce6226e044ac633'
checks={row[66:]:row[:64] for row in (m/'SHA256SUMS.txt').read_text().splitlines()}
extras=set(str(f.relative_to(m)) for f in m.rglob('*') if f.is_file())-set(checks)-{'SHA256SUMS.txt'}
failed=[k for k,v in checks.items() if not (m/k).is_file() or sha(m/k)!=v]
matrix=load(m/'matrix-source.json')
save('matrix-readback',dict(source_sha=sha(m/'matrix-source.json'),listed=len(checks),extra=sorted(extras),failed=failed,gates=load(m/'manifest.json')['gates'],host=matrix['host_topology'],identity=matrix['artifact_identity']['multi_producer_or_external_artifacts'],unknown_times=sum(a['action_time']['status']=='UNKNOWN' for a in matrix['authorities']),decision_tables=matrix['decision_tables'],scope='Evidence only. No revised authority or gate changes.'))
source=next((r/'host/snapshots').glob('*/1e6ecae4*/source'))
b=load(source/'draft-plan.json')
shots=b['storyboard']['shots']
for a in load(source/'prepared-native.json')['assets']:
    assert a['license']['status']=='cleared' and sha(source/a['path'])==a['sha256']
rows=[];sizes={};start=0
for shot,p in zip(shots,load(r/'plan.json')['paragraphs'],strict=True):
    s=start
    for c in p['background_slices']:
        path=Path(c['source_path']);key=c['source_sha256']
        if key not in sizes:
            assert sha(path)==key
            sizes[key]=list(map(int,subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',path]).decode().strip().split(',')))
        w,h=c['crop'][2:] if c['crop'] else sizes[key]
        assert c['film_start_frame']==start
        rows.append(dict(index=len(rows),shot=shot['shot_id'],start=start,length=c['duration_frames'],height=min(h,w*9/16),source=key,offset=c['source_offset_seconds'],uid=c['uid']))
        start+=c['duration_frames']
    assert start-s==shot['duration_frames']
assert start==39095
report=dict(sources=len(sizes),shots=len(shots),frames=start,exposure={n:sum(c['length'] for c in rows if c['height']<n) for n in (1080,541)})
print(report)
save('baseline',dict(**report,rows=rows))
