"""A read-only workbench panel sampler for the isolated live tests.

This is a thin wrapper around the project's own observer,
``docs/execution/nl-009-driver-resilience/observe-system-panel.py``. It exists for one
reason only: the workbench entry URL carries a single-use ticket, and that ticket must
not appear on a command line, on disk or in a log. The wrapper therefore reads the URL
from an environment variable — process memory only — and hands it to the observer's own
URL resolver, while every other argument stays on the command line.

Everything else is the observer's own behaviour, unchanged:

* headless Chromium, audio muted, one browser and one page;
* the browser is closed in a ``finally`` block, whatever happens;
* only the two read-only controls are ever clicked; a control that could change the
  run, the authorization or the project is refused;
* nothing is written except the receipt JSON and the single screenshot at the paths the
  caller passed.

Usage:

    NARRALENS_WORKBENCH_OBSERVE_URL=<workbench entry url> python3 \
        tests/agent-driven/integration/helpers/workbench-panel-observation.py \
        --project-id <project> --output <receipt.json> [--timeout-ms 45000]

Exit codes are the observer's own: ``0`` the observation was recorded on a current
sample and every requested expectation matched, ``2`` it was recorded but the sample was
not current or an expectation did not match, ``1`` the observation could not be made.
"""

from __future__ import annotations

import glob
import importlib.util
import os
import sys
from pathlib import Path
from types import ModuleType

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
OBSERVER = REPO / 'docs' / 'execution' / 'nl-009-driver-resilience' / 'observe-system-panel.py'
URL_ENV = 'NARRALENS_WORKBENCH_OBSERVE_URL'
CHROMIUM_ENV = 'NARRALENS_WORKBENCH_OBSERVE_CHROMIUM'


def load_observer() -> ModuleType:
    """The project's own observer, loaded by path so its behaviour is the real one."""
    spec = importlib.util.spec_from_file_location('nl009_observe_system_panel', OBSERVER)
    if spec is None or spec.loader is None:
        raise RuntimeError(f'the observer could not be loaded from {OBSERVER}')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def chromium_path() -> str:
    """The Chromium the observer should drive: the given one, or the newest local one."""
    given = os.environ.get(CHROMIUM_ENV, '').strip()
    if given:
        return given
    found = sorted(glob.glob('/home/administrator/.cache/ms-playwright/chromium-*/chrome-linux64/chrome'))
    return found[-1] if found else ''


def main(argv: list[str]) -> int:
    url = os.environ.get(URL_ENV, '').strip()
    if not url:
        print('observation refused: the workbench URL is not in the environment', file=sys.stderr)
        return 1
    module = load_observer()
    try:
        # The observer's own resolver checks that the workbench is this machine; that
        # check is kept exactly as it is.
        resolved = module.resolve_url(url)
        # The ticket leaves the environment before any browser starts: the child
        # process never inherits it, so it is in no /proc entry and in no log line.
        os.environ.pop(URL_ENV, None)
        # The URL — and with it the single-use ticket — never enters argv.
        module.resolve_url = lambda given: resolved
        chromium = chromium_path()
        if chromium and '--chromium' not in argv:
            argv = argv + ['--chromium', chromium]
        return int(module.main(argv))
    except module.ObservationError as error:
        print(f'observation refused: {module.redact(str(error))}', file=sys.stderr)
        return 1
    except Exception as error:  # noqa: BLE001 - the message must never carry a query
        print(f'observation failed: {module.redact(f"{type(error).__name__}: {error}")}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
