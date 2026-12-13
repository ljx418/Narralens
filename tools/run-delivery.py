#!/usr/bin/env python3
"""PROC-0 delivery admission runner (Python standard library only).

Cooperative admission gate for the delivery pipeline.  It enforces the
MAIN-issued release pins, keeps exactly one authoritative state file per
project, uses one short transaction lock and gives every started recorder
exactly one owner.

This tool is NOT an OS isolation boundary.  It does not police arbitrary shell
usage by a same-user agent, it never sends signals to product or recorder
processes, it never reaps processes it did not start and it never claims a
complete fork history.

Contract: docs/process/proc-0/CONTRACT.md (rev4) in the canonical MAIN package.
"""

import argparse
import datetime
import hashlib
import json
import os
import re
import secrets
import stat
import subprocess
import sys
import time
from pathlib import Path

RELEASE_FORMAT = "narralens.proc0-release@3"
STATE_FORMAT = "narralens.proc0-state@2"
SIDECAR_FORMAT = "narralens.proc0-run-sidecar@2"
CREDENTIAL_FORMAT = "narralens.proc0-failure-credential@2"
RECEIPT_FORMAT = "narralens.proc0-terminal-receipt@2"
EVENT_FORMAT = "narralens.proc0-event@2"

# The outer recorder interpreter is fixed here and, where the release pins it,
# by the protected binary digest.  It is never derived from the inner command.
OUTER_INTERPRETER = "/usr/bin/python3.12"

# One admission authority per real project.  The ticket state_root is only the
# artefact root of that ticket; it can never become a second authority.
PROJECT_ARTEFACT_DIRNAME = ("var", "process-admission")
AUTHORITY_DIRNAME = "authority"
STATE_FILENAME = "state.json"
JOURNAL_FILENAME = "journal.jsonl"
LOCK_FILENAME = "lock"
BOOTSTRAP_DIRNAME = "bootstrap"
SIDECARS_DIRNAME = "sidecars"
CREDENTIALS_DIRNAME = "credentials"
RECEIPTS_DIRNAME = "receipts"
LOGS_DIRNAME = "logs"

CAPTURE_SUFFIXES = (".inputs.json", ".cmd.json", ".txt", ".exit", ".result.json", ".claim.json")
BASENAME_RE = re.compile(r"[A-Za-z0-9_-]+")
RECORDER_RUNNER_VERSION = 3
HISTORY_LIMIT = 50
SESSION_SETTLE_SECONDS = 2.0

# The publication lock of the original owner may be retried for a bounded
# time only.  No lock is held while waiting and no child is started again.
PUBLISH_LOCK_TIMEOUT = 2.0
PUBLISH_LOCK_INTERVAL = 0.05

# The publication fact of the one slot that may still own an unfinished
# handback.  It is not a second scheduling authority.
PUBLICATION_STATES = ("NONE", "PENDING", "COMMITTED", "BLOCKED")

# The events that really close a run.  The terminal anchor of a slot names
# one of them and nothing else: the anchor of a slot is the identity of the
# terminal event of that run.  The same set is written down in the checker.
TERMINAL_EVENT_ACTIONS = ("run-terminal", "run-no-child")
# The required shape of the detail of every action and the strict integers
# of that detail.  The producer always writes these keys, so a record that
# does not carry one of them is a broken history and never a detail with a
# default.  A run that never had a child has a detail of its own shape and
# is not asked for the exit and the wait of a run that had one.  The same
# tables are written down in the checker, so that the two validators are
# compared field by field.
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
TERMINAL_DETAIL_INTS = ("inner_exit", "outer", "generation")
ADMISSION_DETAIL_INTS = ("generation", "terminal_sequence")

# The sentinel of a fact that was not provided at all.  It is not a null: a
# null is a value of the slot and it is compared like any other value, while
# this sentinel means that the caller asked for no comparison.  A missing or
# a null fact is never read as "there is nothing to compare".  The same
# sentinel is written down in the checker.
NO_EXPECTED_FACT = object()

# The complete identity of one run: the facts that the release, the slot,
# the terminal, the receipt and the admission all carry.  The phase of the
# run is the phase of the release and never the phase of the state: the
# state has a lifecycle phase of its own ("TERMINAL", "UNKNOWN", ...) and
# the two are never the same field.  The same set is written down in the
# checker, so that the two validators are compared field by field.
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
# is written down in the checker, so that the two validators are
# compared field by field.
RUN_IDENTITY_PHASES = ("TOOL_RUNTIME",)

STATE_PHASES = ("IDLE", "WRITING", "STARTING", "RUNNING", "TERMINAL", "UNKNOWN")
# The phases a slot of the authority may carry.  A live slot is STARTING,
# RUNNING or UNKNOWN, a closed one is TERMINAL: the phase of a slot is one
# of these four and nothing else.  The same set is written down in the
# checker, so that the two validators are compared field by field.
SLOT_PHASES = ("STARTING", "RUNNING", "TERMINAL", "UNKNOWN")
STATE_ADMISSIONS = ("READY", "BLOCKED")

