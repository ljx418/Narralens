"""Offline external-source lead management for one Narralens agent.

Input is the assets list of a research pack (production.json, an HTML pack, a pack
directory or a bare assets array). Each external asset becomes platform search entries
(B站, YouTube, Wikimedia Commons, Pexels) that this tool never fetches, and is matched
against an offline lead catalog, then checked for URL, author and time window.

A lead stays a lead. It becomes a candidate only when all of these hold: an https URL on a
known platform that resolves to a stable id, a stated author, a valid window covering the
requested source seconds, a stated licence, access date and purpose, a granted local
authorization record, a local file inside an operator-supplied authorized root whose
SHA-256 matches that record, and an evidence file inside the same roots.

Nothing is downloaded, no directory is scanned, no project or Host is touched, and a
candidate is still not permission to cut or publish.

CLI: python3 source_leads.py PACK [--leads FILE] [--grants FILE] [--root DIR]... [--out FILE]
"""
import argparse
import datetime
import hashlib
import json
import math
import os
import re
import stat
import sys
import unicodedata

FORMAT = 'narralens.source-leads-report@1'
CATALOG_FORMAT = 'narralens.source-lead-catalog@1'
GRANTS_FORMAT = 'narralens.source-grants@1'

MAX_DOCUMENT_BYTES = 4 * 1024 * 1024
MAX_HASH_BYTES = 8 * 1024 ** 3
HASH_CHUNK_BYTES = 1024 * 1024
MAX_KEYWORDS = 12
MAX_KEYWORD_LENGTH = 120

NOTICE = ('本报告只登记线索与本机候选，不授权下载、剪入或发布；'
          '公开可看不等于获得剪辑权限，候选仍须按本机流程复核。')
SUBSTITUTE = '实拍、原创示意或文字解说'
POLICY = {'network': False, 'auto_download': False, 'directory_scan': False, 'recursion': False}

PLATFORM_ORDER = ('bilibili', 'youtube', 'wikimedia_commons', 'pexels')
PLATFORMS = {
    'bilibili': {
        'label': 'B站',
        'hosts': ('bilibili.com', 'www.bilibili.com', 'm.bilibili.com', 'b23.tv', 'www.b23.tv'),
        'search': 'https://search.bilibili.com/all?keyword=',
        'suffix': '',
    },
    'youtube': {
        'label': 'YouTube',
        'hosts': ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be'),
        'search': 'https://www.youtube.com/results?search_query=',
        'suffix': '',
    },
    'wikimedia_commons': {
        'label': 'Wikimedia Commons',
        'hosts': ('commons.wikimedia.org',),
        'search': 'https://commons.wikimedia.org/w/index.php?search=',
        'suffix': '',
    },
    'pexels': {
        'label': 'Pexels',
        'hosts': ('pexels.com', 'www.pexels.com'),
        'search': 'https://www.pexels.com/search/',
        'suffix': '/',
    },
}
_HOST_PLATFORM = {host: key for key, spec in PLATFORMS.items() for host in spec['hosts']}
PLATFORM_ALIASES = {
    'bilibili': 'bilibili', 'bilibili.com': 'bilibili', 'b站': 'bilibili', '哔哩哔哩': 'bilibili',
    'youtube': 'youtube', 'youtu.be': 'youtube', '油管': 'youtube',
    'wikimedia_commons': 'wikimedia_commons', 'wikimedia commons': 'wikimedia_commons',
    'wikimedia': 'wikimedia_commons', 'commons': 'wikimedia_commons',
    'pexels': 'pexels',
    'local': 'local', '本机': 'local',
}

LEAD_FIELDS = ('id', 'platform', 'url', 'author', 'title', 'window', 'duration', 'license',
               'accessed', 'purpose', 'attribution', 'query', 'asset_ids', 'note')
GRANT_FIELDS = ('id', 'url', 'lead_id', 'file', 'sha256', 'granted_by', 'evidence', 'scope',
                'status', 'granted_at', 'expires', 'note')
GRANT_STATUS = ('granted', 'pending', 'revoked', 'unknown')
STATUS_COUNT_KEYS = {'CANDIDATE': 'candidates', 'LEAD_ONLY': 'lead_only', 'REJECTED': 'rejected'}
ASSET_TEXT_FIELDS = ('role', 'platform', 'author', 'url', 'query', 'rights', 'fallback')

