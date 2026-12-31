"""Inspect an explicitly selected local Draqiva handoff. Never issue a clip grant."""
import hashlib
import json
import re
from pathlib import Path

from narration_import import _regular, _source, _read, require, decode
from studio_sources import plain

EMOTIONS = dict(neutral='平静', warm='温暖', curious='好奇', bright='轻快',
                serious='郑重', reflective='沉思')
SCOPES = {'reference', 'direct', 'training', 'public', 'commercial'}


def identifier(value):
    require(isinstance(value, str) and re.fullmatch('[a-zA-Z0-9_-]{1,48}', value), 'id')
    return value


def inspect(path):
    """Read fresh on each request. Return only counts and public category names."""
    try:
        return _inspect(plain(Path(path)))
    except (ValueError, OSError, TypeError, KeyError, RecursionError, OverflowError):
        raise ValueError('emotion invalid') from None


def _selected(doc, speaker):
    """Check the same recorder contract on inspection, production and re-use."""
    require(isinstance(doc,dict) and doc.get('format')=='draqiva.emotion@1'
            and doc.get('speaker_id',speaker)==speaker and isinstance(doc.get('takes'),list)
            and type(doc.get('revision')) is int and doc['revision']>0,'manifest')
    require(not re.fullmatch(r'CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]',speaker.upper()),'speaker')
    seen, chosen = set(), {}
    for row in doc['takes']:
        require(isinstance(row,dict) and row.get('speaker_id')==speaker,'speaker')
        key=identifier(row.get('id'))
        require(key not in seen and row.get('file')==key+'.wav','id')
        seen.add(key)
        mood=row.get('emotion')
        grants=row.get('scopes')
        require(isinstance(grants,dict) and set(grants)==SCOPES
                and all(type(v) is bool for v in grants.values()),'scope')
        require(type(row.get('selected')) is bool and type(row.get('revoked')) is bool
                and row.get('consent') is True,'state')
        require(isinstance(mood,str) and mood in EMOTIONS
                and type(row.get('version')) is int and row['version']>0
                and type(row.get('intensity')) is int and 1<=row['intensity']<=3
                and isinstance(row.get('text'),str) and 0<len(row['text'].strip())<=500
                and isinstance(row.get('sha256'),str) and re.fullmatch('[0-9a-f]{64}',row['sha256']),'metadata')
        if row['selected']:
            require(not row['revoked'] and mood not in chosen,'state')
            chosen[mood]=row
    return chosen


def _reference_text(row):
    require('<|' not in row['text'],'script')


def _inspect(path):
    require(path.name == 'handoff.json', 'manifest')
    raw = _read(_regular(path,'manifest'))
    doc = json.loads(raw.decode('utf8'))
    speaker = identifier(path.parent.name)
    selected = _selected(doc,speaker)
    try:
        live = 'speaker_id' in doc and path.parent.parent.samefile(recorder_root())
    except (OSError,ValueError):
        live = False
    chosen = set()
    for mood,row in selected.items():
        if not row['scopes']['reference']:
            continue
        _reference_text(row)
        data = _read(_source(path.parent, row['file']))
        require(hashlib.sha256(data).hexdigest() == row['sha256'], 'digest')
        decode(data)
        chosen.add(mood)
    require(_read(_regular(path, 'manifest')) == raw, 'changed')
    names = [v for k, v in EMOTIONS.items() if k in chosen]
    missing = [v for k, v in EMOTIONS.items() if k not in chosen]
    note = '。未核到参考授权或首选的类别可跳过，不必补录' if missing else ''
    origin = '录音台实时清单' if live else '仅核对文件，试配前请重新选择录音台实时清单'
    return dict(available=names, live=live, message=f"{origin}。含参考授权标记 {len(names)}/6 类"
                + (' · ' + '、'.join(names) if names else '') + note + '。未合成或采用录音。')


def recorder_root():
    """Read-only data root. Never interpret a project or HTTP string as a directory."""
    import os
    default=Path(__file__).resolve().parents[4]/'Draqiva/recordings/emotions'
    return plain(Path(os.environ.get('NARRALENS_EMOTION_ROOT',default)))


