"""Offline reader for chat-summary research packs: two JSON blocks in one HTML file, or the old JSON brief.

Data only. Nothing inside a pack is run, fetched or interpreted as an instruction: the HTML is
scanned as text and the two <script type="application/json"> blocks are parsed as JSON.

The brief is checked against contracts/conversation-video-brief.schema.json plus the two extra
rules of tools/import-conversation-brief.ts (duplicate material ids, unknown material references),
so MAIN can validate the written narralens-brief.json with that original entry. production.json
stays director material and never enters a Host contract.

CLI: python3 research_pack.py inputPath outDir
"""
import json
import os
import re
import sys
from pathlib import Path

BRIEF_ID = 'narralens-brief'
PRODUCTION_ID = 'narralens-production'
BRIEF_FILE = 'narralens-brief.json'
PRODUCTION_FILE = 'production.json'
BRIEF_FORMAT = 'narralens.conversation-video-brief@1'

# Same limit as MAX_CONVERSATION_BYTES in src/host/creative/conversation-brief-import.ts.
MAX_BRIEF_BYTES = 1024 * 1024
MAX_PRODUCTION_BYTES = 1024 * 1024
MAX_HTML_BYTES = 8 * 1024 * 1024

CONTRACT = Path(__file__).resolve().parents[3] / 'contracts' / 'conversation-video-brief.schema.json'

_SCRIPT_OPEN = re.compile(r'<script\b', re.IGNORECASE)
_SCRIPT_CLOSE = re.compile(r'</script\s*>', re.IGNORECASE)
_ATTRIBUTE = re.compile(r"""([A-Za-z_:][-\w:.]*)\s*(?:=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?""")


class PackError(Exception):
    """Fail closed with a stable uppercase code; detail is for humans only."""

    def __init__(self, code, detail=''):
        super().__init__(code)
        self.code = code
        self.detail = detail


def _read_bytes(path, limit):
    try:
        with open(path, 'rb') as handle:
            data = handle.read(limit + 1)
    except OSError as error:
        raise PackError('INPUT_UNREADABLE', f'{path}: {error.strerror}')
    if len(data) > limit:
        raise PackError('INPUT_TOO_LARGE', f'{path} exceeds {limit} bytes')
    return data


def _decode(data, path):
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        raise PackError('INVALID_UTF8', str(path))
    return text[1:] if text.startswith('\ufeff') else text


