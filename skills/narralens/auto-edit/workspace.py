"""Independent work registration: one folder per work, one registry file in home.

Only stdlib. Every path argument and result is a pathlib.Path. Rejections raise
ValueError; filesystem failures may raise OSError. Inside a work folder only
.narralens/identity.json is written here; project.json belongs to MAIN.
"""
import json
import os
import re
import secrets
import stat
import unicodedata
from pathlib import Path

REGISTRY = 'workspaces.json'
INNER = '.narralens'
IDENTITY = 'identity.json'
REGISTRY_FORMAT = 'narralens.workspaces@1'
IDENTITY_FORMAT = 'narralens.workspace-identity@1'
_ID = re.compile(r'[0-9a-f]{12}')
_ILLEGAL = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
_RESERVED = {'con', 'prn', 'aux', 'nul'} | {f'{p}{n}' for p in ('com', 'lpt') for n in range(1, 10)}


def _require_id(key):
    if not isinstance(key, str) or not _ID.fullmatch(key):
        raise ValueError('workspace id')
    return key


def _checked(text):
    if not isinstance(text, str) or not text:
        raise ValueError('workspace path')
    path = Path(text)
    if not path.is_absolute() or '..' in path.parts:
        raise ValueError('workspace path')
    return path


def _same(a, b):
    return os.path.normcase(os.path.normpath(str(a))) == os.path.normcase(os.path.normpath(str(b)))


def _reparse(st):
    flags = getattr(st, 'st_file_attributes', 0)
    return bool(flags & getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0x400))


def _no_links(path):
    """Reject symlinks and Windows junctions on every component up to path."""
    for part in [*reversed(Path(path).parents), Path(path)]:
        try:
            st = os.lstat(part)
        except OSError:
            raise ValueError(f'{part} is not available') from None
        if stat.S_ISLNK(st.st_mode) or _reparse(st):
            raise ValueError(f'{part} is a link')


def _plain(path, want):
    """Reject missing paths, symlinks, Windows junctions and reparse points."""
    path = Path(path)
    _no_links(path)
    st = os.lstat(path)
    mode = stat.S_ISDIR(st.st_mode) if want == 'dir' else stat.S_ISREG(st.st_mode)
    if not mode:
        raise ValueError(f'{path} is not a {want}')
    return path


def _nested(outer):
    """A work folder may not live inside another work folder."""
    for part in Path(outer).parents:
        inner = part / INNER
        if inner.is_symlink() or inner.exists():
            raise ValueError(f'{outer} is inside another workspace')


def _dir(path):
    if not path.is_dir():
        raise ValueError(f'{path} is not a directory')
    return path


def _load(home):
    try:
        doc = json.loads((Path(home) / REGISTRY).read_text('utf-8'))
    except FileNotFoundError:
        doc = {'format': REGISTRY_FORMAT, 'default': None, 'workspaces': {}}
    except (OSError, ValueError):
        raise ValueError('workspaces.json is unreadable') from None
    if not isinstance(doc, dict) or doc.get('format') != REGISTRY_FORMAT \
            or not isinstance(doc.get('workspaces'), dict):
        raise ValueError('workspaces.json is not a registry')
    out = {'format': REGISTRY_FORMAT, 'default': None, 'workspaces': {}}
    if doc.get('default') is not None:
        out['default'] = str(_checked(doc['default']))
    for key, entry in doc['workspaces'].items():
        _require_id(key)
        if not isinstance(entry, dict) or not isinstance(entry.get('title'), str):
            raise ValueError('workspaces.json entry')
        out['workspaces'][key] = {'path': str(_checked(entry.get('path'))), 'title': entry['title']}
    listed = [(key, Path(e['path'])) for key, e in out['workspaces'].items()]
    for key, path in listed:
        for other, elsewhere in listed:
            if other != key and (path == elsewhere or path.is_relative_to(elsewhere)):
                raise ValueError('workspaces.json nests or duplicates a folder')
    return out


def _save(home, reg):
    home = Path(home)
    home.mkdir(parents=True, exist_ok=True)
    tmp = home / (REGISTRY+'.'+secrets.token_hex(6))
    tmp.write_text(json.dumps(reg, ensure_ascii=False, indent=1), 'utf-8')
    tmp.replace(home / REGISTRY)


def _identity(inner):
    _plain(inner, 'dir')
    file = inner / IDENTITY
    _plain(file, 'file')
    try:
        doc = json.loads(file.read_text('utf-8'))
    except (OSError, ValueError):
        raise ValueError('identity.json is unreadable') from None
    if not isinstance(doc, dict) or doc.get('format') != IDENTITY_FORMAT \
            or not isinstance(doc.get('title'), str):
        raise ValueError('identity.json is not an identity')
    _require_id(doc.get('id'))
    return doc


def _write_identity(inner, key, title):
    doc = {'format': IDENTITY_FORMAT, 'id': key, 'title': title}
    try:
        with open(inner / IDENTITY, 'x', encoding='utf-8') as fh:
            fh.write(json.dumps(doc, ensure_ascii=False, indent=1))
    except OSError:
        raise ValueError('identity.json cannot be created') from None


