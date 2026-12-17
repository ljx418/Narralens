"""Hold sealed segment links outside the transient cache for local QA until review ends."""
from pathlib import Path
import json, os, re, sys, time
from boundary_check import sha


def retain(root, dest, exit_file):
    dest.mkdir(mode=0o700,exist_ok=True)
    keys = {'0a92aaaab1f8707b266bd5f585eb8503293d5da1aee1699a529c375862e2f746',
            '96c862643ef0c8108aad696c09be6c449d78f513a9e25a0c415261b16328eb51',
            '742654b6fce7d0bd53c5e1da14c124ec96364b8c21979a9fca73c396e49fa1f5'}
    key, = [p.name for p in root.iterdir() if p.name in keys]
    source=root/key
    group=dest/key
    group.mkdir(mode=0o700,exist_ok=True)
    def keep(name):
        if (group/name).exists():
            return
        if not (source/name).is_file() or (source/name).is_symlink():
            raise ValueError(name)
        os.link(source/name,group/name,follow_symlinks=False)
    keep('identity.json')
    for a in range(0,39095,1200):
        b=min(a+1200,39095)
        name=f'{a}-{b}.json'
        while not (group/name).exists() and not (source/name).exists():
            if exit_file.exists() or not source.is_dir():
                raise RuntimeError(f'cache ended before {a}')
            time.sleep(3)
        m=json.loads(((group/name) if (group/name).exists() else (source/name)).read_bytes())
        if (m['from'],m['to'],m['key'])!=(a,b,key) or not re.fullmatch('[0-9a-f]{64}',m['sha256']):
            raise ValueError(name)
        blob=m['sha256']+'.mp4'
        keep(blob)
        if sha(group/blob)!=m['sha256']:
            raise ValueError(blob)
        keep(name)
        print(b,flush=True)


if __name__=='__main__':
    retain(*map(Path,sys.argv[1:]))