def _resolve(path, mood, purpose, text=None):
    path=plain(path)
    require(path.name=='handoff.json' and path.parent.parent.samefile(recorder_root()),'location')
    speaker=identifier(path.parent.name)
    raw=_read(_regular(path,'manifest'))
    doc=json.loads(raw.decode('utf8'))
    chosen=_selected(doc,speaker)
    require('speaker_id' in doc and mood in chosen,'manifest')
    r=chosen[mood]
    require(purpose in ('reference','direct') and r['scopes'][purpose],purpose)
    if purpose=='reference':_reference_text(r)
    else:require(text==r['text'],'metadata')
    data=_read(_source(path.parent,r['file']))
    require(hashlib.sha256(data).hexdigest()==r['sha256'],'digest')
    require(_read(_regular(path,'manifest'))==raw,'changed')
    proof=dict(owner=speaker,emotion=mood,take=r['id'],revision=doc['revision'],
               manifest=hashlib.sha256(raw).hexdigest())
    return proof,data


def _direct(path, mood, text):
    return _resolve(path, mood, 'direct', text)


def _token(proof):
    return 'dq1-'+hashlib.sha256(json.dumps(proof,sort_keys=True).encode()).hexdigest()[:60]


def verify_direct(folder,token,source,text):
    """Never let a staged WAV or the local PCM cache stand in for live consent."""
    try:
        require(re.fullmatch(r'dq1-[0-9a-f]{60}',token),'authorization')
        proof=json.loads(_read(_regular(folder/(token+'.json'),'proof')))
        require(isinstance(proof,dict) and _token(proof)==token,'proof')
        path=recorder_root()/identifier(proof['owner'])/'handoff.json'
        current,data=_direct(path,proof['emotion'],text)
        require(proof==current and source['file']==current['take']+'.wav' and
                source['sha256']==hashlib.sha256(data).hexdigest(),'changed')
    except (OSError,KeyError,ValueError,TypeError,OverflowError,RecursionError):
        raise ValueError('trial expired') from None


def direct_plan(root,plan,path,moods):
    """Explicit local-preview proposal for matching lines, no synthesis or publication."""
    import narration_import as ni
    try:
        require(isinstance(moods,list) and 1<=len(plan)==len(moods)<=len(EMOTIONS)
                and len(set(moods))==len(moods),'plan')
        inputs=[_direct(path,mood,shot['label']) for shot,mood in zip(plan,moods)]
        require(len({proof['manifest'] for proof,_ in inputs})==1,'changed')
        (root/ni.FOLDER).mkdir(exist_ok=True)
        folder=ni._folder(root)
        result=[]
        for shot,(proof,data) in zip(plan,inputs):
            token=_token(proof)
            name=proof['take']+'.wav'
            end=len(decode(data))/(2*ni.RATE)
            require(1<=end<=29,'duration')
            for dest,blob in [(folder/(token+'.json'),json.dumps(proof).encode()),(folder/name,data)]:
                if dest.exists():
                    require(_read(_regular(dest,'cached'))==blob,'changed')
                else:
                    ni._create(dest,blob)
            line=dict(id=shot['id'],file=name,sha256=hashlib.sha256(data).hexdigest(),
                      text=shot['label'],start=0,end=end)
            result.extend(ni.bind(root,[shot],dict(format=ni.FORMAT,scope='local-preview',
                                      authorization=token,lines=[line])))
        return result
    except (OSError,KeyError,ValueError,TypeError,OverflowError,RecursionError):
        raise ValueError('direct invalid') from None


def _hash(value):
    if isinstance(value, str):
        return hashlib.sha256(value.encode('utf8')).hexdigest()
    return hashlib.sha256(json.dumps(value, sort_keys=True, allow_nan=False).encode()).hexdigest()