def _new_id(reg):
    while True:
        key = secrets.token_hex(6)
        if key not in reg['workspaces']:
            return key


def _slug(title):
    if not isinstance(title, str) or _ILLEGAL.search(title):
        raise ValueError('title')
    text = re.sub(r'\s+', ' ', unicodedata.normalize('NFC', title)).strip()[:60].strip(' .')
    if not text or text.lower() in _RESERVED:
        raise ValueError('title')
    return text


def _mkdir_unique(base, name):
    for n in range(1, 1000):
        candidate = base / (name if n == 1 else f'{name}-{n}')
        try:
            os.mkdir(candidate)
        except FileExistsError:
            continue
        return candidate
    raise ValueError('no free folder name')


def _on_windows():
    return os.name == 'nt'


def _my_videos():
    if not _on_windows():
        return videos_wsl()
    try:
        import ctypes
        import uuid
        guid = (ctypes.c_ubyte * 16).from_buffer_copy(
            uuid.UUID('18989b1d-99b5-455b-841c-ab7c74e4ddfc').bytes_le)
        buffer = ctypes.c_wchar_p()
        ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(guid), 0, None, ctypes.byref(buffer))
        return Path(buffer.value)
    except Exception:
        profile = os.environ.get('USERPROFILE')
        if not profile:
            raise ValueError('My Videos cannot be resolved') from None
        return Path(profile) / 'Videos'


def create(home, title, parent=None):
    """Create a new unique work folder and return its inner .narralens path."""
    reg = _load(home)
    base = _plain(_checked(str(parent)), 'dir') if parent is not None else default(home)
    name = _slug(title)
    _nested(base / name)
    outer = _mkdir_unique(base, name)
    inner = outer / INNER
    key = _new_id(reg)
    try:
        os.mkdir(inner)
        _write_identity(inner, key, title)
    except (OSError, ValueError):
        for path in (inner, outer):
            try:
                os.rmdir(path)
            except OSError:
                pass
        raise
    reg['workspaces'][key] = {'path': str(outer), 'title': title}
    _save(home, reg)
    return inner


def open_folder(home, folder):
    """Initialise an existing folder, or reconnect one that already has an id."""
    outer = _plain(_checked(str(folder)), 'dir')
    _nested(outer)
    reg = _load(home)
    inner = outer / INNER
    file = inner / IDENTITY
    if file.exists() or file.is_symlink():
        doc = _identity(inner)
        key = doc['id']
        for other, entry in reg['workspaces'].items():
            if other != key and _same(entry['path'], outer):
                raise ValueError('folder is registered under another id')
        entry = reg['workspaces'].get(key)
        if entry is None:
            reg['workspaces'][key] = {'path': str(outer), 'title': doc['title']}
        elif not _same(entry['path'], outer):
            if Path(entry['path']).exists():
                raise ValueError('original folder is still online')
            entry['path'] = str(outer)
    else:
        for entry in reg['workspaces'].values():
            if _same(entry['path'], outer):
                raise ValueError('registered folder lost its identity')
        if not inner.exists():
            os.mkdir(inner)
        _plain(inner, 'dir')
        key = _new_id(reg)
        _write_identity(inner, key, outer.name)
        reg['workspaces'][key] = {'path': str(outer), 'title': outer.name}
    _save(home, reg)
    return inner


def resolve(home, key):
    """Return the inner .narralens path of a registered work after checks."""
    _require_id(key)
    entry = _load(home)['workspaces'].get(key)
    if entry is None:
        raise ValueError('unknown workspace')
    outer = _plain(_checked(entry['path']), 'dir')
    _nested(outer)
    inner = outer / INNER
    if _identity(inner)['id'] != key:
        raise ValueError('identity does not match')
    return inner


def entries(home):
    """Registered works as {id: outer absolute directory}, offline ones included."""
    return {key: entry['path'] for key, entry in _load(home)['workspaces'].items()}


def remove(home, key):
    """Unlist one work. Folder, identity and files stay untouched."""
    _require_id(key)
    reg = _load(home)
    if reg['workspaces'].pop(key, None) is None:
        raise ValueError('unknown workspace')
    _save(home, reg)


def set_default(home, parent):
    path = _plain(_checked(str(parent)), 'dir')
    reg = _load(home)
    reg['default'] = str(path)
    _save(home, reg)


def default(home):
    stored = _load(home)['default']
    return Path(stored) if stored is not None else _my_videos() / 'Narralens'


def videos_wsl():
    import subprocess
    code = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);[Environment]::GetFolderPath('MyVideos')"
    win = subprocess.check_output(['powershell.exe','-NoProfile','-Command',code],timeout=10).decode().strip()
    if not re.match(r'^[A-Za-z]:\\.+',win):
        raise ValueError('Videos unavailable')
    return Path(subprocess.check_output(['wslpath','-u',win],text=True).strip())