def _reject_duplicate_key(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise PackError('DUPLICATE_JSON_KEY', key)
        result[key] = value
    return result


def _reject_constant(name):
    raise PackError('INVALID_JSON', f'non-finite constant {name}')


def parse_json(data, code='INVALID_JSON'):
    text = _decode(data, code)
    if not text.strip():
        raise PackError(code, 'empty document')
    try:
        return json.loads(text, object_pairs_hook=_reject_duplicate_key, parse_constant=_reject_constant)
    except PackError:
        raise
    except (ValueError, RecursionError) as error:
        raise PackError(code, str(error)[:200])


def _canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def _same(left, right):
    return _canonical(left) == _canonical(right)


def _tag_end(text, start):
    """Index just past the '>' of an open tag, honouring quoted attribute values."""
    quote = None
    for index in range(start, len(text)):
        char = text[index]
        if quote:
            if char == quote:
                quote = None
        elif char in '"\'':
            quote = char
        elif char == '>':
            return index + 1
    return -1


def scan_script_elements(text):
    """Return [(attributes, inner text)] in document order. Comments are skipped, never parsed."""
    elements = []
    position = 0
    while position < len(text):
        opening = text.find('<', position)
        if opening < 0:
            break
        if text.startswith('<!--', opening):
            end = text.find('-->', opening + 4)
            position = len(text) if end < 0 else end + 3
            continue
        match = _SCRIPT_OPEN.match(text, opening)
        if not match:
            position = opening + 1
            continue
        tag_end = _tag_end(text, match.end())
        if tag_end < 0:
            raise PackError('MALFORMED_HTML', 'unterminated script tag')
        attributes = {}
        for name, value in _ATTRIBUTE.findall(text[match.end():tag_end - 1]):
            attributes[name.lower()] = value[1:-1] if value[:1] in ('"', "'") else value
        closing = _SCRIPT_CLOSE.search(text, tag_end)
        if closing is None:
            raise PackError('MALFORMED_HTML', 'unterminated script element')
        elements.append((attributes, text[tag_end:closing.start()]))
        position = closing.end()
    return elements


def _script_kind(attributes):
    return (attributes.get('type') or '').split(';')[0].strip().lower()


def _block_bytes(content, limit, name):
    data = content.encode('utf-8')
    if len(data) > limit:
        raise PackError('INPUT_TOO_LARGE', f'{name} block exceeds {limit} bytes')
    return data


def _read_html_pack(path, *, check_siblings=True):
    text = _decode(_read_bytes(path, MAX_HTML_BYTES), path)
    warnings, blocks = [], {}
    for attributes, content in scan_script_elements(text):
        block_id = attributes.get('id')
        kind = _script_kind(attributes)
        if block_id not in (BRIEF_ID, PRODUCTION_ID):
            warnings.append(f'script element left unread: type={kind or "text/javascript"}')
            continue
        if block_id in blocks:
            raise PackError('DUPLICATE_BLOCK', block_id)
        if kind != 'application/json':
            raise PackError('EXECUTABLE_BLOCK', f'{block_id} has type {kind or "text/javascript"}')
        blocks[block_id] = content
    if BRIEF_ID not in blocks:
        raise PackError('BRIEF_BLOCK_MISSING', str(path))
    brief = parse_json(_block_bytes(blocks[BRIEF_ID], MAX_BRIEF_BYTES, BRIEF_ID))
    production = None
    if PRODUCTION_ID in blocks:
        production = parse_json(_block_bytes(blocks[PRODUCTION_ID], MAX_PRODUCTION_BYTES, PRODUCTION_ID))
    checked = []
    for name, block_id, limit in ((BRIEF_FILE, BRIEF_ID, MAX_BRIEF_BYTES),
                                  (PRODUCTION_FILE, PRODUCTION_ID, MAX_PRODUCTION_BYTES)):
        if not check_siblings:break
        sibling = path.parent / name
        if not sibling.is_file():
            continue
        checked.append(name)
        data = parse_json(_read_bytes(sibling, limit))
        embedded = brief if block_id == BRIEF_ID else production
        if embedded is None or not _same(data, embedded):
            raise PackError('SIBLING_JSON_CONFLICT', f'{sibling} differs from the HTML block')
    return {'source': 'html', 'brief': brief, 'production': production, 'siblings': checked, 'warnings': warnings}


def _read_json_pack(path, adopt_sibling):
    data = parse_json(_read_bytes(path, MAX_BRIEF_BYTES))
    if isinstance(data, dict) and any(key in data for key in ('shots', 'charts', 'argument')):
        raise PackError('INPUT_IS_PRODUCTION', f'{path} is a production attachment, not a brief')
    production, checked = None, []
    if adopt_sibling:
        sibling = path.parent / PRODUCTION_FILE
        if sibling.is_file():
            production = parse_json(_read_bytes(sibling, MAX_PRODUCTION_BYTES))
            checked.append(PRODUCTION_FILE)
    return {'source': 'json', 'brief': data, 'production': production, 'siblings': checked, 'warnings': []}


def read_pack(input_path):
    """Read one HTML pack, one directory holding a pack, or one old JSON brief."""
    path = Path(input_path)
    if path.is_dir():
        if (path / 'index.html').is_file():
            return _read_html_pack(path / 'index.html')
        if (path / BRIEF_FILE).is_file():
            return _read_json_pack(path / BRIEF_FILE, adopt_sibling=True)
        raise PackError('INPUT_NOT_FOUND', f'{path} holds neither index.html nor {BRIEF_FILE}')
    if not path.is_file():
        raise PackError('INPUT_NOT_FOUND', str(path))
    suffix = path.suffix.lower()
    if suffix in ('.html', '.htm'):
        return _read_html_pack(path)
    if suffix == '.json':
        return _read_json_pack(path, adopt_sibling=path.name == BRIEF_FILE)
    raise PackError('UNSUPPORTED_INPUT', str(path))


def _load_contract():
    try:
        return parse_json(CONTRACT.read_bytes(), 'CONTRACT_INVALID')
    except OSError:
        raise PackError('CONTRACT_UNAVAILABLE', str(CONTRACT))


def _json_equal(left, right):
    if isinstance(left, bool) != isinstance(right, bool):
        return False
    return left == right


def _type_ok(value, expected):
    if expected == 'object':
        return isinstance(value, dict)
    if expected == 'array':
        return isinstance(value, list)
    if expected == 'string':
        return isinstance(value, str)
    if expected == 'integer':
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == 'number':
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if expected == 'boolean':
        return isinstance(value, bool)
    if expected == 'null':
        return value is None
    raise PackError('CONTRACT_UNSUPPORTED', f'type {expected}')


def _pattern_ok(pattern, value):
    try:
        match = re.search(pattern, value)
    except re.error as error:
        raise PackError('CONTRACT_UNSUPPORTED', f'pattern {pattern}: {error}')
    if not match:
        return False
    # JSON Schema '$' anchors at end of input; Python also matches before a trailing newline.
    return not ('$' in pattern and match.end() != len(value))


def _matches(node, value, root):
    try:
        _check(node, value, root, '')
    except PackError:
        return False
    return True


def _check(node, value, root, path):
    """Validate against the subset of JSON Schema 2020-12 used by the brief contract."""
    where = path or 'root'
    if '$ref' in node:
        reference = node['$ref']
        if not reference.startswith('#/$defs/') or reference[8:] not in root.get('$defs', {}):
            raise PackError('CONTRACT_UNSUPPORTED', reference)
        _check(root['$defs'][reference[8:]], value, root, path)
        return
    if 'type' in node:
        expected = node['type']
        options = expected if isinstance(expected, list) else [expected]
        if not any(_type_ok(value, option) for option in options):
            raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: expected {expected}')
    if 'const' in node and not _json_equal(value, node['const']):
        raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: must equal {node["const"]!r}')
    if 'enum' in node and not any(_json_equal(value, option) for option in node['enum']):
        raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: not in {node["enum"]!r}')
    if isinstance(value, str):
        if 'minLength' in node and len(value) < node['minLength']:
            raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: shorter than {node["minLength"]}')
        if 'maxLength' in node and len(value) > node['maxLength']:
            raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: longer than {node["maxLength"]}')
        if 'pattern' in node and not _pattern_ok(node['pattern'], value):
            raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: pattern {node["pattern"]}')
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if 'minimum' in node and value < node['minimum']:
            raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: below {node["minimum"]}')
        if 'maximum' in node and value > node['maximum']:
            raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: above {node["maximum"]}')
    if isinstance(value, dict):
        for name in node.get('required', ()):
            if name not in value:
                raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: missing {name}')
        properties = node.get('properties', {})
        if node.get('additionalProperties') is False:
            for name in value:
                if name not in properties:
                    raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: unknown field {name}')
        for name, child in properties.items():
            if name in value:
                _check(child, value[name], root, f'{path}/{name}')
    if isinstance(value, list):
        if 'maxItems' in node and len(value) > node['maxItems']:
            raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: more than {node["maxItems"]} items')
        if 'minItems' in node and len(value) < node['minItems']:
            raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: fewer than {node["minItems"]} items')
        if node.get('uniqueItems') and len({_canonical(item) for item in value}) != len(value):
            raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: repeated item')
        if 'items' in node:
            for index, item in enumerate(value):
                _check(node['items'], item, root, f'{path}/{index}')
    for child in node.get('allOf', ()):
        _check(child, value, root, path)
    if 'anyOf' in node and not any(_matches(child, value, root) for child in node['anyOf']):
        raise PackError('INVALID_CONVERSATION_BRIEF', f'{where}: matches no allowed shape')
    if 'if' in node and _matches(node['if'], value, root):
        _check(node.get('then', {}), value, root, path)


def validate_brief(data):
    """Contract validation plus the two extra rules of the original TS entry."""
    contract = _load_contract()
    _check(contract, data, contract, '')
    ids = [material['id'] for material in data['materials']]
    if len(set(ids)) != len(ids):
        raise PackError('DUPLICATE_MATERIAL_ID', 'materials[].id')
    known = set(ids)
    for index, part in enumerate(data['draft']['outline']):
        for reference in part['material_ids']:
            if reference not in known:
                raise PackError('UNKNOWN_MATERIAL_REFERENCE', f'draft.outline[{index}].material_ids: {reference}')
    return data


def _optional_text(value, path):
    if value is not None and not isinstance(value, str):
        raise PackError('INVALID_PRODUCTION', f'{path} must be a string or null')


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _source_seconds_ok(value):
    """Source time stays separate from the proposed cut: one non-negative point, or [start, end]."""
    if _is_number(value):
        return value >= 0
    if isinstance(value, list) and len(value) == 2 and all(_is_number(item) for item in value):
        start, end = value
        return 0 <= start < end
    return False


SECONDS_UNITS = ('秒', 's', 'sec', 'secs', 'second', 'seconds')


def _is_text(value):
    return isinstance(value, str) and bool(value.strip())


def _close(left, right):
    return abs(left - right) <= 1e-6


def _pacing_values(fields, rows):
    """Second column of each row, or None when the table is not a readable per-chapter pacing table."""
    if len(fields) < 2:
        return None
    values = []
    for row in rows:
        cells = row if isinstance(row, list) else [row[name] for name in fields]
        if len(cells) < 2 or not _is_number(cells[1]):
            return None
        values.append(cells[1])
    return values


def _is_text_list(value):
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


def _references(value, path, known, code):
    if value is None:
        return []
    if not _is_text_list(value):
        raise PackError('INVALID_PRODUCTION', f'{path} must be an array of strings')
    seen = set()
    for reference in value:
        if reference in seen:
            raise PackError('DUPLICATE_REFERENCE', f'{path}: {reference}')
        seen.add(reference)
        if reference not in known:
            raise PackError(code, f'{path}: {reference}')
    return value


def _object(value, path):
    if not isinstance(value, dict):
        raise PackError('INVALID_PRODUCTION', f'{path} must be an object')
    return value


def validate_production(production, brief, warnings):
    """Shape, reference integrity and chart provenance for the director attachment."""
    _object(production, 'root')
    revision = production.get('revision')
    if not (isinstance(revision, int) and not isinstance(revision, bool) and revision >= 1):
        raise PackError('INVALID_PRODUCTION', 'revision must be an integer >= 1')
    for key in ('changes', 'argument', 'shots', 'charts', 'assets', 'humor', 'covers', 'pending'):
        if key in production and not isinstance(production[key], list):
            raise PackError('INVALID_PRODUCTION', f'{key} must be an array')
    for key in ('changes', 'pending'):
        for index, item in enumerate(production.get(key) or []):
            if not isinstance(item, (str, dict)):
                raise PackError('INVALID_PRODUCTION', f'{key}[{index}] must be a string or object')
    if 'account' in production:
        account = _object(production['account'], 'account')
        for key in ('id', 'character', 'voice'):
            _optional_text(account.get(key), f'account.{key}')
        if 'avoid' in account and not _is_text_list(account['avoid']):
            raise PackError('INVALID_PRODUCTION', 'account.avoid must be an array of strings')

    material_ids = {material['id'] for material in brief['materials']}
    chapter_count = len(brief['draft']['outline'])

    asset_ids = set()
    for index, asset in enumerate(production.get('assets') or []):
        path = f'assets[{index}]'
        _object(asset, path)
        asset_id = asset.get('id')
        if not isinstance(asset_id, str) or not asset_id.strip():
            raise PackError('INVALID_PRODUCTION', f'{path}.id must be a non-empty string')
        if asset_id in asset_ids:
            raise PackError('DUPLICATE_ASSET_ID', asset_id)
        asset_ids.add(asset_id)
        for key in ('role', 'platform', 'author', 'url', 'query', 'rights', 'fallback'):
            _optional_text(asset.get(key), f'{path}.{key}')
        source_seconds = asset.get('source_seconds')
        if source_seconds is not None and not _source_seconds_ok(source_seconds):
            raise PackError('INVALID_PRODUCTION',
                            f'{path}.source_seconds must be a number >= 0 or [start, end] with 0 <= start < end')
        if not (isinstance(asset.get('rights'), str) and asset['rights'].strip()):
            warnings.append(f'{path}: rights not stated')

    shot_ids = set()
    chapter_seconds = {}
    for index, shot in enumerate(production.get('shots') or []):
        path = f'shots[{index}]'
        _object(shot, path)
        shot_id = shot.get('id')
        if not isinstance(shot_id, str) or not shot_id.strip():
            raise PackError('INVALID_PRODUCTION', f'{path}.id must be a non-empty string')
        if shot_id in shot_ids:
            raise PackError('DUPLICATE_SHOT_ID', shot_id)
        shot_ids.add(shot_id)
        chapter = shot.get('chapter')
        if not (isinstance(chapter, int) and not isinstance(chapter, bool)):
            raise PackError('INVALID_PRODUCTION', f'{path}.chapter must be an integer')
        if not 1 <= chapter <= chapter_count:
            raise PackError('UNKNOWN_CHAPTER_REFERENCE', f'{path}.chapter: {chapter}')
        seconds = shot.get('seconds')
        if not _is_number(seconds) or seconds < 0:
            raise PackError('INVALID_PRODUCTION', f'{path}.seconds must be a number >= 0')
        chapter_seconds[chapter] = chapter_seconds.get(chapter, 0) + seconds
        for key in ('picture', 'sound', 'fallback'):
            _optional_text(shot.get(key), f'{path}.{key}')
        _references(shot.get('materials'), f'{path}.materials', material_ids, 'UNKNOWN_MATERIAL_REFERENCE')
        _references(shot.get('asset_ids'), f'{path}.asset_ids', asset_ids, 'UNKNOWN_ASSET_REFERENCE')

    for index, item in enumerate(production.get('argument') or []):
        path = f'argument[{index}]'
        _object(item, path)
        _references(item.get('materials'), f'{path}.materials', material_ids, 'UNKNOWN_MATERIAL_REFERENCE')
        for key in ('claim', 'counter', 'limits'):
            _optional_text(item.get(key), f'{path}.{key}')

    for index, chart in enumerate(production.get('charts') or []):
        path = f'charts[{index}]'
        _object(chart, path)
        shot_reference = chart.get('shot')
        if not isinstance(shot_reference, str) or not shot_reference.strip():
            raise PackError('CHART_SHOT_MISSING', path)
        if shot_reference not in shot_ids:
            raise PackError('UNKNOWN_SHOT_REFERENCE', f'{path}.shot: {shot_reference}')
        fields = chart.get('fields') or []
        if not _is_text_list(fields):
            raise PackError('INVALID_PRODUCTION', f'{path}.fields must be an array of strings')
        rows = chart.get('rows') or []
        if not isinstance(rows, list):
            raise PackError('INVALID_PRODUCTION', f'{path}.rows must be an array')
        if not rows and not fields:
            raise PackError('CHART_DATA_MISSING', path)
        if rows and not fields:
            raise PackError('CHART_FIELDS_MISSING', path)
        for row_index, row in enumerate(rows):
            row_path = f'{path}.rows[{row_index}]'
            if isinstance(row, list):
                if len(row) != len(fields):
                    raise PackError('CHART_ROW_MISMATCH', row_path)
                cells = row
            elif isinstance(row, dict):
                if set(row) != set(fields):
                    raise PackError('CHART_ROW_MISMATCH', row_path)
                cells = [row[name] for name in fields]
            else:
                raise PackError('CHART_ROW_MISMATCH', row_path)
            for cell in cells:
                if cell is not None and not isinstance(cell, (str, int, float, bool)):
                    raise PackError('CHART_ROW_NOT_SCALAR', row_path)
        for key in ('unit', 'period', 'formula', 'reveal'):
            _optional_text(chart.get(key), f'{path}.{key}')
        denominator = chart.get('denominator')
        if denominator is not None and not (isinstance(denominator, str) or _is_number(denominator)):
            raise PackError('INVALID_PRODUCTION', f'{path}.denominator must be a string, number or null')
        materials = chart.get('materials')
        if materials:
            _references(materials, f'{path}.materials', material_ids, 'UNKNOWN_MATERIAL_REFERENCE')
            continue
        # A source-less chart is only allowed as a pre-production pacing summary: seconds unit, a stated
        # formula and reveal, one row per chapter whose second column equals that chapter's planned shot
        # seconds, and a denominator equal to the total. Anything else stays a missing source.
        unit = chart.get('unit')
        pacing_chart = (isinstance(unit, str) and unit.strip().lower() in SECONDS_UNITS
                        and _is_text(chart.get('formula')) and _is_text(chart.get('reveal')))
        if not pacing_chart:
            raise PackError('CHART_SOURCE_MISSING', f'{path}.materials')
        values = _pacing_values(fields, rows)
        denominator = chart.get('denominator')
        if (values is None or len(values) != chapter_count
                or any(not _close(value, chapter_seconds.get(position + 1, 0))
                       for position, value in enumerate(values))
                or not _is_number(denominator) or not _close(denominator, sum(values))):
            raise PackError('CHART_PACING_UNVERIFIED',
                            f'{path}: rows or denominator do not match planned shot seconds')
        warnings.append(f'{path}: 节奏汇总图无材料来源，已按各章镜头秒数核对通过')

    for index, item in enumerate(production.get('humor') or []):
        path = f'humor[{index}]'
        _object(item, path)
        shot_reference = item.get('shot')
        if not isinstance(shot_reference, str) or not shot_reference.strip():
            raise PackError('HUMOR_SHOT_MISSING', path)
        if shot_reference not in shot_ids:
            raise PackError('UNKNOWN_SHOT_REFERENCE', f'{path}.shot: {shot_reference}')
        for key in ('purpose', 'idea', 'without'):
            _optional_text(item.get(key), f'{path}.{key}')

    for index, cover in enumerate(production.get('covers') or []):
        path = f'covers[{index}]'
        _object(cover, path)
        for key in ('title', 'image'):
            _optional_text(cover.get(key), f'{path}.{key}')
    return production


def _dump(value, limit):
    for indent, separators in ((2, None), (None, (',', ':'))):
        data = json.dumps(value, ensure_ascii=False, indent=indent, separators=separators).encode('utf-8') + b'\n'
        if len(data) <= limit:
            return data
    raise PackError('OUTPUT_TOO_LARGE', f'{len(data)} bytes exceeds {limit}')


def _prepare_out_dir(out_dir):
    if out_dir.exists():
        if not out_dir.is_dir():
            raise PackError('OUTPUT_NOT_DIRECTORY', str(out_dir))
        if any(out_dir.iterdir()):
            raise PackError('OUTPUT_DIR_NOT_EMPTY', str(out_dir))
        return
    try:
        out_dir.mkdir(parents=True, mode=0o700)
    except OSError as error:
        raise PackError('OUTPUT_UNWRITABLE', f'{out_dir}: {error.strerror}')


def _write(path, data):
    try:
        with open(path, 'xb') as handle:
            handle.write(data)
    except FileExistsError:
        raise PackError('OUTPUT_DIR_NOT_EMPTY', str(path))
    except OSError as error:
        raise PackError('OUTPUT_UNWRITABLE', f'{path}: {error.strerror}')


def build(input_path, out_dir):
    """Read, validate, then write a new directory holding narralens-brief.json and optional production.json."""
    pack = read_pack(input_path)
    brief = validate_brief(pack['brief'])
    warnings = list(pack['warnings'])
    production = pack['production']
    if production is not None:
        validate_production(production, brief, warnings)
    brief_bytes = _dump(brief, MAX_BRIEF_BYTES)
    production_bytes = None if production is None else _dump(production, MAX_PRODUCTION_BYTES)
    out = Path(out_dir)
    _prepare_out_dir(out)
    _write(out / BRIEF_FILE, brief_bytes)
    if production_bytes is not None:
        _write(out / PRODUCTION_FILE, production_bytes)
    return {
        'state': 'OK',
        'source': pack['source'],
        'input': str(input_path),
        'out_dir': str(out),
        'brief_file': BRIEF_FILE,
        'production_file': PRODUCTION_FILE if production_bytes is not None else None,
        'checked_siblings': pack['siblings'],
        'counts': {
            'materials': len(brief['materials']),
            'outline': len(brief['draft']['outline']),
            'shots': len((production or {}).get('shots') or []),
            'charts': len((production or {}).get('charts') or []),
            'assets': len((production or {}).get('assets') or []),
        },
        'warnings': warnings,
    }


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    if len(args) != 2:
        sys.stderr.write('USAGE: python3 research_pack.py inputPath outDir\n')
        return 2
    try:
        report = build(args[0], args[1])
    except PackError as error:
        sys.stderr.write(error.code + '\n')
        if error.detail:
            sys.stderr.write(error.detail.replace('\n', ' ')[:300] + '\n')
        return 1
    sys.stdout.write(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