def _capture(receipt, audio):
    """Validate the local producer's flat draqiva.reference@1 receipt."""
    fields = {'format', 'scope', 'speaker_id', 'take_id', 'revision', 'emotion',
              'handoff_sha256', 'text_sha256', 'instruction_sha256', 'shot_id',
              'model_id', 'run_id', 'wav_sha256'}
    require(isinstance(receipt, dict) and set(receipt) == fields
            and receipt['format'] == 'draqiva.reference@1' and receipt['scope'] == 'local-preview'
            and type(receipt['revision']) is int and receipt['emotion'] in EMOTIONS
            and receipt['wav_sha256'] == hashlib.sha256(audio).hexdigest(), 'producer receipt')
    proof = dict(owner=receipt['speaker_id'], take=receipt['take_id'], revision=receipt['revision'],
                 emotion=receipt['emotion'], manifest=receipt['handoff_sha256'])
    return dict(reference=proof, shot=receipt['shot_id'], text=receipt['text_sha256'],
                model=receipt['model_id'], run=receipt['run_id'], instruction=receipt['instruction_sha256'])


def _check_reference(capture, shot_id, text):
    require(set(capture) == {'reference', 'shot', 'text', 'model', 'run', 'instruction'}
            and capture['shot'] == shot_id and capture['text'] == _hash(text), 'script changed')
    identifier(capture['model'])
    identifier(capture['run'])
    require(re.fullmatch('[0-9a-f]{64}', capture['instruction']), 'instruction')
    proof = capture['reference']
    path = recorder_root() / identifier(proof['owner']) / 'handoff.json'
    current, data = _resolve(path, proof['emotion'], 'reference')
    require(current == proof, 'reference changed')
    return data


def _derived_name(record):
    return 'dqs-' + _hash(record)[:60] + '.wav'


def stage_synthesis(root, plan, outputs, *, grant):
    """Package an approved local batch. The producer attests the run, not the browser.
    outputs yields (finished WAV bytes, producer receipt) in shot order.
    Return the standard receipt only after the whole batch checks out.
    """
    import narration_import as ni
    require(plan, 'plan')
    authorization = 'dqs-' + identifier(grant)
    (root / ni.FOLDER).mkdir(exist_ok=True)
    folder = ni._folder(root)
    lines = []
    for shot, (audio, receipt) in zip(plan, outputs, strict=True):
        capture = _capture(receipt, audio)
        reference = _check_reference(capture, shot['id'], shot['label'])
        pcm = decode(audio)
        require(pcm != decode(reference), 'direct recording')
        record = dict(capture=capture, authorization=authorization,
                      sha256=hashlib.sha256(audio).hexdigest(), start=0., end=len(pcm)/(2*ni.RATE))
        name = _derived_name(record)
        for dest, data in [(folder / (name + '.json'), json.dumps(record, sort_keys=True).encode()),
                           (folder / name, audio)]:
            if dest.exists():
                require(_read(_regular(dest, 'cached')) == data, 'changed')
            else:
                ni._create(dest, data)
        lines.append(dict(id=shot['id'], text=shot['label'], file=name,
                          sha256=record['sha256'], start=0., end=record['end']))
    receipt = dict(format=ni.FORMAT, scope='local-preview', authorization=authorization, lines=lines)
    ni.bind(root, plan, receipt)
    return receipt


def verify_synthesis(folder, authorization, source, text, shot_id, *, cue=None):
    """Recheck the live grant even on cache hits, undo, reopen and replay."""
    try:
        name = source['file']
        require(re.fullmatch(r'dqs-[a-zA-Z0-9_-]{1,48}', authorization)
                and re.fullmatch(r'dqs-[a-f0-9]{60}\.wav', name), 'grant')
        record = json.loads(_read(_regular(folder / (name + '.json'), 'proof')))
        require(_derived_name(record) == name and record['authorization'] == authorization
                and all(record[k] == source[k] for k in ('sha256', 'start', 'end')), 'proof')
        _check_reference(record['capture'], shot_id, text)
        mood=record['capture']['reference']['emotion']
    except (OSError, KeyError, ValueError, TypeError, OverflowError, RecursionError):
        raise ValueError('trial expired') from None

    check_direction(cue,mood,record['capture']['instruction'])
    return EMOTIONS[mood]


def _cue_key(doc):
    return _hash([doc['id'],doc['revision'],doc.get('brief',''),
                  [(r['id'],r['label']) for r in doc['plan']]])


