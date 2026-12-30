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


def _inspect(path):
    require(path.name == 'handoff.json', 'manifest')
    _regular(path, 'manifest')
    raw = _read(path)
    doc = json.loads(raw.decode('utf8'))
    require(isinstance(doc, dict) and doc['format'] == 'draqiva.emotion@1', 'format')
    require(type(doc['revision']) is int and doc['revision'] >= 0, 'revision')
    require(isinstance(doc['takes'], list), 'takes')
    speaker = identifier(path.parent.name)
    require(doc.get('speaker_id', speaker) == speaker, 'speaker')
    seen, chosen = set(), set()
    for row in doc['takes']:
        require(isinstance(row, dict) and row['speaker_id'] == speaker, 'speaker')
        key = identifier(row['id'])
        require(key not in seen, 'duplicate')
        seen.add(key)
        require(type(row['selected']) is bool and type(row['revoked']) is bool, 'state')
        if not row['selected'] or row['revoked']:
            continue
        require(row.get('consent') is True and row['file'] == key + '.wav', 'consent')
        grants = row['scopes']
        require(isinstance(grants, dict) and set(grants) == SCOPES
                and all(type(v) is bool for v in grants.values()), 'scope')
        if not grants['reference']:
            continue
        mood = row['emotion']
        require(mood in EMOTIONS and mood not in chosen, 'emotion')
        require(type(row['version']) is int and row['version'] > 0
                and type(row['intensity']) is int and 1 <= row['intensity'] <= 3
                and isinstance(row['text'], str) and row['text'].strip(), 'metadata')
        data = _read(_source(path.parent, row['file']))
        require(hashlib.sha256(data).hexdigest() == row['sha256'], 'digest')
        decode(data)
        chosen.add(mood)
    require(_read(_regular(path, 'manifest')) == raw, 'changed')
    names = [v for k, v in EMOTIONS.items() if k in chosen]
    missing = [v for k, v in EMOTIONS.items() if k not in chosen]
    note = '。未核到参考授权或首选的类别可跳过，不必补录' if missing else ''
    return dict(available=names, message=f"本次核验可供参考 {len(names)}/6 类"
                + (' · ' + '、'.join(names) if names else '') + note + '。未合成或采用录音。')


def recorder_root():
    """Read-only data root. Never interpret a project or HTTP string as a directory."""
    import os
    default=Path(__file__).resolve().parents[4]/'Draqiva/recordings/emotions'
    return plain(Path(os.environ.get('NARRALENS_EMOTION_ROOT',default)))


def _direct(path, mood, text):
    path=plain(path)
    require(path.name=='handoff.json' and path.parent.parent.samefile(recorder_root()),'location')
    speaker=identifier(path.parent.name)
    raw=_read(_regular(path,'manifest'))
    doc=json.loads(raw.decode('utf8'))
    require(isinstance(doc,dict) and doc['format']=='draqiva.emotion@1' and
            doc['speaker_id']==speaker and type(doc['revision']) is int and doc['revision']>0
            and isinstance(doc['takes'],list) and mood in EMOTIONS,'manifest')
    chosen={}
    seen=set()
    for r in doc['takes']:
        require(isinstance(r,dict) and r['speaker_id']==speaker,'speaker')
        key=identifier(r['id'])
        require(key not in seen and r['file']==key+'.wav','id')
        seen.add(key)
        require(type(r['revoked']) is bool and type(r['selected']) is bool,'state')
        if not r['selected']:continue
        require(r['emotion'] in EMOTIONS and r['emotion'] not in chosen and
                not r['revoked'] and r['consent'] is True,'state')
        chosen[r['emotion']]=r
    r=chosen[mood]
    scopes=r['scopes']
    require(isinstance(scopes,dict) and set(scopes)==SCOPES and
            all(type(v) is bool for v in scopes.values()) and scopes['direct'],'direct')
    require(isinstance(text,str) and 0<len(text.strip())<=500 and text==r['text']
            and type(r['intensity']) is int and 1<=r['intensity']<=3
            and type(r['version']) is int and r['version']>0,'metadata')
    data=_read(_source(path.parent,r['file']))
    require(hashlib.sha256(data).hexdigest()==r['sha256'],'digest')
    require(_read(_regular(path,'manifest'))==raw,'changed')
    proof=dict(owner=speaker,emotion=mood,take=r['id'],revision=doc['revision'],
               manifest=hashlib.sha256(raw).hexdigest())
    return proof,data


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
