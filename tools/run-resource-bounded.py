#!/usr/bin/env python3
"""Single-command WSL resource guard; no retries and no global process kills."""
import argparse
import ctypes
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import time

MIB = 1024 ** 2
GIB = 1024 ** 3
PROFILES = {
    'heavy': {'start_windows': 8 * GIB, 'stop_windows': 4 * GIB,
              'start_wsl': 6 * GIB, 'stop_wsl': 4 * GIB,
              'rss': 2 * GIB, 'cache': 1.5 * GIB, 'growth': 256 * MIB, 'cores': 2},
    'media-edit': {'start_windows': 5 * GIB, 'stop_windows': 4 * GIB,
                   'start_wsl': 4 * GIB, 'stop_wsl': 3 * GIB,
                   'rss': 512 * MIB, 'cache': 768 * MIB, 'growth': 128 * MIB, 'cores': 1},
    'media-inspect': {'start_windows': 3 * GIB, 'stop_windows': 2 * GIB,
                      'start_wsl': 2 * GIB, 'stop_wsl': 1.5 * GIB,
                      'rss': 512 * MIB, 'cache': 128 * MIB, 'growth': 64 * MIB, 'cores': 1},
    'speech-align': {'start_windows': 3 * GIB, 'stop_windows': 2 * GIB,
                     'start_wsl': 2.5 * GIB, 'stop_wsl': 2 * GIB,
                     'rss': 512 * MIB, 'cache': 128 * MIB, 'growth': 64 * MIB, 'cores': 2},
    'review-encode': {'start_windows': 2.5 * GIB + 512 * MIB, 'stop_windows': 2.5 * GIB,
                      'start_wsl': 3 * GIB, 'stop_wsl': 2 * GIB,
                      'rss': 512 * MIB, 'cache': 768 * MIB, 'growth': 128 * MIB, 'cores': 1},
}

# Explicit bounded override of the accumulated task cache budget. It is an
# argv-only option: nothing is read from the environment, and every other
# profile limit (windows/wsl reserve, rss, growth, cores, disk reserves)
# stays exactly as declared above.
CACHE_BUDGET_OPTION = '--cache-budget-mib'
CACHE_BUDGET_PROFILE = 'heavy'
CACHE_BUDGET_MIN_MIB = 1536
CACHE_BUDGET_MAX_MIB = 3072
CACHE_BUDGET_TOKEN = re.compile(r'[0-9]{1,4}')


def proc_table():
    rows = {}
    for directory in Path('/proc').iterdir():
        if not directory.name.isdigit():
            continue
        try:
            fields = (directory / 'stat').read_text().rsplit(')', 1)[1].split()
            rows[int(directory.name)] = (int(fields[1]), int(fields[19]), int(fields[21]) * os.sysconf('SC_PAGE_SIZE'))
        except (OSError, ValueError, IndexError):
            continue
    return rows


def windows_available():
    exe = Path('/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe')
    if not exe.exists():
        return None
    try:
        result = subprocess.run([str(exe), '-NoProfile', '-NonInteractive', '-Command',
                                 '(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory'],
                                capture_output=True, text=True, timeout=10, check=True)
        return int(result.stdout.strip()) * 1024
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def snapshot(cache, *, observe_windows=True):
    mem = {line.split(':')[0]: int(line.split()[1]) * 1024 for line in Path('/proc/meminfo').read_text().splitlines()}
    size = 0
    for root, dirs, files in os.walk(cache, followlinks=False):
        dirs[:] = [name for name in dirs if not (Path(root) / name).is_symlink()]
        for name in files:
            path = Path(root) / name
            try:
                if not path.is_symlink():
                    size += path.stat().st_size
            except FileNotFoundError:
                pass
    return {'windows_available': windows_available() if observe_windows else None, 'wsl_available': mem['MemAvailable'],
            'wsl_swap_free': mem.get('SwapFree', 0), 'wsl_swap_total': mem.get('SwapTotal', 0),
            'c_free': shutil.disk_usage('/mnt/c').free, 'cache_disk_free': shutil.disk_usage(cache).free,
            'cache_bytes': size}