def direction(doc, text):
    """Local notes for this cut only. Never imply that a model has run."""
    scope,sep,reading=text.partition('，读法：')
    match=re.fullmatch(r'第([1-9][0-9]{0,2})(?:至([1-9][0-9]{0,2}))?镜配音用(.{2})',scope)
    remove=re.fullmatch(r'撤回第([1-9][0-9]{0,2})(?:至第?([1-9][0-9]{0,2}))?镜配音安排',text)
    if not match and not remove and text!='撤回本版配音安排':return None
    notes={}
    if match:
        first,last=int(match[1]),int(match[2] or match[1])
        mood=next((k for k,v in EMOTIONS.items() if v==match[3]),None)
        require(mood and first<=last<=len(doc['plan']) and
                (not sep or (0<len(reading.strip())<=100 and '<|' not in reading and
                             '\n' not in reading and '，读法：' not in reading)), 'voice cue')
        notes={str(i):dict(emotion=mood,instruction=reading.strip() or None)
               for i in range(first,last+1)}
    key=_cue_key(doc)
    previous=active_directions(doc)
    if remove:
        first,last=int(remove[1]),int(remove[2] or remove[1])
        require(first<=last<=len(doc['plan']),'voice cue')
        notes={k:v for k,v in previous.items() if not first<=int(k)<=last}
    elif notes:notes={**previous,**notes}
    require(previous!=notes,'unchanged')
    reply=(f'本版已安排 {len(notes)} 镜。仅供本机制作，声音未改变。' if notes
           else '已撤回本版配音安排。已采用的声音未改变。')
    if remove:
        reply=f'已撤回 {len(previous)-len(notes)} 镜读法，保留 {len(notes)} 镜。已采用的声音未改变。'
    # Store the delta, not an entire long manuscript on every turn.
    delta={i:v for i,v in notes.items() if previous.get(i)!=v}
    cue=dict(key=key,clear=not notes,changes=delta)
    if remove and notes:cue['removed']=[k for k in previous if k not in notes]
    doc.setdefault('dialog',[]).append(dict(user=text,answer=reply,refs=[],engine='local-command',
        voiceCue=cue))
    return dict(message=reply)


def active_directions(doc):
    if not doc.get('plan') or not doc.get('revision') or not doc.get('id'):return {}
    if not any(turn.get('voiceCue') for turn in doc.get('dialog',[])):return {}
    key=_cue_key(doc)
    notes={}
    for turn in doc.get('dialog',[]):
        cue=turn.get('voiceCue')
        if not cue or turn.get('engine')!='local-command' or cue.get('key')!=key:continue
        if cue['clear']:notes.clear()
        else:
            for k in cue.get('removed',[]):notes.pop(k,None)
            notes.update(cue['changes'])
    return notes


def reference_jobs(doc, speaker, first, last, model, run):
    """Trusted producer gets render_preview kwargs locally, never via browser or chat."""
    from studio_director import stale_shots
    require(doc.get('mode')=='knowledge' and not doc.get('pending') and not stale_shots(doc)
            and 1<=first<=last<=len(doc['plan']),'stale')
    notes=active_directions(doc)
    # Produce contiguous parts independently. deliver() still checks the whole
    # requested decision range before replacing the project's staged receipt.
    require(notes,'voice mismatch')
    identifier(run)
    path=recorder_root()/identifier(speaker)/'handoff.json'
    proofs={}
    jobs=[]
    for i in range(first,last+1):
        cue=notes.get(str(i))
        require(cue,'voice cue')
        mood=cue['emotion']
        if mood not in proofs:proofs[mood]=_resolve(path,mood,'reference')[0]
        proof=proofs[mood]
        row=doc['plan'][i-1]
        require(row['label'].strip() and len(row['label'])<=100 and '<|' not in row['label'],'script')
        jobs.append(dict(take_id=proof['take'],revision=proof['revision'],text=row['label'],
                         instruction=cue['instruction'],shot_id=identifier(row['id']),
                         model_id=identifier(model),run_id=identifier(f'{run}-{i}')))
    require(len({j['shot_id'] for j in jobs})==len(jobs) and
            {p['manifest'] for p in proofs.values()}=={hashlib.sha256(_read(_regular(path,'manifest'))).hexdigest()},
            'reference changed')
    return jobs