DENY_SEGMENTS = frozenset({'var', '.ssh', '.gnupg', '.aws', '.kube', '.docker'})
DENY_HOME_SUFFIXES = ('.local/state', '.config', '.minimax')

_URL = re.compile(r'^(?P<scheme>[A-Za-z][A-Za-z0-9+.\-]*)://(?P<authority>[^/?#]*)'
                  r'(?P<path>[^?#]*)(?:\?(?P<query>[^#]*))?(?:#.*)?$')
_HOST = re.compile(r'^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')
_YOUTUBE_ID = re.compile(r'^[A-Za-z0-9_-]{6,20}$')
_BILIBILI_PATH = re.compile(r'^/video/([^/]+)/?$')
_BILIBILI_ID = re.compile(r'^(BV[0-9A-Za-z]{10}|av[0-9]{1,12})$')
_KEYWORD_SPLIT = re.compile(r'[\s,，、;；]+')
_DATE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
_SHA256 = re.compile(r'^[0-9a-fA-F]{64}$')
_HEX = frozenset('0123456789abcdefABCDEF')
_SAFE = frozenset('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~')


class LeadError(Exception):
    """Fail closed with a stable uppercase code; detail is for humans only."""

    def __init__(self, code, detail=''):
        super().__init__(code)
        self.code = code
        self.detail = detail


def _fold(value):
    return ' '.join(unicodedata.normalize('NFKC', value).split()).casefold()


def _platform_key(value):
    if not isinstance(value, str):
        return None
    return PLATFORM_ALIASES.get(_fold(value))


def _denied(real):
    """var/ and private state are never read, whatever the caller passes."""
    parts = os.path.normpath(real).split(os.sep)
    if any(part in DENY_SEGMENTS for part in parts):
        return True
    home = os.path.expanduser('~')
    for suffix in DENY_HOME_SUFFIXES:
        base = os.path.join(home, *suffix.split('/'))
        if real == base or real.startswith(base + os.sep):
            return True
    return False


def _research_pack():
    try:
        import research_pack
    except ImportError as error:
        raise LeadError('PACK_READER_UNAVAILABLE', str(error))
    return research_pack


def _read_bytes(path, limit):
    real = os.path.realpath(str(path))
    if _denied(real):
        raise LeadError('PATH_DENIED', str(path))
    try:
        with open(real, 'rb') as handle:
            data = handle.read(limit + 1)
    except OSError as error:
        raise LeadError('INPUT_UNREADABLE', f'{path}: {error.strerror}')
    if len(data) > limit:
        raise LeadError('INPUT_TOO_LARGE', f'{path} exceeds {limit} bytes')
    return data


def _read_json(path):
    reader = _research_pack()
    data = _read_bytes(path, MAX_DOCUMENT_BYTES)
    try:
        return reader.parse_json(data)
    except reader.PackError as error:
        raise LeadError(error.code, error.detail)


def _text(value, where, code, required=False):
    if value is None:
        if required:
            raise LeadError(code, f'{where} is required')
        return ''
    if not isinstance(value, str):
        raise LeadError(code, f'{where} must be a string')
    return value.strip()


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _window(value, where, code):
    if value is None:
        return None
    if not isinstance(value, list) or len(value) != 2 or not all(_number(item) for item in value):
        raise LeadError(code, f'{where} must be [start, end] numbers')
    start, end = float(value[0]), float(value[1])
    if start < 0 or end <= start:
        raise LeadError(code, f'{where} must satisfy 0 <= start < end')
    return (start, end)


def _source_seconds(value, where):
    if value is None:
        return None
    if _number(value) and value >= 0:
        return (float(value), float(value))
    if isinstance(value, list) and len(value) == 2 and all(_number(item) for item in value) \
            and value[0] >= 0 and value[0] < value[1]:
        return (float(value[0]), float(value[1]))
    raise LeadError('INVALID_PRODUCTION', f'{where} must be a number >= 0 or [start, end] with 0 <= start < end')


def _date(value, where, code):
    if value is None:
        return None
    if not isinstance(value, str) or not _DATE.match(value.strip()):
        raise LeadError(code, f'{where} must be YYYY-MM-DD')
    try:
        datetime.date.fromisoformat(value.strip())
    except ValueError:
        raise LeadError(code, f'{where} is not a real date')
    return value.strip()


