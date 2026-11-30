"""Read only retained actual deliveries; extract no new video or audio content."""
import hashlib,json,subprocess
from pathlib import Path
B=Path(__file__).resolve().parent
before=json.loads((B/'real-topic-delivery-success-002.json').read_text())
after=json.loads((B/'real-swap-delivery-success-001.json').read_text())
def audio_digest(path):
 p=subprocess.Popen(['ffmpeg','-hide_banner','-nostdin','-loglevel','error','-threads','1','-i',path,'-map','0:a:0','-c:a','copy','-f','adts','pipe:1'],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
 h=hashlib.sha256();n=0
 for chunk in iter(lambda:p.stdout.read(65536),b''):h.update(chunk);n+=len(chunk)
 error=p.stderr.read();code=p.wait()
 if code:raise RuntimeError('ACTUAL_AUDIO_READ_FAILED')
 return {'sha256':h.hexdigest(),'bytes':n,'command_exit':code}
a=audio_digest(before['output']);b=audio_digest(after['output'])
value={'scope':'actual exported AAC elementary streams, no regeneration','before_job':before['job_id'],'after_job':after['job_id'],'before':a,'after':b,'encoded_narration_identical':a==b,'human':'NOT_RUN'}
(B/'swap-actual-audio-comparison-001.json').write_text(json.dumps(value,indent=2)+'\n')
print(json.dumps(value))
