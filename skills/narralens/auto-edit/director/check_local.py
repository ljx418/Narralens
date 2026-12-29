"""Check the actual director transport using the same loader as the desktop service."""
from pathlib import Path
import subprocess
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
import studio_director

if __name__=='__main__':
    env=studio_director.model_env()
    if sys.argv[1:] not in ([],['--metadata-only']):
        raise SystemExit('check_local.py [--metadata-only]')
    raise SystemExit(subprocess.call(['node','agent27b.test.mjs',*sys.argv[1:]],env=env,cwd=HERE))