def _quote(text):
    out = []
    for byte in text.encode('utf-8'):
        char = chr(byte)
        out.append(char if char in _SAFE else '%%%02X' % byte)
    return ''.join(out)


def _unquote(text):
    data = bytearray()
    index, length = 0, len(text)
    while index < length:
        char = text[index]
        if char == '%' and index + 3 <= length:
            digits = text[index + 1:index + 3]
            if len(digits) == 2 and all(item in _HEX for item in digits):
                data.append(int(digits, 16))
                index += 3
                continue
        data.extend((' ' if char == '+' else char).encode('utf-8'))
        index += 1
    return data.decode('utf-8', 'replace')


def _split_url(url):
    match = _URL.match(url.strip())
    if not match:
        return None
    authority = match.group('authority')
    if '@' in authority or ':' in authority:
        return None
    host = authority.lower()
    if not _HOST.match(host):
        return None
    query = {}
    for pair in (match.group('query') or '').split('&'):
        if pair:
            name, _, value = pair.partition('=')
            query[_unquote(name)] = _unquote(value)
    return {'scheme': match.group('scheme').lower(), 'host': host,
            'path': match.group('path') or '/', 'query': query}


def _canonical(platform, parts):
    host, path, query = parts['host'], parts['path'], parts['query']
    if platform == 'youtube':
        video = None
        if host in ('youtu.be', 'www.youtu.be'):
            video = path.strip('/')
        elif path.rstrip('/') == '/watch':
            video = query.get('v')
        else:
            for prefix in ('/shorts/', '/embed/', '/v/'):
                if path.startswith(prefix):
                    video = path[len(prefix):].strip('/')
        return 'youtube:' + video if video and _YOUTUBE_ID.match(video) else None
    if platform == 'bilibili':
        if host in ('b23.tv', 'www.b23.tv'):
            return None
        match = _BILIBILI_PATH.match(path)
        return 'bilibili:' + match.group(1) if match and _BILIBILI_ID.match(match.group(1)) else None
    pairs = '&'.join(f'{name}={value}' for name, value in sorted(query.items()))
    return host + path + (f'?{pairs}' if pairs else '')


def _url_key(url):
    """Return (platform, canonical id, problem). problem is None only for a resolvable https URL."""
    parts = _split_url(url)
    if parts is None:
        return None, None, 'URL_INVALID'
    if parts['scheme'] != 'https':
        return None, None, 'URL_SCHEME_UNSUPPORTED'
    platform = _HOST_PLATFORM.get(parts['host'])
    if platform is None:
        return None, None, 'PLATFORM_UNSUPPORTED'
    canonical = _canonical(platform, parts)
    if canonical is None:
        return platform, None, 'URL_UNRESOLVED'
    return platform, canonical, None


def _keywords(query):
    seen, out = set(), []
    for token in _KEYWORD_SPLIT.split(unicodedata.normalize('NFKC', query or '')):
        token = token.strip().casefold()
        if not token or token in seen:
            continue
        if len(token) > MAX_KEYWORD_LENGTH:
            raise LeadError('INVALID_PRODUCTION', f'query keyword longer than {MAX_KEYWORD_LENGTH} characters')
        seen.add(token)
        out.append(token)
    if len(out) > MAX_KEYWORDS:
        raise LeadError('INVALID_PRODUCTION', f'query holds more than {MAX_KEYWORDS} keywords')
    return out


def _search_plan(platform, keywords):
    if not keywords:
        return []
    targets = [platform] if platform in PLATFORMS else list(PLATFORM_ORDER)
    query = _quote(' '.join(keywords))
    return [{'platform': key, 'label': PLATFORMS[key]['label'],
             'url': PLATFORMS[key]['search'] + query + PLATFORMS[key]['suffix']} for key in targets]


