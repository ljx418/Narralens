"""Admission for the existing desktop review-encode profile (bytes, seconds)."""
import os
from pathlib import Path
import time

REVIEW_RSS=512*1024**2


def sample():
    try:
        available = next(int(line.split()[1])*1024 for line in
                         Path('/proc/meminfo').read_text().splitlines() if line.startswith('MemAvailable:'))
        pressure = {s.split()[0]:float(s.split()[1].split('=')[1])
                    for s in Path('/proc/pressure/memory').read_text().splitlines()}
        pages = sum(int(s.split()[1]) for s in Path('/proc/vmstat').read_text().splitlines()
                    if s.startswith(('pswpin ', 'pswpout ')))
        full, some = pressure['full'], pressure['some']
        if not (0 <= full <= 100 and 0 <= some <= 100):return None
        return dict(available=available, full=full, some=some,
                    swap_io=pages*os.sysconf('SC_PAGE_SIZE'), at=time.monotonic())
    except (OSError, ValueError, KeyError, IndexError, StopIteration):
        return None


def decision(now, previous, budget, running=False):
    """Hold back one task budget for peers plus a margin for falling memory.
    Never count swap as free RAM. Missing pressure data uses the original guard.
    """
    if not now:return 'unknown'
    elapsed=now['at']-previous['at'] if previous else 0
    loss=rate=0
    if elapsed>=.25:
        loss=max(0, previous['available']-now['available'])/elapsed
        rate=max(0,now['swap_io']-previous['swap_io'])/elapsed
    reserve=budget if running else 2*budget
    if now['available']<reserve:return 'memory'
    if now['full']>=(10 if running else 3) or now['some']>=(20 if running else 8):
        return 'pressure'
    if rate>budget/32:return 'paging'
    if not running and now['available']<reserve+min(budget,2*loss):return 'falling'
    return 'ok'
