"""Summarize local evidence without exposing host credentials or media."""
from pathlib import Path
import json,sys,hashlib,subprocess
root,old,out=map(Path,sys.argv[1:])
e=root/'evidence'
read=lambda f:json.loads(f.read_text())
logs=lambda file:[json.loads(x) for x in file.read_text().splitlines()]
def sha(f):
 with f.open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
delivery=read(out/'delivery.json')
movie=out/'六章图解.mp4'
assert delivery['artifact_ref']['sha256']==sha(movie)
assert delivery['snapshot_id']==read(e/'chapters-coordinator-apply.json')['response']['snapshot_id']
assert delivery['job_id']==read(e/'retry-task-http.json')['response']['job_id']
assert delivery['qc']=='passed' and delivery['state']=='ready'
b=read(e/'chapters-storyboard.json')
assert sha(old/'subtitles.vtt')==sha(out/'subtitles.vtt')
assert all(sha(out/x['file'])==x['sha256'] for x in read(e/'chapters-review-media/download-receipts.json')['parts'] if x['file'].endswith(('.json','.vtt')))
cuts=read(root/'summary.json')
assert len([r for r in cuts['shots'] if r['notice']])==19
assets=read(e/'inventory-129.json')['items']
assert {a['sha256'] for a in assets}=={r['sha256'] for r in read(e/'local-review-129.json')['declarations']}
assert len(assets)==129
probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_type,width,height,nb_frames,r_frame_rate,duration','-of','json',movie]))['streams']
v=next(x for x in probe if x['codec_type']=='video')
assert (v['width'],v['height'],v['r_frame_rate'],v['nb_frames'])==(1920,1080,'30/1','39095')
assert 'frame=39095\n' in (root/'final-decode.txt').read_text() and (root/'final-decode.txt').read_text().endswith('progress=end\n')
guards=[logs(x) for x in sorted(root.glob('guard-*.jsonl'))]
samples=[l['state'] for g in guards for l in g if l['event']=='sample']
jobs=[logs(e/(name+'-history.jsonl')) for name in ['full-film-export','retry']]
scenes=[dict(id=s['scene_id'],start=s['timing_binding']['shot_start_frame'],frames=s['duration_frames'],steps=len(s['reveal_steps'])) for s in b['explainer_scenes']]
receipt=dict(baseline='ab59dac1',scope='Local technical trial only',human_acceptance=False,
 project=delivery['project_id'],snapshot=delivery['snapshot_id'],sha256=sha(movie),streams=probe,
 vtt_sha256=sha(out/'subtitles.vtt'),cues=len(b['subtitle_cues']),shots=len(b['shots']),scenes=scenes,
 inventory=len(assets),changed_shots=len(cuts['changed_shots']),exposure_frames=cuts['exposure_frames_below_effective_height'],
 preview=[{k:v for k,v in read(e/(s+'-review-media/native-check.json')).items() if k!='frames'} for s in ['sample','first_chapter','chapters']],
 guard=[dict(seconds=round(g[-1]['time']-g[0]['time']),peak_rss_bytes=g[-1]['sampled_peak_rss_bytes'],stops=g[-1]['resource_stop']) for g in guards],
 lowest_observed_bytes={k:min(x[k] for x in samples) for k in ['cache_disk_free','c_free','windows_available','wsl_available']},
 export_observed_seconds=round(jobs[-1][-1]['time']-jobs[0][0]['time']),attempts=[j[-1]['job']['state'] for j in jobs],
 tokens=dict(production='UNKNOWN',development='UNKNOWN',verification='UNKNOWN'))
print(json.dumps(receipt,ensure_ascii=False,indent=2))