def validate_assets(assets):
    """Shape check for a bare assets list or a production.json read without its brief."""
    if not isinstance(assets, list):
        raise LeadError('INVALID_PRODUCTION', 'assets must be an array')
    seen, out = set(), []
    for index, asset in enumerate(assets):
        where = f'assets[{index}]'
        if not isinstance(asset, dict):
            raise LeadError('INVALID_PRODUCTION', f'{where} must be an object')
        asset_id = _text(asset.get('id'), f'{where}.id', 'INVALID_PRODUCTION', required=True)
        if asset_id in seen:
            raise LeadError('DUPLICATE_ASSET_ID', asset_id)
        seen.add(asset_id)
        view = {'id': asset_id}
        for key in ASSET_TEXT_FIELDS:
            view[key] = _text(asset.get(key), f'{where}.{key}', 'INVALID_PRODUCTION')
        view['source_seconds'] = _source_seconds(asset.get('source_seconds'), f'{where}.source_seconds')
        view['platform'] = _platform_key(view['platform']) if view['platform'] else None
        out.append(view)
    return out


def _read_assets(input_path):
    path = os.fspath(input_path)
    if _denied(os.path.realpath(path)):
        raise LeadError('PATH_DENIED', path)
    reader = _research_pack()
    warnings = []
    suffix = os.path.splitext(path)[1].lower()
    try:
        if os.path.isdir(path) or suffix in ('.html', '.htm') or os.path.basename(path) == reader.BRIEF_FILE:
            pack = reader.read_pack(path)
            warnings.extend(pack['warnings'])
            brief = reader.validate_brief(pack['brief'])
            production = pack['production']
            if production is None:
                warnings.append('研究包没有 production.json，未登记任何外部素材')
                return {'source': pack['source'], 'assets': [], 'warnings': warnings}
            reader.validate_production(production, brief, warnings)
            assets = validate_assets(production.get('assets') or [])
            return {'source': pack['source'], 'assets': assets, 'warnings': warnings}
        if suffix != '.json':
            raise LeadError('UNSUPPORTED_INPUT', path)
        data = _read_json(path)
        if isinstance(data, list):
            return {'source': 'assets', 'assets': validate_assets(data), 'warnings': warnings}
        if not isinstance(data, dict):
            raise LeadError('INVALID_PRODUCTION', 'document must be an object or an assets array')
        if 'assets' in data:
            return {'source': 'production', 'assets': validate_assets(data['assets']), 'warnings': warnings}
        if data.get('format') == reader.BRIEF_FORMAT:
            sibling = os.path.join(os.path.dirname(os.path.abspath(path)), reader.PRODUCTION_FILE)
            if not os.path.isfile(sibling):
                warnings.append('旧简报旁没有 production.json，未登记任何外部素材')
                return {'source': 'brief', 'assets': [], 'warnings': warnings}
            production = _read_json(sibling)
            reader.validate_brief(data)
            reader.validate_production(production, data, warnings)
            return {'source': 'brief', 'assets': validate_assets(production.get('assets') or []),
                    'warnings': warnings}
        raise LeadError('INVALID_PRODUCTION', 'document holds no assets list')
    except reader.PackError as error:
        raise LeadError(error.code, error.detail)