def violations(state, start=False, limits=None, profile='heavy', enforce_windows_reserve=True, allow_wsl_swap=False, enforce_cache_disk_reserve=True):
    if limits is None:
        limits = PROFILES[profile]
    return [name for name, bad in {
        'WINDOWS_MEMORY_UNAVAILABLE': enforce_windows_reserve and state['windows_available'] is None,
        'WINDOWS_MEMORY_RESERVE': enforce_windows_reserve and state['windows_available'] is not None and state['windows_available'] < limits['start_windows' if start else 'stop_windows'],
        'WSL_MEMORY_RESERVE': (state['wsl_available'] + (state.get('wsl_swap_free', 0) if allow_wsl_swap else 0)) < limits['start_wsl' if start else 'stop_wsl'],
        'C_DISK_RESERVE': state['c_free'] < (10 if start else 5) * GIB,
        'CACHE_DISK_RESERVE': enforce_cache_disk_reserve and state['cache_disk_free'] < (15 if start else 10) * GIB,
        'CACHE_SIZE_LIMIT': state['cache_bytes'] > limits['cache'],
    }.items() if bad]


class CacheBudgetAction(argparse.Action):
    def __call__(self, parser, namespace, values, option_string=None):
        if getattr(namespace, self.dest, None) is not None:
            parser.error('%s may be given at most once' % CACHE_BUDGET_OPTION)
        setattr(namespace, self.dest, values)


def check_cache_budget_spelling(parser, argv):
    occurrences = 0
    for item in argv:
        if item == '--':
            break
        if not item.startswith('--cache-budget'):
            continue
        if item.split('=', 1)[0] != CACHE_BUDGET_OPTION:
            parser.error('The cache budget option must be spelled exactly as %s' % CACHE_BUDGET_OPTION)
        occurrences += 1
    if occurrences > 1:
        parser.error('%s may be given at most once' % CACHE_BUDGET_OPTION)