def prepare_jobs(project_id, revision, speaker, first, last, model, run):
    """Local producer entry. Read just in time, keep scripts out of logs and argv."""
    import studio
    root = plain(studio.project(project_id))
    require(root.name == '.narralens', 'project')
    with plain(root/'write.lock').open('a') as lock:
        studio._lock(lock)
        doc = studio.fc.read(plain(root/'project.json'))
        require(doc.get('id') == project_id and revision and doc.get('revision') == revision, 'stale')
        jobs = reference_jobs(doc, speaker, first, last, model, run)
        require(studio.project(project_id) == root, 'stale')
        return jobs


def check_direction(cue,mood,instruction):
    if cue:
        require(mood==cue['emotion'] and instruction==_hash(cue['instruction'] or ''),'voice mismatch')


def deliver(project_id, revision, batch, names):
    """Local producer only. Never register paths or mutate the actual storyboard."""
    import os
    import tempfile
    import studio
    from studio_sources import absent

    root = plain(studio.project(project_id))
    require(root.name == '.narralens', 'project')
    batch = plain(Path(batch))
    require(1 <= len(names) <= 999 and len(set(names)) == len(names), 'batch')
    with plain(root/'write.lock').open('a') as lock:
        studio._lock(lock)
        doc = studio.fc.read(plain(root/'project.json'))
        require(doc.get('mode') == 'knowledge' and doc.get('id') == project_id and
                revision and doc.get('revision') == revision and not doc.get('pending')
                and not studio.director.stale_shots(doc), 'stale')
        plan = doc['plan']
        require(len(names) <= len(plan), 'batch')
        records = []
        for name in names:
            path = _regular(batch/(identifier(name)+'.json'), 'receipt')
            require(path.stat().st_size <= 16384, 'receipt')
            record = json.loads(_read(path))
            require(isinstance(record,dict), 'receipt')
            records.append(record)
        ids = [row['id'] for row in plan]
        require(len(set(ids)) == len(ids), 'id')
        start = ids.index(records[0].get('shot_id'))
        end = start + len(names)
        require(end <= len(plan) and ids[start:end] == [r.get('shot_id') for r in records], 'order')
        notes=active_directions(doc)
        require(all(start<int(k)<=end for k in notes), 'voice mismatch')
        require(len({identifier(r.get('speaker_id')) for r in records}) == 1, 'speaker')
        for i,record in enumerate(records,start+1):
            check_direction(notes.get(str(i)),record.get('emotion'),record.get('instruction_sha256'))
        if len(names) < len(plan):
            import narration_local
            require(all('narrationImport' in row for row in plan),'trial base')
            for a,b in narration_local._groups(plan):
                require(not (a < start < b or a < end < b), 'trial group')
        pairs = ((_read(_regular(batch/(name+'.wav'),'wav')), record)
                 for name,record in zip(names,records,strict=True))
        receipt = stage_synthesis(root,plan[start:end],pairs,grant=_hash(records)[:40])
        dest = root/'narration-receipt.json'
        if not absent(dest):
            existing = json.loads(_read(_regular(dest,'receipt')))
            if existing == receipt:
                return start+1,end
        # A failed handoff must leave the previous receipt usable.
        with tempfile.NamedTemporaryFile(dir=root,delete=False) as stream:
            temp = Path(stream.name)
            try:
                stream.write(json.dumps(receipt,ensure_ascii=False).encode())
                stream.flush()
                os.fsync(stream.fileno())
            except BaseException:
                temp.unlink(missing_ok=True)
                raise
        try:
            require(studio.project(project_id)==root and
                    studio.fc.read(plain(root/'project.json'))==doc, 'stale')
            temp.replace(dest)
        finally:
            temp.unlink(missing_ok=True)
        return start+1,end


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description='将本机参考声合成回执交接给已登记的知识作品')
    parser.add_argument('project')
    parser.add_argument('revision')
    parser.add_argument('batch',type=Path)
    parser.add_argument('names',nargs='+')
    args=parser.parse_args()
    try:
        first,last=deliver(args.project,args.revision,args.batch,args.names)
    except (OSError,ValueError,KeyError,TypeError,OverflowError,RecursionError):
        parser.exit(1,'未交接，请核对作品版本、写锁、镜头顺序、文件及实时授权。\n')
    span=str(first) if first==last else f'{first}至{last}'
    print(f'第{span}镜已交接，待预览，未采用。')
