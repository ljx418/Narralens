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
