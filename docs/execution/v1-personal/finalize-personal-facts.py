"""Assemble evidence facts only; no business approval, rendering or DB writes."""
from pathlib import Path
import json,hashlib,subprocess,datetime
b=Path(__file__).resolve().parent;w=b.parents[3]/'Narralens-agents/main-integration'
# Explicit repository location: the documents and source are separate preserved worktrees.
w=Path('/mnt/c/workspace/videoworkline/Narralens-agents/main-integration')
sha=subprocess.check_output(['git','rev-parse','HEAD'],cwd=w,text=True).strip()
required=['native-readonly-warm-003/tests.exit','native-fresh-open-002/typecheck.exit','native-fresh-open-002/tests.exit','native-fresh-open-002/build.exit','final-combined-002/pure-related.exit','windows-personal-cold-start-007.exit','real-workbench-open-023.exit','real-workbench-open-024.exit','real-workbench-open-025.exit','final-runtime-readback.exit']
for p in required:assert (b/p).read_text().strip()=='0',p
records=[]
for number in ['023','024','025']:
 p=f'real-workbench-ui-{number}/observed.json';d=json.loads((b/p).read_text());assert d['state'].startswith('PASS_') and d['source_sha']==sha and d['host_generation']==26
 assert d['context']['project_revision']==3 and d['context']['native_ack']['instance_generation']==26
 assert all(x['status']==200 for r in d['caption_read_rounds'] for x in r['outcomes'])
 records.append({'path':p,'project_id':d['project_id'],'snapshot_id':d['context']['snapshot_id'],'source_digest':d['context']['source_digest'],'native_sync':d['context']['native_sync'],'generation':26,'caption_gets':sum(len(r['outcomes']) for r in d['caption_read_rounds']),'video':d['video'],'wav':d['wav']})
r=json.loads((b/'final-runtime-readback.json').read_text());assert r['source_sha']==sha and len(r['records'])==2
for d in r['records']:assert d['run']['state']=='completed' and d['context']['project_revision']==3
films=[]
for name in ['real-delivery-success-003.json','real-delivery-success-013.json','real-topic-delivery-success-002.json','real-swap-delivery-success-001.json']:
 d=json.loads((b/name).read_text());p=Path(d['output']);assert hashlib.file_digest(p.open('rb'),'sha256').hexdigest()==d['sha256'];films.append({'record':name,'output':str(p),'bytes':p.stat().st_size,'sha256':d['sha256'],'snapshot_id':d['snapshot_id']})
ready=json.loads((b/'human-entry-ready.json').read_text()) if (b/'human-entry-ready.json').exists() else None
if ready:
 assert ready['source_sha']==sha and json.loads((b/'human-report-headless-003/observed.json').read_text())['state']=='REPORT_HEADLESS_QA_PASS_NOT_HUMAN_ACCEPTANCE'
value={'state':('V1_READY_FOR_HUMAN_REVIEW' if ready else 'AUTOMATION_COMPLETE_REVIEW_PENDING'),'source_sha':sha,'observed_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'scope':'PRD v1.4 personal 60-180 second narration-led rough cut; not historical V1-Full','human':'NOT_RUN','required_commands':[{'exit_file':p,'actual_exit':0} for p in required],'browser_records':records,'films':films,'media_comparisons':['real-frame-comparisons-final.json','swap-actual-audio-comparison-001.json','real-swap-001-difference.json'],'source_capture_binding':'final-source-binding.json','limits':['no full-repository-suite or historical-Gate certification','native thumbnails/waveforms/implicit poster warm unavailable','UI delegates limited to 64 unexpired sessions per owner','fixed renderer uses chapter/shot-timed captions, not word alignment','real final read-only repair check did not re-adopt or re-render the four retained films','actual content and voice acceptability require human review','PROC0 unaccepted WIP and old cache producer pin gate not signed PASS; V2/V3 deferred'],'preserved_wip':'six PROC0 original files plus pre-existing main docs; no reset/stash/blanket add'}
(b/'checks-final.json').write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n');print(value['state'],sha)
