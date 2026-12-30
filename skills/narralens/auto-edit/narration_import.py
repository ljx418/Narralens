"""Authorized per-sentence narration import. Local files only; no network, model or subprocess.

bind(root, plan, receipt) -> list
    Read the approved per-sentence WAV ranges staged in root/speech-import, cache each 48 kHz mono
    s16le slice under its own digest, write one authorization record per digest and return a new plan.
    Every original row field is kept; speech and spoken are dropped, foley is cleared and the row
    carries narrationImport instead.
verify(root, row) -> bytes
    Re-check revocation, script text, references and digests. For batch checks only,
    reuse proof of an exact source/range/PCM match after hashing the current source.
    Read and verify the authorization and cached PCM for every row on every request.
"""
from collections import OrderedDict
from threading import Lock
import hashlib
import json
import math
import os
import re
import stat
import tempfile
from pathlib import Path

import numpy as np

from narration_wave import MAX_INPUT, RATE, decode

FORMAT = 'narralens.import@1'
FOLDER = 'speech-import'
MIN_BYTES = 9600
MAX_BYTES = 2800000
NAME = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.wav')
TOKEN = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}')
SCOPE = re.compile(r'local-preview')
DIGEST = re.compile(r'[a-f0-9]{64}')
LINE_KEYS = {'id', 'text', 'file', 'sha256', 'start', 'end'}
SOURCE_KEYS = {'file', 'sha256', 'start', 'end'}
BINDING_KEYS = {'digest', 'text', 'source', 'authorization', 'scope', 'bytes', 'frames', 'seconds'}


def require(ok, why):
    if not ok:
        raise ValueError(why)


def _token(value, why):
    require(isinstance(value, str) and TOKEN.fullmatch(value), why)
    return value


def _digest(value, why):
    require(isinstance(value, str) and DIGEST.fullmatch(value), why)
    return value


def _number(value, why):
    require(type(value) in (int, float) and math.isfinite(value), why)
    return float(value)


def _no_web(node):
    """A receipt may not carry a web authorization of any kind."""
    if isinstance(node, str):
        require('http' not in node.lower(), 'web authorization')
    elif isinstance(node, dict):
        for key, value in node.items():
            require(isinstance(key, str) and 'http' not in key.lower(), 'web authorization')
            _no_web(value)
    elif isinstance(node, (list, tuple)):
        for value in node:
            _no_web(value)


def _folder(root):
    require(isinstance(root, (str, Path)), 'root')
    base = Path(root)
    require(base.is_dir(), 'root')
    folder = base / FOLDER
    require(folder.is_dir() and not folder.is_symlink(), 'import folder')
    from studio_sources import plain
    return plain(folder.absolute())


def _regular(path, why):
    try:
        info = path.lstat()
    except OSError as exc:
        raise ValueError(why) from exc
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and
            not getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT, why)
    return path


def _source(folder, name):
    require(isinstance(name, str) and NAME.fullmatch(name), 'source name')
    path = folder / name
    _regular(path, 'source file')
    require(path.resolve().parent == folder.resolve(), 'source name')
    return path


def _read(path):
    with path.open('rb') as stream:
        data = stream.read(MAX_INPUT + 1)
    require(len(data) <= MAX_INPUT, 'size')
    return data


class TakeCheck:
    """One check_imports operation only. Keep at most one verified take, never grants."""
    def __init__(self, root):
        self.root = Path(root)
        self.folder = _folder(root)
        self.identity = self.folder.stat()
        self.key = self.pcm = None

    def __enter__(self):
        return self

    def __exit__(self, typ, value, tb):
        self.data = self.pcm = self.key = None
        if typ is None:
            require(os.path.samestat(self.identity, _folder(self.root).stat()), 'import folder')

    def verify_range(self, source, size, digest):
        # Re-read every distinct take per request. Cache only the proof that
        # these exact bytes decoded to this slice, never PCM or access grants.
        key = source['file'], source['sha256']
        if key != self.key:
            self.pcm = None
            self.key = None
            data = _read(_source(self.folder, key[0]))
            require(hashlib.sha256(data).hexdigest() == key[1], 'source changed')
            self.data = data
            self.key = key
        proof = (key[1], source['start'], source['end'], size, digest)
        if _verified_range(proof):
            return
        if self.pcm is None:
            self.pcm = decode(self.data)
        raw = _extract(self.pcm, source)
        require(len(raw) == size and hashlib.sha256(raw).hexdigest() == digest, 'cache changed')
        _remember_range(proof)


