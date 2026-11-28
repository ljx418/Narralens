#!/usr/bin/env python3
"""Finite PROC-0 admission helper.

Three modes:

  pass            -> exits 0
  specified-fail  -> exits 1 and prints the named expected failure assertion
  barrier         -> bounded owned-file barrier for a later L3 ticket

The helper is tool self evidence, not a product stand-in.  It never forks, it
never opens a socket, it never imports product code, it never touches a model,
a Host or a browser, and it writes nothing outside the root it was bound to.

The barrier mode is written for the later L3 ticket only.  It is never executed
during the L1 bootstrap; the direct tests only inspect its pure validators.  The
barrier never turns the passage of time into a resource fact: it either
observes the release marker or it exits with its own bounded failure.

The barrier belongs to one real project.  Its trusted root is the running
project root, never an arbitrary argument: a barrier root of another project,
a dot-dot escape, a link in the path or the selftest area itself is refused.

Run with:
    python3.12 -I -S -B tests/process/fixtures/admission_helper.py pass
    python3.12 -I -S -B tests/process/fixtures/admission_helper.py specified-fail
    python3.12 -I -S -B tests/process/fixtures/admission_helper.py barrier <root> <name> <seconds>
"""

import os
import re
import sys
import time
from pathlib import Path

EXPECTED_FAILURE_ASSERTION = "TOOL_HELPER_EXPECTED_FAILURE"
PASS_ASSERTION = "ADMISSION_HELPER_PASS"
INVALID_MODE = "INVALID_HELPER_MODE"
BARRIER_EXIT_RELEASED = 0
BARRIER_EXIT_TIMEOUT = 3
# The one identifier profile of this lane: a non-empty ASCII name of letters,
# digits, underscores and hyphens.  The match is exact, so the name is never
# stripped and a trailing newline is not a name.
BARRIER_NAME_PATTERN = re.compile(r"[A-Za-z0-9_-]+")

MODES = ("pass", "specified-fail", "barrier")

SELFTEST_PARTS = ("var", "process-admission", "selftest")
HELPER_PARTS = ("tests", "process", "fixtures", "admission_helper.py")


def path_presence(path):
    """absent, present or unresolved.  A dangling link is never absent."""
    try:
        os.lstat(str(path))
    except FileNotFoundError:
        return "absent"
    except OSError:
        return "unknown"
    return "present"


def trusted_project_root():
    """The real project root of this helper run.

    The production call takes the running directory.  An argument can never
    point the barrier at another project.
    """
    return str(Path.cwd().resolve())


def helper_expected_path(trusted_root):
    """The one path of this helper inside the trusted project.

    The contract names one exact helper of the running project.  The path is
    derived from the trusted root, never from an argument of the caller.
    """
    return Path(trusted_root).resolve().joinpath(*HELPER_PARTS)


def helper_is_in_project(trusted_root):
    """The helper must really be the one exact helper of the trusted project.

    The binding is the exact path, not a suffix: a file with the same last
    four parts somewhere else in the same project is not this helper and is
    never accepted as it.
    """
    try:
        here = Path(__file__).resolve()
        expected = helper_expected_path(trusted_root)
    except (OSError, ValueError):
        return False
    return here == expected


def project_selftest_root(trusted_root):
    """The barrier area of one real project."""
    root = Path(trusted_root)
    if not root.is_absolute():
        raise ValueError("INVALID_TRUSTED_ROOT")
    return root.joinpath(*SELFTEST_PARTS)


def resolve_barrier_root(trusted_root, root):
    """Validate a bounded barrier root inside the real project of the trusted root.

    The root must be a new named subroot of the project's own
    var/process-admission/selftest area.  A different project, a dot-dot
    escape, a link anywhere in the chain from the filesystem root down, the
    selftest area itself and a root that already exists are refused.
    Pure: it creates and reads nothing.
    """
    if not isinstance(root, str) or not root:
        raise ValueError("INVALID_BARRIER_ROOT")
    candidate = Path(root)
    if not candidate.is_absolute():
        raise ValueError("BARRIER_ROOT_NOT_ABSOLUTE")
    if any(part == ".." for part in candidate.parts):
        raise ValueError("BARRIER_ROOT_HAS_DOT_DOT")
    area = project_selftest_root(trusted_root)
    try:
        relative = candidate.relative_to(area)
    except ValueError:
        raise ValueError("BARRIER_ROOT_OUTSIDE_SELFTEST")
    if not relative.parts:
        raise ValueError("BARRIER_ROOT_IS_THE_SELFTEST_ROOT")
    if len(relative.parts) != 1:
        raise ValueError("BARRIER_ROOT_MUST_BE_A_NAMED_SUBROOT")
    name = relative.parts[0]
    if not name or name in (".", "..") or not all(ord(ch) < 128 for ch in name):
        raise ValueError("BARRIER_ROOT_NAME_INVALID")
    try:
        resolved_root = Path(trusted_root).resolve()
    except OSError:
        raise ValueError("INVALID_TRUSTED_ROOT")
    # The complete chain is inspected: the ancestors of the trusted root, the
    # trusted root itself, the selftest area and the leaf.  A link anywhere in
    # it escapes the trusted project and is refused, and an observation that
    # cannot be made is never read as an absence.
    chain = list(reversed(Path(trusted_root).parents))
    chain.append(Path(trusted_root))
    for part in SELFTEST_PARTS + relative.parts:
        chain.append(chain[-1] / part)
    for part in chain:
        presence = path_presence(part)
        if presence == "unknown":
            raise ValueError("BARRIER_ROOT_CHAIN_UNOBSERVABLE")
        if presence == "present" and part.is_symlink():
            raise ValueError("BARRIER_ROOT_IS_A_LINK")
    # The barrier root is a new subroot: an existing ordinary directory is
    # never reused.
    if path_presence(chain[-1]) != "absent":
        raise ValueError("BARRIER_ROOT_ALREADY_EXISTS")
    # The leaf must really stay inside the trusted project.
    try:
        candidate.resolve().relative_to(resolved_root)
    except (OSError, ValueError):
        raise ValueError("BARRIER_ROOT_OUTSIDE_SELFTEST")
    return str(candidate)