def _load_leads(path, warnings):
    data = _read_json(path)
    if not isinstance(data, dict) or data.get('format') != CATALOG_FORMAT:
        raise LeadError('INVALID_LEADS', f'format must be {CATALOG_FORMAT}')
    extra = sorted(set(data) - {'format', 'leads'})
    if extra:
        raise LeadError('UNKNOWN_FIELD', 'catalog: ' + ', '.join(extra))
    items = data.get('leads')
    if not isinstance(items, list):
        raise LeadError('INVALID_LEADS', 'leads must be an array')
    leads, seen = [], set()
    for index, item in enumerate(items):
        where = f'leads[{index}]'
        if not isinstance(item, dict):
            raise LeadError('INVALID_LEADS', f'{where} must be an object')
        unknown = sorted(set(item) - set(LEAD_FIELDS))
        if unknown:
            raise LeadError('UNKNOWN_FIELD', f'{where}: ' + ', '.join(unknown))
        lead_id = _text(item.get('id'), f'{where}.id', 'INVALID_LEADS', required=True)
        if lead_id in seen:
            raise LeadError('DUPLICATE_LEAD_ID', lead_id)
        seen.add(lead_id)
        url = _text(item.get('url'), f'{where}.url', 'INVALID_LEADS', required=True)
        asset_ids = item.get('asset_ids') or []
        if not isinstance(asset_ids, list) or any(not isinstance(value, str) for value in asset_ids):
            raise LeadError('INVALID_LEADS', f'{where}.asset_ids must be an array of strings')
        duration = item.get('duration')
        if duration is not None and not (_number(duration) and duration > 0):
            raise LeadError('INVALID_LEADS', f'{where}.duration must be a number > 0')
        platform, canonical, problem = _url_key(url)
        if item.get('platform') is not None and not isinstance(item['platform'], str):
            raise LeadError('INVALID_LEADS', f'{where}.platform must be a string')
        declared = _platform_key(item.get('platform')) if item.get('platform') is not None else None
        lead = {
            'id': lead_id,
            'platform': declared,
            'platform_declared': item.get('platform') is not None,
            'url': url,
            'author': _text(item.get('author'), f'{where}.author', 'INVALID_LEADS'),
            'title': _text(item.get('title'), f'{where}.title', 'INVALID_LEADS'),
            'window': _window(item.get('window'), f'{where}.window', 'INVALID_LEADS'),
            'duration': float(duration) if duration is not None else None,
            'license': _text(item.get('license'), f'{where}.license', 'INVALID_LEADS'),
            'accessed': _date(item.get('accessed'), f'{where}.accessed', 'INVALID_LEADS'),
            'purpose': _text(item.get('purpose'), f'{where}.purpose', 'INVALID_LEADS'),
            'attribution': _text(item.get('attribution'), f'{where}.attribution', 'INVALID_LEADS'),
            'query': _text(item.get('query'), f'{where}.query', 'INVALID_LEADS'),
            'asset_ids': [value.strip() for value in asset_ids if value.strip()],
            'note': _text(item.get('note'), f'{where}.note', 'INVALID_LEADS'),
            'host_platform': platform,
            'canonical': canonical,
            'problem': problem,
        }
        lead['haystack'] = _fold(' '.join((lead['title'], lead['query'], lead['author'],
                                          lead['purpose'], lead['note'])))
        if lead['canonical'] is None:
            warnings.append(f'lead {lead_id}: {problem}，仅保留线索')
        leads.append(lead)
    return leads


def _load_grants(path, warnings):
    data = _read_json(path)
    if not isinstance(data, dict) or data.get('format') != GRANTS_FORMAT:
        raise LeadError('INVALID_GRANTS', f'format must be {GRANTS_FORMAT}')
    extra = sorted(set(data) - {'format', 'grants'})
    if extra:
        raise LeadError('UNKNOWN_FIELD', 'grants: ' + ', '.join(extra))
    items = data.get('grants')
    if not isinstance(items, list):
        raise LeadError('INVALID_GRANTS', 'grants must be an array')
    grants, seen = [], set()
    for index, item in enumerate(items):
        where = f'grants[{index}]'
        if not isinstance(item, dict):
            raise LeadError('INVALID_GRANTS', f'{where} must be an object')
        unknown = sorted(set(item) - set(GRANT_FIELDS))
        if unknown:
            raise LeadError('UNKNOWN_FIELD', f'{where}: ' + ', '.join(unknown))
        grant_id = _text(item.get('id'), f'{where}.id', 'INVALID_GRANTS', required=True)
        if grant_id in seen:
            raise LeadError('DUPLICATE_GRANT_ID', grant_id)
        seen.add(grant_id)
        status = _text(item.get('status'), f'{where}.status', 'INVALID_GRANTS', required=True)
        if status not in GRANT_STATUS:
            raise LeadError('INVALID_GRANTS', f'{where}.status must be one of {", ".join(GRANT_STATUS)}')
        url = _text(item.get('url'), f'{where}.url', 'INVALID_GRANTS', required=True)
        platform, canonical, problem = _url_key(url)
        if canonical is None:
            warnings.append(f'grant {grant_id}: {problem}，无法对应任何线索')
        grants.append({
            'id': grant_id,
            'url': url,
            'canonical': canonical,
            'lead_id': _text(item.get('lead_id'), f'{where}.lead_id', 'INVALID_GRANTS'),
            'file': _text(item.get('file'), f'{where}.file', 'INVALID_GRANTS'),
            'sha256': _text(item.get('sha256'), f'{where}.sha256', 'INVALID_GRANTS'),
            'granted_by': _text(item.get('granted_by'), f'{where}.granted_by', 'INVALID_GRANTS'),
            'evidence': _text(item.get('evidence'), f'{where}.evidence', 'INVALID_GRANTS'),
            'scope': _text(item.get('scope'), f'{where}.scope', 'INVALID_GRANTS'),
            'status': status,
            'granted_at': _date(item.get('granted_at'), f'{where}.granted_at', 'INVALID_GRANTS'),
            'expires': _date(item.get('expires'), f'{where}.expires', 'INVALID_GRANTS'),
            'note': _text(item.get('note'), f'{where}.note', 'INVALID_GRANTS'),
        })
    return grants