# The one phase this entry is authorised to execute and the one runtime it
# may run.  The bootstrap phase belongs to the original recorder and the
# fixed observer; the final phase is not an execution phase.
RUN_PHASE = "TOOL_RUNTIME"
RUN_RUNTIME_CLASSES = ("FINITE_TOOL_HELPER",)
REQUIRED_STATE_FIELDS = {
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
REQUIRED_SLOT_FIELDS = (
    "run_id", "command_id", "capture_basename", "capture_directory",
    "owner_task", "generation", "release_sha256", "phase", "started_at",
    "publication", "terminal",
)
REQUIRED_LEASE_FIELDS = (
    "owner_task", "nonce", "generation", "release_sha256", "release_id", "started_at",
)

EXIT_OK = 0
EXIT_REJECTED = 2
EXIT_INTERNAL = 3


class AdmissionError(Exception):
    """A refusal that must never be silently downgraded to a pass."""

    def __init__(self, reason, detail=None):
        super().__init__(reason)
        self.reason = reason
        self.detail = detail if isinstance(detail, dict) else {"info": str(detail)}


def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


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


def authority_project_root(authority):
    """The project root that owns an authority, from the fixed artefact layout.

    The authority of a project always lives under the artefact root of that
    project, so the root is the fixed number of levels above it.  It is the
    root every derived file of this project is anchored to.
    """
    root = Path(authority)
    for _part in PROJECT_ARTEFACT_DIRNAME:
        root = root.parent
    return root.parent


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


def read_constrained_bytes(path, base=None, pin=False):
    """Read one file under a constrained identity, once, from one descriptor.

    Every level between the filesystem root and the file is opened as a
    directory without following a link and its identity is checked, and the
    file itself is opened without following a link and is checked to be a
    regular file.  The bytes come from that one descriptor, so the buffer
    that is hashed is the buffer that is parsed and the one that the
    assertions consume.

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
        raise AdmissionError("CONSTRAINED_READ_UNSUPPORTED",
                             {"path": str(path), "primitive": "dir_fd/O_NOFOLLOW/O_DIRECTORY"})
    absolute = path if path.is_absolute() else Path.cwd() / path
    # The path is normalised on the lexical level before anything is opened: a
    # path may not escape its own root, and it is never resolved through a
    # link that it does not name itself.
    parts = []
    for part in (absolute.parts[1:] if absolute.anchor else absolute.parts):
        if part in ("", "."):
            continue
        if part == "..":
            raise AdmissionError("READ_PATH_ESCAPES_ITS_ROOT", {"path": str(absolute)})
        parts.append(part)
    if base is not None and not pin:
        # The base is a lexical containment check of a derived file: the walk
        # itself always starts at the filesystem root and covers every real
        # ancestor of the target, so the two are never mixed.
        base = Path(base)
        try:
            absolute.relative_to(base)
        except ValueError:
            raise AdmissionError("DERIVED_PATH_OUTSIDE_PROJECT",
                                 {"path": str(absolute), "base": str(base)})
    if not parts:
        raise AdmissionError("READ_TARGET_MISSING", {"path": str(absolute)})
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
                raise AdmissionError("DERIVED_LEVEL_NOT_A_DIRECTORY", {"level": part})
            directory = child
        file_fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW, dir_fd=directory)
        info = os.fstat(file_fd)
        if not stat.S_ISREG(info.st_mode):
            raise AdmissionError("READ_TARGET_NOT_A_REGULAR_FILE", {"path": str(absolute)})
        identity = (info.st_dev, info.st_ino)
        raw = read_descriptor_bytes(file_fd, absolute)
    except AdmissionError as error:
        main_error = error
    except OSError as error:
        main_error = AdmissionError("CONSTRAINED_READ_FAILED",
                                    {"path": str(absolute), "errno": error.errno,
                                     "reason": type(error).__name__,
                                     "phase": "constrained_read"})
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
            main_error.detail["close_errno"] = close_error.errno
        raise main_error
    if close_error is not None:
        # A read whose descriptors could not all be closed is not a trusted
        # read: no buffer of it is returned.
        raise AdmissionError("CONSTRAINED_READ_CLOSE_FAILED",
                             {"path": str(absolute), "errno": close_error.errno,
                              "phase": "descriptor_close",
                              "reason": type(close_error).__name__})
    return raw, identity


def sha256_constrained(path, base=None, pin=False):
    """The digest of one file that was read under a constrained identity."""
    raw, _identity = read_constrained_bytes(path, base=base, pin=pin)
    return sha256_bytes(raw)


def json_from_buffer(raw, what):
    """One JSON document out of a buffer that was already read."""
    try:
        return json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        raise AdmissionError("JSON_UNREADABLE", {"what": what, "detail": str(error)})


def read_json_constrained(path, base=None, pin=False):
    """One JSON document that was read under a constrained identity."""
    raw, _identity = read_constrained_bytes(path, base=base, pin=pin)
    try:
        return json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        raise AdmissionError("JSON_UNREADABLE", {"path": str(path), "detail": str(error)})


def read_json_and_digest_constrained(path, base=None, pin=False):
    """One JSON document and the digest of the very same bytes.

    The document and its digest belong to one read: a file that changes
    between the two can never be reported as one and the same file.
    """
    raw, _identity = read_constrained_bytes(path, base=base, pin=pin)
    value = sha256_bytes(raw)
    try:
        document = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None, value
    return document, value


def sha256_file(path):
    """The digest of one file that was read under a constrained identity.

    There is no unchecked path read left in this tool: a file that cannot be
    opened under its own identity is refused and never digested.
    """
    path = Path(path)
    try:
        raw, _identity = read_constrained_bytes(path)
    except AdmissionError as error:
        raise AdmissionError("FILE_UNREADABLE",
                             {"path": str(path), "reason_detail": error.reason,
                              "detail": error.detail})
    return sha256_bytes(raw)


def read_json_file(path, what):
    """Read one JSON document under a constrained identity."""
    try:
        raw, _identity = read_constrained_bytes(path)
    except AdmissionError as error:
        raise AdmissionError(what + "_UNREADABLE",
                             {"path": str(path), "reason_detail": error.reason,
                              "detail": error.detail})
    try:
        return json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        raise AdmissionError(what + "_UNPARSABLE", {"path": str(path), "detail": str(error)})


def _require(condition, reason, detail=None):
    if not condition:
        raise AdmissionError(reason, detail)


def is_repo_relative(name):
    return (
        isinstance(name, str)
        and name != ""
        and not Path(name).is_absolute()
        and ".." not in Path(name).parts
    )


def is_safe_basename(name):
    """An ASCII name without a trailing newline, a slash, a dot or a space."""
    return (
        isinstance(name, str)
        and name != ""
        and all(ord(ch) < 128 for ch in name)
        and BASENAME_RE.fullmatch(name) is not None
    )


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
    that chain would move the artefact out of the project, and a level that
    cannot be observed is never read as an absence.  A level that does not
    exist yet is not a link: nothing below it can be one either.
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


# ---------------------------------------------------------------------------
# release handling
# ---------------------------------------------------------------------------

def load_release(release_path, expected_sha256):
    """Load the MAIN release.  The external path + digest is the only trust root.

    The file is read exactly once: the digest and the parsed document belong
    to the very same bytes.  A release that is replaced between two reads can
    never be reported as one and the same release.
    """
    _require(expected_sha256, "EXPECTED_RELEASE_SHA256_REQUIRED")
    path = Path(release_path)
    _require(path.is_file(), "RELEASE_FILE_MISSING", {"path": str(path)})
    # The release is the external trust root: it is read once, under a
    # constrained identity, and the digest and the parsed document belong to
    # those very bytes.
    raw, _identity = read_constrained_bytes(path)
    actual = sha256_bytes(raw)
    _require(
        actual == expected_sha256,
        "RELEASE_SHA256_MISMATCH",
        {"expected": expected_sha256, "actual": actual, "path": str(path)},
    )
    try:
        release = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        raise AdmissionError("RELEASE_UNPARSABLE", {"path": str(path), "detail": str(error)})
    _require(isinstance(release, dict), "RELEASE_NOT_OBJECT")
    return release, actual


def validate_release(release):
    _require(release.get("format") == RELEASE_FORMAT, "RELEASE_FORMAT_UNSUPPORTED",
             {"format": release.get("format")})
    phase = release.get("phase")
    _require(phase in ("BOOTSTRAP_CODE", "TOOL_RUNTIME", "FINAL_METADATA"),
             "RELEASE_PHASE_UNKNOWN", {"phase": phase})
    _require(isinstance(release.get("release_id"), str) and release["release_id"],
             "RELEASE_ID_MISSING")
    _require(isinstance(release.get("owner_task"), str) and release["owner_task"],
             "RELEASE_OWNER_TASK_MISSING")
    generation = release.get("generation")
    _require(isinstance(generation, int) and not isinstance(generation, bool) and generation >= 0,
             "RELEASE_GENERATION_INVALID", {"generation": generation})
    project_root = release.get("project_root")
    _require(isinstance(project_root, str) and os.path.isabs(project_root),
             "RELEASE_PROJECT_ROOT_INVALID")
    root = Path(project_root)
    _require(root.is_dir(), "RELEASE_PROJECT_ROOT_MISSING", {"project_root": project_root})
    artefact_root = release.get("state_root")
    _require(isinstance(artefact_root, str) and os.path.isabs(artefact_root),
             "RELEASE_STATE_ROOT_INVALID")
    expected_prefix = root.joinpath(*PROJECT_ARTEFACT_DIRNAME)
    _require(canonical_within(expected_prefix, artefact_root),
             "RELEASE_STATE_ROOT_OUTSIDE_PROJECT_ARTEFACTS",
             {"state_root": artefact_root, "allowed_prefix": str(expected_prefix)})
    _require(anchored_under(root, Path(artefact_root)),
             "RELEASE_STATE_ROOT_NOT_ANCHORED",
             {"state_root": artefact_root, "project_root": str(root)})
    recorder = release.get("recorder")
    _require(isinstance(recorder, dict), "RELEASE_RECORDER_MISSING")
    _require(is_repo_relative(recorder.get("path")), "RELEASE_RECORDER_PATH_INVALID")
    _require(isinstance(recorder.get("sha256"), str) and len(recorder["sha256"]) == 64,
             "RELEASE_RECORDER_SHA_INVALID")

    # recorded_source stays inside the repository; protected_inputs may also be
    # the exact absolute pins MAIN lists (the fixed Python, the MAIN observer).
    recorded = release.get("recorded_source")
    _require(isinstance(recorded, list), "RELEASE_RECORDED_SOURCE_MISSING")
    _seen = set()
    for row in recorded:
        _require(isinstance(row, dict), "RELEASE_RECORDED_SOURCE_ROW_INVALID")
        _require(is_repo_relative(row.get("path")), "RELEASE_RECORDED_SOURCE_PATH_INVALID",
                 {"path": row.get("path")})
        _require(isinstance(row.get("sha256"), str) and len(row["sha256"]) == 64,
                 "RELEASE_RECORDED_SOURCE_SHA_INVALID")
        _require(row["path"] not in _seen, "RELEASE_RECORDED_SOURCE_DUPLICATE",
                 {"path": row["path"]})
        _seen.add(row["path"])
    protected = release.get("protected_inputs")
    _require(isinstance(protected, list), "RELEASE_PROTECTED_INPUTS_MISSING")
    _seen = set()
    for row in protected:
        _require(isinstance(row, dict), "RELEASE_PROTECTED_INPUT_ROW_INVALID")
        path = row.get("path")
        _require(isinstance(path, str) and path != "", "RELEASE_PROTECTED_INPUT_PATH_INVALID")
        _require(is_repo_relative(path) or os.path.isabs(path),
                 "RELEASE_PROTECTED_INPUT_PATH_INVALID", {"path": path})
        _require(isinstance(row.get("sha256"), str) and len(row["sha256"]) == 64,
                 "RELEASE_PROTECTED_INPUT_SHA_INVALID")
        _require(path not in _seen, "RELEASE_PROTECTED_INPUT_DUPLICATE", {"path": path})
        _seen.add(path)

    commands = release.get("commands")
    _require(isinstance(commands, dict) and commands, "RELEASE_COMMANDS_MISSING")
    for command_id, command in commands.items():
        _require(isinstance(command, dict), "RELEASE_COMMAND_INVALID", {"command_id": command_id})
        argv = command.get("argv")
        _require(isinstance(argv, list) and argv, "RELEASE_COMMAND_ARGV_INVALID",
                 {"command_id": command_id})
        for part in argv:
            _require(isinstance(part, str) and part != "", "RELEASE_COMMAND_ARGV_INVALID",
                     {"command_id": command_id})
        _require(isinstance(command.get("cwd"), str) and command["cwd"],
                 "RELEASE_COMMAND_CWD_INVALID", {"command_id": command_id})
        _require(isinstance(command.get("runtime_class"), str) and command["runtime_class"],
                 "RELEASE_COMMAND_RUNTIME_CLASS_INVALID", {"command_id": command_id})
        exit_code = command.get("expected_inner_exit")
        _require(isinstance(exit_code, int) and not isinstance(exit_code, bool),
                 "RELEASE_COMMAND_EXPECTED_EXIT_INVALID", {"command_id": command_id})
        phases = command.get("allowed_phases")
        if phases is not None:
            _require(isinstance(phases, list) and phases, "RELEASE_COMMAND_PHASES_INVALID",
                     {"command_id": command_id})

    required = release.get("required_cases")
    _require(isinstance(required, list) and required, "RELEASE_REQUIRED_CASES_MISSING")
    _require(len(set(required)) == len(required), "RELEASE_REQUIRED_CASES_DUPLICATE")
    bindings = release.get("case_bindings")
    _require(isinstance(bindings, dict), "RELEASE_CASE_BINDINGS_MISSING")
    for case_id in required:
        _require(case_id in bindings, "RELEASE_CASE_BINDING_MISSING", {"case_id": case_id})
        binding = bindings[case_id]
        _require(isinstance(binding, dict), "RELEASE_CASE_BINDING_INVALID", {"case_id": case_id})
        slots = binding.get("required_evidence")
        _require(isinstance(slots, list) and slots, "RELEASE_CASE_SLOTS_MISSING",
                 {"case_id": case_id})
        slot_ids = set()
        for slot in slots:
            _require(isinstance(slot, dict), "RELEASE_CASE_SLOT_INVALID", {"case_id": case_id})
            for field in ("slot_id", "command_id", "capture_basename", "run_id", "level"):
                _require(isinstance(slot.get(field), str) and slot[field],
                         "RELEASE_CASE_SLOT_FIELD_MISSING",
                         {"case_id": case_id, "field": field})
            _require(slot["slot_id"] not in slot_ids, "RELEASE_CASE_SLOT_DUPLICATE",
                     {"case_id": case_id, "slot_id": slot["slot_id"]})
            slot_ids.add(slot["slot_id"])
            exit_code = slot.get("expected_inner_exit")
            _require(isinstance(exit_code, int) and not isinstance(exit_code, bool),
                     "RELEASE_CASE_SLOT_EXIT_INVALID",
                     {"case_id": case_id, "slot_id": slot["slot_id"]})
        alternatives = binding.get("alternatives", [])
        _require(isinstance(alternatives, list), "RELEASE_CASE_ALTERNATIVES_INVALID",
                 {"case_id": case_id})

    allocations = release.get("capture_allocations")
    _require(isinstance(allocations, list), "RELEASE_CAPTURE_ALLOCATIONS_MISSING")
    basenames = set()
    run_ids = set()
    for allocation in allocations:
        _require(isinstance(allocation, dict), "RELEASE_CAPTURE_ALLOCATION_INVALID")
        for field in ("basename", "command_id", "run_id"):
            _require(isinstance(allocation.get(field), str) and allocation[field],
                     "RELEASE_CAPTURE_ALLOCATION_FIELD_MISSING", {"field": field})
        _require(is_safe_basename(allocation["basename"]),
                 "RELEASE_CAPTURE_ALLOCATION_BASENAME_INVALID",
                 {"basename": allocation["basename"]})
        _require(is_safe_basename(allocation["run_id"]),
                 "RELEASE_CAPTURE_ALLOCATION_RUN_ID_INVALID",
                 {"run_id": allocation["run_id"]})
        _require(allocation["basename"] not in basenames,
                 "RELEASE_CAPTURE_ALLOCATION_BASENAME_DUPLICATE",
                 {"basename": allocation["basename"]})
        _require(allocation["run_id"] not in run_ids,
                 "RELEASE_CAPTURE_ALLOCATION_RUN_ID_DUPLICATE",
                 {"run_id": allocation["run_id"]})
        basenames.add(allocation["basename"])
        run_ids.add(allocation["run_id"])
        case_ids = allocation.get("case_ids")
        _require(isinstance(case_ids, list) and case_ids, "RELEASE_CAPTURE_ALLOCATION_CASES_MISSING",
                 {"basename": allocation["basename"]})
    ambiguous = _ambiguous_failure_requirements(release)
    if ambiguous:
        # A run that could be qualified by two different assertions is refused
        # before it runs: the qualification of that run is not decided.
        _require(False, "RELEASE_FAILURE_QUALIFICATION_AMBIGUOUS",
                 {"allocations": ambiguous})
    contract = release.get("contract")
    _require(isinstance(contract, dict), "RELEASE_CONTRACT_MISSING")
    _require(isinstance(contract.get("sha256"), str) and len(contract["sha256"]) == 64,
             "RELEASE_CONTRACT_SHA_INVALID")
    if release.get("phase") == "FINAL_METADATA":
        approved = release.get("approved_stage_releases")
        _require(isinstance(approved, dict) and approved,
                 "RELEASE_APPROVED_STAGE_RELEASES_MISSING")
        for alias, entry in approved.items():
            _require(isinstance(entry, dict), "RELEASE_APPROVED_STAGE_INVALID", {"alias": alias})
            for field in ("path", "sha256", "phase"):
                _require(isinstance(entry.get(field), str) and entry[field],
                         "RELEASE_APPROVED_STAGE_FIELD_MISSING", {"alias": alias, "field": field})
    return release


def confirm_authority_chain(project_root, authority):
    """Re-confirm the durability of the authority chain before it is used.

    A directory that an earlier call left behind is not proof that its parent
    was ever synced: the entry may be visible and not durable.  Every level
    between the project root and the authority is synced again here, so a
    leftover level is proved now or the entry is refused before it reserves
    anything and before a child is started.  No second authority is created
    and nothing is written by this proof.
    """
    project_root = Path(project_root)
    authority = Path(authority)
    levels = []
    current = authority
    while True:
        levels.append(current)
        if current == project_root or current.parent == current:
            break
        current = current.parent
    for level in reversed(levels):
        if not level.is_dir():
            continue
        try:
            barrier = _fsync_dir_strict(level)
        except OSError as error:
            # A sync that fails is a classified refusal of that level and
            # not an internal error of the tool: the phase, the path and the
            # errno of the failure are the diagnosis.
            raise AdmissionError("AUTHORITY_DIRECTORY_SYNC_FAILED",
                                 {"path": str(level),
                                  "phase": "authority_chain_sync",
                                  "errno": error.errno,
                                  "reason": type(error).__name__})
        if barrier.get("cleanup") != "COMPLETE":
            raise AdmissionError("AUTHORITY_DIRECTORY_CLEANUP_BLOCKED",
                                 {"path": str(level), "phase": barrier.get("phase"),
                                  "errno": barrier.get("errno")})


def project_artefact_root(project_root):
    return Path(project_root).joinpath(*PROJECT_ARTEFACT_DIRNAME)


def authority_root(project_root):
    """The one admission authority of this project, fixed by the project root."""
    return project_artefact_root(project_root) / AUTHORITY_DIRNAME


def checked_authority_root(project_root):
    """The one admission authority, anchored to the real project of this run.

    The authority and every level between the project root and it must be a
    real directory.  A link anywhere in that chain would let a foreign
    directory hold the authority of this project, and an authority that is
    not anchored is never used as evidence.
    """
    root = Path(project_root)
    authority = authority_root(root)
    if not anchored_under(root, authority):
        raise AdmissionError("AUTHORITY_PATH_NOT_ANCHORED",
                             {"project_root": str(root), "authority": str(authority)})
    return authority


# ---------------------------------------------------------------------------
# authority state
# ---------------------------------------------------------------------------

def _is_digest(value):
    """A SHA-256 digest: a lower case hex string of exactly 64 characters."""
    return (isinstance(value, str) and len(value) == 64
            and all(character in "0123456789abcdef" for character in value))


def _is_strict_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def validate_state_relations(state):
    """The phase, slot, lease, head and pending relations of the authority state."""
    problems = []
    if state.get("format") != STATE_FORMAT:
        # The format is reported on its own; the old relations are not read.
        return problems
    head = state.get("committed_head")
    if not isinstance(head, dict):
        problems.append("committed head is not an object")
    else:
        sequence = head.get("sequence")
        if not _is_strict_int(sequence) or sequence < 0:
            problems.append("committed head sequence is not a non-negative integer")
        event_id = head.get("event_id")
        if event_id is not None and not (isinstance(event_id, str) and event_id):
            problems.append("committed head event id is not a string")
        # The sequence is compared only after it is proved to be an
        # integer: a head of another type is refused and never compared.
        if _is_strict_int(sequence):
            if sequence == 0 and event_id is not None:
                problems.append("an empty committed head must not name an event")
            if sequence > 0 and event_id is None:
                problems.append("a committed head must name its event")
    admission = state.get("admission")
    phase = state.get("phase")
    slot = state.get("slot")
    lease = state.get("write_lease")
    pending = state.get("pending_audit")
    pending_event = state.get("pending_event")
    if pending is True:
        if admission != "BLOCKED":
            problems.append("a pending audit must be blocked")
        if not isinstance(pending_event, dict) or not pending_event.get("action"):
            problems.append("a pending audit needs a complete pending event")
        elif not _is_strict_int(pending_event.get("sequence")):
            problems.append("the pending event needs a sequence")
        else:
            if pending_event.get("sequence") != state.get("sequence"):
                problems.append("the pending event must be the event of this state")
            if pending_event.get("event_id") != state.get("event_id"):
                problems.append("the pending event must name the event of this state")
    else:
        if pending_event is not None:
            problems.append("a state without a pending audit must not keep a pending event")
        if _is_strict_int(state.get("sequence")) and isinstance(head, dict) \
                and _is_strict_int(head.get("sequence")):
            if state["sequence"] != head["sequence"] or state.get("event_id") != head.get("event_id"):
                problems.append("a committed state must agree with the committed head")
    # The shape of the slot is the premise of every later access to it: a
    # slot that is not an object is refused here and is never read as one.
    slot_object = slot if isinstance(slot, dict) else None
    if slot is not None:
        if slot_object is None or not slot:
            problems.append("a slot must be a non-empty object")
        else:
            for field in REQUIRED_SLOT_FIELDS:
                if field not in slot:
                    problems.append("slot lacks " + field)
            publication = slot.get("publication")
            if not isinstance(publication, str):
                # The publication of the slot is one of the four states of the
                # contract: a value of another type is not a state and it is
                # never read as one.
                problems.append("the publication of the slot is not a string")
            elif publication not in PUBLICATION_STATES:
                problems.append("slot has an unknown publication state")
            terminal = slot.get("terminal")
            if terminal is not None:
                if not isinstance(terminal, dict):
                    problems.append("the slot terminal anchor is not an object")
                elif not (isinstance(terminal.get("event_id"), str) and terminal.get("event_id")
                          and _is_strict_int(terminal.get("sequence"))):
                    problems.append("the slot terminal anchor is incomplete")
            slot_phase = slot.get("phase")
            if not isinstance(slot_phase, str) or slot_phase not in SLOT_PHASES:
                # The phase of a slot is one of the four phases of the
                # contract: a slot of another phase is not a slot of this
                # contract and it is never read as one.
                problems.append("the slot has an unknown phase")
            if slot_phase in ("STARTING", "RUNNING", "UNKNOWN"):
                if phase != slot_phase:
                    problems.append("the authority phase must follow the live slot")
                if lease is not None:
                    problems.append("a live slot cannot carry a write lease")
                # A live slot belongs to the binding that is in force now.
                if state.get("bound_release_sha256") is None:
                    problems.append("a live slot cannot exist without a binding")
                else:
                    if slot.get("release_sha256") != state.get("bound_release_sha256"):
                        problems.append("the live slot does not belong to the bound release")
                    if slot.get("owner_task") != state.get("bound_owner_task"):
                        problems.append("the live slot does not belong to the bound owner")
                    if not same_fact(slot.get("generation"),
                                       state.get("generation")):
                        problems.append("the live slot does not belong to the bound generation")
            if publication in ("PENDING", "COMMITTED"):
                # An open or committed publication belongs to a run that
                # really closed: its slot is terminal, its metadata is
                # certified and its resource is clean.  A historical
                # publication NONE is not asked for that eligibility, and a
                # run that never had a child only walks the NONE path.
                if slot_phase != "TERMINAL":
                    problems.append("an open or committed publication needs a terminal slot")
                if slot.get("metadata_ok") is not True:
                    problems.append("an open or committed publication needs a certified metadata")
                if slot.get("resource_status") != "CLEAN":
                    problems.append("an open or committed publication needs a clean resource")
            if slot_phase == "UNKNOWN" and not slot.get("owner_task"):
                problems.append("an unknown slot must name its owner")
            # The epoch of the slot is a typed fact: a value that is not an
            # integer is not an observation of a process.
            if "recorder_epoch_verified" in slot \
                    and not isinstance(slot.get("recorder_epoch_verified"), bool):
                problems.append("the slot epoch verification is not a boolean")
            for field in ("recorder_pid", "recorder_start_ticks", "recorder_ppid",
                          "recorder_pgid", "recorder_sid"):
                value = slot.get(field)
                if value is not None and not _is_strict_int(value):
                    problems.append("the slot epoch field " + field + " is not an integer")
            # The publication and the terminal anchor are one fact: a
            # publication that was committed or is open names its terminal.
            if publication in ("PENDING", "COMMITTED") and not (
                    isinstance(terminal, dict) and terminal.get("event_id")):
                problems.append("an open or committed publication needs its terminal anchor")
            if slot_phase == "TERMINAL" and not (
                    isinstance(terminal, dict) and terminal.get("event_id")):
                # A run that really closed holds the anchor that the
                # producer committed for it: the terminal event of a run that
                # had a child or the no child event of a run that never had
                # one.  A slot of a run that is still in flight (STARTING,
                # RUNNING) has no anchor yet and that is legal: the
                # responsibility of that run is not settled and it stays
                # with its owner.  A slot whose resource never settled
                # (UNKNOWN) keeps the responsibility of that resource and
                # every entry of the authority is closed by it.
                problems.append("a terminal slot needs the anchor of its terminal")
            if slot_phase == "TERMINAL" and slot.get("resource_status") not in ("CLEAN", "NO_CHILD"):
                problems.append("a terminal slot must be settled")
            # The relation runs both ways: an authority that is live must have
            # the live slot, and a live slot never sits under another phase.
            if phase in ("STARTING", "RUNNING", "UNKNOWN") and slot_phase != phase:
                problems.append("the live authority phase must have the same live slot")
    elif phase in ("STARTING", "RUNNING", "UNKNOWN"):
        problems.append("an active phase needs a slot")
    if lease is not None:
        if not isinstance(lease, dict) or not lease:
            problems.append("a write lease must be a non-empty object")
        else:
            for field in REQUIRED_LEASE_FIELDS:
                if field not in lease:
                    problems.append("write lease lacks " + field)
            for field in ("owner_task", "nonce", "release_sha256", "release_id"):
                if not (isinstance(lease.get(field), str) and lease[field]):
                    problems.append("the write lease needs a " + field)
            if not _is_strict_int(lease.get("generation")):
                problems.append("the write lease needs a generation")
            # The lease is a permission of one binding: it belongs to the
            # release, the owner and the generation that are in force now.
            bound = state.get("bound_release_sha256")
            if bound is not None and lease.get("release_sha256") != bound:
                problems.append("the write lease does not belong to the bound release")
            bound_owner = state.get("bound_owner_task")
            if bound_owner is not None and lease.get("owner_task") != bound_owner:
                problems.append("the write lease does not belong to the bound owner")
            if not same_fact(lease.get("generation"), state.get("generation")):
                problems.append("the write lease does not belong to the bound generation")
    if phase == "WRITING":
        if not isinstance(lease, dict) or not lease:
            problems.append("the writing phase needs a complete write lease")
        elif slot_object is not None \
                and slot_object.get("phase") in ("STARTING", "RUNNING", "UNKNOWN"):
            problems.append("the writing phase cannot run beside a live slot")
    if admission == "READY":
        if lease is not None:
            problems.append("a ready state cannot hold a write lease")
        if slot_object is not None:
            if slot_object.get("phase") in ("STARTING", "RUNNING", "UNKNOWN"):
                problems.append("a ready state cannot hold a live slot")
            if slot_object.get("publication") in ("PENDING", "BLOCKED"):
                problems.append("a ready state cannot hold an unfinished publication")
    return problems


def validate_state(state):
    """The authority state schema and its cross relations.  A damaged state is never reset."""
    problems = []
    if not isinstance(state, dict):
        return ["state is not an object"]
    for field, kind in REQUIRED_STATE_FIELDS.items():
        if field not in state:
            problems.append("missing field: " + field)
            continue
        value = state[field]
        if kind is int:
            if not _is_strict_int(value):
                problems.append("bad type: " + field)
        elif not isinstance(value, kind):
            problems.append("bad type: " + field)
    if isinstance(state.get("format"), str) and state["format"] != STATE_FORMAT:
        problems.append("unsupported authority format: " + str(state.get("format")))
    if isinstance(state.get("phase"), str) and state["phase"] not in STATE_PHASES:
        problems.append("unknown phase")
    if isinstance(state.get("admission"), str) and state["admission"] not in STATE_ADMISSIONS:
        problems.append("unknown admission")
    problems.extend(validate_state_relations(state))
    return problems


def initial_state():
    return {
        "format": STATE_FORMAT,
        "sequence": 0,
        "event_id": None,
        "generation": 0,
        "bound_release_sha256": None,
        "bound_owner_task": None,
        "phase": "IDLE",
        "admission": "READY",
        "blocked_reason": None,
        "cancel_requested": False,
        "pending_audit": False,
        "pending_event": None,
        "write_lease": None,
        "slot": None,
        "history": [],
        "committed_head": {"sequence": 0, "event_id": None},
        "late_cancel_requests": [],
    }


def path_presence(path):
    """absent, present or unresolved.  A dangling link is never absent."""
    try:
        os.lstat(str(path))
    except FileNotFoundError:
        return "absent"
    except OSError:
        return "unknown"
    return "present"


def _is_legal_nonce(value):
    """A nonce is a non-empty lower-case hex identity of this tool."""
    if not isinstance(value, str) or not value:
        return False
    return all(character in "0123456789abcdef" for character in value)


def classify_authority(authority, own_lock=None):
    """absent, present or unknown for the one authority of this project.

    A missing state with a journal or an unknown lock in place is history, not
    a fresh project: it is never silently initialised.

    The lock that this very transaction holds is excluded from that judgement,
    and only when the lock object proves the whole binding: that it is a lock
    of this transaction that was really acquired, that its path is exactly the
    lock path of the authority that is asked about, that its nonce is a legal
    non-empty identity and that the entry on disk is the regular file this
    transaction created and is never read through a link.  A foreign, unread-
    able, linked or unobservable lock stays history.
    """
    authority = Path(authority)
    presence = path_presence(authority / STATE_FILENAME)
    if presence == "present":
        return "present"
    if presence == "unknown":
        return "unknown"
    if path_presence(authority / JOURNAL_FILENAME) != "absent":
        return "unknown"
    if path_presence(authority / LOCK_FILENAME) != "absent":
        proof = getattr(own_lock, "proves_the_lock_of", None)
        if proof is None or not proof(authority):
            return "unknown"
    return "absent"


def read_authority_state_with_digest(authority):
    """The authority state and the digest of the very same bytes.

    The state is read exactly once: the parsed document and the digest belong
    to the same buffer, so a state that is replaced between two reads can
    never be reported as one and the same state.
    """
    path = Path(authority) / STATE_FILENAME
    presence = path_presence(path)
    if presence == "absent":
        return None, None
    if presence == "unknown":
        raise AdmissionError("STATE_ENTRY_UNRESOLVED", {"path": str(path)})
    if path.is_symlink():
        # The entry is a link: its own identity cannot be established and the
        # content behind it is never read.
        raise AdmissionError("STATE_ENTRY_UNRESOLVED", {"path": str(path),
                                                        "reason_detail": "the entry is a link"})
    raw, _identity = read_constrained_bytes(path,
                                           base=authority_project_root(authority))
    value = sha256_bytes(raw)
    if raw.strip() == b"":
        raise AdmissionError("STATE_EMPTY_REFUSED", {"path": str(path)})
    try:
        state = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        raise AdmissionError("STATE_UNPARSABLE", {"path": str(path), "detail": str(error)})
    problems = validate_state(state)
    if problems:
        raise AdmissionError("STATE_SCHEMA_INVALID", {"path": str(path), "problems": problems})
    return state, value


def read_authority_state(authority):
    """Read the authority state; a damaged or incomplete state is refused."""
    state, _digest = read_authority_state_with_digest(authority)
    return state


def read_state_preflight(authority):
    """The preflight view of the authority: absent, present with a sequence, or unknown.

    "Unknown" (unreadable, unparsable or a damaged sequence) is never read as
    absent: an existing authority has to fail closed instead of being taken
    for a fresh project.
    """
    path = Path(authority) / STATE_FILENAME
    if path.is_symlink():
        # The entry is a link: the preflight never reads through it.
        return ("unknown", None)
    if not path.exists():
        return ("absent", None)
    try:
        raw, _identity = read_constrained_bytes(path, base=authority_project_root(authority))
        state = json.loads(raw.decode("utf-8"))
    except (OSError, ValueError):
        return ("unknown", None)
    if not isinstance(state, dict):
        return ("unknown", None)
    sequence = state.get("sequence")
    if not isinstance(sequence, int) or isinstance(sequence, bool):
        return ("unknown", None)
    return ("present", sequence)


class AuthorityLock:
    """The durable short transaction lock of the one authority.

    The lock is created exclusively, its identity is written and synced before
    any state write, and it is only removed when this transaction can still
    prove that it owns the file that is on disk.  A lock that belongs to
    somebody else is never removed, and a lock whose identity cannot be
    observed stays in place and blocks every later entry.  It never spans a
    Popen or a child wait.
    """

    def __init__(self, authority, role="transaction"):
        self.authority = Path(authority)
        self.path = self.authority / LOCK_FILENAME
        self.role = role
        self.nonce = None
        self.fd = None
        self.acquired = False
        self.barrier_cleanup = "UNKNOWN"
        self.clearance = "UNKNOWN"
        self.unlink_errno = None
        self.release_error = None
        self.release_phase = None
        # Every failure of one cleanup is kept beside the others, so that the
        # last one does not hide the errno of an earlier one.
        self.release_errors = []
        # The ownership that was really observed at the end of the cleanup.
        self.observed_ownership = None
        self.last_error = None

    def _make_authority_chain(self):
        """Create the authority chain and sync every new parent in order."""
        missing = []
        current = self.authority
        while not current.exists():
            missing.append(current)
            if current.parent == current:
                break
            current = current.parent
        for directory in reversed(missing):
            try:
                directory.mkdir()
            except FileExistsError:
                continue
            except OSError as error:
                raise AdmissionError("AUTHORITY_DIRECTORY_FAILED",
                                     {"path": str(directory), "errno": error.errno})
            try:
                barrier = _fsync_dir_strict(directory.parent)
            except OSError as error:
                # The entry of the new directory could not be made durable:
                # the refusal names the parent, the phase and the errno.
                raise AdmissionError("AUTHORITY_DIRECTORY_SYNC_FAILED",
                                     {"path": str(directory.parent),
                                      "phase": "authority_directory_parent_sync",
                                      "errno": error.errno,
                                      "reason": type(error).__name__})
            if barrier.get("cleanup") != "COMPLETE":
                # The new directory entry is durable, but the close of its
                # directory handle is not proven: the cleanup of this chain is
                # blocked and the chain is not a clean barrier.
                raise AdmissionError("AUTHORITY_DIRECTORY_CLEANUP_BLOCKED",
                                     {"path": str(directory),
                                      "phase": barrier.get("phase"),
                                      "errno": barrier.get("errno")})

    def __enter__(self):
        self._make_authority_chain()
        # Every write entry of this authority passes through this gate, so the
        # whole chain of the authority is proved here and nowhere else: a
        # directory that an earlier call left behind is proved now or the
        # write is refused before it advances the state, a lease or the
        # journal.  The proof runs before the lock file exists, so a refused
        # chain leaves no barrier behind.
        confirm_authority_chain(authority_project_root(self.authority), self.authority)
        presence = path_presence(self.path)
        if presence == "present":
            raise AdmissionError("LOCK_HELD_UNRECOGNISED", {"lock": str(self.path)})
        if presence == "unknown":
            raise AdmissionError("LOCK_ENTRY_UNRESOLVED", {"lock": str(self.path)})
        try:
            self.fd = os.open(str(self.path), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            raise AdmissionError("LOCK_HELD_UNRECOGNISED", {"lock": str(self.path)})
        except OSError as error:
            raise AdmissionError("LOCK_UNAVAILABLE", {"lock": str(self.path), "errno": error.errno})
        self.nonce = secrets.token_hex(12)
        identity = {
            "nonce": self.nonce,
            "pid": os.getpid(),
            "epoch": now_iso(),
            "created_at": now_iso(),
        }
        payload = json.dumps(identity, ensure_ascii=False, sort_keys=True).encode("utf-8")
        try:
            os.write(self.fd, payload)
            os.fsync(self.fd)
            # The handle stays open until the release: the close of a committed
            # transaction is a real observable step, not a hidden one.
        except OSError as error:
            clearance = self._abandon()
            raise AdmissionError("LOCK_PERSISTENCE_FAILED",
                                 dict({"lock": str(self.path), "errno": error.errno,
                                       "clearance": clearance},
                                      **self.cleanup_facts()))
        try:
            barrier = _fsync_dir_strict(self.authority)
        except OSError as error:
            clearance = self._abandon()
            raise AdmissionError("LOCK_DIRECTORY_SYNC_FAILED",
                                 dict({"lock": str(self.path), "errno": error.errno,
                                       "clearance": clearance},
                                      **self.cleanup_facts()))
        # The sync of the barrier proves that its directory entry is durable.
        # The close of its handle is a separate fact: it is kept and never
        # ignored by the caller.
        self.barrier_cleanup = barrier.get("cleanup", "UNKNOWN")
        if self.barrier_cleanup != "COMPLETE":
            # The barrier entry is durable, but the close of its directory
            # handle is not proven.  The cleanup of this transaction is
            # blocked: the lock is removed again (it is provably ours) and
            # the transaction is refused before it writes anything.
            # The cleanup of the abandoned barrier is the observation of the
            # abandon itself: its identity, its close, its unlink and its
            # errno are kept and are never replaced by a guess that only
            # looks at the existence of the path.  A lock that belongs to
            # somebody else is never unlinked by the abandon.
            clearance = self._abandon()
            raise AdmissionError("LOCK_DIRECTORY_CLEANUP_BLOCKED",
                                 dict({"lock": str(self.path),
                                       "phase": barrier.get("phase"),
                                       "errno": barrier.get("errno"),
                                       "clearance": clearance},
                                      **self.cleanup_facts()))
        # The lock is really acquired now.  Only in this state may this object
        # ever prove that it holds the lock of an authority.
        self.acquired = True
        return self

    def owns_the_lock_file(self):
        """True when this object provably holds the lock of its own authority.

        The whole binding is checked, not only the nonce: a lock that belongs
        to somebody else, or whose identity can no longer be observed, is not
        ours.
        """
        return self.proves_the_lock_of(self.authority)

    def _read_lock_entry(self):
        """Read the identity of the lock entry without ever following a link.

        The entry is opened with O_NOFOLLOW, so a link at the end of the path
        is refused and the content behind it is never read.  The result is a
        pair: what could be observed ("gone", "unknown", "foreign" or "seen")
        and the nonce that is really on disk.
        """
        try:
            observed = os.lstat(str(self.path))
        except FileNotFoundError:
            return "gone", None
        except OSError:
            return "unknown", None
        if not stat.S_ISREG(observed.st_mode):
            # A link or a device is never the file this transaction created.
            return "foreign", None
        flags = os.O_RDONLY
        if hasattr(os, "O_NOFOLLOW"):
            flags |= os.O_NOFOLLOW
        try:
            fd = os.open(str(self.path), flags)
        except OSError:
            return "unknown", None
        try:
            raw = b""
            while True:
                chunk = os.read(fd, 4096)
                if not chunk:
                    break
                raw += chunk
            document = json.loads(raw.decode("utf-8"))
        except (OSError, ValueError, UnicodeDecodeError):
            return "unknown", None
        finally:
            try:
                os.close(fd)
            except OSError:
                pass
        if not isinstance(document, dict):
            return "foreign", None
        nonce = document.get("nonce")
        if not isinstance(nonce, str) or not nonce:
            # An entry without an identity is not ours either.
            return "foreign", None
        return "seen", nonce

    def _own_identity(self):
        """Read the lock back and report whether this transaction still owns it."""
        status, nonce = self._read_lock_entry()
        if status == "gone":
            return "gone"
        if status == "unknown":
            return "unknown"
        if nonce == self.nonce:
            return "ours"
        return "foreign"

    def proves_the_lock_of(self, authority):
        """True only when this object provably holds the lock of this authority.

        Four independent facts have to hold, and each of them is checked
        against the real file system rather than against a claim of the
        object: this is a lock of this transaction that was really acquired,
        its path is exactly the lock path of the authority that is asked
        about, its nonce is a legal non-empty identity, and the entry on disk
        is the regular file this transaction created and is never read
        through a link.  Anything that cannot be observed stays unproven, so
        the lock of somebody else is never exempted and never removed.
        """
        try:
            asked = Path(authority)
        except TypeError:
            return False
        if not self.acquired or not _is_legal_nonce(self.nonce):
            return False
        if os.path.abspath(str(self.authority)) != os.path.abspath(str(asked)):
            return False
        if os.path.abspath(str(self.path)) != os.path.abspath(str(asked / LOCK_FILENAME)):
            return False
        if self.fd is None:
            return False
        try:
            opened = os.fstat(self.fd)
            observed = os.lstat(str(self.path))
        except OSError:
            return False
        if not stat.S_ISREG(observed.st_mode):
            return False
        if (opened.st_dev, opened.st_ino) != (observed.st_dev, observed.st_ino):
            # A file system that reports no inode at all cannot prove the
            # identity of the entry either way; there the nonce alone carries
            # the proof.  Two different inodes are a different file.
            if opened.st_ino and observed.st_ino:
                return False
        status, nonce = self._read_lock_entry()
        if status != "seen" or nonce != self.nonce:
            return False
        return True

    def _abandon(self):
        """Give up the barrier of a transaction that cannot go on.

        The diagnosis of the cleanup is kept: a close or an unlink that fails
        is a fact of its own and it is never swallowed.  The clearance is
        decided by what the lock really is: the file is gone, it is still ours
        or it cannot be observed.
        """
        if self.fd is not None:
            try:
                _close_handle(self.fd, self.role)
            except OSError as error:
                self._record_release_failure("close", error)
            self.fd = None
        ownership = self._own_identity()
        if ownership == "ours":
            try:
                os.unlink(str(self.path))
            except OSError as error:
                self._record_release_failure("unlink", error)
            # The result of the unlink is observed again: a lock that is
            # really gone is released, a lock that is still ours is held and
            # a lock that cannot be observed any more stays unknown.  The
            # fact is never read from the existence of the path alone.
            ownership = self._own_identity()
        self.observed_ownership = ownership
        if ownership == "gone":
            self.release_phase = self.release_phase or "absent"
            self.clearance = "RELEASED"
        elif ownership == "ours":
            self.release_phase = self.release_phase or "kept"
            self.clearance = "HELD"
        elif ownership == "foreign":
            # The lock belongs to somebody else: it is not removed and the
            # fact of it is kept apart from an unobservable one.
            self.release_phase = self.release_phase or "foreign"
            self.clearance = "UNKNOWN"
        else:
            # The lock cannot be observed: the fact of it is never written
            # blindly.
            self.release_phase = self.release_phase or "observe"
            self.clearance = "UNKNOWN"
        return self.clearance

    def _record_release_failure(self, phase, error):
        """Keep one failure of the cleanup beside the others."""
        self.release_errors.append({
            "phase": phase,
            "type": type(error).__name__,
            "errno": error.errno,
            "message": str(error),
        })
        self.release_error = error
        self.unlink_errno = error.errno
        self.release_phase = phase

    def cleanup_facts(self):
        """The public diagnosis of the cleanup of this barrier."""
        return {
            "clearance": self.clearance,
            "release_phase": self.release_phase,
            "release_errno": self.unlink_errno,
            "release_errors": [dict(item) for item in self.release_errors],
            "observed_ownership": self.observed_ownership,
        }

    def _release_own_lock(self):
        """Unlink the lock only when this transaction still owns the file.

        The three outcomes stay apart: the lock is gone (RELEASED), the lock is
        provably still ours (HELD) or the identity cannot be observed at all
        (UNKNOWN).  An unknown outcome is never reported as a definite one.
        """
        if self.fd is not None:
            try:
                _close_handle(self.fd, self.role)
            except OSError as error:
                # The close failed after the commit was proven: the cleanup is
                # blocked and the lock stays in place.  The handle is not
                # closed a second time: after a failed close its identity is
                # unknown and a repeated close could hit an unrelated
                # descriptor that took the same number.
                self.release_phase = "close"
                self.release_error = error
                self.unlink_errno = error.errno
                self.clearance = "HELD"
                self.fd = None
                return self.clearance
            self.fd = None
        ownership = self._own_identity()
        if ownership == "gone":
            self.release_phase = "absent"
            self.clearance = "RELEASED"
            return self.clearance
        if ownership == "unknown":
            self.release_phase = "observe"
            self.clearance = "UNKNOWN"
            return self.clearance
        if ownership == "foreign":
            # Another transaction owns the path now: it is not ours to remove.
            self.release_phase = "foreign"
            self.clearance = "RELEASED"
            return self.clearance
        try:
            os.unlink(str(self.path))
        except FileNotFoundError:
            self.release_phase = "absent"
            self.clearance = "RELEASED"
            return self.clearance
        except OSError as error:
            self.release_phase = "unlink"
            self.release_error = error
            self.unlink_errno = error.errno
            observed = self._own_identity()
            if observed in ("gone", "foreign"):
                # The file is provably gone or belongs to somebody else: this
                # transaction's barrier is released, with the diagnosis kept.
                self.clearance = "RELEASED"
            elif observed == "ours":
                self.clearance = "HELD"
            else:
                self.clearance = "UNKNOWN"
            return self.clearance
        self.release_phase = "unlinked"
        self.clearance = "RELEASED"
        return self.clearance

    def __exit__(self, exc_type, exc, tb):
        self.last_error = exc
        keep = bool(isinstance(exc, AdmissionError) and exc.detail.get("keep_lock"))
        if not keep:
            # A staged state on disk keeps the barrier in place: the authority
            # has an unfinished event and no later entry may proceed on it.
            try:
                pending = read_authority_state(self.authority)
            except AdmissionError:
                pending = None
            if isinstance(pending, dict) and pending.get("pending_audit"):
                keep = True
        if keep:
            self.clearance = "HELD"
            return False
        self._release_own_lock()
        return False


def _fsync_dir(path):
    """Sync a directory of artefacts and report the close of its handle.

    The artefacts of a run are only real evidence when their directory entry
    is durable: a failed sync stops the artefact instead of hiding it.  A sync
    that succeeded proves the entry is durable; it does not prove that the
    handle was closed, and a failing close is a fact of its own.
    """
    fd = os.open(str(path), os.O_RDONLY)
    try:
        os.fsync(fd)
    except OSError:
        try:
            os.close(fd)
        except OSError:
            pass
        raise
    try:
        os.close(fd)
    except OSError as error:
        raise OSError(error.errno, "directory handle close failed: %s" % error.strerror)


def _close_handle(fd, role="transaction"):
    """Close a file descriptor and report its failure.

    The release of the authority lock closes its handle here, so the failure
    of that close is a fact of its own and never a silent one.  The role
    tells the publication lock apart from an ordinary transaction lock.
    """
    os.close(fd)


def _fsync_dir_strict(path):
    """Sync a directory and report the close of the directory handle.

    A sync error is never swallowed: it is raised.  A close error after a
    successful sync is a different fact: the directory entry is proven and
    only the cleanup of the handle is blocked.  The two are never confused.
    """
    fd = os.open(str(path), os.O_RDONLY)
    try:
        os.fsync(fd)
    except OSError:
        try:
            os.close(fd)
        except OSError:
            pass
        raise
    try:
        os.close(fd)
    except OSError as error:
        return {"cleanup": "BLOCKED", "phase": "directory_close", "errno": error.errno}
    return {"cleanup": "COMPLETE"}


def atomic_write_bytes(path, data):
    """Write to a unique temp file in the same directory, then atomic replace."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / (".%s.tmp-%d-%s" % (path.name, os.getpid(), secrets.token_hex(6)))
    try:
        with open(tmp, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(str(tmp), str(path))
    except OSError as error:
        try:
            os.unlink(str(tmp))
        except OSError:
            pass
        raise AdmissionError("STATE_REPLACE_FAILED", {"path": str(path), "errno": error.errno})
    try:
        _fsync_dir(path.parent)
    except OSError as error:
        raise AdmissionError("ARTEFACT_DIRECTORY_NOT_DURABLE",
                             {"path": str(path.parent), "errno": error.errno})


def ensure_artefact_directory(directory):
    """Create the artefact directory and report the levels that were created.

    The levels are created from the top down and the parent of every new
    level is synced by the caller, after the artefact itself is on disk: a
    directory that was created here is not durable until the entry of its
    parent is synced.  A level that already exists as a link is refused: the
    artefact would leave the project.
    """
    directory = Path(directory)
    missing = []
    current = directory
    while True:
        presence = path_presence(current)
        if presence == "present":
            if Path(current).is_symlink():
                raise AdmissionError("ARTEFACT_DIRECTORY_IS_A_LINK", {"path": str(current)})
            break
        if presence == "unknown":
            raise AdmissionError("ARTEFACT_DIRECTORY_UNRESOLVED", {"path": str(current)})
        missing.append(current)
        parent = current.parent
        if parent == current:
            break
        current = parent
    created = list(reversed(missing))
    for level in created:
        try:
            level.mkdir()
        except FileExistsError:
            continue
        except OSError as error:
            raise AdmissionError("ARTEFACT_DIRECTORY_FAILED",
                                 {"path": str(level), "errno": error.errno})
    return created


def sync_artefact_parents(created):
    """Sync the parent of every directory that was created for an artefact.

    The levels are synced from the top down, so the entry of a directory is
    durable before the entry of the directory inside it.  The sync of a level
    and the close of its handle are two facts: a sync that succeeded proves
    the entry is durable, and a close that failed blocks the cleanup.
    """
    for level in created:
        try:
            barrier = _fsync_dir_strict(level.parent)
        except OSError as error:
            raise AdmissionError("ARTEFACT_DIRECTORY_NOT_DURABLE",
                                 {"path": str(level.parent), "errno": error.errno})
        if barrier.get("cleanup") != "COMPLETE":
            raise AdmissionError("ARTEFACT_DIRECTORY_CLEANUP_BLOCKED",
                                 {"path": str(level.parent),
                                  "phase": barrier.get("phase"),
                                  "errno": barrier.get("errno")})


def _encode_json(payload):
    return json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True).encode("utf-8")


def _write_state_file(authority, state):
    """Write the state to a temporary file and sync it.

    The write and the close are separate facts, and the replace is a separate
    step of the caller: a failure of one of them never hides the others.
    """
    path = Path(authority) / STATE_FILENAME
    tmp = path.parent / (".%s.tmp-%d-%s" % (path.name, os.getpid(), secrets.token_hex(6)))
    handle = None
    try:
        handle = open(tmp, "wb")
        handle.write(_encode_json(state))
        handle.flush()
        os.fsync(handle.fileno())
    except OSError as error:
        if handle is not None:
            try:
                handle.close()
            except OSError:
                pass
        _remove_temp(tmp)
        raise AdmissionError("STATE_WRITE_FAILED",
                             {"path": str(path), "errno": error.errno})
    try:
        handle.close()
    except OSError as error:
        _remove_temp(tmp)
        raise AdmissionError("STATE_CLOSE_FAILED",
                             {"path": str(path), "errno": error.errno})
    return tmp


def _remove_temp(tmp):
    try:
        os.unlink(str(tmp))
    except OSError:
        pass


def _replace_state_file(authority, tmp):
    """Replace the state file with the prepared temporary file."""
    path = Path(authority) / STATE_FILENAME
    try:
        os.replace(str(tmp), str(path))
    except OSError as error:
        _remove_temp(tmp)
        raise AdmissionError("STATE_REPLACE_FAILED",
                             {"path": str(path), "errno": error.errno})


def _not_committed_observation(reason=None):
    """The fixed observation of a transaction that did not commit at all.

    A refusal that happens before the first write is still an observation:
    the outcome is NOT_COMMITTED, the replacement did not happen and the
    durability was never proven.  A failing branch without this observation
    would leave the caller without the facts of its own failure.
    """
    observation = _failed_commit_observation("NOT_COMMITTED", "NOT_REPLACED", "NOT_PROVEN")
    if reason:
        observation["commit"]["reason"] = reason
    return observation


def _failed_commit_observation(outcome, replacement, durability, event_id=None, sequence=None):
    """The fixed observation of a commit that did not complete.

    A commit that raises keeps its observation: the facts of the commit are
    never lost because the transaction failed.
    """
    return {
        "commit": {
            "outcome": outcome,
            "event_id": event_id,
            "sequence": sequence,
            "replacement": replacement,
            "durability": durability,
        },
        "cleanup": "COMPLETE",
        "clearance": "UNKNOWN",
    }


def new_commit_proof():
    """The carrier of the facts one authority transaction really proved.

    The carrier belongs to the call that owns the transaction: it is never a
    global and it is never a second authority.  It holds what the transaction
    really did, so that a failure that happens after a proven boundary does
    not lose that proof and the disk never has to be read back to explain what
    the transaction did.
    """
    return {
        "action": None,
        "run_id": None,
        "completed": False,
        "commit": {
            "outcome": "UNKNOWN",
            "event_id": None,
            "sequence": None,
            "replacement": "UNKNOWN",
            "durability": "UNKNOWN",
        },
        "cleanup": "COMPLETE",
        "clearance": "UNKNOWN",
    }


def fill_commit_proof(proof, observation, action, detail):
    """Copy the facts of a finished transaction into the carrier of the call.

    The carrier is what survives an exception that happens after the commit:
    it holds the identity of the event that was really committed and the
    proof of its boundaries.  Nothing here is read back from the disk.
    """
    if proof is None:
        return proof
    proof.update(observation)
    proof["action"] = action
    proof["completed"] = True
    if isinstance(detail, dict):
        proof["run_id"] = detail.get("run_id")
    return proof


def commit_event(authority, new_state, action, detail=None, proof=None,
                 terminal_anchor=None, expected_promises=None):
    """One authority transaction.

    The schema, the slot identity and an outstanding pending_audit are checked
    first; an old pending event is never cleared by a new one.  The write order
    is state(pending_audit=true) -> journal -> state(pending_audit=false).

    The proof of this transaction is carried by the caller: it is filled in
    when the transaction really completed, so that a failure that happens
    after the commit does not lose the proof and the disk is never read back to
    explain what the transaction did.
    """
    authority = Path(authority)
    authority.mkdir(parents=True, exist_ok=True)
    existing = read_authority_state(authority)
    if existing is not None:
        if existing.get("pending_audit"):
            raise AdmissionError("PENDING_AUDIT_NOT_CLEARED", {
                "event_id": existing.get("event_id"),
                "pending_event": existing.get("pending_event"),
                "commit_observation": _not_committed_observation("PENDING_AUDIT_NOT_CLEARED"),
            })
        if existing.get("slot") is not None and new_state.get("slot") is not None:
            # The identity of the slot that is on the disk and the identity
            # of the candidate are compared as facts: a boolean is not the
            # integer one and a float is not the integer one, and a slot
            # whose generation is of another type is not the slot of that
            # generation.
            same_run = same_fact(existing["slot"].get("run_id"),
                                 new_state["slot"].get("run_id"))
            # A slot of a run that is still in flight is never taken over by
            # another run; the terminal slot of a finished run may be.  A
            # transaction that continues the same run keeps its identity.
            if same_run or slot_is_active(existing):
                if (not same_fact(existing["slot"].get("run_id"),
                                  new_state["slot"].get("run_id"))
                        or not same_fact(existing["slot"].get("generation"),
                                         new_state["slot"].get("generation"))):
                    raise AdmissionError("SLOT_IDENTITY_MISMATCH", {
                        "authoritative_run_id": existing["slot"].get("run_id"),
                        "given_run_id": new_state["slot"].get("run_id"),
                        "commit_observation": _not_committed_observation("SLOT_IDENTITY_MISMATCH"),
                    })
    # The journal must prove the committed head before this transaction may
    # extend it: a history that cannot be read is never extended and never
    # repaired, and a journal with lines beyond the head is history that no
    # transaction may grow.
    history_head = (existing if existing is not None else initial_state()).get("committed_head")
    records, journal_problems = committed_journal_records(authority, history_head)
    if journal_problems:
        raise AdmissionError("JOURNAL_HISTORY_UNRESOLVED",
                             {"problems": journal_problems,
                              "commit_observation": _not_committed_observation(
                                  "JOURNAL_HISTORY_UNRESOLVED")})
    if len(records) > int((history_head or {}).get("sequence") or 0):
        raise AdmissionError("JOURNAL_HISTORY_UNRESOLVED",
                             {"problems": ["the journal has lines beyond the committed head"],
                              "commit_observation": _not_committed_observation(
                                  "JOURNAL_HISTORY_UNRESOLVED")})
    # Every committed late cancellation of that prefix is proved here: the
    # terminal that it names, the request that the authority really kept and
    # the eligibility of that terminal.  The proof needs the state that
    # keeps the requests, and it runs after the head is proved, so that a
    # line beyond the head is not taken for a committed cancellation.
    cancel_problems = late_cancel_problems(
        records,
        (existing if isinstance(existing, dict) else {}).get("late_cancel_requests"),
        int((history_head or {}).get("sequence") or 0))
    if cancel_problems:
        raise AdmissionError("JOURNAL_HISTORY_UNRESOLVED",
                             {"problems": cancel_problems,
                              "commit_observation": _not_committed_observation(
                                  "JOURNAL_HISTORY_UNRESOLVED")})
    # The anchor of the slot on the disk must be an event of the history that
    # is proved here: a state whose terminal anchor names another event, an
    # uncommitted sequence or another run is not a state this transaction may
    # extend.
    anchor_problems = validate_slot_anchor(existing, records)
    if anchor_problems:
        raise AdmissionError("SLOT_ANCHOR_UNRESOLVED",
                             {"problems": anchor_problems,
                              "commit_observation": _not_committed_observation(
                                  "SLOT_ANCHOR_UNRESOLVED")})
    if terminal_anchor is not None:
        # The publication judges the prefix that it really appends to: the
        # records above are the ones that this commit extends, and a late
        # cancellation of another run among them refuses the publication.
        _require_only_same_anchor_events(
            records,
            terminal_anchor.get("event_id"),
            terminal_anchor.get("sequence"),
            terminal_anchor.get("run_id"))
    if action == "run-admitted":
        # The publication is judged on the very prefix that it appends to:
        # the terminal that it binds must be the terminal of a run that
        # really qualified, and a late or a broken terminal never publishes.
        published_slot = new_state.get("slot") if isinstance(new_state, dict) else None
        published_slot = published_slot if isinstance(published_slot, dict) else {}
        published_anchor = published_slot.get("terminal")
        published_anchor = published_anchor if isinstance(published_anchor, dict) else {}
        published_record = committed_terminal_record_of(records, published_anchor.get("event_id"))
        qualification = terminal_publication_problems(
            published_record, published_slot.get("run_id"),
            expected_inner=published_slot.get("inner_exit"),
            expected_outer=published_slot.get("recorder_wait_returncode"))
        if published_record is not None \
                and published_record.get("sequence") != published_anchor.get("sequence"):
            # The anchor and the event that it names are the same fact: the
            # sequence of the one is the sequence of the other.
            qualification.append("the terminal that the publication binds has another sequence")
        # The complete identity of the run is proved on the very prefix that
        # this transaction appends to: the terminal that it binds carries the
        # same release, owner, generation, phase and run binding as the
        # admission that publishes it.  The expectation is the detail of
        # this transaction and never the record that is examined.
        if published_record is not None:
            qualification.extend(run_identity_problems(
                detail, published_record.get("detail"),
                "the terminal that the publication binds"))
        if qualification:
            raise AdmissionError("TERMINAL_NOT_QUALIFIED",
                                 {"problems": qualification,
                                  "commit_observation": _not_committed_observation(
                                      "TERMINAL_NOT_QUALIFIED")})
    if expected_promises is not None:
        # The promises of the terminal that this publication binds are
        # proved on the very prefix that this transaction appends to: the
        # read that proves the history proves the promises as well, and no
        # other read may replace it.
        promise_record = committed_terminal_record_of(
            records, (terminal_anchor or {}).get("event_id"))
        promise_problems = committed_promise_problems(
            expected_promises, (promise_record or {}).get("detail"))
        if promise_problems:
            raise AdmissionError("PROMISED_ARTEFACT_CHANGED",
                                 {"artefacts": promise_problems,
                                  "commit_observation": _not_committed_observation(
                                      "PROMISED_ARTEFACT_CHANGED")})
    base = dict(new_state)
    sequence = int(base.get("sequence") or 0) + 1
    event_id = "evt-" + secrets.token_hex(8)
    base["format"] = STATE_FORMAT
    base["sequence"] = sequence
    base["event_id"] = event_id
    base["updated_at"] = now_iso()
    if action in ("run-terminal", "run-no-child") and isinstance(base.get("slot"), dict):
        # The terminal anchor is the actual identity of this terminal event.
        # It is never guessed and never rewritten by a later event.  A run
        # that never had a child has a terminal as well: the anchor is the
        # identity of that fact, not a missing field.
        anchored_slot = dict(base["slot"])
        anchored_slot["terminal"] = {"event_id": event_id, "sequence": sequence}
        base["slot"] = anchored_slot
    if action == "request-cancel-already-terminal":
        # A late cancellation request carries the identity of its own event.
        requests = list(base.get("late_cancel_requests") or [])
        if requests and isinstance(requests[-1], dict) and requests[-1].get("event_id") is None:
            requests[-1] = dict(requests[-1], event_id=event_id, sequence=sequence)
            base["late_cancel_requests"] = requests
    previous_head = dict(base.get("committed_head") or {"sequence": 0, "event_id": None})

    # The record that this transaction is about to append is built here and
    # it is the very record that is appended later: the candidate is proved
    # with the record that is really written and never with a shadow of it.
    candidate_record = {
        "format": EVENT_FORMAT,
        "event_id": event_id,
        "sequence": sequence,
        "at": base["updated_at"],
        "action": action,
        "previous_head": previous_head,
        "detail": detail if isinstance(detail, dict) else {},
    }
    # The candidate is proved before anything is written: the record that is
    # about to be appended and the list of the requests that the authority
    # would keep are one relation, and a relation that the candidate breaks
    # is refused before the pending state and before the journal line
    # exist.  A fault of the state that is already on the disk is refused
    # above with its own reason, and the two faults are never swallowed
    # into one unknown error.  The candidate is not a committed fact:
    # passing this proof does not mean that the transaction succeeded.
    #
    # The event id of the candidate is proved first, because it is the
    # identity of the candidate itself: the journal ids are unique and a
    # candidate that repeats one of them would break the history that the
    # next reader has to prove.  The check holds for **every** action and it
    # runs on the very prefix that this transaction read, before any byte
    # is written.  A repeated id is refused; it is never retried.
    if not isinstance(event_id, str) or not event_id:
        raise AdmissionError("CANDIDATE_EVENT_ID_INVALID",
                             {"event_id": event_id,
                              "commit_observation": _not_committed_observation(
                                  "CANDIDATE_EVENT_ID_INVALID")})
    committed_ids = set()
    for record in records:
        if isinstance(record, dict):
            committed_ids.add(record.get("event_id"))
    if event_id in committed_ids:
        raise AdmissionError("CANDIDATE_EVENT_ID_DUPLICATE",
                             {"event_id": event_id,
                              "commit_observation": _not_committed_observation(
                                  "CANDIDATE_EVENT_ID_DUPLICATE")})
    candidate_problems = late_cancel_problems(
        list(records) + [candidate_record],
        base.get("late_cancel_requests"),
        len(records) + 1)
    if candidate_problems:
        raise AdmissionError("LATE_CANCEL_CANDIDATE_NOT_PROVEN",
                             {"problems": candidate_problems,
                              "commit_observation": _not_committed_observation(
                                  "LATE_CANCEL_CANDIDATE_NOT_PROVEN")})

    staged = dict(base)
    staged["committed_head"] = previous_head
    staged["pending_audit"] = True
    staged["pending_event"] = {"event_id": event_id, "action": action,
                               "sequence": sequence, "at": base["updated_at"],
                               "previous_head": previous_head}
    # A state whose audit is unfinished is never published as executable: while
    # the journal and the final replace are outstanding the authority reads as
    # blocked.  The target admission is published by the final write alone.
    staged["admission"] = "BLOCKED"
    staged["blocked_reason"] = "AUDIT_INCOMPLETE"
    problems = validate_state(staged)
    if problems:
        raise AdmissionError("STATE_SCHEMA_INVALID",
                             {"problems": problems,
                              "commit_observation": _not_committed_observation(
                                  "STATE_SCHEMA_INVALID")})
    try:
        staged_tmp = _write_state_file(authority, staged)
    except AdmissionError as error:
        raise AdmissionError("STATE_REPLACE_FAILED_OLD_STATE_PRESERVED",
                             {"action": action, "cause": error.detail,
                              "commit_observation": _not_committed_observation(
                                  "STATE_REPLACE_FAILED_OLD_STATE_PRESERVED")})
    try:
        _replace_state_file(authority, staged_tmp)
    except AdmissionError as error:
        raise AdmissionError("STATE_REPLACE_FAILED_OLD_STATE_PRESERVED",
                             {"action": action, "cause": error.detail,
                              "commit_observation": _not_committed_observation(
                                  "STATE_REPLACE_FAILED_OLD_STATE_PRESERVED")})
    staged_sync = {"cleanup": "COMPLETE"}
    try:
        # The staged state must be durable before the journal record may name
        # it: the directory entry of the replace is synced here.
        staged_sync = _fsync_dir_strict(authority)
    except OSError as error:
        raise AdmissionError("STAGED_STATE_NOT_DURABLE",
                             {"action": action, "errno": error.errno, "keep_lock": True,
                              "commit_observation": _failed_commit_observation(
                                  "UNKNOWN", "REPLACED", "UNKNOWN")})
    if staged_sync.get("cleanup") != "COMPLETE":
        # The staged entry is durable, but the close of its directory handle
        # is not proven: the cleanup of this transaction is blocked and the
        # barrier stays in place.
        raise AdmissionError("STAGED_STATE_CLEANUP_BLOCKED",
                             {"action": action, "keep_lock": True,
                              "commit_observation": _failed_commit_observation(
                                  "UNKNOWN", "REPLACED", "NOT_PROVEN")})

    # The record that was proved above is the record that is written: the
    # proof and the append are one record and never two of them.
    record = candidate_record
    journal_handle = None
    try:
        journal_handle = open(authority / JOURNAL_FILENAME, "a", encoding="utf-8")
        journal_handle.write(json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n")
        journal_handle.flush()
        os.fsync(journal_handle.fileno())
    except OSError as error:
        if journal_handle is not None:
            try:
                journal_handle.close()
            except OSError:
                pass
        raise AdmissionError("JOURNAL_APPEND_FAILED_PENDING_AUDIT",
                             {"action": action, "errno": error.errno,
                              "event_id": event_id, "keep_lock": True,
                              "commit_observation": _failed_commit_observation(
                                  "UNKNOWN", "REPLACED", "UNKNOWN")})
    try:
        journal_handle.close()
    except OSError as error:
        raise AdmissionError("JOURNAL_CLOSE_FAILED_PENDING_AUDIT",
                             {"action": action, "errno": error.errno,
                              "event_id": event_id, "keep_lock": True,
                              "commit_observation": _failed_commit_observation(
                                  "UNKNOWN", "REPLACED", "NOT_PROVEN")})

    final = dict(base)
    final["committed_head"] = {"sequence": sequence, "event_id": event_id}
    final["pending_audit"] = False
    final["pending_event"] = None
    problems = validate_state(final)
    if problems:
        raise AdmissionError("STATE_SCHEMA_INVALID",
                             {"problems": problems,
                              "commit_observation": _not_committed_observation(
                                  "STATE_SCHEMA_INVALID")})
    try:
        final_tmp = _write_state_file(authority, final)
    except AdmissionError as error:
        raise AdmissionError("STATE_FINALIZE_FAILED_PENDING_AUDIT",
                             {"action": action, "cause": error.detail,
                              "event_id": event_id, "keep_lock": True,
                              "commit_observation": _failed_commit_observation(
                                  "UNKNOWN", "REPLACED", "NOT_PROVEN", event_id, sequence)})
    try:
        _replace_state_file(authority, final_tmp)
    except AdmissionError as error:
        raise AdmissionError("STATE_FINALIZE_FAILED_PENDING_AUDIT",
                             {"action": action, "cause": error.detail,
                              "event_id": event_id, "keep_lock": True,
                              "commit_observation": _failed_commit_observation(
                                  "UNKNOWN", "NOT_REPLACED", "NOT_PROVEN", event_id, sequence)})
    try:
        final_sync = _fsync_dir_strict(authority)
    except OSError as error:
        raise AdmissionError("COMMIT_DURABILITY_UNKNOWN",
                             {"action": action, "errno": error.errno,
                              "event_id": event_id, "sequence": sequence,
                              "replacement": "REPLACED", "keep_lock": True,
                              "commit_observation": _failed_commit_observation(
                                  "UNKNOWN", "REPLACED", "UNKNOWN", event_id, sequence)})
    observation = {
        "commit": {
            "outcome": "PROVEN",
            "event_id": event_id,
            "sequence": sequence,
            "replacement": "REPLACED",
            "durability": "PROVEN",
            "staged_write": "PROVEN",
            "staged_replace": "REPLACED",
            "staged_sync": "PROVEN",
            "journal_append": "PROVEN",
            "final_write": "PROVEN",
            "final_replace": "REPLACED",
            "final_sync": "PROVEN",
        },
        "cleanup": final_sync.get("cleanup", "COMPLETE"),
        "clearance": "UNKNOWN",
    }
    if staged_sync.get("cleanup") == "BLOCKED":
        observation["commit"]["staged_close"] = staged_sync
    if observation["cleanup"] == "BLOCKED":
        # The bytes of the commit are proven and only the close of the
        # directory handle is blocked: the commit stays proven, the barrier of
        # this transaction stays in place and the run is not a success.
        observation["commit"]["final_close"] = final_sync
        fill_commit_proof(proof, observation, action, detail)
        raise AdmissionError("COMMIT_CLEANUP_BLOCKED",
                             {"action": action, "event_id": event_id, "sequence": sequence,
                              "keep_lock": True, "commit_observation": observation})
    fill_commit_proof(proof, observation, action, detail)
    return final, event_id, sequence, observation


def read_journal(authority):
    """The authority journal, read as a list of committed events."""
    path = Path(authority) / JOURNAL_FILENAME
    if not path.exists():
        return []
    events = []
    try:
        raw, _identity = read_constrained_bytes(path,
                                                base=authority_project_root(authority))
        for line in raw.decode("utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                events.append(json.loads(line))
            except ValueError:
                continue
    except OSError:
        return events
    return events


def committed_journal_records(authority, head):
    """The committed journal prefix and the problems that keep it from proving the head.

    The journal is read strictly: a line that cannot be parsed is a problem,
    never a skipped line.  The prefix must be continuous from one, unique in
    its event ids and connected by its previous_head, and the committed head
    must name its last record.  The problems are returned, not raised, so that
    the reader can decide what an unfinished history means for it.
    """
    problems = []
    path = Path(authority) / JOURNAL_FILENAME
    records = []
    if path_presence(path) == "absent":
        raw_lines = []
    elif path.is_symlink():
        # The journal entry is a link: the history behind it is never read.
        return [], ["the journal entry is a link"]
    else:
        try:
            raw_bytes, _identity = read_constrained_bytes(
                path, base=authority_project_root(authority))
        except OSError as error:
            return [], ["the journal cannot be read: %s" % type(error).__name__]
        except AdmissionError as error:
            return [], ["the journal cannot be read: %s" % error.reason]
        try:
            raw_lines = raw_bytes.decode("utf-8").splitlines()
        except UnicodeDecodeError as error:
            # The buffer of the journal is not text: the history cannot be
            # read and it is a strict failure of the history.  It never
            # becomes an exception that truncates the report of the
            # transaction that was really proven.
            return [], ["the journal cannot be decoded: %s" % type(error).__name__]
    for number, line in enumerate(raw_lines, start=1):
        if not line.strip():
            continue
        try:
            record = json.loads(line)
        except ValueError:
            problems.append("line %d is not readable JSON" % number)
            continue
        if not isinstance(record, dict):
            problems.append("line %d is not a journal object" % number)
            continue
        records.append(record)
    expected = 1
    previous = {"sequence": 0, "event_id": None}
    seen = set()
    prefix = []
    for record in records:
        sequence = record.get("sequence")
        if not _is_strict_int(sequence) or sequence != expected:
            problems.append("the journal sequence is not continuous at %s" % sequence)
            break
        if record.get("format") != EVENT_FORMAT:
            # A record of another format is not a record of this history: the
            # journal is never repaired and never extended on top of it.
            problems.append("the journal uses the unsupported format %s"
                            % record.get("format"))
            break
        event_id = record.get("event_id")
        if not isinstance(event_id, str) or not event_id or event_id in seen:
            problems.append("the journal repeats or misses an event id")
            break
        seen.add(event_id)
        predecessor = record.get("previous_head")
        if not isinstance(predecessor, dict) \
                or not _is_strict_int(predecessor.get("sequence")):
            # The predecessor is proved before it is compared: a sequence of
            # another type is not the sequence that it names.
            problems.append("the journal predecessor of the event %s is not a strict head"
                            % sequence)
            break
        if predecessor != previous:
            problems.append("the journal head is not connected at %s" % sequence)
            break
        if "detail" not in record or not isinstance(record.get("detail"), dict):
            # The detail of an event is an object that exists: a record
            # without one is broken and it is never read as an empty detail.
            problems.append("the journal detail of the event %s is not an object" % sequence)
            break
        shape = journal_record_problems(record, prefix)
        if shape:
            # The shape of the record is proved on the committed history
            # itself: a record that does not hold the frozen shape is a
            # broken history and no transaction may grow on top of it.
            problems.extend(shape)
            break
        prefix.append(record)
        previous = {"sequence": sequence, "event_id": event_id}
        expected += 1
    head = head if isinstance(head, dict) else {}
    head_sequence = head.get("sequence")
    head_event_id = head.get("event_id")
    if not _is_strict_int(head_sequence) or head_sequence < 0:
        problems.append("the committed head is not a usable sequence")
    elif head_sequence > len(records):
        problems.append("the journal does not reach the committed head")
    elif len(records) > head_sequence:
        # A continuous tail beyond the committed head is history that no
        # transaction may grow and that a status may never report as ready.
        problems.append("the journal has lines beyond the committed head")
    elif head_sequence == 0:
        if head_event_id is not None:
            problems.append("an empty committed head must not name an event")
    else:
        if head_event_id is None:
            problems.append("the committed head names no event")
        elif records[head_sequence - 1].get("event_id") != head_event_id:
            problems.append("the committed head names another event")
    return records, problems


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


def journal_record_problems(record, prefix):
    """The shape of one committed record against the frozen contract.

    The presence of a field is proved before its type and its value: a
    missing fact is not a fact of another type and it is never completed
    by a default.  The records before this one are the committed prefix:
    the nested anchor of a publication is proved against the real earlier
    terminal that it names, and that terminal really qualified.
    """
    detail = record.get("detail")
    action = record.get("action")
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
            return ["the %s of a %s event is missing" % (field, label)]
    if action == "run-terminal":
        # The generation of a run is always a strict integer: it is not an
        # exit and it is never unknown.
        if not _is_strict_int(detail.get("generation")):
            return ["the generation of a terminal event is not an integer"]
        problems = []
        for field in ("inner_exit", "outer"):
            value = detail.get(field)
            if _is_strict_int(value):
                continue
            if value is None:
                honesty = unqualified_terminal_problems(detail)
                if not honesty:
                    # A terminal of a run that never qualified may carry an
                    # exit that could not be observed and a wait that
                    # failed: that is an explicit fact of the contract and
                    # not a broken history.  The shape of that terminal is
                    # exact and the producer is honest about it: the
                    # metadata is false, the resource is one of the states
                    # that it really reports, the wait is known or the wait
                    # itself failed, and a failed wait comes with an
                    # unsettled resource.  Such a terminal never publishes
                    # and it never carries a receipt.  A run-no-child
                    # carries a different detail and is not asked for that
                    # shape.
                    continue
                # The terminal reports an unknown exit or an unknown wait and
                # it reports it dishonestly: the reasons are named beside
                # the shape.
                problems.append("the %s of a terminal event is not an integer" % field)
                problems.extend(honesty)
                break
            problems.append("the %s of a terminal event is not an integer" % field)
            break
        if problems:
            return problems
        # The identity of the run and the report of the producer are facts
        # of the run itself: they are proved without reading any release
        # and before this record is compared with any other one.
        problems.extend(run_identity_shape_problems(detail, "a terminal event"))
        problems.extend(run_terminal_shape_problems(detail, "a terminal event"))
        return problems
    if action == "run-no-child":
        # The run of a terminal that never had a child is a real run: it
        # is an identifier of the same syntax that the release uses and
        # never a null, a space or another type.
        if not is_safe_basename(detail.get("run_id")):
            return ["the run of a no child terminal is not a valid run"]
        return []
    if action == "run-admitted":
        for field in ADMISSION_DETAIL_INTS:
            if not _is_strict_int(detail.get(field)):
                return ["the %s of an admission event is not an integer" % field]
        # The identity of the published run is a fact of the run itself: it
        # is proved without reading any release and before this proof is
        # compared with the terminal that it binds.
        identity_shape = run_identity_shape_problems(detail, "an admission event")
        if identity_shape:
            return identity_shape
        anchor = detail.get("terminal_anchor")
        if not isinstance(anchor, dict):
            return ["the terminal anchor of an admission event is not an object"]
        anchor_event = anchor.get("event_id")
        anchor_sequence = anchor.get("sequence")
        if not isinstance(anchor_event, str) or not anchor_event:
            return ["the terminal anchor of an admission event names no event"]
        if not _is_strict_int(anchor_sequence):
            return ["the terminal anchor of an admission event has no strict sequence"]
        if anchor_event != detail.get("terminal_event_id"):
            return ["the terminal anchor of an admission event names another event"]
        if anchor_sequence != detail.get("terminal_sequence"):
            return ["the terminal anchor of an admission event names another sequence"]
        published = None
        for earlier in prefix:
            if earlier.get("event_id") == anchor_event:
                published = earlier
                break
        if published is not None and published.get("sequence") != anchor_sequence:
            # The anchor and the event that it names are the same fact: the
            # sequence of the one is the sequence of the other.
            return ["the terminal anchor of an admission event names another sequence"]
        if published is None or published.get("action") != "run-terminal":
            return ["the admission event does not bind a committed run terminal"]
        published_detail = published.get("detail")
        published_detail = published_detail if isinstance(published_detail, dict) else {}
        if published_detail.get("run_id") != detail.get("run_id"):
            return ["the admission event binds a terminal of another run"]
        if published_detail.get("metadata_ok") is not True:
            return ["the terminal that the admission event binds does not certify its metadata"]
        if published_detail.get("resource_status") != "CLEAN":
            return ["the terminal that the admission event binds is not clean"]
        # The admission carries the complete identity of the run that it
        # publishes: the terminal that it binds is the terminal of that
        # very run and not the terminal of another one.
        identity_problems = run_identity_problems(
            published_detail, detail, "the admission event")
        if identity_problems:
            return identity_problems
        # The admission is the proof of a committed publication and it
        # carries a declaration of the receipt: the declaration is proved
        # by its shape here and the real bytes of the receipt are proved
        # by the per run stage that reads it.
        declaration = receipt_declaration_problems(
            detail.get("receipt"), detail.get("run_id"), "an admission event")
        if declaration:
            return declaration
        if not _is_digest(detail.get("receipt_sha256")):
            return ["the receipt digest of an admission event is not a digest"]
        return []
    return []


def committed_publication_problems(slot, anchor, records):
    """The proof of a committed publication: one committed admission event.

    The admission event that published the slot is the one record of the
    committed history that names the same run and the same terminal, and
    it is after the terminal that it publishes.  A slot that is published
    without that proof contradicts the authority that holds it.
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


def validate_slot_anchor(state, records):
    """The terminal anchor of the slot must be an event of the committed history.

    A terminal or committed publication names the event that really closed
    that run: the same event id, the same sequence and the same run.  A
    journal detail that is not an object is a broken record and never a fact.
    The problems are returned and not raised, so that every entry that reads
    the state refuses it in the same way.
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
    if slot is None:
        return problems
    if not isinstance(slot, dict):
        # A slot that is not an object has no shape at all: it is refused
        # before any field of it is read.
        problems.append("the slot is not an object")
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
    if not (isinstance(event_id, str) and event_id) or not _is_strict_int(sequence):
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
        # a run that really qualified.  It is the rule that the publication
        # itself uses, proved on the committed history of this authority.
        # The exits of that terminal are the facts that the owner of the run
        # observed and that the slot still holds: a terminal that carries
        # another strict integer is not the terminal of that run.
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
            # admission event that published it.  The proof is in the
            # history, not in the state that is read afterwards.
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


def current_slot_terminal_problems(slot, anchor, terminal_record):
    """The current slot must be the one that the committed terminal holds.

    The terminal that the first strict read located is the fact of this
    transaction: the anchor of the current slot must name **that** event
    with the very same strict sequence, and the six identities of the
    current slot must be the same facts as the identities of that
    terminal.  A slot that names another command, another capture, another
    owner or another generation is not the slot of that run, and the run of
    the slot and the run of the terminal are two different runs.

    The comparison is a comparison of facts: a boolean is not the integer
    one and a float is not the integer one, and a missing key is not a null
    and is never completed from the other side.  The phase of the slot is
    a lifecycle phase and the phase of the terminal is the phase of its
    run: they are never compared.
    """
    problems = []
    if not isinstance(slot, dict) or not isinstance(anchor, dict):
        return problems
    if not isinstance(terminal_record, dict):
        problems.append("the terminal of this run is not a record")
        return problems
    detail = terminal_record.get("detail")
    detail = detail if isinstance(detail, dict) else {}
    if not same_fact(anchor.get("event_id"), terminal_record.get("event_id")):
        problems.append("the anchor of the current slot names another event "
                        "than the terminal of this run")
    sequence = anchor.get("sequence")
    if not _is_strict_int(sequence):
        problems.append("the anchor of the current slot does not carry a strict sequence")
    elif not same_fact(sequence, terminal_record.get("sequence")):
        problems.append("the anchor of the current slot names another sequence "
                        "than the terminal of this run")
    for field in SLOT_IDENTITY_FIELDS:
        if field not in slot:
            problems.append("the current slot has no %s" % field)
            continue
        if field not in detail:
            problems.append("the terminal of this run carries no %s" % field)
            continue
        if not same_fact(slot.get(field), detail.get(field)):
            problems.append("the %s of the current slot is not the one of the "
                            "terminal of this run" % field)
    return problems


def stable_authority_snapshot(authority):
    """One stable read-only snapshot of the authority.

    The lock is observed before the content is read and again after it, the
    state and the journal are read once, the digest of the state belongs to
    the bytes that were parsed, and the strict committed history and the
    anchor of the slot are proved on that very snapshot.

    A snapshot that is not stable says why: a lock that is in place, a
    state that was rewritten while it was read or a history that cannot be
    proven.  It is never reported as a ready authority.
    """
    snapshot = {
        "state": None,
        "digest": None,
        "head": None,
        "records": [],
        "problems": [],
        "stable": True,
        "reason": None,
    }
    lock = Path(authority) / LOCK_FILENAME
    if path_presence(lock) != "absent":
        # A lock that is in place means that there is no stable snapshot.
        # The facts of the authority are still read and still reported: the
        # observation of a locked authority keeps the committed head, the
        # slot and the original anchor.
        snapshot["stable"] = False
        snapshot["reason"] = "LOCK_IN_PLACE"
    try:
        state, digest = read_authority_state_with_digest(authority)
    except AdmissionError as error:
        snapshot["stable"] = False
        snapshot["reason"] = "AUTHORITY_HISTORY_UNRESOLVED"
        snapshot["problems"] = [error.reason]
        return snapshot
    if state is None:
        # An authority that does not exist is a stable fact and not an
        # unstable snapshot: the status of it keeps its own semantics.
        snapshot["reason"] = "AUTHORITY_ABSENT"
        return snapshot
    if not isinstance(state, dict):
        snapshot["stable"] = False
        snapshot["reason"] = "AUTHORITY_HISTORY_UNRESOLVED"
        return snapshot
    snapshot["state"] = state
    snapshot["digest"] = digest
    head = state.get("committed_head")
    snapshot["head"] = head if isinstance(head, dict) else {}
    records, problems = committed_journal_records(authority, snapshot["head"])
    snapshot["records"] = records
    # Every committed late cancellation of that prefix is proved here, with
    # the requests that the state really keeps.
    cancel_problems = late_cancel_problems(
        records, state.get("late_cancel_requests"),
        int((snapshot["head"] or {}).get("sequence") or 0))
    anchor_problems = validate_slot_anchor(state, records)
    if problems or cancel_problems or anchor_problems:
        snapshot["stable"] = False
        if snapshot["reason"] is None:
            snapshot["reason"] = "AUTHORITY_HISTORY_UNRESOLVED"
        snapshot["problems"] = (list(problems) + list(cancel_problems)
                                + list(anchor_problems))
        return snapshot
    # The state is read again and its digest must be the same: a state that
    # was rewritten while it was read is not the snapshot that was observed.
    try:
        _again, again_digest = read_authority_state_with_digest(authority)
    except AdmissionError as error:
        snapshot["stable"] = False
        snapshot["reason"] = "AUTHORITY_HISTORY_UNRESOLVED"
        snapshot["problems"] = [error.reason]
        return snapshot
    if again_digest != digest:
        snapshot["stable"] = False
        snapshot["reason"] = "STATE_REWRITTEN"
        return snapshot
    if path_presence(lock) != "absent":
        snapshot["stable"] = False
        snapshot["reason"] = "LOCK_IN_PLACE"
        return snapshot
    return snapshot


def observed_authority(authority):
    """A constrained read-only observation of the authority after a failure.

    The observation answers what the authority really holds now: the
    committed head, the event that head names, the slot and the admission.
    A state that cannot be read is reported as unknown and never as a fact.
    The observation reads nothing but the state and the journal of this one
    authority and it never writes anything.
    """
    # The observation and the status share one stable snapshot: the lock is
    # observed at both ends, the state is read once and proved again, and the
    # strict committed history and the anchor are proved on that prefix.
    snapshot = stable_authority_snapshot(authority)
    state = snapshot["state"]
    if not isinstance(state, dict):
        return None
    slot = state.get("slot") if isinstance(state.get("slot"), dict) else {}
    head = snapshot["head"] or {}
    action = None
    committed_run_id = None
    records = snapshot["records"]
    history_problems = list(snapshot["problems"])
    for record in records:
        if not isinstance(record, dict):
            continue
        if record.get("sequence") != head.get("sequence"):
            continue
        action = record.get("action")
        detail = record.get("detail")
        detail = detail if isinstance(detail, dict) else {}
        committed_run_id = detail.get("run_id")
    # A lock that is in place means that there is no stable snapshot: the
    # state on the disk is not an admission that anybody may execute.
    lock_present = path_presence(Path(authority) / LOCK_FILENAME) != "absent"
    stable = bool(snapshot["stable"]) and not lock_present
    # The raw facts of the state keep their own names: they are what the
    # authority really holds and they are never an executable answer.
    state_admission = state.get("admission")
    state_blocked_reason = state.get("blocked_reason")
    # The effective admission is the answer of the observation: the raw one
    # only while the snapshot is stable, BLOCKED while a lock is in place and
    # UNKNOWN when the state was rewritten or the history cannot be proven.
    effective_admission = state_admission
    effective_blocked_reason = state_blocked_reason
    if not stable:
        if lock_present or snapshot["reason"] == "LOCK_IN_PLACE":
            # The barrier of the authority is really there: the last probe
            # of the lock saw it, or the snapshot itself saw it.  The lock
            # is the more specific fact and it closes the admission.
            effective_admission = "BLOCKED"
            effective_blocked_reason = "LOCK_IN_PLACE"
        else:
            effective_admission = "UNKNOWN"
            effective_blocked_reason = (snapshot["reason"]
                                        or "AUTHORITY_SNAPSHOT_UNSTABLE")
    return {
        "committed_head": head,
        "committed_action": action,
        "committed_run_id": committed_run_id,
        "sequence": state.get("sequence"),
        "event_id": state.get("event_id"),
        "admission": effective_admission,
        "blocked_reason": effective_blocked_reason,
        "state_admission": state_admission,
        "state_blocked_reason": state_blocked_reason,
        "slot_run_id": slot.get("run_id"),
        "slot_publication": slot.get("publication"),
        "slot_terminal": slot.get("terminal"),
        "pending_audit": state.get("pending_audit"),
        # A state with an open audit is the shape a transaction staged: its
        # slot may already name a publication that was never committed.
        "publication_state": ("STAGED" if state.get("pending_audit") else "COMMITTED"),
        "history_problems": list(history_problems),
        "lock_present": lock_present,
        "stable": stable,
        "snapshot_reason": snapshot["reason"],
        "state_digest": snapshot["digest"],
    }


def _clearance_fact(clearance):
    """The cleanup fact that belongs to a clearance of a barrier."""
    if clearance == "RELEASED":
        return "COMPLETE"
    if clearance == "HELD":
        return "BLOCKED"
    return "UNKNOWN"


def original_commit_proof(error, proof=None):
    """The proof of the original transaction, if this call really has one.

    The carrier of the call and the observation that the failing transaction
    left in its error are the two places where the proof of that transaction
    survives.  A read back of the disk is never one of them: visible bytes
    cannot prove that a transaction ran.
    """
    if isinstance(proof, dict) and proof.get("completed"):
        return proof
    detail = getattr(error, "detail", None)
    if isinstance(detail, dict):
        candidate = detail.get("commit_observation")
        if isinstance(candidate, dict):
            return candidate
    return None


def failed_transaction_observation(action, failure_phase, authority, lock, error, run_id=None,
                                   proof=None):
    """The normalised observation of a transaction that failed.

    The facts that the original transaction proved are kept and the facts that
    it did not prove are unknown: the event and the sequence of the committed
    event, the replacement of the state, the durability of that commit, the
    real clearance of the barrier after it was left and the phase of the
    failure.  The disk is only read for what it can show: a visible byte
    never raises the outcome of a transaction that did not prove it.
    """
    clearance = getattr(lock, "clearance", "UNKNOWN")
    observation = {
        "commit": {
            "outcome": "UNKNOWN",
            "event_id": None,
            "sequence": None,
            "replacement": "UNKNOWN",
            "durability": "UNKNOWN",
        },
        "cleanup": _clearance_fact(clearance),
        "clearance": clearance,
        "phase": action,
        "failure": ordinary_failure(failure_phase, error),
    }
    original = original_commit_proof(error, proof)
    if original is not None:
        # The original transaction is the only source of a proven commit: what
        # it really did is kept exactly as it proved it, and the durability it
        # could not prove stays unknown.
        commit = original.get("commit")
        if isinstance(commit, dict):
            observation["commit"] = {
                "outcome": commit.get("outcome", "UNKNOWN"),
                "event_id": commit.get("event_id"),
                "sequence": commit.get("sequence"),
                "replacement": commit.get("replacement", "UNKNOWN"),
                "durability": commit.get("durability", "UNKNOWN"),
            }
        observation["original_proof"] = True
    observed = observed_authority(authority)
    observation["observation"] = observed
    return observation


def ordinary_failure(phase, error, reason=None):
    """One normalised record of an ordinary exception.

    Every stage that can fail after the child was returned uses this one
    shape: the phase says where the failure happened, the type and the reason
    say what it was and the message says what it said.  A BaseException such
    as KeyboardInterrupt or SystemExit is never an ordinary failure and is
    never swallowed by it.
    """
    if reason is None:
        reason = getattr(error, "reason", None)
    if not isinstance(reason, str) or not reason:
        reason = "ORDINARY_" + phase.upper().replace("-", "_") + "_FAILED"
    return {
        "phase": phase,
        "type": type(error).__name__,
        "reason": reason,
        "message": str(error),
    }


def commit_observation(observation, lock):
    """The observation of one transaction, completed by the clearance of its lock."""
    item = dict(observation) if isinstance(observation, dict) else {}
    clearance = getattr(lock, "clearance", "UNKNOWN")
    item["clearance"] = clearance
    if clearance != "RELEASED":
        item["cleanup"] = "BLOCKED"
    if getattr(lock, "unlink_errno", None) is not None:
        item["unlink_errno"] = lock.unlink_errno
    if getattr(lock, "release_phase", None) is not None:
        item["release_phase"] = lock.release_phase
    if getattr(lock, "release_error", None) is not None:
        item["release_error"] = {
            "type": type(lock.release_error).__name__,
            "errno": getattr(lock.release_error, "errno", None),
        }
    return item


def require_cleared_barrier(observation):
    """A committed transaction whose barrier was not cleared is not a success.

    A held barrier is a definite block: the lock of this transaction is
    provably still in place.  An unobservable barrier is an unknown
    availability: it is never reported as "the lock is still there", only as
    the fact that the release could not be observed.
    """
    clearance = observation.get("clearance")
    if clearance == "RELEASED":
        return
    if clearance == "UNKNOWN":
        raise AdmissionError("COMMIT_CLEARANCE_UNKNOWN", dict(observation))
    raise AdmissionError("COMMIT_CLEANUP_BLOCKED", dict(observation))


def publication_block(state):
    """The unfinished publication of this authority, if there is one.

    A publication that has not been committed blocks every new lease, every
    new binding and every new capture.  The reason tells the caller whether
    the receipt is still missing or the publication is already broken.
    """
    slot = state.get("slot") if isinstance(state, dict) else None
    if not isinstance(slot, dict):
        return None
    publication = slot.get("publication")
    if publication not in ("PENDING", "BLOCKED"):
        return None
    reason = "PUBLICATION_BLOCKED"
    if publication == "PENDING" and state.get("blocked_reason") == "RECEIPT_PENDING":
        reason = "RECEIPT_PENDING"
    return {"reason": reason, "publication": publication, "run_id": slot.get("run_id"),
            "terminal": slot.get("terminal")}


def _require_only_same_anchor_events(records, terminal_event_id, terminal_sequence,
                                     terminal_run_id=None):
    """Between the terminal and the head only same-anchor late cancels may appear.

    A publication may advance the head over a late cancellation of the very
    terminal it publishes.  Any other event in that window means that the
    authority moved on and the publication is refused.  A late cancellation
    belongs to one run and to one terminal: its run, its terminal id and its
    terminal sequence must all be the ones of the terminal that is published.

    The records are the ones that the commit read and that it is about to
    extend: the semantics and the append are proved on the same prefix, so
    there is no window between the check and the write.
    """
    for record in records or []:
        sequence = record.get("sequence")
        if not _is_strict_int(sequence) or sequence <= terminal_sequence:
            continue
        if record.get("action") != "request-cancel-already-terminal":
            raise AdmissionError("PUBLICATION_EVENT_INTRUDER",
                                 {"action": record.get("action"), "sequence": sequence})
        detail = record.get("detail")
        if not isinstance(detail, dict):
            # The detail of an event is an object or the record is broken:
            # it is never read as an empty detail.
            raise AdmissionError("PUBLICATION_JOURNAL_DETAIL_INVALID",
                                 {"action": record.get("action"), "sequence": sequence})
        if detail.get("terminal_event_id") != terminal_event_id:
            raise AdmissionError("PUBLICATION_EVENT_INTRUDER",
                                 {"action": record.get("action"), "sequence": sequence})
        # The anchor sequence of the late cancellation is a strict integer
        # before it is compared: a float or a string never passes the same
        # anchor gate as the integer it would be equal to.
        detail_sequence = detail.get("terminal_sequence")
        if not _is_strict_int(detail_sequence):
            raise AdmissionError("PUBLICATION_EVENT_ANCHOR_INVALID",
                                 {"action": record.get("action"), "sequence": sequence,
                                  "detail_terminal_sequence": detail_sequence,
                                  "terminal_sequence": terminal_sequence})
        if detail_sequence != terminal_sequence:
            raise AdmissionError("PUBLICATION_EVENT_INTRUDER",
                                 {"action": record.get("action"), "sequence": sequence,
                                  "detail_terminal_sequence": detail_sequence,
                                  "terminal_sequence": terminal_sequence})
        if terminal_run_id is not None and detail.get("run_id") != terminal_run_id:
            raise AdmissionError("PUBLICATION_EVENT_INTRUDER",
                                 {"action": record.get("action"), "sequence": sequence,
                                  "detail_run_id": detail.get("run_id"),
                                  "run_id": terminal_run_id})


class publication_lock:
    """The publication lock of the original owner.

    Only the owner that waits for the publication may retry the exclusive
    create for a bounded time.  No lock is held while waiting, no child is
    started and no wait is repeated.  Every other entry point keeps the
    immediate refusal of the exclusive lock.
    """

    def __init__(self, authority):
        self.authority = Path(authority)
        self.lock = None

    def __enter__(self):
        deadline = time.monotonic() + PUBLISH_LOCK_TIMEOUT
        while True:
            lock = AuthorityLock(self.authority, role="publication")
            try:
                lock.__enter__()
            except AdmissionError as error:
                if error.reason != "LOCK_HELD_UNRECOGNISED":
                    raise
                if time.monotonic() >= deadline:
                    raise AdmissionError("PUBLISH_LOCK_BUSY",
                                         {"lock": str(self.authority / LOCK_FILENAME),
                                          "timeout": PUBLISH_LOCK_TIMEOUT})
                time.sleep(PUBLISH_LOCK_INTERVAL)
                continue
            self.lock = lock
            return lock

    def __exit__(self, exc_type, exc, tb):
        if self.lock is not None:
            return self.lock.__exit__(exc_type, exc, tb)
        return False


def require_binding(state, release, release_sha256, allow_initial=False):
    """A normal entry must match the release this authority is bound to."""
    bound = state.get("bound_release_sha256")
    if bound is None:
        if not allow_initial:
            raise AdmissionError("RELEASE_NOT_BOUND_TO_AUTHORITY", {})
        return
    if bound != release_sha256:
        raise AdmissionError("RELEASE_NOT_BOUND_TO_AUTHORITY",
                             {"bound": bound, "given": release_sha256})
    if state.get("bound_owner_task") != release["owner_task"]:
        raise AdmissionError("OWNER_TASK_MISMATCH",
                             {"bound": state.get("bound_owner_task"),
                              "given": release["owner_task"]})
    if not same_fact(state.get("generation"), release["generation"]):
        raise AdmissionError("GENERATION_MISMATCH",
                             {"bound": state.get("generation"),
                              "given": release["generation"]})


def slot_is_active(state):
    slot = (state or {}).get("slot")
    return bool(slot) and slot.get("phase") in ("STARTING", "RUNNING", "UNKNOWN")


def slot_is_unknown(state):
    slot = (state or {}).get("slot")
    return bool(slot) and slot.get("phase") == "UNKNOWN"


# ---------------------------------------------------------------------------
# source / protected verification
# ---------------------------------------------------------------------------

def discover_recorded_source(root, recorder_rel):
    """Reproduce the original recorder discovery scope exactly."""
    root = Path(root)
    found = set()
    for prefix in ("src", "contracts", "tests", "tools",
                   "docs/parallel/lane-bridge/A-R2-20261112"):
        base = root / prefix
        if not base.is_dir():
            continue
        for candidate in base.rglob("*"):
            if candidate.is_file() and candidate.suffix in {
                ".ts", ".tsx", ".js", ".mjs", ".cjs", ".json",
                ".py", ".html", ".css", ".sql", ".sh",
            }:
                found.add(str(candidate.relative_to(root)))
    for name in ("package.json", "pnpm-lock.yaml", "tsconfig.json", "vitest.config.ts"):
        if (root / name).is_file():
            found.add(name)
    found.add(recorder_rel)
    return sorted(found)


def verify_recorded_source(root, release):
    problems = []
    root = Path(root)
    for row in release["recorded_source"]:
        target = root / row["path"]
        if not target.is_file():
            problems.append({"path": row["path"], "problem": "missing"})
            continue
        # The recorded source is a derived file of this project: it is read
        # under a constrained identity that is anchored to the project root.
        actual = sha256_constrained(target, base=root)
        if actual != row["sha256"]:
            problems.append({"path": row["path"], "problem": "digest_mismatch",
                             "expected": row["sha256"], "actual": actual})
    return problems


def verify_source_scope(root, release):
    root = Path(root)
    discovered = set(discover_recorded_source(root, release["recorder"]["path"]))
    pinned = {row["path"] for row in release["recorded_source"]}
    problems = []
    if pinned - discovered:
        problems.append({"problem": "pinned_source_not_discovered",
                         "paths": sorted(pinned - discovered)})
    if discovered - pinned:
        problems.append({"problem": "unpinned_source_discovered",
                         "paths": sorted(discovered - pinned)})
    return problems


def resolve_protected_path(root, declared):
    """A protected input may be repository relative or an exact absolute pin."""
    candidate = Path(declared)
    if not candidate.is_absolute():
        candidate = Path(root) / candidate
    return candidate


def verify_protected(root, release):
    problems = []
    root = Path(root)
    for row in release.get("protected_inputs", []):
        target = resolve_protected_path(root, row["path"])
        if not target.is_file():
            problems.append({"path": row["path"], "problem": "missing"})
            continue
        # An explicit absolute pin is not a derived file of this project: it
        # is read with the same no-follow discipline but it is not required to
        # live under the project.
        actual = sha256_constrained(target, base=root, pin=Path(row["path"]).is_absolute())
        if actual != row["sha256"]:
            problems.append({"path": row["path"], "problem": "digest_mismatch",
                             "expected": row["sha256"], "actual": actual})
    return problems


def verify_recorder(root, release):
    root = Path(root)
    target = root / release["recorder"]["path"]
    if not target.is_file():
        return [{"path": release["recorder"]["path"], "problem": "missing"}]
    # The recorder is a derived file of this project: it is anchored to the
    # project root and never to the parent of a link that points outside.
    actual = sha256_constrained(target, base=root)
    if actual != release["recorder"]["sha256"]:
        return [{"path": release["recorder"]["path"], "problem": "digest_mismatch",
                 "expected": release["recorder"]["sha256"], "actual": actual}]
    return []


def digest_rows(root, release, key):
    """The actual digests of a pinned set, for the pre/post observation.

    A file that cannot be read has no digest at all: the absence of the
    digest is the fact that the file could not be read.  The rows that were
    really read are returned and the file that was not read is reported as a
    problem of this observation.
    """
    root = Path(root)
    observed = []
    problems = []
    for row in release.get(key, []):
        target = resolve_protected_path(root, row["path"])
        if not target.is_file():
            problems.append({"path": row["path"], "problem": "missing"})
            continue
        try:
            value = sha256_file(target)
        except AdmissionError as error:
            problems.append({"path": row["path"], "problem": "unreadable",
                             "reason": error.reason})
            continue
        observed.append({
            "path": row["path"],
            "sha256": value,
        })
    return observed, problems


def verify_observed_rows(observed, pinned):
    """The observed rows must be exactly the approved inventory.

    Every approved row must be there with its approved digest: a row that is
    missing, a row without a digest and a row with another digest are three
    different refusals.  A digest is a strict lower-case hex string and
    nothing else is a digest.
    """
    problems = []
    pinned_by_path = {}
    for row in pinned or []:
        if isinstance(row, dict) and isinstance(row.get("path"), str):
            pinned_by_path[row["path"]] = row.get("sha256")
    observed_by_path = {}
    for row in observed or []:
        if isinstance(row, dict) and isinstance(row.get("path"), str):
            observed_by_path[row["path"]] = row.get("sha256")
    for path, expected in pinned_by_path.items():
        if path not in observed_by_path:
            problems.append({"path": path, "problem": "not_observed"})
            continue
        actual = observed_by_path[path]
        if actual is None:
            problems.append({"path": path, "problem": "not_readable"})
            continue
        if not (isinstance(actual, str) and len(actual) == 64
                and all(character in "0123456789abcdef" for character in actual)):
            problems.append({"path": path, "problem": "digest_not_strict"})
            continue
        if actual != expected:
            problems.append({"path": path, "problem": "digest_mismatch",
                             "expected": expected, "actual": actual})
    for path in observed_by_path:
        if path not in pinned_by_path:
            problems.append({"path": path, "problem": "not_pinned"})
    return problems


# ---------------------------------------------------------------------------
# /proc observation (read-only, no signals, no kill, no fork)
# ---------------------------------------------------------------------------

def read_proc_identity(pid):
    raw = Path("/proc/%d/stat" % int(pid)).read_text()
    close = raw.rfind(")")
    if close < 0:
        raise ValueError("unparsable /proc stat")
    rest = raw[close + 2:].split()
    if len(rest) < 20:
        raise ValueError("short /proc stat")
    return {
        "pid": int(pid),
        "state": rest[0],
        "ppid": int(rest[1]),
        "pgid": int(rest[2]),
        "sid": int(rest[3]),
        "start_ticks": int(rest[19]),
    }


def read_boot_id():
    return Path("/proc/sys/kernel/random/boot_id").read_text().strip()


def read_wrapper_epoch():
    """The wrapper's own complete identity.  Without it nothing may be scheduled."""
    epoch = {
        "pid": os.getpid(),
        "start_ticks": None,
        "boot_id": None,
        "ppid": None,
        "session": None,
        "group": None,
    }
    missing = []
    try:
        boot = read_boot_id()
    except (OSError, ValueError):
        boot = None
    if not isinstance(boot, str) or not boot.strip():
        missing.append("boot_id")
    else:
        epoch["boot_id"] = boot
    try:
        identity = read_proc_identity(os.getpid())
    except (OSError, ValueError):
        identity = None
    if not isinstance(identity, dict) or identity.get("pid") != os.getpid():
        missing.append("identity")
    else:
        epoch["start_ticks"] = identity.get("start_ticks")
        epoch["ppid"] = identity.get("ppid")
        epoch["session"] = identity.get("sid")
        epoch["group"] = identity.get("pgid")
        for field in ("start_ticks", "ppid", "session", "group"):
            if not isinstance(epoch[field], int):
                missing.append(field)
    epoch["missing"] = missing
    epoch["complete"] = not missing
    return epoch, missing


class RecorderIdentityError(OSError):
    """A refused identity read of the recorder.

    The error carries the phase of the read, the type and the errno of the
    failure and the pid of the process whose identity could not be read: the
    caller sees the failure and not an empty identity.
    """

    def __init__(self, message, phase, type_name, errno, pid, missing, epoch=None):
        super().__init__(message)
        self.phase = phase
        self.type_name = type_name
        self.errno = errno
        self.pid = pid
        self.missing = list(missing)
        # The epoch that was read before the failure keeps the facts that
        # were really observed.
        self.epoch = epoch


def read_identity_after_session(pid, settle_seconds=SESSION_SETTLE_SECONDS):
    """Read the identity of a child that was started in its own session.

    The window of the observation is the one of the contract: the read is
    retried inside it and not beyond it.  A failure keeps its phase, its
    type and its errno, so that the caller can report it.
    """
    deadline = time.monotonic() + settle_seconds
    identity = None
    error = None
    while True:
        try:
            identity = read_proc_identity(pid)
            error = None
        except (OSError, ValueError) as failure:
            identity = None
            error = {"phase": "proc_identity",
                     "detail": type(failure).__name__,
                     "errno": getattr(failure, "errno", None),
                     "message": str(failure)}
        if identity and identity["sid"] == pid and identity["pgid"] == pid:
            return identity, None
        if time.monotonic() >= deadline:
            return identity, error or {"phase": "session_settled",
                                       "detail": "session_not_settled",
                                       "errno": None}
        time.sleep(0.02)


def read_recorder_epoch(pid, wrapper_epoch):
    """The recorder epoch, verified against the chain this tool created.

    The identity is recorded separately from the verification: a child whose
    epoch cannot be confirmed is still waited for, but it never yields CLEAN.
    The return contract is (epoch, verified, problems).
    """
    epoch = {"pid": int(pid), "start_ticks": None, "boot_id": None, "ppid": None,
             "session": None, "group": None, "identity_verified": False, "missing": []}
    problems = []
    identity, error = read_identity_after_session(pid)
    if not isinstance(identity, dict) or identity.get("pid") != int(pid):
        epoch["missing"].append("identity")
        epoch["identity_error"] = error
        problems.append({"problem": "identity_is_not_the_started_child", "detail": error})
        # The identity could not be read: the failure is raised with its
        # facts, so that the caller sees the phase, the type and the errno
        # of the read that failed.
        raise RecorderIdentityError(
            (error or {}).get("message", "the identity of the recorder could not be read"),
            (error or {}).get("phase", "proc_identity"),
            (error or {}).get("detail", "OSError"),
            (error or {}).get("errno"),
            int(pid), epoch["missing"], epoch)
    epoch["start_ticks"] = identity.get("start_ticks")
    epoch["ppid"] = identity.get("ppid")
    epoch["session"] = identity.get("sid")
    epoch["group"] = identity.get("pgid")
    try:
        boot = read_boot_id()
    except (OSError, ValueError) as failure:
        # The boot identity could not be read: the failure keeps its phase,
        # its type and its errno and it reaches the caller.
        epoch["missing"].append("boot_id")
        epoch["boot_error"] = {"phase": "boot_id",
                               "detail": type(failure).__name__,
                               "errno": getattr(failure, "errno", None),
                               "message": str(failure)}
        problems.append({"problem": "boot_id_unavailable", "detail": epoch["boot_error"]})
        raise RecorderIdentityError(str(failure), "boot_id", type(failure).__name__,
                                    getattr(failure, "errno", None), int(pid),
                                    epoch["missing"], epoch)
    if isinstance(boot, str) and boot.strip():
        epoch["boot_id"] = boot
    else:
        epoch["missing"].append("boot_id")
        problems.append({"problem": "boot_id_unavailable"})
    wrapper_pid = (wrapper_epoch or {}).get("pid")
    if wrapper_pid is not None and identity.get("ppid") != wrapper_pid:
        epoch["missing"].append("ppid_mismatch")
        problems.append({"problem": "ppid_is_not_the_wrapper"})
    if identity.get("sid") != int(pid) or identity.get("pgid") != int(pid):
        epoch["missing"].append("session_mismatch")
        problems.append({"problem": "session_or_group_is_not_its_own"})
    wrapper_boot = (wrapper_epoch or {}).get("boot_id")
    if wrapper_boot and epoch.get("boot_id") != wrapper_boot:
        epoch["missing"].append("boot_mismatch")
        problems.append({"problem": "boot_id_differs_from_the_wrapper"})
    for field in ("start_ticks", "ppid", "session", "group"):
        if not isinstance(epoch.get(field), int):
            epoch["missing"].append(field)
            problems.append({"problem": "incomplete_epoch_field", "field": field})
    epoch["identity_verified"] = not epoch["missing"]
    return epoch, epoch["identity_verified"], problems

def scan_group_members(pgid, exclude_pids=()):
    """Observe the members of the group this runner created.

    Returns (members, vanished_entries, undeterminable_entries).  An entry that
    disappeared (ENOENT/ESRCH) is an observation limit only.  An entry that
    could not be read for any other reason means the group membership cannot be
    determined and the caller must stay UNKNOWN.
    """
    members = []
    vanished = 0
    undeterminable = 0
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        pid = int(entry.name)
        if pid in exclude_pids:
            continue
        try:
            identity = read_proc_identity(pid)
        except (FileNotFoundError, ProcessLookupError):
            vanished += 1
            continue
        except (PermissionError, OSError, ValueError):
            undeterminable += 1
            continue
        if identity["pgid"] == pgid:
            members.append({
                "pid": pid,
                "state": identity["state"],
                "start_ticks": identity["start_ticks"],
            })
    members.sort(key=lambda row: row["pid"])
    return members, vanished, undeterminable


# The fields of the epoch that the slot saves and the names that the
# epoch of the receipt uses.  The two are compared by their real names.
SLOT_EPOCH_FIELDS = (
    ("recorder_pid", ("pid",)),
    ("recorder_start_ticks", ("start_ticks",)),
    ("recorder_ppid", ("ppid",)),
    ("recorder_pgid", ("group", "pgid")),
    ("recorder_sid", ("session", "sid")),
)


def _epoch_fact(epoch, names):
    """The value of an epoch under any of its real names."""
    if not isinstance(epoch, dict):
        return None
    for name in names:
        if epoch.get(name) is not None:
            return epoch.get(name)
    return None


def promised_artefact_facts(recorder_dir, basename, digests, sidecar_path, sidecar_sha,
                             credential_path, credential_sha):
    """The artefacts that the terminal of a run promises, with their digests.

    The promise is made once, by the terminal transaction, and every later
    boundary of that run works with it: the digests of the original pieces,
    of the sidecar and of the credential are the facts of that run and they
    are never redefined by a later read of a path.
    """
    promised = {}
    for suffix, path in sorted(capture_paths(recorder_dir, basename).items()):
        promised["the capture piece " + suffix] = (path, (digests or {}).get(suffix))
    if sidecar_path is not None:
        promised["the sidecar"] = (sidecar_path, sidecar_sha)
    if credential_path is not None:
        promised["the credential"] = (credential_path, credential_sha)
    return promised


def verify_promised_artefacts(promised, terminal_detail=None):
    """The artefacts of a run must still be the ones that were promised.

    A file that changed after the terminal promised it is not the artefact of
    that run any more: the promise is the fact and the bytes on the disk have
    to agree with it.

    The digests that the terminal that was really committed carries are the
    same fact: the promise of this call and the promise of that transaction
    are compared with each other, so that a publication is never judged by
    a value of this call alone.
    """
    changed = []
    for name in sorted(promised):
        path, expected = promised[name]
        if path is None or expected is None:
            continue
        if not os.path.isfile(str(path)):
            changed.append("%s is not on the disk any more" % name)
            continue
        try:
            actual = sha256_file(path)
        except Exception as error:
            changed.append("%s cannot be read: %s" % (name, type(error).__name__))
            continue
        if actual != expected:
            changed.append("%s changed after it was promised" % name)
    if terminal_detail is not None:
        # The digests that the committed terminal promised are compared with
        # the promise of this call: they are one fact, and the committed
        # terminal is required to carry them at all.
        changed.extend(committed_promise_problems(promised, terminal_detail))
    return changed


def committed_promise_problems(promised, detail):
    """The promises of a committed terminal that do not hold.

    The committed terminal is the fact: it must carry the digests of the six
    original pieces, of the sidecar and of the credential, and they must be
    the digests that this call promises.  A missing digest, a null digest, a
    digest of another type and a digest of another value are four different
    refusals, and none of them is completed by the value that this call
    holds in memory.
    """
    problems = []
    if not isinstance(detail, dict):
        return ["the committed terminal carries no detail"]
    for name, field, path_field in (("the sidecar", "sidecar_sha256", "sidecar"),
                                    ("the credential", "credential_sha256", "credential")):
        expected_path, expected = promised.get(name) or (None, None)
        committed = detail.get(field)
        committed_path = detail.get(path_field)
        if expected is None:
            # This run promised nothing of that kind: the terminal must not
            # carry a digest of it either.
            if committed is not None:
                problems.append("%s was committed by the terminal but not by this run" % name)
            if committed_path is not None:
                problems.append("%s was committed by the terminal but not by this run" % name)
            continue
        if committed is None:
            problems.append("%s is not committed by the terminal" % name)
        elif not _is_digest(committed):
            problems.append("%s is not committed as a digest by the terminal" % name)
        elif committed != expected:
            problems.append("%s was promised twice with two different digests" % name)
        # The path is the same fact as the digest: the terminal must name
        # the very path that this run derived and not another one.
        if committed_path is None:
            problems.append("%s is not committed with a path by the terminal" % name)
        elif not isinstance(committed_path, str) or not committed_path:
            problems.append("%s is not committed with a path by the terminal" % name)
        elif str(expected_path) != committed_path:
            problems.append("%s was committed with another path by the terminal" % name)
    committed_pieces = detail.get("capture_digests")
    if not isinstance(committed_pieces, dict):
        problems.append("the original pieces are not committed by the terminal")
        return problems
    if set(committed_pieces) != set(CAPTURE_SUFFIXES):
        # The six original pieces are the frozen set: a terminal that names
        # another one is not the promise of this run.
        problems.append("the original pieces of the terminal are not exactly the six pieces")
    for suffix in CAPTURE_SUFFIXES:
        expected = (promised.get("the capture piece " + suffix) or (None, None))[1]
        if expected is None:
            continue
        committed = committed_pieces.get(suffix)
        if committed is None:
            problems.append("the capture piece %s is not committed by the terminal" % suffix)
        elif not _is_digest(committed):
            problems.append("the capture piece %s is not committed as a digest by the terminal"
                            % suffix)
        elif committed != expected:
            problems.append("the capture piece %s was promised twice with two different digests"
                            % suffix)
    return problems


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


def run_identity_of(release, release_sha, run_id, command_id, capture_basename):
    """The identity of one run as the ticket that booked it states it.

    The release holds the facts of the ticket and the run holds its own
    binding; the phase is the phase of the release and never the phase
    of the state.
    """
    return {
        "release_sha256": release_sha,
        "owner_task": release.get("owner_task"),
        "generation": release.get("generation"),
        "phase": release.get("phase"),
        "run_id": run_id,
        "command_id": command_id,
        "capture_basename": capture_basename,
    }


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


def terminal_receipt_exit_problems(terminal_detail, receipt_document,
                                    label="the publication"):
    """The exits of the terminal and the exits of the receipt are one fact.

    The receipt is written by the producer from the facts that the owner of
    the run observed and it is bound by its own digest.  It is a second
    copy of those facts and not a copy of the journal: a terminal that
    carries another exit is not the terminal that the receipt publishes.

    Neither value is re-sampled from the other one here: the two are read
    from the two places that hold them and they are compared.
    """
    problems = []
    detail = terminal_detail if isinstance(terminal_detail, dict) else {}
    receipt = receipt_document if isinstance(receipt_document, dict) else {}
    if detail.get("inner_exit") != receipt.get("inner_exit"):
        problems.append("the receipt that %s binds carries another exit than the terminal"
                        % label)
    if detail.get("outer") != receipt.get("recorder_wait_returncode"):
        problems.append("the receipt that %s binds carries another wait than the terminal"
                        % label)
    return problems


def committed_terminal_record_of(records, event_id):
    """The terminal record that the proved records hold.

    The records are the prefix that was really read: the terminal of this
    run is looked up in them and its record is the promise of that
    transaction.  A terminal that is not in them has no record at all.
    """
    if event_id is None:
        return None
    for record in records:
        if isinstance(record, dict) and record.get("event_id") == event_id:
            return record
    return None


def committed_terminal_record(authority, head, event_id, run_id=None, state=None):
    """The terminal record that the head names.

    The strict prefix of the authority is read once and the terminal that
    the slot anchors is found in it: the digests that it promised are the
    facts of that transaction and not a value of this call.

    When the state of that authority is given, the **relation of the late
    requests** is proved **on that very prefix** before the caller reads
    any piece of evidence of the run: every committed late cancellation
    names the request that the authority keeps and every kept request
    names one committed late cancellation.  A state that does not hold
    that relation is refused here, before the caller touches one artefact
    of the run.  The caller never proves a shadow and never reads a second
    prefix to find the terminal: the records that this read returned are
    the only prefix it may use.

    This function is **not** the validator of the slot.  The existence,
    the ownership, the qualification and the identity of the terminal keep
    their own refusals, and they belong to the caller: the order of the
    publication is the relation of the late requests first, then the
    terminal that the same prefix holds, then the qualification and the
    identity that the caller judges, then the reservation that the same
    prefix holds, and only then the reading of the artefacts of the run.

    The prefix that this read proved is **returned** with the terminal:
    the caller judges the relations of that prefix on that very prefix and
    it never reads a second one to find another answer.  There is no
    global cache of a prefix and no shadow authority: the third value is
    the list of records that this call read and proved.

    The two failures of that read are two different facts and they are
    never mixed.  A history that cannot be proven is refused here with
    the reason that owns it: this strict read is the first read of the
    history, its failure is the first failure and it is never read again
    to let a later read succeed.  Only a proven history that does not
    hold the terminal of this run is a terminal that changed.
    """
    records, problems = committed_journal_records(authority, head or {})
    if problems:
        raise AdmissionError("JOURNAL_HISTORY_UNRESOLVED", {"problems": problems})
    if state is not None:
        # The relation of the late requests is proved on the very prefix
        # that this read returned: a state that does not hold it is
        # refused here, before the caller touches one artefact of the run.
        # The anchor of the slot is not judged here: the existence, the
        # ownership, the qualification and the identity of the terminal
        # keep their own refusals and they belong to the caller.
        kept = state.get("late_cancel_requests") if isinstance(state, dict) else None
        head_sequence = (head or {}).get("sequence")
        limit = head_sequence if _is_strict_int(head_sequence) else len(records or [])
        relation_problems = late_cancel_problems(records, kept, limit)
        if relation_problems:
            raise AdmissionError("JOURNAL_HISTORY_UNRESOLVED",
                                 {"problems": relation_problems})
    record = committed_terminal_record_of(records, event_id)
    if record is None:
        return None, ["the terminal event is not in the committed history"], records
    detail = record.get("detail")
    if not isinstance(detail, dict):
        # A detail that is not an object is a broken record: it is
        # never read as an empty detail.
        return None, ["the terminal event has no detail"], records
    if run_id is not None and not same_fact(detail.get("run_id"), run_id):
        return None, ["the anchored terminal belongs to another run"], records
    return record, [], records


def compare_epoch_identity(left, right, label):
    """Two epochs must be the same observation of the same process.

    The identity facts are compared field by field: a field that is not an
    integer and a field with another value are two different refusals, and
    the boot identity belongs to the same fact.  A fact that one of the two
    epochs does not carry is not compared and it is not invented.
    """
    problems = []
    for field in ("pid", "start_ticks", "ppid", "group", "session"):
        first = left.get(field)
        second = right.get(field)
        if first is None and second is None:
            continue
        if not _is_strict_int(first) or not _is_strict_int(second):
            problems.append("%s: the %s is not an integer fact" % (label, field))
            continue
        if first != second:
            problems.append("%s: the %s differs" % (label, field))
    if left.get("boot_id") != right.get("boot_id"):
        problems.append("%s: the boot identity differs" % label)
    return problems


def compare_slot_epoch(slot, epoch, owner_epoch=None):
    """The saved epoch of the slot must be the epoch that produced the receipt.

    The comparison is made field by field: a field that the slot does not
    carry, a field that is not an integer and a field with another value are
    three different refusals, and the boot identity and the verification flag
    are part of the same fact.

    The nested epoch that the owner persisted in the slot and the epoch that
    the owner verified are compared with the epoch of the receipt as well:
    the flat fields of the slot alone do not carry the epoch that the run
    really observed.
    """
    problems = []
    if not isinstance(slot, dict):
        return ["the slot is not an object"]
    if not isinstance(epoch, dict):
        return ["the receipt carries no recorder epoch"]
    for slot_field, epoch_names in SLOT_EPOCH_FIELDS:
        expected = _epoch_fact(epoch, epoch_names)
        saved = slot.get(slot_field)
        if expected is None and saved is None:
            continue
        if not _is_strict_int(expected) or not _is_strict_int(saved):
            problems.append("the %s of the slot is not an integer fact" % slot_field)
            continue
        if saved != expected:
            problems.append("the %s of the slot differs from the verified epoch" % slot_field)
    if epoch.get("identity_verified") is not True:
        problems.append("the epoch of the receipt is not verified")
    if slot.get("recorder_epoch_verified") is not True:
        problems.append("the slot does not verify its recorder epoch")
    expected_boot = epoch.get("boot_id")
    saved_boot = slot.get("boot_id")
    if expected_boot != saved_boot:
        problems.append("the boot identity of the slot differs from the verified epoch")
    # The epoch that the owner persisted in the slot is a second record of
    # the same observation: it is compared with the epoch of the receipt and
    # it may not contradict it.
    nested = slot.get("recorder_epoch")
    if not isinstance(nested, dict):
        problems.append("the slot carries no recorder epoch")
    else:
        problems.extend(compare_epoch_identity(
            nested, epoch, "the recorder epoch of the slot"))
        if nested.get("identity_verified") is not True:
            problems.append("the recorder epoch of the slot is not verified")
    # The epoch that the owner verified is the third record of the same
    # observation: it is compared with the epoch of the receipt.
    if owner_epoch is not None:
        if not isinstance(owner_epoch, dict):
            problems.append("the owner carries no verified recorder epoch")
        else:
            problems.extend(compare_epoch_identity(
                owner_epoch, epoch, "the verified epoch of the owner"))
            if owner_epoch.get("identity_verified") is not True:
                problems.append("the verified epoch of the owner is not verified")
    return problems


def observe_epoch(slot):
    """Read-only observation of the recorded epoch.  Never proof by PID alone."""
    observation = {
        "recorded_pid": (slot or {}).get("recorder_pid"),
        "recorded_start_ticks": (slot or {}).get("recorder_start_ticks"),
        "recorded_pgid": (slot or {}).get("recorder_pgid"),
        "recorded_sid": (slot or {}).get("recorder_sid"),
        "boot_id": (slot or {}).get("boot_id"),
        "conclusion": "no recorded epoch",
    }
    if not slot or slot.get("recorder_pid") is None:
        return observation
    pid = slot["recorder_pid"]
    try:
        identity = read_proc_identity(pid)
    except (OSError, ValueError) as error:
        observation["pid_entry_readable"] = False
        observation["detail"] = type(error).__name__
        observation["conclusion"] = (
            "proc entry unreadable; this is not evidence that the process exited"
        )
        return observation
    observation["pid_entry_readable"] = True
    observation["current_state"] = identity["state"]
    observation["current_start_ticks"] = identity["start_ticks"]
    observation["start_ticks_match"] = identity["start_ticks"] == slot.get("recorder_start_ticks")
    observation["conclusion"] = (
        "epoch observed through /proc; PID presence alone proves neither liveness nor exit"
    )
    return observation


# ---------------------------------------------------------------------------
# capture helpers
# ---------------------------------------------------------------------------

def capture_paths(directory, basename):
    directory = Path(directory)
    return {suffix: directory / (basename + suffix) for suffix in CAPTURE_SUFFIXES}


def capture_digests(directory, basename, known=None):
    """The real digest of every original capture piece (None when absent).

    The digests that the evaluation of the originals already proved are
    reused: the publication binds the bytes that were really read and it
    never digests another version of the same piece.
    """
    if known:
        return dict(known)
    digests = {}
    for suffix, path in capture_paths(directory, basename).items():
        digests[suffix] = sha256_file(path) if path.is_file() else None
    return digests


def find_allocation(release, command_id, run_id):
    matches = [
        allocation for allocation in release["capture_allocations"]
        if allocation["command_id"] == command_id and allocation["run_id"] == run_id
    ]
    if not matches:
        raise AdmissionError("CAPTURE_ALLOCATION_NOT_FOUND",
                             {"command_id": command_id, "run_id": run_id})
    if len(matches) > 1:
        raise AdmissionError("CAPTURE_ALLOCATION_AMBIGUOUS",
                             {"command_id": command_id, "run_id": run_id})
    return matches[0]


def recorder_directory_for(release, allocation, project_root):
    """The six piece capture set may only be added to the original recorder directory."""
    recorder_dir = (Path(project_root) / release["recorder"]["path"]).resolve().parent
    declared = allocation.get("recorder_directory")
    if declared:
        declared_path = Path(declared)
        if not declared_path.is_absolute():
            declared_path = Path(project_root) / declared_path
        if declared_path.resolve() != recorder_dir:
            raise AdmissionError("CAPTURE_DIRECTORY_NOT_RECORDER_DIRECTORY",
                                 {"declared": str(declared_path.resolve()),
                                  "recorder_directory": str(recorder_dir)})
    return recorder_dir


def assert_capture_absent(directory, basename):
    """No suffix of this capture may be occupied.

    The occupancy is decided with lstat: a dangling link is an occupant, not an
    absence, and it is never removed to make room for the run.
    """
    paths = capture_paths(directory, basename)
    existing = sorted(suffix for suffix, path in paths.items()
                      if path_presence(path) != "absent")
    if existing:
        raise AdmissionError("CAPTURE_ALREADY_EXISTS",
                             {"basename": basename, "directory": str(directory),
                              "existing_suffixes": existing})
    return paths


def evaluate_capture(directory, basename, release, command, expected_inner_exit):
    """Check the six original recorder pieces.  Missing pieces are never recreated."""
    directory = Path(directory)
    paths = capture_paths(directory, basename)
    problems = []
    details = {}
    for suffix, path in sorted(paths.items()):
        if not path.exists():
            problems.append({"problem": "capture_piece_missing", "suffix": suffix, "path": str(path)})
    if problems:
        return False, problems, details

    # The six original pieces are read once, under a constrained identity
    # that is anchored to the project root, and the buffer that is hashed is
    # the buffer that is parsed and the one the log assertion consumes.
    base = release.get("project_root")
    buffers = {}
    for suffix, path in paths.items():
        buffers[suffix], _identity = read_constrained_bytes(path, base=base)
    claim = json_from_buffer(buffers[".claim.json"], "CAPTURE_CLAIM")
    command_record = json_from_buffer(buffers[".cmd.json"], "CAPTURE_CMD")
    inputs = json_from_buffer(buffers[".inputs.json"], "CAPTURE_INPUTS")
    result = json_from_buffer(buffers[".result.json"], "CAPTURE_RESULT")
    try:
        exit_code = int(buffers[".exit"].decode("utf-8", "replace").strip())
    except (OSError, ValueError):
        problems.append({"problem": "capture_exit_unreadable"})
        exit_code = None

    if not isinstance(claim, dict):
        problems.append({"problem": "capture_claim_not_object"})
    elif claim.get("runner_version") != RECORDER_RUNNER_VERSION:
        problems.append({"problem": "claim_runner_version_mismatch"})
    if isinstance(claim, dict):
        if claim.get("name") != basename:
            problems.append({"problem": "claim_name_mismatch"})
        if claim.get("argv") != list(command["argv"]):
            problems.append({"problem": "claim_argv_mismatch"})
    if not isinstance(command_record, dict):
        problems.append({"problem": "capture_cmd_not_object"})
    else:
        if command_record.get("runner_version") != RECORDER_RUNNER_VERSION:
            problems.append({"problem": "cmd_runner_version_mismatch"})
        if command_record.get("argv") != list(command["argv"]):
            problems.append({"problem": "cmd_argv_mismatch"})
        if command_record.get("cwd") != command["cwd"]:
            problems.append({"problem": "cmd_cwd_mismatch"})
    if not isinstance(inputs, dict):
        problems.append({"problem": "inputs_not_object"})
        inputs = {}
    if not isinstance(result, dict):
        problems.append({"problem": "result_not_object"})
        result = {}
    pinned = {row["path"]: row["sha256"] for row in release["recorded_source"]}
    input_keys = set(inputs)
    if input_keys != set(pinned):
        problems.append({
            "problem": "inputs_key_set_mismatch",
            "extra": sorted(input_keys - set(pinned)),
            "missing": sorted(set(pinned) - input_keys),
        })
    else:
        for path, sha in sorted(pinned.items()):
            if inputs.get(path) != sha:
                problems.append({"problem": "input_digest_mismatch", "path": path})
    if exit_code is not None:
        if result.get("exit") != exit_code:
            problems.append({"problem": "exit_result_mismatch"})
        if exit_code != expected_inner_exit:
            problems.append({
                "problem": "inner_exit_mismatch",
                "expected": expected_inner_exit,
                "actual": exit_code,
            })
    else:
        # The exit of the recorder could not be evaluated: the metadata of
        # this capture is not certified and the run may never claim an exit
        # that nobody observed.
        problems.append({"problem": "capture_exit_not_evaluated"})
    if result.get("source_changed") not in ([], None):
        problems.append({"problem": "source_changed_not_empty"})
    if result.get("source_added") not in ([], None):
        problems.append({"problem": "source_added_not_empty"})
    # The digest of the log and the text of the log are two facts of one
    # buffer: the log is never read a second time for another purpose.
    actual_log_sha = sha256_bytes(buffers[".txt"])
    if result.get("log_sha256") != actual_log_sha:
        problems.append({"problem": "log_digest_mismatch"})
    details = {
        "inner_exit": exit_code,
        "log_sha256": actual_log_sha,
        "log_text": buffers[".txt"].decode("utf-8", errors="replace"),
        "claim_name": claim.get("name") if isinstance(claim, dict) else None,
        # The digests of the pieces that were really read: the publication
        # binds these bytes and never another version of the same piece.
        "capture_digests": {suffix: sha256_bytes(raw) for suffix, raw in buffers.items()},
    }
    return (not problems), problems, details


def expected_outer_for_inner(inner_exit):
    """POSIX encoding of a normally completed recorder that exits with inner & 255."""
    return inner_exit & 255


# ---------------------------------------------------------------------------
# authorised slot qualification
# ---------------------------------------------------------------------------

def _ambiguous_failure_requirements(release):
    """The allocations whose qualification would ask for two different assertions.

    A slot that expects a non-zero exit carries one requirement.  When the
    slots that could claim the same allocation ask for different assertions,
    the qualification of that run is not decided and the release is refused
    before any run of it is started.
    """
    problems = []
    allocations = release.get("capture_allocations") or []
    bindings = release.get("case_bindings") or {}
    for allocation in allocations:
        if not isinstance(allocation, dict):
            continue
        requirements = {}
        for case_id in allocation.get("case_ids") or []:
            binding = bindings.get(case_id)
            if not isinstance(binding, dict):
                continue
            for slot in binding.get("required_evidence") or []:
                if not isinstance(slot, dict):
                    continue
                if slot.get("command_id") != allocation.get("command_id"):
                    continue
                if slot.get("capture_basename") != allocation.get("basename"):
                    continue
                if slot.get("run_id") != allocation.get("run_id"):
                    continue
                requirement = slot.get("expected_failure_requirement")
                if requirement is None:
                    continue
                key = json.dumps(requirement, sort_keys=True)
                requirements.setdefault(key, []).append(slot.get("slot_id"))
        if len(requirements) > 1:
            problems.append({"basename": allocation.get("basename"),
                             "run_id": allocation.get("run_id"),
                             "requirements": sorted(requirements.values())})
    return problems


def qualify_slots(release, allocation, command_id):
    """The authorised slots of this exact run.

    A slot qualifies only when the same case, the same command, the same
    capture and the same run agree, and the slot belongs to a stage this
    release approves.  A slot of another case, command, capture or run can
    never lend its assertion, and there is no "command OR capture" fallback.
    """
    qualified = []
    for case_id in allocation.get("case_ids") or []:
        binding = release.get("case_bindings", {}).get(case_id)
        if not isinstance(binding, dict):
            continue
        for slot in binding.get("required_evidence", []):
            if not isinstance(slot, dict):
                continue
            if slot.get("command_id") != command_id:
                continue
            if slot.get("capture_basename") != allocation.get("basename"):
                continue
            if slot.get("run_id") != allocation.get("run_id"):
                continue
            stage = slot.get("approved_stage_release", "SELF")
            if stage != "SELF":
                approved = (release.get("approved_stage_releases") or {}).get(stage)
                if not isinstance(approved, dict):
                    continue
            qualified.append((case_id, slot))
    return qualified


# ---------------------------------------------------------------------------
# commands
# ---------------------------------------------------------------------------

def _require_release_identity(release, owner_task):
    _require(isinstance(owner_task, str) and owner_task, "OWNER_TASK_REQUIRED")
    _require(release["owner_task"] == owner_task, "OWNER_TASK_MISMATCH",
             {"release_owner_task": release["owner_task"], "cli_owner_task": owner_task})


class OwnedChild:
    """A started child with exactly one wait, owned by whoever started it."""

    def __init__(self, child):
        self.child = child
        self.waited = False
        self.returncode = None

    def wait(self):
        if not self.waited:
            self.waited = True
            self.returncode = self.child.wait()
        return self.returncode


def command_status(args):
    """Read-only status: the saved epoch plus the live /proc observation."""
    payload = {"command": "status"}
    if not args.release:
        raise AdmissionError("STATUS_NEEDS_RELEASE")
    release, release_sha = load_release(args.release, args.expected_release_sha256)
    validate_release(release)
    project_root = Path(release["project_root"])
    authority = checked_authority_root(project_root)
    # The status holds no lock, so it never gets the exclusion privilege: a
    # lock it finds is always a lock of somebody else.
    presence = classify_authority(authority)
    payload["release"] = {
        "path": str(args.release),
        "sha256": release_sha,
        "release_id": release["release_id"],
        "phase": release["phase"],
    }
    payload["authority"] = str(authority)
    if path_presence(authority / LOCK_FILENAME) != "absent":
        # A lock in place means there is no stable snapshot to report.
        payload["state"] = None
        payload["state_admission"] = "UNKNOWN"
        payload["state_blocked_reason"] = None
        # There is no stable snapshot: the pending fact is unknown, and
        # "not read" is never written as "false".
        payload["pending_audit"] = None
        payload["admission"] = "BLOCKED"
        payload["blocked_reason"] = "LOCK_IN_PLACE"
        payload["observation"] = observe_epoch(None)
        payload["bound_release_sha256"] = None
        payload["business_acceptance"] = False
        payload["note"] = "status is read-only; a lock in place means no stable snapshot"
        return payload
    if presence == "unknown":
        # History that cannot be read is reported, never ready, and nothing is
        # written or cleared.
        payload["state"] = None
        payload["state_admission"] = "UNKNOWN"
        payload["state_blocked_reason"] = None
        # History that cannot be read leaves the pending fact unknown.
        payload["pending_audit"] = None
        payload["admission"] = "UNKNOWN"
        payload["blocked_reason"] = "AUTHORITY_HISTORY_UNRESOLVED"
        payload["observation"] = observe_epoch(None)
        payload["bound_release_sha256"] = None
        payload["business_acceptance"] = False
        payload["note"] = (
            "status is read-only; the authority has history it cannot read"
        )
        return payload
    # The state and its digest come from one and the same read: a state that
    # is replaced between two reads can never be reported as one snapshot.
    try:
        state, state_digest = read_authority_state_with_digest(authority)
    except AdmissionError as error:
        # The state cannot be read: the authority holds no snapshot that may
        # be reported as an executable admission.  The status is read-only, it
        # reports the unknown history and it changes nothing.
        payload["state"] = None
        payload["state_admission"] = "UNKNOWN"
        payload["state_blocked_reason"] = None
        # An unreadable state leaves the pending fact unknown.
        payload["pending_audit"] = None
        payload["admission"] = "UNKNOWN"
        payload["blocked_reason"] = "AUTHORITY_HISTORY_UNRESOLVED"
        payload["observation"] = observe_epoch(None)
        payload["bound_release_sha256"] = None
        payload["business_acceptance"] = False
        payload["state_error"] = {"reason": error.reason, "detail": error.detail}
        payload["note"] = "status is read-only; the authority state cannot be read"
        return payload
    payload["state"] = state
    payload["observation"] = observe_epoch((state or {}).get("slot"))
    raw_admission = (state or {}).get("admission", "UNKNOWN")
    pending_audit = bool((state or {}).get("pending_audit"))
    # The raw fact stays visible, but a state whose audit is unfinished or
    # whose publication is open is never reported as an executable admission.
    payload["state_admission"] = raw_admission
    # The raw blocked reason of the state is a fact of the authority and it
    # stays visible next to the effective admission.
    payload["state_blocked_reason"] = (state or {}).get("blocked_reason")
    payload["blocked_reason"] = payload["state_blocked_reason"]
    payload["pending_audit"] = pending_audit
    payload["admission"] = "BLOCKED" if pending_audit else raw_admission
    blocked_publication = publication_block(state)
    if blocked_publication is not None:
        payload["admission"] = "BLOCKED"
        payload["blocked_reason"] = blocked_publication["reason"]
    # The committed head must really be proven by the journal: a status that
    # cannot prove it reports an unknown history, never a ready authority.
    # The status reads the same stable snapshot as the observation: the lock
    # is observed at both ends, the state is read once and proved again, and
    # the strict committed history and the anchor are proved on that prefix.
    snapshot = stable_authority_snapshot(authority)
    if snapshot["problems"]:
        payload["admission"] = "UNKNOWN"
        payload["blocked_reason"] = "AUTHORITY_HISTORY_UNRESOLVED"
        payload["history_problems"] = snapshot["problems"]
    elif not snapshot["stable"]:
        # The snapshot is not stable: a lock that is in place or a state that
        # was rewritten while it was read is never a ready authority.  The
        # raw fact of the state keeps its own name and stays visible.
        if snapshot["reason"] == "LOCK_IN_PLACE":
            payload["admission"] = "BLOCKED"
            payload["blocked_reason"] = "LOCK_IN_PLACE"
        else:
            payload["admission"] = "UNKNOWN"
            payload["blocked_reason"] = (snapshot["reason"]
                                         or "AUTHORITY_SNAPSHOT_UNSTABLE")
    payload["bound_release_sha256"] = (state or {}).get("bound_release_sha256")
    payload["business_acceptance"] = False
    payload["note"] = (
        "status is read-only; it never rebinds and never repairs a pending event"
    )
    # The snapshot is only reported when it is still the same one.
    if path_presence(authority / LOCK_FILENAME) != "absent":
        raise AdmissionError("STATUS_SNAPSHOT_UNSTABLE", {"reason": "lock_in_place"})
    if state is None:
        # The authority was absent at the start of this snapshot.  An
        # authority that exists now is a competing client, never a fresh
        # project, and the journal is checked with the state.
        if path_presence(authority / STATE_FILENAME) != "absent" \
                or path_presence(authority / JOURNAL_FILENAME) != "absent":
            raise AdmissionError("STATUS_SNAPSHOT_UNSTABLE",
                                 {"reason": "authority_appeared"})
    elif state_digest is not None:
        try:
            _current, current_digest = read_authority_state_with_digest(authority)
        except AdmissionError:
            raise AdmissionError("STATUS_SNAPSHOT_UNSTABLE", {"reason": "state_changed"})
        if current_digest != state_digest:
            raise AdmissionError("STATUS_SNAPSHOT_UNSTABLE", {"reason": "state_changed"})
    return payload


def command_begin_write(args):
    release, release_sha = load_release(args.release, args.expected_release_sha256)
    validate_release(release)
    _require_release_identity(release, args.owner_task)
    project_root = Path(release["project_root"])
    authority = checked_authority_root(project_root)
    with AuthorityLock(authority) as lease_lock:
        presence = classify_authority(authority, lease_lock)
        if presence == "unknown":
            raise AdmissionError("AUTHORITY_HISTORY_UNRESOLVED",
                                 {"authority": str(authority)})
        state = read_authority_state(authority)
        authority_absent = presence == "absent"
        if authority_absent:
            # The same first-binding rule as the run path: only a really
            # absent authority may adopt this ticket.
            state = initial_state()
        else:
            if state.get("bound_release_sha256") is not None:
                require_binding(state, release, release_sha)
            blocked = publication_block(state)
            if blocked is not None:
                raise AdmissionError(blocked["reason"], blocked)
        if state.get("pending_audit"):
            raise AdmissionError("PENDING_AUDIT_NOT_CLEARED",
                                 {"event_id": state.get("event_id")})
        if slot_is_unknown(state):
            raise AdmissionError("UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY", {"slot": state.get("slot")})
        if slot_is_active(state):
            raise AdmissionError("ACTIVE_RUN_BLOCKS_WRITE",
                                 {"slot_phase": state["slot"].get("phase")})
        if state.get("write_lease"):
            raise AdmissionError("WRITE_LEASE_ALREADY_HELD", {"lease": state["write_lease"]})
        if not authority_absent and state.get("bound_release_sha256") is None:
            # An existing authority without a binding is never adopted.
            raise AdmissionError("RELEASE_NOT_BOUND_TO_AUTHORITY",
                                 {"bound": None, "given": release_sha})
        lease = {
            "owner_task": args.owner_task,
            "nonce": "nonce-" + secrets.token_hex(12),
            "generation": release["generation"],
            "release_sha256": release_sha,
            "release_id": release["release_id"],
            "started_at": now_iso(),
        }
        state = dict(state)
        state["bound_release_sha256"] = release_sha
        state["bound_owner_task"] = release["owner_task"]
        state["generation"] = release["generation"]
        state["write_lease"] = lease
        state["phase"] = "WRITING"
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "WRITE_LEASE_HELD"
        state, _event_id, _sequence, observation = commit_event(authority, state, "begin-write",
                                                  {"owner_task": args.owner_task})
    observation = commit_observation(observation, lease_lock)
    require_cleared_barrier(observation)
    return {
        "command": "begin-write",
        "commit_observation": observation,
        "write_lease": lease,
        "nonce": lease["nonce"],
        "generation": lease["generation"],
        "authority": str(authority),
        "note": "logical write permission only; this is not an OS write barrier and not liveness proof",
    }


def _diff_against_pin(project_root, release):
    project_root = Path(project_root)
    changed = []
    removed = []
    post_hashes = {}
    for row in release["recorded_source"]:
        target = project_root / row["path"]
        if not target.is_file():
            removed.append(row["path"])
            continue
        actual = sha256_file(target)
        post_hashes[row["path"]] = actual
        if actual != row["sha256"]:
            changed.append(row["path"])
    pinned = {row["path"] for row in release["recorded_source"]}
    discovered = set(discover_recorded_source(project_root, release["recorder"]["path"]))
    added = sorted(discovered - pinned)
    for path in added:
        target = project_root / path
        if target.is_file():
            post_hashes[path] = sha256_file(target)
    return changed, removed, added, post_hashes


def command_end_write(args):
    release, release_sha = load_release(args.release, args.expected_release_sha256)
    validate_release(release)
    _require_release_identity(release, args.owner_task)
    project_root = Path(release["project_root"])
    authority = checked_authority_root(project_root)
    with AuthorityLock(authority) as closing_lock:
        state = read_authority_state(authority)
        if state is None:
            raise AdmissionError("NO_WRITE_LEASE", {})
        require_binding(state, release, release_sha)
        lease = state.get("write_lease")
        if not lease:
            raise AdmissionError("NO_WRITE_LEASE", {})
        if lease.get("owner_task") != args.owner_task:
            raise AdmissionError("WRITE_LEASE_OWNER_MISMATCH",
                                 {"lease_owner": lease.get("owner_task")})
        if lease.get("nonce") != args.nonce:
            raise AdmissionError("WRITE_LEASE_NONCE_MISMATCH", {})
        if int(lease.get("generation")) != int(args.generation):
            raise AdmissionError("WRITE_LEASE_GENERATION_MISMATCH",
                                 {"lease_generation": lease.get("generation")})
        if lease.get("release_sha256") != release_sha:
            raise AdmissionError("WRITE_LEASE_RELEASE_MISMATCH",
                                 {"lease_release": lease.get("release_sha256"),
                                  "given": release_sha})
        protected_problems = verify_protected(project_root, release)
        if protected_problems:
            state = dict(state)
            state["admission"] = "BLOCKED"
            state["blocked_reason"] = "PROTECTED_INPUT_VIOLATION"
            lease = dict(lease)
            lease["violation"] = protected_problems
            state["write_lease"] = lease
            try:
                commit_event(authority, state, "end-write-violation",
                             {"problems": protected_problems})
            except AdmissionError:
                pass
            raise AdmissionError("PROTECTED_INPUT_VIOLATION", {"problems": protected_problems})
        changed, removed, added, post_hashes = _diff_against_pin(project_root, release)
        state = dict(state)
        state["write_lease"] = None
        state["phase"] = "TERMINAL"
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "STALE_PIN_AFTER_AUTHORIZED_SOURCE_CHANGE"
        state["last_write_diff"] = {
            "changed": changed,
            "removed": removed,
            "added": added,
            "post_hashes": post_hashes,
        }
        state, _event_id, _sequence, observation = commit_event(authority, state, "end-write",
                                                  {"changed": changed, "removed": removed,
                                                   "added": added})
    observation = commit_observation(observation, closing_lock)
    require_cleared_barrier(observation)
    return {
        "command": "end-write",
        "commit_observation": observation,
        "closed": True,
        "changed": changed,
        "removed": removed,
        "added": added,
        "admission": "BLOCKED",
        "blocked_reason": "STALE_PIN_AFTER_AUTHORIZED_SOURCE_CHANGE",
        "note": "the tool never re-approves the modified source; only an explicit new release may rebind it",
    }


def command_request_cancel(args):
    release, release_sha = load_release(args.release, args.expected_release_sha256)
    validate_release(release)
    _require_release_identity(release, args.owner_task)
    project_root = Path(release["project_root"])
    authority = checked_authority_root(project_root)
    with AuthorityLock(authority) as cancel_lock:
        state = read_authority_state(authority)
        if state is None:
            raise AdmissionError("RUN_NOT_FOUND", {"run_id": args.run_id})
        require_binding(state, release, release_sha)
        slot = state.get("slot")
        if not slot or slot.get("run_id") != args.run_id:
            raise AdmissionError("RUN_NOT_FOUND", {"run_id": args.run_id})
        if slot.get("owner_task") != args.owner_task:
            raise AdmissionError("RUN_OWNER_MISMATCH", {"run_id": args.run_id})
        if slot.get("phase") == "UNKNOWN":
            # The end of this run is not decided: a cancel request cannot be
            # recorded as a late request of a terminal that does not exist.
            raise AdmissionError("UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                                 {"run_id": args.run_id, "slot_phase": slot.get("phase")})
        if slot.get("phase") == "TERMINAL":
            # A late request is a fact of its own.  It never rewrites the
            # terminal anchor and it never touches the in-flight cancel flag.
            anchor = slot.get("terminal") or {}
            requests = list(state.get("late_cancel_requests") or [])
            requests.append({
                "request_id": "late-cancel-" + secrets.token_hex(6),
                "owner_task": args.owner_task,
                "run_id": args.run_id,
                "terminal_event_id": anchor.get("event_id"),
                "terminal_sequence": anchor.get("sequence"),
                "requested_at": now_iso(),
                "event_id": None,
                "sequence": None,
            })
            state = dict(state)
            state["late_cancel_requests"] = requests
            state, _event_id, _sequence, observation = commit_event(
                authority, state, "request-cancel-already-terminal",
                {"run_id": args.run_id,
                 "terminal_event_id": anchor.get("event_id"),
                 "terminal_sequence": anchor.get("sequence"),
                 "request_id": requests[-1]["request_id"]})
            result = {
                "command": "request-cancel",
                "result": "ALREADY_TERMINAL",
                "cancel_requested": bool(state.get("cancel_requested")),
                "late_cancel": True,
                "run_id": args.run_id,
                "note": "a late request never retracts an observed terminal fact",
            }
        else:
            # The ordinary request is the other half of the choice: it never
            # runs beside a late request and never rewrites a terminal fact.
            state = dict(state)
            state["cancel_requested"] = True
            slot = dict(slot)
            slot["cancel_requested"] = True
            state["slot"] = slot
            state, _event_id, _sequence, observation = commit_event(
                authority, state, "request-cancel", {"run_id": args.run_id})
            result = {
                "command": "request-cancel",
                "result": "CANCEL_REQUESTED",
                "cancel_requested": True,
                "run_id": args.run_id,
                "note": "a recorded request only; no signal is sent and the slot is not released",
            }
    # Both branches are settled after the lock was released: the clearance of
    # the barrier is a fact of the release, not of the transaction.
    observation = commit_observation(observation, cancel_lock)
    require_cleared_barrier(observation)
    result["commit_observation"] = observation
    return result


def command_rebind(args):
    release, release_sha = load_release(args.release, args.expected_release_sha256)
    validate_release(release)
    _require_release_identity(release, args.owner_task)
    project_root = Path(release["project_root"])
    authority = checked_authority_root(project_root)
    with AuthorityLock(authority) as rebind_lock:
        presence = classify_authority(authority, rebind_lock)
        if presence == "unknown":
            raise AdmissionError("AUTHORITY_HISTORY_UNRESOLVED",
                                 {"authority": str(authority)})
        state = read_authority_state(authority)
        if state is None:
            state = initial_state()
        if state.get("pending_audit"):
            raise AdmissionError("PENDING_AUDIT_NOT_CLEARED",
                                 {"event_id": state.get("event_id")})
        blocked = publication_block(state)
        if blocked is not None:
            raise AdmissionError(blocked["reason"], blocked)
        if state.get("write_lease"):
            raise AdmissionError("WRITE_LEASE_OPEN_REBIND_REJECTED", {"lease": state["write_lease"]})
        if slot_is_unknown(state):
            raise AdmissionError("UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY", {"slot": state.get("slot")})
        if slot_is_active(state):
            raise AdmissionError("ACTIVE_RUN_BLOCKS_REBIND",
                                 {"slot_phase": state["slot"].get("phase")})
        bound = state.get("bound_release_sha256")
        if bound == release_sha:
            raise AdmissionError("REBIND_NOT_A_NEW_RELEASE", {"release_sha256": release_sha})
        if release["generation"] <= int(state.get("generation") or 0):
            raise AdmissionError("REBIND_GENERATION_NOT_NEWER",
                                 {"bound_generation": state.get("generation"),
                                  "given": release["generation"]})
        previous = {
            "release_sha256": bound,
            "release_id": state.get("release_id"),
            "blocked_reason": state.get("blocked_reason"),
            "generation": state.get("generation"),
        }
        problems = (verify_recorded_source(project_root, release)
                    + verify_source_scope(project_root, release)
                    + verify_protected(project_root, release)
                    + verify_recorder(project_root, release))
        state = dict(state)
        state["bound_release_sha256"] = release_sha
        state["bound_owner_task"] = release["owner_task"]
        state["release_id"] = release["release_id"]
        state["generation"] = release["generation"]
        state["rebind_history"] = (state.get("rebind_history") or [])[-9:] + [previous]
        if problems:
            state["admission"] = "BLOCKED"
            state["blocked_reason"] = "REBOUND_SOURCE_STILL_DRIFTED"
            state["rebind_problems"] = problems
        else:
            state["admission"] = "READY"
            state["blocked_reason"] = None
            state["rebind_problems"] = []
        state, _event_id, _sequence, observation = commit_event(
            authority, state, "rebind", {"new_release_sha256": release_sha, "problems": problems})
    observation = commit_observation(observation, rebind_lock)
    require_cleared_barrier(observation)
    return {
        "command": "rebind",
        "commit_observation": observation,
        "release_sha256": release_sha,
        "release_id": release["release_id"],
        "generation": release["generation"],
        "admission": state["admission"],
        "blocked_reason": state.get("blocked_reason"),
        "problems": problems,
        "authority": str(authority),
        "note": "old evidence is preserved; unknown resources are never cleared by a rebind",
    }


def _write_sidecar(artefact_root, release, release_sha, command_id, slot, allocation,
                   inner_exit, outer, digests, source_pre, source_post,
                   protected_pre, protected_post, resource_status, cleanup_source,
                   metadata_ok, metadata_problems, wrapper_epoch, recorder_epoch):
    """The run sidecar: real pre/post values, real piece digests, real wait."""
    created = ensure_artefact_directory(Path(artefact_root) / SIDECARS_DIRNAME)
    directory = Path(artefact_root) / SIDECARS_DIRNAME
    payload = {
        "format": SIDECAR_FORMAT,
        "evidence_layer": "BOOTSTRAP" if release.get("phase") == "BOOTSTRAP_CODE" else "TOOL_RUNTIME",
        "release_sha256": release_sha,
        "release_id": release.get("release_id"),
        "release_phase": release.get("phase"),
        "run_id": slot.get("run_id"),
        "command_id": command_id,
        "capture_basename": allocation.get("basename"),
        "capture_directory": slot.get("capture_directory"),
        "owner_task": slot.get("owner_task"),
        "generation": slot.get("generation"),
        "recorder_argv": slot.get("recorder_argv"),
        "inner_argv": slot.get("inner_argv"),
        "cwd": slot.get("cwd"),
        "capture_digests": digests,
        "inner_exit": inner_exit,
        "recorder_wait_returncode": outer,
        "source_pre": source_pre,
        "source_post": source_post,
        "protected_pre": protected_pre,
        "protected_post": protected_post,
        "resource_status": resource_status,
        "cleanup_source": cleanup_source,
        "wrapper_epoch": wrapper_epoch,
        "recorder_epoch": recorder_epoch,
        "metadata_ok": bool(metadata_ok),
        "metadata_problems": metadata_problems,
        "created_at": now_iso(),
    }
    path = directory / (str(slot.get("run_id")) + ".json")
    atomic_write_bytes(path, _encode_json(payload))
    sync_artefact_parents(created)
    return path


def _write_credential(artefact_root, release, release_sha, command_id, slot, command,
                       allocation, inner_exit, outer, problems, drift, live_members,
                       resource_status, cleanup_source, sidecar_path, source_pre,
                       source_post, protected_pre, protected_post, digests, log_text):
    """Bind an observed result to this exact run, capture, source set and cleanup.

    The case qualification comes from the authorised slot of this exact
    command, capture and run, and the specified assertion must actually appear
    in the recorded log.  Without that the credential states no case and signs
    no case_passed; the physical observation stays exactly as observed.
    """
    created = ensure_artefact_directory(Path(artefact_root) / CREDENTIALS_DIRNAME)
    directory = Path(artefact_root) / CREDENTIALS_DIRNAME
    run_id = slot.get("run_id")
    case_ids = list(allocation.get("case_ids") or [])
    qualified = qualify_slots(release, allocation, command_id)
    requirements = []
    for _case_id, qualified_slot in qualified:
        requirements.append(json.dumps(qualified_slot.get("expected_failure_requirement"),
                                       sort_keys=True))
    ambiguous = len(set(requirements)) > 1
    expected_failure = None
    assertion = None
    qualified_cases = []
    if qualified and not ambiguous:
        expected_failure = qualified[0][1].get("expected_failure_requirement")
        assertion = (expected_failure or {}).get("assertion")
        qualified_cases = [case_id for case_id, _slot in qualified]
    assertion_reached = bool(assertion and assertion in (log_text or ""))
    sidecar_sha = None
    if sidecar_path is not None and Path(sidecar_path).is_file():
        sidecar_sha = sha256_file(sidecar_path)
    cleanup_verified = bool(resource_status == "CLEAN" and not live_members)
    case_qualified = bool(qualified_cases and not ambiguous and cleanup_verified
                          and not problems and not drift
                          and (assertion is None or assertion_reached))
    credential = {
        "format": CREDENTIAL_FORMAT,
        "command_id": command_id,
        "capture_basename": allocation.get("basename"),
        "run_id": run_id,
        "release_sha256": release_sha,
        "owner_task": slot.get("owner_task"),
        "generation": slot.get("generation"),
        "phase": release.get("phase"),
        "case_ids": case_ids,
        "case_qualified": case_qualified,
        "qualified_cases": qualified_cases,
        "inner_exit": inner_exit,
        "expected_inner_exit": command.get("expected_inner_exit"),
        "recorder_wait_returncode": outer,
        "source": source_pre,
        "source_post": source_post,
        "protected": protected_pre,
        "protected_post": protected_post,
        "capture_digests": digests,
        "sidecar": str(sidecar_path) if sidecar_path else None,
        "sidecar_sha256": sidecar_sha,
        "assertion_reached": assertion_reached,
        "cleanup": {
            "required": bool((expected_failure or {}).get("cleanup_required")),
            "verified": cleanup_verified,
            "source": cleanup_source,
        },
        "resource_status": resource_status,
        "problems": problems,
        "source_drift": drift,
        "case_passed": case_qualified,
        "created_at": now_iso(),
    }
    if qualified_cases:
        credential["case_id"] = qualified_cases[0]
        credential["assertion"] = assertion
        credential["expected_failure_requirement"] = expected_failure
    path = directory / (str(run_id) + ".json")
    atomic_write_bytes(path, _encode_json(payload=credential))
    sync_artefact_parents(created)
    # The producer tells its caller two facts: whether the case was qualified
    # and whether a required assertion was not reached in the recorded log.  A
    # run whose required assertion was not reached may never be published.
    return path, case_qualified, bool(assertion and not assertion_reached)


def _write_receipt(artefact_root, run_id, command_id, capture_basename, event_id, sequence,
                   release_sha, digests, sidecar_path, sidecar_sha, credential_path,
                   credential_sha, inner_exit, outer, resource_status, recorder_epoch,
                   owner_task=None, generation=None, phase=None):
    """The per run terminal receipt, bound to the committed authority event."""
    created = ensure_artefact_directory(Path(artefact_root) / RECEIPTS_DIRNAME)
    directory = Path(artefact_root) / RECEIPTS_DIRNAME
    payload = {
        "format": RECEIPT_FORMAT,
        "run_id": run_id,
        "command_id": command_id,
        "capture_basename": capture_basename,
        "event_id": event_id,
        "sequence": sequence,
        "release_sha256": release_sha,
        "owner_task": owner_task,
        "generation": generation,
        "phase": phase,
        "capture_digests": digests,
        "sidecar": str(sidecar_path) if sidecar_path else None,
        "sidecar_sha256": sidecar_sha,
        "credential": str(credential_path) if credential_path else None,
        "credential_sha256": credential_sha,
        "inner_exit": inner_exit,
        "recorder_wait_returncode": outer,
        "resource_status": resource_status,
        "recorder_epoch": recorder_epoch,
        "created_at": now_iso(),
    }
    path = directory / (str(run_id) + ".json")
    # The bytes of this receipt are the bytes that the producer builds: the
    # digest of that preimage is the digest that the receipt carries, so a
    # receipt that changed behind the back of the owner is refused later.
    document = _encode_json(payload)
    preimage_sha = sha256_bytes(document)
    # The per-run receipt is created once and is never overwritten.  A receipt
    # that could not be written completely stays on disk and blocks: it is
    # never deleted and rewritten behind the back of the operator.
    try:
        handle = os.open(str(path), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        raise AdmissionError("RECEIPT_ALREADY_EXISTS", {"path": str(path)})
    except OSError as error:
        raise AdmissionError("RECEIPT_OPEN_FAILED",
                             {"path": str(path), "errno": error.errno})
    try:
        stream = os.fdopen(handle, "wb")
    except OSError as error:
        os.close(handle)
        raise AdmissionError("RECEIPT_WRITE_FAILED",
                             {"path": str(path), "errno": error.errno})
    try:
        with stream:
            stream.write(document)
            stream.flush()
            os.fsync(stream.fileno())
    except OSError as error:
        raise AdmissionError("RECEIPT_WRITE_FAILED",
                             {"path": str(path), "errno": error.errno})
    try:
        _fsync_dir(directory)
    except OSError as error:
        raise AdmissionError("RECEIPT_DIRECTORY_NOT_DURABLE",
                             {"path": str(directory), "errno": error.errno})
    sync_artefact_parents(created)
    return path, preimage_sha


def command_run(args):
    """One admitted command, one recorder, one owner, one real wait."""
    release, release_sha = load_release(args.release, args.expected_release_sha256)
    validate_release(release)
    _require_release_identity(release, args.owner_task)
    project_root = Path(release["project_root"])
    artefact_root = Path(release["state_root"])
    authority = checked_authority_root(project_root)
    command_id = args.command_id
    _require(command_id in release["commands"], "UNKNOWN_COMMAND_ID", {"command_id": command_id})
    command = release["commands"][command_id]
    # This entry executes the tool runtime phase and nothing else.  The
    # bootstrap phase is authorised to the original recorder and the fixed
    # observer, and the final phase is not an execution phase at all: a
    # release of another phase never authorises itself here.
    if release["phase"] != RUN_PHASE:
        raise AdmissionError("RUN_PHASE_NOT_AUTHORIZED",
                             {"phase": release["phase"], "authorized_phase": RUN_PHASE,
                              "command_id": command_id})
    if command.get("runtime_class") not in RUN_RUNTIME_CLASSES:
        raise AdmissionError("RUN_RUNTIME_CLASS_NOT_AUTHORIZED",
                             {"command_id": command_id,
                              "runtime_class": command.get("runtime_class"),
                              "authorized": sorted(RUN_RUNTIME_CLASSES)})
    allowed_phases = command.get("allowed_phases")
    if allowed_phases and release["phase"] not in allowed_phases:
        raise AdmissionError("COMMAND_PHASE_NOT_ALLOWED",
                             {"command_id": command_id, "phase": release["phase"],
                              "allowed_phases": allowed_phases})
    allocation = find_allocation(release, command_id, args.run_id)
    if allocation.get("phase") != release["phase"]:
        raise AdmissionError("ALLOCATION_PHASE_MISMATCH",
                             {"command_id": command_id, "run_id": args.run_id,
                              "allocation_phase": allocation.get("phase"),
                              "release_phase": release["phase"]})
    basename = allocation["basename"]
    recorder_dir = recorder_directory_for(release, allocation, project_root)

    # The wrapper epoch must be complete before anything is scheduled.
    wrapper_epoch, wrapper_missing = read_wrapper_epoch()
    if wrapper_missing:
        raise AdmissionError("WRAPPER_EPOCH_INCOMPLETE_NO_SPAWN",
                             {"missing": wrapper_missing})

    # The expensive hashing happens outside the lock; the sequence is checked
    # again inside the authority transaction.
    preflight_view, preflight_sequence = read_state_preflight(authority)
    source_problems = verify_recorded_source(project_root, release)
    scope_problems = verify_source_scope(project_root, release)
    protected_problems = verify_protected(project_root, release)
    recorder_problems = verify_recorder(project_root, release)
    if source_problems or scope_problems or protected_problems or recorder_problems:
        raise AdmissionError("PREFLIGHT_SOURCE_OR_PROTECTED_FAILURE", {
            "source": source_problems,
            "scope": scope_problems,
            "protected": protected_problems,
            "recorder": recorder_problems,
        })

    argv = list(command["argv"])
    cwd = command["cwd"]
    if not os.path.isabs(cwd):
        raise AdmissionError("COMMAND_CWD_NOT_ABSOLUTE", {"cwd": cwd})
    if Path(cwd).resolve() != project_root.resolve():
        raise AdmissionError("COMMAND_CWD_NOT_PROJECT_ROOT",
                             {"cwd": cwd, "project_root": str(project_root)})
    recorder_abs = (project_root / release["recorder"]["path"]).resolve()
    recorder_argv = [OUTER_INTERPRETER, "-I", "-S", "-B", str(recorder_abs), basename] + argv
    run_id = allocation["run_id"]

    # What every authority transaction proved, and how its barrier was cleared.
    commit_observations = []
    lock_clearances = []

    def record_commit(observation, lock):
        """Keep the observation of one transaction and the clearance of its lock."""
        item = commit_observation(observation, lock)
        commit_observations.append(item)
        lock_clearances.append(item.get("clearance", "UNKNOWN"))
        return item

    def record_failed_commit(observation):
        """Keep the normalised observation of a transaction that failed.

        The entry never leaves the list of the transactions of this run: a
        failure without an observation would hide the facts of its own
        failure from the caller.
        """
        commit_observations.append(observation)
        clearance = observation.get("clearance")
        if clearance is not None and clearance != "RELEASED":
            lock_clearances.append(clearance)
        return observation

    # The chain of the authority is proved by the lock of the authority,
    # which is the one gate every write entry of it passes through: a
    # directory that an earlier call left behind is not proof that its parent
    # was ever synced, and it is proved again there before anything is
    # reserved.
    # The final validation and the unique STARTING reservation happen together
    # in the one authority transaction.
    reservation_proof = new_commit_proof()
    with AuthorityLock(authority) as reservation_lock:
        presence = classify_authority(authority, reservation_lock)
        if presence == "unknown":
            raise AdmissionError("AUTHORITY_HISTORY_UNRESOLVED",
                                 {"authority": str(authority)})
        state = read_authority_state(authority)
        authority_absent = presence == "absent"
        if authority_absent:
            # No authority state exists at all: this is the only moment at
            # which this ticket may bind itself for the first time.  The
            # adoption happens in the very same transaction that commits the
            # STARTING reservation below.
            state = initial_state()
        else:
            # An existing authority is never a fresh project.  A foreign
            # binding is refused at once; a null binding is refused after the
            # specific integrity checks below, so that an unfinished or
            # blocked authority is still reported for what it is.
            if state.get("bound_release_sha256") is not None:
                require_binding(state, release, release_sha)
        if state.get("pending_audit"):
            raise AdmissionError("PENDING_AUDIT_NOT_CLEARED",
                                 {"event_id": state.get("event_id")})
        blocked_publication = publication_block(state)
        if blocked_publication is not None:
            raise AdmissionError(blocked_publication["reason"], blocked_publication)
        if slot_is_unknown(state):
            raise AdmissionError("UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY", {"slot": state.get("slot")})
        if slot_is_active(state):
            raise AdmissionError("RUN_SLOT_BUSY",
                                 {"slot_phase": state["slot"].get("phase"),
                                  "run_id": state["slot"].get("run_id")})
        if state.get("write_lease"):
            raise AdmissionError("WRITE_LEASE_HOLDS_NO_RUN", {"lease": state["write_lease"]})
        if state.get("admission") == "BLOCKED":
            raise AdmissionError("ADMISSION_BLOCKED", {"reason": state.get("blocked_reason")})
        current_sequence = state.get("sequence")
        if preflight_view == "absent":
            # The authority was absent during the preflight: an authority that
            # exists now is a competing client, never a fresh project.
            if not authority_absent:
                raise AdmissionError("STATE_CHANGED_DURING_PREFLIGHT",
                                     {"preflight": "absent", "current": "present"})
        elif preflight_view == "present":
            if authority_absent or current_sequence != preflight_sequence:
                raise AdmissionError("STATE_CHANGED_DURING_PREFLIGHT",
                                     {"preflight_sequence": preflight_sequence,
                                      "current_sequence": current_sequence})
        else:
            raise AdmissionError("STATE_CHANGED_DURING_PREFLIGHT",
                                 {"preflight": "unknown"})
        if not authority_absent and state.get("bound_release_sha256") is None:
            # An existing authority without a binding is never adopted.
            raise AdmissionError("RELEASE_NOT_BOUND_TO_AUTHORITY",
                                 {"bound": None, "given": release_sha})
        # The capture occupancy is checked again inside the transaction.
        assert_capture_absent(recorder_dir, basename)
        slot = {
            "run_id": run_id,
            "command_id": command_id,
            "capture_basename": basename,
            "capture_directory": str(recorder_dir),
            "recorder_argv": recorder_argv,
            "inner_argv": argv,
            "cwd": cwd,
            "owner_task": args.owner_task,
            "generation": release["generation"],
            "release_sha256": release_sha,
            "expected_inner_exit": command["expected_inner_exit"],
            "phase": "STARTING",
            "started_at": now_iso(),
            "cancel_requested": False,
            "wrapper_epoch": wrapper_epoch,
            "recorder_pid": None,
            "recorder_start_ticks": None,
            "recorder_ppid": None,
            "recorder_pgid": None,
            "recorder_sid": None,
            "recorder_epoch_verified": False,
            "boot_id": wrapper_epoch.get("boot_id"),
            "identity_error": None,
            "recorder_wait_returncode": None,
            "inner_exit": None,
            "resource_status": "UNKNOWN",
            "metadata_ok": None,
            "terminal_at": None,
            "publication": "NONE",
            "publication_error": None,
            "terminal": None,
        }
        state = dict(state)
        state["bound_release_sha256"] = release_sha
        state["bound_owner_task"] = release["owner_task"]
        state["generation"] = release["generation"]
        state["slot"] = slot
        state["phase"] = "STARTING"
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "RUN_IN_FLIGHT"
        state["cancel_requested"] = False
        state, _event_id, _sequence, observation = commit_event(
            authority, state, "run-starting",
            {"run_id": run_id, "command_id": command_id, "basename": basename},
            proof=reservation_proof)
    reservation_observation = record_commit(observation, reservation_lock)
    # The real clearance of the reservation decides whether a recorder may be
    # started at all: a barrier that is still held or that cannot be observed
    # is not a released reservation, and the reservation is preserved.
    require_cleared_barrier(reservation_observation)

    # The lock is released here: the wait below never holds it.
    source_pre = [dict(row) for row in release["recorded_source"]]
    protected_pre = [dict(row) for row in release.get("protected_inputs", [])]
    owned = None
    outer = None
    startup_error = None
    close_error = None
    log_path = Path(artefact_root) / LOGS_DIRNAME / (run_id + ".recorder.log")
    try:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        log_handle = open(log_path, "wb")
        try:
            try:
                child = subprocess.Popen(
                    recorder_argv,
                    cwd=cwd,
                    stdout=log_handle,
                    stderr=subprocess.STDOUT,
                    stdin=subprocess.DEVNULL,
                    start_new_session=True,
                )
            except OSError as error:
                # The child was never created: this is the only NO CHILD case.
                startup_error = AdmissionError("POPEN_FAILED_NO_CHILD", {"errno": error.errno})
                child = None
            if child is not None:
                owned = OwnedChild(child)
        finally:
            try:
                log_handle.close()
            except Exception as error:
                # The close of the parent log is a real fact.  It never skips
                # the wait of a child that was already returned, and it is
                # never hidden: the run cannot be published with it.
                close_error = {
                    "phase": "parent_log_close",
                    "type": type(error).__name__,
                    "reason": getattr(error, "reason", "LOG_CLOSE_FAILED"),
                    "detail": getattr(error, "detail", str(error)),
                }
                if owned is None:
                    if startup_error is None:
                        startup_error = AdmissionError("LOG_CLOSE_FAILED_NO_CHILD", close_error)
                    else:
                        # The failure of the start is the primary one: the
                        # failure of the close of the log is kept beside it
                        # and never replaces it.
                        detail = (dict(startup_error.detail)
                                  if isinstance(startup_error.detail, dict) else {})
                        detail["log_close_error"] = close_error
                        startup_error = AdmissionError(startup_error.reason, detail)
    except OSError as error:
        startup_error = AdmissionError("LOG_OPEN_FAILED_NO_CHILD", {"errno": error.errno})

    if owned is None:
        no_child_lock = None
        no_child_error = None
        no_child_ordinary_error = None
        no_child_proof = new_commit_proof()
        observation = None
        try:
            try:
                with AuthorityLock(authority) as no_child_lock:
                    state = read_authority_state(authority) or initial_state()
                    slot = dict(state.get("slot") or {})
                    slot["phase"] = "TERMINAL"
                    slot["terminal_at"] = now_iso()
                    slot["resource_status"] = "NO_CHILD"
                    slot["metadata_ok"] = False
                    slot["startup_error"] = (startup_error.reason
                                             if startup_error else "UNKNOWN")
                    state["slot"] = slot
                    state["phase"] = "TERMINAL"
                    state["admission"] = "BLOCKED"
                    state["blocked_reason"] = "POPEN_FAILED_NO_CHILD"
                    try:
                        state, _event_id, _sequence, observation = commit_event(
                            authority, state, "run-no-child", {"run_id": run_id},
                            proof=no_child_proof)
                    except AdmissionError as error:
                        # The startup error stays the reason of this run and
                        # the observation of the commit that failed is kept
                        # beside it: a run that never had a child still has a
                        # transaction whose facts are not lost.
                        no_child_error = error
            except Exception as error:
                # An ordinary failure of this branch keeps the original
                # startup failure, the proof of the commit and the clearance
                # of the barrier side by side.  The startup error is never
                # replaced by the ordinary failure and the ordinary failure
                # is never written as a success.  A BaseException is not an
                # ordinary failure and is never swallowed here.
                no_child_ordinary_error = ordinary_failure("run-no-child", error)
        finally:
            # The observation is taken after the barrier was cleared.  A
            # failure of the observation is kept beside the real startup
            # error and never replaces it.
            try:
                record_commit(observation, no_child_lock)
            except Exception as error:
                no_child_observation_error = ordinary_failure("run-no-child-observation", error)
                if startup_error is None:
                    startup_error = AdmissionError("POPEN_FAILED_NO_CHILD", {})
                detail = dict(startup_error.detail) if isinstance(startup_error.detail, dict) else {}
                detail["observation_error"] = no_child_observation_error
                startup_error = AdmissionError(startup_error.reason, detail)
        # The proof of the no-child transaction has one output path.  The
        # commit that really completed is disclosed with its event, its
        # sequence and the clearance of its barrier, whether or not the
        # observation after it failed.  A failure of that observation is
        # reported beside the proof and never in place of it.
        if no_child_error is not None:
            # The commit that failed keeps its observation beside the real
            # startup error: the durability of a transaction that never
            # completed is unknown and it is never written as proven.
            no_child_observation = failed_transaction_observation(
                "run-no-child", "no-child-commit", authority, no_child_lock,
                no_child_error, run_id, proof=no_child_proof)
        elif no_child_ordinary_error is not None:
            # The ordinary failure keeps the startup error, the proof of the
            # commit that may really have completed and the clearance of the
            # barrier side by side: none of them replaces another one.
            no_child_observation = failed_transaction_observation(
                "run-no-child", "no-child-outcome", authority, no_child_lock,
                no_child_ordinary_error, run_id, proof=no_child_proof)
        else:
            # The transaction really committed and only the observation after
            # it failed: the proof of the commit and the clearance of the
            # barrier are still disclosed.
            no_child_observation = failed_transaction_observation(
                "run-no-child", "no-child-commit", authority, no_child_lock,
                startup_error or AdmissionError("POPEN_FAILED_NO_CHILD", {}),
                run_id, proof=no_child_proof)
        if startup_error is None:
            startup_error = AdmissionError("POPEN_FAILED_NO_CHILD", {})
        detail = dict(startup_error.detail) if isinstance(startup_error.detail, dict) else {}
        if no_child_ordinary_error is not None:
            detail["ordinary_error"] = no_child_ordinary_error
        detail["commit_observation"] = no_child_observation
        startup_error = AdmissionError(startup_error.reason, detail)
        raise startup_error or AdmissionError("POPEN_FAILED_NO_CHILD", {})

    # From here on the returned child belongs to this owner, forever.
    recorder_epoch = {"pid": owned.child.pid, "identity_verified": False, "missing": []}
    identity_error = None
    persist_error = {"persisted": False, "reason": "RUNNING_NOT_PERSISTED", "detail": {}}
    outer = None
    # The observation of this transaction and the lock it used exist before
    # anything that can throw: the finally below always has them.
    running_lock = None
    observation = None
    observation_error = None
    wait_error = None
    running_proof = new_commit_proof()
    try:
        try:
            recorder_epoch, verified, identity_problems = read_recorder_epoch(
                owned.child.pid, wrapper_epoch)
        except OSError as error:
            # The identity of the recorder could not be read: the pid, the
            # phase, the type and the errno of that failure are kept.  The
            # owner still waits for its child exactly once and the run is not
            # published.
            verified = False
            failed_epoch = getattr(error, "epoch", None)
            recorder_epoch = dict(failed_epoch) if isinstance(failed_epoch, dict) else {
                "pid": owned.child.pid}
            # The original failure keeps its own facts: the type of the read
            # that failed is the type of the failure and not the type of the
            # carrier that carried it.  Both are named, so that neither of the
            # two is lost, and the text of the failure is not disclosed.
            carried = recorder_epoch.get("identity_error")
            carried = carried if isinstance(carried, dict) else {}
            original_type = (carried.get("detail")
                             or getattr(error, "type_name", None)
                             or type(error).__name__)
            original_phase = (getattr(error, "phase", None)
                              or carried.get("phase")
                              or "recorder-epoch-read")
            original_errno = getattr(error, "errno", None)
            if original_errno is None:
                original_errno = carried.get("errno")
            identity_error = {
                "phase": original_phase,
                "detail": original_type,
                "carrier_type": type(error).__name__,
                "errno": original_errno,
                "pid": owned.child.pid,
            }
            recorder_epoch["identity_verified"] = False
            recorder_epoch["missing"] = list(getattr(error, "missing",
                                                     recorder_epoch.get("missing",
                                                                        ["identity"])))
            recorder_epoch["identity_error"] = identity_error
            identity_problems = [dict(identity_error, problem="identity_read_failed")]
        except Exception as error:
            # An ordinary error after the child was returned is a fact of the
            # identity, never the end of the run: the phase, the type and the
            # reason are kept and the owner still waits for its child.
            failure = ordinary_failure("recorder-epoch-read", error)
            verified = False
            # The same shape as the failure that was carried: the type of the
            # original failure is named and the text of it stays in its own
            # field.
            identity_error = {
                "phase": failure["phase"],
                "type": failure["type"],
                "detail": failure["type"],
                "carrier_type": type(error).__name__,
                "reason": failure["reason"],
                "errno": getattr(error, "errno", None),
                "pid": owned.child.pid,
                "message": failure["message"],
            }
            identity_problems = [dict(identity_error, problem="identity_read_failed")]
            recorder_epoch = {"pid": owned.child.pid, "identity_verified": False,
                              "missing": ["identity"],
                              "identity_error": identity_error}
        try:
            with AuthorityLock(authority) as running_lock:
                state = read_authority_state(authority) or initial_state()
                slot = dict(state.get("slot") or {})
                slot["phase"] = "RUNNING"
                slot["recorder_pid"] = owned.child.pid
                slot["recorder_epoch_verified"] = bool(verified)
                slot["recorder_epoch"] = recorder_epoch
                slot["identity_error"] = identity_error
                if recorder_epoch.get("start_ticks") is not None:
                    slot["recorder_start_ticks"] = recorder_epoch.get("start_ticks")
                    slot["recorder_ppid"] = recorder_epoch.get("ppid")
                    slot["recorder_pgid"] = recorder_epoch.get("group")
                    slot["recorder_sid"] = recorder_epoch.get("session")
                slot["boot_id"] = recorder_epoch.get("boot_id") or wrapper_epoch.get("boot_id")
                state["slot"] = slot
                state["phase"] = "RUNNING"
                state["admission"] = "BLOCKED"
                state["blocked_reason"] = "RUN_IN_FLIGHT"
                state, _event_id, _sequence, observation = commit_event(
                    authority, state, "run-running",
                    {"run_id": run_id, "recorder_pid": owned.child.pid,
                     "identity_verified": bool(verified)}, proof=running_proof)
                persist_error = {"persisted": True}
        except AdmissionError as error:
            persist_error = {"persisted": False, "reason": error.reason, "detail": error.detail}
        except OSError as error:
            persist_error = {"persisted": False, "reason": "RAW_" + type(error).__name__,
                             "detail": {"message": str(error)}}
        except Exception as error:
            # An ordinary error in the running transaction keeps its phase, its
            # type and its reason: the running fact is not persisted and the
            # run can never be published.
            failure = ordinary_failure("run-running", error)
            persist_error = {"persisted": False, "reason": failure["reason"],
                             "detail": failure}
    finally:
        # The same owner waits for this child exactly once, whatever happened:
        # the wait comes first, so that a failure of the observation can never
        # take the responsibility away from the owner.
        try:
            outer = owned.wait()
        except Exception as error:
            # A failure of the wait itself is a fact about the child: the exit
            # it would have produced is unknown and the run keeps the context
            # it already has.
            wait_error = dict(
                ordinary_failure("child-wait", error),
                context={"recorder_epoch_verified": bool(recorder_epoch.get("identity_verified")),
                         "identity_persist": persist_error})
            outer = None
        finally:
            # The observation is taken after the barrier was cleared.  A
            # failure of the observation never overwrites the outer exit that
            # was really observed and never escapes as an unstructured error:
            # the clearance stays what it is, the failure is kept, and the run
            # is refused.
            try:
                running_observation = record_commit(observation, running_lock)
            except Exception as error:
                observation_error = ordinary_failure("run-running-observation", error)
                clearance = getattr(running_lock, "clearance", "UNKNOWN")
                # The facts of the commit that really happened are kept: the
                # failure of the observation never overwrites them.
                kept = dict(observation) if isinstance(observation, dict) else {}
                commit = kept.get("commit")
                kept["commit"] = dict(commit) if isinstance(commit, dict) \
                    else {"outcome": "UNKNOWN"}
                kept["cleanup"] = "COMPLETE" if clearance == "RELEASED" else "BLOCKED"
                kept["clearance"] = clearance
                kept["observation_error"] = observation_error
                running_observation = kept
                commit_observations.append(running_observation)
            if (persist_error.get("persisted") is True
                    and running_observation.get("clearance") != "RELEASED"):
                # The running fact was committed, but its barrier was not
                # cleared or could not be observed: the running state is not
                # persisted in the sense of this contract and the run can
                # never be published.
                clearance = running_observation.get("clearance")
                persist_error = {
                    "persisted": False,
                    "reason": ("RUNNING_CLEANUP_BLOCKED" if clearance == "HELD"
                               else "RUNNING_CLEARANCE_UNKNOWN"),
                    "detail": {"clearance": clearance,
                               "release_phase": running_observation.get("release_phase"),
                               "unlink_errno": running_observation.get("unlink_errno"),
                               "observation_error": running_observation.get("observation_error")},
                }

    try:
        metadata_ok, metadata_problems, metadata_details = evaluate_capture(
            recorder_dir, basename, release, command, command["expected_inner_exit"])
    except (AdmissionError, OSError, ValueError) as error:
        # A broken original is a fact about the metadata, not the end of the
        # run: the owner already waited, the terminal is still committed and
        # the admission is still refused.
        metadata_ok = False
        metadata_problems = [{"problem": "capture_not_evaluable",
                              "type": type(error).__name__,
                              "reason": getattr(error, "reason", "CAPTURE_NOT_EVALUABLE"),
                              "detail": getattr(error, "detail", str(error))}]
        metadata_details = {"inner_exit": None, "log_text": "", "log_sha256": None}
    except Exception as error:
        # An ordinary failure of the evaluation is the same kind of fact: the
        # qualification is not assumed any more and the run is refused.
        metadata_ok = False
        metadata_problems = [dict(ordinary_failure("capture-evaluation", error),
                                   problem="capture_not_evaluable")]
        metadata_details = {"inner_exit": None, "log_text": "", "log_sha256": None}
    if outer is None or outer < 0:
        metadata_ok = False
        if wait_error is not None:
            # The wait itself failed: the exit of the child was never
            # observed.  That is not a signal and it is not a zero exit.
            metadata_problems = metadata_problems + [{"problem": "recorder_exit_never_observed",
                                                      "detail": wait_error}]
        else:
            metadata_problems = metadata_problems + [{"problem": "recorder_terminated_by_signal",
                                                      "outer": outer}]
    else:
        inner = metadata_details.get("inner_exit")
        if inner is not None and outer != expected_outer_for_inner(inner):
            metadata_ok = False
            metadata_problems = metadata_problems + [{
                "problem": "recorder_outer_encoding_mismatch",
                "outer": outer,
                "inner": inner,
                "expected_outer": expected_outer_for_inner(inner),
            }]

    if close_error is not None:
        # A parent log that could not be closed keeps its real fact.  It makes
        # the metadata invalid; it never fabricates an unsettled resource and
        # it never washes the epoch into a clean state.
        metadata_ok = False
        metadata_problems = metadata_problems + [{"problem": "parent_log_close_failed",
                                                  "detail": close_error}]

    observation_context = {
        "recorder_wait_returncode": outer,
        "recorder_epoch_verified": bool(recorder_epoch.get("identity_verified")),
        "identity_persist": persist_error,
        "wait_error": wait_error,
    }
    post_source = []
    post_scope = []
    post_protected = []
    post_observation_error = None
    try:
        post_source = verify_recorded_source(project_root, release)
        post_scope = verify_source_scope(project_root, release)
        post_protected = verify_protected(project_root, release)
    except Exception as error:
        # The inputs cannot be read again: the fact stays unknown and the run
        # keeps the outer exit, the identity and the commits it already has.
        post_observation_error = dict(
            ordinary_failure("post-source-observation", error),
            context=observation_context)
    drift = []
    for problem in post_source:
        drift.append({"kind": "recorded_source", "detail": problem})
    for problem in post_scope:
        drift.append({"kind": "source_scope", "detail": problem})
    for problem in post_protected:
        drift.append({"kind": "protected", "detail": problem})
    if drift:
        metadata_ok = False
        metadata_problems = metadata_problems + [{"problem": "source_drift_during_run",
                                                  "drift": drift}]
    if post_observation_error is not None:
        metadata_ok = False
        metadata_problems = metadata_problems + [dict(post_observation_error,
                                                     problem="post_source_not_evaluable")]

    resource_status = "UNKNOWN"
    live_members = []
    vanished_entries = 0
    undeterminable_entries = 0
    observed_pgid = recorder_epoch.get("group") or owned.child.pid
    if not recorder_epoch.get("identity_verified"):
        # An unverified epoch never yields a clean resource state.
        resource_status = "UNKNOWN"
        metadata_problems = metadata_problems + [{
            "problem": "recorder_epoch_not_verified",
            "detail": recorder_epoch.get("missing") or recorder_epoch.get("identity_error"),
        }]
    else:
        try:
            live_members, vanished_entries, undeterminable_entries = scan_group_members(
                observed_pgid, exclude_pids=(os.getpid(),))
            if live_members:
                resource_status = "DIRTY"
            elif undeterminable_entries:
                resource_status = "UNKNOWN"
            else:
                resource_status = "CLEAN"
        except OSError as error:
            # A real I/O failure of the scan is a fact of its own: the stage,
            # the type, the reason and the errno are kept and not only the
            # fact that the resource is unknown.
            resource_status = "UNKNOWN"
            failure = ordinary_failure("resource-group-scan", error)
            failure["errno"] = getattr(error, "errno", None)
            metadata_problems = metadata_problems + [dict(
                failure, problem="resource_group_scan_failed", context=observation_context)]
        except Exception as error:
            # An ordinary failure of the scan leaves the resource unknown; the
            # run keeps the context it already has.
            resource_status = "UNKNOWN"
            metadata_problems = metadata_problems + [dict(
                ordinary_failure("resource-group-scan", error),
                problem="resource_group_scan_failed", context=observation_context)]
    if wait_error is not None:
        # The child was never observed to end: the resource of this run is
        # unknown and it is never signed clean.  The failure of the wait is
        # already in the metadata problems with its own phase.
        resource_status = "UNKNOWN"
        metadata_ok = False
    if resource_status != "CLEAN":
        metadata_ok = False
        metadata_problems = metadata_problems + [{"problem": "resource_group_not_clean",
                                                  "resource_status": resource_status,
                                                  "live_group_members": live_members}]
    if not persist_error.get("persisted"):
        # A persist failure is never covered up by a later clean group
        # observation: the successor has no reliable epoch of the child.
        resource_status = "UNKNOWN"
        metadata_ok = False
        metadata_problems = metadata_problems + [{"problem": "recorder_epoch_not_persisted",
                                                  "detail": persist_error}]

    post_row_problems = []
    try:
        source_post, source_post_problems = digest_rows(project_root, release,
                                                         "recorded_source")
        protected_post, protected_post_problems = digest_rows(project_root, release,
                                                               "protected_inputs")
        post_row_problems = source_post_problems + protected_post_problems
        digests = capture_digests(recorder_dir, basename,
                                   known=metadata_details.get("capture_digests"))
    except Exception as error:
        # The digests of the originals cannot be read: the evidence is not
        # bound and the run keeps the context it already has.
        source_post = []
        protected_post = []
        digests = {}
        metadata_ok = False
        metadata_problems = metadata_problems + [dict(
            ordinary_failure("capture-digest", error),
            problem="capture_digests_not_evaluable", context=observation_context)]
    if post_row_problems:
        # A file of the inventory that could not be read is a refusal of its
        # own: the facts that follow the run are not the facts of the release.
        metadata_ok = False
        metadata_problems = metadata_problems + [{"problem": "post_inventory_not_read",
                                                  "problems": post_row_problems}]
    # The facts that follow the run are verified against the pins that the
    # release approved: a file that was read again after the drift check must
    # still carry the digest that the release approved.
    post_pin_problems = verify_observed_rows(source_post, release.get("recorded_source"))
    post_pin_problems += verify_observed_rows(protected_post,
                                               release.get("protected_inputs"))
    if post_pin_problems:
        metadata_ok = False
        metadata_problems = metadata_problems + [{"problem": "post_digest_differs_from_release",
                                                  "problems": post_pin_problems}]
    cleanup_source = {
        "kind": "owned_group_scan",
        "pgid": observed_pgid,
        "boot_id": wrapper_epoch.get("boot_id"),
        "observed_members": live_members,
        "vanished_entries": vanished_entries,
        "undeterminable_entries": undeterminable_entries,
        "resource_status": resource_status,
        "waited_returncode": outer,
        "identity_verified": bool(recorder_epoch.get("identity_verified")),
        "scanned_at": now_iso(),
    }

    sidecar_path = None
    sidecar_error = None
    try:
        sidecar_path = _write_sidecar(
            artefact_root, release, release_sha, command_id, slot, allocation,
            metadata_details.get("inner_exit"), outer, digests, source_pre, source_post,
            protected_pre, protected_post, resource_status, cleanup_source,
            metadata_ok, metadata_problems, wrapper_epoch, recorder_epoch)
    except (AdmissionError, OSError) as error:
        sidecar_error = {"reason": getattr(error, "reason", type(error).__name__),
                         "detail": getattr(error, "detail", str(error))}
    except Exception as error:
        # An ordinary failure of the sidecar is a fact about the evidence: the
        # qualification is not assumed any more and the run is refused.
        sidecar_error = dict(ordinary_failure("sidecar-write", error), detail=str(error))

    credential_path = None
    credential_error = None
    credential_qualified = False
    assertion_missing = False
    try:
        credential_path, credential_qualified, assertion_missing = _write_credential(
            artefact_root, release, release_sha, command_id, slot, command, allocation,
            metadata_details.get("inner_exit"), outer, metadata_problems, drift, live_members,
            resource_status, cleanup_source, sidecar_path, source_pre, source_post,
            protected_pre, protected_post, digests, metadata_details.get("log_text", ""))
    except (AdmissionError, OSError) as error:
        credential_error = {"reason": getattr(error, "reason", type(error).__name__),
                             "detail": getattr(error, "detail", str(error))}
    except Exception as error:
        # An ordinary failure of the credential is the same kind of fact.
        credential_error = dict(ordinary_failure("credential-write", error), detail=str(error))

    # A run that carries a specified failure qualification is published only
    # when the credential really qualified it.  The qualification is decided
    # before the publication, not by the boolean of the last return.
    specified_failure = any(
        qualified_slot.get("expected_failure_requirement") is not None
        for _case_id, qualified_slot in qualify_slots(release, allocation, command_id))

    terminal_error = None
    terminal_lock = None
    event_id = None
    sequence = None
    target_admission = "BLOCKED"
    target_blocked_reason = None
    # The proof of this transaction exists before it can fail: it is what
    # survives an error that happens after the commit.
    terminal_proof = new_commit_proof()
    # The promise of the artefacts of this run is made by its terminal; the
    # receipt and the publication work with that promise and never redefine
    # it.
    promised_artefacts = {}
    promised_sidecar_sha = None
    promised_credential_sha = None
    try:
        with AuthorityLock(authority) as terminal_lock:
            state = read_authority_state(authority) or initial_state()
            slot = dict(state.get("slot") or {})
            slot["phase"] = "TERMINAL" if resource_status == "CLEAN" else "UNKNOWN"
            slot["terminal_at"] = now_iso()
            slot["recorder_wait_returncode"] = outer
            slot["inner_exit"] = metadata_details.get("inner_exit")
            slot["resource_status"] = resource_status
            slot["live_group_members"] = live_members
            slot["vanished_proc_entries"] = vanished_entries
            slot["undeterminable_proc_entries"] = undeterminable_entries
            slot["metadata_ok"] = bool(metadata_ok)
            slot["metadata_problems"] = metadata_problems
            slot["source_drift"] = drift
            slot["capture_digests"] = digests
            slot["source_post"] = source_post
            slot["protected_post"] = protected_post
            slot["sidecar_path"] = str(sidecar_path) if sidecar_path else None
            slot["credential_path"] = str(credential_path) if credential_path else None
            slot["cancel_requested"] = bool(state.get("cancel_requested"))
            slot["case_ids"] = allocation.get("case_ids", [])
            slot["identity_persist"] = persist_error
            state["slot"] = slot
            history = list(state.get("history") or [])
            history.append({
                "run_id": slot.get("run_id"),
                "command_id": slot.get("command_id"),
                "capture_basename": slot.get("capture_basename"),
                "inner_exit": slot.get("inner_exit"),
                "recorder_wait_returncode": outer,
                "resource_status": resource_status,
                "metadata_ok": bool(metadata_ok),
                "cancel_requested": slot.get("cancel_requested"),
                "terminal_at": slot.get("terminal_at"),
            })
            state["history"] = history[-HISTORY_LIMIT:]
            state["phase"] = slot["phase"]
            if resource_status != "CLEAN":
                target_admission = "BLOCKED"
                target_blocked_reason = "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY"
            elif not metadata_ok:
                target_admission = "BLOCKED"
                target_blocked_reason = "TERMINAL_WITH_INVALID_METADATA"
            elif sidecar_path is None or credential_error is not None:
                target_admission = "BLOCKED"
                target_blocked_reason = "EVIDENCE_ARTEFACT_NOT_PERSISTED"
            elif assertion_missing:
                # The credential is the qualification of the run: a run whose
                # required assertion was not reached in the recorded log is
                # never published, not even though its exit code was the
                # expected one.
                target_admission = "BLOCKED"
                target_blocked_reason = "CASE_QUALIFICATION_NOT_PROVEN"
            elif specified_failure and not credential_qualified:
                # Every specified failure qualification of this run has to be
                # satisfied: an unqualified credential never publishes a
                # receipt and never produces a run-admitted event.
                target_admission = "BLOCKED"
                target_blocked_reason = "CASE_QUALIFICATION_NOT_PROVEN"
            elif observation_error is not None:
                # The observation of the running transaction failed.  The run
                # did not qualify, whatever the clearance of that transaction
                # was: the qualification is decided before the publication,
                # not by the boolean of the last return.
                target_admission = "BLOCKED"
                target_blocked_reason = "RUNNING_OBSERVATION_FAILED"
            elif getattr(terminal_lock, "barrier_cleanup", "COMPLETE") != "COMPLETE":
                # The barrier of this terminal could not be closed cleanly:
                # the cleanup of the transaction is blocked.
                target_admission = "BLOCKED"
                target_blocked_reason = "TERMINAL_BARRIER_CLEANUP_BLOCKED"
            elif recorder_epoch.get("identity_verified") is not True:
                target_admission = "BLOCKED"
                target_blocked_reason = "RECORDER_EPOCH_NOT_VERIFIED"
            elif persist_error.get("persisted") is not True:
                target_admission = "BLOCKED"
                target_blocked_reason = "RUNNING_NOT_PERSISTED"
            elif close_error is not None:
                target_admission = "BLOCKED"
                target_blocked_reason = "PARENT_LOG_CLOSE_FAILED"
            else:
                target_admission = "READY"
                target_blocked_reason = None
            # A terminal may only start a publication when the run really
            # qualifies.  A terminal that does not qualify stays a plain fact
            # with publication NONE and no anchor to publish.
            qualifies = target_admission == "READY"
            slot["publication"] = "PENDING" if qualifies else "NONE"
            slot["publication_error"] = None if qualifies else {"reason": target_blocked_reason}
            state["slot"] = slot
            # The artefacts of this run are promised once, here, and every
            # later boundary of the run works with that promise: the digests
            # of the original pieces, of the sidecar and of the credential
            # are the facts of this run and they are never redefined by a
            # later read of a path.
            promised_sidecar_sha = sha256_file(sidecar_path) if sidecar_path else None
            promised_credential_sha = (sha256_file(credential_path)
                                       if credential_path else None)
            promised_artefacts = promised_artefact_facts(
                recorder_dir, basename, digests, sidecar_path, promised_sidecar_sha,
                credential_path, promised_credential_sha)
            # The terminal facts are committed first and always blocked: the
            # receipt that has to bind this very event does not exist yet, so
            # the admission is published by a later transaction.
            state["admission"] = "BLOCKED"
            state["blocked_reason"] = (target_blocked_reason
                                       if target_admission != "READY"
                                       else "RECEIPT_PENDING")
            state, event_id, sequence, observation = commit_event(
                authority, state, "run-terminal",
                {"run_id": slot.get("run_id"), "command_id": slot.get("command_id"),
                 "capture_basename": slot.get("capture_basename"),
                 "release_sha256": release_sha, "owner_task": release["owner_task"],
                 "generation": release["generation"], "phase": release["phase"],
                 "inner_exit": slot.get("inner_exit"),
                 "outer": outer, "metadata_ok": bool(metadata_ok),
                 "resource_status": resource_status,
                 "capture_digests": digests,
                 "sidecar": str(sidecar_path) if sidecar_path else None,
                 "sidecar_sha256": promised_sidecar_sha,
                 "credential": str(credential_path) if credential_path else None,
                 "credential_sha256": promised_credential_sha},
                proof=terminal_proof)
        terminal_observation = record_commit(observation, terminal_lock)
        # The terminal barrier decides whether the receipt may be written at
        # all: a terminal whose barrier was not cleared has no released
        # handback and never receives a receipt.
        require_cleared_barrier(terminal_observation)
    except AdmissionError as error:
        terminal_error = {"reason": error.reason, "detail": error.detail,
                          "clearance": getattr(terminal_lock, "clearance", "UNKNOWN")}
        record_failed_commit(failed_transaction_observation(
            "run-terminal", "terminal-commit", authority, terminal_lock, error, run_id,
            proof=terminal_proof))
    except Exception as error:
        # An ordinary failure of the terminal transaction keeps the stage, the
        # type and the reason.  The scene is left as it is: the commit that
        # really happened is not denied and nothing else is written.
        terminal_error = dict(
            ordinary_failure("terminal-commit", error,
                             reason="ORDINARY_TERMINAL_OUTCOME_UNKNOWN"),
            detail=str(error))
        terminal_error["clearance"] = getattr(terminal_lock, "clearance", "UNKNOWN")
        record_failed_commit(failed_transaction_observation(
            "run-terminal", "terminal-commit", authority, terminal_lock, error, run_id,
            proof=terminal_proof))

    receipt_path = None
    receipt_error = None
    receipt_sha = None
    if event_id is not None and terminal_error is None and target_admission == "READY":
        try:
            # The artefacts of this run must still be the ones that the
            # terminal promised: a file that changed after that promise is
            # not the artefact of this run any more.
            changed = verify_promised_artefacts(promised_artefacts)
            if changed:
                raise AdmissionError("PROMISED_ARTEFACT_CHANGED", {"artefacts": changed})
            receipt_path, receipt_sha = _write_receipt(
                artefact_root, run_id, command_id, basename, event_id, sequence, release_sha,
                digests, sidecar_path,
                promised_sidecar_sha,
                credential_path,
                promised_credential_sha,
                metadata_details.get("inner_exit"), outer, resource_status, recorder_epoch,
                owner_task=release["owner_task"], generation=release["generation"],
                phase=release["phase"])
            # The receipt that was written is read back once and its digest
            # must be the digest of the bytes that the producer built: the
            # first read of the path is not the definition of those bytes.
            written_receipt_sha = sha256_file(receipt_path)
            if written_receipt_sha != receipt_sha:
                raise AdmissionError("RECEIPT_DIGEST_CHANGED",
                                     {"receipt": str(receipt_path),
                                      "written_sha256": written_receipt_sha,
                                      "producer_sha256": receipt_sha})
        except (AdmissionError, OSError) as error:
            receipt_error = {"reason": getattr(error, "reason", type(error).__name__),
                             "detail": getattr(error, "detail", str(error))}
        except Exception as error:
            # An ordinary failure of the receipt is a fact about the
            # handback: the receipt that was not written is not a receipt and
            # the run is not published.
            receipt_error = dict(ordinary_failure("receipt-write", error), detail=str(error))

    # The admission is published only after the receipt that binds the
    # committed terminal event is on disk.  The publish is an ordinary
    # authority transaction: it re-reads the authority and refuses to
    # overwrite anything that happened in between.
    admitted_event_id = None
    admitted_sequence = None
    publish_error = None
    publish_lock = None
    # The proof of this transaction exists before it can fail: it is what
    # survives an error that happens after the commit.
    publication_proof = new_commit_proof()
    if (terminal_error is None and event_id is not None and receipt_path is not None
            and receipt_error is None and target_admission == "READY"):
        try:
            with publication_lock(authority) as publish_lock:
                current = read_authority_state(authority) or initial_state()
                if current.get("pending_audit"):
                    raise AdmissionError("PENDING_AUDIT_NOT_CLEARED",
                                         {"event_id": current.get("event_id")})
                if current.get("bound_release_sha256") != release_sha:
                    raise AdmissionError("RELEASE_NOT_BOUND_TO_AUTHORITY",
                                         {"bound": current.get("bound_release_sha256"),
                                          "given": release_sha})
                if current.get("bound_owner_task") != release["owner_task"]:
                    raise AdmissionError("OWNER_TASK_MISMATCH",
                                         {"bound": current.get("bound_owner_task"),
                                          "given": release["owner_task"]})
                if not same_fact(current.get("generation"),
                                  release["generation"]):
                    raise AdmissionError("GENERATION_MISMATCH",
                                         {"bound": current.get("generation"),
                                          "given": release["generation"]})
                current_slot = current.get("slot") or {}
                if current_slot.get("run_id") != run_id:
                    raise AdmissionError("RUN_IDENTITY_MISMATCH",
                                         {"authoritative_run_id": current_slot.get("run_id"),
                                          "given_run_id": run_id})
                if current_slot.get("phase") not in ("TERMINAL", "UNKNOWN"):
                    raise AdmissionError("SLOT_IDENTITY_MISMATCH",
                                         {"slot_phase": current_slot.get("phase")})
                anchor = current_slot.get("terminal") or {}
                if anchor.get("event_id") != event_id or anchor.get("sequence") != sequence:
                    raise AdmissionError("TERMINAL_ANCHOR_CHANGED",
                                         {"authoritative_anchor": anchor,
                                          "terminal_event_id": event_id})
                if current_slot.get("publication") != "PENDING":
                    raise AdmissionError("PUBLICATION_NOT_PENDING",
                                         {"publication": current_slot.get("publication")})
                if current_slot.get("resource_status") != "CLEAN":
                    # Only a run whose resource is really clean may publish:
                    # a run that never had a child walks the NONE path and
                    # is never published.
                    raise AdmissionError("PUBLICATION_RESOURCE_NOT_CLEAN",
                                         {"resource_status": current_slot.get("resource_status"),
                                          "run_id": current_slot.get("run_id")})
                head = current.get("committed_head") or {}
                if not _is_strict_int(head.get("sequence")) or head["sequence"] < sequence:
                    raise AdmissionError("TERMINAL_EVENT_CHANGED",
                                         {"authoritative_head": head,
                                          "terminal_sequence": sequence})
                # The artefacts of this run must still be the ones that the
                # terminal promised: the publication binds the same bytes
                # that the receipt binds.  The promise of the terminal that
                # was really committed is the fact and it is compared with
                # the promise of this call.  This first strict read of the
                # history is also the first proof of the relations that the
                # state claims: the late cancellations of that prefix and the
                # requests that the authority keeps are proved **on that
                # prefix** before one piece of evidence of the run is read,
                # so a broken relation never reaches the artefacts.
                terminal_record, terminal_problems, proved_prefix = committed_terminal_record(
                    authority, current.get("committed_head") or {},
                    anchor.get("event_id"), run_id, current)
                if terminal_problems:
                    # The history is proven and it does not hold the
                    # terminal of this run: the terminal changed.  A
                    # history that cannot be proven never came here.
                    raise AdmissionError("TERMINAL_EVENT_CHANGED",
                                         {"problems": terminal_problems})
                qualification = terminal_publication_problems(
                    terminal_record, run_id,
                    expected_inner=current_slot.get("inner_exit"),
                    expected_outer=current_slot.get("recorder_wait_returncode"))
                if qualification:
                    # The terminal of this run did not really qualify: the
                    # publication is refused before it writes anything.
                    raise AdmissionError("TERMINAL_NOT_QUALIFIED",
                                         {"problems": qualification})
                terminal_detail = (terminal_record or {}).get("detail") or {}
                # The complete identity of the run is proved against the
                # ticket that booked it: the release, the owner, the
                # generation and the phase of that release and the run,
                # the command and the capture of that run.  The expectation
                # is the release and the slot of this call and never the
                # record that is examined.
                identity_problems = run_identity_problems(
                    run_identity_of(release, release_sha, run_id, command_id, basename),
                    terminal_detail, "the terminal that the publication binds")
                if identity_problems:
                    raise AdmissionError("TERMINAL_NOT_QUALIFIED",
                                         {"problems": identity_problems})
                # The current slot of the authority must be the one that the
                # terminal of this run holds: the same anchor, the same
                # strict sequence and the same six identities.  The journal
                # agreeing with the original call is not enough, because the
                # slot of the authority is a fact of its own.  This relation
                # is proved after the dedicated refusals of the terminal and
                # before one piece of evidence of the run is read.
                slot_problems = current_slot_terminal_problems(
                    current_slot, anchor, terminal_record)
                if slot_problems:
                    raise AdmissionError("SLOT_ANCHOR_UNRESOLVED",
                                         {"problems": slot_problems})
                # The anchor of the current slot must belong to the
                # reservation that this very prefix holds: the terminal of
                # this run is the terminal of the reservation of the slot
                # that this publication binds.  The relation is proved on
                # the prefix that the first read proved and it is proved
                # after the dedicated refusals of the terminal and before
                # one piece of evidence of the run is read: a reservation
                # that does not agree with the slot is refused before the
                # artefacts of the run are read at all.
                reservation_problems = slot_reservation_problems(
                    current_slot, proved_prefix, anchor.get("sequence"))
                if reservation_problems:
                    raise AdmissionError("SLOT_ANCHOR_UNRESOLVED",
                                         {"problems": reservation_problems})
                changed = verify_promised_artefacts(promised_artefacts, terminal_detail)
                if changed:
                    raise AdmissionError("PROMISED_ARTEFACT_CHANGED", {"artefacts": changed})
                # The receipt is read once: its content and its digest
                # belong to the same bytes, and the epoch that it carries is
                # the identity that the slot must still hold.
                receipt_document, receipt_actual_sha = read_json_and_digest_constrained(
                    receipt_path)
                if receipt_actual_sha != receipt_sha:
                    raise AdmissionError("RECEIPT_DIGEST_CHANGED",
                                         {"receipt": str(receipt_path)})
                receipt_exits = terminal_receipt_exit_problems(
                    terminal_detail, receipt_document)
                if receipt_exits:
                    # The receipt and the terminal hold the same exits: a
                    # terminal that carries another exit than the receipt is
                    # not the terminal that this receipt publishes.
                    raise AdmissionError("TERMINAL_NOT_QUALIFIED",
                                         {"problems": receipt_exits})
                epoch_problems = compare_slot_epoch(
                    current_slot, (receipt_document or {}).get("recorder_epoch"),
                    recorder_epoch)
                if epoch_problems:
                    raise AdmissionError("SLOT_RECORDER_EPOCH_CHANGED",
                                         {"problems": epoch_problems,
                                          "slot_run_id": current_slot.get("run_id"),
                                          "receipt": str(receipt_path)})
                published = dict(current)
                published_slot = dict(current_slot)
                published_slot["publication"] = "COMMITTED"
                published_slot["publication_error"] = None
                published["slot"] = published_slot
                published["admission"] = "READY"
                published["blocked_reason"] = None
                published, admitted_event_id, admitted_sequence, observation = commit_event(
                    authority, published, "run-admitted",
                    {"run_id": run_id, "command_id": command_id,
                     "capture_basename": basename,
                     "release_sha256": release_sha, "owner_task": release["owner_task"],
                     "generation": release["generation"], "phase": release["phase"],
                     "terminal_event_id": event_id,
                     "terminal_sequence": sequence, "terminal_anchor": anchor,
                     "receipt": str(receipt_path), "receipt_sha256": receipt_sha},
                    proof=publication_proof,
                    terminal_anchor={"event_id": event_id, "sequence": sequence,
                                     "run_id": run_id},
                    expected_promises=promised_artefacts)
                state = published
            record_commit(observation, publish_lock)
        except (AdmissionError, OSError) as error:
            publish_error = {"reason": getattr(error, "reason", type(error).__name__),
                             "detail": getattr(error, "detail", str(error)),
                             "clearance": getattr(publish_lock, "clearance", "UNKNOWN")}
            record_failed_commit(failed_transaction_observation(
                "run-admitted", "publish", authority, publish_lock, error, run_id,
                proof=publication_proof))
        except Exception as error:
            # An ordinary failure of the publication keeps the stage, the type
            # and the reason.  The authority keeps whatever it really holds:
            # a transaction that really committed is not denied and no false
            # success event is added.
            publish_error = dict(
                ordinary_failure("publish", error,
                                 reason="ORDINARY_PUBLISH_OUTCOME_UNKNOWN"),
                detail=str(error))
            publish_error["clearance"] = getattr(publish_lock, "clearance", "UNKNOWN")
            record_failed_commit(failed_transaction_observation(
                "run-admitted", "publish", authority, publish_lock, error, run_id,
                proof=publication_proof))

    # A transaction that failed after it committed leaves the authority with
    # what it really holds: the facts are read again instead of being taken
    # from the stale snapshot of this call.
    observed = None
    if terminal_error is not None or publish_error is not None or observation_error is not None:
        observed = observed_authority(authority)
        if terminal_error is not None:
            terminal_error["observed"] = observed
        if publish_error is not None:
            publish_error["observed"] = observed
    # The facts of the original transactions are the facts of their carriers:
    # they are disclosed even when the authority has moved on to another
    # slot.  A read back of the disk is never their source and it never
    # replaces them.
    original_terminal = None
    original_admission = None
    if terminal_proof.get("completed") and terminal_proof.get("run_id") == run_id:
        # The terminal transaction really committed: its anchor is the proof of
        # that transaction and not a byte that was read back from the disk.
        commit = terminal_proof.get("commit") or {}
        original_terminal = {"event_id": commit.get("event_id"),
                             "sequence": commit.get("sequence")}
        if event_id is None:
            event_id = commit.get("event_id")
            sequence = commit.get("sequence")
    if publication_proof.get("completed") and publication_proof.get("run_id") == run_id:
        # The publication really committed: its anchor is disclosed whether or
        # not the slot of the authority still belongs to this run.
        commit = publication_proof.get("commit") or {}
        original_admission = {"event_id": commit.get("event_id"),
                              "sequence": commit.get("sequence")}
        if admitted_event_id is None:
            admitted_event_id = commit.get("event_id")
            admitted_sequence = commit.get("sequence")
    publication_proved = bool(admitted_event_id is not None and publish_error is None)
    if publish_error is not None and publication_proof.get("completed") \
            and publication_proof.get("run_id") == run_id:
        # The publication really committed and only the client saw an error.
        # The published fact is usable by the successor; it is not denied.
        # The anchor is the identity of the event that the original
        # transaction committed: the head of the authority may have moved on
        # and a staged shape on the disk was never committed at all.
        publication_proved = True
    cleanup_blocked = [value for value in lock_clearances if value != "RELEASED"]
    if publish_error is not None:
        clearance = publish_error.get("clearance")
        if clearance is not None and clearance != "RELEASED":
            cleanup_blocked.append(clearance)
    commit_unknown = [item for item in commit_observations
                      if item.get("commit", {}).get("outcome") == "UNKNOWN"]
    # The client failure and the persisted admission are two different facts:
    # the publication that really committed is disclosed, and the call that
    # saw an error still reports that it did not finish.
    admitted = bool(
        publication_proved
        and publish_error is None
        and receipt_path is not None
        and sidecar_path is not None
        and terminal_error is None
        and observation_error is None
        and not cleanup_blocked
        and not commit_unknown
    )
    # The raw state fact and the effective admission stay apart.  The
    # admission of the authority is the state that was really committed; a
    # barrier of this run that was not cleared makes it not executable.
    # The observation answers with the effective admission and it keeps the
    # raw fact of the state under its own name.
    effective_admission = observed.get("admission") if observed else state.get("admission")
    effective_blocked_reason = (observed.get("blocked_reason") if observed
                                else state.get("blocked_reason"))
    raw_admission = (observed.get("state_admission") if observed
                     else state.get("admission"))
    raw_blocked_reason = (observed.get("state_blocked_reason") if observed
                          else state.get("blocked_reason"))
    if (terminal_error is not None or publish_error is not None) and observed is None:
        # The outcome of the failed transaction could not be observed at all:
        # it is unknown, never ready and never blocked.
        effective_admission = "UNKNOWN"
        effective_blocked_reason = "AUTHORITY_OBSERVATION_UNAVAILABLE"
    elif raw_admission == "READY" and cleanup_blocked:
        # A barrier of this run was not cleared: the authority holds a lock
        # and is not executable, whatever the committed state says.  The
        # successor is closed by that lock.  This reason is the one of the
        # transaction itself and it is more specific than the verdict of the
        # snapshot.
        effective_admission = "BLOCKED"
        effective_blocked_reason = "COMMIT_CLEANUP_BLOCKED"
    elif raw_admission == "READY" and commit_unknown:
        effective_admission = "BLOCKED"
        effective_blocked_reason = "COMMIT_DURABILITY_UNKNOWN"
    return {
        "command": "run",
        "run_id": run_id,
        "command_id": command_id,
        "capture_basename": basename,
        "capture_directory": str(recorder_dir),
        "inner_exit": metadata_details.get("inner_exit"),
        "recorder_wait_returncode": outer,
        "metadata_ok": bool(metadata_ok),
        "metadata_problems": metadata_problems,
        "resource_status": resource_status,
        "recorder_epoch_verified": bool(recorder_epoch.get("identity_verified")),
        "live_group_members": live_members,
        "vanished_proc_entries": vanished_entries,
        "undeterminable_proc_entries": undeterminable_entries,
        "source_drift": drift,
        "capture_digests": digests,
        "sidecar_path": str(sidecar_path) if sidecar_path else None,
        "sidecar_error": sidecar_error,
        "credential_path": str(credential_path) if credential_path else None,
        "credential_error": credential_error,
        "credential_qualified": bool(credential_qualified),
        "assertion_missing": bool(assertion_missing),
        "terminal_event_id": event_id,
        "terminal_sequence": sequence,
        "terminal_persist_error": terminal_error,
        "receipt_path": str(receipt_path) if receipt_path else None,
        "receipt_error": receipt_error,
        "receipt_sha256": receipt_sha,
        "admitted_event_id": admitted_event_id,
        "admitted_sequence": admitted_sequence,
        # The anchors of the original transactions, as their carriers proved
        # them: they do not depend on the slot that the authority holds now.
        "original_terminal_anchor": original_terminal,
        "original_admission_anchor": original_admission,
        "publish_error": publish_error,
        "observation_error": observation_error,
        "identity_persist_error": persist_error,
        "identity_persist": persist_error,
        "cancel_requested": bool((state.get("slot") or {}).get("cancel_requested")),
        "admission": effective_admission,
        "state_admission": raw_admission,
        "state_blocked_reason": raw_blocked_reason,
        "observed_authority": observed,
        "blocked_reason": effective_blocked_reason,
        "admitted": admitted,
        "commit_observation": commit_observations,
        "lock_clearance": lock_clearances,
        "cleanup_blocked": bool(cleanup_blocked),
        "commit_unknown": bool(commit_unknown),
        "authority": str(authority),
        "artefact_root": str(artefact_root),
        "business_acceptance": False,
        "note": "a recorded exit code is a result, not a proof that the resources are settled",
    }


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def build_parser():
    parser = argparse.ArgumentParser(
        prog="run-delivery.py",
        description="PROC-0 cooperative delivery admission runner (not an OS isolation boundary)",
    )
    sub = parser.add_subparsers(dest="command")

    def common(target):
        target.add_argument("--release", required=True, help="path of the MAIN release file")
        target.add_argument("--expected-release-sha256", required=True,
                            help="SHA-256 MAIN expects for the release file")
        target.add_argument("--owner-task", required=True, help="owner task id of the calling lane")

    status = sub.add_parser("status", help="read-only status of the saved epoch")
    common(status)

    begin = sub.add_parser("begin-write", help="take the logical write lease")
    common(begin)

    end = sub.add_parser("end-write", help="close the logical write lease of the same owner")
    common(end)
    end.add_argument("--nonce", required=True)
    end.add_argument("--generation", required=True, type=int)

    run = sub.add_parser("run", help="run exactly one admitted command through the original recorder")
    common(run)
    run.add_argument("--command-id", required=True)
    run.add_argument("--run-id", required=True)

    cancel = sub.add_parser("request-cancel", help="record a cancellation request (no signal is sent)")
    common(cancel)
    cancel.add_argument("--run-id", required=True)

    rebind = sub.add_parser("rebind", help="bind a new MAIN release")
    common(rebind)
    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(list(sys.argv[1:] if argv is None else argv))
    if not args.command:
        parser.error("a subcommand is required")
    handlers = {
        "status": command_status,
        "begin-write": command_begin_write,
        "end-write": command_end_write,
        "run": command_run,
        "request-cancel": command_request_cancel,
        "rebind": command_rebind,
    }
    try:
        payload = handlers[args.command](args)
    except AdmissionError as error:
        payload = {
            "command": args.command,
            "status": "REJECTED",
            "reason": error.reason,
            "detail": error.detail,
            "business_acceptance": False,
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True))
        return EXIT_REJECTED
    except (OSError, ValueError, KeyError, TypeError) as error:
        payload = {
            "command": args.command,
            "status": "ERROR",
            "reason": "UNEXPECTED_" + type(error).__name__,
            "detail": {"message": str(error)},
            "business_acceptance": False,
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True))
        return EXIT_INTERNAL
    except Exception as error:
        # An ordinary error that escaped every stage boundary is still a
        # structured refusal and never an unstructured traceback.  A
        # BaseException such as KeyboardInterrupt or SystemExit is not an
        # ordinary error and is not caught here.
        failure = ordinary_failure("cli-" + str(args.command), error)
        payload = {
            "command": args.command,
            "status": "REJECTED",
            "reason": failure["reason"],
            "detail": failure,
            "business_acceptance": False,
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True))
        return EXIT_REJECTED
    payload.setdefault("status", "OK")
    if args.command == "run" and not payload.get("admitted", True):
        if payload.get("admission") == "READY":
            # The publication really committed and the client of this call saw
            # an error: the run is admitted and this call did not finish.
            payload["status"] = "PUBLISHED_WITH_CLIENT_ERROR"
        else:
            payload["status"] = "NOT_ADMITTED"
    print(json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True))
    if args.command == "run" and not payload.get("admitted", True):
        return EXIT_REJECTED
    return EXIT_OK


if __name__ == "__main__":
    raise SystemExit(main())