def validate_barrier_markers(root, name):
    """The markers of this barrier name must be free before the run starts.

    An existing held or release marker means another run already owns this
    name, so the barrier must not reuse it.  A dangling marker is an owner
    too: it is never treated as free.

    The marker name follows the one identifier profile of this lane: a
    non-empty ASCII name of letters, digits, underscores and hyphens.  The
    match is exact, so an empty name, a name with a space, a tab, a newline,
    a trailing newline, a non-ASCII character, a dot and a path escape are
    all refused before any marker is touched.
    """
    if not isinstance(name, str) or BARRIER_NAME_PATTERN.fullmatch(name) is None:
        raise ValueError("INVALID_BARRIER_NAME")
    held = Path(root) / (name + ".held")
    release = Path(root) / (name + ".release")
    if path_presence(held) != "absent":
        raise ValueError("BARRIER_HELD_MARKER_EXISTS")
    if path_presence(release) != "absent":
        raise ValueError("BARRIER_RELEASE_MARKER_EXISTS")
    return held, release


def validate_barrier_hold(seconds):
    """A finite, strictly positive hold window."""
    try:
        value = float(seconds)
    except (TypeError, ValueError):
        raise ValueError("BARRIER_HOLD_NOT_A_NUMBER")
    if value != value or value in (float("inf"), float("-inf")):
        raise ValueError("BARRIER_HOLD_NOT_FINITE")
    if value <= 0:
        raise ValueError("BARRIER_HOLD_NOT_POSITIVE")
    return value


def run_barrier(argv):
    """Bounded owned-file barrier.  L3 only: never executed during L1.

    The helper owns <root>/<name>.held and waits for <root>/<name>.release.
    It exits 0 only after it observed the release file, and it exits 3 with
    its own bounded failure when the hold window elapsed.
    """
    if len(argv) < 4:
        sys.stderr.write(INVALID_MODE + "\n")
        return 2
    trusted = trusted_project_root()
    try:
        if not helper_is_in_project(trusted):
            raise ValueError("HELPER_OUTSIDE_THE_TRUSTED_PROJECT")
        root = resolve_barrier_root(trusted, argv[2])
        held, release = validate_barrier_markers(root, argv[3])
        hold = validate_barrier_hold(argv[4] if len(argv) > 4 else 5.0)
    except ValueError as error:
        sys.stderr.write(str(error) + "\n")
        return 2
    try:
        # The area may be created; the barrier root itself is new and is
        # created exclusively, never reused.
        held.parent.parent.mkdir(parents=True, exist_ok=True)
        held.parent.mkdir()
    except FileExistsError:
        sys.stderr.write("BARRIER_ROOT_NOT_NEW\n")
        return 2
    except OSError as error:
        sys.stderr.write("BARRIER_ROOT_NOT_CREATED:%s\n" % type(error).__name__)
        return 2
    try:
        with held.open("x") as handle:
            handle.write("held\n")
    except OSError as error:
        sys.stderr.write("BARRIER_MARKER_NOT_EXCLUSIVE:%s\n" % type(error).__name__)
        return 2
    deadline = time.monotonic() + hold
    observed = False
    while time.monotonic() < deadline:
        if path_presence(release) == "present":
            observed = True
            break
        time.sleep(0.05)
    try:
        held.unlink()
    except OSError as error:
        sys.stderr.write("BARRIER_CLEANUP_FAILED:%s\n" % type(error).__name__)
        return 2
    if not observed:
        sys.stdout.write("BARRIER_HOLD_EXPIRED\n")
        return BARRIER_EXIT_TIMEOUT
    sys.stdout.write("BARRIER_RELEASED\n")
    return BARRIER_EXIT_RELEASED


def main(argv):
    if len(argv) < 2:
        sys.stderr.write(INVALID_MODE + "\n")
        return 2
    mode = argv[1]
    if mode == "pass":
        sys.stdout.write(PASS_ASSERTION + "\n")
        return 0
    if mode == "specified-fail":
        sys.stdout.write(EXPECTED_FAILURE_ASSERTION + "\n")
        sys.stderr.write(EXPECTED_FAILURE_ASSERTION + "\n")
        return 1
    if mode == "barrier":
        return run_barrier(argv)
    sys.stderr.write(INVALID_MODE + "\n")
    return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