def _prepare_roots(roots, required):
    prepared = []
    for raw in roots:
        real = os.path.realpath(raw)
        if _denied(real):
            raise LeadError('ROOT_DENIED', str(raw))
        if not os.path.isdir(real):
            raise LeadError('ROOT_NOT_DIRECTORY', str(raw))
        if real not in prepared:
            prepared.append(real)
    if required and not prepared:
        raise LeadError('GRANTS_REQUIRE_ROOT', 'pass --root for every authorized directory')
    return prepared


def _containing_root(real, roots):
    for root in roots:
        if real != root and real.startswith(root + os.sep):
            return root
    return None


def _regular_file(real):
    try:
        return stat.S_ISREG(os.stat(real).st_mode)
    except OSError:
        return False


def _sha256(real):
    digest = hashlib.sha256()
    total = 0
    try:
        with open(real, 'rb') as handle:
            while True:
                chunk = handle.read(HASH_CHUNK_BYTES)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_HASH_BYTES:
                    raise LeadError('FILE_TOO_LARGE', f'{real} exceeds {MAX_HASH_BYTES} bytes')
                digest.update(chunk)
    except OSError as error:
        raise LeadError('FILE_UNREADABLE', f'{real}: {error.strerror}')
    return digest.hexdigest(), total


def _relative(real, root):
    return os.path.relpath(real, root).replace(os.sep, '/')


def _match(asset, asset_key, keywords, lead):
    if asset['id'] in lead['asset_ids']:
        return 'asset_ids'
    if asset['url']:
        return 'url' if asset_key and lead['canonical'] == asset_key else None
    if keywords and all(keyword in lead['haystack'] for keyword in keywords):
        return 'keyword'
    return None


def _evaluate(asset, asset_key, asset_problem, lead, how, grants, roots, today):
    reasons, notes, hard, candidate = [], [], False, None

    def block(code, is_hard=False):
        nonlocal hard
        if code not in reasons:
            reasons.append(code)
        hard = hard or is_hard

    lead_platform = lead['host_platform']
    if lead['platform_declared']:
        if lead['platform'] is None:
            block('PLATFORM_UNKNOWN')
        elif lead_platform and lead['platform'] != lead_platform:
            block('PLATFORM_MISMATCH', True)
    if asset['platform'] and lead_platform and asset['platform'] != lead_platform:
        block('ASSET_PLATFORM_MISMATCH', True)
    if lead['problem']:
        block(lead['problem'])
    if asset['url']:
        if asset_problem:
            block('ASSET_' + asset_problem)
        elif lead['canonical'] and lead['canonical'] != asset_key:
            block('URL_MISMATCH', True)
    if not lead['author']:
        block('AUTHOR_UNKNOWN')
    elif asset['author'] and _fold(asset['author']) != _fold(lead['author']):
        block('AUTHOR_MISMATCH', True)
    window = lead['window']
    if window is None:
        block('WINDOW_UNKNOWN')
    else:
        if lead['duration'] is not None and window[1] > lead['duration']:
            block('WINDOW_EXCEEDS_DURATION', True)
        wanted = asset['source_seconds']
        if wanted is not None and (wanted[0] < window[0] or wanted[1] > window[1]):
            block('WINDOW_OUT_OF_RANGE', True)
    if not lead['license']:
        block('LICENSE_UNKNOWN')
    if not lead['accessed']:
        block('ACCESSED_UNKNOWN')
    if not lead['purpose']:
        block('PURPOSE_UNKNOWN')

    matching = [grant for grant in grants
                if grant['canonical'] and grant['canonical'] == lead['canonical']
                and (not grant['lead_id'] or grant['lead_id'] == lead['id'])]
    if not matching:
        block('GRANT_MISSING')
    else:
        grant = next((item for item in matching if item['status'] == 'granted'), matching[0])
        if grant['status'] == 'revoked':
            block('GRANT_REVOKED', True)
        elif grant['status'] != 'granted':
            block('GRANT_NOT_GRANTED')
            notes.append(f'grant {grant["id"]}: status {grant["status"]}')
        else:
            if grant['expires'] and datetime.date.fromisoformat(grant['expires']) < today:
                block('GRANT_EXPIRED', True)
            missing = [name for name in ('file', 'sha256', 'granted_by', 'evidence', 'scope')
                       if not grant[name]]
            if missing:
                block('GRANT_FIELD_MISSING')
                notes.append(f'grant {grant["id"]}: missing ' + ', '.join(missing))
            elif not reasons:
                candidate = _check_local(grant, roots, block, notes)
    if hard:
        status = 'REJECTED'
    elif reasons or candidate is None:
        status = 'LEAD_ONLY'
    else:
        status = 'CANDIDATE'
    return {
        'lead_id': lead['id'],
        'match': how,
        'platform': lead_platform or '',
        'url': lead['url'],
        'canonical': lead['canonical'] or '',
        'author': lead['author'],
        'title': lead['title'],
        'window': list(window) if window else None,
        'license': lead['license'],
        'accessed': lead['accessed'],
        'purpose': lead['purpose'],
        'attribution': lead['attribution'],
        'status': status,
        'reasons': reasons,
        'notes': notes,
        'candidate': candidate,
    }


