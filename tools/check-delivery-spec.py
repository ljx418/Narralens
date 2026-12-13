#!/usr/bin/env python3
"""PROC-0 delivery metadata admission checker.

Metadata admission only.  It never certifies business, runtime or review
acceptance, and it never turns a recorded exit code into a product verdict.

The only trust root is the external MAIN release path plus the SHA-256 that
MAIN expects for it.  A packet can never replace that root, and a packet can
never approve a historical stage release that the final MAIN release did not
approve.

Every artefact location is derived from the approved stage, its allocation and
the fixed naming of the artefact root before any content is read.  A location
that does not match is refused without reading it.

Exit codes: 0 = admitted for review, 2 = rejected.
"""

import argparse
import hashlib
import json
import os
import stat
import tempfile
from pathlib import Path

RELEASE_FORMAT = "narralens.proc0-release@3"
STATE_FORMAT = "narralens.proc0-state@2"

# The state contract of the one authority.  These tables are the frozen
# contract that both tools apply to a state: the runner refuses a state that
# does not match them and the checker refuses the same state before it reads
# any business evidence.  They are written down in both tools on purpose, so
# that the two validators can be compared field by field; no tool imports the
# other one and no shared module is introduced.
AUTHORITY_STATE_FIELDS = {
    "format": str,
    "sequence": int,
    "event_id": (str, type(None)),
    "generation": int,
    "bound_release_sha256": (str, type(None)),
    "bound_owner_task": (str, type(None)),
    "phase": str,
    "admission": str,
    "blocked_reason": (str, type(None)),
    "cancel_requested": bool,
    "pending_audit": bool,
    "pending_event": (dict, type(None)),
    "write_lease": (dict, type(None)),
    "slot": (dict, type(None)),
    "history": list,
    "committed_head": dict,
    "late_cancel_requests": list,
}
# The fields a slot must always carry.  An empty slot object is never a slot.
AUTHORITY_SLOT_FIELDS = (
    "run_id", "command_id", "capture_basename", "capture_directory",
    "owner_task", "generation", "release_sha256", "phase", "started_at",
    "publication", "terminal",
)
# The fields a write lease must always carry.
AUTHORITY_LEASE_FIELDS = (
    "owner_task", "nonce", "generation", "release_sha256", "release_id", "started_at",
)
# The publication states of a slot.
AUTHORITY_PUBLICATION_STATES = ("NONE", "PENDING", "COMMITTED", "BLOCKED")
# The phases of the authority and the phases of its slot.  The same sets are
# written down in the runner, so that the two validators are compared field
# by field in the report: a phase outside of them is not a phase of this
# contract.
AUTHORITY_STATE_PHASES = ("IDLE", "WRITING", "STARTING", "RUNNING", "TERMINAL", "UNKNOWN")
AUTHORITY_SLOT_PHASES = ("STARTING", "RUNNING", "TERMINAL", "UNKNOWN")
AUTHORITY_ADMISSIONS = ("READY", "BLOCKED")
# The events that really close a run.  The terminal anchor of a slot names
# one of them and nothing else: the anchor of a slot is the identity of the
# terminal event of that run.
TERMINAL_EVENT_ACTIONS = ("run-terminal", "run-no-child")
EVENT_FORMAT = "narralens.proc0-event@2"
SIDECAR_FORMAT = "narralens.proc0-run-sidecar@2"
BOOTSTRAP_SIDECAR_FORMAT = "narralens.proc0-bootstrap-observation@1"
CREDENTIAL_FORMAT = "narralens.proc0-failure-credential@2"
RECEIPT_FORMAT = "narralens.proc0-terminal-receipt@2"
PACKET_FORMAT = "narralens.delivery-packet@2"
CAPTURE_SUFFIXES = (".inputs.json", ".cmd.json", ".txt", ".exit", ".result.json", ".claim.json")
RECORDER_RUNNER_VERSION = 3
BOOTSTRAP_LAYERS = ("BOOTSTRAP", "L1_DIRECT")
TOOL_RUNTIME_LAYERS = ("TOOL_RUNTIME",)
PROJECT_ARTEFACT_DIRNAME = ("var", "process-admission")
AUTHORITY_DIRNAME = "authority"
JOURNAL_FILENAME = "journal.jsonl"
STATE_FILENAME = "state.json"
LOCK_FILENAME = "lock"
BOOTSTRAP_DIRNAME = "bootstrap"
# The one cleanup kind the fixed observer writes.  A bootstrap observation
# with another kind was not written by that observer.
BOOTSTRAP_CLEANUP_KIND = "MAIN_bootstrap_wait_and_owned_group_observation"
SIDECARS_DIRNAME = "sidecars"
CREDENTIALS_DIRNAME = "credentials"
RECEIPTS_DIRNAME = "receipts"
EXPECTED_PACKET_STATUS = {
    "BOOTSTRAP_CODE": "CODE_CANDIDATE_FOR_REVIEW",
    "TOOL_RUNTIME": "READY_FOR_REVIEW",
    "FINAL_METADATA": "READY_FOR_REVIEW",
}
OUTPUT_STATUS = {
    "BOOTSTRAP_CODE": "CODE_CANDIDATE_FOR_REVIEW",
    "TOOL_RUNTIME": "METADATA_READY_FOR_REVIEW",
    "FINAL_METADATA": "METADATA_READY_FOR_REVIEW",
}


# The platform facts of a constrained read are captured once, when this tool
# is imported: a test that replaces os.open later must not be able to make
# the platform look unsupported, and the platform really lacks the primitives
# must still be refused.
CONSTRAINED_READ_PLATFORM = {
    "O_NOFOLLOW": hasattr(os, "O_NOFOLLOW"),
    "O_DIRECTORY": hasattr(os, "O_DIRECTORY"),
    "dir_fd": os.open in os.supports_dir_fd,
}


def constrained_read_supported():
    """True when this platform can open a file under a constrained identity."""
    return bool(CONSTRAINED_READ_PLATFORM["O_NOFOLLOW"]
                and CONSTRAINED_READ_PLATFORM["O_DIRECTORY"]
                and CONSTRAINED_READ_PLATFORM["dir_fd"])


def read_descriptor_bytes(fd, path=None):
    """The bytes of one open descriptor, read in one loop.

    This is the only place where the content of a file enters this tool.  A
    test may hook it to observe the real content reads without changing the
    behaviour of the read: the hook is called once per file, so the number of
    buffer acquisitions is the number of parsed snapshots.
    """
    chunks = []
    while True:
        chunk = os.read(fd, 65536)
        if not chunk:
            break
        chunks.append(chunk)
    return b"".join(chunks)


class ConstrainedReadError(OSError):
    """A refused constrained read with its first failure and its cleanup facts.

    The error is an OSError, so that every caller that catches one keeps
    catching it, and it keeps the errno of the failure that stopped the read.
    The cleanup of the descriptors is a second fact of its own: it never
    replaces the first one and it is never lost.
    """

    def __init__(self, message, primary=None, cleanup=None, errno=None):
        super().__init__(message)
        self.primary = primary
        self.cleanup = cleanup
        self.errno = errno


def _failure_facts(error, phase):
    """The phase, the type and the errno of one failure."""
    return {
        "phase": phase,
        "type": type(error).__name__,
        "errno": getattr(error, "errno", None),
    }


def read_constrained_bytes(path, base=None, pin=False):
    """Read one file under a constrained identity, once, from one descriptor.

    Every level between the filesystem root and the file is opened as a
    directory without following a link and its identity is checked, and the
    file itself is opened without following a link and is checked to be a
    regular file.  The bytes come from that one descriptor, so the buffer
    that is hashed is the buffer that is parsed.

    A derived file of this project must live under its project root: the
    containment is checked on the lexical path.  An explicit absolute pin of
    the release is not a derived file: it is read with the same no-follow
    discipline on the file itself, but it is not required to live under the
    project.

    The platform must provide the primitives: without them the read is
    refused instead of falling back to an unchecked path read.  Every
    descriptor that was opened is closed exactly once and a close error is
    kept and refuses the read.
    """
    path = Path(path)
    if not constrained_read_supported():
        raise OSError("the platform has no constrained read")
    absolute = path if path.is_absolute() else Path.cwd() / path
    # The path is normalised on the lexical level before anything is opened: a
    # path may not escape its own root, and it is never resolved through a
    # link that it does not name itself.
    parts = []
    for part in (absolute.parts[1:] if absolute.anchor else absolute.parts):
        if part in ("", "."):
            continue
        if part == "..":
            raise OSError("the path escapes its own root: %s" % absolute)
        parts.append(part)
    if base is not None and not pin:
        # The base is a lexical containment check of a derived file: the walk
        # itself always starts at the filesystem root and covers every real
        # ancestor of the target, so the two are never mixed.
        base = Path(base)
        try:
            absolute.relative_to(base)
        except ValueError:
            raise OSError("the derived path is outside its project: %s" % absolute)
    if not parts:
        raise OSError("the path names no file: %s" % absolute)
    opened = []
    file_fd = None
    close_error = None
    raw = b""
    identity = None
    main_error = None
    try:
        directory = os.open(absolute.anchor or "/", os.O_RDONLY | os.O_DIRECTORY)
        opened.append(directory)
        for part in parts[:-1]:
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW,
                            dir_fd=directory)
            # The descriptor is registered before it is inspected: an
            # inspection that fails must not leave it open.
            opened.append(child)
            info = os.fstat(child)
            if not stat.S_ISDIR(info.st_mode):
                raise OSError("the level is not a directory: %s" % part)
            directory = child
        file_fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW, dir_fd=directory)
        info = os.fstat(file_fd)
        if not stat.S_ISREG(info.st_mode):
            raise OSError("the target is not a regular file: %s" % absolute)
        identity = (info.st_dev, info.st_ino)
        raw = read_descriptor_bytes(file_fd, absolute)
    except OSError as error:
        main_error = error
    finally:
        if file_fd is not None:
            try:
                os.close(file_fd)
            except OSError as error:
                close_error = error
        for descriptor in reversed(opened):
            try:
                os.close(descriptor)
            except OSError as error:
                # Every descriptor is attempted exactly once.  A descriptor
                # whose close failed has an unknown identity afterwards and is
                # never closed a second time.
                if close_error is None:
                    close_error = error
    if main_error is not None:
        if close_error is not None:
            # The cleanup of the descriptors is a fact of its own: it is kept
            # beside the primary failure and never replaces it.
            raise ConstrainedReadError(
                "%s; and the descriptor could not be closed: %s" % (main_error, close_error),
                primary=_failure_facts(main_error, "read"),
                cleanup=_failure_facts(close_error, "close"),
                errno=getattr(main_error, "errno", None))
        raise ConstrainedReadError(str(main_error),
                                   primary=_failure_facts(main_error, "read"),
                                   errno=getattr(main_error, "errno", None))
    if close_error is not None:
        # A read whose descriptors could not all be closed is not a trusted
        # read: no buffer of it is returned.
        raise ConstrainedReadError("the descriptor could not be closed: %s" % close_error,
                                   cleanup=_failure_facts(close_error, "close"),
                                   errno=getattr(close_error, "errno", None))
    return raw, identity


def digest(path, base=None, pin=False):
    """The digest of one file that was read under a constrained identity."""
    raw, _identity = read_constrained_bytes(path, base=base, pin=pin)
    return hashlib.sha256(raw).hexdigest()


def unreadable_reason(error):
    """The reason why a constrained read was refused, with its facts.

    A read that the platform or the filesystem refuses is a refusal of that
    file, not a failure of the check: the reason is named so that the
    problem says what could not be read and why.  The first failure and the
    failure of the cleanup of the descriptors are two facts and both of them
    are named here.
    """
    primary = getattr(error, "primary", None)
    cleanup = getattr(error, "cleanup", None)
    parts = []
    if isinstance(primary, dict):
        parts.append("%s %s errno %s" % (primary.get("phase"), primary.get("type"),
                                           primary.get("errno")))
    else:
        code = getattr(error, "errno", None)
        if code is None:
            parts.append(type(error).__name__)
        else:
            parts.append("%s errno %s" % (type(error).__name__, code))
    if isinstance(cleanup, dict):
        parts.append("cleanup %s %s errno %s" % (cleanup.get("phase"),
                                                  cleanup.get("type"),
                                                  cleanup.get("errno")))
    return ", ".join(parts)


def load_json(path, what, problems, base=None, pin=False):
    """One JSON document that was read under a constrained identity."""
    try:
        raw, _identity = read_constrained_bytes(path, base=base, pin=pin)
    except OSError as error:
        problems.append("%s unreadable: %s" % (what, unreadable_reason(error)))
        return None
    try:
        return json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        problems.append("%s unreadable: %s" % (what, type(error).__name__))
        return None


def load_json_and_digest(path, what, problems, base=None, pin=False):
    """The content and the digest of one file, read exactly once.

    The very same bytes are parsed and digested: a file that changes between
    the two reads can never be reported as one and the same file.
    """
    try:
        raw, _identity = read_constrained_bytes(path, base=base, pin=pin)
    except OSError as error:
        problems.append("%s unreadable: %s" % (what, unreadable_reason(error)))
        return None, None
    value = hashlib.sha256(raw).hexdigest()
    try:
        document = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        problems.append("%s is not readable JSON" % what)
        return None, value
    return document, value


def resolve(root, declared):
    """Resolve a declared path; relative paths are bound to the project root."""
    if not isinstance(declared, str) or declared == "":
        return None
    candidate = Path(declared)
    if not candidate.is_absolute():
        candidate = Path(root) / candidate
    return candidate


def canonical_within(base, candidate):
    """True when candidate really stays inside base (a symlink escape fails).

    A path that the platform cannot resolve is not a path that stays
    inside: the failure of the resolution is a refusal and never an
    exception that escapes the entry that asked for it.
    """
    try:
        base_real = Path(base).resolve()
        candidate_real = Path(candidate).resolve()
    except (OSError, ValueError):
        return False
    try:
        candidate_real.relative_to(base_real)
    except ValueError:
        return False
    return True


def anchored_under(base, candidate):
    """True when candidate really stays under base and no level of it is a link.

    The containment is decided on the lexical path and every level between
    the base and the candidate is inspected with lstat: a link anywhere in
    that chain would move the artefact out of the project.  A level that does
    not exist yet is not a link: nothing below it can be one either.
    """
    try:
        base_abs = os.path.abspath(str(base))
        candidate_abs = os.path.abspath(str(candidate))
    except (OSError, ValueError):
        return False
    if not (candidate_abs == base_abs or candidate_abs.startswith(base_abs + os.sep)):
        return False
    relative = os.path.relpath(candidate_abs, base_abs)
    current = os.path.realpath(base_abs)
    for part in relative.split(os.sep):
        if part in ("", "."):
            continue
        current = os.path.join(current, part)
        try:
            info = os.lstat(current)
        except FileNotFoundError:
            return True
        except (OSError, ValueError):
            # A level that the platform cannot observe is a refusal and not
            # an absence: the containment is not proved.
            return False
        if stat.S_ISLNK(info.st_mode):
            return False
    return True


def same_path(root, left, right):
    """True when both paths are really the same path.

    A path that the platform cannot resolve is not the same path as any
    other one: the failure of the resolution is a refusal and never an
    exception that escapes the entry that asked for it.  This is the
    fallback of the declaration gates and never their replacement.
    """
    if not isinstance(left, str) or not isinstance(right, str):
        return False
    left_path = resolve(root, left)
    right_path = resolve(root, right)
    if left_path is None or right_path is None:
        return False
    try:
        return left_path.resolve() == right_path.resolve()
    except (OSError, ValueError):
        return False


def is_safe_basename(name):
    """Non empty ASCII [A-Za-z0-9_-], the only shape a run or capture id may take."""
    if not isinstance(name, str) or name == "":
        return False
    if not all(ord(ch) < 128 for ch in name):
        return False
    return all(ch.isalnum() or ch in "-_" for ch in name)


def project_artefact_root(project_root):
    return Path(project_root).joinpath(*PROJECT_ARTEFACT_DIRNAME)


def authority_root(project_root):
    """The one admission authority of a project; a ticket never moves it."""
    return project_artefact_root(project_root) / AUTHORITY_DIRNAME


def derive_journal_path(project_root):
    return authority_root(project_root) / JOURNAL_FILENAME


def stage_artefact_root(stage):
    return Path(stage["state_root"])


def derive_capture_paths(project_root, stage, allocation):
    """The only location of the original capture pieces."""
    recorder = (Path(project_root) / stage["recorder"]["path"]).resolve().parent
    return recorder, recorder / allocation["basename"]


def derive_sidecar_path(stage, run_id):
    """The only location of the run sidecar of this stage."""
    root = stage_artefact_root(stage)
    if stage.get("phase") == "BOOTSTRAP_CODE":
        return root / BOOTSTRAP_DIRNAME / (run_id + ".json")
    return root / SIDECARS_DIRNAME / (run_id + ".json")


def derive_credential_path(stage, run_id):
    return stage_artefact_root(stage) / CREDENTIALS_DIRNAME / (run_id + ".json")


def derive_receipt_path(stage, run_id):
    return stage_artefact_root(stage) / RECEIPTS_DIRNAME / (run_id + ".json")


def path_presence_detail(path):
    """The occupancy of a path and the diagnosis of an unobservable one.

    The occupancy keeps the three states of the contract (absent, present
    and unknown) and the diagnosis of an unknown occupancy keeps the facts
    of the syscall that failed: its phase, its type and its errno.  The
    lstat happens once: a second attempt would cover the first failure.
    """
    try:
        os.lstat(str(path))
    except FileNotFoundError:
        return "absent", None
    except OSError as error:
        return "unknown", {"phase": "occupancy", "type": type(error).__name__,
                           "errno": getattr(error, "errno", None)}
    return "present", None


def occupancy_reason(detail):
    """The facts of an occupancy that could not be observed."""
    if not isinstance(detail, dict):
        return "the reason is unknown"
    return "%s %s errno %s" % (detail.get("phase"), detail.get("type"),
                                detail.get("errno"))


def path_presence(path):
    """absent, present or unresolved.  A dangling link is never absent."""
    return path_presence_detail(path)[0]


def read_json_with_digest(path, what, problems, base=None, pin=False):
    """Read a file once under a constrained identity and return its digest."""
    try:
        blob, _identity = read_constrained_bytes(path, base=base, pin=pin)
    except OSError as error:
        problems.append("%s is unreadable: %s" % (what, error))
        return None, None
    return load_json_bytes(blob, what, problems), hashlib.sha256(blob).hexdigest()