# Fixed-size, process-local metadata. Never populated before validation.
_proofs = OrderedDict()
_proof_lock = Lock()


def _verified_range(proof):
    with _proof_lock:
        return proof in _proofs


def _remember_range(proof):
    with _proof_lock:
        _proofs[proof] = True
        if len(_proofs) > 512:
            _proofs.popitem(last=False)


def _slice(folder, source, decoded=None):
    """Re-derive the authorized slice from the source file."""
    data = _read(_source(folder, source['file']))
    require(hashlib.sha256(data).hexdigest() == source['sha256'], 'source changed')
    if decoded is not None and source['sha256'] in decoded:
        pcm = decoded[source['sha256']]
    else:
        pcm = decode(data)
        if decoded is not None:
            decoded.clear()
            decoded[source['sha256']] = pcm
    return _extract(pcm, source)


def _extract(pcm, source):
    total = len(pcm) // 2
    start, end = _number(source['start'], 'range'), _number(source['end'], 'range')
    require(0 <= start < end, 'range')
    first, last = round(start * RATE), round(end * RATE)
    require(0 <= first < last <= total, 'range')
    raw = pcm[first * 2:last * 2]
    require(MIN_BYTES <= len(raw) <= MAX_BYTES and len(raw) % 2 == 0, 'size')
    values = np.frombuffer(raw, dtype='<i2')
    require(int(values.min()) != int(values.max()), 'silent')
    return raw


def _need(size):
    return math.ceil(size / 3200) + 9


def _seconds(size):
    return round(size / 96000, 3)


def _record(digest, text, source, authorization, scope, size):
    return dict(format=FORMAT, digest=digest, text=text, source=dict(source),
                authorization=authorization, scope=scope, bytes=size,
                frames=_need(size), seconds=_seconds(size), revoked=False)


def _load(note):
    try:
        data = json.loads(note.read_text('utf8'))
    except (OSError, ValueError) as exc:
        raise ValueError('authorization') from exc
    require(isinstance(data, dict), 'authorization')
    return data