def _check_local(grant, roots, block, notes):
    """Read only the one file the grant names, and only after it is proven inside a root."""
    if not os.path.isabs(grant['file']):
        block('GRANT_FILE_NOT_ABSOLUTE')
        return None
    real = os.path.realpath(grant['file'])
    if _denied(real):
        block('PATH_DENIED', True)
        return None
    root = _containing_root(real, roots)
    if root is None:
        block('OUTSIDE_AUTHORIZED_ROOT', True)
        return None
    if not os.path.exists(real):
        block('FILE_MISSING')
        return None
    if not _regular_file(real):
        block('FILE_NOT_REGULAR', True)
        return None
    if not _SHA256.match(grant['sha256']):
        block('GRANT_SHA_INVALID')
        return None
    if not os.path.isabs(grant['evidence']):
        block('GRANT_EVIDENCE_NOT_ABSOLUTE')
        return None
    evidence = os.path.realpath(grant['evidence'])
    if _denied(evidence):
        block('PATH_DENIED', True)
        return None
    evidence_root = _containing_root(evidence, roots)
    if evidence_root is None:
        block('EVIDENCE_OUTSIDE_AUTHORIZED_ROOT', True)
        return None
    if not os.path.exists(evidence):
        block('EVIDENCE_MISSING')
        return None
    if not _regular_file(evidence):
        block('EVIDENCE_NOT_REGULAR', True)
        return None
    digest, size = _sha256(real)
    if digest != grant['sha256'].lower():
        block('SHA_MISMATCH', True)
        notes.append(f'grant {grant["id"]}: expected {grant["sha256"].lower()}')
        return None
    return {
        'grant_id': grant['id'],
        'file': _relative(real, root),
        'sha256': digest,
        'bytes': size,
        'granted_by': grant['granted_by'],
        'scope': grant['scope'],
        'evidence': _relative(evidence, evidence_root),
        'granted_at': grant['granted_at'],
        'expires': grant['expires'],
    }


