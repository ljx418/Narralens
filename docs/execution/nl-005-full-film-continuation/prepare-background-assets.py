"""Prepare clean source derivatives, not finished video. No project/Job writes.
Run serially under the existing media-edit resource guard. Unknown partials refuse.
"""
from pathlib import Path
import hashlib,json,subprocess,sys,wave
ROOT=Path(__file__).resolve().parent
CACHE=Path('/home/administrator/.cache/narralens-nl005-fullfilm')
ASSETS=CACHE/'backgrounds'

def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
    return h.hexdigest()

def run(args,log):
    with log.open('x') as f:
        f.write(json.dumps(args,ensure_ascii=False)+'\n');f.flush()
        subprocess.run(args,stdout=f,stderr=f,check=True,timeout=600)

def main(plan_path=None,cache=None,select=None,receipt_path=None, *, quality=False, shots=None):
    # Optional parameters exist so other seats can reuse this exact pipeline
    # against a different plan and an isolated cache. Defaults reproduce the
    # original behaviour byte for byte.
    plan=json.loads(Path(plan_path or (ROOT/'fullfilm-source-map.json')).read_text())
    cache_dir=Path(cache) if cache else CACHE
    assets=cache_dir/'backgrounds'
    assets.mkdir(parents=True,exist_ok=True)
    receipts=[]
    for p in plan['paragraphs']:
        if select and p['chapter_id']!=select:continue
        if shots is not None and p['paragraph_id'] not in shots:continue
        pid=p['paragraph_id'];work=cache_dir/'prepare'/pid;work.mkdir(parents=True,exist_ok=True)
        out=assets/(pid+'.mp4');receipt=assets/(pid+'.json')
        inputs={'version':1,'paragraph':p,'width':1920,'height':1080,'fps':30,'extra_tail_frames':1,
                'graphics':False,'subtitles':False,'audio':False}
        if quality:inputs["encoding"]="veryfast-crf19-4800k-v1"
        identity=hashlib.sha256(json.dumps(inputs,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
        if receipt.exists():
            prior=json.loads(receipt.read_text());assert prior['input_digest']==identity and prior['sha256']==sha(out)
            receipts.append(prior);print('REUSE',pid,flush=True);continue
        assert not out.exists(),('UNKNOWN_DERIVATIVE_OUTCOME',str(out))
        pieces=[]
        for index,cut in enumerate(p['background_slices']):
            assert sha(cut['source_path'])==cut['source_sha256'],('SOURCE_CHANGED',cut['source_key'])
            piece=work/(str(index)+'.mp4');log=work/(str(index)+'.log')
            assert not piece.exists() and not log.exists(),('INSPECT_PARTIAL_PREPARATION',pid,index)
            crop=cut['crop'];extra=1 if index==len(p['background_slices'])-1 else 0
            filters=(f'crop={crop[2]}:{crop[3]}:{crop[0]}:{crop[1]},' if crop else '')
            filters+='scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=30,setpts=PTS-STARTPTS'
            if extra:filters+=',tpad=stop_mode=clone:stop_duration=0.1'
            run(['ffmpeg','-nostdin','-v','error','-threads','1','-ss',str(cut['source_offset_seconds']),'-i',cut['source_path'],
                '-vf',filters,'-frames:v',str(cut['duration_frames']+extra),'-an','-c:v','libx264','-preset','veryfast' if quality else 'ultrafast',
                '-crf','19' if quality else '24','-maxrate','4800k' if quality else '2000k','-bufsize','9600k' if quality else '4000k','-g','60','-pix_fmt','yuv420p','-threads','1','-filter_threads','1',str(piece)],log)
            pieces.append(piece)
        listing=work/'concat.txt';listing.write_text(''.join(f"file '{p}'\n" for p in pieces))
        run(['ffmpeg','-nostdin','-v','error','-threads','1','-f','concat','-safe','0','-i',str(listing),'-map','0:v:0',
             '-c','copy','-movflags','+faststart',str(out)],work/'concat.log')
        probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries',
              'stream=nb_frames,width,height,r_frame_rate','-of','json',str(out)],timeout=30))['streams'][0]
        assert int(probe['nb_frames'])==p['duration_frames']+1 and probe['r_frame_rate']=='30/1'
        facts={'paragraph_id':pid,'path':str(out),'input_digest':identity,'sha256':sha(out),'bytes':out.stat().st_size,
            'frame_count':p['duration_frames']+1,'shot_frames':p['duration_frames'],'probe':probe,
            'lineage':sorted({s['source_sha256'] for s in p['background_slices']}),'purpose':'illustrative background only',
            'source_keys':sorted({s['source_key'] for s in p['background_slices']}),'adopted':False}
        receipt.write_text(json.dumps(facts,ensure_ascii=False,indent=2)+'\n');receipts.append(facts)
        for piece in pieces:piece.unlink() # Only this script's regenerable intermediate encodes.
        print('PREPARED',pid,p['duration_frames'],facts['bytes'],flush=True)
    summary=Path(receipt_path) if receipt_path else ROOT/('background-preparation-'+(select or 'all')+'.json')
    summary.write_text(json.dumps({'status':'SOURCE_DERIVATIVES_NOT_REGISTERED_OR_ADOPTED',
        'receipts':receipts,'no_voice_regenerated':True,'no_final_render':True},ensure_ascii=False,indent=2)+'\n')
    # PCM concatenation preserves every selected sample; no speed transform or TTS.
    if not select and shots is None:
        master=cache_dir/'full-narration.wav';record=cache_dir/'full-narration.json'
        hashes=[c['audio_sha256'] for c in plan['chapters']]
        if record.exists():
            previous=json.loads(record.read_text());assert previous['inputs']==hashes and previous['sha256']==sha(master)
        else:
            assert not master.exists(),'UNKNOWN_MASTER_OUTCOME'
            with wave.open(str(master),'wb') as output:
                output.setparams((1,2,24000,0,'NONE','not compressed'))
                for chapter in plan['chapters']:
                    assert sha(chapter['audio_path'])==chapter['audio_sha256']
                    with wave.open(chapter['audio_path'],'rb') as source:
                        for block in iter(lambda:source.readframes(24000),b''):output.writeframes(block)
            with wave.open(str(master),'rb') as source:assert source.getnframes()==plan['total_frames']*800
            record.write_text(json.dumps({'inputs':hashes,'sha256':sha(master),'path':str(master),'frames':plan['total_frames'],'speed_transform':False},indent=2)+'\n')

if __name__=='__main__':main(select=sys.argv[1] if len(sys.argv)>1 else None)
