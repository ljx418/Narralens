"""Prepare a fresh, private retry cache. No mutation of an existing native checkpoint."""
from pathlib import Path
import json
import os
import re
import shutil
import sys

from boundary_check import inspect, load, sha

IDENTITY = '2215732f12ac77f81b24b7cb12c42bbbd65cdc7cc5793e14ee23eb8733d83291'


def prepare(package,group,dest):
    if dest.exists() or dest.parent.resolve()!=group.parent.parent.resolve():
        raise ValueError('expected new sibling cache')
    if sha(group/'identity.json')!=IDENTITY or group.name!='0a92aaaab1f8707b266bd5f585eb8503293d5da1aee1699a529c375862e2f746':
        raise ValueError('wrong render identity')
    report=inspect(package,group)
    if report['completed']!=39095 or report['candidate']!='50240f975363ced9436065b341cf34358e5a7ea94e6570fdf26414cee69440f8':
        raise ValueError('incomplete or wrong candidate')
    retry=[r['frame'] for r in report['rows'] if r['status']=='POSSIBLE_RESET'
           and r['initial_mae']<4 and r['expected_mae']>10 and r['next_mae'] is not None and r['next_mae']<5]
    if 6000 not in retry or len(retry)>4:
        raise ValueError(f'check scope before retry {retry}')
    out=dest/group.name
    dest.mkdir(mode=0o700)
    out.mkdir(mode=0o700)
    shutil.copyfile(group/'identity.json',out/'identity.json')
    for r in report['rows']:
        a=r['frame']
        if a in retry:
            continue
        name=f'{a}-{min(a+1200,39095)}.json'
        meta=load(group/name)
        h=meta['sha256']
        if h!=r['segment_sha256'] or not re.fullmatch('[0-9a-f]{64}',h):
            raise ValueError('changed source segment')
        # Renderer only reads sealed blobs. Hard-link them to avoid a second GB of WSL usage.
        file=h+'.mp4'
        if not (out/file).exists():
            os.link(group/file,out/file,follow_symlinks=False)
        shutil.copyfile(group/name,out/name)
    report['retry']=retry
    return report


if __name__=='__main__':
    os.umask(0o077)
    print(json.dumps(prepare(*map(Path,sys.argv[1:])),indent=2))