def resolve_limits(parser, profile, token):
    limits = dict(PROFILES[profile])
    if token is None:
        return limits
    if profile != CACHE_BUDGET_PROFILE:
        parser.error('%s is accepted only for the %s profile' % (CACHE_BUDGET_OPTION, CACHE_BUDGET_PROFILE))
    if not CACHE_BUDGET_TOKEN.fullmatch(token):
        parser.error('%s requires %d-%d plain ASCII digits; signs, padding, separators and gluing are refused'
                     % (CACHE_BUDGET_OPTION, CACHE_BUDGET_MIN_MIB, CACHE_BUDGET_MAX_MIB))
    mib = int(token)
    if not CACHE_BUDGET_MIN_MIB <= mib <= CACHE_BUDGET_MAX_MIB:
        parser.error('%s must be between %d and %d MiB' % (CACHE_BUDGET_OPTION, CACHE_BUDGET_MIN_MIB, CACHE_BUDGET_MAX_MIB))
    limits['cache'] = mib * MIB
    return limits


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', required=True, type=Path)
    parser.add_argument('--log', required=True, type=Path)
    parser.add_argument('--adaptive-review', action='store_true',
                        help='Desktop review encoding only. Exit 75 before launch on transient memory pressure.')
    parser.add_argument('--preflight-only', action='store_true')
    parser.add_argument('--allow-windows-paging', action='store_true', help='Explicit user authorization: observe Windows free physical RAM without gating on its reserve; WSL reserve counts actual MemAvailable plus SwapFree, other budgets remain enforced')
    parser.add_argument('--observe-cache-disk-only', action='store_true', help='Explicit temporary authorization: observe cache filesystem free space without enforcing the fixed15/10GiB reserve; other budgets remain enforced')
    parser.add_argument('--profile', choices=PROFILES, default='heavy')
    parser.add_argument(CACHE_BUDGET_OPTION, action=CacheBudgetAction, default=None, metavar='MIB',
                        help='Explicit bounded override of the accumulated task cache budget; only the %s profile accepts %d-%d MiB (default stays %d MiB). Never read from the environment.'
                        % (CACHE_BUDGET_PROFILE, CACHE_BUDGET_MIN_MIB, CACHE_BUDGET_MAX_MIB, int(PROFILES[CACHE_BUDGET_PROFILE]['cache'] // MIB)))
    parser.add_argument('command', nargs=argparse.REMAINDER)
    check_cache_budget_spelling(parser, sys.argv[1:])
    args = parser.parse_args()
    limits = resolve_limits(parser, args.profile, args.cache_budget_mib)
    cache = args.cache.resolve(strict=True)
    args.log.parent.mkdir(parents=True, exist_ok=True)

    def emit(event, **data):
        row = {'time': time.time(), 'event': event, **data}
        with args.log.open('a') as stream:
            stream.write(json.dumps(row) + '\n')

    previous=None
    if args.adaptive_review:
        if args.profile!='review-encode' or not args.allow_windows_paging:
            parser.error('--adaptive-review requires review-encode and --allow-windows-paging')
        import review_pressure
        previous=review_pressure.sample()

    def inspect(start):
        nonlocal previous
        # WSL interop may block for 10s. Paging mode only observes host RAM at entry.
        state=snapshot(cache) if start or not args.adaptive_review else snapshot(cache,observe_windows=False)
        reasons=violations(state,start=start,limits=limits,profile=args.profile,
                           enforce_windows_reserve=not args.allow_windows_paging,
                           allow_wsl_swap=args.allow_windows_paging,
                           enforce_cache_disk_reserve=not args.observe_cache_disk_only)
        if args.adaptive_review:
            point=review_pressure.sample()
            result=review_pressure.decision(point,previous,limits['rss'],running=not start)
            previous=point
            state.update(pressure=point,admission=result)
            if result!='unknown':
                reasons=[r for r in reasons if r!='WSL_MEMORY_RESERVE']
                if result!='ok':reasons.append('WSL_MEMORY_'+result.upper())
        return state,reasons

    initial,reasons=inspect(True)
    emit('preflight', cache_disk_reserve_enforced=not args.observe_cache_disk_only, state=initial, blocked=reasons, cache=str(cache), profile=args.profile, limits=limits, cache_budget_mib=args.cache_budget_mib, windows_physical_reserve_enforced=not args.allow_windows_paging, wsl_reserve_basis='adaptive:MemAvailable+PSI' if args.adaptive_review else 'MemAvailable+SwapFree' if args.allow_windows_paging else 'MemAvailable')
    if reasons:
        print('RESOURCE_BUDGET_BLOCKED: ' + ', '.join(reasons))
        if args.adaptive_review and all(reason.startswith('WSL_MEMORY_') for reason in reasons):
            emit('deferred', reasons=reasons)
            return 75
        return 3
    if args.preflight_only:
        print('RESOURCE_PREFLIGHT_PASS; no task started')
        return 0
    command = args.command[1:] if args.command[:1] == ['--'] else args.command
    if not command:
        parser.error('Specify a command after --')
    allowed_cores = set(sorted(os.sched_getaffinity(0))[:limits['cores']]) if hasattr(os, 'sched_getaffinity') else None

    def child_limits():
        os.nice(10)
        if allowed_cores:
            os.sched_setaffinity(0, allowed_cores)

    # Adopt descendants if an intermediate launcher exits before the first sample.
    libc = ctypes.CDLL(None, use_errno=True)
    previous_subreaper = ctypes.c_int()
    if libc.prctl(37, ctypes.byref(previous_subreaper), 0, 0, 0) or libc.prctl(36, 1, 0, 0, 0):
        raise RuntimeError('Linux child-subreaper support is required; task not started')
    existing = {(pid, data[1]) for pid, data in proc_table().items()}
    child = None
    known = {}
    peak_rss = 0

    class TaskCancelled(Exception):
        pass

    def cancel(signum, frame):
        raise TaskCancelled(signum)

    previous_handlers = {sig: signal.getsignal(sig) for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)}

    def remember():
        table = proc_table()
        if child is not None and child.pid in table:
            known.setdefault(child.pid, table[child.pid][1])
        for pid, (parent, birth, _) in table.items():
            if parent == os.getpid() and (pid, birth) not in existing:
                known.setdefault(pid, birth)
        changed = True
        while changed:
            changed = False
            for pid, (parent, birth, _) in table.items():
                if parent in known and parent in table and known[parent] == table[parent][1] and pid not in known:
                    known[pid] = birth
                    changed = True
        # Reap only task descendants adopted by this subreaper, never Popen's
        # direct managed child. Otherwise an exited Chromium child can remain a
        # zombie until final cleanup and falsely keep NativeRenderer's group alive.
        reaped = []
        for pid, (parent, birth, _) in list(table.items()):
            if parent != os.getpid() or (child is not None and pid == child.pid):
                continue
            if (pid, birth) in existing or known.get(pid) != birth:
                continue
            try:
                waited, _ = os.waitpid(pid, os.WNOHANG)
                if waited:
                    reaped.append(pid)
            except ChildProcessError:
                pass
        if reaped:
            emit('reaped_adopted', pids=reaped)
            table = proc_table()
        return table

    def terminate_owned():
        if child is None:
            return
        for sig in (signal.SIGTERM, signal.SIGKILL):
            table = remember()
            for pid, birth in reversed(list(known.items())):
                if pid in table and table[pid][1] == birth:
                    try:
                        os.kill(pid, sig)
                    except ProcessLookupError:
                        pass
            if sig == signal.SIGTERM:
                time.sleep(2)
        child.wait(timeout=10)
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            table = remember()
            alive = []
            for pid, birth in known.items():
                if pid not in table or table[pid][1] != birth:
                    continue
                try:
                    os.waitpid(pid, os.WNOHANG)
                except ChildProcessError:
                    alive.append(pid)
            remaining = proc_table()
            if not any(pid in remaining and remaining[pid][1] == birth for pid, birth in known.items()):
                break
            time.sleep(.05)
        table = proc_table()
        remaining = [pid for pid, birth in known.items() if pid in table and table[pid][1] == birth]
        emit('cleanup', remaining_owned=remaining)
        if remaining:
            raise RuntimeError('OWNED_PROCESS_CLEANUP_INCOMPLETE')

    blocked = []
    history = [(time.monotonic(), initial['cache_bytes'])]
    last_sample = 0
    pressure_hits = 0
    code = None
    for sig in previous_handlers:
        signal.signal(sig, cancel)
    try:
        child = subprocess.Popen(command, start_new_session=True, preexec_fn=child_limits)
        remember()
        emit('started', pid=child.pid, executable=Path(command[0]).name,
             cpu_cores=len(allowed_cores) if allowed_cores else None)
        while child.poll() is None:
            table = remember()
            rss = sum(table[pid][2] for pid, birth in known.items() if pid in table and table[pid][1] == birth)
            peak_rss = max(peak_rss, rss)
            if rss > limits['rss']:
                blocked = ['OWNED_TREE_RSS_LIMIT']
            if args.profile in ('media-edit', 'media-inspect', 'speech-align', 'review-encode'):
                for pid, birth in known.items():
                    if pid not in table or table[pid][1] != birth:
                        continue
                    try:
                        executable = (Path('/proc') / str(pid) / 'exe').resolve().name.lower()
                        if any(name in executable for name in ('chrome', 'chromium', 'firefox', 'webkit')):
                            blocked.append('BROWSER_FORBIDDEN_IN_MEDIA_EDIT_PROFILE')
                    except OSError:
                        pass
            now = time.monotonic()
            if args.adaptive_review:
                point=review_pressure.sample()
                reason=review_pressure.decision(point,previous,limits['rss'],running=True)
                previous=point
                pressure_hits=pressure_hits+1 if reason in ('pressure','paging') else 0
                if reason=='memory' or pressure_hits>=2:
                    blocked.append('WSL_MEMORY_'+reason.upper())
            if not blocked and now - last_sample >= 10:
                state,reasons=inspect(False)
                blocked+=[r for r in reasons if r not in ("WSL_MEMORY_PRESSURE","WSL_MEMORY_PAGING")]
                history.append((now, state['cache_bytes']))
                if now - history[0][0] >= 60:
                    base = next((item for item in reversed(history) if now - item[0] >= 60), history[0])
                    if state['cache_bytes'] - base[1] > limits['growth']:
                        blocked.append('CACHE_GROWTH_LIMIT')
                history = [item for item in history if now - item[0] <= 80]
                emit('sample', rss_bytes=rss, state=state)
                last_sample = now
            if blocked:
                emit('resource_stop', reasons=blocked, rss_bytes=rss)
                break
            time.sleep(1 if args.adaptive_review else 2)
    except TaskCancelled as error:
        blocked = ['SIGNAL_' + signal.Signals(error.args[0]).name]
        emit('cancelled', reasons=blocked)
    except BaseException as error:
        emit('error', kind=type(error).__name__)
        raise
    finally:
        if child is not None:
            code = child.poll()
        for sig in previous_handlers:
            signal.signal(sig, signal.SIG_IGN)
        try:
            terminate_owned()
        finally:
            for sig, handler in previous_handlers.items():
                signal.signal(sig, handler)
            libc.prctl(36, previous_subreaper.value, 0, 0, 0)
    emit('finished', exit_code=code, resource_stop=blocked, sampled_peak_rss_bytes=peak_rss)
    return 3 if blocked else (code if code is not None and code >= 0 else 1)



if __name__ == '__main__':
    raise SystemExit(main())