def _create(path, data):
    # Never replace an existing grant or another writer's scratch file.
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        tmp = Path(stream.name)
        try:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
            os.link(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


def _grant_key(digest, authorization, source):
    # A recorder revision can change without changing the audio. Never overwrite
    # a previous revision's grant, or reuse its PCM as proof of renewed consent.
    if authorization.startswith('dqs-'):
        # Regeneration may yield identical PCM under a different reference/run.
        version = hashlib.sha256((authorization + ':' + source['file']).encode()).hexdigest()
        return digest + '-' + version
    if authorization.startswith('dq1-'):
        return digest+'-'+authorization
    return digest


def _store(folder, digest, raw, record, *, commit):
    key = _grant_key(digest, record['authorization'], record['source'])
    cache = folder / (key + '.pcm')
    cached = cache.exists() or cache.is_symlink()
    if cached:
        _regular(cache, 'cache')
        require(hashlib.sha256(_read(cache)).hexdigest() == digest, 'cache changed')
    note = folder / (key + '.json')
    if note.exists() or note.is_symlink():
        _regular(note, 'authorization')
        old = _load(note)
        require(old.get('revoked') is False, 'revoked')
        require(old == record, 'authorization changed')
    else:
        # An orphaned cache cannot prove a previous grant is still valid.
        require(not cached, 'missing authorization')
        if commit:
            _create(note, json.dumps(record, ensure_ascii=False, allow_nan=False).encode())
    # A crash here leaves a verified grant and a rebuildable cache, never the reverse.
    if commit and not cached:
        _create(cache, raw)


def prepare_script_handoff(plan, editorial):
    """Local producer only. Freeze real shot IDs before recording, never match on import."""
    require(isinstance(plan, list) and plan and isinstance(editorial, list)
            and len(plan) == len(editorial), 'script length')
    shots, cues, result = set(), set(), []
    for shot, cue in zip(plan, editorial, strict=True):
        require(isinstance(shot, dict) and isinstance(cue, dict), 'script row')
        key = _token(shot.get('id'), 'shot id')
        label = _token(cue.get('id'), 'cue id')
        require(key not in shots and label not in cues, 'duplicate id')
        shots.add(key)
        cues.add(label)
        require(isinstance(cue.get('old'), str) and cue['old'].strip()
                and shot.get('label') == cue['old']
                and shot.get('chapter') == cue.get('chapter')
                and shot.get('scene') == cue.get('scene'), 'script changed')
        text = cue.get('text')
        require(isinstance(text, str) and text.strip(), 'empty script')
        result.append(dict(id=key, cue=label, text=text))
    return result


def _live(folder,authorization,source,text,shot_id):
    require(isinstance(source['file'],str) and NAME.fullmatch(source['file']), 'source name')
    if authorization.startswith('dq1-'):
        from emotion_reference import verify_direct
        verify_direct(folder,authorization,source,text)
    elif authorization.startswith('dqs-') or source['file'].lower().startswith('dqs-'):
        from emotion_reference import verify_synthesis
        verify_synthesis(folder, authorization, source, text, shot_id)
    elif re.fullmatch('take_[a-f0-9]{32}',authorization) or re.fullmatch(r'take_[a-f0-9]{32}\.wav',source['file']):
        raise ValueError('live recorder proof required')


def _reserve_range(ranges, source):
    prior = ranges.setdefault(source['sha256'], [])
    lo, hi = round(source['start']*RATE), round(source['end']*RATE)
    require(all(hi <= a or b <= lo for a, b in prior), 'overlap')
    prior.append((lo, hi))


def bind(root, plan, receipt, *, retained=()):
    """Return a new plan bound to the authorized per-sentence ranges. The inputs stay untouched."""
    require(isinstance(plan, list) and plan and all(isinstance(row, dict) for row in plan), 'plan')
    require(isinstance(receipt, dict), 'receipt')
    _no_web(receipt)
    require(receipt.get('format') == FORMAT, 'format')
    authorization = _token(receipt.get('authorization'), 'authorization')
    scope = receipt.get('scope')
    require(isinstance(scope, str) and SCOPE.fullmatch(scope), 'scope')
    lines = receipt.get('lines')
    require(isinstance(lines, list) and len(lines) == len(plan), 'line count')
    require(set(receipt) == {'format', 'authorization', 'scope', 'lines'}, 'receipt')
    folder = _folder(root)
    ranges = {}
    rows, ids, digests = [], set(), set()
    for existing in retained:
        binding = existing['narrationImport']
        digests.add(binding['digest'])
        _reserve_range(ranges, binding['source'])
    for row, line in zip(plan, lines, strict=True):
        require(isinstance(line, dict) and set(line) == LINE_KEYS, 'line data')
        key = _token(line['id'], 'line id')
        require(key == row.get('id') and key not in ids, 'line id')
        ids.add(key)
        text = line['text']
        require(isinstance(text, str) and text.strip() and text == row.get('label'), 'script changed')
        source = dict(file=line['file'], sha256=_digest(line['sha256'], 'source digest'),
                      start=_number(line['start'], 'range'), end=_number(line['end'], 'range'))
        require(0 <= source['start'] < source['end'], 'range')
        first, last = _number(row.get('start'), 'timing'), _number(row.get('end'), 'timing')
        require(first >= 0 and last > first, 'timing')
        _live(folder,authorization,source,text,row.get("id"))
        raw = _slice(folder, source)
        digest = hashlib.sha256(raw).hexdigest()
        require(digest not in digests, 'duplicate audio')
        digests.add(digest)
        size = len(raw)
        need = _need(size)
        _reserve_range(ranges, source)
        _store(folder, digest, raw, _record(digest, text, source, authorization, scope, size), commit=False)
        new = dict(row)
        new.pop('speech', None)
        new.pop('spoken', None)
        new.pop('continuousVoice', None)
        new.pop('paperAccent', None)
        # Only reclaim time added by a previous automatic extension. A manual
        # hold or an older project without this provenance keeps its duration.
        floor = last
        if ('narrationImport' in row and 'voiceBaseEnd' in row and not row.get('continuousVoice')
                and last == first + row['voiceFrames'] / 30):
            floor = _number(row['voiceBaseEnd'], 'timing')
            require(first < floor <= last, 'timing')
        new.pop('voiceBaseEnd', None)
        if first + need / 30 > floor:
            new['voiceBaseEnd'] = floor
        new.update(voiceFrames=need, foley=False, end=max(floor, first + need / 30),
                   narrationImport=dict(digest=digest, text=text, source=dict(source),
                                        authorization=authorization, scope=scope,
                                        bytes=size, frames=need, seconds=_seconds(size)))
        rows.append(new)
    for row in rows:
        binding = row['narrationImport']
        raw = _slice(folder, binding['source'])
        _live(folder,authorization,binding['source'],binding['text'],row['id'])
        record = dict(format=FORMAT, revoked=False, **binding)
        _store(folder, binding['digest'], raw, record, commit=True)
    return rows


def verify(root, row, *, _decoded=None):
    """Return the verified PCM bytes of one bound row, or raise ValueError."""
    require(isinstance(row, dict) and isinstance(row.get('narrationImport'), dict), 'narration')
    binding = row['narrationImport']
    require(set(binding) == BINDING_KEYS, 'binding')
    if isinstance(_decoded, TakeCheck):
        require(Path(root) == _decoded.root, 'root')
        folder = _decoded.folder
    else:
        folder = _folder(root)
    digest = _digest(binding['digest'], 'digest')
    text = binding['text']
    require(isinstance(text, str) and text.strip() and text == row.get('label'), 'script changed')
    authorization = _token(binding['authorization'], 'authorization')
    scope = binding['scope']
    require(isinstance(scope, str) and SCOPE.fullmatch(scope), 'scope authorization changed')
    source = binding['source']
    require(isinstance(source, dict) and set(source) == SOURCE_KEYS, 'source')
    _digest(source['sha256'], 'source digest')
    start, end = _number(source['start'], 'range'), _number(source['end'], 'range')
    require(0 <= start < end, 'range')
    size = binding['bytes']
    require(type(size) is int and MIN_BYTES <= size <= MAX_BYTES and size % 2 == 0, 'bytes')
    need = _need(size)
    require(binding['frames'] == need and binding['seconds'] == _seconds(size), 'frames')
    key = _grant_key(digest, authorization, source)
    note = _regular(folder / (key + '.json'), 'authorization')
    record = _load(note)
    require(record.get('revoked') is False, 'revoked')
    require(record == _record(digest, text, source, authorization, scope, size), 'authorization changed')
    if isinstance(_decoded, TakeCheck):
        _decoded.verify_range(source, size, digest)
    else:
        raw = _slice(folder, source, _decoded)
        require(len(raw) == size and hashlib.sha256(raw).hexdigest() == digest, 'cache changed')
    cache = _regular(folder / (key + '.pcm'), 'cache')
    require(cache.stat().st_size == size, 'cache replaced')
    data = cache.read_bytes()
    require(hashlib.sha256(data).hexdigest() == digest, 'cache replaced')
    _live(folder,authorization,source,text,row.get("id"))
    require(row.get('voiceFrames') == need, 'frames')
    first, last = _number(row.get('start'), 'timing'), _number(row.get('end'), 'timing')
    require(first >= 0 and last > first, 'timing')
    require(round((last - first) * 30) >= need, 'short narration')
    return data