def build(pack_path, leads_path=None, grants_path=None, roots=()):
    today = datetime.date.today()
    pack = _read_assets(pack_path)
    warnings = list(pack['warnings'])
    leads = _load_leads(leads_path, warnings) if leads_path else []
    grants = _load_grants(grants_path, warnings) if grants_path else []
    prepared = _prepare_roots(roots, required=bool(grants_path))
    if not leads_path:
        warnings.append('未提供 --leads：只生成检索入口与缺口')
    if roots and not grants_path:
        warnings.append('未提供 --grants：授权根未参与核对')
    known = {asset['id'] for asset in pack['assets']}
    for lead in leads:
        for asset_id in lead['asset_ids']:
            if asset_id not in known:
                warnings.append(f'lead {lead["id"]} 引用未知素材 {asset_id}')

    used, entries = set(), []
    counts = {'assets': len(pack['assets']), 'external_assets': 0, 'local_assets': 0, 'leads': len(leads),
              'matched': 0, 'candidates': 0, 'lead_only': 0, 'rejected': 0, 'gaps': 0}
    for asset in pack['assets']:
        if asset['platform'] == 'local' and not asset['url']:
            counts['local_assets'] += 1
            continue
        counts['external_assets'] += 1
        _, asset_key, asset_problem = _url_key(asset['url']) if asset['url'] else (None, None, None)
        keywords = _keywords(asset['query'])
        records = []
        for lead in leads:
            how = _match(asset, asset_key, keywords, lead)
            if how is None:
                continue
            used.add(lead['id'])
            records.append(_evaluate(asset, asset_key, asset_problem, lead, how, grants, prepared, today))
        counts['matched'] += len(records)
        for record in records:
            counts[STATUS_COUNT_KEYS[record['status']]] += 1
        gap = None
        if not any(record['status'] == 'CANDIDATE' for record in records):
            gap_reasons = set()
            if not records:
                gap_reasons.add('NO_LEAD')
            if not asset['url'] and not keywords:
                gap_reasons.add('QUERY_MISSING')
            if asset_problem:
                gap_reasons.add('ASSET_' + asset_problem)
            for record in records:
                gap_reasons.update(record['reasons'])
            gap = {'asset_id': asset['id'], 'reasons': sorted(gap_reasons),
                   'fallback': asset['fallback'], 'substitute': SUBSTITUTE}
            counts['gaps'] += 1
        if not asset['rights']:
            warnings.append(f'{asset["id"]}: rights not stated')
        entries.append({
            'id': asset['id'],
            'role': asset['role'],
            'platform': asset['platform'],
            'author': asset['author'],
            'url': asset['url'],
            'query': asset['query'],
            'source_seconds': list(asset['source_seconds']) if asset['source_seconds'] else None,
            'rights': asset['rights'],
            'fallback': asset['fallback'],
            'search_plan': _search_plan(asset['platform'], keywords),
            'leads': records,
            'gap': gap,
        })

    unmatched = [{'lead_id': lead['id'], 'url': lead['url'], 'reasons': ['UNMATCHED']}
                 for lead in leads if lead['id'] not in used]
    return {
        'format': FORMAT,
        'state': 'OK',
        'checked_on': today.isoformat(),
        'input': os.fspath(pack_path),
        'source': pack['source'],
        'sources': {'leads': leads_path, 'grants': grants_path, 'authorized_roots': len(prepared)},
        'policy': dict(POLICY),
        'notice': NOTICE,
        'counts': counts,
        'assets': entries,
        'unmatched_leads': unmatched,
        'warnings': warnings,
    }


def write_report(path, report):
    data = json.dumps(report, ensure_ascii=False, indent=2).encode('utf-8') + b'\n'
    try:
        with open(path, 'xb') as handle:
            handle.write(data)
    except FileExistsError:
        raise LeadError('OUTPUT_EXISTS', str(path))
    except OSError as error:
        raise LeadError('OUTPUT_UNWRITABLE', f'{path}: {error.strerror}')


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog='source_leads.py',
        description='离线登记外部来源线索并核对本机候选；不联网、不下载、不扫描目录。')
    parser.add_argument('pack', help='研究包目录、index.html、narralens-brief.json、production.json 或 assets 数组')
    parser.add_argument('--leads', help=f'离线线索目录（{CATALOG_FORMAT}）')
    parser.add_argument('--grants', help=f'本机授权记录（{GRANTS_FORMAT}）')
    parser.add_argument('--root', action='append', default=[], metavar='DIR',
                        help='授权根目录，可重复；候选文件与凭据必须在其内')
    parser.add_argument('--out', help='把报告写入新文件（已存在则拒绝）')
    args = parser.parse_args(argv)
    try:
        report = build(args.pack, leads_path=args.leads, grants_path=args.grants, roots=args.root)
        if args.out:
            write_report(args.out, report)
    except LeadError as error:
        sys.stderr.write(error.code + '\n')
        if error.detail:
            sys.stderr.write(error.detail.replace('\n', ' ')[:300] + '\n')
        return 1
    sys.stdout.write(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
