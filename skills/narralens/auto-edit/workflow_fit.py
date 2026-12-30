"""Rank existing local takes for one shot. Never constructs or submits a graph."""
from pathlib import Path
import hashlib
import json


def shape(graph):
    # A different link, class, or input socket needs review even if model names match.
    return {key: (node['class_type'], {
        name: value if isinstance(value, list) else type(value).__name__
        for name, value in node['inputs'].items()
    }) for key, node in graph.items()}


def verify_template(original, candidate, parameters):
    """Reject structural edits and changes outside named, non-link input slots."""
    if shape(original) != shape(candidate):
        raise ValueError('workflow wiring changed')
    for key, node in original.items():
        for name, val in node['inputs'].items():
            if (key, name) not in parameters and candidate[key]['inputs'][name] != val:
                raise ValueError(f'locked input {key}.{name}')


def choose(takes, *, action_required=True):
    """Caller supplies on-topic, rights-checked candidates and available source ranges."""
    usable, reasons = [], []
    for folder in map(Path, takes):
        media, proof = folder / 'native.mp4', folder / 'assessment.json'
        if not media.is_file() or not proof.is_file():
            reasons.append((str(folder), 'missing media or assessment'))
            continue
        check = json.loads(proof.read_text())
        with media.open('rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != check.get('sha256'):
                reasons.append((str(folder), 'changed media'))
                continue
        if (check.get('identity') is not True or check.get('extra') is not False
                or check.get('defect') is not False or (action_required and check.get('action') is not True)):
            reasons.append((str(folder), 'identity, anatomy or action not confirmed'))
            continue
        spec = json.loads((folder / 'film.json').read_text())
        usable.append((spec['profile']['width'] * spec['profile']['height'], folder))
    return max(usable, key=lambda pair: pair[0])[1] if usable else None, reasons