def load_json_bytes(blob, what, problems):
    """Parse bytes that were already read and verified."""
    try:
        return json.loads(blob.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as error:
        problems.append("%s is not parsable: %s" % (what, error))
        return None


def actual_capture_digests(capture_base):
    """The real digest of every original capture piece (None when absent)."""
    digests = {}
    for suffix in CAPTURE_SUFFIXES:
        path = Path(str(capture_base) + suffix)
        digests[suffix] = digest(path) if path.is_file() else None
    return digests


def observed_rows(root, rows, label, problems):
    """The real digests of a pinned set right now, and the problems of that read.

    A file that cannot be read under the constrained identity has no digest:
    that is a refusal of its own and never a value that a declaration may
    match.  The file is reported as a problem and it is left out of the rows
    that were really observed, so that the comparison with a declaration can
    never be satisfied by an absence.  The read is never retried through
    another path and it never raises out of the check.
    """
    root = Path(root)
    observed = []
    for row in rows or []:
        path = Path(row["path"])
        if not path.is_absolute():
            path = root / path
        if not path.is_file():
            problems.append("%s is missing on disk: %s" % (label, row["path"]))
            continue
        try:
            value = digest(path)
        except OSError as error:
            problems.append("%s cannot be read: %s: %s"
                            % (label, row["path"], unreadable_reason(error)))
            continue
        observed.append({
            "path": row["path"],
            "sha256": value,
        })
    return observed


def verify_inventory(root, rows, label, problems):
    """Every pinned path must exist with the pinned digest."""
    root = Path(root)
    for row in rows or []:
        if not isinstance(row, dict) or not isinstance(row.get("path"), str):
            problems.append("%s row is not a {path, sha256} object" % label)
            continue
        path = Path(row["path"])
        if not path.is_absolute():
            path = root / path
        if not path.is_file():
            problems.append("%s missing on disk: %s" % (label, row["path"]))
            continue
        try:
            observed = digest(path)
        except OSError as error:
            # The pinned file exists but cannot be read under the constrained
            # identity of this project: that is a refusal of this row, named
            # as such, and never a mismatch of its digest.
            problems.append("%s cannot be read: %s: %s"
                            % (label, row["path"], unreadable_reason(error)))
            continue
        if observed != row.get("sha256"):
            problems.append("%s digest mismatch: %s" % (label, row["path"]))


def approved_stage_entry(release, release_path, release_sha, alias):
    """Resolve the approved stage release of the trusted root release."""
    if alias == "SELF":
        return {
            "path": str(release_path),
            "sha256": release_sha,
            "phase": release.get("phase"),
            "recorded_source": release.get("recorded_source"),
            "protected_inputs": release.get("protected_inputs"),
        }
    approved = (release.get("approved_stage_releases") or {}).get(alias)
    if not isinstance(approved, dict):
        return None
    return approved


def read_journal_events(project_root):
    """The committed events of the one authority journal and the problems of it.

    A line that cannot be read is a problem of the history and never a
    skipped line: a skipped line would hide a broken prefix behind a
    continuous one.
    """
    path = derive_journal_path(project_root)
    events = []
    problems = []
    if not anchored_under(project_root, authority_root(project_root)):
        # The authority of this project is not anchored in this project: a
        # linked authority would be the authority of another project.
        return events, ["the authority escapes the project"]
    if not canonical_within(authority_root(project_root), path):
        return events, ["the journal escapes the authority"]
    if path.is_symlink():
        # The entry is a link: the history behind it is never read.
        return events, ["the journal entry is a link"]
    if not path.exists():
        return events, problems
    try:
        raw, _identity = read_constrained_bytes(path, base=project_root)
    except OSError as error:
        return events, ["the journal cannot be read: %s" % unreadable_reason(error)]
    try:
        lines = raw.decode("utf-8").splitlines()
    except UnicodeDecodeError as error:
        # The buffer of the journal is not text: the history cannot be read
        # and it is a strict failure of the history, never an exception that
        # truncates the report of the chain.
        return events, ["the journal cannot be decoded: %s" % type(error).__name__]
    for number, line in enumerate(lines, start=1):
        line = line.strip()
        if not line:
            continue
        try:
            record = json.loads(line)
        except ValueError:
            problems.append("journal line %d is not readable JSON" % number)
            continue
        if not isinstance(record, dict):
            problems.append("journal line %d is not a journal object" % number)
            continue
        events.append(record)
    return events, problems


def read_authority_state(project_root):
    """The authority state of this project and the digest of the same bytes.

    A state that is a link out of the authority is never read, and the
    digest always belongs to the bytes that were parsed.
    """
    authority = authority_root(project_root)
    path = authority / STATE_FILENAME
    if not anchored_under(project_root, authority):
        # The authority of this project is not anchored in this project: the
        # state behind a linked authority is never read.
        return {"__unanchored__": True}, None
    if not canonical_within(authority, path):
        # A state that is a link out of the authority is never read.
        return {"__unresolved__": True}, None
    if path.is_symlink():
        # The entry is a link: its own identity is not established and the
        # content behind it is never read.
        return {"__unresolved__": True}, None
    try:
        os.lstat(str(path))
    except FileNotFoundError:
        return None, None
    except OSError:
        return {"__unresolved__": True}, None
    try:
        raw, _identity = read_constrained_bytes(path, base=project_root)
    except OSError as error:
        # The state could not be read: the facts of that failure are kept and
        # they are not flattened into a missing state.
        return {"__unresolved__": True, "unreadable": unreadable_reason(error)}, None
    value = hashlib.sha256(raw).hexdigest()
    try:
        state = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return {"__unresolved__": True}, value
    if not isinstance(state, dict):
        return {"__unresolved__": True}, value
    return state, value


def _is_strict_int(value):
    """A strict integer.  A boolean is never an integer here."""
    return isinstance(value, int) and not isinstance(value, bool)


def _is_digest(value):
    """A SHA-256 digest: a lower case hex string of exactly 64 characters."""
    return (isinstance(value, str) and len(value) == 64
            and all(character in "0123456789abcdef" for character in value))


def check_strict_integers(document, fields, label, problems):
    """The integer facts of one document are strict integers.

    The type of the fact is checked before the fact is compared with
    anything: a boolean is never the integer zero and it is refused where it
    is found, not where it would have been compared.
    """
    if not isinstance(document, dict):
        return
    for field in fields:
        if field not in document:
            continue
        if not _is_strict_int(document[field]):
            problems.append("%s: the %s is not an integer" % (label, field))


# The integer facts of the layers that the runtime phase carries.  The
# bootstrap observation has no exits of its own and is not touched by them.
RUNTIME_SIDECAR_INTS = ("inner_exit", "recorder_wait_returncode", "generation")
RUNTIME_CREDENTIAL_INTS = ("inner_exit", "recorder_wait_returncode", "generation")
RUNTIME_RECEIPT_INTS = ("inner_exit", "recorder_wait_returncode", "sequence", "generation")
TERMINAL_DETAIL_INTS = ("inner_exit", "outer", "generation")
ADMISSION_DETAIL_INTS = ("generation", "terminal_sequence")
# The sentinel of a fact that was not provided at all.  It is not a null: a
# null is a value of the slot and it is compared like any other value, while
# this sentinel means that the caller asked for no comparison.  A missing or
# a null fact is never read as "there is nothing to compare".  The same
# sentinel is written down in the runner.
NO_EXPECTED_FACT = object()
# The complete identity of one run: the facts that the release, the slot,
# the terminal, the receipt and the admission all carry.  The phase of the
# run is the phase of the release and never the phase of the state: the
# state has a lifecycle phase of its own ("TERMINAL", "UNKNOWN", ...) and
# the two are never the same field.  The same set is written down in the
# runner, so that the two validators are compared field by field.
RUN_IDENTITY_FIELDS = (
    "release_sha256", "owner_task", "generation", "phase",
    "run_id", "command_id", "capture_basename",
)
# The identity that the slot of the authority carries: it holds no phase
# of the run, and the phase of the state is a different fact.
SLOT_IDENTITY_FIELDS = (
    "release_sha256", "owner_task", "generation",
    "run_id", "command_id", "capture_basename",
)
# The resources that the producer really reports for a run that never
# qualified: a settled resource, a group that still holds members and a
# resource that could not be observed are three different facts.
UNQUALIFIED_RESOURCES = ("CLEAN", "DIRTY", "UNKNOWN")
# The resources that never settled: a run whose resource is one of them
# keeps the responsibility of that resource with its owner, and a run
# whose resource settled (CLEAN or NO_CHILD) does not.  The same set is
# written down in the checker, so that the two validators are compared
# field by field.
UNSETTLED_RESOURCES = ("DIRTY", "UNKNOWN")
# The phase of a **run** is the phase of the release it was booked on,
# and the formal runner only ever produces TOOL_RUNTIME: the bootstrap
# observation is another artefact with a format of its own and it never
# mixes with this one, and the phase of the **slot** is the lifecycle
# phase of the state.  The three are never the same field.  The same set
# is written down in the runner, so that the two validators are
# compared field by field.
RUN_IDENTITY_PHASES = ("TOOL_RUNTIME",)
# The required shape of the detail of every action.  The producer always
# writes these keys, so a record that does not carry one of them is a
# broken history and never a detail with a default.  A run that never had
# a child has a detail of its own shape and is not asked for the exit and
# the wait of a run that had one.
TERMINAL_DETAIL_REQUIRED = (
    "run_id", "command_id", "capture_basename", "release_sha256", "owner_task",
    "generation", "phase", "inner_exit", "outer", "metadata_ok",
    "resource_status", "capture_digests", "sidecar", "sidecar_sha256",
    "credential", "credential_sha256",
)
NO_CHILD_DETAIL_REQUIRED = ("run_id",)
ADMISSION_DETAIL_REQUIRED = (
    "run_id", "command_id", "capture_basename", "release_sha256", "owner_task",
    "generation", "phase", "terminal_event_id", "terminal_sequence",
    "terminal_anchor", "receipt", "receipt_sha256",
)


def lease_present(state):
    """True when the state carries a write lease of any shape."""
    return state.get("write_lease") is not None


def check_state_fields(state, problems):
    """The required fields of the state and their types.

    A field that is missing is a shape that does not match the contract and
    it is never read as a default value.
    """
    prefix = "REJECTED_UNSTABLE_AUTHORITY: "
    for field in sorted(AUTHORITY_STATE_FIELDS):
        if field not in state:
            problems.append(prefix + "the authority state lacks " + field)
            continue
        kind = AUTHORITY_STATE_FIELDS[field]
        value = state[field]
        if kind is int:
            if not _is_strict_int(value):
                problems.append(prefix + "the authority field %s is not an integer" % field)
        elif not isinstance(value, kind):
            problems.append(prefix + "the authority field %s has the wrong type" % field)
    # The phase and the admission of the authority are enumerations of the
    # contract and not only a string: a state of another phase is not a
    # state of this contract and it is never read as one.
    if state.get("phase") not in AUTHORITY_STATE_PHASES:
        problems.append(prefix + "the authority phase is not a known phase")
    if state.get("admission") not in AUTHORITY_ADMISSIONS:
        problems.append(prefix + "the authority admission is not a known admission")


def check_authority_relations(state, problems):
    """The state of the authority must agree with the authority itself.

    This is the contract that the runner applies to the state it writes: the
    required fields and their types, the phase, the slot, the lease, the
    pending audit and the committed head are one matrix.  A state that does
    not match it is refused here, before any business evidence is read.

    The tables of the module are the frozen contract that both tools use.
    They are written down twice on purpose: no tool imports the other one,
    and the two validators are compared field by field in the report.
    """
    if not isinstance(state, dict):
        return
    prefix = "REJECTED_UNSTABLE_AUTHORITY: "
    # The committed state and the committed head are one fact.
    head = state.get("committed_head")
    if not isinstance(head, dict):
        problems.append(prefix + "the committed head is not an object")
    else:
        sequence = head.get("sequence")
        if not _is_strict_int(sequence) or sequence < 0:
            problems.append(prefix
                            + "the committed head sequence is not a non-negative integer")
        event_id = head.get("event_id")
        if event_id is not None and not (isinstance(event_id, str) and event_id):
            problems.append(prefix + "the committed head event id is not a string")
        if _is_strict_int(sequence) and sequence == 0 and event_id is not None:
            problems.append(prefix + "an empty committed head must not name an event")
        if _is_strict_int(sequence) and sequence > 0 and event_id is None:
            problems.append(prefix + "a committed head must name its event")
        state_sequence = state.get("sequence")
        if not _is_strict_int(state_sequence):
            problems.append(prefix + "the authority sequence is not an integer")
        elif state_sequence != sequence:
            problems.append(prefix
                            + "the committed state does not agree with the committed head")
        if state.get("event_id") != event_id:
            problems.append(prefix
                            + "the committed state does not agree with the committed head")
    admission = state.get("admission")
    phase = state.get("phase")
    pending = state.get("pending_audit")
    pending_event = state.get("pending_event")
    if pending is True:
        if admission != "BLOCKED":
            problems.append(prefix + "a pending audit must be blocked")
        if not isinstance(pending_event, dict) or not pending_event.get("action"):
            problems.append(prefix + "a pending audit needs a complete pending event")
        elif not _is_strict_int(pending_event.get("sequence")):
            problems.append(prefix + "the pending event needs a sequence")
        else:
            if pending_event.get("sequence") != state.get("sequence"):
                problems.append(prefix + "the pending event must be the event of this state")
            if pending_event.get("event_id") != state.get("event_id"):
                problems.append(prefix + "the pending event must name the event of this state")
    else:
        if pending_event is not None:
            problems.append(prefix
                            + "a state without a pending audit must not keep a pending event")
    # The shape of the slot is the premise of every later access to it.
    slot = state.get("slot")
    slot_object = slot if isinstance(slot, dict) else None
    if slot is not None:
        if slot_object is None or not slot:
            problems.append(prefix + "the slot is not a non-empty object")
        else:
            for field in AUTHORITY_SLOT_FIELDS:
                if field not in slot:
                    problems.append(prefix + "the slot lacks " + field)
            publication = slot.get("publication")
            if not isinstance(publication, str):
                # The publication of the slot is one of the four states of
                # the contract: a value of another type is not a state and
                # it is never read as one.
                problems.append(prefix + "the publication of the slot is not a string")
            elif publication not in AUTHORITY_PUBLICATION_STATES:
                problems.append(prefix + "the slot has an unknown publication state")
            terminal = slot.get("terminal")
            if terminal is not None:
                if not isinstance(terminal, dict):
                    problems.append(prefix + "the slot terminal anchor is not an object")
                elif not (isinstance(terminal.get("event_id"), str)
                          and terminal.get("event_id")
                          and _is_strict_int(terminal.get("sequence"))):
                    problems.append(prefix + "the slot terminal anchor is incomplete")
            slot_phase = slot.get("phase")
            if not isinstance(slot_phase, str) or slot_phase not in AUTHORITY_SLOT_PHASES:
                # The phase of a slot is one of the four phases of the
                # contract: a slot of another phase is not a slot of this
                # contract and it is never read as one.
                problems.append(prefix + "the slot has an unknown phase")
            if slot_phase in ("STARTING", "RUNNING", "UNKNOWN"):
                if phase != slot_phase:
                    problems.append(prefix + "the authority phase must follow the live slot")
                if lease_present(state):
                    problems.append(prefix + "a live slot cannot carry a write lease")
                if state.get("bound_release_sha256") is None:
                    problems.append(prefix + "a live slot cannot exist without a binding")
                else:
                    if slot.get("release_sha256") != state.get("bound_release_sha256"):
                        problems.append(prefix
                                        + "the live slot does not belong to the bound release")
                    if slot.get("owner_task") != state.get("bound_owner_task"):
                        problems.append(prefix
                                        + "the live slot does not belong to the bound owner")
                    if not same_fact(slot.get("generation"),
                                       state.get("generation")):
                        problems.append(prefix
                                        + "the live slot does not belong to the bound generation")
            if publication in ("PENDING", "COMMITTED"):
                # An open or committed publication belongs to a run that
                # really closed: its slot is terminal, its metadata is
                # certified and its resource is clean.  A historical
                # publication NONE is not asked for that eligibility, and a
                # run that never had a child only walks the NONE path.
                if slot_phase != "TERMINAL":
                    problems.append(prefix
                                    + "an open or committed publication needs a terminal slot")
                if slot.get("metadata_ok") is not True:
                    problems.append(prefix
                                    + "an open or committed publication needs a certified metadata")
                if slot.get("resource_status") != "CLEAN":
                    problems.append(prefix
                                    + "an open or committed publication needs a clean resource")
            if slot_phase == "UNKNOWN" and not slot.get("owner_task"):
                problems.append(prefix + "an unknown slot must name its owner")
            if "recorder_epoch_verified" in slot \
                    and not isinstance(slot.get("recorder_epoch_verified"), bool):
                problems.append(prefix + "the slot epoch verification is not a boolean")
            for field in ("recorder_pid", "recorder_start_ticks", "recorder_ppid",
                          "recorder_pgid", "recorder_sid"):
                value = slot.get(field)
                if value is not None and not _is_strict_int(value):
                    problems.append(prefix
                                    + "the slot epoch field %s is not an integer" % field)
            if publication in ("PENDING", "COMMITTED") and not (
                    isinstance(terminal, dict) and terminal.get("event_id")):
                problems.append(prefix
                                + "an open or committed publication needs its terminal anchor")
            if slot_phase == "TERMINAL" and not (
                    isinstance(terminal, dict) and terminal.get("event_id")):
                # A run that really closed holds the anchor that the
                # producer committed for it: the terminal event of a run
                # that had a child or the no child event of a run that
                # never had one.  A slot of a run that is still in flight
                # (STARTING, RUNNING) has no anchor yet and that is legal:
                # the responsibility of that run is not settled and it
                # stays with its owner.  A slot whose resource never settled
                # (UNKNOWN) keeps the responsibility of that resource and
                # every entry of the authority is closed by it.
                problems.append(prefix + "a terminal slot needs the anchor of its terminal")
            if slot_phase == "TERMINAL" \
                    and slot.get("resource_status") not in ("CLEAN", "NO_CHILD"):
                problems.append(prefix + "a terminal slot must be settled")
            if phase in ("STARTING", "RUNNING", "UNKNOWN") and slot_phase != phase:
                problems.append(prefix
                                + "the live authority phase must have the same live slot")
    elif phase in ("STARTING", "RUNNING", "UNKNOWN"):
        problems.append(prefix + "an active phase needs a slot")
    # The write lease is a permission of one binding.
    lease = state.get("write_lease")
    if lease is not None:
        if not isinstance(lease, dict) or not lease:
            problems.append(prefix + "the write lease is not a complete object")
        else:
            for field in AUTHORITY_LEASE_FIELDS:
                if field not in lease:
                    problems.append(prefix + "the write lease lacks " + field)
            for field in ("owner_task", "nonce", "release_sha256", "release_id"):
                if not (isinstance(lease.get(field), str) and lease.get(field)):
                    problems.append(prefix + "the write lease needs a " + field)
            if not _is_strict_int(lease.get("generation")):
                problems.append(prefix + "the write lease needs a generation")
            bound = state.get("bound_release_sha256")
            if bound is not None and lease.get("release_sha256") != bound:
                problems.append(prefix
                                + "the write lease does not belong to the bound release")
            bound_owner = state.get("bound_owner_task")
            if bound_owner is not None and lease.get("owner_task") != bound_owner:
                problems.append(prefix
                                + "the write lease does not belong to the bound owner")
            if not same_fact(lease.get("generation"), state.get("generation")):
                problems.append(prefix
                                + "the write lease does not belong to the bound generation")
    if phase == "WRITING":
        # The writing phase is held by a lease: a writing authority without a
        # complete lease is not a writing authority, whatever the historical
        # slot of the state says.
        if not isinstance(lease, dict) or not lease:
            problems.append(prefix + "the writing phase needs a complete write lease")
        elif slot_object is not None \
                and slot_object.get("phase") in ("STARTING", "RUNNING", "UNKNOWN"):
            problems.append(prefix + "the writing phase cannot run beside a live slot")
    if admission == "READY":
        if lease is not None:
            problems.append(prefix + "a ready state cannot hold a write lease")
        if slot_object is not None:
            if slot_object.get("phase") in ("STARTING", "RUNNING", "UNKNOWN"):
                problems.append(prefix + "a ready state cannot hold a live slot")
            if slot_object.get("publication") in ("PENDING", "BLOCKED"):
                problems.append(prefix + "a ready state cannot hold an unfinished publication")


def expected_outer_for_inner(inner_exit):
    """POSIX encoding of a normally completed recorder that exits with inner & 255."""
    return inner_exit & 255


def run_identity_problems(expected, detail, label, fields=RUN_IDENTITY_FIELDS):
    """The complete identity of one run against the identity that was expected.

    The identity is one fact with seven fields: the release that the run
    was booked on, the owner that holds it, the generation and the phase
    of that release, and the run, the command and the capture of that run.
    The expectation comes from the release, from the slot or from the
    receipt of the run and never from the record that is examined.
    """
    problems = []
    if not isinstance(detail, dict):
        return ["%s carries no detail" % label]
    for field in fields:
        if field not in detail:
            problems.append("the %s of %s is missing" % (field, label))
            continue
        if not isinstance(expected, dict) or field not in expected:
            problems.append("the %s of %s is not known" % (field, label))
            continue
        # The identity is a comparison of facts: a boolean is not the
        # integer one and a float is not the integer one, and a run that
        # carries another type of its own generation is another run.
        if not same_fact(detail.get(field), expected.get(field)):
            problems.append("the %s of %s does not match the run" % (field, label))
    return problems


def unqualified_terminal_problems(detail):
    """The terminal of a run that never qualified must report itself honestly.

    A run that never qualified may carry an exit that was never observed
    and a wait that failed: those are saved unknowns and not missing
    facts.  The shape of such a terminal is exact: the metadata is false,
    the resource is one of the states that the producer really reports,
    the exit and the wait are known integers or nulls, and a failed wait
    comes with an unsettled resource.  A terminal that claims a certified
    metadata with an unknown exit or an unknown wait, that reports a
    failed wait with a settled resource, or that reports an exit or a wait
    of another type, is an inconsistent report and it is refused.
    """
    problems = []
    if detail.get("metadata_ok") is not False:
        problems.append("the terminal that never qualified claims a certified metadata")
    resource = detail.get("resource_status")
    if resource not in UNQUALIFIED_RESOURCES:
        problems.append("the terminal that never qualified reports an unknown resource")
    outer = detail.get("outer")
    if outer is None:
        if resource != "UNKNOWN":
            problems.append("the terminal that never qualified reports a failed wait "
                            "with a settled resource")
    elif not _is_strict_int(outer):
        problems.append("the terminal that never qualified carries a wait of another type")
    inner = detail.get("inner_exit")
    if inner is not None and not _is_strict_int(inner):
        problems.append("the terminal that never qualified carries an exit of another type")
    return problems


def late_cancel_reference_problems(record, prefix):
    """The late cancellation of a run must name a terminal that really exists.

    A late cancellation is a fact of its own: it names the terminal of the
    run that it belongs to.  The name is proved on the committed prefix
    that this event appends to: the run must be a real run, the event id
    must name a real event, the sequence must be a strict integer inside
    that prefix, and the event that it names must be a terminal of
    **that** run that was really committed **before** this cancellation.

    The proof needs no receipt and no other artefact: it is a relation
    between two records of one committed history, and it is proved where
    every reader of that history reads it, not only in the window that
    precedes a publication.
    """
    problems = []
    detail = record.get("detail")
    detail = detail if isinstance(detail, dict) else {}
    if "run_id" not in detail:
        problems.append("the run of a late cancellation is missing")
    elif not is_safe_basename(detail.get("run_id")):
        problems.append("the run of a late cancellation is not a valid run")
    if "terminal_event_id" not in detail:
        problems.append("the terminal event of a late cancellation is missing")
    elif not (isinstance(detail.get("terminal_event_id"), str)
              and detail.get("terminal_event_id")):
        problems.append("the late cancellation names no terminal event")
    if "terminal_sequence" not in detail:
        problems.append("the terminal sequence of a late cancellation is missing")
    elif not _is_strict_int(detail.get("terminal_sequence")):
        problems.append("the terminal sequence of a late cancellation is not an integer")
    if problems:
        return problems
    run_id = detail.get("run_id")
    event_id = detail.get("terminal_event_id")
    sequence = detail.get("terminal_sequence")
    if sequence < 1 or sequence > len(prefix):
        problems.append("the terminal sequence of a late cancellation is not committed")
        return problems
    terminal = prefix[sequence - 1]
    if terminal.get("event_id") != event_id:
        problems.append("the late cancellation names another terminal event")
        return problems
    if terminal.get("action") not in TERMINAL_EVENT_ACTIONS:
        problems.append("the late cancellation names an event that is not a terminal")
        return problems
    terminal_detail = terminal.get("detail")
    if not isinstance(terminal_detail, dict) \
            or terminal_detail.get("run_id") != run_id:
        problems.append("the late cancellation names a terminal of another run")
    return problems




# The three outcomes of the reservation of a slot.  They are three
# different obligations and never one fact: a slot whose reservation is
# proved is the slot of that reservation, a slot whose reservation does
# not agree with it is a broken relation and a slot whose run was never
# reserved cannot prove the source of its responsibility at all.
RESERVATION_PROVED = "proved"
RESERVATION_MISMATCHED = "mismatched"
RESERVATION_ABSENT = "absent"


def the_reservation_verdict_of(slot, records):
    """The reservation of the run that a slot holds, and the verdict on it.

    A run is reserved by a run-starting event that names its run, its
    command and its capture.  The reservation of the **current** run of a
    slot is the **last** run-starting event of that run id: the run id of
    a ticket may be reused by a later generation, and only the last
    reservation of that run id says which run the slot really holds.

    The three outcomes are kept apart, because they are three different
    obligations:

    - ``proved``: that reservation carries the command and the capture of
      the slot, so the slot is the slot of that reservation;
    - ``mismatched``: that reservation exists and carries another command
      or another capture, so the slot is not the slot of it;
    - ``absent``: the history holds no run-starting of that run id at
      all, so the source of the responsibility of the slot cannot be
      proved.

    The identity of the reservation is never taken from the terminal and
    never from another prefix: it is proved on the prefix that the caller
    already proved, and the caller never falls back to an older match
    that would hide the current reservation behind it.
    """
    candidate = None
    for record in records or []:
        if record.get("action") != "run-starting":
            continue
        detail = record.get("detail")
        if not isinstance(detail, dict):
            continue
        if detail.get("run_id") != slot.get("run_id"):
            continue
        candidate = record
    if candidate is None:
        return RESERVATION_ABSENT, None
    detail = candidate.get("detail")
    detail = detail if isinstance(detail, dict) else {}
    if detail.get("command_id") != slot.get("command_id"):
        return RESERVATION_MISMATCHED, candidate
    if detail.get("basename") != slot.get("capture_basename"):
        return RESERVATION_MISMATCHED, candidate
    return RESERVATION_PROVED, candidate


def the_reservation_of(slot, records):
    """The reservation of the run that a slot holds, in the committed prefix.

    A reservation that does not prove its identity against the slot is no
    reservation at all, so that a damaged field of the slot can never be
    masked by an older match that would hide the current reservation
    behind it.  The caller fails closed on that absence and it never falls
    back to an older reservation.

    A terminal of an earlier generation that carries the same run id is
    not the terminal of this slot and it does not close this run.
    """
    verdict, candidate = the_reservation_verdict_of(slot, records)
    return candidate if verdict == RESERVATION_PROVED else None


def slot_reservation_problems(slot, records, anchor_sequence):
    """The anchor of the slot must belong to the reservation that it holds.

    The reservation of the run of the slot is the one that the caller
    proved on its own prefix, and the anchor of the slot must be the
    terminal of **that** reservation: the anchor comes after it, never
    before it and never at the same place.

    The relations are kept apart: a reservation that cannot be proved, a
    reservation whose sequence is not a strict integer of the proved
    prefix and an anchor that does not come after the reservation are
    three different facts and none of them hides another.
    """
    problems = []
    reservation = the_reservation_of(slot, records)
    if reservation is None:
        problems.append("the reservation of the current slot cannot be proved")
        return problems
    reservation_sequence = reservation.get("sequence")
    if not _is_strict_int(reservation_sequence):
        problems.append("the reservation of the current slot has no sequence")
    elif reservation_sequence < 1 or reservation_sequence > len(records or []):
        problems.append("the reservation of the current slot is not in the proved prefix")
    elif anchor_sequence is not None and reservation_sequence >= anchor_sequence:
        problems.append("the slot terminal anchor does not name a terminal "
                        "after the reservation of that run")
    return problems
def slot_phase_anchor_problems(slot, record):
    """The phase of a slot and the anchor that it holds are one fact.

    A run that is still in flight has not committed a terminal: the
    producer writes the anchor of the terminal when it commits that
    terminal.  A slot that is STARTING or RUNNING and that holds the
    anchor of a **committed** terminal contradicts itself, and the
    contradiction is proved on the very prefix that the caller already
    proved and on no other one.

    A slot that is UNKNOWN keeps the responsibility of a resource that
    never settled: its run really did commit its terminal and that
    terminal really did report a resource that is not settled.  A slot
    that holds the anchor of a terminal that **settled** its resource
    (CLEAN or NO_CHILD) is a closed run that is dressed as an open one,
    and the slot and the terminal must agree on the resource that they
    name.

    A slot that is TERMINAL holds the anchor of its own terminal and that
    is the normal shape.
    """
    if not isinstance(record, dict):
        return []
    if record.get("action") not in TERMINAL_EVENT_ACTIONS:
        return []
    phase = slot.get("phase")
    if phase in ("STARTING", "RUNNING"):
        return ["the slot of a run in flight cannot hold the anchor "
                "of a committed terminal"]
    if phase != "UNKNOWN":
        return []
    detail = record.get("detail")
    detail = detail if isinstance(detail, dict) else {}
    resource = detail.get("resource_status")
    if resource not in UNSETTLED_RESOURCES:
        return ["the slot of an unknown resource holds the anchor of a terminal "
                "that settled its resource"]
    if not same_fact(slot.get("resource_status"), resource):
        return ["the resource of the slot of an unknown resource is not the "
                "resource of the terminal that it anchors"]
    return []


def the_run_of_the_event(runs, run_id, sequence):
    """The run that an event of that run belongs to.

    The run of an event is the **last reservation** of that run id before
    it: a later reservation opens a new run, and the events of the older
    reservation are not the events of the newer one.  The run id alone
    never decides it.
    """
    owner = None
    for run in runs or []:
        if run.get("run_id") != run_id:
            continue
        if not _is_strict_int(run.get("sequence")) or not _is_strict_int(sequence):
            continue
        if run["sequence"] < sequence:
            owner = run
    return owner


def the_history_facts_of_the_prefix(records):
    """What the proved prefix really committed, in the order of the history.

    The facts are the **events** and never the claims of the state:

    - the ``rebinds`` cut the history into **epochs**: the epoch of an
      event is the number of the rebinds that precede it, so the events
      before the first rebind are the epoch zero, the events between two
      rebinds belong to the ticket that the later rebind installed, and
      the events after the last rebind belong to the epoch of the number
      of the rebinds: the ticket that is in force now;
    - the ``runs`` are one fact per **reservation**: the run, the command
      and the capture that were booked, the terminal that closed it,
      whether the authority really published it and the epoch it belongs
      to.  The identity of a run is its reservation and not only its run
      id: the same run id may be reserved again by a later generation,
      and the terminal of the older reservation is not the terminal of
      the newer one;
    - the ``writes`` are the leases that really closed, with the epoch
      they closed in.

    Nothing here is derived from the state: a state that claims another
    history is refused by the relations, not accepted by them.
    """
    facts = {"rebinds": [], "runs": [], "writes": []}
    epoch = 0
    for record in records or []:
        action = record.get("action")
        detail = record.get("detail")
        detail = detail if isinstance(detail, dict) else {}
        sequence = record.get("sequence")
        if action == "rebind":
            facts["rebinds"].append({"sequence": sequence,
                                     "release_sha256": detail.get("new_release_sha256")})
            epoch += 1
            continue
        if action == "end-write":
            facts["writes"].append({"sequence": sequence, "epoch": epoch})
            continue
        if action == "run-starting":
            facts["runs"].append({
                "run_id": detail.get("run_id"),
                "command_id": detail.get("command_id"),
                "capture_basename": detail.get("basename"),
                "sequence": sequence,
                "epoch": epoch,
                "terminal": None,
                "terminal_detail": None,
                "admitted": False,
            })
            continue
        if action == "run-running":
            owner = the_run_of_the_event(facts["runs"], detail.get("run_id"), sequence)
            if owner is not None:
                owner["running"] = True
            continue
        if action in ("run-terminal", "run-no-child"):
            owner = the_run_of_the_event(facts["runs"], detail.get("run_id"), sequence)
            if owner is not None and owner["terminal"] is None:
                owner["terminal"] = record
                owner["terminal_detail"] = detail
            continue
        if action == "run-admitted":
            owner = the_run_of_the_event(facts["runs"], detail.get("run_id"), sequence)
            if owner is not None and owner["terminal"] is not None \
                    and same_fact(detail.get("terminal_event_id"),
                                  (owner["terminal"] or {}).get("event_id")):
                owner["admitted"] = True
            continue
    return facts


def the_current_epoch_of(rebinds):
    """The epoch that the events after the last rebind belong to.

    The epochs are the generations of the history and the epoch of an
    event is the number of the rebinds that precede it.  The epoch that
    is in force now is therefore the **number** of the rebinds and never
    the number of the rebinds minus one: the events of the ticket in
    force are the events that follow the last rebind, and the events of
    the ticket before it belong to the epoch before it.

    A history without any rebind has exactly one epoch, the epoch zero,
    and that epoch is the one in force now.
    """
    return len(rebinds or [])


def the_run_of_the_slot(slot, runs):
    """The run of the prefix that the current slot of the authority is.

    The slot names a run and the anchor of a terminal; the run of the
    prefix that the slot is, is the last reservation of that run id that
    the anchor follows.  A slot that anchors a terminal of an older
    reservation is not the slot of the newer one.

    A slot without an anchor is the slot of a run that never closed: it
    is the last reservation of that run id that has no terminal.  The
    identity of a run is its reservation and its interval and never only
    the tuple of its names, so the slot of the newest of three
    generations that share the same names is not the slot of the oldest
    one.
    """
    if not isinstance(slot, dict):
        return None
    anchor = slot.get("terminal")
    if isinstance(anchor, dict):
        sequence = anchor.get("sequence")
        if not _is_strict_int(sequence):
            return None
        owner = None
        for run in runs or []:
            if not same_fact(run.get("run_id"), slot.get("run_id")):
                continue
            if not _is_strict_int(run.get("sequence")):
                continue
            if run["sequence"] < sequence:
                owner = run
        return owner
    owner = None
    for run in runs or []:
        if not same_fact(run.get("run_id"), slot.get("run_id")):
            continue
        if run.get("terminal") is None:
            owner = run
    return owner

def the_slot_is_the_run_of(slot, run):
    """Is the current slot the slot of that run of the prefix?

    The slot names the run, the command and the capture that the
    reservation booked.  A slot of another run is not the slot of that
    run, and a slot with no identity is not a slot at all.
    """
    if not isinstance(slot, dict):
        return False
    if not same_fact(slot.get("run_id"), run.get("run_id")):
        return False
    if not same_fact(slot.get("command_id"), run.get("command_id")):
        return False
    return same_fact(slot.get("capture_basename"), run.get("capture_basename"))


def authority_history_problems(state, records):
    """The current authority and the history that it claims must agree.

    Five relations bind the state of the authority to the history that it
    really committed, and all of them are proved on the very prefix that
    the caller already proved and **from the events of that prefix**:

    - a run that never closed, and a run whose resource never settled,
      keep their responsibility, and that responsibility is kept by the
      slot of that very run: a later terminal of another run never covers
      it and a later reservation of the same run id never replaces it;
    - an authority that is READY must have a source in the events of the
      ticket that is in force now: a run of that ticket that closed
      without being published, and a write of that ticket that closed,
      both hold their ticket until an explicit rebind installs another
      one;
    - an unknown resource never published: an open publication belongs
      to a publication that really started, and a slot that never
      published cannot carry one;
    - the publication of a run that really qualified and that was never
      published really started: the slot may not claim that it never
      published.  The qualification of a run is not a fact of the journal
      and the certified metadata of a terminal is not a qualification: a
      terminal may certify its metadata and still never qualify, because
      the evidence was not persisted, the qualification was not proven,
      the observation failed or the barrier was not closed.  The one
      reason that says that a run qualified and that its publication
      waits for its receipt is the reason of the pending receipt, and it
      is the reason of the authority that is compared with the slot.
    - the reason of an unknown resource is the fact that names the
      responsibility that is kept, and it is never cleared and it is
      never blank.

    The last four relations are relations of the **state** and they are
    proved here and not only beside the anchor of a slot: a slot without
    an anchor keeps the same relations.

    A legal empty slot stays legal: an authority that never ran has no
    history at all, and the run before a legal write closure settled.
    """
    problems = []
    if not isinstance(state, dict):
        return problems
    facts = the_history_facts_of_the_prefix(records)
    slot = state.get("slot")
    bound = state.get("bound_release_sha256")
    rebinds = facts["rebinds"]
    current_epoch = the_current_epoch_of(rebinds)
    if rebinds and not same_fact(bound, rebinds[-1].get("release_sha256")):
        # The binding of the authority is the one that the last rebind
        # installed: a state that claims another one contradicts the
        # history that it committed.
        problems.append("the binding of the authority is not the one that the "
                        "history installed")
    # The responsibility that is still open: a run that never closed is in
    # flight and a run whose resource never settled keeps the
    # responsibility of that resource.  Neither of them may be covered by
    # a later terminal of another run.
    #
    # The slot keeps the responsibility of exactly the run whose
    # reservation it anchors: the identity of a run is its reservation and
    # the interval of that reservation, and not only the tuple of its
    # names.  Three generations that use the same run id, the same
    # command and the same capture are three different reservations, and
    # the slot of the newest one never keeps the responsibility of the
    # oldest one: the same tuple is not the same reservation.
    owner = the_run_of_the_slot(slot, facts["runs"])
    for run in facts["runs"]:
        terminal = run.get("terminal")
        if terminal is None:
            if owner is not run or not the_slot_is_the_run_of(slot, run):
                problems.append("the run that never closed must keep its slot")
                break
            continue
        detail = run.get("terminal_detail") or {}
        if detail.get("resource_status") in UNSETTLED_RESOURCES:
            if owner is not run or not the_slot_is_the_run_of(slot, run):
                problems.append("the run whose resource never settled must keep its slot")
                break
    # The source of a ready admission: it must be supported by the events
    # of the ticket that is in force now.
    if state.get("admission") == "READY":
        for run in facts["runs"]:
            if run.get("epoch") != current_epoch:
                continue
            if run.get("terminal") is None or run.get("admitted"):
                continue
            problems.append("a ready authority must not stand on an unfinished run "
                            "of its binding")
            break
        for write in facts["writes"]:
            if write.get("epoch") != current_epoch:
                continue
            problems.append("a ready authority must not stand on a closed write of "
                            "its binding")
            break
    # The publication of an unknown resource: it never published.
    if isinstance(slot, dict) and slot.get("phase") == "UNKNOWN":
        if slot.get("publication") != "NONE":
            problems.append("an unknown slot cannot carry an open publication")
    # The publication that the history shows: a run that really qualified
    # and that was never published really started a publication.
    #
    # The qualification of a run is **not** a fact of the journal: the
    # producer decides it before the publication and it is written in the
    # reason of the authority.  The certified metadata of a terminal is
    # not a qualification: a terminal may certify its metadata and still
    # never qualify, because the sidecar or the credential was not
    # persisted, because the qualification of the case was not proven,
    # because the observation of the run failed or because the barrier of
    # the terminal was not closed.  Such a run never started a
    # publication, its slot may say NONE and that NONE is the truth of
    # that run.
    #
    # The one reason that says that a run qualified and that its
    # publication waits for its receipt is the reason of the pending
    # receipt: the producer writes it exactly when the run qualified and
    # the publication is PENDING.  A slot that claims NONE beside that
    # reason contradicts the authority that carries it, and the run of
    # that slot is the run whose terminal was never admitted.
    if isinstance(slot, dict) and slot.get("publication") == "NONE" \
            and state.get("blocked_reason") == "RECEIPT_PENDING":
        run = the_run_of_the_slot(slot, facts["runs"])
        if run is not None and run.get("terminal") is not None \
                and not run.get("admitted"):
            problems.append("the publication of that run really started and it "
                            "never completed")
    # The reason of an unknown resource: it names the responsibility that
    # is kept, and a blank reason names nothing.
    if state.get("phase") == "UNKNOWN" \
            or (isinstance(slot, dict) and slot.get("phase") == "UNKNOWN"):
        reason = state.get("blocked_reason")
        if not isinstance(reason, str) or not reason.strip():
            problems.append("an unknown resource must keep the reason of that "
                            "responsibility")
    return problems

def late_cancel_request_problems(record, requests):
    """The request of a late cancellation must be the one that was kept.

    The producer writes a late cancellation as one fact with two copies:
    the event of the journal and the request that the authority keeps in
    its list of late requests.  The commit binds the event and the
    sequence of that request to the event of the journal, and the list
    keeps that request when a later run or a later release takes the
    authority.  The two copies are one request: the journal event must
    name the request that the authority really kept, and that request
    must carry the **same** event, the same sequence, the same run and
    the same terminal as the event of the journal.

    The comparison is a comparison of facts: a boolean is not the integer
    one and a float is not the integer one, and the two copies of a
    request are never two different requests that happen to carry the
    same name.
    """
    problems = []
    detail = record.get("detail")
    detail = detail if isinstance(detail, dict) else {}
    if "request_id" not in detail:
        problems.append("the request id of a late cancellation is missing")
        return problems
    request_id = detail.get("request_id")
    if not isinstance(request_id, str) or not request_id:
        problems.append("the request id of a late cancellation is not a real request")
        return problems
    kept = [item for item in (requests or [])
            if isinstance(item, dict) and item.get("request_id") == request_id]
    if not kept:
        problems.append("the late cancellation names no kept request")
        return problems
    if len(kept) > 1:
        # The same request id may not be kept twice: one of the two copies
        # would be another request and the history is not proven.
        problems.append("the late cancellation names more than one kept request")
        return problems
    item = kept[0]
    for field, other in (("event_id", record.get("event_id")),
                         ("sequence", record.get("sequence")),
                         ("run_id", detail.get("run_id")),
                         ("terminal_event_id", detail.get("terminal_event_id")),
                         ("terminal_sequence", detail.get("terminal_sequence"))):
        if field not in item:
            problems.append("the kept request has no %s" % field)
            continue
        value = item.get(field)
        if field in ("sequence", "terminal_sequence"):
            if not _is_strict_int(value):
                problems.append("the %s of the kept request is not an integer" % field)
                continue
        elif not isinstance(value, str) or not value:
            problems.append("the %s of the kept request is not a real value" % field)
            continue
        if not same_fact(value, other):
            problems.append("the %s of the kept request is not the one of the event" % field)
    return problems
def late_cancel_target_problems(record, prefix):
    """The terminal that a late cancellation names must be able to receive one.

    A late cancellation is recorded for a terminal that really closed and
    that really settled: the resource of that run is CLEAN, so that the run
    is finished and its responsibility is settled.  A run that never had
    a child committed its own slim terminal and it may receive one: it has
    no resource of its own and none is asked of it.

    A terminal that never settled (DIRTY or UNKNOWN) keeps the
    responsibility of its owner and it is not a terminal that a late
    cancellation may be recorded for.
    """
    problems = []
    detail = record.get("detail")
    detail = detail if isinstance(detail, dict) else {}
    sequence = detail.get("terminal_sequence")
    if not _is_strict_int(sequence) or sequence < 1 or sequence > len(prefix):
        # The reference itself is broken and that is proved elsewhere.
        return problems
    terminal = prefix[sequence - 1]
    if terminal.get("action") != "run-terminal":
        return problems
    terminal_detail = terminal.get("detail")
    terminal_detail = terminal_detail if isinstance(terminal_detail, dict) else {}
    if terminal_detail.get("resource_status") != "CLEAN":
        problems.append("the terminal that a late cancellation names cannot receive one")
    return problems


def the_proved_owner_of_the_run(prefix, run_id, terminal_sequence):
    """The owner that the history really proves for the run of a request.

    A detailed terminal names its own owner, and that owner is the fact a
    request of that run has to agree with.  A slim no child terminal
    carries no owner and the reservation of a run names no owner either,
    so the owner of such a request is **not** proved by the history:
    nothing is guessed here and the limit of the fact is the limit of the
    proof.
    """
    if not _is_strict_int(terminal_sequence) or terminal_sequence < 1:
        return None
    if terminal_sequence > len(prefix):
        return None
    terminal = prefix[terminal_sequence - 1]
    detail = terminal.get("detail")
    detail = detail if isinstance(detail, dict) else {}
    if detail.get("run_id") != run_id:
        # The reference of the request is broken and that is proved
        # elsewhere: the owner of another run says nothing about the owner
        # of this one.
        return None
    owner = detail.get("owner_task")
    if isinstance(owner, str) and owner:
        return owner
    return None


def late_cancel_kept_request_problems(requests, records, head_sequence):
    """Every request that the authority kept must be the one of an event.

    The relation between a late cancellation and the request that the
    authority keeps is one fact with two copies, and it is proved in both
    directions.  Every late cancellation of the committed prefix names the
    request that was kept, and every request that was kept names one late
    cancellation of that prefix: the same request id, the same event, the
    same sequence, the same run and the same terminal.

    A request that no committed event backs, a request that names another
    event or another terminal, a request that is kept twice, a request
    that names another owner than its run and a list that holds something
    that is not an object are a broken authority.  Each of them is refused
    with its own reason, none of them is filtered away, and the list is
    never repaired, merged or shortened to make the relation hold.

    The owner of a request is proved by the record that carries it: the
    detailed terminal of the run names its own owner.  A slim no child
    terminal carries no owner, so the owner of such a request is not
    proved here and no owner is invented.
    """
    problems = []
    limit = head_sequence if _is_strict_int(head_sequence) else len(records or [])
    prefix = list(records or [])[:limit]
    kept_requests = {}
    kept_events = {}
    kept_sequences = {}
    for item in list(requests or []):
        if not isinstance(item, dict):
            problems.append("the kept request is not an object")
            continue
        shape = []
        for field in ("request_id", "owner_task", "run_id",
                      "terminal_event_id", "event_id"):
            if field not in item:
                shape.append("the kept request has no %s" % field)
                continue
            value = item.get(field)
            if not isinstance(value, str) or not value:
                shape.append("the %s of the kept request is not a real value" % field)
        for field in ("sequence", "terminal_sequence"):
            if field not in item:
                shape.append("the kept request has no %s" % field)
                continue
            if not _is_strict_int(item.get(field)):
                shape.append("the %s of the kept request is not an integer" % field)
        if shape:
            problems.extend(shape)
            continue
        request_id = item["request_id"]
        event_id = item["event_id"]
        sequence = item["sequence"]
        if request_id in kept_requests:
            problems.append("the kept request is kept twice")
        else:
            kept_requests[request_id] = True
        if event_id in kept_events:
            problems.append("two kept requests name the same event")
        else:
            kept_events[event_id] = True
        if sequence in kept_sequences:
            problems.append("two kept requests name the same sequence")
        else:
            kept_sequences[sequence] = True
        matched = None
        for record in prefix:
            if record.get("event_id") == event_id:
                matched = record
                break
        if matched is None:
            problems.append("the kept request names no committed late cancellation")
            continue
        if matched.get("action") != "request-cancel-already-terminal":
            problems.append("the kept request names an event that is not a late cancellation")
            continue
        if not same_fact(matched.get("sequence"), sequence):
            problems.append("the kept request names another sequence than its event")
        detail = matched.get("detail")
        detail = detail if isinstance(detail, dict) else {}
        if not same_fact(detail.get("request_id"), request_id):
            problems.append("the kept request is not the request of its event")
        if not same_fact(detail.get("run_id"), item["run_id"]):
            problems.append("the kept request names another run than its event")
        if not same_fact(detail.get("terminal_event_id"), item["terminal_event_id"]):
            problems.append("the kept request names another terminal event than its event")
        if not same_fact(detail.get("terminal_sequence"), item["terminal_sequence"]):
            problems.append("the kept request names another terminal sequence than its event")
        owner = the_proved_owner_of_the_run(prefix, item["run_id"],
                                            item["terminal_sequence"])
        if owner is not None and not same_fact(item["owner_task"], owner):
            problems.append("the kept request names another owner than its run")
    return problems


def late_cancel_problems(records, requests, head_sequence):
    """Every committed late cancellation is proved on the committed prefix.

    The scan runs on the records that the committed head really reaches,
    after that head is proved, and it proves three facts of every late
    cancellation of that prefix: the terminal that it names is a real
    earlier terminal of the same run, the request that it names is the
    request that the authority really kept, and that terminal is a
    terminal that can really receive a late cancellation.

    The relation is proved in both directions: every request that the
    authority kept is the request of one late cancellation of that same
    prefix.  A request that no committed event backs is a broken
    authority and it is refused with its own reason.
    """
    problems = []
    limit = head_sequence if _is_strict_int(head_sequence) else len(records or [])
    for index, record in enumerate(list(records or [])[:limit]):
        if record.get("action") != "request-cancel-already-terminal":
            continue
        problems.extend(late_cancel_reference_problems(record, list(records or [])[:index]))
        problems.extend(late_cancel_request_problems(record, requests))
        problems.extend(late_cancel_target_problems(record, list(records or [])[:index]))
    problems.extend(late_cancel_kept_request_problems(requests, records, limit))
    return problems


def slot_anchor_absence_problems(slot, records):
    """A slot of a run that really closed must hold the anchor of that terminal.

    The producer writes the anchor of the terminal it committed into the
    slot of that run.  A slot without an anchor is a slot of a run that
    has not committed a terminal yet: the run is in flight or its end
    cannot be confirmed, and it keeps the responsibility of its owner.

    The committed prefix is what proves the difference, and the candidate
    terminal of **this** run is chosen by the run id and by the interval of
    the reservation that is proved: a terminal of an older generation sits
    before that interval and it does not close this run, and a terminal of
    another run is not a terminal of this run at all.

    The identity of that candidate is never used to **choose** it: a
    detailed terminal of this run inside the interval of its reservation
    that carries another identity is a corrupted history and not the
    absence of a terminal.  Such a contradiction is reported and it is
    never washed away into "the run is still in flight".  A terminal that
    matches the slot exactly and that the slot does not anchor keeps the
    refusal of the missing anchor.

    Nothing is written back and nothing is recovered: the history is only
    read and a broken one is refused.

    The absence of the anchor is one relation and the reservation of the
    slot is another one: a slot whose reservation is proved and that has
    no terminal yet is a run that is really in flight, and a slot whose
    reservation does not agree with it, or that has no reservation at all,
    is a broken relation that is never read as a run in flight.  Neither
    problem is dropped when the other one is found.
    """
    problems = []
    verdict, reservation = the_reservation_verdict_of(slot, records)
    proved = reservation if verdict == RESERVATION_PROVED else None
    if verdict == RESERVATION_ABSENT:
        # The history holds no reservation of that run at all: the source
        # of the responsibility of the slot cannot be proved.  The slot is
        # a broken relation and it is never read as a run that is simply in
        # flight; no anchor and no terminal are invented for it and the
        # responsibility is not cleared.
        problems.append("the current slot has no reservation of its run")
    elif verdict == RESERVATION_MISMATCHED:
        # The latest reservation of that run id carries another command or
        # another capture than the slot: the slot is not the slot of that
        # reservation and the absence of a terminal is not the reason.
        problems.append("the reservation of the current slot cannot be proved")
    else:
        reservation_sequence = (reservation or {}).get("sequence")
        if not _is_strict_int(reservation_sequence):
            problems.append("the reservation of the current slot has no sequence")
        elif reservation_sequence < 1 or reservation_sequence > len(records or []):
            problems.append("the reservation of the current slot is not in the proved prefix")
    for record in records or []:
        if record.get("action") not in TERMINAL_EVENT_ACTIONS:
            continue
        detail = record.get("detail")
        if not isinstance(detail, dict):
            continue
        if proved is not None:
            # The reservation of this run is proved: the candidate terminal
            # of this run is a terminal of **that** run id after **that**
            # reservation.  The identity of the candidate is never used to
            # choose it.
            if not same_fact(detail.get("run_id"), slot.get("run_id")):
                continue
            if not _is_strict_int(record.get("sequence")) \
                    or not _is_strict_int(proved.get("sequence")) \
                    or record.get("sequence") <= proved.get("sequence"):
                continue
        # The identity that the record really carries is the identity that
        # is compared: a run that never had a child carries its run only,
        # a run that had one carries its complete identity.
        fields = [field for field in SLOT_IDENTITY_FIELDS if field in detail]
        if not fields:
            continue
        identity = run_identity_problems(slot, detail, "the terminal of that run", fields)
        if identity:
            if proved is None:
                # The reservation of this run is not proved: the terminal
                # of another run or of another generation is not its
                # terminal and the absence of the anchor keeps its own
                # meaning.
                continue
            # The candidate of this run carries another identity: that is a
            # corrupted history and not the absence of a terminal.  The
            # contradiction is reported and it is never washed away into
            # "the run is still in flight".
            problems.extend(identity)
            break
        problems.append("the slot of a run that closed needs the anchor of its terminal")
        break
    return problems
def run_identity_shape_problems(detail, label):
    """The intrinsic shape of the identity that one run really carries.

    The identity is a fact of the run itself and it can be refused
    without reading any release: the digest of the release is a digest,
    the owner is a name, the run is an identifier of the approved
    syntax, the generation is a strict integer and the phase of the run
    is one of the phases that the runner really produces.

    The phase of the **slot** is the lifecycle phase of the state and it
    is never the phase of the run.
    """
    problems = []
    if not _is_digest(detail.get("release_sha256")):
        problems.append("the release digest of %s is not a digest" % label)
    owner = detail.get("owner_task")
    if not isinstance(owner, str) or not owner:
        problems.append("the owner of %s is not a name" % label)
    if not is_safe_basename(detail.get("run_id")):
        problems.append("the run of %s is not an identifier of the approved syntax" % label)
    if not is_safe_basename(detail.get("capture_basename")):
        problems.append("the capture of %s is not an identifier of the approved syntax" % label)
    command = detail.get("command_id")
    if not isinstance(command, str) or not command:
        problems.append("the command of %s is not a name" % label)
    generation = detail.get("generation")
    if not _is_strict_int(generation) or generation < 0:
        problems.append("the generation of %s is not a strict integer" % label)
    phase = detail.get("phase")
    if not isinstance(phase, str) or phase not in RUN_IDENTITY_PHASES:
        problems.append("the phase of %s is not a phase that the runner produces" % label)
    return problems


def run_terminal_shape_problems(detail, label):
    """The intrinsic shape of the terminal that the producer wrote.

    The producer reports the resource of the run and whether its
    metadata was certified: the resource is one of the states that it
    really reports and the certification is a boolean.  A certified run
    has a settled resource and both of its exits were really observed:
    a certificate beside an exit that was never observed would be a
    claim that nobody made.  A certified run also carries the wait that
    its exit implies: the producer withdraws the certification when the
    two disagree, so a certified terminal that carries another wait is a
    fact that the producer never produced.  A run that was not certified
    may carry an exit that was never observed, a wait that failed and a
    resource that never settled, and all of those are legal: they are
    saved facts of a run that did not qualify and not broken shapes.
    """
    problems = []
    resource = detail.get("resource_status")
    if not isinstance(resource, str) or resource not in UNQUALIFIED_RESOURCES:
        problems.append("the resource of %s is not a resource that the producer reports"
                        % label)
    metadata_ok = detail.get("metadata_ok")
    if not isinstance(metadata_ok, bool):
        problems.append("the certification of %s is not a boolean" % label)
    elif metadata_ok is True:
        if resource != "CLEAN":
            problems.append("the certification of %s claims a settled resource" % label)
        for field in ("inner_exit", "outer"):
            if not _is_strict_int(detail.get(field)):
                problems.append("the %s of %s is not observed although it is certified"
                                % (field, label))
        inner = detail.get("inner_exit")
        outer = detail.get("outer")
        if _is_strict_int(inner) and _is_strict_int(outer):
            # The wait of a certified run is the encoding of its exit: the
            # producer reads the wait of the child and withdraws the
            # certification when the two disagree or when the child was
            # never observed at all.
            if outer < 0:
                problems.append("the wait of %s is negative although it is certified" % label)
            elif outer != expected_outer_for_inner(inner):
                problems.append("the wait of %s does not carry the exit that it implies"
                                % label)
    return problems


def receipt_declaration_problems(receipt_path, run_id, label):
    """The declaration of the receipt must be interpretable by the platform.

    The declaration is proved by its shape here and the real bytes of the
    receipt are proved by the per run stage that reads it.  A path that
    the platform cannot interpret is refused in the declaration itself:
    it is never read, it never reaches the derived path of the run and it
    never becomes a permission to reach outside of the project.
    """
    problems = []
    if not isinstance(receipt_path, str) or not receipt_path:
        problems.append("the receipt of %s names no receipt" % label)
        return problems
    if "\x00" in receipt_path:
        # A path with a NUL inside it is not a path that any platform can
        # resolve: it is refused here, in the declaration, and never read.
        problems.append("the receipt of %s names a path that the platform "
                        "cannot interpret" % label)
    if os.path.basename(receipt_path) != str(run_id) + ".json":
        problems.append("the receipt of %s names the receipt of another run" % label)
    return problems


def same_fact(left, right):
    """Two facts are the same when their type and their value are the same.

    A null is a value of a fact and a fact that was not provided is not a
    value at all: the two are told apart here.  A boolean and a float are
    never read as the integer that they would be equal to.
    """
    if left is None or right is None:
        return left is None and right is None
    if type(left) is not type(right):
        return False
    return left == right


def slot_observation_problems(slot, detail, label):
    """The slot and the terminal of one run hold the same observation.

    The slot of the authority holds the resource, the certification and
    the exits that the owner of the run observed; the committed terminal
    of that very run holds the same facts.  A slot that holds another
    resource, another certification or another exit contradicts the
    terminal that it anchors, and the contradiction is a broken history
    and not a fact that one of the two sides completes.

    A null is a value and it is compared like any other value; a fact
    that was not provided is refused and never read as a null.  A
    boolean or a float is never read as the integer that it would be
    equal to.
    """
    problems = []
    for slot_field, detail_field in (
            ("resource_status", "resource_status"),
            ("metadata_ok", "metadata_ok"),
            ("inner_exit", "inner_exit"),
            ("recorder_wait_returncode", "outer")):
        if slot_field not in slot:
            problems.append("the %s holds no %s" % (label, slot_field))
            continue
        if detail_field not in detail:
            problems.append("the terminal holds no %s" % detail_field)
            continue
        if not same_fact(slot.get(slot_field), detail.get(detail_field)):
            problems.append("the %s of %s contradicts the terminal that it binds"
                            % (slot_field, label))
    return problems


def terminal_publication_problems(record, run_id=None, label="the publication",
                                  expected_inner=NO_EXPECTED_FACT,
                                  expected_outer=NO_EXPECTED_FACT):
    """The reasons why a terminal event may not publish the run it belongs to.

    A publication is bound to the terminal of a run that really qualified:
    the event is the terminal of a run that had a child, its metadata is
    certified, its resource is clean, the exit and the wait of that run are
    the ones that were really observed, and the run of the event is the run
    that publishes.  A run that never had a child has a terminal of its own
    shape and it never reaches a publication.

    The label says which fact is checked: the publication of this run, or
    the published slot of the authority that holds it.  Both use this one
    rule, so neither of them can hold a condition that the other does not.

    The expected exits are the facts that the owner of the run observed and
    that the state still holds: they are compared with the values of the
    terminal, so that a terminal which carries another strict integer is not
    the terminal of that run.  The wait of a completed recorder is also the
    encoding of its own exit, which needs no other copy to be proved.

    An expected fact is proved before it is compared: the slot of an open
    or committed publication carries the exit and the wait of its run, and
    a slot whose exit is missing, null or of another type is refused
    instead of being read as a fact that needs no comparison.  A caller
    that wants no comparison at all says so with the sentinel and never
    with a null.
    """
    problems = []
    if not isinstance(record, dict):
        return ["%s names no terminal record" % label]
    if record.get("action") != "run-terminal":
        problems.append("%s is bound to an event that is not a run terminal" % label)
    detail = record.get("detail")
    if not isinstance(detail, dict):
        return problems + ["the committed terminal carries no detail"]
    if detail.get("metadata_ok") is not True:
        problems.append("the terminal that %s binds does not certify its metadata" % label)
    if detail.get("resource_status") != "CLEAN":
        problems.append("the terminal that %s binds does not have a clean resource" % label)
    if not _is_strict_int(detail.get("inner_exit")):
        problems.append("the terminal that %s binds does not carry the exit it observed" % label)
    if not _is_strict_int(detail.get("outer")):
        problems.append("the terminal that %s binds does not carry the wait it observed" % label)
    for expected, field, named, slot_field in (
            (expected_inner, "inner_exit", "exit", "inner_exit"),
            (expected_outer, "outer", "wait", "recorder_wait_returncode")):
        if expected is NO_EXPECTED_FACT:
            # The caller asked for no comparison of this fact at all.
            continue
        if not _is_strict_int(expected):
            # The fact that the terminal is compared with is proved first:
            # a slot whose exit is missing, null or of another type does
            # not hold an exit, and it is never read as one.
            problems.append("the slot carries no strict %s" % slot_field)
            continue
        if detail.get(field) != expected:
            problems.append("the terminal that %s binds carries another %s than the run observed"
                            % (label, named))
    inner = detail.get("inner_exit")
    outer = detail.get("outer")
    if _is_strict_int(inner) and _is_strict_int(outer) \
            and outer != expected_outer_for_inner(inner):
        problems.append("the terminal that %s binds does not carry the wait that its exit implies"
                        % label)
    if run_id is not None and not same_fact(detail.get("run_id"), run_id):
        problems.append("the terminal that %s binds belongs to another run" % label)
    return problems


def committed_publication_problems(slot, anchor, records):
    """The proof of a committed publication: one committed admission event.

    The admission event that published the slot is the one record of the
    committed history that names the same run and the same terminal, and
    it is after the terminal that it publishes.  A slot that is published
    without that proof contradicts the authority that holds it, and the
    contradiction is refused before any evidence below it is read.
    """
    problems = []
    event_id = anchor.get("event_id")
    sequence = anchor.get("sequence")
    proofs = [record for record in (records or [])
              if record.get("action") == "run-admitted"
              and (record.get("detail") or {}).get("run_id") == slot.get("run_id")]
    if len(proofs) != 1:
        problems.append("the published slot has not exactly one committed admission event")
        return problems
    proof = proofs[0]
    detail = proof.get("detail") or {}
    if detail.get("terminal_event_id") != event_id:
        problems.append("the committed admission event binds another terminal")
        return problems
    if not _is_strict_int(detail.get("terminal_sequence")):
        problems.append("the committed admission event does not carry a strict terminal sequence")
        return problems
    if detail.get("terminal_sequence") != sequence:
        problems.append("the committed admission event binds another terminal sequence")
        return problems
    proof_anchor = detail.get("terminal_anchor")
    if not isinstance(proof_anchor, dict):
        problems.append("the committed admission event has no terminal anchor")
        return problems
    if proof_anchor.get("event_id") != event_id:
        problems.append("the committed admission event binds another terminal anchor")
        return problems
    if not _is_strict_int(proof_anchor.get("sequence")):
        problems.append("the committed admission event has no strict anchor sequence")
        return problems
    if proof_anchor.get("sequence") != sequence:
        problems.append("the committed admission event binds another anchor sequence")
        return problems
    if not _is_strict_int(proof.get("sequence")) or proof.get("sequence") <= sequence:
        problems.append("the committed admission event is not after the terminal it publishes")
    return problems


def slot_identity_shape_problems(slot):
    """The identity that a slot carries must be legal on its own.

    The rules are the rules that the identity of a run really follows:
    the digest of the release is a digest, the owner is a name, the run
    and the capture are identifiers of the approved syntax, the command
    is a name and the generation is a strict integer that is not
    negative.  The phase of the **slot** is the lifecycle phase of the
    state and it is never the phase of the run, so it is not one of these
    facts.

    The shape of the slot is its own obligation and it is proved before
    the anchor of the slot is compared with the journal: the terminal of
    a run that never had a child carries no generation of its own, so the
    shape of the slot is the only place where that fact can be proved,
    and a missing run is never read as "there is no run to compare".
    """
    problems = []
    label = "the current slot"
    if not _is_digest(slot.get("release_sha256")):
        problems.append("the release digest of %s is not a digest" % label)
    if not isinstance(slot.get("owner_task"), str) or not slot.get("owner_task"):
        problems.append("the owner of %s is not a name" % label)
    if not is_safe_basename(slot.get("run_id")):
        problems.append("the run of %s is not an identifier of the approved syntax" % label)
    if not is_safe_basename(slot.get("capture_basename")):
        problems.append("the capture of %s is not an identifier of the approved syntax" % label)
    if not isinstance(slot.get("command_id"), str) or not slot.get("command_id"):
        problems.append("the command of %s is not a name" % label)
    generation = slot.get("generation")
    if not _is_strict_int(generation):
        problems.append("the generation of %s is not a strict integer" % label)
    elif generation < 0:
        problems.append("the generation of %s is negative" % label)
    return problems


def check_slot_anchor(state, records):
    """The terminal anchor of the slot must be an event of the committed history.

    A terminal or committed publication names the event that really closed
    that run: the same event id, the same sequence and the same run.  The
    detail of that event is an object or the record is broken.  The problems
    are returned and not raised, so that the caller refuses the history in
    the same way as every other broken relation.
    """
    problems = []
    if not isinstance(state, dict):
        return problems
    # The relations between the authority and the history that it claims
    # are proved before the slot is read: a responsibility that never
    # settled cannot disappear with the slot that kept it, and a READY
    # authority must not stand on an unfinished run of its binding.
    problems.extend(authority_history_problems(state, records))
    slot = state.get("slot")
    if not isinstance(slot, dict) or not slot:
        return problems
    # The identity that the slot carries is proved on its own first: the
    # terminal of a run that never had a child carries no generation and
    # the shape of the slot is the only place where that fact lives.
    problems.extend(slot_identity_shape_problems(slot))
    terminal = slot.get("terminal")
    if terminal is None:
        # The anchor of a slot may be absent only while the producer has
        # not committed a terminal for that run: a run in flight or a run
        # whose end cannot be confirmed keeps the responsibility of its
        # owner and has no anchor.  When the committed prefix holds a
        # terminal of **that** run, the producer has committed the end of
        # that run and the slot must name it.
        #
        # The absence of the anchor is not an excuse for the shape of the
        # slot: a run in flight carries the same identity as any other run
        # and a run whose end cannot be confirmed carries it too.  The
        # problems that were found above are kept beside the ones of the
        # absence and none of them is dropped on the way out.
        problems.extend(slot_anchor_absence_problems(slot, records))
        return problems
    if not isinstance(terminal, dict):
        problems.append("the slot terminal anchor is not an object")
        return problems
    event_id = terminal.get("event_id")
    sequence = terminal.get("sequence")
    if not (isinstance(event_id, str) and event_id) \
            or not (isinstance(sequence, int) and not isinstance(sequence, bool)):
        problems.append("the slot terminal anchor is incomplete")
        return problems
    if sequence < 1 or sequence > len(records or []):
        problems.append("the slot terminal anchor names an event that is not committed")
        return problems
    record = records[sequence - 1]
    if record.get("event_id") != event_id:
        problems.append("the slot terminal anchor names another event")
    else:
        # The lifecycle of the slot and the anchor of that slot are one
        # fact: a run that is still in flight has not committed a
        # terminal, so it cannot hold the anchor of one.  The relation is
        # proved on the very prefix that is proved here, it never reads
        # another prefix and it never repairs the slot.
        problems.extend(slot_phase_anchor_problems(slot, record))
    # The anchor of the slot must be the terminal of the run that **this**
    # slot holds.  The reservation of that run is the boundary: the run id
    # of a ticket may be reused by a later generation, so a terminal that
    # carries the same run id is not the terminal of this reservation.  The
    # boundary is proved on the very prefix that is proved here, it is
    # never read from another prefix and it is never derived from the
    # terminal itself.  A reservation that cannot be proved is refused
    # instead of being proved against an older reservation that would hide
    # the current one behind a damaged field.
    problems.extend(slot_reservation_problems(slot, records, sequence))
    if slot.get("publication") in ("PENDING", "COMMITTED"):
        # The current slot of the authority is a fact of its own: a slot
        # whose publication is open or committed is bound to the terminal of
        # a run that really qualified.  It is the rule that the
        # publication of the runner uses.  The exits of that terminal are
        # the facts that the owner of the run observed and that the slot
        # still holds.
        for problem in terminal_publication_problems(
                record, None, "the published slot",
                expected_inner=slot.get("inner_exit"),
                expected_outer=slot.get("recorder_wait_returncode")):
            problems.append(problem)
        # The identity of the run is one fact: the slot of the authority
        # and the terminal that it anchors carry the same release, the same
        # owner, the same generation and the same run binding.  A terminal
        # that carries another identity is not the terminal of that run.
        problems.extend(run_identity_problems(
            slot, record.get("detail"),
            "the terminal that the published slot binds", SLOT_IDENTITY_FIELDS))
        if slot.get("publication") == "COMMITTED":
            # A committed publication is proved by the one committed
            # admission event that published it: the proof is in the
            # history and not in the state that is read afterwards.
            problems.extend(committed_publication_problems(slot, terminal, records))
    elif record.get("action") not in TERMINAL_EVENT_ACTIONS:
        # The anchor of a slot is the identity of the terminal event of that
        # run: it may not name another kind of event.  A slot that is not
        # published may anchor a run that never had a child.
        problems.append("the slot terminal anchor names an event that is not a terminal")
    elif (slot.get("resource_status") == "NO_CHILD") != (record.get("action") == "run-no-child"):
        # The kind of the anchor and the child fact of the slot are one
        # fact: a run that never had a child committed a no child event and
        # a run that had one committed a terminal event.  A slot that claims
        # one and anchors the other hides the contradiction, and the shape of
        # the run is not proved by the kind of the event alone.
        if slot.get("resource_status") == "NO_CHILD":
            problems.append("the slot terminal anchor does not name the no child terminal of the run")
        else:
            problems.append("the slot terminal anchor does not name the terminal of the run")
    detail = record.get("detail")
    if not isinstance(detail, dict):
        problems.append("the journal detail of the terminal event is not an object")
        return problems
    run_id = slot.get("run_id")
    if not same_fact(detail.get("run_id"), run_id):
        problems.append("the slot terminal anchor names another run")
    if slot.get("publication") not in ("PENDING", "COMMITTED") \
            and record.get("action") == "run-terminal":
        # A slot that never published is still bound to the terminal of its
        # own run: the resource, the certification and the exits that the
        # owner observed are one observation and the slot and the committed
        # terminal hold it together.  A slot that claims another resource,
        # another certification or another exit contradicts the terminal
        # that it anchors, and the contradiction is a broken history.  The
        # run that never had a child has a terminal of its own shape and it
        # is not asked for the fields of a run that had one.
        problems.extend(slot_observation_problems(
            slot, detail, "the slot that the terminal binds"))
        problems.extend(run_identity_problems(
            slot, detail,
            "the terminal that the slot binds", SLOT_IDENTITY_FIELDS))
    return problems


def committed_history(project_root, problems):
    """The committed prefix of the authority journal and the authority status.

    The status tells three different things apart: an authority that is
    strictly new ("absent"), an authority whose committed history can be
    proven ("usable") and an authority that exists but cannot be read
    ("unresolved").  Only the second one may be used as evidence, and the
    third one stops the check before any content below it is read.

    The history is only usable when the authority has no pending audit, no
    lock in place, a readable state of the current format, and a journal
    whose prefix up to the committed head is continuous, unique and connected.
    Any pending audit refuses every piece of evidence, whether or not the lock
    is still visible.
    """
    authority = authority_root(project_root)
    # The lock is checked before the content is read, and the end of the check
    # does the same: the snapshot is observed in one and the same order at
    # both ends.
    lock = authority / LOCK_FILENAME
    try:
        os.lstat(str(lock))
    except FileNotFoundError:
        pass
    except OSError:
        problems.append("REJECTED_UNSTABLE_AUTHORITY: the authority lock cannot be observed")
        return [], None, None, "unresolved"
    else:
        problems.append("REJECTED_UNSTABLE_AUTHORITY: a lock is in place")
        return [], None, None, "unresolved"
    state, state_digest = read_authority_state(project_root)
    if state is None:
        # A strictly new authority has no state, no journal and no lock.  A
        # history without a state is history that cannot be read.
        if (path_presence(authority / JOURNAL_FILENAME) != "absent"
                or path_presence(authority / LOCK_FILENAME) != "absent"):
            problems.append("REJECTED_UNSTABLE_AUTHORITY: the authority has history without a state")
            return [], None, None, "unresolved"
        return [], None, None, "absent"
    if state.get("__unanchored__"):
        problems.append("REJECTED_UNSTABLE_AUTHORITY: the authority escapes the project")
        return [], None, None, "unresolved"
    if state.get("__unresolved__"):
        reason = state.get("unreadable")
        problems.append("REJECTED_UNSTABLE_AUTHORITY: the authority state cannot be read"
                        + (": " + reason if reason else ""))
        return [], None, None, "unresolved"
    if state.get("format") != STATE_FORMAT:
        problems.append("REJECTED_UNSUPPORTED_AUTHORITY_FORMAT: %s" % state.get("format"))
        return [], None, None, "unresolved"
    before_fields = len(problems)
    check_state_fields(state, problems)
    if len(problems) > before_fields:
        # A state of another shape is refused before anything below it is read.
        return [], None, None, "unresolved"
    if not isinstance(state.get("pending_audit"), bool):
        # The pending audit is a boolean of the contract: it is never read as
        # a missing field that means "no audit".
        problems.append("REJECTED_UNSTABLE_AUTHORITY: the pending audit is not a boolean")
        return [], None, None, "unresolved"
    if state.get("pending_audit"):
        problems.append("REJECTED_PENDING_AUDIT: the authority has an unfinished event")
        return [], None, None, "unresolved"
    before = len(problems)
    check_authority_relations(state, problems)
    if len(problems) > before:
        # A state that contradicts itself is history that cannot be proven:
        # nothing below it is read.
        return [], None, None, "unresolved"
    head = state.get("committed_head")
    if (not isinstance(head, dict) or not isinstance(head.get("sequence"), int)
            or isinstance(head.get("sequence"), bool) or head["sequence"] < 0):
        problems.append("REJECTED_UNSTABLE_AUTHORITY: the committed head is not usable")
        return [], None, None, "unresolved"
    prefix = []
    seen_ids = set()
    expected = 1
    previous = {"sequence": 0, "event_id": None}
    records, journal_problems = read_journal_events(project_root)
    for problem in journal_problems:
        problems.append("REJECTED_JOURNAL_BROKEN: %s" % problem)
    if journal_problems:
        # A journal line that cannot be read is a broken history: no piece of
        # evidence below it may be read.
        return [], None, None, "unresolved"
    for record in records:
        if not isinstance(record, dict):
            problems.append("REJECTED_JOURNAL_BROKEN: a journal record is not an object")
            return [], None, None, "unresolved"
        sequence = record.get("sequence")
        if not isinstance(sequence, int) or isinstance(sequence, bool):
            problems.append("REJECTED_JOURNAL_BROKEN: a journal record has no sequence")
            return [], None, None, "unresolved"
        if sequence != expected:
            problems.append("REJECTED_JOURNAL_BROKEN: the journal sequence is not continuous")
            return [], None, None, "unresolved"
        if record.get("format") != EVENT_FORMAT:
            problems.append("REJECTED_UNSUPPORTED_RUNTIME_EVIDENCE: the journal uses %s"
                            % record.get("format"))
            return [], None, None, "unresolved"
        event_id = record.get("event_id")
        if not isinstance(event_id, str) or not event_id or event_id in seen_ids:
            problems.append("REJECTED_JOURNAL_BROKEN: the journal repeats or misses an event id")
            return [], None, None, "unresolved"
        seen_ids.add(event_id)
        predecessor = record.get("previous_head")
        if not isinstance(predecessor, dict) \
                or not _is_strict_int(predecessor.get("sequence")):
            # The predecessor is proved before it is compared: a sequence
            # of another type is not the sequence that it names.
            problems.append("REJECTED_JOURNAL_BROKEN: the journal predecessor of a record "
                            "is not a strict head")
            return [], None, None, "unresolved"
        if predecessor != previous:
            problems.append("REJECTED_JOURNAL_BROKEN: the journal head is not connected")
            return [], None, None, "unresolved"
        if "detail" not in record or not isinstance(record.get("detail"), dict):
            # The detail of an event is an object: a record without one is
            # broken and it is never read as an empty detail.
            problems.append("REJECTED_JOURNAL_BROKEN: the detail of a journal record "
                            "is not an object")
            return [], None, None, "unresolved"
        detail = record["detail"]
        action = record.get("action")
        # The presence of a field is proved before its type and its value:
        # a missing fact is not a fact of another type and it is never
        # completed by a default.
        if action == "run-terminal":
            required, label = TERMINAL_DETAIL_REQUIRED, "terminal"
        elif action == "run-no-child":
            required, label = NO_CHILD_DETAIL_REQUIRED, "no child"
        elif action == "run-admitted":
            required, label = ADMISSION_DETAIL_REQUIRED, "admission"
        else:
            required, label = (), str(action)
        for field in required:
            if field not in detail:
                problems.append("REJECTED_JOURNAL_BROKEN: the %s of a %s event is missing"
                                % (field, label))
                return [], None, None, "unresolved"
        if action == "run-terminal":
            # The generation of a run is always a strict integer: it is not
            # an exit and it is never unknown.
            if not _is_strict_int(detail.get("generation")):
                problems.append("REJECTED_JOURNAL_BROKEN: the generation of a terminal event "
                                "is not an integer")
                return [], None, None, "unresolved"
            broken = False
            for field in ("inner_exit", "outer"):
                value = detail.get(field)
                if _is_strict_int(value):
                    continue
                if value is None:
                    honesty = unqualified_terminal_problems(detail)
                    if not honesty:
                        # A terminal of a run that never qualified may carry
                        # an exit that could not be observed and a wait that
                        # failed: that is an explicit fact of the contract
                        # and not a broken history.  The shape of that
                        # terminal is exact and the producer is honest about
                        # it: the metadata is false, the resource is one of
                        # the states that it really reports, the wait is
                        # known or the wait itself failed, and a failed wait
                        # comes with an unsettled resource.  Such a terminal
                        # never publishes and it never carries a receipt.  A
                        # run-no-child carries a different detail and is not
                        # asked for that shape.
                        continue
                    # The terminal reports an unknown exit or an unknown wait
                    # and it reports it dishonestly: the reasons are named
                    # beside the shape.
                    problems.append("REJECTED_JOURNAL_BROKEN: the %s of a terminal event "
                                    "is not an integer" % field)
                    for reason in honesty:
                        problems.append("REJECTED_JOURNAL_BROKEN: %s" % reason)
                    broken = True
                    break
                problems.append("REJECTED_JOURNAL_BROKEN: the %s of a terminal event "
                                "is not an integer" % field)
                broken = True
                break
            if broken:
                return [], None, None, "unresolved"
            # The identity of the run and the report of the producer are
            # facts of the run itself: they are proved without reading any
            # release and before this record is compared with any other one.
            before_shape = len(problems)
            for problem in run_identity_shape_problems(detail, "a terminal event"):
                problems.append("REJECTED_JOURNAL_BROKEN: %s" % problem)
            for problem in run_terminal_shape_problems(detail, "a terminal event"):
                problems.append("REJECTED_JOURNAL_BROKEN: %s" % problem)
            if len(problems) > before_shape:
                return [], None, None, "unresolved"
        elif action == "run-no-child":
            # The run of a terminal that never had a child is a real run:
            # it is an identifier of the frozen syntax, never a null, a
            # space, an empty string or another type.
            no_child_run = detail.get("run_id")
            if not is_safe_basename(no_child_run):
                problems.append("REJECTED_JOURNAL_BROKEN: the run of a no child terminal "
                                "is not a valid run")
                return [], None, None, "unresolved"
        elif action == "run-admitted":
            for field in ADMISSION_DETAIL_INTS:
                if not _is_strict_int(detail[field]):
                    problems.append("REJECTED_JOURNAL_BROKEN: the %s of an admission event "
                                    "is not an integer" % field)
                    return [], None, None, "unresolved"
            # The identity of the published run is a fact of the run itself:
            # it is proved without reading any release and before this proof
            # is compared with the terminal that it binds.
            before_shape = len(problems)
            for problem in run_identity_shape_problems(detail, "an admission event"):
                problems.append("REJECTED_JOURNAL_BROKEN: %s" % problem)
            if len(problems) > before_shape:
                return [], None, None, "unresolved"
            # The nested anchor of a publication is the identity of the
            # terminal that it publishes: it is an object with a real event
            # id and a strict sequence, it agrees with the flat fields of
            # the same event and it names a committed terminal of the same
            # run that really qualified.
            anchor = detail.get("terminal_anchor")
            if not isinstance(anchor, dict):
                problems.append("REJECTED_JOURNAL_BROKEN: the terminal anchor of an "
                                "admission event is not an object")
                return [], None, None, "unresolved"
            anchor_event = anchor.get("event_id")
            anchor_sequence = anchor.get("sequence")
            if not isinstance(anchor_event, str) or not anchor_event:
                problems.append("REJECTED_JOURNAL_BROKEN: the terminal anchor of an "
                                "admission event names no event")
                return [], None, None, "unresolved"
            if not _is_strict_int(anchor_sequence):
                problems.append("REJECTED_JOURNAL_BROKEN: the terminal anchor of an "
                                "admission event has no strict sequence")
                return [], None, None, "unresolved"
            if anchor_event != detail.get("terminal_event_id"):
                problems.append("REJECTED_JOURNAL_BROKEN: the terminal anchor of an "
                                "admission event names another event")
                return [], None, None, "unresolved"
            if anchor_sequence != detail.get("terminal_sequence"):
                problems.append("REJECTED_JOURNAL_BROKEN: the terminal anchor of an "
                                "admission event names another sequence")
                return [], None, None, "unresolved"
            published = None
            for earlier in prefix:
                if earlier.get("event_id") == anchor_event:
                    published = earlier
                    break
            if published is not None and published.get("sequence") != anchor_sequence:
                # The anchor and the event that it names are the same fact:
                # the sequence of the one is the sequence of the other.
                problems.append("REJECTED_JOURNAL_BROKEN: the terminal anchor of an "
                                "admission event names another sequence")
                return [], None, None, "unresolved"
            if published is None or published.get("action") != "run-terminal":
                problems.append("REJECTED_JOURNAL_BROKEN: the admission event does not "
                                "bind a committed run terminal")
                return [], None, None, "unresolved"
            published_detail = published.get("detail")
            published_detail = published_detail if isinstance(published_detail, dict) else {}
            if published_detail.get("run_id") != detail.get("run_id"):
                problems.append("REJECTED_JOURNAL_BROKEN: the admission event binds a "
                                "terminal of another run")
                return [], None, None, "unresolved"
            if published_detail.get("metadata_ok") is not True:
                problems.append("REJECTED_JOURNAL_BROKEN: the terminal that the admission "
                                "event binds does not certify its metadata")
                return [], None, None, "unresolved"
            if published_detail.get("resource_status") != "CLEAN":
                problems.append("REJECTED_JOURNAL_BROKEN: the terminal that the admission "
                                "event binds is not clean")
                return [], None, None, "unresolved"
            # The admission carries the complete identity of the run that it
            # publishes: the terminal that it binds is the terminal of that
            # very run and not the terminal of another one.
            identity_problems = run_identity_problems(
                published_detail, detail, "the admission event")
            if identity_problems:
                problems.append("REJECTED_JOURNAL_BROKEN: %s" % identity_problems[0])
                return [], None, None, "unresolved"
            # The admission is the proof of a committed publication and it
            # carries a declaration of the receipt: the declaration is
            # proved by its shape here and the real bytes of the receipt
            # are proved by the per run stage that reads it.
            declaration = receipt_declaration_problems(
                detail.get("receipt"), detail.get("run_id"), "an admission event")
            if declaration:
                problems.append("REJECTED_JOURNAL_BROKEN: %s" % declaration[0])
                return [], None, None, "unresolved"
            if not _is_digest(detail.get("receipt_sha256")):
                problems.append("REJECTED_JOURNAL_BROKEN: the receipt digest of an "
                                "admission event is not a digest")
                return [], None, None, "unresolved"
        if not isinstance(record.get("detail", {}), dict):
            # The detail of an event is an object: a record that carries
            # something else is broken and is never read as a fact.
            problems.append("REJECTED_JOURNAL_BROKEN: a journal record has no object detail")
            return [], None, None, "unresolved"
        previous = {"sequence": sequence, "event_id": event_id}
        prefix.append(record)
        expected += 1
    if len(prefix) != head["sequence"]:
        problems.append("REJECTED_JOURNAL_BROKEN: the journal does not reach the committed head")
        return [], None, None, "unresolved"
    if head["sequence"] > 0 and head.get("event_id") is None:
        problems.append("REJECTED_JOURNAL_BROKEN: the committed head names no event")
        return [], None, None, "unresolved"
    if head.get("event_id") is not None:
        if not prefix or prefix[-1].get("event_id") != head.get("event_id"):
            problems.append("REJECTED_JOURNAL_BROKEN: the committed head names another event")
            return [], None, None, "unresolved"
    # Every committed late cancellation of that prefix is proved here: the
    # terminal that it names, the request that the state really keeps and
    # the eligibility of that terminal.  The proof runs after the head is
    # proved, so that a line beyond the head is not taken for a committed
    # cancellation: it is refused as the tail that it is.
    for problem in late_cancel_problems(
            prefix, (state or {}).get("late_cancel_requests"), head["sequence"]):
        problems.append("REJECTED_JOURNAL_BROKEN: %s" % problem)
    if problems:
        return [], None, None, "unresolved"
    anchor_problems = check_slot_anchor(state, prefix)
    if anchor_problems:
        for problem in anchor_problems:
            problems.append("REJECTED_UNSTABLE_AUTHORITY: %s" % problem)
        return [], None, None, "unresolved"
    return prefix, state, state_digest, "usable"


def check_run_identity(detail, expected, slot_id, label, problems):
    """Every identity field of a run must agree with the evidence."""
    if not isinstance(detail, dict):
        problems.append("%s: the %s event has no detail" % (slot_id, label))
        return
    for field in sorted(expected):
        if detail.get(field) != expected[field]:
            problems.append(
                "%s: the %s event does not carry %s" % (slot_id, label, field)
            )


def check_admission_event(history, receipt, receipt_digest, expected, slot_id, problems,
                          receipt_path, root):
    """Exactly one committed run-admitted event publishes this terminal and receipt.

    The receipt path of this run is a required argument: the admission event
    has to name the receipt that was really read, and a check that nobody
    passes is no check at all.
    """
    receipt_sequence = receipt.get("sequence")
    if not _is_strict_int(receipt_sequence):
        # The sequence of the receipt is compared with the sequences of the
        # history: it is a strict integer before it is compared at all.
        problems.append("%s: the receipt sequence is not an integer" % slot_id)
        return None
    admitted = [record for record in history
                if record.get("action") == "run-admitted"
                and (record.get("detail") or {}).get("run_id") == receipt.get("run_id")]
    if not admitted:
        problems.append("%s: no committed run-admitted event publishes this run" % slot_id)
        return None
    if len(admitted) > 1:
        problems.append("%s: more than one run-admitted event publishes this run" % slot_id)
        return None
    event = admitted[0]
    detail = event.get("detail") or {}
    # The terminal anchor of the publication is the sequence of the terminal
    # that it publishes: it is a strict integer before it is compared with
    # the sequence of the receipt.
    if not _is_strict_int(detail.get("terminal_sequence")):
        problems.append("%s: the terminal sequence of the admission is not an integer" % slot_id)
    check_run_identity(detail, expected, slot_id, "admission", problems)
    if detail.get("terminal_event_id") != receipt.get("event_id"):
        problems.append("%s: the admission event does not bind the receipt terminal event" % slot_id)
    if detail.get("terminal_sequence") != receipt.get("sequence"):
        problems.append("%s: the admission event does not bind the receipt sequence" % slot_id)
    if event.get("sequence", 0) <= receipt.get("sequence", 0):
        problems.append("%s: the admission event is not later than the terminal event" % slot_id)
    if detail.get("receipt_sha256") != receipt_digest:
        problems.append("%s: the admission event does not bind the receipt digest" % slot_id)
    if not same_path(root, detail.get("receipt"), str(receipt_path)):
        problems.append("%s: the admission event does not name the receipt of this run" % slot_id)
    # Only a late cancellation of this very terminal may stand between the
    # terminal and the publication.
    for record in history:
        sequence = record.get("sequence")
        if not isinstance(sequence, int) or sequence <= receipt.get("sequence", 0):
            continue
        if sequence >= event.get("sequence", 0):
            break
        if record.get("action") != "request-cancel-already-terminal":
            problems.append(
                "%s: an event between the terminal and the publication is another kind" % slot_id
            )
            continue
        if (record.get("detail") or {}).get("terminal_event_id") != receipt.get("event_id"):
            problems.append(
                "%s: a late cancellation in the window belongs to another terminal" % slot_id
            )
        late_sequence = (record.get("detail") or {}).get("terminal_sequence")
        if not _is_strict_int(late_sequence):
            # The anchor sequence of the late cancellation is a strict
            # integer before it is compared: a float or a string never passes
            # the same anchor gate as the integer it would be equal to.
            problems.append(
                "%s: a late cancellation in the window names no strict sequence" % slot_id
            )
            continue
        if late_sequence != receipt.get("sequence"):
            problems.append(
                "%s: a late cancellation in the window names another sequence" % slot_id
            )
        if (record.get("detail") or {}).get("run_id") != receipt.get("run_id"):
            problems.append(
                "%s: a late cancellation in the window belongs to another run" % slot_id
            )
    return event


def check_stage_release(root, alias, evidence, release, release_path, release_sha, problems,
                        release_raw=None):
    """Verify the stage release named by the packet against the trusted root.

    The stage release is read exactly once and the digest and the parsed
    document belong to the very same bytes.  The SELF alias is the trusted
    root itself: its bytes were already read and verified by the entry, so
    the release is never read a second time.
    """
    before = len(problems)
    approved = approved_stage_entry(release, release_path, release_sha, alias)
    if approved is None:
        problems.append("REJECTED_UNAPPROVED_STAGE_RELEASE: alias %s is not approved" % alias)
        return None, None
    claimed = evidence.get("stage_release")
    if not isinstance(claimed, dict):
        problems.append("evidence %s has no stage_release block" % evidence.get("slot_id"))
        return None, None
    if claimed.get("sha256") != approved.get("sha256"):
        problems.append(
            "REJECTED_UNAPPROVED_STAGE_RELEASE: %s cites sha %s, approved %s"
            % (alias, claimed.get("sha256"), approved.get("sha256"))
        )
        return None, None
    if not same_path(root, claimed.get("path"), approved.get("path")):
        problems.append(
            "REJECTED_UNAPPROVED_STAGE_RELEASE: %s cites path %s, approved %s"
            % (alias, claimed.get("path"), approved.get("path"))
        )
        return None, None
    if alias == "SELF":
        # The stage of the SELF alias is the trusted root itself: the bytes
        # that the entry already read and verified are its document and its
        # digest.
        if release_raw is None:
            problems.append("REJECTED_UNAPPROVED_STAGE_RELEASE: the release bytes are unknown")
            return None, None
        raw = release_raw
        stage_sha = release_sha
    else:
        stage_path = resolve(root, approved.get("path"))
        if stage_path is None or not stage_path.is_file():
            problems.append("approved stage release file is missing: %s" % approved.get("path"))
            return None, None
        # The stage release is read exactly once: the parsed document and the
        # digest belong to the very same bytes.
        try:
            raw, _identity = read_constrained_bytes(stage_path)
        except OSError as error:
            problems.append("approved stage release cannot be read: %s (%s)"
                            % (approved.get("path"), unreadable_reason(error)))
            return None, None
        stage_sha = hashlib.sha256(raw).hexdigest()
        if stage_sha != approved.get("sha256"):
            problems.append("approved stage release digest mismatch: %s" % approved.get("path"))
            return None, None
    try:
        stage = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        problems.append("stage release is not readable JSON: %s" % approved.get("path"))
        return None, None
    if not isinstance(stage, dict):
        problems.append("stage release is not a JSON object: %s" % approved.get("path"))
        return None, None
    if stage.get("phase") != approved.get("phase"):
        problems.append("approved stage release phase mismatch: %s" % approved.get("path"))
    if stage.get("recorded_source") != approved.get("recorded_source"):
        problems.append(
            "approved stage release recorded_source differs from the final ticket: %s"
            % approved.get("path")
        )
    if stage.get("protected_inputs") != approved.get("protected_inputs"):
        problems.append(
            "approved stage release protected_inputs differ from the final ticket: %s"
            % approved.get("path")
        )
    if stage.get("recorded_source") != release.get("recorded_source"):
        problems.append(
            "stage release source set differs from the final release: %s" % approved.get("path")
        )
    recorder = stage.get("recorder") or {}
    if isinstance(recorder.get("path"), str) and isinstance(recorder.get("sha256"), str):
        recorder_file = Path(root) / recorder["path"]
        if not recorder_file.is_file():
            problems.append("stage release recorder is missing: %s" % recorder["path"])
        else:
            # The pinned source is read once: its digest belongs to the bytes
            # that were read.
            try:
                # The recorder is a derived file of this project: it is read
                # through the directories of the project and never through a
                # link that points outside of it.
                recorder_raw, _identity = read_constrained_bytes(recorder_file, base=root)
            except OSError as error:
                # The facts of that failure are kept: the first error and the
                # failure of the cleanup of the descriptors, with their
                # phase and their errno.
                problems.append("stage release recorder cannot be read: %s (%s)"
                                % (recorder["path"], unreadable_reason(error)))
            else:
                if hashlib.sha256(recorder_raw).hexdigest() != recorder["sha256"]:
                    problems.append("stage release recorder digest mismatch: %s"
                                    % recorder["path"])
    state_root = stage.get("state_root")
    if not isinstance(state_root, str) or not os.path.isabs(state_root):
        problems.append("stage release has no absolute artefact root")
    elif not canonical_within(project_artefact_root(root), state_root):
        problems.append(
            "stage release artefact root is outside the project artefact area: %s" % state_root
        )
    if not isinstance(stage.get("commands"), dict) or not stage["commands"]:
        problems.append("stage release has no commands")
    if not isinstance(stage.get("capture_allocations"), list):
        problems.append("stage release has no capture allocations")
    if len(problems) > before:
        # The stage of this slot is broken: nothing below it is read.
        return None, None
    return stage, stage_sha


def check_slot_chain(case_id, evidence, slot, stage, problems):
    """The slot must agree with the stage allocation on every binding field.

    Every binding field is checked before anything below this layer is read.
    A slot that disagrees with the allocation on any field ends the branch:
    the capture, the sidecar, the credential and the receipt of that slot
    are never read.
    """
    before = len(problems)
    slot_id = evidence.get("slot_id")
    if slot.get("approved_stage_release") != evidence.get("approved_stage_release"):
        problems.append("%s: the slot names another stage alias" % slot_id)
    if not is_safe_basename(evidence.get("capture_basename")):
        problems.append("%s: the capture basename is not a safe name" % slot_id)
    if not is_safe_basename(evidence.get("run_id")):
        problems.append("%s: the run id is not a safe name" % slot_id)
    allocations = [
        allocation for allocation in (stage.get("capture_allocations") or [])
        if allocation.get("basename") == evidence.get("capture_basename")
    ]
    if not allocations:
        problems.append(
            "%s: capture %s is not allocated by the stage release"
            % (slot_id, evidence.get("capture_basename"))
        )
        return None
    allocation = allocations[0]
    if allocation.get("command_id") != evidence.get("command_id"):
        problems.append("%s: the allocation belongs to another command" % slot_id)
    if allocation.get("run_id") != evidence.get("run_id"):
        problems.append("%s: the allocation belongs to another run" % slot_id)
    if case_id not in (allocation.get("case_ids") or []):
        problems.append("%s: the allocation does not cover this case" % slot_id)
    if allocation.get("phase") and allocation["phase"] != stage.get("phase"):
        problems.append("%s: the allocation belongs to another phase" % slot_id)
    if len(problems) > before:
        # The allocation of this slot is broken: nothing below it is read.
        return None
    return allocation


def _epoch_value(epoch, *names):
    for name in names:
        if epoch.get(name) is not None:
            return epoch[name]
    return None


def check_sidecar(root, evidence, stage, stage_sha, capture_result, problems):
    """The sidecar is read only at its derived location and must close the chain.

    Every fact of the sidecar is checked before anything below it is read: a
    sidecar that is refused ends the branch and neither the credential nor
    the receipt of that run is read.
    """
    before = len(problems)
    slot_id = evidence.get("slot_id")
    expected_path = derive_sidecar_path(stage, evidence.get("run_id"))
    declared = evidence.get("sidecar")
    if not isinstance(declared, str) or declared == "":
        problems.append("%s: no sidecar path in the evidence" % slot_id)
        return None, None
    if not same_path(root, declared, str(expected_path)):
        problems.append(
            "%s: the sidecar path is not the derived location %s" % (slot_id, expected_path)
        )
        return None, None
    if not canonical_within(stage_artefact_root(stage), expected_path):
        problems.append("%s: the sidecar path escapes the artefact root" % slot_id)
        return None, None
    if not expected_path.is_file():
        problems.append("%s: sidecar is missing (%s)" % (slot_id, expected_path))
        return None, None
    sidecar, sidecar_digest = load_json_and_digest(expected_path, "sidecar", problems,
                                                   base=root)
    if not isinstance(sidecar, dict):
        problems.append("%s: the sidecar is not a JSON object" % slot_id)
        return None, None
    layer = sidecar.get("evidence_layer")
    phase = stage.get("phase")
    # The approved phase decides the format of its own sidecar: the bootstrap
    # phase is witnessed by the fixed observer and the runtime phase by the
    # runner.  The two formats are never interchangeable and no historical
    # original is ever converted.
    if phase == "BOOTSTRAP_CODE":
        expected_format = BOOTSTRAP_SIDECAR_FORMAT
    else:
        expected_format = SIDECAR_FORMAT
    if sidecar.get("format") != expected_format:
        problems.append("%s: the sidecar uses an unsupported %s format: %s"
                        % (slot_id, phase, sidecar.get("format")))
        return None, None
    if sidecar.get("run_id") != evidence.get("run_id"):
        problems.append("%s: sidecar run_id does not match the slot" % slot_id)
    if sidecar.get("command_id") != evidence.get("command_id"):
        problems.append("%s: sidecar command_id does not match the slot" % slot_id)
    if sidecar.get("capture_basename") != evidence.get("capture_basename"):
        problems.append("%s: sidecar capture does not match the slot" % slot_id)
    if sidecar.get("release_sha256") != stage_sha:
        problems.append("%s: sidecar is not bound to the stage release" % slot_id)
    if phase == "BOOTSTRAP_CODE":
        if layer not in BOOTSTRAP_LAYERS:
            problems.append(
                "%s: bootstrap slot needs a BOOTSTRAP sidecar, found %s" % (slot_id, layer)
            )
        if evidence.get("level") not in ("D0", "D1"):
            problems.append(
                "%s: bootstrap evidence must sit on a D0/D1 level, found %s"
                % (slot_id, evidence.get("level"))
            )
    elif phase == "TOOL_RUNTIME":
        if layer not in TOOL_RUNTIME_LAYERS:
            problems.append(
                "%s: tool runtime slot needs a TOOL_RUNTIME sidecar, found %s" % (slot_id, layer)
            )
        if evidence.get("level") != "TOOL_RUNTIME":
            problems.append(
                "%s: tool runtime evidence must sit on the TOOL_RUNTIME level, found %s"
                % (slot_id, evidence.get("level"))
            )
    else:
        problems.append("%s: unsupported stage phase %s" % (slot_id, phase))
    if sidecar.get("source_pre") != stage.get("recorded_source"):
        problems.append("%s: sidecar source pre values differ from the stage release" % slot_id)
    if sidecar.get("protected_pre") != stage.get("protected_inputs"):
        problems.append("%s: sidecar protected pre values differ from the stage release" % slot_id)
    if sidecar.get("source_post") != stage.get("recorded_source"):
        problems.append("%s: sidecar source post values differ from the approved release"
                        % slot_id)
    if sidecar.get("protected_post") != stage.get("protected_inputs"):
        problems.append("%s: sidecar protected post values differ from the approved release"
                        % slot_id)
    if sidecar.get("source_post") != observed_rows(root, stage.get("recorded_source"),
                                                   "recorded source", problems):
        problems.append("%s: sidecar source post values are not the current files" % slot_id)
    if sidecar.get("protected_post") != observed_rows(root, stage.get("protected_inputs"),
                                                      "protected input", problems):
        problems.append("%s: sidecar protected post values are not the current files" % slot_id)
    if sidecar.get("resource_status") != "CLEAN":
        problems.append(
            "%s: sidecar resource status is %s, an unsettled resource holds the responsibility"
            % (slot_id, sidecar.get("resource_status"))
        )
    cleanup = sidecar.get("cleanup_source")
    if not isinstance(cleanup, dict):
        problems.append("%s: sidecar has no cleanup source" % slot_id)
    else:
        for field in ("kind", "pgid", "observed_members", "undeterminable_entries", "scanned_at"):
            if field not in cleanup:
                problems.append("%s: sidecar cleanup source lacks %s" % (slot_id, field))
        if cleanup.get("undeterminable_entries"):
            problems.append("%s: sidecar cleanup source could not determine the group" % slot_id)
        if cleanup.get("observed_members"):
            problems.append("%s: sidecar cleanup source still sees group members" % slot_id)
    epoch = sidecar.get("recorder_epoch")
    if not isinstance(epoch, dict):
        epoch = sidecar.get("epoch")
    if not isinstance(epoch, dict):
        problems.append("%s: the sidecar carries no recorder epoch" % slot_id)
    else:
        if phase == "BOOTSTRAP_CODE":
            # The fixed observer writes the epoch of the recorder itself and
            # no identity flag: the shape of its own schema is the rule.
            pass
        elif epoch.get("identity_verified") is not True:
            problems.append("%s: the recorder epoch is not verified" % slot_id)
        for label, names in (("pid", ("pid",)), ("start_ticks", ("start_ticks",)),
                             ("session", ("session", "sid")), ("group", ("group", "pgid"))):
            if _epoch_value(epoch, *names) in (None, ""):
                problems.append("%s: the recorder epoch lacks %s" % (slot_id, label))
    if sidecar.get("boot_id") in (None, "") and _epoch_value(epoch or {}, "boot_id") in (None, ""):
        problems.append("%s: the sidecar carries no boot identity" % slot_id)
    # The cleanup fact, the epoch and the boot identity are one observation:
    # they may not disagree about the group, the parent or the boot.
    if isinstance(cleanup, dict) and isinstance(epoch, dict):
        group = _epoch_value(epoch, "group", "pgid")
        if group is not None and cleanup.get("pgid") is not None \
                and cleanup.get("pgid") != group:
            problems.append(
                "%s: the sidecar cleanup group differs from the recorder epoch" % slot_id
            )
        boot = _epoch_value(epoch, "boot_id")
        if boot is not None and sidecar.get("boot_id") is not None \
                and sidecar.get("boot_id") != boot:
            problems.append(
                "%s: the sidecar boot identity differs from the recorder epoch" % slot_id
            )
        wrapper = sidecar.get("wrapper_epoch")
        if isinstance(wrapper, dict) and wrapper.get("pid") is not None \
                and epoch.get("ppid") is not None and epoch.get("ppid") != wrapper.get("pid"):
            problems.append(
                "%s: the recorder parent differs from the wrapper of this run" % slot_id
            )
    if phase == "BOOTSTRAP_CODE":
        # The fixed observer writes the epoch of the recorder itself: its
        # session and its group are its own pid, its identity was read
        # without an error and its cleanup is the one named kind.  The
        # bootstrap observation has no owner and no generation: the fixed
        # observer never writes them.
        observer_epoch = sidecar.get("epoch")
        if not isinstance(observer_epoch, dict):
            problems.append("%s: the bootstrap observation carries no epoch" % slot_id)
        else:
            pid = observer_epoch.get("pid")
            if not isinstance(pid, int) or isinstance(pid, bool):
                problems.append("%s: the bootstrap epoch names no recorder pid" % slot_id)
            else:
                for field, label in (("sid", "session"), ("pgid", "group")):
                    if observer_epoch.get(field) != pid:
                        problems.append(
                            "%s: the bootstrap epoch %s is not the recorder pid"
                            % (slot_id, label))
            for field in ("start_ticks", "ppid"):
                value = observer_epoch.get(field)
                if not isinstance(value, int) or isinstance(value, bool):
                    problems.append("%s: the bootstrap epoch has no %s" % (slot_id, field))
        if sidecar.get("identity_error") is not None:
            problems.append(
                "%s: the bootstrap observation reports an identity error: %s"
                % (slot_id, sidecar.get("identity_error"))
            )
        if not isinstance(sidecar.get("boot_id"), str) or not sidecar.get("boot_id"):
            problems.append("%s: the bootstrap observation carries no boot identity" % slot_id)
        observer_cleanup = sidecar.get("cleanup_source")
        if not isinstance(observer_cleanup, dict):
            problems.append("%s: the bootstrap observation has no cleanup source" % slot_id)
        else:
            if observer_cleanup.get("kind") != BOOTSTRAP_CLEANUP_KIND:
                problems.append(
                    "%s: the bootstrap observation cleanup kind is %s"
                    % (slot_id, observer_cleanup.get("kind"))
                )
            cleanup_pgid = observer_cleanup.get("pgid")
            if not isinstance(cleanup_pgid, int) or isinstance(cleanup_pgid, bool):
                # A cleanup that names no group is not compared and not
                # accepted either: the observer always writes the group.
                problems.append(
                    "%s: the bootstrap cleanup names no recorder group" % slot_id
                )
            elif isinstance(observer_epoch, dict) \
                    and cleanup_pgid != observer_epoch.get("pid"):
                problems.append(
                    "%s: the bootstrap cleanup group is not the recorder pid" % slot_id
                )
    else:
        # The runtime sidecar is written by the runner: it names its owner,
        # its generation and the wrapper that started it.
        if sidecar.get("owner_task") != stage.get("owner_task"):
            problems.append("%s: the sidecar belongs to another owner" % slot_id)
        # The generation is an integer of the contract: it is refused where it
        # is found and never compared as a loose value.
        if "generation" in sidecar and not _is_strict_int(sidecar.get("generation")):
            problems.append("%s: the sidecar generation is not an integer" % slot_id)
        elif sidecar.get("generation") != stage.get("generation"):
            problems.append("%s: the sidecar belongs to another generation" % slot_id)
        wrapper = sidecar.get("wrapper_epoch")
        if not isinstance(wrapper, dict) or wrapper.get("complete") is not True:
            problems.append("%s: the sidecar has no complete wrapper epoch" % slot_id)
        else:
            # The wrapper epoch is the whole identity of the process that
            # started the recorder: every field of it is a strict integer and
            # a boolean is never an integer.
            for field, names in (("pid", ("pid",)), ("start_ticks", ("start_ticks",)),
                                 ("parent", ("ppid",)),
                                 ("session", ("session", "sid")),
                                 ("group", ("group", "pgid"))):
                value = _epoch_value(wrapper, *names)
                if not isinstance(value, int) or isinstance(value, bool):
                    problems.append(
                        "%s: the wrapper epoch %s is not an integer" % (slot_id, field))
            missing = wrapper.get("missing", "ABSENT")
            if not isinstance(missing, list):
                # The wrapper epoch names what it could not observe: the
                # field is a list of names and it is empty when nothing was
                # missing.  A field that is not there is not a list.
                problems.append(
                    "%s: the wrapper epoch does not name its missing fields as a list"
                    % slot_id)
            elif missing:
                problems.append(
                    "%s: the wrapper epoch reports %s as missing" % (slot_id, missing))
            if not isinstance(wrapper.get("boot_id"), str) or not wrapper.get("boot_id"):
                problems.append("%s: the wrapper epoch carries no boot identity" % slot_id)
            boot = _epoch_value(epoch or {}, "boot_id")
            if boot is not None and wrapper.get("boot_id") is not None \
                    and boot != wrapper.get("boot_id"):
                problems.append(
                    "%s: the wrapper boot identity differs from the recorder epoch" % slot_id
                )
    if sidecar.get("metadata_ok") is not True:
        problems.append(
            "%s: the sidecar does not certify the metadata of its own run" % slot_id
        )
    outer = sidecar.get("recorder_wait_returncode")
    inner = sidecar.get("inner_exit")
    if not isinstance(outer, int) or isinstance(outer, bool):
        problems.append("%s: sidecar has no recorder wait return code" % slot_id)
    elif outer < 0:
        problems.append(
            "%s: the recorder itself was ended by a signal; the inner exit cannot be inferred"
            % slot_id
        )
    if not isinstance(inner, int) or isinstance(inner, bool):
        problems.append("%s: sidecar has no inner exit" % slot_id)
    elif isinstance(outer, int) and not isinstance(outer, bool) and outer >= 0:
        if outer != (inner & 255):
            problems.append(
                "%s: recorder outer exit %s does not encode inner exit %s"
                % (slot_id, outer, inner)
            )
    # The sidecar closes the chain to the original capture in every layer: the
    # inner exit it claims is the inner exit the capture really recorded.  A
    # capture that cannot prove its inner exit is never washed into a default.
    actual_inner = capture_result.get("inner_exit_actual") if isinstance(capture_result, dict) else None
    if not isinstance(actual_inner, int) or isinstance(actual_inner, bool):
        problems.append(
            "%s: the original capture has no verified inner exit, so the sidecar cannot be "
            "closed against it" % slot_id
        )
    elif isinstance(inner, int) and not isinstance(inner, bool) and inner != actual_inner:
        problems.append(
            "%s: sidecar inner exit %s differs from the original capture exit %s"
            % (slot_id, inner, actual_inner)
        )
    # The outer exit must agree with the wait fact the sidecar itself recorded.
    # The bootstrap and the tool runtime layers carry that fact in the same
    # cleanup field, but a missing wait fact is reported as such and never as
    # an inner exit problem.
    waited = cleanup.get("waited_returncode") if isinstance(cleanup, dict) else None
    if not isinstance(waited, int) or isinstance(waited, bool):
        problems.append(
            "%s: sidecar cleanup source has no waited return code" % slot_id
        )
    elif isinstance(outer, int) and not isinstance(outer, bool) and outer >= 0 and outer != waited:
        problems.append(
            "%s: recorder outer exit %s differs from the waited return code %s"
            % (slot_id, outer, waited)
        )
    # The sidecar closes the chain to the original capture in every layer:
    # the bytes it claims are the bytes that were really read.
    if isinstance(capture_result, dict):
        if sidecar.get("capture_digests") != capture_result.get("capture_digests"):
            problems.append(
                "%s: the sidecar is not bound to the actual bytes of the original pieces"
                % slot_id
            )
    if len(problems) > before:
        # The sidecar of this run is refused: the credential and the receipt
        # below it are never read.
        return None, None
    return sidecar, sidecar_digest


def check_capture(root, evidence, stage, allocation, problems):
    """The six original recorder pieces, read only at the derived location.

    The semantics of the originals are checked before anything below this
    layer is read: a capture that does not agree with the approved command
    ends the branch and no sidecar, credential or receipt is read.
    """
    before = len(problems)
    slot_id = evidence.get("slot_id")
    if allocation is None:
        return None
    recorder_dir, capture_base = derive_capture_paths(root, stage, allocation)
    declared = evidence.get("command_capture")
    if not isinstance(declared, str) or declared == "":
        problems.append("%s: no capture path in the evidence" % slot_id)
        return None
    if not same_path(root, declared, str(capture_base)):
        problems.append(
            "%s: the capture path is not the derived location %s" % (slot_id, capture_base)
        )
        return None
    if not canonical_within(recorder_dir, capture_base):
        problems.append("%s: the capture path escapes the recorder directory" % slot_id)
        return None
    paths = {suffix: Path(str(capture_base) + suffix) for suffix in CAPTURE_SUFFIXES}
    # Every piece must really stay inside the recorder directory.  A piece that
    # is a link out of it is refused before a single byte is read.
    for suffix, path in sorted(paths.items()):
        if not canonical_within(recorder_dir, path):
            problems.append(
                "%s: the capture piece %s escapes the recorder directory" % (slot_id, suffix)
            )
            return None
    # Every suffix is a real piece of this capture: a dangling piece is an
    # occupant, not an absence.  Each piece is read exactly once and the very
    # same bytes are parsed and digested.
    raw = {}
    missing = []
    unreadable = {}
    for suffix, path in sorted(paths.items()):
        presence, occupancy_error = path_presence_detail(path)
        if presence == "absent":
            missing.append(suffix)
            continue
        if presence != "present":
            # The occupancy of the piece could not be observed: it is not a
            # missing piece and it is not a present one either.  The facts of
            # the syscall that failed are kept.
            unreadable[suffix] = ("the occupancy of the piece is %s: %s"
                                   % (presence, occupancy_reason(occupancy_error)))
            continue
        try:
            raw[suffix], _identity = read_constrained_bytes(path, base=root)
        except OSError as error:
            # A piece that is there but that cannot be read is not a missing
            # piece: the facts of that failure are kept.
            unreadable[suffix] = unreadable_reason(error)
    for suffix in missing:
        problems.append("%s: capture piece %s is missing" % (slot_id, suffix))
    for suffix in sorted(unreadable):
        problems.append("%s: capture piece %s is unreadable: %s"
                        % (slot_id, suffix, unreadable[suffix]))
    if missing or unreadable:
        return None
    digests = {suffix: hashlib.sha256(raw[suffix]).hexdigest() for suffix in CAPTURE_SUFFIXES}
    claim = load_json_bytes(raw[".claim.json"], "claim", problems)
    command_record = load_json_bytes(raw[".cmd.json"], "cmd", problems)
    inputs = load_json_bytes(raw[".inputs.json"], "inputs", problems)
    result = load_json_bytes(raw[".result.json"], "result", problems)
    if not isinstance(claim, dict):
        problems.append("%s: the capture claim is not a JSON object" % slot_id)
        claim = {}
    if not isinstance(command_record, dict):
        problems.append("%s: the capture cmd is not a JSON object" % slot_id)
        command_record = {}
    if not isinstance(inputs, dict):
        problems.append("%s: the capture inputs are not a JSON object" % slot_id)
        inputs = {}
    if not isinstance(result, dict):
        problems.append("%s: the capture result is not a JSON object" % slot_id)
        result = {}
    command = (stage.get("commands") or {}).get(evidence.get("command_id"))
    if not isinstance(command, dict):
        problems.append(
            "%s: command %s is not part of the stage release"
            % (slot_id, evidence.get("command_id"))
        )
        return None
    if command.get("expected_inner_exit") != evidence.get("expected_inner_exit"):
        problems.append(
            "%s: the slot exit %s does not match the command exit %s"
            % (slot_id, evidence.get("expected_inner_exit"), command.get("expected_inner_exit"))
        )
    if claim.get("runner_version") != RECORDER_RUNNER_VERSION:
        problems.append("%s: claim runner_version is not %d" % (slot_id, RECORDER_RUNNER_VERSION))
    if claim.get("name") != evidence.get("capture_basename"):
        problems.append("%s: claim name does not match the capture" % slot_id)
    if claim.get("argv") != command.get("argv"):
        problems.append("%s: claim argv does not match the approved command" % slot_id)
    if command_record.get("runner_version") != RECORDER_RUNNER_VERSION:
        problems.append("%s: cmd runner_version is not %d" % (slot_id, RECORDER_RUNNER_VERSION))
    if command_record.get("argv") != command.get("argv"):
        problems.append("%s: cmd argv does not match the approved command" % slot_id)
    if command_record.get("cwd") != command.get("cwd"):
        problems.append("%s: cmd cwd does not match the approved command" % slot_id)
    pinned = {row["path"]: row["sha256"] for row in (stage.get("recorded_source") or [])}
    extra = sorted(set(inputs) - set(pinned))
    missing = sorted(set(pinned) - set(inputs))
    if extra:
        problems.append("%s: capture inputs carry extra keys %s" % (slot_id, extra))
    if missing:
        problems.append("%s: capture inputs are missing keys %s" % (slot_id, missing))
    for path, sha in sorted(pinned.items()):
        if path in inputs and inputs.get(path) != sha:
            problems.append("%s: capture input %s is stale" % (slot_id, path))
    try:
        exit_code = int(raw[".exit"].decode("utf-8", "replace").strip())
    except ValueError:
        problems.append("%s: capture exit file is unreadable" % slot_id)
        exit_code = None
    if exit_code is not None:
        if result.get("exit") != exit_code:
            problems.append("%s: capture exit and result disagree" % slot_id)
        if exit_code != evidence.get("expected_inner_exit"):
            problems.append(
                "%s: capture inner exit %s is not the expected %s"
                % (slot_id, exit_code, evidence.get("expected_inner_exit"))
            )
    if result.get("source_changed") not in ([], None):
        problems.append("%s: the capture observed changed inputs" % slot_id)
    if result.get("source_added") not in ([], None):
        problems.append("%s: the capture observed added inputs" % slot_id)
    if digests[".txt"] != result.get("log_sha256"):
        problems.append("%s: capture log digest mismatch" % slot_id)
    result["inner_exit_actual"] = exit_code
    result["capture_digests"] = digests
    # The log text comes from the bytes that were already read: the recorded
    # log is never read a second time for another purpose.
    result["log_text"] = raw[".txt"].decode("utf-8", errors="replace")
    if len(problems) > before:
        # The originals of this run do not agree with the approved command:
        # nothing below them is read.
        return None
    return result


def read_run_credential(root, case_id, evidence, stage, stage_sha, sidecar,
                         sidecar_digest, capture_result, problems):
    """The credential of this run, read once at its derived location.

    The runtime producer writes a credential for every run it owns; the
    bootstrap producer does not, so a bootstrap slot never requires one.  The
    credential is read exactly once and its digest belongs to those bytes.

    Every qualification of the credential that the stage, the capture and the
    sidecar already determine is decided here, before the receipt of this run
    is opened: a credential that does not belong to this run, to this command,
    to this capture, to this stage release, to this owner, to this
    generation or to this phase ends the branch of this run here, and the
    receipt and the failure artefact below it are never read.
    """
    slot_id = evidence.get("slot_id")
    if stage.get("phase") != "TOOL_RUNTIME":
        return None, None
    expected_path = derive_credential_path(stage, evidence.get("run_id"))
    if not canonical_within(stage_artefact_root(stage), expected_path):
        problems.append("%s: the credential path escapes the artefact root" % slot_id)
        return None, None
    if not expected_path.is_file():
        problems.append("%s: the run credential is missing (%s)" % (slot_id, expected_path))
        return None, None
    credential, value = load_json_and_digest(expected_path, "run credential", problems,
                                           base=root)
    if not isinstance(credential, dict):
        problems.append("%s: the run credential is not a JSON object" % slot_id)
        return None, value
    if credential.get("format") != CREDENTIAL_FORMAT:
        problems.append("%s: the run credential uses an unsupported runtime format: %s"
                        % (slot_id, credential.get("format")))
        return None, value
    # The integer facts of the credential are checked before they are
    # compared with the sidecar or with the receipt.
    before_integers = len(problems)
    check_strict_integers(credential, RUNTIME_CREDENTIAL_INTS,
                          "%s: the credential" % slot_id, problems)
    if len(problems) > before_integers:
        # The shape of the credential is broken: the receipt below it is never
        # read.
        return None, value
    qualified = True
    if credential.get("run_id") != evidence.get("run_id"):
        problems.append("%s: the credential belongs to another run" % slot_id)
        qualified = False
    if credential.get("command_id") != evidence.get("command_id"):
        problems.append("%s: the credential belongs to another command" % slot_id)
        qualified = False
    if credential.get("capture_basename") != evidence.get("capture_basename"):
        problems.append("%s: the credential belongs to another capture" % slot_id)
        qualified = False
    # The identity of the credential is the identity of the stage that it
    # closes: it is decided here and never after the receipt was parsed.
    if credential.get("release_sha256") != stage_sha:
        problems.append("%s: the credential is not bound to the stage release" % slot_id)
        qualified = False
    if credential.get("owner_task") != stage.get("owner_task"):
        problems.append("%s: the credential belongs to another owner" % slot_id)
        qualified = False
    if credential.get("generation") != stage.get("generation"):
        problems.append("%s: the credential belongs to another generation" % slot_id)
        qualified = False
    if credential.get("phase") != stage.get("phase"):
        problems.append("%s: the credential belongs to another phase" % slot_id)
        qualified = False
    if credential.get("source") != stage.get("recorded_source"):
        problems.append("%s: the credential source binding differs from the stage" % slot_id)
        qualified = False
    if credential.get("protected") != stage.get("protected_inputs"):
        problems.append("%s: the credential protected binding differs from the stage" % slot_id)
        qualified = False
    # The facts that follow the run are the facts that the release approved.
    if credential.get("source_post") != stage.get("recorded_source"):
        problems.append("%s: the credential source post values differ from the approved release"
                        % slot_id)
        qualified = False
    if credential.get("protected_post") != stage.get("protected_inputs"):
        problems.append("%s: the credential protected post values differ from the approved release"
                        % slot_id)
        qualified = False
    # The sidecar of this run and the capture of this run are known before
    # the receipt is opened: the credential has to name them.
    expected_sidecar_path = derive_sidecar_path(stage, evidence.get("run_id"))
    if not same_path(root, credential.get("sidecar"), str(expected_sidecar_path)):
        problems.append("%s: the credential does not reference the verified sidecar" % slot_id)
        qualified = False
    if isinstance(capture_result, dict):
        actual_digests = capture_result.get("capture_digests")
        if actual_digests is not None and credential.get("capture_digests") != actual_digests:
            problems.append("%s: the credential digests differ from the original pieces"
                            % slot_id)
            qualified = False
    if sidecar is not None:
        if sidecar_digest is not None and credential.get("sidecar_sha256") != sidecar_digest:
            problems.append("%s: the credential does not bind the sidecar of this run" % slot_id)
            qualified = False
        if credential.get("resource_status") != sidecar.get("resource_status"):
            problems.append("%s: the credential resource state differs from the sidecar" % slot_id)
            qualified = False
        if credential.get("recorder_wait_returncode") != sidecar.get("recorder_wait_returncode"):
            problems.append("%s: the credential wait differs from the sidecar" % slot_id)
            qualified = False
        if credential.get("inner_exit") != sidecar.get("inner_exit"):
            problems.append("%s: the credential inner exit differs from the sidecar" % slot_id)
            qualified = False
    cleanup = credential.get("cleanup")
    if not isinstance(cleanup, dict) or cleanup.get("verified") is not True:
        problems.append("%s: the credential cleanup is not verified" % slot_id)
        return None, value
    # The qualification of a specified failure is decided here, before the
    # receipt of this run is opened: the requirement of the slot names the
    # assertion, the log that was really read carries it and the credential
    # says that it was reached.  The log is the buffer of the capture that was
    # already read and it is never opened a second time.
    requirement = evidence.get("expected_failure_requirement")
    if requirement is not None:
        if not isinstance(requirement, dict):
            problems.append("%s: the expected failure requirement is not an object" % slot_id)
            qualified = False
        else:
            assertion = requirement.get("assertion")
            if not (isinstance(assertion, str) and assertion):
                problems.append("%s: the expected failure names no assertion" % slot_id)
                qualified = False
            if credential.get("expected_failure_requirement") != requirement:
                problems.append("%s: the credential does not carry the expected failure "
                                "requirement" % slot_id)
                qualified = False
            if credential.get("case_id") != case_id:
                problems.append("%s: the credential names another case" % slot_id)
                qualified = False
            if credential.get("case_passed") is not True:
                problems.append("%s: the credential does not report the case as passed" % slot_id)
                qualified = False
            if credential.get("assertion") != assertion:
                problems.append("%s: the credential names another assertion" % slot_id)
                qualified = False
            if credential.get("assertion_reached") is not True:
                problems.append("%s: the credential does not report the assertion as reached"
                                % slot_id)
                qualified = False
            text = capture_result.get("log_text") if isinstance(capture_result, dict) else None
            if not isinstance(text, str) or not assertion or assertion not in text:
                problems.append("%s: the recorded log does not contain the required assertion"
                                % slot_id)
                qualified = False
    if not qualified:
        # The credential does not belong to this run: the receipt and the
        # failure artefact below it are never read.
        return None, value
    return credential, value


def check_failure_artifact_declaration(root, evidence, stage, problems):
    """The declared failure artefact must be the derived location of this run.

    The declaration is a binding of the slot and it is checked before
    anything below it is read: a slot that points at another credential is
    refused without reading that credential.
    """
    slot_id = evidence.get("slot_id")
    requirement = evidence.get("expected_failure_requirement")
    if evidence.get("expected_inner_exit") == 0 and requirement is None:
        return True
    declared = evidence.get("expected_failure_artifact")
    if not isinstance(declared, str) or declared == "":
        problems.append("%s: a non-zero expectation needs an expected failure artifact" % slot_id)
        return False
    expected_path = derive_credential_path(stage, evidence.get("run_id"))
    if not same_path(root, declared, str(expected_path)):
        problems.append(
            "%s: the failure artifact path is not the derived location %s"
            % (slot_id, expected_path)
        )
        return False
    if not canonical_within(stage_artefact_root(stage), expected_path):
        problems.append("%s: the failure artifact path escapes the artefact root" % slot_id)
        return False
    return True


def check_failure_artifact(root, case_id, evidence, stage, capture_result, sidecar,
                           sidecar_digest, credential, credential_digest, problems):
    """A non-zero expectation needs a credential bound to this exact run."""
    slot_id = evidence.get("slot_id")
    expected_path = derive_credential_path(stage, evidence.get("run_id"))
    declared = evidence.get("expected_failure_artifact")
    if not isinstance(declared, str) or declared == "":
        problems.append("%s: a non-zero expectation needs an expected failure artifact" % slot_id)
        return None
    if not same_path(root, declared, str(expected_path)):
        problems.append(
            "%s: the failure artifact path is not the derived location %s"
            % (slot_id, expected_path)
        )
        return None
    if not canonical_within(stage_artefact_root(stage), expected_path):
        problems.append("%s: the failure artifact path escapes the artefact root" % slot_id)
        return None
    if not expected_path.is_file():
        problems.append("%s: the expected failure artifact is missing" % slot_id)
        return None
    # The credential was already read, at this very location, with its own
    # digest: the failure branch never reads it a second time.
    artifact = credential
    if artifact is None:
        problems.append("%s: the expected failure artifact could not be read" % slot_id)
        return None
    if artifact.get("format") != CREDENTIAL_FORMAT:
        problems.append("%s: the failure artifact uses an unsupported runtime format: %s"
                        % (slot_id, artifact.get("format")))
        return None
    if artifact.get("case_id") != case_id:
        problems.append("%s: failure artifact is bound to another case" % slot_id)
    if artifact.get("capture_basename") != evidence.get("capture_basename"):
        problems.append("%s: failure artifact belongs to another capture" % slot_id)
    if artifact.get("run_id") != evidence.get("run_id"):
        problems.append("%s: failure artifact belongs to another run" % slot_id)
    if artifact.get("command_id") != evidence.get("command_id"):
        problems.append("%s: failure artifact belongs to another command" % slot_id)
    requirement = evidence.get("expected_failure_requirement") or {}
    assertion = requirement.get("assertion")
    if assertion and artifact.get("assertion") != assertion:
        problems.append("%s: failure artifact does not name the required assertion" % slot_id)
    if artifact.get("source") != stage.get("recorded_source"):
        problems.append("%s: failure artifact source binding mismatch" % slot_id)
    if artifact.get("protected") != stage.get("protected_inputs"):
        problems.append("%s: failure artifact protected binding mismatch" % slot_id)
    if artifact.get("source_post") != stage.get("recorded_source"):
        problems.append("%s: failure artifact source post values differ from the approved release"
                        % slot_id)
    if artifact.get("protected_post") != stage.get("protected_inputs"):
        problems.append("%s: failure artifact protected post values differ from the approved release"
                        % slot_id)
    if artifact.get("source_post") != observed_rows(root, stage.get("recorded_source"),
                                                     "recorded source", problems):
        problems.append("%s: failure artifact source post values are not the current files"
                        % slot_id)
    if artifact.get("protected_post") != observed_rows(root, stage.get("protected_inputs"),
                                                        "protected input", problems):
        problems.append("%s: failure artifact protected post values are not the current files"
                        % slot_id)
    if isinstance(capture_result, dict):
        actual_digests = capture_result.get("capture_digests")
        if actual_digests is not None and artifact.get("capture_digests") != actual_digests:
            problems.append(
                "%s: failure artifact is not bound to the six original piece digests" % slot_id
            )
    expected_sidecar = derive_sidecar_path(stage, evidence.get("run_id"))
    if not same_path(root, artifact.get("sidecar"), str(expected_sidecar)):
        problems.append("%s: failure artifact does not reference the verified sidecar" % slot_id)
    elif sidecar_digest is not None:
        if artifact.get("sidecar_sha256") != sidecar_digest:
            problems.append("%s: failure artifact sidecar digest mismatch" % slot_id)
    if sidecar is not None:
        cleanup = artifact.get("cleanup")
        if not isinstance(cleanup, dict):
            problems.append("%s: failure artifact has no cleanup evidence" % slot_id)
        else:
            if cleanup.get("verified") is not True:
                problems.append("%s: failure artifact cleanup is not verified" % slot_id)
            source = cleanup.get("source")
            if not isinstance(source, dict):
                problems.append("%s: failure artifact cleanup has no source reference" % slot_id)
            elif source.get("resource_status") != "CLEAN":
                problems.append("%s: failure artifact cleanup source is not settled" % slot_id)
            elif source.get("observed_members"):
                problems.append("%s: failure artifact cleanup source still sees members" % slot_id)
            elif sidecar is not None:
                observed = sidecar.get("cleanup_source") or {}
                for field in ("kind", "pgid", "observed_members", "undeterminable_entries",
                              "resource_status", "waited_returncode"):
                    if source.get(field) != observed.get(field):
                        problems.append(
                            "%s: the failure artifact cleanup source differs from the sidecar"
                            % slot_id
                        )
                        break
    if artifact.get("resource_status") != "CLEAN":
        problems.append(
            "%s: failure artifact was produced while the resource state was unsettled" % slot_id
        )
    if artifact.get("inner_exit") != evidence.get("expected_inner_exit"):
        problems.append(
            "%s: failure artifact inner exit does not match the expected exit" % slot_id
        )
    if isinstance(capture_result, dict):
        actual_inner = capture_result.get("inner_exit_actual")
        if actual_inner is not None and artifact.get("inner_exit") != actual_inner:
            problems.append(
                "%s: failure artifact inner exit does not match the original capture" % slot_id
            )
    if artifact.get("case_passed") is not True:
        problems.append(
            "%s: failure artifact does not report the asserted case as passed" % slot_id
        )
    if assertion:
        if artifact.get("assertion_reached") is not True:
            problems.append(
                "%s: failure artifact does not show the assertion was reached" % slot_id
            )
        # The recorded log was already read with the other original pieces.
        text = capture_result.get("log_text") if isinstance(capture_result, dict) else None
        if isinstance(text, str) and assertion not in text:
            problems.append(
                "%s: the recorded log does not contain the required assertion" % slot_id
            )
    return artifact


def check_terminal_receipt(root, evidence, stage, stage_sha, capture_result, sidecar,
                           sidecar_digest, credential, credential_digest,
                           history, authority_state, problems):
    """The runtime terminal receipt must be bound to a committed authority event.

    The result is the receipt that was read and what became of it: it is
    `qualified` when the receipt is the one that the run really wrote and
    `refused` when it does not qualify.  The caller uses that result: a
    refused receipt ends the branch of that run, and the evidence below it
    is not read.

    The problems that this run appends are the verdict: a receipt that
    belongs to another run, an integer of another type, a binding that does
    not hold and an epoch that is not the one of the run all refuse that
    receipt.  The problems of another run never refuse the receipt of this
    one.
    """
    slot_id = evidence.get("slot_id")
    # The problems of this run are counted here: only what this run appends
    # refuses its receipt.
    problems_before = len(problems)
    if stage.get("phase") != "TOOL_RUNTIME":
        # The bootstrap phase has no receipt of its own: that path is legal
        # and it is judged by its own chain of evidence.
        return None, "not_required"
    expected_path = derive_receipt_path(stage, evidence.get("run_id"))
    if not canonical_within(stage_artefact_root(stage), expected_path):
        problems.append("%s: the terminal receipt path escapes the artefact root" % slot_id)
        return None, "refused"
    if not expected_path.is_file():
        # The runtime phase writes a receipt for every run that qualifies: a
        # receipt that is missing is a refusal of that run and not a licence
        # to read the evidence below it.
        problems.append("%s: the terminal receipt is missing (%s)" % (slot_id, expected_path))
        return None, "refused"
    receipt, receipt_digest = read_json_with_digest(expected_path, "terminal receipt",
                                                    problems, base=root)
    if not isinstance(receipt, dict):
        problems.append("%s: the terminal receipt is not a JSON object" % slot_id)
        return None, "refused"
    if receipt.get("run_id") != evidence.get("run_id"):
        problems.append("%s: the receipt belongs to another run" % slot_id)
    if receipt.get("command_id") != evidence.get("command_id"):
        problems.append("%s: the receipt belongs to another command" % slot_id)
    if receipt.get("capture_basename") != evidence.get("capture_basename"):
        problems.append("%s: the receipt belongs to another capture" % slot_id)
    if receipt.get("format") != RECEIPT_FORMAT:
        problems.append("%s: the terminal receipt uses an unsupported runtime format: %s"
                        % (slot_id, receipt.get("format")))
        return receipt, "refused"
    # The integer facts of the receipt are checked before they are compared
    # with the sidecar, with the credential or with the committed event.
    before_receipt_integers = len(problems)
    check_strict_integers(receipt, RUNTIME_RECEIPT_INTS,
                          "%s: the terminal receipt" % slot_id, problems)
    if len(problems) > before_receipt_integers:
        # A required integer of the receipt is of another type: the branch of
        # this run ends here and the receipt is never compared with the
        # sidecar, the credential or the committed event.
        return receipt, "refused"
    # The receipt names the run it belongs to: its release, its owner, its
    # generation and its phase are the identity of the stage it closes.
    if receipt.get("release_sha256") != stage_sha:
        problems.append("%s: the receipt is not bound to the stage release" % slot_id)
    if receipt.get("owner_task") != stage.get("owner_task"):
        problems.append("%s: the receipt belongs to another owner" % slot_id)
    if receipt.get("generation") != stage.get("generation"):
        problems.append("%s: the receipt belongs to another generation" % slot_id)
    if receipt.get("phase") != stage.get("phase"):
        problems.append("%s: the receipt belongs to another phase" % slot_id)
    expected_sidecar_path = derive_sidecar_path(stage, evidence.get("run_id"))
    expected_credential_path = derive_credential_path(stage, evidence.get("run_id"))
    if not same_path(root, receipt.get("sidecar"), str(expected_sidecar_path)):
        problems.append("%s: the receipt names another sidecar" % slot_id)
    if not same_path(root, receipt.get("credential"), str(expected_credential_path)):
        problems.append("%s: the receipt names another credential" % slot_id)
    # The receipt closes the chain against the artefacts of this very run:
    # the originals that were really read, the sidecar that was really
    # written and the credential that was really produced.
    if isinstance(capture_result, dict):
        actual_digests = capture_result.get("capture_digests")
        if actual_digests is not None and receipt.get("capture_digests") != actual_digests:
            problems.append(
                "%s: the receipt digests differ from the original pieces of this run" % slot_id
            )
    if sidecar is not None and sidecar_digest is not None:
        if receipt.get("sidecar_sha256") != sidecar_digest:
            problems.append("%s: the receipt does not bind the sidecar of this run" % slot_id)
    if credential is not None and credential_digest is not None:
        if receipt.get("credential_sha256") != credential_digest:
            problems.append("%s: the receipt does not bind the credential of this run" % slot_id)
        if receipt.get("credential") is None:
            problems.append("%s: the receipt names no credential for this run" % slot_id)
        if credential.get("run_id") != receipt.get("run_id"):
            problems.append("%s: the credential belongs to another run" % slot_id)
        if credential.get("capture_basename") != receipt.get("capture_basename"):
            problems.append("%s: the credential belongs to another capture" % slot_id)
        if credential.get("capture_digests") != receipt.get("capture_digests"):
            problems.append("%s: the credential digests differ from the receipt" % slot_id)
        if credential.get("recorder_wait_returncode") != receipt.get("recorder_wait_returncode"):
            problems.append("%s: the credential wait differs from the receipt" % slot_id)
        if credential.get("command_id") != evidence.get("command_id"):
            problems.append("%s: the credential belongs to another command" % slot_id)
        if credential.get("inner_exit") != receipt.get("inner_exit"):
            problems.append("%s: the credential inner exit differs from the receipt" % slot_id)
    elif credential_digest is None and stage.get("phase") == "TOOL_RUNTIME":
        problems.append("%s: the run has no credential that the receipt could bind" % slot_id)
    event = None
    for candidate in history:
        if isinstance(candidate, dict) and candidate.get("event_id") == receipt.get("event_id"):
            event = candidate
            break
    if event is None:
        problems.append("%s: the receipt names no committed authority event" % slot_id)
        return receipt, "refused"
    if event.get("action") != "run-terminal":
        problems.append("%s: the receipt names an event of another kind" % slot_id)
    if event.get("sequence") != receipt.get("sequence"):
        problems.append("%s: the receipt sequence does not match the committed event" % slot_id)
    detail = event.get("detail") or {}
    # The detail of this event is the detail of the terminal that the
    # receipt names: it carries no anchor sequence of its own.  The anchor
    # sequence of the publication is checked where the publication is
    # judged, in check_admission_event.
    if detail.get("capture_digests") != receipt.get("capture_digests"):
        problems.append("%s: the receipt digests differ from the committed event" % slot_id)
    # The committed terminal event names the artefacts of this very run: the
    # sidecar and the credential it really produced, by their real digests.
    if sidecar is not None and sidecar_digest is not None:
        if detail.get("sidecar_sha256") != sidecar_digest:
            problems.append("%s: the committed terminal event does not bind the sidecar" % slot_id)
    if credential is not None and credential_digest is not None:
        if detail.get("credential_sha256") != credential_digest:
            problems.append("%s: the committed terminal event does not bind the credential" % slot_id)
    if not same_path(root, detail.get("sidecar"), str(expected_sidecar_path)):
        problems.append("%s: the committed terminal event names another sidecar" % slot_id)
    if not same_path(root, detail.get("credential"), str(expected_credential_path)):
        problems.append("%s: the committed terminal event names another credential" % slot_id)
    if sidecar is not None:
        # The epoch of the receipt and the epoch of the sidecar are the same
        # observation: every identity fact of them is a strict integer and the
        # verification is a boolean before the two are compared.
        # The epoch of the receipt is the epoch that the run verified: every
        # identity fact of it is present and it is a strict integer, and the
        # verification is a boolean that is true.  The epoch of the sidecar
        # may be the epoch of a run that never verified anything, so only the
        # types of the facts that it carries are checked there.
        receipt_epoch = receipt.get("recorder_epoch")
        if not isinstance(receipt_epoch, dict):
            problems.append("%s: the receipt epoch carries no recorder epoch" % slot_id)
        else:
            for field in ("pid", "start_ticks", "ppid", "session", "group"):
                value = receipt_epoch.get(field)
                if value is None:
                    problems.append("%s: the %s of the receipt epoch is missing"
                                    % (slot_id, field))
                elif not _is_strict_int(value):
                    problems.append("%s: the %s of the receipt epoch is not an integer"
                                    % (slot_id, field))
            if receipt_epoch.get("identity_verified") is not True:
                problems.append("%s: the receipt epoch is not verified" % slot_id)
        sidecar_epoch = sidecar.get("recorder_epoch")
        if isinstance(sidecar_epoch, dict):
            for field in ("pid", "start_ticks", "ppid", "session", "group"):
                value = sidecar_epoch.get(field)
                if value is not None and not _is_strict_int(value):
                    problems.append("%s: the %s of the sidecar epoch is not an integer"
                                    % (slot_id, field))
            verified = sidecar_epoch.get("identity_verified")
            if verified is not None and not isinstance(verified, bool):
                problems.append("%s: the identity_verified of the sidecar epoch is not a boolean"
                                % slot_id)
        if receipt.get("recorder_epoch") != sidecar.get("recorder_epoch"):
            problems.append("%s: the receipt epoch differs from the sidecar" % slot_id)
        if receipt.get("recorder_wait_returncode") != sidecar.get("recorder_wait_returncode"):
            problems.append("%s: the receipt wait differs from the sidecar" % slot_id)
        if receipt.get("inner_exit") != sidecar.get("inner_exit"):
            problems.append("%s: the receipt inner exit differs from the sidecar" % slot_id)
        if receipt.get("resource_status") != sidecar.get("resource_status"):
            problems.append("%s: the receipt resource state differs from the sidecar" % slot_id)
    if isinstance(capture_result, dict):
        actual_inner = capture_result.get("inner_exit_actual")
        if actual_inner is not None and receipt.get("inner_exit") != actual_inner:
            problems.append("%s: the receipt inner exit differs from the original capture" % slot_id)
    if receipt.get("resource_status") != "CLEAN":
        problems.append("%s: the receipt was written for an unsettled resource" % slot_id)
    # The terminal event carries the facts of the run it committed: the real
    # inner and outer exit, the real resource state and the real metadata.
    if detail.get("outer") != receipt.get("recorder_wait_returncode"):
        problems.append("%s: the committed terminal event differs from the receipt wait" % slot_id)
    if detail.get("inner_exit") != receipt.get("inner_exit"):
        problems.append("%s: the committed terminal event differs from the receipt inner exit" % slot_id)
    if detail.get("resource_status") != receipt.get("resource_status"):
        problems.append("%s: the committed terminal event differs from the receipt resource" % slot_id)
    if detail.get("metadata_ok") is not True:
        problems.append("%s: the committed terminal event does not certify the metadata" % slot_id)
    expected_identity = {
        "run_id": evidence.get("run_id"),
        "command_id": evidence.get("command_id"),
        "capture_basename": evidence.get("capture_basename"),
        "release_sha256": stage_sha,
        "owner_task": stage.get("owner_task"),
        "generation": stage.get("generation"),
        "phase": stage.get("phase"),
    }
    if event is not None:
        check_run_identity(event.get("detail"), expected_identity, slot_id, "terminal", problems)
        check_admission_event(history, receipt, receipt_digest, expected_identity,
                              slot_id, problems, expected_path, root)
    if isinstance(authority_state, dict):
        slot = authority_state.get("slot") or {}
        if slot.get("run_id") == evidence.get("run_id"):
            if slot.get("publication") != "COMMITTED":
                error = slot.get("publication_error") or {}
                problems.append(
                    "%s: the authority does not show a committed publication: %s"
                    % (slot_id, error.get("reason") or slot.get("publication"))
                )
            anchor = slot.get("terminal") or {}
            if anchor.get("event_id") != receipt.get("event_id"):
                problems.append("%s: the terminal anchor of the slot is another event" % slot_id)
    if len(problems) > problems_before:
        # Every problem that this run appended refuses its receipt: the
        # branch of this run ends here.
        return receipt, "refused"
    return receipt, "qualified"


def check_evidence(root, case_id, evidence, slot, release, release_path, release_sha,
                   history, authority_state, problems, release_raw=None,
                   authority_status="usable"):
    """One evidence entry against its slot and its stage.

    A runtime slot is published by the authority of this project: a runtime
    slot without a committed authority is refused before any runtime
    evidence is read.  A bootstrap slot has no authority at all and is judged
    by its own approved evidence chain.
    """
    alias = evidence.get("approved_stage_release")
    # The stage of this slot is read once and its digest belongs to the very
    # same bytes; a stage that is refused ends the branch.
    stage, stage_sha = check_stage_release(root, alias, evidence, release, release_path,
                                           release_sha, problems, release_raw)
    if stage is None:
        return
    allocation = check_slot_chain(case_id, evidence, slot, stage, problems)
    if allocation is None:
        # The branch is broken: nothing below it is read.
        return
    if stage.get("phase") == "TOOL_RUNTIME" and authority_status != "usable":
        # A runtime slot without the committed authority of this project is
        # refused before a single byte of its runtime evidence is read.  The
        # bootstrap phase has no authority at all and is not refused here.
        problems.append("%s: a runtime slot needs the committed authority of this project"
                        % evidence.get("slot_id"))
        return
    # The declaration of the failure artefact is a binding of this slot and
    # it is checked before the credential below it is read.
    if not check_failure_artifact_declaration(root, evidence, stage, problems):
        return
    capture_result = check_capture(root, evidence, stage, allocation, problems)
    if capture_result is None:
        return
    sidecar, sidecar_digest = check_sidecar(root, evidence, stage, stage_sha,
                                            capture_result, problems)
    if sidecar is None:
        # The sidecar of this run is refused: the credential and the receipt
        # below it are never read.
        return
    # The credential of this run is read once, at its derived location, and it
    # is the same artefact for the success branch and for the failure branch.
    credential, credential_digest = read_run_credential(root, case_id, evidence, stage,
                                                        stage_sha, sidecar, sidecar_digest,
                                                        capture_result, problems)
    if credential is None:
        # The credential of this run is refused: the receipt and the failure
        # artefact below it are never read.
        return
    credential_source = (credential.get("cleanup") or {}).get("source")
    sidecar_source = sidecar.get("cleanup_source")
    if isinstance(sidecar_source, dict) and credential_source != sidecar_source:
        # The cleanup of the credential is the cleanup of the sidecar: the two
        # records of one run may not describe two different cleanups.
        problems.append("%s: the credential cleanup source differs from the sidecar"
                        % evidence.get("slot_id"))
        return
    _receipt, receipt_status = check_terminal_receipt(
        root, evidence, stage, stage_sha, capture_result, sidecar,
        sidecar_digest, credential, credential_digest,
        history, authority_state, problems)
    if receipt_status == "refused":
        # The receipt of this run was read and refused: the branch of this
        # run ends here and the evidence below it is not read.  The problems
        # of this run never block the problems of another run.
        return
    requirement = evidence.get("expected_failure_requirement")
    if evidence.get("expected_inner_exit") != 0 or requirement is not None:
        check_failure_artifact(root, case_id, evidence, stage, capture_result, sidecar,
                               sidecar_digest, credential, credential_digest, problems)


def slot_matches(slot, evidence):
    """An evidence entry satisfies a slot only when every binding field agrees."""
    if "approved_stage_release" in slot:
        if slot["approved_stage_release"] != evidence.get("approved_stage_release"):
            return False
    for field in ("command_id", "capture_basename", "run_id", "level", "expected_inner_exit"):
        if slot.get(field) != evidence.get(field):
            return False
    return slot.get("expected_failure_requirement") == evidence.get("expected_failure_requirement")


def check(release_path, release_sha256, packet_path):
    """Full metadata admission.  Returns the list of problems (empty means ready)."""
    problems = []
    release_file = Path(release_path).resolve()
    if not release_file.is_file():
        return ["release file is missing: %s" % release_path]
    # The release is read exactly once: the digest that the external trust
    # root expects and the document that is parsed belong to the same bytes.
    try:
        release_raw, _identity = read_constrained_bytes(release_file)
    except OSError as error:
        return ["release file cannot be read: %s" % unreadable_reason(error)]
    actual_sha = hashlib.sha256(release_raw).hexdigest()
    if actual_sha != release_sha256:
        return ["RELEASE_SHA256_MISMATCH: expected %s, actual %s" % (release_sha256, actual_sha)]
    try:
        release = json.loads(release_raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return problems or ["release is not a JSON object"]
    if not isinstance(release, dict):
        return problems or ["release is not a JSON object"]
    if release.get("format") != RELEASE_FORMAT:
        problems.append("unsupported release format: %s" % release.get("format"))
        return problems
    phase = release.get("phase")
    if phase not in EXPECTED_PACKET_STATUS:
        problems.append("unsupported release phase: %s" % phase)
        return problems
    root = release.get("project_root")
    if not isinstance(root, str) or not os.path.isabs(root):
        problems.append("release has no absolute project_root")
        return problems
    root = Path(root)
    if not root.is_dir():
        problems.append("release project_root does not exist")
        return problems
    packet = load_json(packet_path, "packet", problems)
    if not isinstance(packet, dict):
        return problems or ["packet is not a JSON object"]
    # Everything from here on is the global binding of the packet.  A broken
    # global binding ends the check: no piece of evidence below it is read.
    level = len(problems)
    if packet.get("format") != PACKET_FORMAT:
        problems.append("unsupported packet format: %s" % packet.get("format"))
    expected_status = EXPECTED_PACKET_STATUS[phase]
    if packet.get("status") != expected_status:
        problems.append(
            "packet status is %s, the %s root requires %s"
            % (packet.get("status"), phase, expected_status)
        )
    packet_release = packet.get("release")
    if not isinstance(packet_release, dict):
        problems.append("packet has no release reference")
    else:
        if packet_release.get("sha256") != release_sha256:
            problems.append(
                "REJECTED_PACKET_RELEASE_REPLACED: packet cites %s, the external root is %s"
                % (packet_release.get("sha256"), release_sha256)
            )
        if not same_path(root, packet_release.get("path"), str(release_file)):
            problems.append(
                "REJECTED_PACKET_RELEASE_REPLACED: packet cites %s, the external root is %s"
                % (packet_release.get("path"), release_path)
            )
    if "contract" not in packet:
        problems.append("packet has no contract binding")
    elif packet.get("contract") != release.get("contract"):
        problems.append("packet contract binding differs from the release")
    release_contract = release.get("contract") or {}
    if isinstance(release_contract, dict) and release_contract.get("path"):
        contract_path = resolve(root, release_contract.get("path"))
        if contract_path is None or not contract_path.is_file():
            problems.append("release contract file is missing: %s" % release_contract.get("path"))
        else:
            try:
                contract_sha = digest(contract_path)
            except OSError as error:
                problems.append("release contract file cannot be read: %s"
                                % unreadable_reason(error))
            else:
                if contract_sha != release_contract.get("sha256"):
                    problems.append("release contract digest mismatch")
    if packet.get("source") != release.get("recorded_source"):
        problems.append("packet source inventory differs from the authoritative release")
    if packet.get("required_cases") != release.get("required_cases"):
        problems.append("packet required cases differ from the authoritative release")
    verify_inventory(root, release.get("recorded_source"), "recorded source", problems)
    verify_inventory(root, release.get("protected_inputs"), "protected input", problems)
    required = release.get("required_cases") or []
    cases = packet.get("cases")
    if not isinstance(cases, list):
        problems.append("packet has no case inventory")
        return problems
    by_id = {}
    for row in cases:
        if not isinstance(row, dict):
            problems.append("packet case is not an object")
            continue
        case_id = row.get("id")
        if case_id in by_id:
            problems.append("duplicate case in packet: %s" % case_id)
        by_id[case_id] = row
    if set(by_id) != set(required):
        problems.append("packet case inventory does not equal the required case set")
    if len(problems) > level:
        # The global binding of this packet is broken: no piece of evidence
        # below it is read.
        return problems
    # The evidence is only judged against a stable committed history.
    history, authority_state, authority_digest, authority_status = committed_history(root, problems)
    if authority_status == "unresolved":
        # The authority exists and cannot be read: every piece of evidence
        # below it is history that cannot be proven, so nothing below is read.
        return problems
    bindings = release.get("case_bindings") or {}
    for case_id in required:
        row = by_id.get(case_id)
        if not isinstance(row, dict):
            continue
        case_level = len(problems)
        if row.get("implementation") != "COMPLETE":
            problems.append("%s: incomplete implementation" % case_id)
        if not row.get("production_entry") or not row.get("test_name"):
            problems.append("%s: missing production entry or test name" % case_id)
        if len(problems) > case_level:
            # The head of this case is refused: the evidence of this case is
            # not read at all and nothing below it is consumed.
            continue
        binding = bindings.get(case_id) or {}
        slots = binding.get("required_evidence") or []
        alternatives = binding.get("alternatives") or []
        if not slots:
            problems.append("%s: the case has no required evidence slot" % case_id)
            continue
        evidence_rows = row.get("evidence")
        if not isinstance(evidence_rows, list) or not evidence_rows:
            problems.append("%s: case has no evidence array" % case_id)
            continue
        used = set()
        for slot in slots:
            if not isinstance(slot, dict):
                problems.append("%s: a required evidence slot is not an object" % case_id)
                continue
            matches = [
                index for index, item in enumerate(evidence_rows)
                if index not in used and isinstance(item, dict)
                and item.get("slot_id") == slot.get("slot_id")
            ]
            if not matches:
                problems.append(
                    "REJECTED_MISSING_REQUIRED_EVIDENCE: %s has no evidence for slot %s"
                    % (case_id, slot.get("slot_id"))
                )
                continue
            satisfied = False
            for index in matches:
                item = evidence_rows[index]
                candidate = slot
                if not slot_matches(slot, item):
                    candidate = None
                    for alternative in alternatives:
                        if (isinstance(alternative, dict)
                                and alternative.get("slot_id") == slot.get("slot_id")
                                and slot_matches(alternative, item)):
                            candidate = alternative
                            break
                    if candidate is None:
                        continue
                satisfied = True
                used.add(index)
                check_evidence(root, case_id, item, candidate, release, release_file,
                               release_sha256, history, authority_state, problems,
                               release_raw, authority_status)
                break
            if not satisfied:
                problems.append(
                    "REJECTED_SLOT_BINDING_MISMATCH: %s slot %s is bound to another capture, "
                    "command, run or exit" % (case_id, slot.get("slot_id"))
                )
        for index, item in enumerate(evidence_rows):
            if index not in used:
                problems.append(
                    "%s: evidence entry %s does not satisfy any required slot"
                    % (case_id, item.get("slot_id") if isinstance(item, dict) else None)
                )
    # The check ends with the same stable snapshot it started with: no lock
    # appeared and the exact bytes of the authority state are unchanged.
    if path_presence(authority_root(root) / LOCK_FILENAME) != "absent":
        problems.append("REJECTED_UNSTABLE_AUTHORITY: a lock appeared during the check")
    if isinstance(authority_state, dict):
        current, current_state_digest = read_authority_state(root)
        if not isinstance(current, dict) or current.get("__unresolved__"):
            # The state could not be read again: the facts of that failure
            # are kept and they are not replaced by "it changed".
            reason = current.get("unreadable") if isinstance(current, dict) else None
            problems.append("REJECTED_UNSTABLE_AUTHORITY: the authority state cannot be "
                            "read again: %s" % (reason or "the state is not an object"))
        elif current_state_digest != authority_digest:
            problems.append(
                "REJECTED_UNSTABLE_AUTHORITY: the authority state changed during the check"
            )
        elif current.get("committed_head") != authority_state.get("committed_head"):
            problems.append(
                "REJECTED_UNSTABLE_AUTHORITY: the committed head changed during the check"
            )
    elif authority_status == "absent":
        # The authority was absent at the start of this check.  An authority
        # that exists now is a competing client, never a fresh project, and
        # the journal is checked with the state.
        if path_presence(authority_root(root) / STATE_FILENAME) != "absent" \
                or path_presence(authority_root(root) / JOURNAL_FILENAME) != "absent":
            problems.append(
                "REJECTED_UNSTABLE_AUTHORITY: an authority appeared during the check"
            )
    return problems


def _write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _write_json(path, payload):
    _write(path, json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True))


def build_synthetic_fixture(root):
    """A complete synthetic project with real files, real captures and receipts.

    It is static metadata only: it proves the positive and the negative branches
    of this checker, it is not a grant and it is not a product test.
    """
    root = Path(root)
    project = root / "project"
    recorder_rel = ("docs/execution/A/implementation-20261111/integration/"
                    "e1-main-takeover/run-recorded.py")
    files = {
        "src/example.py": "print('example')\n",
        "contracts/example.json": "{}\n",
        "tools/example.py": "# tool\n",
        "tests/example_test.py": "# test\n",
        "package.json": "{}\n",
        "pnpm-lock.yaml": "lockfileVersion: 1\n",
        "tsconfig.json": "{}\n",
        "vitest.config.ts": "export default {}\n",
        "CONTRACT.md": "# contract\n",
        "AGENTS.md": "agents\n",
        recorder_rel: "# recorder\n",
    }
    for relative, text in files.items():
        _write(project / relative, text)
    recorded = [
        {"path": relative, "sha256": digest(project / relative)}
        for relative in sorted(files)
        if relative != "AGENTS.md" and relative != "CONTRACT.md"
    ]
    protected = [{"path": "AGENTS.md", "sha256": digest(project / "AGENTS.md")}]
    contract = {"path": "CONTRACT.md", "sha256": digest(project / "CONTRACT.md")}
    recorder_sha = digest(project / recorder_rel)
    recorder_dir = (project / recorder_rel).parent
    l1_root = project / "var" / "process-admission" / "proc0-l1-fixture"
    l3_root = project / "var" / "process-admission" / "proc0-l3-fixture"
    authority = project / "var" / "process-admission" / "authority"
    command_direct = {
        "argv": ["/usr/bin/python3.12", "-I", "-S", "-B", "tests/example_test.py"],
        "cwd": str(project),
        "runtime_class": "PURE_MOCK",
        "expected_inner_exit": 0,
        "allowed_phases": ["BOOTSTRAP_CODE"],
    }
    command_helper0 = {
        "argv": ["/usr/bin/python3.12", "-I", "-S", "-B",
                 "tests/process/fixtures/admission_helper.py", "pass"],
        "cwd": str(project),
        "runtime_class": "FINITE_TOOL_HELPER",
        "expected_inner_exit": 0,
        "allowed_phases": ["TOOL_RUNTIME"],
    }
    command_helper1 = {
        "argv": ["/usr/bin/python3.12", "-I", "-S", "-B",
                 "tests/process/fixtures/admission_helper.py", "specified-fail"],
        "cwd": str(project),
        "runtime_class": "FINITE_TOOL_HELPER",
        "expected_inner_exit": 1,
        "allowed_phases": ["TOOL_RUNTIME"],
    }
    l1_allocations = [
        {"basename": "example-direct-001", "command_id": "direct", "run_id": "example-run-direct",
         "phase": "BOOTSTRAP_CODE", "case_ids": ["PROC0-13"],
         "recorder_directory": str(recorder_dir)},
    ]
    l3_allocations = [
        {"basename": "example-helper-pass-001", "command_id": "helper0",
         "run_id": "example-run-pass", "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
         "recorder_directory": str(recorder_dir)},
        {"basename": "example-helper-fail-001", "command_id": "helper1",
         "run_id": "example-run-fail", "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
         "recorder_directory": str(recorder_dir)},
        {"basename": "example-unused-reserve-002", "command_id": "helper0",
         "run_id": "example-run-reserve", "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
         "recorder_directory": str(recorder_dir)},
    ]
    l1_slot = {
        "slot_id": "L1_DIRECT", "approved_stage_release": "SELF", "command_id": "direct",
        "capture_basename": "example-direct-001", "run_id": "example-run-direct",
        "level": "D1", "expected_inner_exit": 0, "expected_failure_requirement": None,
    }
    l1_release = {
        "format": RELEASE_FORMAT, "release_id": "EXAMPLE_L1", "phase": "BOOTSTRAP_CODE",
        "owner_task": "example-task", "generation": 1, "project_root": str(project),
        "state_root": str(l1_root), "contract": contract,
        "recorder": {"path": recorder_rel, "sha256": recorder_sha},
        "recorded_source": recorded, "protected_inputs": protected,
        "commands": {"direct": command_direct},
        "required_cases": ["PROC0-13"],
        "case_bindings": {"PROC0-13": {"required_evidence": [l1_slot], "alternatives": []}},
        "capture_allocations": l1_allocations,
    }
    l3_slots = [
        {"slot_id": "L3_SUCCESS", "approved_stage_release": "SELF", "command_id": "helper0",
         "capture_basename": "example-helper-pass-001", "run_id": "example-run-pass",
         "level": "TOOL_RUNTIME", "expected_inner_exit": 0, "expected_failure_requirement": None},
        {"slot_id": "L3_EXPECTED_FAILURE", "approved_stage_release": "SELF",
         "command_id": "helper1", "capture_basename": "example-helper-fail-001",
         "run_id": "example-run-fail", "level": "TOOL_RUNTIME", "expected_inner_exit": 1,
         "expected_failure_requirement": {"assertion": "TOOL_HELPER_EXPECTED_FAILURE",
                                           "cleanup_required": True}},
    ]
    l3_release = {
        "format": RELEASE_FORMAT, "release_id": "EXAMPLE_L3", "phase": "TOOL_RUNTIME",
        "owner_task": "example-task", "generation": 1, "project_root": str(project),
        "state_root": str(l3_root), "contract": contract,
        "recorder": {"path": recorder_rel, "sha256": recorder_sha},
        "recorded_source": recorded, "protected_inputs": protected,
        "commands": {"helper0": command_helper0, "helper1": command_helper1},
        "required_cases": ["PROC0-13"],
        "case_bindings": {"PROC0-13": {"required_evidence": l3_slots, "alternatives": []}},
        "capture_allocations": l3_allocations,
    }
    final_slots = [
        {"slot_id": "L1_DIRECT", "approved_stage_release": "L1", "command_id": "direct",
         "capture_basename": "example-direct-001", "run_id": "example-run-direct",
         "level": "D1", "expected_inner_exit": 0, "expected_failure_requirement": None},
        {"slot_id": "L3_SUCCESS", "approved_stage_release": "L3", "command_id": "helper0",
         "capture_basename": "example-helper-pass-001", "run_id": "example-run-pass",
         "level": "TOOL_RUNTIME", "expected_inner_exit": 0, "expected_failure_requirement": None},
    ]
    final_slots.append(
        {"slot_id": "L3_EXPECTED_FAILURE", "approved_stage_release": "L3",
         "command_id": "helper1", "capture_basename": "example-helper-fail-001",
         "run_id": "example-run-fail", "level": "TOOL_RUNTIME", "expected_inner_exit": 1,
         "expected_failure_requirement": {"assertion": "TOOL_HELPER_EXPECTED_FAILURE",
                                           "cleanup_required": True}})
    final_release = {
        "format": RELEASE_FORMAT, "release_id": "EXAMPLE_FINAL", "phase": "FINAL_METADATA",
        "owner_task": "example-task", "generation": 1, "project_root": str(project),
        "state_root": str(project / "var" / "process-admission" / "proc0-final-fixture"),
        "contract": contract,
        "recorder": {"path": recorder_rel, "sha256": recorder_sha},
        "recorded_source": recorded, "protected_inputs": protected,
        "commands": {},
        "required_cases": ["PROC0-13"],
        "case_bindings": {"PROC0-13": {"required_evidence": final_slots, "alternatives": []}},
        "capture_allocations": l1_allocations + l3_allocations,
    }
    l1_path = root / "L1_STAGE.json"
    l3_path = root / "L3_STAGE.json"
    _write_json(l1_path, l1_release)
    _write_json(l3_path, l3_release)
    final_release["approved_stage_releases"] = {
        "L1": {"path": str(l1_path), "sha256": digest(l1_path), "phase": "BOOTSTRAP_CODE",
               "recorded_source": recorded, "protected_inputs": protected},
        "L3": {"path": str(l3_path), "sha256": digest(l3_path), "phase": "TOOL_RUNTIME",
               "recorded_source": recorded, "protected_inputs": protected},
    }
    final_path = root / "FINAL_STAGE.json"
    _write_json(final_path, final_release)

    def write_capture(basename, command, inner_exit, log_text="log line\n"):
        base = recorder_dir / basename
        _write(Path(str(base) + ".claim.json"), json.dumps({
            "runner_version": RECORDER_RUNNER_VERSION, "name": basename,
            "argv": command["argv"], "claimed_at": "2026-01-01T00:00:00+00:00"}))
        _write(Path(str(base) + ".cmd.json"), json.dumps({
            "argv": command["argv"], "cwd": command["cwd"],
            "started_at": "2026-01-01T00:00:00+00:00",
            "runner_version": RECORDER_RUNNER_VERSION, "git_head": "0" * 40}))
        _write(Path(str(base) + ".inputs.json"), json.dumps(
            {row["path"]: row["sha256"] for row in recorded}, indent=2))
        _write(Path(str(base) + ".txt"), log_text)
        _write(Path(str(base) + ".exit"), "%d\n" % inner_exit)
        log_sha = digest(Path(str(base) + ".txt"))
        _write(Path(str(base) + ".result.json"), json.dumps({
            "exit": inner_exit, "source_changed": [], "source_added": [],
            "log_sha256": log_sha, "finished_at": "2026-01-01T00:00:01+00:00"}))
        digests = {}
        for suffix in CAPTURE_SUFFIXES:
            piece = Path(str(base) + suffix)
            digests[suffix] = digest(piece) if piece.is_file() else None
        return digests

    # The one recorder epoch of this fixture.  The bootstrap observation and
    # the run sidecar carry the epoch of the same recorder, and the receipt
    # of a run carries the very same epoch as its sidecar.
    # The epoch of a run of the tool, in the shape that the runner really
    # writes: the session and the group of the recorder carry the names of
    # the production epoch and the epoch names the facts that were missing
    # (the list is empty when nothing was missing).  The bootstrap
    # observation keeps its own shape below, with the pgid and the sid of
    # the fixed observer.
    runtime_epoch = {"pid": 4242, "start_ticks": 1, "boot_id": "0" * 32, "ppid": 1,
                     "session": 4242, "group": 4242, "identity_verified": True,
                     "missing": []}

    def write_bootstrap_sidecar(stage_root, basename, command_id, inner_exit, run_id,
                                digests, stage_sha):
        """The sidecar in the field shape of the fixed observer's output.

        Only the fields the fixed observer really writes are present.  The
        observer writes no owner, no generation, no wrapper epoch and no
        recorder epoch alias, and its epoch carries no boot identity: the
        boot identity is a field of the observation itself.
        """
        observer_epoch = {"pid": 4242, "state": "S", "ppid": 1, "pgid": 4242, "sid": 4242,
                          "start_ticks": 1}
        cleanup_source = {
            "kind": BOOTSTRAP_CLEANUP_KIND, "pgid": 4242,
            "observed_members": [], "vanished_entries": 0, "undeterminable_entries": 0,
            "waited_returncode": inner_exit & 255,
            "scanned_at": "2026-01-01T00:00:02+00:00",
        }
        sidecar = {
            "format": BOOTSTRAP_SIDECAR_FORMAT,
            "evidence_layer": "BOOTSTRAP",
            "release_sha256": stage_sha,
            "run_id": run_id, "command_id": command_id, "capture_basename": basename,
            "source": recorded, "protected": protected,
            "source_pre": recorded, "source_post": recorded,
            "protected_pre": protected, "protected_post": protected,
            "capture_digests": digests,
            "inner_exit": inner_exit, "recorder_wait_returncode": inner_exit & 255,
            "epoch": observer_epoch, "boot_id": "0" * 32, "identity_error": None,
            "resource_status": "CLEAN", "metadata_ok": True,
            "cleanup_source": cleanup_source,
            "scope_limit": ("L1 pure test recorder only; not a full fork transcript "
                            "or product acceptance"),
        }
        path = stage_root / "bootstrap" / (run_id + ".json")
        _write_json(path, sidecar)
        return path

    def write_runtime_sidecar(stage_root, basename, command_id, inner_exit, run_id, digests,
                              stage_sha, cleanup_kind):
        """The run sidecar in the field shape of the runner's own output."""
        cleanup_source = {
            "kind": cleanup_kind, "pgid": 4242, "boot_id": "0" * 32,
            "observed_members": [], "vanished_entries": 0, "undeterminable_entries": 0,
            "resource_status": "CLEAN", "waited_returncode": inner_exit & 255,
            "identity_verified": True, "scanned_at": "2026-01-01T00:00:02+00:00",
        }
        sidecar = {
            "format": SIDECAR_FORMAT,
            "evidence_layer": "TOOL_RUNTIME",
            "release_sha256": stage_sha, "release_id": "EXAMPLE",
            "release_phase": "TOOL_RUNTIME",
            "run_id": run_id, "command_id": command_id, "capture_basename": basename,
            "capture_directory": str(recorder_dir), "owner_task": "example-task",
            "generation": 1, "capture_digests": digests, "inner_exit": inner_exit,
            "recorder_wait_returncode": inner_exit & 255,
            "source_pre": recorded, "source_post": recorded,
            "protected_pre": protected, "protected_post": protected,
            "resource_status": "CLEAN", "cleanup_source": cleanup_source,
            "epoch": runtime_epoch, "recorder_epoch": runtime_epoch,
            "wrapper_epoch": {"pid": 1, "start_ticks": 1, "boot_id": "0" * 32,
                              "ppid": 1, "session": 1, "group": 1, "missing": [],
                              "complete": True},
            "metadata_ok": True, "metadata_problems": [],
            "created_at": "2026-01-01T00:00:02+00:00",
        }
        path = stage_root / "sidecars" / (run_id + ".json")
        _write_json(path, sidecar)
        return path

    journal_head = {"sequence": 0, "event_id": None}

    def write_journal_event(action, detail):
        """Append one committed event to the one authority journal."""
        authority.mkdir(parents=True, exist_ok=True)
        sequence = journal_head["sequence"] + 1
        event_id = "evt-fixture-%d" % sequence
        event = {
            "format": "narralens.proc0-event@2",
            "event_id": event_id,
            "sequence": sequence,
            "at": "2026-01-01T00:00:03+00:00",
            "action": action,
            "previous_head": dict(journal_head),
            "detail": detail if isinstance(detail, dict) else {},
        }
        with open(authority / JOURNAL_FILENAME, "a", encoding="utf-8") as handle:
            handle.write(json.dumps(event, ensure_ascii=False, sort_keys=True) + "\n")
        journal_head["sequence"] = sequence
        journal_head["event_id"] = event_id
        return event

    def write_admission_event(run_id, command_id, basename, stage_sha, terminal_event,
                              receipt_path):
        """The committed event that publishes one terminal run."""
        return write_journal_event("run-admitted", {
            "run_id": run_id, "command_id": command_id, "capture_basename": basename,
            "release_sha256": stage_sha, "owner_task": "example-task", "generation": 1,
            "phase": "TOOL_RUNTIME",
            "terminal_event_id": terminal_event["event_id"],
            "terminal_sequence": terminal_event["sequence"],
            "terminal_anchor": {"event_id": terminal_event["event_id"],
                                "sequence": terminal_event["sequence"]},
            "receipt": str(receipt_path),
            "receipt_sha256": digest(receipt_path),
        })

    def write_authority_state():
        """The authority state with the committed head of the journal."""
        authority.mkdir(parents=True, exist_ok=True)
        _write_json(authority / STATE_FILENAME, {
            "format": "narralens.proc0-state@2",
            "sequence": journal_head["sequence"],
            "event_id": journal_head["event_id"],
            "generation": 1,
            "bound_release_sha256": digest(final_path),
            "bound_owner_task": "example-task",
            "phase": "TERMINAL",
            "admission": "READY",
            "blocked_reason": None,
            "cancel_requested": False,
            "pending_audit": False,
            "pending_event": None,
            "write_lease": None,
            "slot": None,
            "history": [],
            "committed_head": dict(journal_head),
            "late_cancel_requests": [],
        })

    def write_runtime_extras(stage_root, run_id, command_id, basename, digests, sidecar_path,
                              inner_exit, stage_sha, assertion=None):
        cleanup_source = {
            "kind": "owned_group_scan", "pgid": 4242, "boot_id": "0" * 32,
            "observed_members": [], "vanished_entries": 0, "undeterminable_entries": 0,
            "resource_status": "CLEAN", "waited_returncode": inner_exit & 255,
            "identity_verified": True, "scanned_at": "2026-01-01T00:00:02+00:00",
        }
        credential = {
            "format": CREDENTIAL_FORMAT,
            "command_id": command_id, "capture_basename": basename, "run_id": run_id,
            "release_sha256": stage_sha, "owner_task": "example-task", "generation": 1,
            "phase": "TOOL_RUNTIME",
            "case_ids": ["PROC0-13"], "case_qualified": True,
            "qualified_cases": ["PROC0-13"], "inner_exit": inner_exit,
            "expected_inner_exit": inner_exit, "recorder_wait_returncode": inner_exit & 255,
            "source": recorded, "source_post": recorded,
            "protected": protected, "protected_post": protected,
            "capture_digests": digests, "sidecar": str(sidecar_path),
            "sidecar_sha256": digest(sidecar_path), "assertion_reached": True,
            "cleanup": {"required": True, "verified": True, "source": cleanup_source},
            "resource_status": "CLEAN", "problems": [], "source_drift": [],
            "case_passed": True, "created_at": "2026-01-01T00:00:02+00:00",
        }
        if assertion is not None:
            credential["case_id"] = "PROC0-13"
            credential["assertion"] = assertion
            credential["expected_failure_requirement"] = {
                "assertion": assertion, "cleanup_required": True}
        credential_path = stage_root / "credentials" / (run_id + ".json")
        _write_json(credential_path, credential)
        terminal_event = write_journal_event("run-terminal", {
            "run_id": run_id, "command_id": command_id, "capture_basename": basename,
            "release_sha256": stage_sha, "owner_task": "example-task", "generation": 1,
            "phase": "TOOL_RUNTIME",
            "inner_exit": inner_exit,
            "outer": inner_exit & 255,
            "metadata_ok": True,
            "recorder_wait_returncode": inner_exit & 255,
            "capture_digests": digests, "sidecar": str(sidecar_path),
            "sidecar_sha256": digest(sidecar_path),
            "credential": str(credential_path),
            "credential_sha256": digest(credential_path),
            "resource_status": "CLEAN",
        })
        receipt = {
            "format": "narralens.proc0-terminal-receipt@2", "run_id": run_id,
            "command_id": command_id, "capture_basename": basename,
            "event_id": terminal_event["event_id"], "sequence": terminal_event["sequence"],
            "release_sha256": stage_sha, "owner_task": "example-task", "generation": 1,
            "phase": "TOOL_RUNTIME",
            "capture_digests": digests, "sidecar": str(sidecar_path),
            "sidecar_sha256": digest(sidecar_path), "credential": str(credential_path),
            "credential_sha256": digest(credential_path), "inner_exit": inner_exit,
            "recorder_wait_returncode": inner_exit & 255, "resource_status": "CLEAN",
            "recorder_epoch": runtime_epoch,
            "created_at": "2026-01-01T00:00:03+00:00",
        }
        receipt_path = stage_root / "receipts" / (run_id + ".json")
        _write_json(receipt_path, receipt)
        return credential_path, receipt_path, terminal_event

    direct_digests = write_capture("example-direct-001", command_direct, 0)
    helper_pass_digests = write_capture("example-helper-pass-001", command_helper0, 0)
    helper_fail_digests = write_capture(
        "example-helper-fail-001", command_helper1, 1,
        log_text="TOOL_HELPER_EXPECTED_FAILURE\n")
    direct_sidecar = write_bootstrap_sidecar(
        l1_root, "example-direct-001", "direct", 0, "example-run-direct",
        direct_digests, digest(l1_path))
    pass_sidecar = write_runtime_sidecar(
        l3_root, "example-helper-pass-001", "helper0", 0, "example-run-pass",
        helper_pass_digests, digest(l3_path), "owned_group_scan")
    fail_sidecar = write_runtime_sidecar(
        l3_root, "example-helper-fail-001", "helper1", 1, "example-run-fail",
        helper_fail_digests, digest(l3_path), "owned_group_scan")
    pass_credential, pass_receipt, pass_terminal = write_runtime_extras(
        l3_root, "example-run-pass", "helper0", "example-helper-pass-001", helper_pass_digests,
        pass_sidecar, 0, digest(l3_path))
    write_admission_event("example-run-pass", "helper0", "example-helper-pass-001",
                          digest(l3_path), pass_terminal, pass_receipt)
    fail_credential, fail_receipt, fail_terminal = write_runtime_extras(
        l3_root, "example-run-fail", "helper1", "example-helper-fail-001", helper_fail_digests,
        fail_sidecar, 1, digest(l3_path),
        assertion="TOOL_HELPER_EXPECTED_FAILURE")
    write_admission_event("example-run-fail", "helper1", "example-helper-fail-001",
                          digest(l3_path), fail_terminal, fail_receipt)
    l1_block = {
        "path": str(l1_path), "sha256": digest(l1_path), "phase": "BOOTSTRAP_CODE",
        "recorded_source": recorded, "protected_inputs": protected,
    }
    l3_block = {
        "path": str(l3_path), "sha256": digest(l3_path), "phase": "TOOL_RUNTIME",
        "recorded_source": recorded, "protected_inputs": protected,
    }
    packet = {
        "format": PACKET_FORMAT,
        "status": "READY_FOR_REVIEW",
        "release": {"path": str(final_path), "sha256": digest(final_path)},
        "contract": contract,
        "source": recorded,
        "required_cases": ["PROC0-13"],
        "cases": [
            {
                "id": "PROC0-13",
                "implementation": "COMPLETE",
                "production_entry": "tools/run-delivery.py::run",
                "test_name": "synthetic example, not executed",
                "evidence": [
                    {
                        "slot_id": "L1_DIRECT", "approved_stage_release": "L1",
                        "command_id": "direct", "capture_basename": "example-direct-001",
                        "run_id": "example-run-direct", "level": "D1",
                        "expected_inner_exit": 0, "expected_failure_requirement": None,
                        "stage_release": l1_block,
                        "command_capture": str(recorder_dir / "example-direct-001"),
                        "sidecar": str(direct_sidecar),
                        "expected_failure_artifact": None,
                    },
                ],
            },
        ],
    }
    packet["cases"][0]["evidence"].append({
        "slot_id": "L3_SUCCESS", "approved_stage_release": "L3", "command_id": "helper0",
        "capture_basename": "example-helper-pass-001", "run_id": "example-run-pass",
        "level": "TOOL_RUNTIME", "expected_inner_exit": 0,
        "expected_failure_requirement": None,
        "stage_release": l3_block,
        "command_capture": str(recorder_dir / "example-helper-pass-001"),
        "sidecar": str(pass_sidecar),
        "expected_failure_artifact": None,
    })
    packet["cases"][0]["evidence"].append({
        "slot_id": "L3_EXPECTED_FAILURE", "approved_stage_release": "L3", "command_id": "helper1",
        "capture_basename": "example-helper-fail-001", "run_id": "example-run-fail",
        "level": "TOOL_RUNTIME", "expected_inner_exit": 1,
        "expected_failure_requirement": {"assertion": "TOOL_HELPER_EXPECTED_FAILURE",
                                          "cleanup_required": True},
        "stage_release": l3_block,
        "command_capture": str(recorder_dir / "example-helper-fail-001"),
        "sidecar": str(fail_sidecar),
        "expected_failure_artifact": str(fail_credential),
    })
    packet_path = root / "PACKET.json"
    _write_json(packet_path, packet)
    # The authority state carries the committed head of the journal that
    # published the terminal runs.
    write_authority_state()
    return {
        "root": root,
        "project": project,
        "release_path": final_path,
        "release_sha": digest(final_path),
        "release": final_release,
        "packet_path": packet_path,
        "packet": packet,
        "l1_release_path": l1_path,
        "l1_release_sha": digest(l1_path),
        "l3_release_path": l3_path,
        "l3_release_sha": digest(l3_path),
        "recorded_source": recorded,
        "protected_inputs": protected,
        "recorder_dir": recorder_dir,
        "l1_root": l1_root,
        "l3_root": l3_root,
        "authority": authority,
        "captures": {
            "example-direct-001": {"digests": direct_digests, "sidecar": str(direct_sidecar)},
            "example-helper-pass-001": {"digests": helper_pass_digests,
                                        "sidecar": str(pass_sidecar),
                                        "credential": str(pass_credential),
                                        "receipt": str(pass_receipt)},
            "example-helper-fail-001": {"digests": helper_fail_digests,
                                        "sidecar": str(fail_sidecar),
                                        "credential": str(fail_credential),
                                        "receipt": str(fail_receipt)},
        },
    }


def self_test():
    """Synthetic positive and negative metadata branches of this exact checker."""
    import copy
    results = {}
    with tempfile.TemporaryDirectory(prefix="narralens-proc0-checker-") as tmp:
        fixture = build_synthetic_fixture(Path(tmp))
        packet = fixture["packet"]
        packet_path = fixture["packet_path"]
        release_path = fixture["release_path"]
        release_sha = fixture["release_sha"]
        problems = check(release_path, release_sha, packet_path)
        if problems:
            raise AssertionError("complete packet must be admitted: %s" % problems)
        results["complete_packet_admitted"] = True

        def snapshot():
            data = {}
            paths = list(fixture["recorder_dir"].glob("*"))
            paths += list(fixture["root"].glob("*.json"))
            paths += list(fixture["authority"].glob("*"))
            paths += [p for p in fixture["l1_root"].rglob("*") if p.is_file()]
            paths += [p for p in fixture["l3_root"].rglob("*") if p.is_file()]
            for path in paths:
                if path.is_file():
                    data[path] = path.read_bytes()
            return data

        def restore(data):
            for path, blob in data.items():
                path.write_bytes(blob)

        def reject(label, mutate, expect=None):
            before = snapshot()
            try:
                broken = copy.deepcopy(packet)
                mutate(broken, fixture)
                path = fixture["root"] / ("packet-%s.json" % label)
                _write_json(path, broken)
                found = check(release_path, release_sha, path)
            finally:
                restore(before)
            if not found:
                raise AssertionError("%s must be rejected" % label)
            if expect and not any(expect in problem for problem in found):
                raise AssertionError("%s must be refused for %s, got %s" % (label, expect, found))
            results[label] = found[0]
            if check(release_path, release_sha, packet_path):
                raise AssertionError("the positive packet must stay admissible after %s" % label)

        def drop_slot(slot_id):
            def mutate(broken, _fixture):
                for case in broken["cases"]:
                    if case["id"] == "PROC0-13":
                        case["evidence"] = [row for row in case["evidence"]
                                            if row["slot_id"] != slot_id]
            return mutate

        def rebind_runtime_capture(basename, run_id):
            """Re-bind the digest chain of one synthetic runtime capture.

            The six original pieces, the sidecar, the credential, the receipt
            and the two committed events of a run bind each other by their
            real digests.  A negative that changes one of them must keep the
            layers above it valid, or the checker refuses it for the stronger
            reason of a broken binding and the branch under test is never
            reached at all.

            This re-computes exactly those bindings of this synthetic fixture:
            the actual bytes, then the sidecar, the credential, the receipt
            and the two events that name them, each with the digest of the
            artefact it really names.  It changes no runtime rule, it repairs
            nothing outside the fixture and it is not a test of any single
            field.  It is called by the negatives that need their upper layers
            intact and by no other one: a negative of a digest binding keeps
            its broken binding and is still refused for that reason.
            """
            base = fixture["recorder_dir"] / basename
            digests = {}
            for suffix in CAPTURE_SUFFIXES:
                piece = Path(str(base) + suffix)
                digests[suffix] = digest(piece) if piece.is_file() else None
            sidecar_path = Path(fixture["captures"][basename]["sidecar"])
            credential_path = Path(fixture["captures"][basename]["credential"])
            receipt_path = Path(fixture["captures"][basename]["receipt"])
            sidecar = json.loads(sidecar_path.read_text())
            sidecar["capture_digests"] = digests
            _write_json(sidecar_path, sidecar)
            sidecar_sha = digest(sidecar_path)
            credential = json.loads(credential_path.read_text())
            credential["capture_digests"] = digests
            credential["sidecar_sha256"] = sidecar_sha
            _write_json(credential_path, credential)
            credential_sha = digest(credential_path)
            receipt = json.loads(receipt_path.read_text())
            receipt["capture_digests"] = digests
            receipt["sidecar_sha256"] = sidecar_sha
            receipt["credential_sha256"] = credential_sha
            _write_json(receipt_path, receipt)
            receipt_sha = digest(receipt_path)
            journal_path = fixture["authority"] / JOURNAL_FILENAME
            records = [json.loads(line) for line in journal_path.read_text().splitlines()
                       if line.strip()]
            for record in records:
                detail = record.get("detail") or {}
                if detail.get("run_id") != run_id:
                    continue
                if record.get("action") == "run-terminal":
                    detail["capture_digests"] = digests
                    detail["sidecar_sha256"] = sidecar_sha
                    detail["credential_sha256"] = credential_sha
                elif record.get("action") == "run-admitted":
                    detail["receipt_sha256"] = receipt_sha
            journal_path.write_text("".join(
                json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                for record in records))

        reject("missing_l1_direct", drop_slot("L1_DIRECT"), "REJECTED_MISSING_REQUIRED_EVIDENCE")
        reject("missing_l3_success", drop_slot("L3_SUCCESS"), "REJECTED_MISSING_REQUIRED_EVIDENCE")
        reject("missing_l3_expected_failure", drop_slot("L3_EXPECTED_FAILURE"),
               "REJECTED_MISSING_REQUIRED_EVIDENCE")

        def empty_evidence(broken, _fixture):
            for case in broken["cases"]:
                case["evidence"] = []
        reject("empty_evidence", empty_evidence, "no evidence array")

        def partial_status(broken, _fixture):
            broken["status"] = "PARTIAL"
        reject("partial_status", partial_status, "packet status is")

        def replace_release(broken, _fixture):
            broken["release"] = {"path": str(fixture["release_path"]), "sha256": "c" * 64}
        reject("replaced_release_reference", replace_release, "REJECTED_PACKET_RELEASE_REPLACED")

        def missing_contract(broken, _fixture):
            broken.pop("contract", None)
        reject("missing_contract_binding", missing_contract, "no contract binding")

        def trimmed_source(broken, _fixture):
            broken["source"] = broken["source"][:-1]
        reject("trimmed_source_inventory", trimmed_source, "source inventory differs")

        def trimmed_cases(broken, _fixture):
            broken["required_cases"] = []
        reject("trimmed_case_inventory", trimmed_cases, "required cases differ")

        def swap_alias(broken, _fixture):
            for case in broken["cases"]:
                for row in case["evidence"]:
                    if row["slot_id"] == "L1_DIRECT":
                        row["approved_stage_release"] = "L3"
        reject("stage_alias_swapped", swap_alias, "SLOT_BINDING_MISMATCH")

        def unapproved_stage(broken, fixture):
            for case in broken["cases"]:
                for row in case["evidence"]:
                    if row["slot_id"] == "L3_SUCCESS":
                        row["stage_release"] = {
                            "path": str(fixture["root"] / "unauthorized-same-source-release.json"),
                            "sha256": "b" * 64, "phase": "TOOL_RUNTIME",
                            "recorded_source": fixture["recorded_source"],
                            "protected_inputs": fixture["protected_inputs"]}
        reject("unapproved_same_source_stage", unapproved_stage, "UNAPPROVED_STAGE_RELEASE")

        def wrong_level(broken, _fixture):
            for case in broken["cases"]:
                for row in case["evidence"]:
                    if row["slot_id"] == "L3_SUCCESS":
                        row["level"] = "D1"
        reject("wrong_evidence_level", wrong_level, "SLOT_BINDING_MISMATCH")

        def wrong_capture(broken, fixture):
            for case in broken["cases"]:
                for row in case["evidence"]:
                    if row["slot_id"] == "L1_DIRECT":
                        row["capture_basename"] = "example-helper-pass-001"
                        row["run_id"] = "example-run-pass"
                        row["command_id"] = "helper0"
                        row["command_capture"] = str(
                            fixture["recorder_dir"] / "example-helper-pass-001")
        reject("capture_from_another_case", wrong_capture, "SLOT_BINDING_MISMATCH")

        def external_sidecar(broken, fixture):
            sentinel = fixture["root"] / "sentinel-sidecar.json"
            sentinel.write_text(json.dumps({"secret": "sentinel"}))
            for case in broken["cases"]:
                for row in case["evidence"]:
                    if row["slot_id"] == "L1_DIRECT":
                        row["sidecar"] = str(sentinel)
        reject("external_sidecar_path", external_sidecar,
               "the sidecar path is not the derived location")

        def external_capture(broken, fixture):
            sentinel = fixture["root"] / "sentinel-capture"
            sentinel.write_text("sentinel")
            for case in broken["cases"]:
                for row in case["evidence"]:
                    if row["slot_id"] == "L1_DIRECT":
                        row["command_capture"] = str(sentinel)
        reject("external_capture_path", external_capture,
               "the capture path is not the derived location")

        def credential_sidecar_elsewhere(broken, fixture):
            for case in broken["cases"]:
                for row in case["evidence"]:
                    if row["slot_id"] == "L3_EXPECTED_FAILURE":
                        row["expected_failure_artifact"] = str(
                            fixture["captures"]["example-helper-pass-001"]["credential"])
        reject("credential_references_another_credential", credential_sidecar_elsewhere,
               "the failure artifact path is not the derived location")

        def sidecar_is_a_list(broken, fixture):
            path = Path(fixture["captures"]["example-direct-001"]["sidecar"])
            path.write_text("[]")
        reject("sidecar_is_not_an_object", sidecar_is_a_list,
               "the sidecar is not a JSON object")

        def credential_is_a_list(broken, fixture):
            path = Path(fixture["captures"]["example-helper-fail-001"]["credential"])
            path.write_text("[]")
        reject("credential_is_not_an_object", credential_is_a_list,
               "the run credential is not a JSON object")

        def sidecar_inner_differs(broken, fixture):
            path = Path(fixture["captures"]["example-direct-001"]["sidecar"])
            sidecar = json.loads(path.read_text())
            sidecar["inner_exit"] = 5
            sidecar["recorder_wait_returncode"] = 5
            path.write_text(json.dumps(sidecar, indent=2, sort_keys=True))
        reject("sidecar_inner_differs_from_originals", sidecar_inner_differs,
               "sidecar inner exit 5 differs from the original capture exit")

        def assertion_not_in_log(broken, fixture):
            log = fixture["recorder_dir"] / "example-helper-fail-001.txt"
            log.write_text("nothing here\n")
            result = fixture["recorder_dir"] / "example-helper-fail-001.result.json"
            payload = json.loads(result.read_text())
            payload["log_sha256"] = digest(log)
            result.write_text(json.dumps(payload, indent=2, sort_keys=True))
            # The log is the only thing that changed.  The layers above it are
            # re-bound to the new bytes, so the only error that is left is the
            # assertion that the log does not contain.
            rebind_runtime_capture("example-helper-fail-001", "example-run-fail")
        reject("assertion_not_reached_in_log", assertion_not_in_log,
               "does not contain the required assertion")

        def receipt_missing(broken, fixture):
            Path(fixture["captures"]["example-helper-pass-001"]["receipt"]).unlink()
        reject("terminal_receipt_missing", receipt_missing, "terminal receipt is missing")

        def receipt_event_unknown(broken, fixture):
            path = Path(fixture["captures"]["example-helper-pass-001"]["receipt"])
            receipt = json.loads(path.read_text())
            receipt["event_id"] = "evt-not-committed"
            path.write_text(json.dumps(receipt, indent=2, sort_keys=True))
        reject("receipt_names_an_uncommitted_event", receipt_event_unknown,
               "no committed authority event")

        def credential_cleanup_differs(broken, fixture):
            path = Path(fixture["captures"]["example-helper-fail-001"]["credential"])
            credential = json.loads(path.read_text())
            credential["cleanup"]["source"]["pgid"] = 999
            path.write_text(json.dumps(credential, indent=2, sort_keys=True))
            # Only the cleanup source of the credential is wrong.  The layers
            # above it are re-bound to the new bytes, so the checker reaches
            # the comparison of the cleanup source instead of the stronger
            # reason of a broken digest binding.
            rebind_runtime_capture("example-helper-fail-001", "example-run-fail")
        reject("credential_cleanup_source_differs", credential_cleanup_differs,
               "cleanup source differs from the sidecar")

        def sidecar_format_swapped(broken, fixture):
            path = Path(fixture["captures"]["example-direct-001"]["sidecar"])
            sidecar = json.loads(path.read_text())
            sidecar["format"] = SIDECAR_FORMAT
            path.write_text(json.dumps(sidecar, indent=2, sort_keys=True))
        reject("sidecar_formats_are_not_interchangeable", sidecar_format_swapped,
               "unsupported BOOTSTRAP_CODE format")

        def run_credential_missing(broken, fixture):
            Path(fixture["captures"]["example-helper-pass-001"]["credential"]).unlink()
        reject("run_credential_is_missing", run_credential_missing, "run credential is missing")

        def receipt_credential_digest(broken, fixture):
            path = Path(fixture["captures"]["example-helper-pass-001"]["receipt"])
            receipt = json.loads(path.read_text())
            receipt["credential_sha256"] = "b" * 64
            path.write_text(json.dumps(receipt, indent=2, sort_keys=True))
        reject("receipt_does_not_bind_the_credential", receipt_credential_digest,
               "does not bind the credential")

        def sidecar_metadata_not_ok(broken, fixture):
            path = Path(fixture["captures"]["example-helper-pass-001"]["sidecar"])
            sidecar = json.loads(path.read_text())
            sidecar["metadata_ok"] = False
            path.write_text(json.dumps(sidecar, indent=2, sort_keys=True))
        reject("sidecar_does_not_certify_the_metadata", sidecar_metadata_not_ok,
               "does not certify the metadata")

        def terminal_event_metadata_not_ok(broken, fixture):
            path = fixture["authority"] / JOURNAL_FILENAME
            records = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
            for record in records:
                if record.get("action") == "run-terminal":
                    record["detail"]["metadata_ok"] = False
            path.write_text("".join(
                json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                for record in records))
        reject("terminal_event_does_not_certify_the_metadata", terminal_event_metadata_not_ok,
               "the terminal that the admission event binds does not certify its metadata")

        def committed_head_names_no_event(broken, fixture):
            path = fixture["authority"] / STATE_FILENAME
            state = json.loads(path.read_text())
            # The state and its head name the same event, so the state itself
            # must name no event either.  Otherwise the state contradicts
            # itself and the checker refuses it for that stronger reason
            # before the head is ever read.
            state["event_id"] = None
            state["committed_head"] = {"sequence": state["committed_head"]["sequence"],
                                       "event_id": None}
            path.write_text(json.dumps(state, indent=2, sort_keys=True))
        # The state relation is proved before the journal below it is read:
        # a committed head that names no event is refused there first, with
        # the reason of that relation.  The label and the target of the
        # negative stay the same.
        reject("the_committed_head_names_no_event", committed_head_names_no_event,
               "a committed head must name its event")

        def broken_journal_line(broken, fixture):
            path = fixture["authority"] / JOURNAL_FILENAME
            with open(path, "a", encoding="utf-8") as handle:
                handle.write("{ not json\n")
        reject("a_broken_journal_line_is_not_skipped", broken_journal_line,
               "REJECTED_JOURNAL_BROKEN")

        if check(release_path, "0" * 64, packet_path):
            results["wrong_external_sha_rejected"] = True
        else:
            raise AssertionError("a wrong external release digest must be rejected")

    return {
        "scope": "SYNTHETIC_METADATA_ONLY",
        "negative_branches": sorted(results),
        "business_acceptance": False,
        "note": "metadata admission only; no product, runtime or review acceptance is implied",
    }


def release_phase(release_path):
    """The phase of a root release, used for the phase specific status."""
    try:
        raw, _identity = read_constrained_bytes(release_path)
        release = json.loads(raw.decode("utf-8"))
    except (OSError, ValueError):
        return None
    phase = release.get("phase") if isinstance(release, dict) else None
    return phase if phase in OUTPUT_STATUS else None


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="check-delivery-spec.py",
        description="PROC-0 metadata admission checker (never a business or runtime acceptance)",
    )
    parser.add_argument("--release", type=str)
    parser.add_argument("--expected-release-sha256", type=str)
    parser.add_argument("--packet", type=str)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args(argv)

    if args.self_test:
        try:
            print(json.dumps(self_test(), ensure_ascii=False, indent=2, sort_keys=True))
        except AssertionError as error:
            print(json.dumps({"scope": "SYNTHETIC_METADATA_ONLY", "status": "FAILED",
                              "detail": str(error), "business_acceptance": False},
                             ensure_ascii=False, indent=2, sort_keys=True))
            raise SystemExit(2)
        raise SystemExit(0)

    if not args.release or not args.expected_release_sha256 or not args.packet:
        parser.error(
            "--release, --expected-release-sha256 and --packet are required "
            "(only --self-test may run without the external MAIN trust root)"
        )

    try:
        problems = check(args.release, args.expected_release_sha256, args.packet)
    except (OSError, ValueError, TypeError, KeyError) as error:
        problems = ["unreadable/incomplete metadata: " + type(error).__name__]
    phase = release_phase(args.release)
    if problems:
        status = "REJECTED"
    else:
        status = OUTPUT_STATUS.get(phase, "REJECTED")
    print(json.dumps({
        "status": status,
        "release_phase": phase,
        "problems": problems,
        "business_acceptance": False,
        "note": "metadata readiness is only a review admission, never a product verdict",
    }, ensure_ascii=False, indent=2, sort_keys=True))
    raise SystemExit(2 if problems else 0)


if __name__ == "__main__":
    main()
