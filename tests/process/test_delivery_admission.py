#!/usr/bin/env python3
"""PROC-0 L1 direct tests for tools/run-delivery.py.

Standard library only.  No product code is imported, no real process is
started, no signal is sent and no network is used: every Popen, every /proc
read and every recorder file write is mocked.  The tests call the real runner
entry points and assert on their observable results; they never re-implement
the runner's own predicates.

Run with:
    python3.12 -I -S -B tests/process/test_delivery_admission.py
"""

import argparse
import builtins
import contextlib
import errno
import hashlib
import importlib.util
import io
import json
import os
import stat
import tempfile
import threading
import types
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[2]
TOOL_PATH = REPO_ROOT / "tools" / "run-delivery.py"
HELPER_PATH = REPO_ROOT / "tests" / "process" / "fixtures" / "admission_helper.py"
HANDOFF_TEST_PATH = REPO_ROOT / "tests" / "process" / "test_delivery_handoff.py"

# PROC0-01..PROC0-16 -> (file, test name).  PROC0-14 and PROC0-15 are metadata
# cases and live in the handoff direct tests.
CASE_MAP = {
    "PROC0-01": ("test_delivery_admission.py", "test_proc0_01_unknown_command_and_bad_release_are_refused"),
    "PROC0-02": ("test_delivery_admission.py", "test_proc0_02_source_protected_and_recorder_drift_are_refused"),
    "PROC0-03": ("test_delivery_admission.py", "test_proc0_03_existing_capture_and_unsafe_basenames_are_refused"),
    "PROC0-04": ("test_delivery_admission.py", "test_proc0_04_a_second_client_finds_the_slot_busy"),
    "PROC0-05": ("test_delivery_admission.py", "test_proc0_05_the_write_lease_identity_is_enforced"),
    "PROC0-06": ("test_delivery_admission.py", "test_proc0_06_unknown_state_blocks_and_locks_are_never_removed"),
    "PROC0-07": ("test_delivery_admission.py", "test_proc0_07_status_never_claims_the_epoch_is_gone"),
    "PROC0-08": ("test_delivery_admission.py", "test_proc0_08_popen_failure_has_no_child"),
    "PROC0-09": ("test_delivery_admission.py", "test_proc0_09_cancel_only_records_a_request"),
    "PROC0-10": ("test_delivery_admission.py", "test_proc0_10_metadata_and_resource_state_are_separate"),
    "PROC0-11": ("test_delivery_admission.py", "test_proc0_11_source_drift_during_the_run_is_saved"),
    "PROC0-12": ("test_delivery_admission.py", "test_proc0_12_a_live_group_member_keeps_the_slot_unknown"),
    "PROC0-13": ("test_delivery_admission.py", "test_proc0_13_each_exit_is_bound_to_its_own_run"),
    "PROC0-14": ("test_delivery_handoff.py", "test_proc0_14_a_partial_or_trimmed_packet_is_refused"),
    "PROC0-15": ("test_delivery_handoff.py", "test_proc0_15_a_capture_from_another_case_is_refused"),
    "PROC0-16": ("test_delivery_admission.py", "test_proc0_16_a_capture_is_never_overwritten_and_rebind_is_exact"),
}

FAKE_IDENTITY = {
    "pid": 4242, "state": "S", "ppid": 1, "pgid": 4242, "sid": 4242, "start_ticks": 99,
}

# The sentinel of a key that is **deleted** from a committed record.  It is
# not a null: a null is a value that a record really carries and it is
# written as a null in the JSON, while this sentinel means that the key is
# not there any more.  The two obligations are different and the fixture
# never turns one into the other.
_REMOVED = object()


def load_tool(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


run_delivery = load_tool(TOOL_PATH, "run_delivery_tool")

# The real observation of the identity of a child, taken before the fixture
# of a case replaces it.  A case that injects a fault in the lower layer has
# to reach the real function and not the substitute of the fixture.  The
# reference comes from the module that the test loaded itself; no production
# module is imported again and the original baseline is not bypassed.
REAL_READ_IDENTITY_AFTER_SESSION = run_delivery.read_identity_after_session


def sha256_of(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class FakeRecorder:
    """Simulates the original recorder: it writes the six original pieces."""

    def __init__(self, recorder_dir, recorded_source):
        self.recorder_dir = Path(recorder_dir)
        self.recorded_source = recorded_source
        self.calls = []
        self.wait_called = False
        self.wait_entered = threading.Event()
        self.waits = 0
        self.inner_exit = 0
        self.outer_returncode = None
        self.wait_gate = None
        self.mutate = None
        self.exit_text = None
        self.claim_argv = None
        self.cmd_cwd = None
        self.inputs_extra = None
        self.log_text = "fake recorder log\n"

    def popen(self, argv, cwd=None, stdout=None, stderr=None, stdin=None, start_new_session=False):
        argv = list(argv)
        basename = argv[5]
        inner_argv = list(argv[6:])
        self.calls.append({
            "argv": argv, "cwd": cwd, "start_new_session": start_new_session,
        })
        base = self.recorder_dir / basename
        (self.recorder_dir / (basename + ".claim.json")).write_text(json.dumps({
            "runner_version": 3,
            "name": basename,
            "argv": inner_argv if self.claim_argv is None else self.claim_argv,
            "claimed_at": "2026-01-01T00:00:00+00:00",
        }))
        (self.recorder_dir / (basename + ".cmd.json")).write_text(json.dumps({
            "argv": inner_argv,
            "cwd": cwd if self.cmd_cwd is None else self.cmd_cwd,
            "started_at": "2026-01-01T00:00:00+00:00",
            "runner_version": 3,
            "git_head": "0" * 40,
        }))
        inputs = {row["path"]: row["sha256"] for row in self.recorded_source}
        if self.inputs_extra:
            inputs.update(self.inputs_extra)
        (self.recorder_dir / (basename + ".inputs.json")).write_text(json.dumps(inputs, indent=2))
        (self.recorder_dir / (basename + ".txt")).write_text(self.log_text)
        exit_value = self.exit_text if self.exit_text is not None else str(self.inner_exit)
        (self.recorder_dir / (basename + ".exit")).write_text(exit_value + "\n")
        (self.recorder_dir / (basename + ".result.json")).write_text(json.dumps({
            "exit": self.inner_exit,
            "source_changed": [],
            "source_added": [],
            "log_sha256": sha256_of(self.recorder_dir / (basename + ".txt")),
            "finished_at": "2026-01-01T00:00:01+00:00",
        }))
        if self.mutate is not None:
            self.mutate()

        def wait():
            self.wait_called = True
            self.waits += 1
            # The owner has really reached the wait of its child: the running
            # transaction released the authority lock before this point.
            self.wait_entered.set()
            if self.wait_gate is not None:
                self.wait_gate.wait(20)
            if self.outer_returncode is not None:
                return self.outer_returncode
            return self.inner_exit & 255

        return types.SimpleNamespace(pid=FAKE_IDENTITY["pid"], argv=argv, wait=wait)


class RunnerCase(unittest.TestCase):
    """A synthetic project root with a real release, real files and mocked IO."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="proc0-admission-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.project = self.root / "project"
        self.recorder_rel = ("docs/execution/A/implementation-20261111/integration/"
                             "e1-main-takeover/run-recorded.py")
        self.recorder_dir = self.project / Path(self.recorder_rel).parent
        self.recorder_dir.mkdir(parents=True, exist_ok=True)
        files = {
            "src/app.py": "# app\n",
            "contracts/contract.json": "{}\n",
            "tools/tool.py": "# tool\n",
            "tests/test_sample.py": "# test\n",
            "package.json": "{}\n",
            "pnpm-lock.yaml": "lock\n",
            "tsconfig.json": "{}\n",
            "vitest.config.ts": "export default {}\n",
            "CONTRACT.md": "# contract\n",
            "AGENTS.md": "# agents\n",
            self.recorder_rel: "# recorder\n",
        }
        for relative, text in files.items():
            path = self.project / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
        self.recorded_source = [
            {"path": relative, "sha256": sha256_of(self.project / relative)}
            for relative in run_delivery.discover_recorded_source(self.project, self.recorder_rel)
        ]
        self.protected_inputs = [
            {"path": "AGENTS.md", "sha256": sha256_of(self.project / "AGENTS.md")}
        ]
        self.state_root = self.project / "var" / "process-admission"
        self.authority = self.project / "var" / "process-admission" / "authority"
        self.owner_task = "proc0-test-owner"
        self.release = self.make_release()
        self.release_path = self.root / "RELEASE.json"
        self.write_release()
        self.fake = FakeRecorder(self.recorder_dir, self.recorded_source)
        self.start_patches()

    # -- fixture helpers ---------------------------------------------------

    def make_release(self, **overrides):
        """A release whose slots bind every run to its own command, capture and run.

        L1_WRONG_COMMAND is deliberately mis-bound: it names the capture and the
        run of another command.  It must never lend its assertion.
        """
        failure_requirement = {
            "assertion": "TOOL_HELPER_EXPECTED_FAILURE",
            "cleanup_required": True,
        }
        release = {
            "format": "narralens.proc0-release@3",
            "release_id": "PROC0_TEST_RELEASE",
            "phase": "TOOL_RUNTIME",
            "owner_task": self.owner_task,
            "generation": 1,
            "project_root": str(self.project),
            "state_root": str(self.state_root),
            "contract": {
                "path": "CONTRACT.md",
                "sha256": sha256_of(self.project / "CONTRACT.md"),
            },
            "recorder": {
                "path": self.recorder_rel,
                "sha256": sha256_of(self.project / self.recorder_rel),
            },
            "recorded_source": self.recorded_source,
            "protected_inputs": self.protected_inputs,
            "commands": {
                "direct": {
                    "argv": ["/usr/bin/python3.12", "-I", "-S", "-B", "tests/test_sample.py"],
                    "cwd": str(self.project),
                    "runtime_class": "FINITE_TOOL_HELPER",
                    "expected_inner_exit": 0,
                    "allowed_phases": ["TOOL_RUNTIME"],
                },
                "direct-fail": {
                    "argv": ["/usr/bin/python3.12", "-I", "-S", "-B", "tests/test_sample.py",
                             "specified-fail"],
                    "cwd": str(self.project),
                    "runtime_class": "FINITE_TOOL_HELPER",
                    "expected_inner_exit": 1,
                    "allowed_phases": ["TOOL_RUNTIME"],
                },
            },
            "required_cases": ["PROC0-13"],
            "case_bindings": {
                "PROC0-13": {
                    "required_evidence": [
                        {
                            "slot_id": "L1_DIRECT_OK",
                            "approved_stage_release": "SELF",
                            "command_id": "direct",
                            "capture_basename": "capture-a",
                            "run_id": "run-a",
                            "level": "D1",
                            "expected_inner_exit": 0,
                            "expected_failure_requirement": None,
                        },
                        {
                            "slot_id": "L1_DIRECT_FAIL",
                            "approved_stage_release": "SELF",
                            "command_id": "direct-fail",
                            "capture_basename": "capture-b",
                            "run_id": "run-b",
                            "level": "D1",
                            "expected_inner_exit": 1,
                            "expected_failure_requirement": failure_requirement,
                        },
                        {
                            "slot_id": "L1_WRONG_COMMAND",
                            "approved_stage_release": "SELF",
                            "command_id": "direct-fail",
                            "capture_basename": "capture-c",
                            "run_id": "run-c",
                            "level": "D1",
                            "expected_inner_exit": 1,
                            "expected_failure_requirement": failure_requirement,
                        },
                    ],
                    "alternatives": [],
                }
            },
            "capture_allocations": [
                {
                    "basename": "capture-a",
                    "command_id": "direct",
                    "run_id": "run-a",
                    "phase": "TOOL_RUNTIME",
                    "case_ids": ["PROC0-13"],
                    "recorder_directory": str(self.recorder_dir),
                },
                {
                    "basename": "capture-b",
                    "command_id": "direct-fail",
                    "run_id": "run-b",
                    "phase": "TOOL_RUNTIME",
                    "case_ids": ["PROC0-13"],
                    "recorder_directory": str(self.recorder_dir),
                },
                {
                    "basename": "capture-c",
                    "command_id": "direct",
                    "run_id": "run-c",
                    "phase": "TOOL_RUNTIME",
                    "case_ids": ["PROC0-13"],
                    "recorder_directory": str(self.recorder_dir),
                },
                {
                    "basename": "capture-d",
                    "command_id": "direct-fail",
                    "run_id": "run-d",
                    "phase": "TOOL_RUNTIME",
                    "case_ids": ["PROC0-13"],
                    "recorder_directory": str(self.recorder_dir),
                },
            ],
        }
        release.update(overrides)
        return release

    def make_a_legal_ticket(self, release_id, generation, run_id, basename,
                            state_root_name):
        """A minimal legal release of its own: one command, one slot, one allocation.

        The default fixture of this suite binds the slot of one run to
        another command on purpose: that slot is a negative case and it is
        not touched here.  This release declares one command, one slot and
        one allocation that all name the same run and the same capture, so
        that the run of that ticket is an ordinary one.

        The ticket declares its own state root and its own capture, and
        the caller writes it to a file of its own: it never overwrites the
        pieces of another ticket.
        """
        return self.make_release(
            release_id=release_id,
            generation=generation,
            state_root=str(self.project / "var" / "process-admission" / state_root_name),
            commands={
                "direct": {
                    "argv": ["/usr/bin/python3.12", "-I", "-S", "-B",
                             "tests/test_sample.py"],
                    "cwd": str(self.project),
                    "runtime_class": "FINITE_TOOL_HELPER",
                    "expected_inner_exit": 0,
                    "allowed_phases": ["TOOL_RUNTIME"],
                },
            },
            required_cases=["PROC0-13"],
            case_bindings={
                "PROC0-13": {
                    "required_evidence": [
                        {
                            "slot_id": "L1_DIRECT_OK",
                            "approved_stage_release": "SELF",
                            "command_id": "direct",
                            "capture_basename": basename,
                            "run_id": run_id,
                            "level": "D1",
                            "expected_inner_exit": 0,
                            "expected_failure_requirement": None,
                        },
                    ],
                    "alternatives": [],
                },
            },
            capture_allocations=[
                {
                    "basename": basename,
                    "command_id": "direct",
                    "run_id": run_id,
                    "phase": "TOOL_RUNTIME",
                    "case_ids": ["PROC0-13"],
                    "recorder_directory": str(self.recorder_dir),
                },
            ],
        )

    def write_release(self, release=None):
        if release is not None:
            self.release = release
        self.release_path.write_text(json.dumps(self.release, indent=2, sort_keys=True))
        self.release_sha = sha256_of(self.release_path)

    def start_patches(self):
        self.patches = [
            mock.patch.object(run_delivery.subprocess, "Popen", self.fake.popen),
            mock.patch.object(run_delivery, "read_identity_after_session",
                              lambda pid, settle_seconds=2.0: (self.child_identity(), None)),
            mock.patch.object(run_delivery, "read_boot_id", lambda: "0" * 32),
            mock.patch.object(run_delivery, "read_proc_identity", self.identity_for),
            mock.patch.object(run_delivery, "scan_group_members",
                              lambda pgid, exclude_pids=(): ([], 0, 0)),
        ]
        for patcher in self.patches:
            patcher.start()
            self.addCleanup(patcher.stop)

    def cli(self, command, *extra, release_sha=None, owner_task=None):
        argv = [command] + list(extra) + [
            "--release", str(self.release_path),
            "--expected-release-sha256", release_sha or self.release_sha,
            "--owner-task", owner_task or self.owner_task,
        ]
        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer):
            code = run_delivery.main(argv)
        text = buffer.getvalue()
        try:
            payload = json.loads(text)
        except ValueError:
            payload = {"raw": text}
        return code, payload

    def run_args(self, command_id="direct", run_id="run-a"):
        """The argument set of the real runner entry point, without stdout games."""
        return argparse.Namespace(
            release=str(self.release_path),
            expected_release_sha256=self.release_sha,
            owner_task=self.owner_task,
            command_id=command_id,
            run_id=run_id,
        )

    def child_identity(self):
        """The identity of the mocked child, with this wrapper as its parent."""
        return {"pid": 4242, "state": "S", "ppid": os.getpid(), "pgid": 4242,
                "sid": 4242, "start_ticks": 99}

    def identity_for(self, pid):
        """The wrapper tuple and the child tuple are different real facts."""
        if pid == os.getpid():
            return {"pid": os.getpid(), "state": "S", "ppid": 1, "pgid": os.getpid(),
                    "sid": os.getpid(), "start_ticks": 11}
        return self.child_identity()

    def state(self):
        return run_delivery.read_authority_state(self.authority)

    def failing_log_close(self, error):
        """A parent log handle whose close fails after the child was returned."""
        real_open = builtins.open

        class BadClose:
            def __init__(self, handle):
                self.handle = handle

            def __getattr__(self, name):
                return getattr(self.handle, name)

            def close(self):
                raise error

        def fake_open(file, mode="r", *args, **kwargs):
            handle = real_open(file, mode, *args, **kwargs)
            if "w" in mode and str(file).endswith(".recorder.log"):
                # The fault leaves this handle open.  Removing the temporary
                # directory does not close a descriptor, so the fixture owns
                # it and closes it on every path of this test.
                self.register_fault_handle(handle)
                return BadClose(handle)
            return handle

        return fake_open

    def fd_identity(self, fd):
        """The (device, inode) of an open descriptor, or None when it is closed."""
        try:
            observed = os.fstat(fd)
        except (OSError, ValueError):
            return None
        return (observed.st_dev, observed.st_ino)

    def register_fault_fd(self, fd):
        """Own a descriptor that a fault injection left open.

        The cleanup is registered on the test itself, so it runs after a
        normal end and after a failing assertion alike.  It closes the
        descriptor only when it is still open and still the same resource, so
        it never closes a descriptor of somebody else.
        """
        identity = self.fd_identity(fd)
        self.addCleanup(self.close_fault_fd, fd, identity)
        return identity

    def close_fault_fd(self, fd, identity):
        """Close one descriptor of this fixture when it is provably still open."""
        if fd is None or identity is None:
            return False
        observed = self.fd_identity(fd)
        if observed is None or observed != identity:
            return False
        try:
            os.close(fd)
        except OSError:
            return False
        return True

    def register_fault_handle(self, handle):
        """Own a file handle that a fault injection left open."""
        try:
            fd = handle.fileno()
        except (OSError, ValueError):
            return None
        identity = self.fd_identity(fd)
        self.addCleanup(self.close_fault_handle, handle, identity)
        return identity

    def close_fault_handle(self, handle, identity):
        """Close one handle of this fixture when it is provably still open."""
        try:
            fd = handle.fileno()
        except (OSError, ValueError):
            return False
        observed = self.fd_identity(fd)
        if observed is None or identity is None or observed != identity:
            return False
        try:
            handle.close()
        except (OSError, ValueError):
            return False
        return True

    def seeded_slot(self, phase):
        """A complete slot of this project, shaped like the one the runner writes."""
        return {
            "run_id": "run-a",
            "command_id": "direct",
            "capture_basename": "capture-a",
            "capture_directory": str(self.recorder_dir),
            "owner_task": self.owner_task,
            "generation": 1,
            "release_sha256": self.release_sha,
            "phase": phase,
            "started_at": "2026-01-01T00:00:00+00:00",
            "publication": "NONE",
            "publication_error": None,
            "terminal": None,
        }

    def credential_of(self, payload):
        return json.loads(Path(payload["credential_path"]).read_text())

    def guard_state_writes(self, target_action, stage):
        """Fail one stage of one authority action at the real primitive.

        The runner writes the authority state through a temporary file, so the
        guard wraps the real file primitive and reads the bytes that are
        written.  It therefore proves which action it really hit: the staged
        state carries the pending action and the final write is bound to it.

        stage is "staged", "final", "close", "replace", "sync" or "journal".
        """
        real_open = builtins.open
        real_replace = run_delivery.os.replace
        real_fsync_dir = run_delivery._fsync_dir_strict
        seen = {"staged": [], "failed": []}
        pending = {"action": None, "staged_closed": False}
        case = self

        class GuardedWriter:
            """The real file, with its write and its close under the guard."""

            def __init__(self, handle):
                self.handle = handle

            def __getattr__(self, name):
                return getattr(self.handle, name)

            def write(self, data):
                payload = {}
                try:
                    payload = json.loads(data.decode("utf-8"))
                except (AttributeError, ValueError):
                    payload = {}
                if payload.get("pending_audit") is True:
                    action = (payload.get("pending_event") or {}).get("action")
                    pending["action"] = action
                    pending["staged_closed"] = False
                    seen["staged"].append(action)
                    if stage == "staged" and action == target_action:
                        seen["failed"].append(action)
                        raise OSError(28, "staged write refused")
                elif pending["action"] == target_action and stage == "final":
                    seen["failed"].append(target_action)
                    raise OSError(28, "final write refused")
                return self.handle.write(data)

            def close(self):
                if pending["action"] == target_action and stage == "close" \
                        and pending["staged_closed"]:
                    seen["failed"].append(target_action)
                    # The fault leaves this handle open: removing the temporary
                    # directory does not close it, so the fixture owns it.
                    case.register_fault_handle(self.handle)
                    raise OSError(28, "final close refused")
                pending["staged_closed"] = True
                return self.handle.close()

        def guarded_open(file, mode="r", *args, **kwargs):
            if (stage == "journal" and "a" in mode
                    and str(file).endswith(run_delivery.JOURNAL_FILENAME)):
                if pending["action"] == target_action:
                    seen["failed"].append(target_action)
                    raise OSError(13, "journal append refused")
                return real_open(file, mode, *args, **kwargs)
            handle = real_open(file, mode, *args, **kwargs)
            if "w" in mode and ".state.json.tmp-" in str(file):
                return GuardedWriter(handle)
            return handle

        def guarded_replace(src, dst, *args, **kwargs):
            if stage == "replace" and pending["action"] == target_action:
                seen["failed"].append(target_action)
                raise OSError(28, "replace refused")
            return real_replace(src, dst, *args, **kwargs)

        syncs = {"count": 0}

        def guarded_sync(path):
            if stage in ("sync", "final_sync") and pending["action"] == target_action:
                syncs["count"] += 1
                if stage == "final_sync" and syncs["count"] < 2:
                    # the staged sync is the first one, the final sync the second
                    return real_fsync_dir(path)
                seen["failed"].append(target_action)
                raise OSError(28, "directory sync refused")
            return real_fsync_dir(path)

        return guarded_open, guarded_replace, guarded_sync, seen

    def guard_lock_unlink(self, errno=13):
        """Make the release of the authority lock fail with a real errno."""
        real_unlink = run_delivery.os.unlink

        def guarded_unlink(path, *args, **kwargs):
            if str(path).endswith(run_delivery.LOCK_FILENAME):
                raise OSError(errno, os.strerror(errno))
            return real_unlink(path, *args, **kwargs)

        return guarded_unlink

    def assert_authority_is_not_executable(self, state):
        """A blocked authority is neither published nor reported as executable.

        Without a lock the status has a stable snapshot and its raw facts must
        match the state on disk.  With a lock in place there is no stable
        snapshot: the status reports the block and leaves the raw facts unknown,
        and it must not read, write or clear the authority.
        """
        authority = self.authority
        locked = (authority / "lock").exists()
        before = sorted(path.name for path in authority.iterdir()) if authority.is_dir() else []
        self.assertNotEqual(state.get("admission"), "READY",
                            "an unadmitted authority is never executable")
        code, payload = self.cli("status")
        self.assertEqual(code, 0)
        self.assertNotEqual(payload["admission"], "READY",
                            "status never reports a blocked authority as executable")
        if locked:
            self.assertEqual(payload["admission"], "BLOCKED")
            self.assertEqual(payload["blocked_reason"], "LOCK_IN_PLACE")
            self.assertIsNone(payload["state"], "no state is read behind a lock")
            self.assertEqual(payload["state_admission"], "UNKNOWN")
            self.assertIsNone(payload["pending_audit"],
                              "an unobservable pending fact is unknown, not false")
            self.assertEqual(sorted(path.name for path in authority.iterdir()), before,
                             "the status changes nothing and clears no lock")
        else:
            self.assertEqual(payload["pending_audit"], bool(state.get("pending_audit")),
                             "status reports the pending fact of the real state")
            self.assertEqual(payload["state_admission"], state.get("admission"),
                             "the raw fact stays visible next to the effective admission")

    # -- PROC0 cases --------------------------------------------------------

    def test_proc0_01_unknown_command_and_bad_release_are_refused(self):
        code, payload = self.cli("run", "--command-id", "not-a-command", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "UNKNOWN_COMMAND_ID")
        self.assertEqual(self.fake.calls, [])

        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a",
                                 release_sha="0" * 64)
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "RELEASE_SHA256_MISMATCH")
        self.assertEqual(self.fake.calls, [])

        broken = self.make_release()
        broken["commands"]["direct"]["argv"] = ["/usr/bin/python3.12", "", "-S"]
        self.write_release(broken)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "RELEASE_COMMAND_ARGV_INVALID")
        self.assertEqual(self.fake.calls, [])

    def test_proc0_01_a_signed_corepack_command_uses_the_fixed_outer_interpreter(self):
        """A MAIN-signed corepack or node command is recorded exactly as signed."""
        release = self.make_release()
        inner_argv = ["/usr/local/bin/corepack", "node", "tests/tool.mjs"]
        release["commands"]["corepack-node"] = {
            "argv": inner_argv,
            "cwd": str(self.project),
            "runtime_class": "FINITE_TOOL_HELPER",
            "expected_inner_exit": 0,
            "allowed_phases": ["TOOL_RUNTIME"],
        }
        release["commands"]["signed-shell"] = {
            "argv": ["/bin/sh", "-c", "true"],
            "cwd": str(self.project),
            "runtime_class": "FINITE_TOOL_HELPER",
            "expected_inner_exit": 0,
            "allowed_phases": ["TOOL_RUNTIME"],
        }
        release["capture_allocations"].extend([
            {"basename": "capture-corepack", "command_id": "corepack-node",
             "run_id": "run-corepack", "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
             "recorder_directory": str(self.recorder_dir)},
            {"basename": "capture-shell", "command_id": "signed-shell", "run_id": "run-shell",
             "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
             "recorder_directory": str(self.recorder_dir)},
        ])
        self.write_release(release)

        code, payload = self.cli("run", "--command-id", "corepack-node", "--run-id", "run-corepack")
        self.assertEqual(code, 0)
        self.assertEqual(len(self.fake.calls), 1)
        recorder_argv = self.fake.calls[0]["argv"]
        self.assertEqual(recorder_argv[0], "/usr/bin/python3.12")
        self.assertEqual(recorder_argv[1:4], ["-I", "-S", "-B"])
        self.assertTrue(recorder_argv[4].endswith("run-recorded.py"))
        self.assertEqual(recorder_argv[5], "capture-corepack")
        self.assertEqual(recorder_argv[6:], inner_argv)
        recorded = json.loads((self.recorder_dir / "capture-corepack.cmd.json").read_text())
        self.assertEqual(recorded["argv"], inner_argv)
        claimed = json.loads((self.recorder_dir / "capture-corepack.claim.json").read_text())
        self.assertEqual(claimed["argv"], inner_argv)

        code, payload = self.cli("run", "--command-id", "signed-shell", "--run-id", "run-shell")
        self.assertEqual(code, 0)
        self.assertEqual(self.fake.calls[1]["argv"][6:], ["/bin/sh", "-c", "true"])

    def test_proc0_01_the_caller_cannot_inject_a_shell_or_a_raw_argv(self):
        for injected in (["--shell", "/bin/sh"], ["--argv", "anything"], ["--cwd", "/tmp"]):
            with self.assertRaises(SystemExit) as raised:
                self.cli("run", *injected, "--command-id", "direct", "--run-id", "run-a")
            self.assertEqual(raised.exception.code, 2)
            self.assertEqual(self.fake.calls, [],
                             "an injected flag must never reach a process")

    def test_proc0_02_source_protected_and_recorder_drift_are_refused(self):
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        before = (self.authority / "state.json").read_bytes()

        (self.project / "src" / "app.py").write_text("# tampered\n")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "PREFLIGHT_SOURCE_OR_PROTECTED_FAILURE")
        self.assertEqual((self.authority / "state.json").read_bytes(), before)
        (self.project / "src" / "app.py").write_text("# app\n")

        (self.project / "AGENTS.md").write_text("# tampered\n")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "PREFLIGHT_SOURCE_OR_PROTECTED_FAILURE")
        (self.project / "AGENTS.md").write_text("# agents\n")

        (self.project / self.recorder_rel).write_text("# tampered recorder\n")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "PREFLIGHT_SOURCE_OR_PROTECTED_FAILURE")
        self.assertEqual(len(self.fake.calls), 1, "no process may start on a drifted pin")

    def test_proc0_02_an_absolute_protected_pin_is_accepted_and_verified(self):
        """A MAIN listed absolute pin is a legal protected input, not a repo path."""
        observer = self.root / "observer.py"
        observer.write_text("# observer\n")
        release = self.make_release()
        release["protected_inputs"] = list(self.protected_inputs) + [
            {"path": str(observer), "sha256": sha256_of(observer)},
        ]
        self.write_release(release)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)

        release = self.make_release()
        release["protected_inputs"] = list(self.protected_inputs) + [
            {"path": str(observer), "sha256": "0" * 64},
        ]
        self.write_release(release)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "PREFLIGHT_SOURCE_OR_PROTECTED_FAILURE")

    def test_proc0_02_the_artefact_root_must_be_the_project_var_area(self):
        """The artefact root is project/var/process-admission, never without var."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        authority = self.project / "var" / "process-admission" / "authority" / "state.json"
        self.assertTrue(authority.is_file(), "the authority belongs to the project var area")
        self.assertFalse((self.project / "process-admission").exists(),
                         "no second authority may appear outside the project var area")

        wrong = self.make_release(state_root=str(self.project / "process-admission"))
        self.write_release(wrong)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "RELEASE_STATE_ROOT_OUTSIDE_PROJECT_ARTEFACTS")
        self.assertEqual(len(self.fake.calls), 1,
                         "the refused ticket must not start a process")
        self.assertFalse((self.project / "process-admission").exists(),
                         "the refused ticket must not create another authority")

    def test_proc0_03_existing_capture_and_unsafe_basenames_are_refused(self):
        (self.recorder_dir / "capture-a.exit").write_text("0\n")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "CAPTURE_ALREADY_EXISTS")
        self.assertEqual(self.fake.calls, [])

        for suffix in (".inputs.json", ".cmd.json", ".txt", ".exit", ".result.json", ".claim.json"):
            path = self.recorder_dir / ("capture-c" + suffix)
            if not path.exists():
                path.write_text("x\n")
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
            self.assertEqual(code, 2, suffix)
            self.assertEqual(payload["reason"], "CAPTURE_ALREADY_EXISTS", suffix)
            path.unlink()
        self.assertEqual(self.fake.calls, [])

        for unsafe in ["../escape", "a/b", "with.dot", "with space", "uniçode", "."]:
            broken = self.make_release()
            broken["capture_allocations"][0]["basename"] = unsafe
            self.write_release(broken)
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
            self.assertEqual(code, 2, unsafe)
            self.assertIn(payload["reason"], (
                "CAPTURE_BASENAME_INVALID", "CAPTURE_BASENAME_NOT_ASCII",
                "CAPTURE_BASENAME_EMPTY", "RELEASE_CAPTURE_ALLOCATION_FIELD_MISSING",
                "RELEASE_CAPTURE_ALLOCATION_BASENAME_INVALID",
            ), unsafe)
        self.assertEqual(self.fake.calls, [])

    def test_proc0_04_a_second_client_finds_the_slot_busy(self):
        state = run_delivery.read_authority_state(self.authority) or run_delivery.initial_state()
        state["slot"] = self.seeded_slot("RUNNING")
        state["phase"] = "RUNNING"
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "RUN_IN_FLIGHT"
        # A live slot belongs to the binding that is in force now.
        state["bound_release_sha256"] = self.release_sha
        state["bound_owner_task"] = self.owner_task
        state["generation"] = 1
        run_delivery.commit_event(self.authority, state, "seed-running")

        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "RUN_SLOT_BUSY")
        self.assertEqual(self.fake.calls, [], "a contended slot must not start a second process")

        lock = self.authority / "lock"
        lock.write_text("{\"pid\": 1}")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED")
        self.assertTrue(lock.exists(), "an unknown lock is never deleted")

    def test_proc0_05_the_write_lease_identity_is_enforced(self):
        code, payload = self.cli("begin-write")
        self.assertEqual(code, 0)
        nonce = payload["nonce"]

        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "WRITE_LEASE_HOLDS_NO_RUN")

        code, payload = self.cli("rebind")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "WRITE_LEASE_OPEN_REBIND_REJECTED")

        code, payload = self.cli("begin-write")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "WRITE_LEASE_ALREADY_HELD")

        code, payload = self.cli("end-write", "--nonce", "nonce-wrong", "--generation", "1")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "WRITE_LEASE_NONCE_MISMATCH")

        code, payload = self.cli("end-write", "--nonce", nonce, "--generation", "7")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "WRITE_LEASE_GENERATION_MISMATCH")

        code, payload = self.cli("end-write", "--nonce", nonce, "--generation", "1",
                                 owner_task="another-owner")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "OWNER_TASK_MISMATCH")

        code, payload = self.cli("end-write", "--nonce", nonce, "--generation", "1")
        self.assertEqual(code, 0)
        self.assertEqual(payload["blocked_reason"], "STALE_PIN_AFTER_AUTHORIZED_SOURCE_CHANGE")
        state = self.state()
        self.assertIsNone(state["write_lease"])
        self.assertEqual(state["admission"], "BLOCKED")

    def test_proc0_06_unknown_state_blocks_and_locks_are_never_removed(self):
        state = run_delivery.read_authority_state(self.authority) or run_delivery.initial_state()
        state["slot"] = self.seeded_slot("UNKNOWN")
        state["phase"] = "UNKNOWN"
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY"
        # A live slot belongs to the binding that is in force now.
        state["bound_release_sha256"] = self.release_sha
        state["bound_owner_task"] = self.owner_task
        state["generation"] = 1
        run_delivery.commit_event(self.authority, state, "seed-unknown")

        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY")
        self.assertEqual(self.fake.calls, [])

        code, payload = self.cli("rebind")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY")

        code, payload = self.cli("begin-write")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY")

        state = self.state()
        self.assertEqual(state["slot"]["phase"], "UNKNOWN")
        self.assertEqual(state["admission"], "BLOCKED")

    def test_proc0_06_a_missing_wrapper_epoch_never_spawns(self):
        with mock.patch.object(run_delivery, "read_boot_id",
                               side_effect=OSError("boot id unavailable")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "WRAPPER_EPOCH_INCOMPLETE_NO_SPAWN")
        self.assertEqual(self.fake.calls, [], "no process may start without a complete epoch")

    def test_proc0_07_status_never_claims_the_epoch_is_gone(self):
        slot = {
            "recorder_pid": 999999, "recorder_start_ticks": 5, "recorder_pgid": 999999,
            "recorder_sid": 999999, "boot_id": "0" * 32,
        }
        with mock.patch.object(run_delivery, "read_proc_identity", side_effect=OSError("gone")):
            observation = run_delivery.observe_epoch(slot)
        self.assertFalse(observation["pid_entry_readable"])
        self.assertIn("not evidence", observation["conclusion"])

        with mock.patch.object(run_delivery, "read_proc_identity",
                               return_value={"pid": 999999, "state": "S", "ppid": 1,
                                             "pgid": 1, "sid": 1, "start_ticks": 6}):
            observation = run_delivery.observe_epoch(slot)
        self.assertFalse(observation["start_ticks_match"])
        self.assertIn("neither liveness nor exit", observation["conclusion"])

    def test_proc0_08_popen_failure_has_no_child(self):
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError("cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD")
        state = self.state()
        self.assertEqual(state["slot"]["resource_status"], "NO_CHILD")
        self.assertEqual(state["admission"], "BLOCKED")
        self.assertFalse(self.fake.wait_called, "no child means no wait")

    def test_proc0_08_a_log_close_failure_after_the_child_keeps_the_wait(self):
        """A close error after the child exists is never a NO CHILD case."""
        real_open = builtins.open

        class BadClose:
            def __init__(self, handle):
                self.handle = handle

            def __getattr__(self, name):
                return getattr(self.handle, name)

            def close(self):
                raise OSError("close failed")

        def fake_open(file, mode="r", *args, **kwargs):
            handle = real_open(file, mode, *args, **kwargs)
            if "w" in mode and str(file).endswith(".recorder.log"):
                # The fault leaves this handle open: the fixture owns it.
                self.register_fault_handle(handle)
                return BadClose(handle)
            return handle

        with mock.patch("builtins.open", fake_open):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertTrue(self.fake.wait_called, "the owner of a returned child must wait")
        state = self.state()
        self.assertNotEqual(state["slot"]["resource_status"], "NO_CHILD")
        self.assertEqual(len(self.fake.calls), 1, "the child is started exactly once")

    def test_proc0_08_an_unverified_recorder_epoch_still_waits_but_blocks(self):
        with mock.patch.object(run_delivery, "read_identity_after_session",
                               return_value=(None, {"detail": "vanished"})):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertTrue(self.fake.wait_called, "the owner of a returned child must wait")
        self.assertEqual(payload["resource_status"], "UNKNOWN")
        self.assertEqual(payload["admission"], "BLOCKED")
        self.assertFalse(payload["recorder_epoch_verified"])

    def test_proc0_09_cancel_only_records_a_request(self):
        gate = threading.Event()
        running_persisted = threading.Event()
        self.fake.wait_gate = gate
        real_commit = run_delivery.commit_event

        def commit_and_signal(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-running":
                running_persisted.set()
            return result

        holder = {}

        def worker():
            try:
                holder["result"] = run_delivery.command_run(self.run_args())
            except run_delivery.AdmissionError as error:
                holder["result"] = {"status": "REJECTED", "reason": error.reason}
            except Exception as error:
                holder["error"] = repr(error)

        with mock.patch.object(run_delivery, "commit_event", commit_and_signal):
            thread = threading.Thread(target=worker, daemon=True)
            thread.start()
            try:
                self.assertTrue(running_persisted.wait(20),
                                "the run must reach a persisted RUNNING state")
                state = self.state()
                self.assertEqual(state["slot"]["phase"], "RUNNING")
                self.assertEqual(state["admission"], "BLOCKED")
                # The signal above is raised inside the running transaction, so
                # the runner still holds the authority lock at that point and a
                # cancel would contend with it.  The cancel therefore waits for
                # the moment the owner really waits for its child: that is
                # after the lock was released and before the child returns.
                self.assertTrue(self.fake.wait_entered.wait(20),
                                "the owner must reach the wait of its child")
                self.assertFalse((self.authority / "lock").exists(),
                                 "the running transaction released the authority lock")
                self.assertTrue(thread.is_alive(),
                                "the run is still in flight while it waits")

                code, payload = self.cli("request-cancel", "--run-id", "run-a")
                self.assertEqual(code, 0, payload)
                self.assertEqual(payload["result"], "CANCEL_REQUESTED")

                state = self.state()
                self.assertTrue(state["cancel_requested"], "the request is sticky")
                self.assertEqual(state["slot"]["phase"], "RUNNING",
                                 "a request must not release the in-flight slot")
                self.assertTrue(state["slot"]["cancel_requested"])

                code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
                self.assertEqual(code, 2, payload)
                self.assertEqual(payload["reason"], "RUN_SLOT_BUSY")
                self.assertEqual(len(self.fake.calls), 1,
                                 "a cancel request must not free the slot for another run")
            finally:
                gate.set()
                thread.join(20)
        self.assertFalse(thread.is_alive(), "the worker thread must be finished")
        self.assertIsNone(holder.get("error"),
                          "the background run raised: %s" % holder.get("error"))

        result = holder["result"]
        self.assertTrue(result.get("cancel_requested"), "the terminal record keeps the request")
        self.assertEqual(result["resource_status"], "CLEAN")
        self.assertEqual(self.fake.waits, 1, "the owner waited for its child exactly once")

        code, payload = self.cli("request-cancel", "--run-id", "run-a")
        self.assertEqual(code, 0, payload)
        self.assertEqual(payload["result"], "ALREADY_TERMINAL")

    def test_proc0_10_metadata_and_resource_state_are_separate(self):
        self.fake.inner_exit = 7
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["metadata_ok"])
        self.assertEqual(payload["resource_status"], "CLEAN")
        self.assertEqual(payload["blocked_reason"], "TERMINAL_WITH_INVALID_METADATA")

    def test_proc0_10_the_inner_and_outer_exit_domains_stay_separate(self):
        release = self.make_release()
        release["commands"]["direct"]["expected_inner_exit"] = -15
        release["case_bindings"]["PROC0-13"]["required_evidence"][0]["expected_inner_exit"] = -15
        self.write_release(release)
        self.fake.inner_exit = -15
        self.fake.outer_returncode = 241
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(payload["inner_exit"], -15)
        self.assertEqual(payload["recorder_wait_returncode"], 241)
        self.assertTrue(payload["metadata_ok"])

    def test_proc0_10_a_recorder_killed_by_a_signal_is_never_decoded(self):
        self.fake.inner_exit = 0
        self.fake.outer_returncode = -15
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertFalse(payload["metadata_ok"])
        problems = [row.get("problem") for row in payload["metadata_problems"]]
        self.assertIn("recorder_terminated_by_signal", problems)

    def test_proc0_11_source_drift_during_the_run_is_saved(self):
        def mutate():
            (self.project / "src" / "app.py").write_text("# changed while the run was live\n")

        self.fake.mutate = mutate
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertFalse(payload["metadata_ok"])
        self.assertTrue(payload["source_drift"])
        self.assertEqual(payload["blocked_reason"], "TERMINAL_WITH_INVALID_METADATA")

    def test_proc0_12_a_live_group_member_keeps_the_slot_unknown(self):
        with mock.patch.object(run_delivery, "scan_group_members",
                               return_value=([{"pid": 555, "state": "S", "start_ticks": 3}], 0, 0)):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(payload["resource_status"], "DIRTY")
        self.assertEqual(payload["admission"], "BLOCKED")
        self.assertEqual(payload["blocked_reason"], "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY")

        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY")
        self.assertEqual(len(self.fake.calls), 1, "an unknown slot must not start another process")

    def test_proc0_12_an_undeterminable_group_is_never_signed_clean(self):
        with mock.patch.object(run_delivery, "scan_group_members", return_value=([], 0, 2)):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(payload["resource_status"], "UNKNOWN")
        self.assertEqual(payload["undeterminable_proc_entries"], 2)
        self.assertEqual(payload["admission"], "BLOCKED")

    def test_proc0_13_each_exit_is_bound_to_its_own_run(self):
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        self.assertTrue(payload["metadata_ok"])
        self.assertEqual(payload["inner_exit"], 0)
        self.assertEqual(payload["admission"], "READY")
        self.assertFalse(payload["business_acceptance"])

        self.fake.inner_exit = 1
        self.fake.log_text = "TOOL_HELPER_EXPECTED_FAILURE" + chr(10)
        code, payload = self.cli("run", "--command-id", "direct-fail", "--run-id", "run-b")
        self.assertEqual(code, 0)
        self.assertEqual(payload["inner_exit"], 1)
        self.assertTrue(payload["metadata_ok"])
        self.assertFalse(payload["business_acceptance"],
                         "a non-zero expected exit is never an automatic pass")

        credential = self.credential_of(payload)
        self.assertTrue(credential["case_qualified"])
        self.assertEqual(credential["case_id"], "PROC0-13")
        self.assertEqual(credential["command_id"], "direct-fail")
        self.assertEqual(credential["capture_basename"], "capture-b")
        self.assertEqual(credential["run_id"], "run-b")
        self.assertEqual(credential["assertion"], "TOOL_HELPER_EXPECTED_FAILURE")
        self.assertTrue(credential["cleanup"]["verified"])
        self.assertTrue(credential["case_passed"])

        sidecar = json.loads(Path(payload["sidecar_path"]).read_text())
        self.assertEqual(sidecar["command_id"], "direct-fail")
        self.assertEqual(sidecar["capture_basename"], "capture-b")
        self.assertEqual(sidecar["run_id"], "run-b")
        self.assertEqual(sidecar["recorder_wait_returncode"], 1)
        receipt = json.loads(Path(payload["receipt_path"]).read_text())
        self.assertEqual(receipt["event_id"], payload["terminal_event_id"])
        self.assertEqual(receipt["sequence"], payload["terminal_sequence"])

    def test_proc0_13_a_slot_of_another_run_cannot_lend_its_assertion(self):
        self.fake.inner_exit = 1
        self.fake.log_text = "TOOL_HELPER_EXPECTED_FAILURE" + chr(10)
        code, payload = self.cli("run", "--command-id", "direct-fail", "--run-id", "run-d")
        self.assertEqual(code, 0)
        credential = self.credential_of(payload)
        self.assertFalse(credential["case_qualified"])
        self.assertNotIn("assertion", credential)
        self.assertNotIn("case_id", credential)
        self.assertFalse(credential["case_passed"])
        self.assertEqual(credential["command_id"], "direct-fail")
        self.assertEqual(credential["capture_basename"], "capture-d")
        self.assertEqual(credential["run_id"], "run-d")
        self.assertEqual(credential["resource_status"], "CLEAN")
        self.assertEqual(payload["resource_status"], "CLEAN")

    def test_proc0_13_a_slot_of_another_command_cannot_lend_its_assertion(self):
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 0)
        credential = self.credential_of(payload)
        self.assertFalse(credential["case_qualified"])
        self.assertNotIn("assertion", credential)
        self.assertNotIn("case_id", credential)
        self.assertFalse(credential["case_passed"])
        self.assertEqual(credential["command_id"], "direct")
        self.assertEqual(credential["capture_basename"], "capture-c")

    def test_proc0_16_a_capture_is_never_overwritten_and_rebind_is_exact(self):
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        before = (self.recorder_dir / "capture-a.exit").read_bytes()

        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "CAPTURE_ALREADY_EXISTS")
        self.assertEqual((self.recorder_dir / "capture-a.exit").read_bytes(), before)

        second = self.make_release(release_id="PROC0_TEST_RELEASE_2", generation=2)
        self.write_release(second)
        code, payload = self.cli("rebind")
        self.assertEqual(code, 0)
        self.assertEqual(payload["admission"], "READY")
        state = self.state()
        self.assertEqual(state["release_id"], "PROC0_TEST_RELEASE_2")
        self.assertTrue(state["history"], "the old run result is never overwritten")
        self.assertEqual(state["history"][0]["capture_basename"], "capture-a")

    def test_proc0_16_two_tickets_share_one_authority(self):
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        bound = self.state()["bound_release_sha256"]

        other = self.make_release(
            release_id="PROC0_TEST_RELEASE_B", generation=2,
            state_root=str(self.project / "var" / "process-admission" / "ticket-b"))
        self.write_release(other)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "RELEASE_NOT_BOUND_TO_AUTHORITY")
        self.assertEqual(len(self.fake.calls), 1, "a second ticket must not start a second process")
        self.assertEqual(self.state()["bound_release_sha256"], bound,
                         "the authority is the same whatever artefact root a ticket names")

        code, payload = self.cli("rebind")
        self.assertEqual(code, 0)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 0, "only an explicit rebind makes the new ticket the bound one")

    def test_proc0_16_a_state_change_during_the_preflight_refuses_the_late_client(self):
        real_verify = run_delivery.verify_recorded_source

        def verifying_then_committing(root, release):
            result = real_verify(root, release)
            state = run_delivery.read_authority_state(self.authority) or run_delivery.initial_state()
            state = dict(state)
            state["history"] = list(state.get("history") or []) + [{"run_id": "other"}]
            run_delivery.commit_event(self.authority, state, "interleaved-write", {})
            return result

        with mock.patch.object(run_delivery, "verify_recorded_source",
                               verifying_then_committing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "STATE_CHANGED_DURING_PREFLIGHT")
        self.assertEqual(self.fake.calls, [], "a late client must not start a process")

    def test_a_failed_running_persist_blocks_the_admission(self):
        """A run-running persist failure is recorded and never admits the run."""
        real_commit = run_delivery.commit_event

        def failing_persist(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            if action == "run-running":
                raise run_delivery.AdmissionError("STATE_REPLACE_FAILED", {})
            return real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)

        with mock.patch.object(run_delivery, "commit_event", failing_persist):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"])
        self.assertFalse(payload["identity_persist"]["persisted"])
        self.assertEqual(payload["identity_persist"]["reason"], "STATE_REPLACE_FAILED")
        self.assertEqual(payload["identity_persist_error"], payload["identity_persist"])
        self.assertEqual(payload["resource_status"], "UNKNOWN")
        self.assertFalse(payload["metadata_ok"])
        self.assertTrue(any(problem.get("problem") == "recorder_epoch_not_persisted"
                            for problem in payload["metadata_problems"]))
        self.assertEqual(payload["admission"], "BLOCKED")
        self.assertIsNone(payload["admitted_event_id"], "no admission event is published")
        self.assertTrue(self.fake.wait_called, "the owner still waits for its child")
        state = self.state()
        self.assertEqual(state["admission"], "BLOCKED")
        receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        if receipt.exists():
            receipt_payload = json.loads(receipt.read_text())
            self.assertNotEqual(receipt_payload.get("resource_status"), "CLEAN",
                                "the receipt never claims a settled qualification")
        self.assertEqual(len(self.fake.calls), 1)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(len(self.fake.calls), 1, "a later run starts no second child")

    def test_a_raw_running_persist_error_is_recorded_and_blocks_the_admission(self):
        """A raw OSError from the persist is recorded as RAW_ and blocks the admission."""
        real_commit = run_delivery.commit_event

        def failing_persist(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            if action == "run-running":
                raise OSError("raw write failure")
            return real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)

        with mock.patch.object(run_delivery, "commit_event", failing_persist):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"])
        self.assertFalse(payload["identity_persist"]["persisted"])
        self.assertEqual(payload["identity_persist"]["reason"], "RAW_OSError")
        self.assertEqual(payload["resource_status"], "UNKNOWN")
        self.assertFalse(payload["metadata_ok"])
        self.assertEqual(payload["admission"], "BLOCKED")
        self.assertIsNone(payload["admitted_event_id"], "no admission event is published")
        self.assertTrue(self.fake.wait_called, "the owner still waits for its child")
        self.assertEqual(len(self.fake.calls), 1)

    def test_the_first_run_binds_the_approved_release_once(self):
        """A really absent authority adopts the ticket once, in the STARTING commit."""
        release = self.make_release(generation=6)
        self.write_release(release)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        self.assertEqual(len(self.fake.calls), 1, "the first run starts exactly one child")
        self.assertTrue(self.fake.wait_called, "the owner of the returned child waits")
        state = self.state()
        self.assertEqual(state["bound_release_sha256"], self.release_sha)
        self.assertEqual(state["bound_owner_task"], self.owner_task)
        self.assertEqual(state["generation"], 6)
        self.assertEqual(state["slot"]["release_sha256"], self.release_sha)
        self.assertEqual(state["admission"], "READY",
                         "a complete commit publishes the target admission")
        self.assertTrue(payload["identity_persist"]["persisted"],
                        "a complete run persists its running state")
        self.assertEqual(payload["resource_status"], "CLEAN")
        self.assertTrue(payload["admitted"])
        code, status_payload = self.cli("status")
        self.assertEqual(status_payload["admission"], "READY",
                         "a fully committed authority is executable")
        self.assertFalse(status_payload["pending_audit"])

    def test_a_bound_authority_with_another_generation_is_refused(self):
        """A bound authority keeps its generation: a mismatch starts nothing."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        state = self.state()
        state["generation"] = 99
        run_delivery.commit_event(self.authority, state, "seed-generation")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "GENERATION_MISMATCH")
        self.assertEqual(len(self.fake.calls), 1, "a refused generation starts no second process")
        self.assertEqual(self.state()["generation"], 99,
                         "the generation of a bound authority is never overwritten")

    def test_an_existing_unbound_authority_is_never_a_fresh_project(self):
        """An authority without a binding is refused, never silently adopted."""
        run_delivery.commit_event(self.authority, run_delivery.initial_state(), "seed-unbound")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "RELEASE_NOT_BOUND_TO_AUTHORITY")
        self.assertEqual(self.fake.calls, [], "an unbound authority starts no process")
        self.assertIsNone(self.state()["bound_release_sha256"],
                          "an existing authority is never adopted by a fresh ticket")

    def test_another_owner_cannot_reset_the_bound_authority(self):
        """The bound owner belongs to the binding: another owner starts nothing."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        bound = self.state()["bound_release_sha256"]
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c",
                                 owner_task="another-owner")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "OWNER_TASK_MISMATCH")
        self.assertEqual(len(self.fake.calls), 1, "another owner starts no second process")
        self.assertEqual(self.state()["bound_release_sha256"], bound,
                         "the bound release of the authority is not reset")

    def test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event(self):
        """A journal failure after the child exists keeps the owner responsible for it."""
        waits = {"n": 0}
        real_popen = self.fake.popen

        def counting_popen(*args, **kwargs):
            child = real_popen(*args, **kwargs)
            real_wait = child.wait

            def counted():
                waits["n"] += 1
                return real_wait()

            child.wait = counted
            return child

        guarded_open, guarded_replace, guarded_sync, seen = self.guard_state_writes(
            "run-running", "journal")
        with mock.patch.object(run_delivery.subprocess, "Popen", counting_popen), \
                mock.patch("builtins.open", guarded_open):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "a run whose terminal event cannot be committed is not admitted")
        self.assertEqual(payload["status"], "NOT_ADMITTED")
        self.assertFalse(payload["admitted"])
        self.assertEqual(seen["failed"], ["run-running"],
                         "the journal failure was the run-running one and no other")
        self.assertEqual(len(self.fake.calls), 1, "the child is started exactly once")
        self.assertEqual(waits["n"], 1,
                         "the original owner waits for the returned child exactly once")
        self.assertIsNone(payload["receipt_path"], "no terminal receipt is written for it")
        self.assertEqual(payload["identity_persist_error"]["reason"],
                         "JOURNAL_APPEND_FAILED_PENDING_AUDIT",
                         "the run-running journal is the one that failed")
        self.assertEqual(payload["terminal_persist_error"]["reason"],
                         "LOCK_HELD_UNRECOGNISED",
                         "the retained barrier lock stops the terminal transaction "
                         "before it reaches the pending audit")
        state = self.state()
        self.assertTrue(state["pending_audit"], "the unfinished event stays pending")
        self.assertEqual(state["pending_event"]["action"], "run-running")
        self.assert_authority_is_not_executable(state)
        pending_event_id = state["pending_event"]["event_id"]

        journal_before = run_delivery.read_journal(self.authority)
        lock_before = (self.authority / "lock").read_bytes()
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED",
                         "the pending audit keeps the barrier, so the next entry hits the lock")
        self.assertEqual(len(self.fake.calls), 1, "a later event starts no second child")
        self.assertEqual(waits["n"], 1, "a later event waits for nothing")
        state = self.state()
        self.assertTrue(state["pending_audit"], "the pending audit is untouched")
        self.assertEqual(state["pending_event"]["event_id"], pending_event_id,
                         "a later event never clears the pending event")
        self.assertEqual((self.authority / "lock").read_bytes(), lock_before,
                         "the retained lock is not replaced")
        self.assertEqual(run_delivery.read_journal(self.authority), journal_before,
                         "the refused entry commits nothing")

    def test_the_starting_reservation_that_cannot_be_committed_starts_no_child(self):
        """A reservation that cannot be committed starts no child and waits for none."""
        guarded_open, guarded_replace, guarded_sync, seen = self.guard_state_writes(
            "run-starting", "final")
        with mock.patch("builtins.open", guarded_open):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "STATE_FINALIZE_FAILED_PENDING_AUDIT")
        self.assertEqual(seen["failed"], ["run-starting"],
                         "the injected stage was the run-starting finalize")
        self.assertEqual(self.fake.calls, [], "an uncommitted reservation starts no child")
        self.assertFalse(self.fake.wait_called, "there is no child to wait for")
        state = self.state()
        self.assertTrue(state["pending_audit"], "the unfinished event stays pending")
        self.assertEqual(state["pending_event"]["action"], "run-starting")
        self.assert_authority_is_not_executable(state)

        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED",
                         "the retained barrier blocks the next entry")
        self.assertEqual(self.fake.calls, [], "a later event starts no child either")

    def test_a_terminal_journal_failure_leaves_no_receipt_and_no_admission(self):
        """The terminal event is not admitted when its journal append fails."""
        waits = {"n": 0}
        real_popen = self.fake.popen

        def counting_popen(*args, **kwargs):
            child = real_popen(*args, **kwargs)
            real_wait = child.wait

            def counted():
                waits["n"] += 1
                return real_wait()

            child.wait = counted
            return child

        guarded_open, guarded_replace, guarded_sync, seen = self.guard_state_writes(
            "run-terminal", "journal")
        with mock.patch.object(run_delivery.subprocess, "Popen", counting_popen), \
                mock.patch("builtins.open", guarded_open):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["status"], "NOT_ADMITTED")
        self.assertFalse(payload["admitted"])
        self.assertEqual(seen["failed"], ["run-terminal"], "the terminal journal was the target")
        self.assertEqual(payload["terminal_persist_error"]["reason"],
                         "JOURNAL_APPEND_FAILED_PENDING_AUDIT")
        self.assertIsNone(payload["receipt_path"], "no terminal receipt for an uncommitted terminal")
        receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        self.assertFalse(receipt.exists(), "no terminal receipt file is written")
        self.assertEqual(len(self.fake.calls), 1)
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        state = self.state()
        self.assertTrue(state["pending_audit"], "the unfinished event stays pending")
        self.assertEqual(state["pending_event"]["action"], "run-terminal")
        self.assert_authority_is_not_executable(state)

        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED",
                         "the retained barrier blocks the next entry")
        self.assertEqual(len(self.fake.calls), 1, "a later event starts no second child")

    def test_a_cancel_journal_failure_keeps_the_in_flight_owner_responsible(self):
        """A cancel whose journal fails leaves the in-flight owner waiting for its child.

        The child here is the FakeRecorder mock, started by the production
        command_run inside a real thread.  What is under test is the owner's
        responsibility for the child it has already got, not a kernel child.
        """
        gate = threading.Event()
        self.fake.wait_gate = gate
        waits = {"n": 0}
        wait_entered = threading.Event()
        real_popen = self.fake.popen

        def counting_popen(*args, **kwargs):
            child = real_popen(*args, **kwargs)
            real_wait = child.wait

            def counted():
                waits["n"] += 1
                # The production wait is called after the authority lock is
                # released, so this point proves both facts at once.
                wait_entered.set()
                return real_wait()

            child.wait = counted
            return child

        guarded_open, guarded_replace, guarded_sync, seen = self.guard_state_writes(
            "request-cancel", "journal")
        holder = {}

        def worker():
            try:
                holder["result"] = run_delivery.command_run(self.run_args())
            except run_delivery.AdmissionError as error:
                holder["result"] = {"status": "REJECTED", "reason": error.reason}

        with mock.patch.object(run_delivery.subprocess, "Popen", counting_popen), \
                mock.patch("builtins.open", guarded_open):
            thread = threading.Thread(target=worker, daemon=True)
            thread.start()
            try:
                self.assertTrue(wait_entered.wait(20),
                                "the owner must have entered the wait for its child")
                state = run_delivery.read_authority_state(self.authority)
                self.assertIsNotNone(state)
                self.assertEqual((state.get("slot") or {}).get("phase"), "RUNNING",
                                 "the run reached a persisted RUNNING state")
                self.assertFalse(state.get("pending_audit"))
                self.assertFalse((self.authority / run_delivery.LOCK_FILENAME).exists(),
                                 "the short lock is released before the owner waits")
                self.assertEqual(len(self.fake.calls), 1,
                                 "the child is started before the cancel request")

                code, payload = self.cli("request-cancel", "--run-id", "run-a")
                self.assertEqual(code, 2)
                self.assertEqual(payload["reason"], "JOURNAL_APPEND_FAILED_PENDING_AUDIT")
                self.assertEqual(seen["failed"], ["request-cancel"], "the cancel journal was the target")
                state = self.state()
                self.assertTrue(state["pending_audit"], "the unfinished event stays pending")
                self.assertEqual(state["pending_event"]["action"], "request-cancel")
                self.assert_authority_is_not_executable(state)
                pending_event_id = state["pending_event"]["event_id"]
            finally:
                gate.set()
                # The mocked wait is bounded, so the same owner finishes on
                # its own: the join is exact and no thread outlives this test.
                thread.join()
        self.assertFalse(thread.is_alive(), "the worker thread must be finished")
        result = holder["result"]
        self.assertIn("resource_status", result,
                      "the run returned its own facts; an unknown thread is not CLEAN")
        self.assertFalse(result.get("admitted", False),
                         "a run whose terminal event is refused is not admitted")
        self.assertEqual(len(self.fake.calls), 1, "no second child is started")
        self.assertEqual(waits["n"], 1,
                         "the original owner waits for the returned child exactly once")
        state = self.state()
        self.assertEqual(state["pending_event"]["event_id"], pending_event_id,
                         "the later terminal event never clears the pending event")
        self.assertEqual(state["pending_event"]["action"], "request-cancel")

    def test_the_admission_is_published_after_the_receipt_binds_the_terminal_event(self):
        """The receipt binds the committed terminal event; only then is READY published."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        self.assertTrue(payload["admitted"])
        self.assertEqual(payload["admission"], "READY")
        receipt = json.loads(Path(payload["receipt_path"]).read_text())
        self.assertEqual(receipt["event_id"], payload["terminal_event_id"])
        self.assertEqual(receipt["sequence"], payload["terminal_sequence"])
        self.assertNotEqual(payload["admitted_event_id"], payload["terminal_event_id"],
                            "the terminal event is never swapped for the publish event")
        self.assertIsNone(payload["publish_error"])
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions)
        self.assertIn("run-admitted", actions)
        self.assertEqual(self.state()["admission"], "READY")

    def test_a_receipt_failure_leaves_the_authority_blocked_and_starts_no_second_child(self):
        """A receipt that cannot be written is not admitted and keeps the authority blocked."""
        with mock.patch.object(run_delivery.os, "fdopen",
                               side_effect=OSError(5, "receipt stream refused")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["status"], "NOT_ADMITTED")
        self.assertFalse(payload["admitted"])
        self.assertIsNone(payload["receipt_path"])
        self.assertIsNotNone(payload["receipt_error"])
        self.assertEqual(payload["receipt_error"]["reason"], "RECEIPT_WRITE_FAILED")
        self.assertIsNone(payload["admitted_event_id"])
        state = self.state()
        self.assertEqual(state["admission"], "BLOCKED")
        self.assertEqual(state["blocked_reason"], "RECEIPT_PENDING")
        self.assertFalse(state["pending_audit"],
                         "the terminal event was committed; only the receipt failed")
        self.assert_authority_is_not_executable(state)
        self.assertEqual(len(self.fake.calls), 1, "only the first run started a child")

        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(len(self.fake.calls), 1, "a blocked authority starts no second child")

    def test_a_publish_refused_before_the_commit_keeps_the_receipt_and_the_blocked_authority(self):
        """A publish refused at its entry leaves the receipt and the blocked authority.

        This is the honest entry layer: the publish transaction is not even
        started.  The failure inside the commit itself is covered by
        test_a_publish_that_fails_inside_the_commit.
        """
        real_commit = run_delivery.commit_event

        def failing_publish(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            if action == "run-admitted":
                raise run_delivery.AdmissionError("PUBLISH_FAILED", {})
            return real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)

        with mock.patch.object(run_delivery, "commit_event", failing_publish):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["status"], "NOT_ADMITTED")
        self.assertFalse(payload["admitted"])
        self.assertEqual(payload["publish_error"]["reason"], "PUBLISH_FAILED")
        receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        self.assertTrue(receipt.exists(), "the receipt written before the publish stays")
        state = self.state()
        self.assertEqual(state["admission"], "BLOCKED")
        self.assertEqual(state["blocked_reason"], "RECEIPT_PENDING")
        self.assertFalse(state["pending_audit"], "the failed publish leaves no pending behind")
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions)
        self.assertNotIn("run-admitted", actions,
                         "a refused publish writes no admission event")
        self.assert_authority_is_not_executable(state)

    def test_a_publish_that_fails_inside_the_commit_keeps_the_pending_audit(self):
        """A journal failure inside the publish leaves the pending audit in place."""
        waits = {"n": 0}
        real_popen = self.fake.popen

        def counting_popen(*args, **kwargs):
            child = real_popen(*args, **kwargs)
            real_wait = child.wait

            def counted():
                waits["n"] += 1
                return real_wait()

            child.wait = counted
            return child

        guarded_open, guarded_replace, guarded_sync, seen = self.guard_state_writes(
            "run-admitted", "journal")
        with mock.patch.object(run_delivery.subprocess, "Popen", counting_popen), \
                mock.patch("builtins.open", guarded_open):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["status"], "NOT_ADMITTED")
        self.assertFalse(payload["admitted"])
        self.assertEqual(seen["failed"], ["run-admitted"], "the publish journal was the target")
        self.assertEqual(payload["publish_error"]["reason"],
                         "JOURNAL_APPEND_FAILED_PENDING_AUDIT")
        receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        self.assertTrue(receipt.exists(), "the receipt written before the publish stays")
        state = self.state()
        self.assertEqual(state["admission"], "BLOCKED")
        self.assertTrue(state["pending_audit"], "the unfinished publish stays pending")
        self.assertEqual(state["pending_event"]["action"], "run-admitted")
        pending_event_id = state["pending_event"]["event_id"]
        self.assert_authority_is_not_executable(state)
        self.assertEqual(len(self.fake.calls), 1, "the child is started exactly once")
        self.assertEqual(waits["n"], 1,
                         "the original owner waits for the returned child exactly once")

        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED",
                         "the retained barrier blocks the next entry")
        self.assertEqual(len(self.fake.calls), 1, "a later run starts no second child")
        self.assertEqual(self.state()["pending_event"]["event_id"], pending_event_id,
                         "the pending publish is never cleared by a later event")

    def test_the_per_run_receipt_is_created_once_and_never_overwritten(self):
        """The receipt path is taken once: a second write is refused, the file stays."""
        root = self.root / "receipt-artefact"
        args = (root, "run-a", "direct", "capture-a", "evt-1", 3,
                "0" * 64, {}, None, None, None, None, 0, 0, "CLEAN", {})
        # The writer returns the path of the receipt and the digest of the
        # bytes that it built: the value is unpacked explicitly and the
        # digest is the digest of the file that is really on the disk.
        first_path, first_producer_sha = run_delivery._write_receipt(*args)
        self.assertTrue(first_path.is_file())
        content = first_path.read_bytes()
        self.assertEqual(first_producer_sha, run_delivery.sha256_bytes(content),
                         "the digest of the producer is the digest of the bytes on disk")
        refused = None
        try:
            run_delivery._write_receipt(*args)
        except run_delivery.AdmissionError as error:
            refused = error
        self.assertIsNotNone(refused, "a second receipt for the same run is refused")
        self.assertEqual(refused.reason, "RECEIPT_ALREADY_EXISTS")
        self.assertEqual(first_path.read_bytes(), content,
                         "the existing receipt is never overwritten")

    def test_a_failed_receipt_write_keeps_the_file_and_blocks_the_next_one(self):
        """A receipt that could not be written completely stays and blocks the path."""
        root = self.root / "receipt-artefact"
        args = (root, "run-b", "direct", "capture-b", "evt-2", 4, "0" * 64, {},
                None, None, None, None, 0, 0, "CLEAN", {})
        failed = None
        with mock.patch.object(run_delivery.os, "fsync", side_effect=OSError(5, "fsync refused")):
            try:
                run_delivery._write_receipt(*args)
            except run_delivery.AdmissionError as error:
                failed = error
        self.assertIsNotNone(failed, "a receipt whose fsync fails is not a success")
        self.assertEqual(failed.reason, "RECEIPT_WRITE_FAILED")
        path = root / run_delivery.RECEIPTS_DIRNAME / "run-b.json"
        self.assertTrue(path.exists(), "the failed receipt stays, it is never deleted")
        refused = None
        try:
            run_delivery._write_receipt(*args)
        except run_delivery.AdmissionError as error:
            refused = error
        self.assertIsNotNone(refused)
        self.assertEqual(refused.reason, "RECEIPT_ALREADY_EXISTS",
                         "the kept file blocks the next write")

    def test_a_publish_does_not_overwrite_an_event_that_came_in_between(self):
        """An authority that changed after the receipt is never overwritten by the publish."""
        real_receipt = run_delivery._write_receipt

        def receipt_then_interleave(*args, **kwargs):
            # The value of the writer is passed through unchanged: the path
            # and the digest of the bytes that it built.
            path, producer_sha = real_receipt(*args, **kwargs)
            state = run_delivery.read_authority_state(self.authority) or run_delivery.initial_state()
            state = dict(state)
            state["history"] = list(state.get("history") or []) + [{"run_id": "other"}]
            run_delivery.commit_event(self.authority, state, "interleaved-write", {})
            return path, producer_sha

        with mock.patch.object(run_delivery, "_write_receipt", receipt_then_interleave):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"])
        self.assertEqual(payload["publish_error"]["reason"], "PUBLICATION_EVENT_INTRUDER",
                         "an interleaved write is not an allowed late cancel")
        state = self.state()
        self.assertEqual(state["admission"], "BLOCKED",
                         "the publish does not overwrite the interleaved event")
        self.assertIn({"run_id": "other"}, state["history"],
                      "the interleaved event survives the refused publish")
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertIn("interleaved-write", actions)
        self.assertNotIn("run-admitted", actions)
        self.assert_authority_is_not_executable(state)

    def test_a_parent_log_close_error_keeps_the_wait_and_blocks_the_run(self):
        """A close error after the child exists never skips the wait and never admits."""
        with mock.patch("builtins.open", self.failing_log_close(OSError("close failed"))):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"])
        self.assertTrue(self.fake.wait_called, "the owner still waits for the returned child")
        self.assertEqual(len(self.fake.calls), 1, "the child is started exactly once")
        self.assertNotEqual(payload.get("resource_status"), "NO_CHILD")
        self.assertFalse(payload["metadata_ok"])
        problems = [problem.get("problem") for problem in payload["metadata_problems"]]
        self.assertIn("parent_log_close_failed", problems)
        self.assertNotEqual(self.state()["admission"], "READY")

    def test_an_ordinary_error_at_the_log_close_still_waits_once(self):
        """An ordinary exception at the close is recorded and never skips the wait."""
        with mock.patch("builtins.open", self.failing_log_close(RuntimeError("close exploded"))):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertTrue(self.fake.wait_called, "the owner waits even for an ordinary error")
        self.assertEqual(len(self.fake.calls), 1)
        problems = [problem.get("problem") for problem in payload["metadata_problems"]]
        self.assertIn("parent_log_close_failed", problems)

    def test_an_inconsistent_authority_state_is_refused_everywhere(self):
        """A RUNNING authority with an empty slot is refused and never reset."""
        state = run_delivery.initial_state()
        state["slot"] = {}
        state["phase"] = "RUNNING"
        state["sequence"] = 3
        state["event_id"] = "evt-seed"
        state["committed_head"] = {"sequence": 3, "event_id": "evt-seed"}
        self.authority.mkdir(parents=True, exist_ok=True)
        (self.authority / "state.json").write_text(json.dumps(state, indent=2, sort_keys=True))
        before = (self.authority / "state.json").read_bytes()
        for command in (("run", "--command-id", "direct", "--run-id", "run-a"),
                        ("begin-write",),
                        ("rebind",)):
            code, payload = self.cli(*command)
            self.assertEqual(code, 2, command)
            self.assertIn(payload["reason"],
                          ("STATE_SCHEMA_INVALID", "AUTHORITY_HISTORY_UNRESOLVED"), command)
        self.assertEqual((self.authority / "state.json").read_bytes(), before,
                         "the damaged state is never rewritten")
        self.assertEqual(self.fake.calls, [], "no child is started on a damaged authority")

    def test_a_dangling_state_entry_is_not_a_fresh_project(self):
        """A dangling state link is an unresolved entry, never an absent project."""
        self.authority.mkdir(parents=True, exist_ok=True)
        (self.authority / "state.json").symlink_to(self.authority / "missing.json")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertIn(payload["reason"], ("STATE_ENTRY_UNRESOLVED", "STATE_UNREADABLE"))
        self.assertEqual(self.fake.calls, [], "no child is started on an unresolved authority")

    def test_a_missing_state_with_a_journal_is_not_a_fresh_project(self):
        """A journal without a state is history: the authority is not initialised."""
        self.authority.mkdir(parents=True, exist_ok=True)
        (self.authority / "journal.jsonl").write_text(json.dumps({
            "format": "narralens.proc0-event@2", "event_id": "evt-old", "sequence": 1,
            "action": "run-terminal", "previous_head": {"sequence": 0, "event_id": None},
            "detail": {}}) + "\n")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "AUTHORITY_HISTORY_UNRESOLVED")
        self.assertEqual(self.fake.calls, [], "no child is started on an authority with history")

    def test_a_dangling_capture_piece_is_an_occupant(self):
        """A dangling piece of the capture is an occupant, never an absence."""
        (self.recorder_dir / "capture-a.exit").symlink_to(self.recorder_dir / "missing.exit")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "CAPTURE_ALREADY_EXISTS")
        self.assertEqual(self.fake.calls, [], "no child is started for an occupied capture")

    def test_unsafe_capture_names_are_refused_before_any_spawn(self):
        """A trailing newline, a dot, a slash or a non-ASCII name is refused."""
        for unsafe in ("capture-a\n", "capture.a", "capture/a", "caf\u00e9", "capture-a "):
            broken = self.make_release()
            broken["capture_allocations"][0]["basename"] = unsafe
            self.write_release(broken)
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
            self.assertEqual(code, 2, unsafe)
            self.assertEqual(self.fake.calls, [], unsafe)

    def test_a_journal_failure_keeps_the_staged_event_and_the_barrier(self):
        """A journal failure leaves the staged event and the barrier in place."""
        real_open = builtins.open

        def failing_journal(file, mode="r", *args, **kwargs):
            if "a" in mode and str(file).endswith("journal.jsonl"):
                raise OSError(28, "no space left on device")
            return real_open(file, mode, *args, **kwargs)

        with mock.patch("builtins.open", failing_journal):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "JOURNAL_APPEND_FAILED_PENDING_AUDIT")
        state = self.state()
        self.assertTrue(state["pending_audit"], "the staged event stays pending")
        self.assertEqual(state["pending_event"]["action"], "run-starting")
        self.assertTrue((self.authority / "lock").exists(),
                        "the barrier stays in place after a staged write")

    def test_a_receipt_failure_keeps_the_publication_open_and_blocks(self):
        """A receipt that cannot be written keeps the publication open and blocks."""
        with mock.patch.object(run_delivery.os, "fdopen",
                               side_effect=OSError(28, "no space left on device")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"])
        state = self.state()
        self.assertEqual(state["slot"]["publication"], "PENDING")
        self.assertEqual(state["admission"], "BLOCKED")
        for command in (("begin-write",), ("rebind",)):
            code, payload = self.cli(*command)
            self.assertEqual(code, 2, command)
            self.assertEqual(payload["reason"], "RECEIPT_PENDING", command)

    def test_a_late_cancel_keeps_the_terminal_anchor_and_the_publication(self):
        """A late request is recorded beside the terminal, never on top of it."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        terminal = self.state()["slot"]["terminal"]
        self.assertIsNotNone(terminal["event_id"])
        code, payload = self.cli("request-cancel", "--run-id", "run-a")
        self.assertEqual(code, 0)
        self.assertEqual(payload["result"], "ALREADY_TERMINAL")
        state = self.state()
        self.assertEqual(state["slot"]["terminal"], terminal, "the terminal anchor is immutable")
        self.assertEqual(state["slot"]["publication"], "COMMITTED")
        requests = state["late_cancel_requests"]
        self.assertEqual(len(requests), 1)
        self.assertEqual(requests[0]["terminal_event_id"], terminal["event_id"])
        self.assertIsNotNone(requests[0]["event_id"], "the request carries its own event identity")

    def test_a_directory_sync_failure_after_the_final_replace_keeps_the_barrier(self):
        """A commit whose directory sync fails is unknown and keeps the barrier."""
        guarded_open, guarded_replace, guarded_sync, seen = self.guard_state_writes(
            "run-terminal", "final_sync")
        with mock.patch("builtins.open", guarded_open), \
                mock.patch.object(run_delivery, "_fsync_dir_strict", guarded_sync):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(seen["failed"], ["run-terminal"],
                         "the injected stage was the final directory sync")
        self.assertFalse(payload["admitted"])
        self.assertTrue((self.authority / "lock").exists(),
                        "the barrier stays in place after an unknown commit")

    def test_a_lock_close_failure_after_the_publication_is_not_a_success(self):
        """A publication whose barrier could not be cleared is never a success."""
        real_close = run_delivery._close_handle
        seen = {"role": None, "fd": None, "identity": None, "is_lock_handle": False}

        def failing_close(fd, role="transaction"):
            if role == "publication":
                seen["fd"] = fd
                seen["role"] = role
                # A real observation, not an isinstance: the descriptor is open
                # and it is the lock file itself.
                identity = self.fd_identity(fd)
                seen["identity"] = identity
                try:
                    lock_stat = os.stat(self.authority / run_delivery.LOCK_FILENAME)
                except OSError:
                    lock_stat = None
                if identity is not None and lock_stat is not None:
                    seen["is_lock_handle"] = identity == (lock_stat.st_dev, lock_stat.st_ino)
                # The fault leaves the descriptor open.  Removing the temporary
                # directory does not close it, so the fixture owns it.
                self.register_fault_fd(fd)
                raise OSError(5, "close refused")
            return real_close(fd, role)

        with mock.patch.object(run_delivery, "_close_handle", failing_close):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(seen["role"], "publication",
                         "the publication lock's own handle was closed")
        self.assertIsInstance(seen["fd"], int, "the handle was a real descriptor")
        self.assertTrue(seen["is_lock_handle"],
                        "the descriptor really is the open lock handle, not just an integer")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"])
        observations = payload["commit_observation"]
        self.assertTrue(observations)
        clearances = [item.get("clearance") for item in observations]
        self.assertIn("HELD", clearances, "the publication barrier was not cleared")
        blocked = [item for item in observations if item.get("clearance") == "HELD"]
        self.assertEqual(blocked[0]["commit"]["outcome"], "PROVEN",
                         "the commit itself was proven before the close failed")
        self.assertEqual(blocked[0]["cleanup"], "BLOCKED",
                         "the cleanup of that transaction is blocked")
        self.assertTrue((self.authority / "lock").exists(),
                        "the barrier stays in place when its release failed")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED",
                         "the retained barrier blocks the next entry")
        # The fixture owns the descriptor of its own fault: the cleanup closes
        # it on a normal end and after a failing assertion alike.
        self.close_fault_fd(seen["fd"], seen["identity"])
        with self.assertRaises(OSError):
            os.fstat(seen["fd"])
        self.assertIsNone(self.fd_identity(seen["fd"]),
                          "the descriptor of the fault is ended after the cleanup")

    def test_a_lock_release_error_keeps_the_lock_and_blocks_the_next_entry(self):
        """An unlink error keeps the barrier and its real errno."""
        with mock.patch.object(run_delivery.os, "unlink", self.guard_lock_unlink(13)):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertTrue((self.authority / "lock").exists(),
                        "a lock that could not be removed stays in place")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED")

    def test_a_late_cancel_between_the_terminal_and_the_publication_is_allowed(self):
        """A late cancel of the same terminal may stand between terminal and publish."""
        real_receipt = run_delivery._write_receipt
        state = {"cancelled": False}

        def receipt_then_cancel(*args, **kwargs):
            # The value of the writer is passed through unchanged: the path
            # and the digest of the bytes that it built.
            path, producer_sha = real_receipt(*args, **kwargs)
            if not state["cancelled"]:
                state["cancelled"] = True
                code, payload = self.cli("request-cancel", "--run-id", "run-a")
                self.assertEqual(code, 0)
                self.assertEqual(payload["result"], "ALREADY_TERMINAL")
            return path, producer_sha

        with mock.patch.object(run_delivery, "_write_receipt", receipt_then_cancel):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        self.assertTrue(payload["admitted"])
        after = self.state()
        self.assertEqual(len(after["late_cancel_requests"]), 1)
        self.assertEqual(after["slot"]["publication"], "COMMITTED")
        self.assertFalse(after["cancel_requested"],
                         "a late request never sets the in-flight cancel flag")
        records = run_delivery.read_journal(self.authority)
        terminal_events = [record for record in records
                           if record.get("action") == "run-terminal"]
        self.assertEqual(len(terminal_events), 1)
        self.assertEqual(after["slot"]["terminal"]["event_id"],
                         terminal_events[0]["event_id"],
                         "the terminal anchor still names the terminal event")
        actions = [record.get("action") for record in records]
        self.assertEqual(actions.count("request-cancel-already-terminal"), 1,
                         "exactly one late event is recorded")
        self.assertEqual(actions.count("request-cancel"), 0,
                         "the ordinary request never runs beside a late request")

    def test_a_normal_late_cancel_returns_after_its_barrier_was_cleared(self):
        """A late cancel of a terminal run succeeds and its barrier is really cleared."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        anchor = self.state()["slot"]["terminal"]
        self.assertFalse(self.state()["cancel_requested"], "the run itself did not cancel")
        code, payload = self.cli("request-cancel", "--run-id", "run-a")
        self.assertEqual(code, 0)
        self.assertEqual(payload["result"], "ALREADY_TERMINAL")
        self.assertEqual(payload["commit_observation"]["clearance"], "RELEASED",
                         "the clearance is settled when the barrier was released")
        self.assertFalse((self.authority / "lock").exists(), "the barrier was cleared")
        state = self.state()
        self.assertEqual(len(state["late_cancel_requests"]), 1)
        self.assertEqual(state["slot"]["terminal"], anchor,
                         "the terminal anchor is unchanged by a late request")
        self.assertFalse(state["cancel_requested"],
                         "a late request never sets the in-flight cancel flag")
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertEqual(actions.count("request-cancel-already-terminal"), 1,
                         "exactly one late event is recorded")
        self.assertEqual(actions.count("request-cancel"), 0,
                         "the ordinary request never runs beside a late request")

    def test_a_late_cancel_whose_barrier_cannot_be_cleared_is_not_a_success(self):
        """A late cancel that could not clear its barrier never reports success."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        with mock.patch.object(run_delivery.os, "unlink", self.guard_lock_unlink(13)):
            code, payload = self.cli("request-cancel", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertTrue((self.authority / "lock").exists(),
                        "the barrier stays in place when its release failed")

    def test_an_ordinary_error_after_the_child_never_skips_the_owner_wait(self):
        """An ordinary exception after the child was returned still waits exactly once.

        The ordinary exception is a structured refusal and not an unhandled
        traceback: the run reports that it is not admitted, keeps the original
        exception and the original phase, and the owner still waits for the
        returned child exactly once.
        """
        counting, waits = self.counting_popen()
        with mock.patch.object(run_delivery, "read_recorder_epoch",
                               side_effect=RuntimeError("epoch exploded")), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the ordinary exception is a structured refusal")
        self.assertFalse(payload["admitted"])
        self.assertFalse(payload["recorder_epoch_verified"])
        self.assertEqual(waits["n"], 1,
                         "the owner waits for the returned child exactly once")
        self.assertEqual(len(self.fake.calls), 1, "the child is started exactly once")
        state = self.state()
        self.assertEqual(state["slot"]["recorder_epoch"]["identity_error"]["type"],
                         "RuntimeError")
        self.assertEqual(state["slot"]["recorder_epoch"]["identity_error"]["detail"],
                         "RuntimeError",
                         "the detail names the type of the original failure: %s"
                         % state["slot"]["recorder_epoch"]["identity_error"])
        self.assertIn("epoch exploded",
                      state["slot"]["recorder_epoch"]["identity_error"]["message"])
        self.assertEqual(state["slot"]["phase"], "UNKNOWN",
                         "the phase of an unproven identity is unknown")
        self.assertEqual(state["admission"], "BLOCKED")


    def test_a_failing_observation_never_skips_the_owner_wait(self):
        """A failure of a later observation still lets the owner wait exactly once.

        The observation that fails is the one after the child was returned:
        the first reservation observation still succeeds, the owner waits
        exactly once, and the failure is a structured refusal and not an
        unstructured traceback.
        """
        counting, waits = self.counting_popen()
        real_record = run_delivery.commit_observation
        seen = {"count": 0}

        def failing_record(observation, lock):
            seen["count"] += 1
            if seen["count"] > 1:
                # Only a later observation, after the child was returned, fails;
                # the first reservation observation still succeeds.
                raise RuntimeError("boom")
            return real_record(observation, lock)

        with mock.patch.object(run_delivery, "commit_observation", failing_record), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the failure of the observation is a structured refusal")
        self.assertGreaterEqual(seen["count"], 2,
                                "the first reservation observation did not fail")
        self.assertEqual(waits["n"], 1,
                         "the owner waits for the returned child exactly once")
        self.assertEqual(len(self.fake.calls), 1, "the child is started exactly once")
        self.assertFalse(payload["admitted"])
        failure = payload.get("observation_error") or {}
        self.assertEqual(failure.get("phase"), "run-running-observation")
        self.assertEqual(failure.get("type"), "RuntimeError")
        self.assertEqual(failure.get("reason"),
                         "ORDINARY_RUN_RUNNING_OBSERVATION_FAILED")
        self.assertIn("boom", failure.get("message") or "")
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the real outer exit of the returned child is kept")


    def test_the_first_run_is_not_blocked_by_the_lock_it_holds(self):
        """The first run reaches the recorder instead of refusing its own lock."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertNotEqual(payload.get("reason"), "AUTHORITY_HISTORY_UNRESOLVED",
                            "the run is not blocked by the lock it holds itself")
        self.assertEqual(code, 0)
        self.assertEqual(len(self.fake.calls), 1, "the run reached the mock recorder")
        self.assertTrue(self.fake.wait_called, "the owner waited for the child")

    def test_begin_write_is_not_blocked_by_the_lock_it_holds(self):
        """A first lease on a fresh root is granted while the lock is held."""
        code, payload = self.cli("begin-write")
        self.assertNotEqual(payload.get("reason"), "AUTHORITY_HISTORY_UNRESOLVED")
        self.assertEqual(code, 0)
        self.assertEqual(payload["command"], "begin-write")

    def test_rebind_is_not_blocked_by_the_lock_it_holds(self):
        """An explicit rebind of a bound authority enters its own path."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        second = self.make_release(release_id="PROC0_TEST_RELEASE_2", generation=2)
        self.write_release(second)
        code, payload = self.cli("rebind")
        self.assertNotEqual(payload.get("reason"), "AUTHORITY_HISTORY_UNRESOLVED")
        self.assertEqual(code, 0)
        self.assertEqual(payload["admission"], "READY")

    def test_a_foreign_lock_is_never_excluded_from_the_history_judgement(self):
        """A lock of somebody else is not ours and is never removed."""
        self.authority.mkdir(parents=True, exist_ok=True)
        foreign = self.authority / "lock"
        foreign.write_text(json.dumps({"nonce": "another-owner", "pid": 1, "epoch": "x"}))
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED")
        self.assertEqual(self.fake.calls, [], "no child is started behind a foreign lock")
        self.assertTrue(foreign.exists(), "a foreign lock is never removed")

    def test_a_lock_whose_identity_does_not_match_is_still_history(self):
        """A lock that is no longer the one this transaction holds is history."""
        real_presence = run_delivery.path_presence

        replaced = []

        def presence_then_foreign(path):
            if (str(path).endswith(run_delivery.LOCK_FILENAME)
                    and Path(path).exists()):
                # The lock was really acquired and persisted; only now, before
                # the classification reads it, is its identity replaced.
                Path(path).write_text(json.dumps({"nonce": "another-owner", "pid": 1}))
                replaced.append(True)
            return real_presence(path)

        with mock.patch.object(run_delivery, "path_presence", presence_then_foreign):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "AUTHORITY_HISTORY_UNRESOLVED")
        self.assertEqual(self.fake.calls, [], "no child is started behind an unproven lock")
        self.assertTrue(replaced, "the lock identity was replaced after the acquisition")
        self.assertEqual(json.loads((self.authority / "lock").read_text())["nonce"],
                         "another-owner", "the lock on disk is the foreign one")

    def test_a_lock_of_another_authority_never_exempts_this_old_lock(self):
        """A real held lock of another authority never exempts the lock here."""
        self.authority.mkdir(parents=True, exist_ok=True)
        other_authority = self.root / "other-authority"
        other_authority.mkdir(parents=True, exist_ok=True)
        with run_delivery.AuthorityLock(other_authority) as other_lock:
            self.assertTrue(other_lock.acquired, "the other lock was really acquired")
            old = self.authority / run_delivery.LOCK_FILENAME
            # Even the very same identity on a foreign path is not ours.
            old.write_text(json.dumps({"nonce": other_lock.nonce, "pid": 1,
                                       "epoch": "2026-01-01T00:00:00+00:00"}))
            self.assertFalse(other_lock.proves_the_lock_of(self.authority),
                             "a lock of another authority proves nothing about this one")
            self.assertEqual(run_delivery.classify_authority(self.authority, other_lock),
                             "unknown", "the old lock of this authority stays history")
        self.assertTrue(old.exists(), "the old lock is never removed")

    def test_an_unacquired_lock_never_exempts_an_old_lock(self):
        """An object that never acquired a lock proves nothing at all."""
        self.authority.mkdir(parents=True, exist_ok=True)
        old = self.authority / run_delivery.LOCK_FILENAME
        old.write_text(json.dumps({"pid": 1, "epoch": "2026-01-01T00:00:00+00:00"}))
        never = run_delivery.AuthorityLock(self.authority)
        self.assertIsNone(never.nonce, "the object never acquired a lock")
        self.assertFalse(never.acquired, "the object never acquired a lock")
        self.assertFalse(never.proves_the_lock_of(self.authority),
                         "an unacquired object proves nothing")
        self.assertEqual(run_delivery.classify_authority(self.authority, never),
                         "unknown", "an old lock without a nonce stays history")
        self.assertTrue(old.exists(), "the old lock is never removed")

    def test_a_lock_that_became_a_link_is_refused_and_its_target_is_never_read(self):
        """A lock entry that turned into a link is never read through."""
        self.authority.mkdir(parents=True, exist_ok=True)
        target = self.root / "harmless-target.json"
        opened = []
        real_os_open = os.open
        real_builtin_open = builtins.open
        real_io_open = io.open

        def recording_os_open(path, flags, *args, **kwargs):
            opened.append(str(path))
            return real_os_open(path, flags, *args, **kwargs)

        def recording_builtin_open(file, *args, **kwargs):
            opened.append(str(file))
            return real_builtin_open(file, *args, **kwargs)

        def recording_io_open(file, *args, **kwargs):
            opened.append(str(file))
            return real_io_open(file, *args, **kwargs)

        with run_delivery.AuthorityLock(self.authority) as lock:
            lock_path = self.authority / run_delivery.LOCK_FILENAME
            # The harmless fixture carries the real identity, so a reader that
            # follows the link would really believe that it is ours.
            target.write_text(json.dumps({"nonce": lock.nonce, "pid": 1}))
            lock_path.unlink()
            lock_path.symlink_to(target)
            with mock.patch.object(run_delivery.os, "open", recording_os_open), \
                    mock.patch("builtins.open", recording_builtin_open), \
                    mock.patch.object(io, "open", recording_io_open):
                self.assertFalse(lock.proves_the_lock_of(self.authority),
                                 "a link is not the file this transaction created")
                self.assertEqual(run_delivery.classify_authority(self.authority, lock),
                                 "unknown", "a linked lock stays history")
            self.assertNotIn(str(target), opened,
                             "the target of the link is never opened")
            self.assertNotIn(str(target.resolve()), opened,
                             "the target of the link is never opened")
            self.assertTrue(lock_path.is_symlink(), "the link stays in place")

    def test_the_real_lock_of_this_authority_still_exempts_its_own_lock(self):
        """The real lock of this authority still proves itself."""
        self.authority.mkdir(parents=True, exist_ok=True)
        with run_delivery.AuthorityLock(self.authority) as lock:
            self.assertTrue(lock.acquired, "the lock was really acquired")
            self.assertTrue(lock.proves_the_lock_of(self.authority),
                            "the lock of this authority proves itself")
            self.assertEqual(run_delivery.classify_authority(self.authority, lock),
                             "absent",
                             "a fresh authority with only our own lock is absent")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the first run still initialises the authority")

    def test_the_status_reports_a_stable_authority_with_its_raw_facts(self):
        """Without a lock the status has a stable snapshot and keeps the raw facts."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        code, status = self.cli("status")
        self.assertEqual(code, 0)
        self.assertEqual(status["admission"], "READY")
        self.assertFalse(status["pending_audit"])
        self.assertEqual(status["state_admission"], "READY")
        self.assertFalse((self.authority / "lock").exists(),
                         "a released barrier leaves no lock behind")

    def test_the_status_reports_a_lock_in_place_and_writes_nothing(self):
        """The read-only status reports an effective block and changes nothing."""
        self.authority.mkdir(parents=True, exist_ok=True)
        (self.authority / "lock").write_text(json.dumps({"nonce": "another-owner", "pid": 1}))
        before = sorted(path.name for path in self.authority.iterdir())
        code, payload = self.cli("status")
        self.assertEqual(code, 0)
        self.assertEqual(payload["admission"], "BLOCKED")
        self.assertEqual(payload["blocked_reason"], "LOCK_IN_PLACE")
        self.assertEqual(sorted(path.name for path in self.authority.iterdir()), before,
                         "the status writes nothing and clears no lock")

    def test_the_runner_declares_no_signal_fork_or_reaper_api(self):
        source = TOOL_PATH.read_text()
        for token in ("os.kill(", "os.killpg(", "os.fork(", "os.waitpid(",
                      "os.waitid(", "prctl", "import signal", "signal.signal("):
            self.assertNotIn(token, source, token)

    def test_all_sixteen_cases_have_a_direct_mapping(self):
        expected = ["PROC0-%02d" % index for index in range(1, 17)]
        self.assertEqual(sorted(CASE_MAP), expected)
        handoff = HANDOFF_TEST_PATH.read_text()
        for case_id, (file_name, test_name) in sorted(CASE_MAP.items()):
            if file_name == "test_delivery_admission.py":
                self.assertTrue(hasattr(self, test_name), case_id)
            else:
                self.assertIn("def " + test_name, handoff, case_id)

    # -- the clearance of a barrier decides the next step ---------------------

    def unlink_facts(self, mode):
        """A lock release whose unlink fails in one of the three real ways.

        "held" leaves our own lock in place, "gone" removes it and reports an
        error anyway, "unobservable" leaves an identity that can no longer be
        read and "terminal" only fails the release of the terminal barrier.
        """
        real_unlink = run_delivery.os.unlink

        def failing_unlink(path, *args, **kwargs):
            if not str(path).endswith(run_delivery.LOCK_FILENAME):
                return real_unlink(path, *args, **kwargs)
            if mode == "terminal":
                state_path = self.authority / "state.json"
                phase = None
                if state_path.is_file():
                    try:
                        phase = json.loads(state_path.read_text()).get("phase")
                    except (OSError, ValueError):
                        phase = None
                if phase != "TERMINAL":
                    return real_unlink(path, *args, **kwargs)
            if mode == "gone":
                real_unlink(path, *args, **kwargs)
                raise OSError(13, "unlink refused")
            if mode == "unobservable":
                Path(path).write_text("{ the identity cannot be read")
                raise OSError(13, "unlink refused")
            raise OSError(13, "unlink refused")

        return failing_unlink

    def test_a_reservation_whose_barrier_is_not_cleared_starts_no_child(self):
        """A reservation that kept its barrier starts no recorder at all."""
        with mock.patch.object(run_delivery.os, "unlink", self.unlink_facts("held")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "COMMIT_CLEANUP_BLOCKED")
        self.assertEqual(self.fake.calls, [],
                         "a barrier that was not cleared starts no child")
        self.assertTrue((self.authority / "lock").exists(),
                        "the barrier of the reservation stays in place")
        state = self.state()
        self.assertEqual(state["slot"]["phase"], "STARTING",
                         "the reservation is preserved for its owner")
        self.assertEqual(state["admission"], "BLOCKED")

    def test_an_unlink_error_after_the_lock_is_gone_still_admits_the_run(self):
        """A barrier that is provably gone is released, with its diagnostic."""
        with mock.patch.object(run_delivery.os, "unlink", self.unlink_facts("gone")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        self.assertTrue(payload["admitted"])
        self.assertEqual(len(self.fake.calls), 1, "the recorder was started exactly once")
        diagnostics = [item for item in payload["commit_observation"]
                       if item.get("unlink_errno") == 13]
        self.assertTrue(diagnostics,
                        "the unlink diagnostic is kept: %s" % payload["commit_observation"])
        self.assertFalse((self.authority / "lock").exists(),
                         "the barrier of a released reservation is gone")

    def test_an_unobservable_unlink_error_is_not_a_success_and_claims_no_lock(self):
        """A barrier that cannot be observed is unknown, never "still there"."""
        with mock.patch.object(run_delivery.os, "unlink", self.unlink_facts("unobservable")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "COMMIT_CLEARANCE_UNKNOWN")
        self.assertEqual(self.fake.calls, [],
                         "an unobservable barrier starts no child")
        detail = payload.get("detail") or {}
        self.assertEqual(detail.get("clearance"), "UNKNOWN")
        self.assertNotIn("the lock is still there", str(detail))

    def test_a_terminal_whose_barrier_is_not_cleared_writes_no_receipt(self):
        """A terminal that kept its barrier has no receipt and no admission."""
        with mock.patch.object(run_delivery.os, "unlink", self.unlink_facts("terminal")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"])
        self.assertIsNone(payload["receipt_path"],
                          "a terminal whose barrier was not cleared writes no receipt")
        receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        self.assertFalse(receipt.exists(), "no receipt file is written")
        self.assertTrue((self.authority / "lock").exists(),
                        "the barrier of the terminal stays in place")
        self.assertEqual(payload["terminal_persist_error"]["reason"],
                         "COMMIT_CLEANUP_BLOCKED")

    # -- the run entry is authorised for one phase and one runtime ------------

    def test_a_bootstrap_release_never_reaches_the_reservation(self):
        """A bootstrap phase release belongs to the recorder, never to this entry."""
        release = self.make_release()
        release["phase"] = "BOOTSTRAP_CODE"
        for command in release["commands"].values():
            command["allowed_phases"] = ["BOOTSTRAP_CODE"]
        for allocation in release["capture_allocations"]:
            allocation["phase"] = "BOOTSTRAP_CODE"
        self.write_release(release)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "RUN_PHASE_NOT_AUTHORIZED")
        self.assertEqual(self.fake.calls, [], "no recorder is started for a bootstrap release")
        self.assertFalse((self.authority / "state.json").exists(),
                         "a bootstrap release makes no reservation")

    def test_a_bootstrap_runtime_class_never_reaches_the_reservation(self):
        """The runtime class of this entry is the one of the tool runtime."""
        release = self.make_release()
        release["commands"]["direct"]["runtime_class"] = "PURE_MOCK"
        self.write_release(release)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "RUN_RUNTIME_CLASS_NOT_AUTHORIZED")
        self.assertEqual(self.fake.calls, [])
        self.assertFalse((self.authority / "state.json").exists())

    def test_an_allocation_of_another_phase_never_reaches_the_reservation(self):
        """The allocation of a run must sit in the phase of its release."""
        release = self.make_release()
        release["capture_allocations"][0]["phase"] = "BOOTSTRAP_CODE"
        self.write_release(release)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "ALLOCATION_PHASE_MISMATCH")
        self.assertEqual(self.fake.calls, [])
        self.assertFalse((self.authority / "state.json").exists())

    # -- the authority matrix is checked in both directions -------------------

    def test_a_contradictory_authority_state_is_refused_everywhere(self):
        """A live authority with a terminal slot is a damaged state."""
        state = run_delivery.read_authority_state(self.authority) or run_delivery.initial_state()
        state["slot"] = self.seeded_slot("TERMINAL")
        state["phase"] = "RUNNING"
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "RUN_IN_FLIGHT"
        state["bound_release_sha256"] = self.release_sha
        state["bound_owner_task"] = self.owner_task
        state["generation"] = 1
        self.authority.mkdir(parents=True, exist_ok=True)
        (self.authority / "state.json").write_text(json.dumps(state, indent=2, sort_keys=True))
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "STATE_SCHEMA_INVALID")
        self.assertEqual(self.fake.calls, [], "a contradictory state starts no child")
        code, payload = self.cli("rebind")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "STATE_SCHEMA_INVALID")
        self.assertEqual(self.fake.calls, [], "a contradictory state binds no new generation")

    def test_a_live_slot_without_a_binding_is_refused_everywhere(self):
        """A live slot that belongs to no binding is a damaged state."""
        state = run_delivery.read_authority_state(self.authority) or run_delivery.initial_state()
        state["slot"] = self.seeded_slot("RUNNING")
        state["phase"] = "RUNNING"
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "RUN_IN_FLIGHT"
        self.authority.mkdir(parents=True, exist_ok=True)
        (self.authority / "state.json").write_text(json.dumps(state, indent=2, sort_keys=True))
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "STATE_SCHEMA_INVALID")
        self.assertEqual(self.fake.calls, [])

    # -- an ordinary error after the child is a structured refusal ------------

    def test_an_ordinary_error_after_the_child_is_a_structured_refusal(self):
        """An ordinary error keeps its phase, its type and the one wait."""
        counting, waits = self.counting_popen()

        def failing_epoch(pid, wrapper_epoch):
            raise RuntimeError("epoch exploded")

        with mock.patch.object(run_delivery, "read_recorder_epoch", failing_epoch), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(waits["n"], 1,
                         "the owner waits for the returned child exactly once")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"])
        self.assertFalse(payload["recorder_epoch_verified"])
        self.assertEqual(payload["admission"], "BLOCKED")
        self.assertEqual(payload["blocked_reason"],
                         "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY")
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the real outer exit of the returned child is kept")
        state = self.state()
        self.assertEqual(state["slot"]["recorder_epoch"]["identity_error"]["type"],
                         "RuntimeError")
        self.assertEqual(state["slot"]["recorder_epoch"]["identity_error"]["detail"],
                         "RuntimeError",
                         "the detail names the type of the original failure: %s"
                         % state["slot"]["recorder_epoch"]["identity_error"])
        # The failure is repeated in the slot and in the epoch with the same
        # facts: the two records never disagree.
        self.assertEqual(state["slot"]["identity_error"],
                         state["slot"]["recorder_epoch"]["identity_error"],
                         "the slot and the epoch report the same failure: %s" % state)
        # The identity cannot be proven, so the resource is not settled: the
        # slot stays UNKNOWN and nothing is published.
        self.assertEqual(state["slot"]["phase"], "UNKNOWN")
        self.assertEqual(state["slot"]["resource_status"], "UNKNOWN")
        self.assertEqual(state["admission"], "BLOCKED")
        self.assertIsNone(payload["receipt_path"],
                          "a run whose identity cannot be proven publishes no receipt")
        self.assertIsNone(payload["admitted_event_id"],
                          "a run whose identity cannot be proven is never published")


    def counting_popen(self):
        """The mock recorder whose wait is counted exactly.

        The counter is the proof that the owner waits for the returned child
        exactly once; the boolean of the recorder is not a count.
        """
        real_popen = self.fake.popen
        waits = {"n": 0}

        def counting(*args, **kwargs):
            child = real_popen(*args, **kwargs)
            real_wait = child.wait

            def counted():
                waits["n"] += 1
                return real_wait()

            child.wait = counted
            return child

        return counting, waits

    def directory_handle_fault(self, mode):
        """A fault on the real directory handle of the authority.

        The identity of the handle is checked at the moment of every call:
        the path is stat'ed then, the descriptor is fstat'ed then, and only a
        descriptor that is now a directory with the same device and inode as
        that path is the fault target.  A directory that does not exist yet, a
        descriptor that was closed and a number that was recycled by another
        file therefore never match, and no other descriptor is ever touched.

        The fault belongs to a stage of the transaction and not to a number
        of calls: the lock of the transaction exists from the moment that its
        barrier is acquired, the staged state of a commit is on the disk with
        an open audit and no journal record yet, and the final state is
        written after the journal record.  The parent chain proof of the lock
        runs before the lock file exists and belongs to no stage of the
        commit at all.  "sync" fails the staged sync of the commit and
        "close" fails the close that follows its final sync; the fault hits
        exactly once so that the case can prove which stage it reached.
        """
        real_close = run_delivery.os.close
        real_fsync = run_delivery.os.fsync
        real_fstat = os.fstat
        real_stat = os.stat
        hits = {"n": 0}

        def is_the_authority_directory(handle):
            """True only for the live descriptor of the authority directory."""
            try:
                authority_stat = real_stat(str(self.authority))
            except OSError:
                # The directory does not exist yet: nothing can match.
                return False
            try:
                observed = real_fstat(handle)
            except OSError:
                # The descriptor is closed: nothing can match.
                return False
            if not stat.S_ISDIR(observed.st_mode):
                return False
            return ((observed.st_dev, observed.st_ino)
                    == (authority_stat.st_dev, authority_stat.st_ino))

        def stage_of_the_commit(handle):
            """The stage that a directory sync of the authority belongs to.

            The stage is read from the disk and not from a count of calls:
            the lock file tells that the transaction has begun, the open
            audit of the state tells that the staged write is on the disk and
            the journal record tells that the final write is the one that
            follows.
            """
            if not is_the_authority_directory(handle):
                return None
            if not (self.authority / run_delivery.LOCK_FILENAME).exists():
                # The parent chain proof of the lock: it runs before the lock
                # file exists and is not a stage of the commit.
                return "chain"
            try:
                state = json.loads(
                    (self.authority / run_delivery.STATE_FILENAME).read_text())
            except (OSError, ValueError):
                return "lock"
            if state.get("pending_audit"):
                return "staged"
            if (self.authority / run_delivery.JOURNAL_FILENAME).exists():
                return "final"
            return "lock"

        def failing_fsync(handle):
            if mode == "sync" and hits["n"] == 0 \
                    and stage_of_the_commit(handle) == "staged":
                hits["n"] += 1
                raise OSError(5, "fsync refused")
            return real_fsync(handle)

        def failing_close(handle, *args, **kwargs):
            if mode == "close" and hits["n"] == 0 \
                    and stage_of_the_commit(handle) == "final":
                # The close that follows the final directory sync of the
                # commit: the sync itself already happened.
                hits["n"] += 1
                raise OSError(5, "close refused")
            return real_close(handle, *args, **kwargs)

        return failing_fsync, failing_close, hits

    def barrier_close_fault(self):
        """A close that fails for the handle of the authority barrier.

        The barrier of the lock is the first directory sync of the authority
        directory.  The fault hits the close that follows it exactly once and
        leaves the handle to the fixture, so the descriptor is never closed a
        second time by somebody else.
        """
        real_close = run_delivery.os.close
        real_fsync = run_delivery.os.fsync
        real_fstat = os.fstat
        real_stat = os.stat
        hits = {"n": 0}

        def is_the_authority_directory(handle):
            try:
                authority_stat = real_stat(str(self.authority))
            except OSError:
                return False
            try:
                observed = real_fstat(handle)
            except OSError:
                return False
            if not stat.S_ISDIR(observed.st_mode):
                return False
            return ((observed.st_dev, observed.st_ino)
                    == (authority_stat.st_dev, authority_stat.st_ino))

        def is_the_barrier_of_the_lock(handle):
            """True only for the handle of the barrier of the lock.

            The barrier of the lock is synced after the lock file exists and
            before the authority holds any state: that is the only moment
            that this handle belongs to it.  The parent chain proof of the
            lock runs before the lock file exists and is not the barrier.
            """
            if not is_the_authority_directory(handle):
                return False
            if not (self.authority / run_delivery.LOCK_FILENAME).exists():
                return False
            return not (self.authority / run_delivery.STATE_FILENAME).exists()

        def failing_fsync(handle):
            return real_fsync(handle)

        def failing_close(handle, *args, **kwargs):
            if hits["n"] == 0 and is_the_barrier_of_the_lock(handle):
                hits["n"] += 1
                self.register_fault_fd(handle)
                raise OSError(5, "close refused")
            return real_close(handle, *args, **kwargs)

        return failing_fsync, failing_close, hits

    def artefact_directory_close_fault(self, directory):
        """A close that fails for the handle of one artefact directory.

        The identity of the handle is checked at the moment of the call: only
        a live descriptor that is now the directory itself is the fault
        target, so no other descriptor is ever touched.
        """
        real_close = run_delivery.os.close
        real_fstat = os.fstat
        real_stat = os.stat
        hits = {"n": 0}

        def is_the_artefact_directory(handle):
            try:
                folder_stat = real_stat(str(directory))
            except OSError:
                return False
            try:
                observed = real_fstat(handle)
            except OSError:
                return False
            if not stat.S_ISDIR(observed.st_mode):
                return False
            return ((observed.st_dev, observed.st_ino)
                    == (folder_stat.st_dev, folder_stat.st_ino))

        def failing_close(handle, *args, **kwargs):
            if is_the_artefact_directory(handle):
                hits["n"] += 1
                self.register_fault_fd(handle)
                raise OSError(5, "close refused")
            return real_close(handle, *args, **kwargs)

        return failing_close, hits


    def test_a_directory_handle_that_cannot_be_closed_keeps_the_commit_and_the_barrier(self):
        """A directory close after a proven sync blocks the cleanup, not the commit."""
        failing_fsync, failing_close, hits = self.directory_handle_fault("close")
        with mock.patch.object(run_delivery.os, "fsync", failing_fsync), \
                mock.patch.object(run_delivery.os, "close", failing_close):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1,
                         "the close of the final directory sync failed exactly once")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "COMMIT_CLEANUP_BLOCKED")
        observation = (payload.get("detail") or {}).get("commit_observation") or {}
        self.assertEqual(observation.get("commit", {}).get("outcome"), "PROVEN",
                         "the bytes of the commit are proven")
        self.assertEqual(observation.get("cleanup"), "BLOCKED",
                         "only the cleanup of the directory handle is blocked")
        self.assertEqual(self.fake.calls, [],
                         "a reservation whose cleanup is blocked starts no child")
        self.assertTrue((self.authority / "lock").exists(),
                        "the barrier of the transaction stays in place")
        self.assertTrue((self.authority / "state.json").exists(),
                        "the staged state of the reservation stays on disk")
        code, status = self.cli("status")
        self.assertEqual(code, 0)
        self.assertEqual(status["admission"], "BLOCKED",
                         "the effective admission of a blocked authority is blocked")
        for command, extra in (("run", ("--command-id", "direct", "--run-id", "run-c")),
                               ("begin-write", ()),
                               ("rebind", ())):
            code, payload = self.cli(command, *extra)
            self.assertEqual(code, 2, "%s must not proceed after a blocked cleanup" % command)
        self.assertEqual(self.fake.calls, [], "no later entry starts a child")

    def test_a_directory_sync_that_fails_leaves_the_durability_unknown(self):
        """A directory fsync that fails is a durability that is not proven."""
        failing_fsync, failing_close, hits = self.directory_handle_fault("sync")
        with mock.patch.object(run_delivery.os, "fsync", failing_fsync), \
                mock.patch.object(run_delivery.os, "close", failing_close):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1,
                         "the staged directory sync failed exactly once")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "STAGED_STATE_NOT_DURABLE")
        observation = (payload.get("detail") or {}).get("commit_observation") or {}
        self.assertEqual(observation.get("commit", {}).get("durability"), "UNKNOWN",
                         "the durability of a failed sync is unknown")
        self.assertNotEqual(observation.get("commit", {}).get("outcome"), "PROVEN")
        self.assertEqual(self.fake.calls, [], "no child is started by a failed commit")
        self.assertTrue((self.authority / "lock").exists(),
                        "the barrier stays in place after a failed commit")


    # -- the ordinary failures after the returned child -----------------------

    def assert_ordinary_refusal(self, payload, waits, phase, reason,
                                admission="BLOCKED", published_event=True):
        """The shape every ordinary failure after the returned child must have.

        The failure really hit its stage, the owner waited exactly once, the
        outer exit that was really observed is kept and the run is not
        admitted.

        The admission and the published event are the two facts of the
        authority itself: a transaction that really committed before the
        failure is disclosed, and a transaction that never committed has
        neither an admission event nor a receipt.
        """
        self.assertEqual(waits["n"], 1,
                         "the owner waits for the returned child exactly once")
        self.assertFalse(payload["admitted"], "the run is not admitted")
        self.assertEqual(payload["admission"], admission)
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the real outer exit of the returned child is kept")
        if published_event:
            self.assertIsNone(payload["admitted_event_id"],
                              "a refused run publishes no admission")
        failure = None
        candidates = [payload.get("observation_error"), payload.get("sidecar_error"),
                      payload.get("credential_error"), payload.get("terminal_persist_error"),
                      payload.get("receipt_error"), payload.get("publish_error"),
                      payload.get("identity_persist_error")]
        problems = payload.get("metadata_problems")
        if isinstance(problems, list):
            candidates.extend(item for item in problems if isinstance(item, dict))
        for candidate in candidates:
            if isinstance(candidate, dict) and candidate.get("phase") == phase:
                failure = candidate
                break
        self.assertIsNotNone(failure,
                             "the failure is structured with its phase: %s" % payload)
        self.assertEqual(failure.get("type"), "RuntimeError")
        self.assertEqual(failure.get("reason"), reason)
        self.assertIn("boom", failure.get("message") or "")
        for suffix in (".claim.json", ".cmd.json", ".inputs.json", ".txt", ".exit",
                       ".result.json"):
            self.assertTrue((self.recorder_dir / ("capture-a" + suffix)).is_file(),
                            "the original capture is not lost")

    def test_an_ordinary_failure_of_the_evaluation_is_a_structured_refusal(self):
        """The evaluation of the originals fails with a structured refusal."""
        counting, waits = self.counting_popen()
        real_evaluate = run_delivery.evaluate_capture

        def failing_evaluate(*args, **kwargs):
            raise RuntimeError("boom")

        with mock.patch.object(run_delivery, "evaluate_capture", failing_evaluate), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assert_ordinary_refusal(payload, waits, "capture-evaluation",
                                      "ORDINARY_CAPTURE_EVALUATION_FAILED")
        self.assertFalse(payload["metadata_ok"])
        self.assertIsNone(payload["receipt_path"], "a refused run publishes no receipt")

    def test_an_ordinary_failure_of_the_sidecar_is_a_structured_refusal(self):
        """The sidecar cannot be written and the run is refused."""
        counting, waits = self.counting_popen()

        def failing_sidecar(*args, **kwargs):
            raise RuntimeError("boom")

        with mock.patch.object(run_delivery, "_write_sidecar", failing_sidecar), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assert_ordinary_refusal(payload, waits, "sidecar-write",
                                      "ORDINARY_SIDECAR_WRITE_FAILED")
        self.assertIsNone(payload["sidecar_path"])
        self.assertIsNone(payload["receipt_path"])

    def test_an_ordinary_failure_of_the_credential_is_a_structured_refusal(self):
        """The credential cannot be written and the run is refused."""
        counting, waits = self.counting_popen()

        def failing_credential(*args, **kwargs):
            raise RuntimeError("boom")

        with mock.patch.object(run_delivery, "_write_credential", failing_credential), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assert_ordinary_refusal(payload, waits, "credential-write",
                                      "ORDINARY_CREDENTIAL_WRITE_FAILED")
        self.assertIsNone(payload["credential_path"])
        self.assertIsNone(payload["receipt_path"])

    def test_an_ordinary_failure_of_the_terminal_commit_is_a_structured_refusal(self):
        """The terminal really commits and the caller still refuses honestly.

        The commit is not denied: the authority really holds the terminal and
        its pending publication, the receipt is not written and no admission
        is published.
        """
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            if action == "run-terminal":
                real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
                raise RuntimeError("boom")
            return real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)

        with mock.patch.object(run_delivery, "commit_event", failing_commit), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assert_ordinary_refusal(payload, waits, "terminal-commit",
                                      "ORDINARY_TERMINAL_OUTCOME_UNKNOWN")
        state = self.state()
        self.assertEqual(state["slot"]["phase"], "TERMINAL",
                         "the terminal that really committed is kept")
        self.assertEqual(state["slot"]["publication"], "PENDING")
        self.assertEqual(state["admission"], "BLOCKED")
        self.assertIsNone(payload["receipt_path"],
                          "a terminal whose caller saw a failure writes no receipt")

    def test_an_ordinary_failure_of_the_receipt_is_a_structured_refusal(self):
        """The receipt cannot be written and nothing is published."""
        counting, waits = self.counting_popen()

        def failing_receipt(*args, **kwargs):
            raise RuntimeError("boom")

        with mock.patch.object(run_delivery, "_write_receipt", failing_receipt), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assert_ordinary_refusal(payload, waits, "receipt-write",
                                      "ORDINARY_RECEIPT_WRITE_FAILED")
        self.assertIsNone(payload["receipt_path"])
        self.assertIsNone(payload["admitted_event_id"])

    def test_an_ordinary_failure_of_the_publication_is_a_structured_refusal(self):
        """The publication really commits and the caller still refuses honestly."""
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            if action == "run-admitted":
                real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
                raise RuntimeError("boom")
            return real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)

        with mock.patch.object(run_delivery, "commit_event", failing_commit), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        # The publication really committed: the authority holds a committed
        # publication and a ready admission, and the payload discloses both.
        # Only the call that saw the error reports that it did not finish.
        self.assert_ordinary_refusal(payload, waits, "publish",
                                      "ORDINARY_PUBLISH_OUTCOME_UNKNOWN",
                                      admission="READY", published_event=False)
        state = self.state()
        self.assertEqual(state["slot"]["publication"], "COMMITTED",
                         "the publication that really committed is kept")
        self.assertEqual(state["admission"], "READY",
                         "the committed fact of the authority is disclosed")
        self.assertIsNotNone(payload["receipt_path"],
                             "the receipt that was really written is disclosed")
        self.assertIsNotNone(payload["admitted_event_id"],
                             "the committed publication is disclosed")
        self.assertFalse(payload["admitted"],
                         "the caller that saw the failure reports no admission")
        journal = (self.authority / "journal.jsonl").read_text()
        self.assertEqual(journal.count("run-admitted"), 1,
                         "the publication is written once and never compensated")

    # -- the post021 repairs: the publication gates and the real transactions --

    def test_a_running_observation_that_fails_once_never_publishes_the_run(self):
        """A RUNNING observation that fails once blocks the publication.

        The fault hits the observation of the RUNNING transaction exactly
        once; every later observation works normally.  The real outer exit,
        the one wait and the real clearance are kept, the terminal never
        enters the pending publication, no receipt is written and no
        run-admitted event is committed.
        """
        counting, waits = self.counting_popen()
        real_commit_observation = run_delivery.commit_observation
        calls = {"n": 0}

        def failing_observation(observation, lock):
            calls["n"] += 1
            if calls["n"] == 2:
                # The second observation is the observation of the RUNNING
                # transaction: it fails exactly once.
                raise RuntimeError("the running observation failed once")
            return real_commit_observation(observation, lock)

        with mock.patch.object(run_delivery, "commit_observation", failing_observation), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        self.assertEqual(code, 2)
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the real outer exit of the returned child is kept")
        self.assertFalse(payload["admitted"], "the run is not published")
        self.assertIsNone(payload["receipt_path"], "no receipt is written")
        self.assertIsNone(payload["admitted_event_id"], "no run-admitted event is committed")
        self.assertEqual(payload["admission"], "BLOCKED")
        self.assertEqual(payload["blocked_reason"], "RUNNING_OBSERVATION_FAILED")
        self.assertEqual(payload["observation_error"]["phase"], "run-running-observation")
        state = self.state()
        self.assertEqual(state["admission"], "BLOCKED")
        self.assertEqual(state["blocked_reason"], "RUNNING_OBSERVATION_FAILED")
        self.assertNotEqual(state["slot"]["publication"], "PENDING",
                            "the terminal never enters the pending publication")
        self.assertNotEqual(state["slot"]["publication"], "COMMITTED")
        # The failure of the observation never overwrites the commit that
        # really happened: its own facts stay in the observation.
        kept = [item for item in payload["commit_observation"]
                if item.get("observation_error")]
        self.assertEqual(len(kept), 1,
                         "the running transaction keeps its observation: %s"
                         % payload["commit_observation"])
        self.assertEqual(kept[0]["commit"]["outcome"], "PROVEN",
                         "the commit that really happened is kept: %s" % kept[0])
        self.assertTrue(kept[0]["commit"].get("event_id"),
                        "the committed event keeps its identity: %s" % kept[0])
        journal = (self.authority / "journal.jsonl").read_text()
        self.assertNotIn("run-admitted", journal,
                         "no publication event is committed for an unqualified run")
        # The next entry agrees with the disk.
        code, status = self.cli("status")
        self.assertEqual(code, 0)
        self.assertEqual(status["admission"], "BLOCKED")
        self.assertEqual(status["blocked_reason"], "RUNNING_OBSERVATION_FAILED")
        # The first run really started its child: the refusal of the
        # successor is counted on top of that child and never by clearing it.
        started_before = len(self.fake.calls)
        self.assertEqual(started_before, 1, "the first run really started its child")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2, "the next run is refused like the disk says: %s" % payload)
        self.assertEqual(payload.get("reason"), "ADMISSION_BLOCKED",
                         "the successor is refused by the authority on disk: %s" % payload)
        self.assertEqual(len(self.fake.calls), started_before,
                         "the refused successor starts no second child")

    def test_the_terminal_that_really_committed_is_disclosed_with_its_anchor(self):
        """The terminal anchor is proved by the observation, not guessed.

        The terminal transaction really committed and then the caller saw an
        ordinary error.  The payload discloses the anchor of that terminal and
        the observation of the authority, and the disk stays the fact it is.
        """
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-terminal":
                raise RuntimeError("boom")
            return result

        with mock.patch.object(run_delivery, "commit_event", failing_commit), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        state = self.state()
        anchor = state["slot"]["terminal"]
        self.assertTrue(anchor and anchor.get("event_id"),
                        "the terminal that really committed is on disk")
        self.assertEqual(payload["terminal_event_id"], anchor["event_id"],
                         "the payload discloses the anchor of the committed terminal")
        self.assertEqual(payload["terminal_sequence"], anchor["sequence"])
        observed = payload.get("observed_authority") or {}
        self.assertEqual(observed.get("committed_head", {}).get("event_id"), anchor["event_id"])
        self.assertEqual(observed.get("slot_publication"), "PENDING")
        self.assertEqual(payload["admission"], "BLOCKED")
        self.assertEqual(payload["blocked_reason"], "RECEIPT_PENDING",
                         "the disk is blocked because its receipt was never written")
        self.assertFalse(payload["admitted"])
        self.assertIsNone(payload["receipt_path"])

    def test_the_publication_that_really_committed_is_disclosed_as_ready(self):
        """The publication that really committed is not a persistent block.

        The publication transaction really committed and then the caller saw
        an ordinary error.  The disk says READY, the payload says READY and
        discloses the committed event, and no compensation event is written.
        """
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-admitted":
                raise RuntimeError("boom")
            return result

        with mock.patch.object(run_delivery, "commit_event", failing_commit), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        state = self.state()
        self.assertEqual(state["slot"]["publication"], "COMMITTED")
        self.assertEqual(state["admission"], "READY",
                         "the committed fact of the authority is not a persistent block")
        self.assertEqual(payload["admission"], "READY",
                         "the payload agrees with the disk")
        self.assertEqual(payload["state_admission"], "READY")
        journal = (self.authority / "journal.jsonl").read_text()
        self.assertEqual(journal.count("run-admitted"), 1,
                         "the publication is written once and never compensated")
        records = [json.loads(line) for line in journal.splitlines() if line.strip()]
        self.assertEqual(payload["admitted_event_id"], records[-1]["event_id"],
                         "the committed publication is disclosed")
        self.assertEqual(payload["admitted_sequence"], records[-1]["sequence"])
        self.assertEqual(payload["publish_error"]["phase"], "publish",
                         "the client failure stays a fact of its own")
        self.assertEqual(payload["publish_error"]["clearance"], "RELEASED",
                         "the barrier of the failed publication was really released")
        self.assertFalse(payload["admitted"],
                         "the call that saw the error reports that it did not finish")
        code, status = self.cli("status")
        self.assertEqual(code, 0)
        self.assertEqual(status["admission"], "READY",
                         "the next status agrees with the disk")

    def test_the_lock_barrier_that_cannot_be_closed_starts_no_child(self):
        """The close of the barrier handle blocks the cleanup of the lock."""
        failing_fsync, failing_close, hits = self.barrier_close_fault()
        with mock.patch.object(run_delivery.os, "fsync", failing_fsync), \
                mock.patch.object(run_delivery.os, "close", failing_close):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1, "the close of the barrier failed exactly once")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_DIRECTORY_CLEANUP_BLOCKED")
        detail = payload.get("detail") or {}
        self.assertEqual(detail.get("clearance"), "RELEASED",
                         "the clearance of the abandoned barrier is the fact of the "
                         "abandon: %s" % detail)
        self.assertEqual(detail.get("release_phase"), "absent",
                         "the phase of the release of the abandon is kept: %s" % detail)
        self.assertEqual(self.fake.calls, [], "a blocked barrier starts no child")
        self.assertFalse((self.authority / "lock").exists(),
                         "the lock of this transaction is removed again")
        self.assertFalse((self.authority / "state.json").exists(),
                         "a blocked barrier writes no state")

    def test_an_abandoned_barrier_keeps_the_facts_of_its_cleanup(self):
        """The cleanup of an abandoned barrier keeps its own facts.

        The identity of the lock cannot be persisted: the barrier is
        abandoned, the cleanup of the abandon decides the clearance and the
        phase of the release, and both are carried by the refusal instead of
        being replaced by a guess about the existence of the path.
        """
        real_fsync = os.fsync
        lock_path = self.authority / run_delivery.LOCK_FILENAME
        hits = {"n": 0}

        def failing_fsync(handle):
            try:
                observed = os.fstat(handle)
                lock_stat = os.stat(str(lock_path))
            except (OSError, ValueError):
                return real_fsync(handle)
            if (observed.st_dev, observed.st_ino) == (lock_stat.st_dev, lock_stat.st_ino):
                hits["n"] += 1
                raise OSError(5, "the identity of the lock could not be persisted")
            return real_fsync(handle)

        with mock.patch.object(run_delivery.os, "fsync", failing_fsync):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1, "the fault of the identity is hit once")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_PERSISTENCE_FAILED")
        detail = payload.get("detail") or {}
        self.assertEqual(detail.get("clearance"), "RELEASED",
                         "the clearance of the abandon is kept: %s" % detail)
        self.assertEqual(detail.get("release_phase"), "absent",
                         "the phase of the release of the abandon is kept: %s" % detail)
        self.assertFalse(lock_path.exists(),
                         "the lock of this transaction is removed again")
        self.assertEqual(self.fake.calls, [],
                         "a barrier that was abandoned starts no child")

    def test_an_abandoned_barrier_whose_identity_cannot_be_observed_stays_unknown(self):
        """A barrier whose identity cannot be observed stays unknown.

        The identity of the lock cannot be persisted and the entry of the
        lock cannot be read any more: the abandon does not remove an entry
        that it cannot prove and the clearance stays unknown.
        """
        real_fsync = os.fsync
        real_open = os.open
        lock_path = self.authority / run_delivery.LOCK_FILENAME
        hits = {"n": 0}

        def failing_fsync(handle):
            try:
                observed = os.fstat(handle)
                lock_stat = os.stat(str(lock_path))
            except (OSError, ValueError):
                return real_fsync(handle)
            if (observed.st_dev, observed.st_ino) == (lock_stat.st_dev, lock_stat.st_ino):
                hits["n"] += 1
                raise OSError(5, "the identity of the lock could not be persisted")
            return real_fsync(handle)

        def failing_open(path, flags, *args, **kwargs):
            if str(path).endswith(run_delivery.LOCK_FILENAME) and hits["n"]:
                # The entry of the lock cannot be read any more.
                raise OSError(5, "the entry of the lock cannot be observed")
            return real_open(path, flags, *args, **kwargs)

        with mock.patch.object(run_delivery.os, "fsync", failing_fsync), \
                mock.patch.object(run_delivery.os, "open", failing_open):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1, "the fault of the identity is hit once")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_PERSISTENCE_FAILED")
        detail = payload.get("detail") or {}
        self.assertEqual(detail.get("clearance"), "UNKNOWN",
                         "a lock that cannot be observed is never released: %s" % detail)
        self.assertEqual(detail.get("release_phase"), "observe",
                         "the phase of the release of the abandon is kept: %s" % detail)
        self.assertTrue(lock_path.exists(),
                        "an entry that cannot be proven is never removed")
        self.assertEqual(self.fake.calls, [],
                         "a barrier that was abandoned starts no child")

    def test_an_abandoned_barrier_never_removes_the_lock_of_somebody_else(self):
        """The lock of somebody else is never removed by the abandon.

        The identity of the lock cannot be persisted and the entry on the
        disk has been replaced by another one in the meantime: the abandon
        does not remove that lock and the clearance stays unknown.
        """
        real_fsync = os.fsync
        lock_path = self.authority / run_delivery.LOCK_FILENAME
        foreign = {"written": None}

        def failing_fsync(handle):
            try:
                observed = os.fstat(handle)
                lock_stat = os.stat(str(lock_path))
            except (OSError, ValueError):
                return real_fsync(handle)
            if (observed.st_dev, observed.st_ino) == (lock_stat.st_dev, lock_stat.st_ino):
                # Somebody else holds the path now.
                foreign["written"] = json.dumps({
                    "nonce": "ffffffffffffffffffff", "pid": 1,
                    "epoch": "2026-01-01T00:00:00+00:00",
                    "created_at": "2026-01-01T00:00:00+00:00"})
                lock_path.write_text(foreign["written"])
                raise OSError(5, "the identity of the lock could not be persisted")
            return real_fsync(handle)

        with mock.patch.object(run_delivery.os, "fsync", failing_fsync):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_PERSISTENCE_FAILED")
        detail = payload.get("detail") or {}
        self.assertEqual(detail.get("clearance"), "UNKNOWN",
                         "a lock that cannot be observed is never released: %s" % detail)
        self.assertIsNotNone(foreign["written"], "the foreign lock really was written")
        self.assertEqual(lock_path.read_text(), foreign["written"],
                         "the lock of somebody else is not removed")
        self.assertEqual(self.fake.calls, [],
                         "a barrier that was abandoned starts no child")

    def test_the_sidecar_directory_that_cannot_be_closed_publishes_nothing(self):
        """The close of the sidecar directory is not swallowed."""
        counting, waits = self.counting_popen()
        failing_close, hits = self.artefact_directory_close_fault(self.state_root / "sidecars")
        with mock.patch.object(run_delivery.os, "close", failing_close), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1,
                         "the close of the sidecar directory failed exactly once")
        self.assertEqual(code, 2)
        self.assertIsNone(payload["sidecar_path"], "the sidecar is not published")
        self.assertIsNone(payload["receipt_path"], "no receipt is written")
        self.assertFalse(payload["admitted"], "the run is not published")
        self.assertEqual(payload["blocked_reason"], "EVIDENCE_ARTEFACT_NOT_PERSISTED")
        journal = (self.authority / "journal.jsonl").read_text()
        self.assertNotIn("run-admitted", journal)

    def test_the_credential_directory_that_cannot_be_closed_publishes_nothing(self):
        """The close of the credential directory is not swallowed."""
        counting, waits = self.counting_popen()
        failing_close, hits = self.artefact_directory_close_fault(
            self.state_root / "credentials")
        with mock.patch.object(run_delivery.os, "close", failing_close), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1,
                         "the close of the credential directory failed exactly once")
        self.assertEqual(code, 2)
        self.assertIsNone(payload["credential_path"], "the credential is not published")
        self.assertIsNone(payload["receipt_path"], "no receipt is written")
        self.assertFalse(payload["admitted"], "the run is not published")
        journal = (self.authority / "journal.jsonl").read_text()
        self.assertNotIn("run-admitted", journal)

    def test_the_receipt_directory_that_cannot_be_closed_publishes_nothing(self):
        """The close of the receipt directory is not swallowed."""
        counting, waits = self.counting_popen()
        failing_close, hits = self.artefact_directory_close_fault(self.state_root / "receipts")
        with mock.patch.object(run_delivery.os, "close", failing_close), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1,
                         "the close of the receipt directory failed exactly once")
        self.assertEqual(code, 2)
        self.assertIsNone(payload["receipt_path"], "the receipt is not published")
        self.assertIsNone(payload["admitted_event_id"], "nothing is published")
        self.assertFalse(payload["admitted"], "the run is not published")
        self.assertIsNotNone(payload["receipt_error"],
                             "the failure of the receipt is disclosed")
        journal = (self.authority / "journal.jsonl").read_text()
        self.assertNotIn("run-admitted", journal)
        state = self.state()
        self.assertEqual(state["admission"], "BLOCKED")

    def test_a_journal_of_another_format_is_refused(self):
        """A record of another format is not a record of this history."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        journal = self.authority / "journal.jsonl"
        original = journal.read_bytes()
        records = [json.loads(line) for line in original.decode("utf-8").splitlines()
                   if line.strip()]
        records[-1]["format"] = "narralens.proc0-event@1"
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))
        try:
            code, status = self.cli("status")
            self.assertEqual(code, 0)
            self.assertEqual(status["admission"], "UNKNOWN",
                             "a journal of another format is never reported as ready")
            self.assertTrue(status["history_problems"])
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
            self.assertEqual(code, 2, "no transaction grows a history it cannot read")
            self.assertEqual(payload["reason"], "JOURNAL_HISTORY_UNRESOLVED")
        finally:
            journal.write_bytes(original)
        code, status = self.cli("status")
        self.assertEqual(status["admission"], "READY",
                         "the restored journal is admissible again")

    def test_a_continuous_journal_tail_beyond_the_head_is_refused(self):
        """A continuous tail beyond the committed head is not proven history."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        journal = self.authority / "journal.jsonl"
        original = journal.read_bytes()
        records = [json.loads(line) for line in original.decode("utf-8").splitlines()
                   if line.strip()]
        last = records[-1]
        tail = {
            "format": "narralens.proc0-event@2",
            "event_id": "evt-tail-beyond-the-head",
            "sequence": last["sequence"] + 1,
            "at": "2026-01-01T00:00:00+00:00",
            "action": "run-admitted",
            "previous_head": {"sequence": last["sequence"], "event_id": last["event_id"]},
            "detail": {},
        }
        with open(journal, "a", encoding="utf-8") as handle:
            handle.write(json.dumps(tail, ensure_ascii=False, sort_keys=True) + "\n")
        try:
            code, status = self.cli("status")
            self.assertEqual(code, 0)
            self.assertEqual(status["admission"], "UNKNOWN",
                             "a status never reports a tail beyond the head as ready")
            self.assertTrue(status["history_problems"])
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
            self.assertEqual(code, 2, "no transaction grows a history with a tail")
            self.assertEqual(payload["reason"], "JOURNAL_HISTORY_UNRESOLVED")
        finally:
            journal.write_bytes(original)
        code, status = self.cli("status")
        self.assertEqual(status["admission"], "READY",
                         "the restored journal is admissible again")

    def test_the_state_sequence_must_agree_with_the_committed_head(self):
        """The committed state and the committed head are one fact."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        state_path = self.authority / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        state["sequence"] = state["sequence"] + 5
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status is read-only and reports what it sees")
            self.assertEqual(status["admission"], "UNKNOWN",
                             "a state that cannot be read is never reported as ready")
            self.assertEqual(status["blocked_reason"], "AUTHORITY_HISTORY_UNRESOLVED")
            self.assertEqual(status["state_error"]["reason"], "STATE_SCHEMA_INVALID")
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
            self.assertEqual(code, 2, "no entry runs on a state that contradicts itself")
            self.assertEqual(payload["reason"], "STATE_SCHEMA_INVALID")
        finally:
            state_path.write_bytes(original)
        code, status = self.cli("status")
        self.assertEqual(status["admission"], "READY")

    def test_a_write_lease_of_another_release_is_refused(self):
        """A write lease is a permission of one binding."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        state_path = self.authority / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        state["write_lease"] = {
            "owner_task": self.owner_task, "nonce": "0123456789abcdef",
            "generation": 1, "release_sha256": "c" * 64, "release_id": "OTHER",
            "started_at": "2026-01-01T00:00:00+00:00",
        }
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status is read-only and reports what it sees")
            self.assertEqual(status["admission"], "UNKNOWN",
                             "a lease of another release is never reported as ready")
            self.assertEqual(status["blocked_reason"], "AUTHORITY_HISTORY_UNRESOLVED")
            self.assertEqual(status["state_error"]["reason"], "STATE_SCHEMA_INVALID")
        finally:
            state_path.write_bytes(original)
        code, status = self.cli("status")
        self.assertEqual(status["admission"], "READY")

    def test_the_authority_must_be_anchored_in_the_project(self):
        """The authority of this project is not a link out of the project."""
        outside = self.root / "outside-authority"
        outside.mkdir()
        self.authority.parent.mkdir(parents=True, exist_ok=True)
        self.authority.symlink_to(outside)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "AUTHORITY_PATH_NOT_ANCHORED")
        self.assertEqual(self.fake.calls, [], "no child is started")
        self.assertEqual(sorted(path.name for path in outside.iterdir()), [],
                         "the foreign authority is never read")

    def test_the_release_is_read_exactly_once(self):
        """The digest and the parsed release belong to the same bytes.

        The status is read-only: a legitimate first call on a project that has
        no authority yet reports the unknown snapshot of the approved contract
        and it reads the release exactly once.  The refusal of that call is
        reported with its payload, so a next run names its reason.
        """
        real_read = run_delivery.read_descriptor_bytes
        expected_release_path = self.release_path
        reads = []

        def counting_read(fd, path=None):
            # The content of the release crosses the tool at the descriptor
            # it is read from: one buffer acquisition is one parsed snapshot.
            if str(path) == str(expected_release_path):
                reads.append(str(path))
            return real_read(fd, path)

        with mock.patch.object(run_delivery, "read_descriptor_bytes", counting_read):
            code, payload = self.cli("status")
        self.assertEqual(code, 0,
                         "the status of a project without an authority: %s" % payload)
        self.assertEqual(len(reads), 1, "the release is read exactly once: %s" % reads)
        # The positive control of the contract: the absent authority is
        # reported as unknown and the read-only status creates nothing.
        self.assertIsNone(payload.get("state"))
        self.assertEqual(payload.get("state_admission"), "UNKNOWN")
        self.assertEqual(payload.get("admission"), "UNKNOWN")
        self.assertFalse((self.authority / run_delivery.STATE_FILENAME).exists(),
                         "the status creates no state")
        self.assertFalse((self.authority / run_delivery.JOURNAL_FILENAME).exists(),
                         "the status creates no journal")
        self.assertFalse((self.authority / run_delivery.LOCK_FILENAME).exists(),
                         "the status creates no barrier")

    def test_two_slots_that_ask_for_different_assertions_are_refused(self):
        """Two different qualifications of one run are refused before it runs."""
        release = self.make_release()
        slots = release["case_bindings"]["PROC0-13"]["required_evidence"]
        second = dict(slots[1])
        second["slot_id"] = "L1_DIRECT_FAIL_OTHER"
        second["expected_failure_requirement"] = {"assertion": "OTHER_ASSERTION",
                                                  "cleanup_required": True}
        slots.append(second)
        self.write_release(release)
        code, payload = self.cli("run", "--command-id", "direct-fail", "--run-id", "run-b")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "RELEASE_FAILURE_QUALIFICATION_AMBIGUOUS")
        self.assertEqual(self.fake.calls, [], "the refusal happens before any run")

    def test_an_unqualified_credential_publishes_nothing(self):
        """A specified failure that the credential does not qualify is refused.

        The preflight refusal of an ambiguous qualification is bypassed on
        purpose here: the publication gate must refuse the run on its own.
        """
        release = self.make_release()
        slots = release["case_bindings"]["PROC0-13"]["required_evidence"]
        second = dict(slots[1])
        second["slot_id"] = "L1_DIRECT_FAIL_OTHER"
        second["expected_failure_requirement"] = {"assertion": "OTHER_ASSERTION",
                                                  "cleanup_required": True}
        slots.append(second)
        self.write_release(release)
        self.fake.inner_exit = 1
        self.fake.log_text = "TOOL_HELPER_EXPECTED_FAILURE\n"
        with mock.patch.object(run_delivery, "_ambiguous_failure_requirements",
                               lambda release: []):
            code, payload = self.cli("run", "--command-id", "direct-fail", "--run-id", "run-b")
        self.assertEqual(code, 2)
        self.assertEqual(payload["blocked_reason"], "CASE_QUALIFICATION_NOT_PROVEN")
        self.assertIsNone(payload["receipt_path"], "an unqualified run writes no receipt")
        self.assertFalse(payload["admitted"])
        journal = (self.authority / "journal.jsonl").read_text()
        self.assertNotIn("run-admitted", journal,
                         "an unqualified run produces no run-admitted event")

    # -- the post021 completeness repair: path, window, observation and entry --

    def legal_lease_nonce(self):
        """A nonce of the shape the production itself writes.

        The end write closes a lease of one owner; the argument it takes is
        the nonce of that lease.  This shape comes from the fixture and not
        from the state under test: a refused state never lends a successful
        precondition to the entry that has to be refused.
        """
        return "nonce-" + ("ab" * 12)

    def authority_entry_matrix(self, accepted, state_bytes, journal_bytes):
        """Every write entry of the authority against one refused authority.

        The accepted map gives the reason that each entry may answer with.
        An entry that does not apply to this shape answers with its own reason
        and never with a fabricated one.  No entry may advance the state, the
        journal, the captures or the barrier.

        Every entry is called with the arguments its own parser requires, so
        that it reaches the authority matrix instead of the argument parser:
        the end write needs the nonce and the generation of the lease it
        closes.  Without them the entry would leave through argparse with a
        SystemExit and would prove nothing about the authority.
        """
        results = {}
        entries = (("run", ("--command-id", "direct", "--run-id", "run-c")),
                   ("begin-write", ()),
                   ("end-write", ("--nonce", self.legal_lease_nonce(),
                                  "--generation", str(self.release["generation"]))),
                   ("rebind", ()),
                   ("request-cancel", ("--run-id", "run-a")))
        for command, extra in entries:
            code, payload = self.cli(command, *extra)
            results[command] = (code, payload)
            self.assertEqual(code, 2, "%s must be refused: %s" % (command, payload))
            self.assertIn(payload.get("reason"), accepted[command],
                          "%s must answer with its own reason: %s" % (command, payload))
            self.assertEqual((self.authority / "state.json").read_bytes(), state_bytes,
                             "%s must not advance the state" % command)
            self.assertEqual((self.authority / "journal.jsonl").read_bytes(), journal_bytes,
                             "%s must not advance the journal" % command)
            self.assertEqual(len(self.fake.calls), 1,
                             "%s must start no second child" % command)
            self.assertFalse((self.authority / run_delivery.LOCK_FILENAME).exists(),
                             "%s must leave no barrier behind" % command)
        for suffix in (".claim.json", ".cmd.json", ".inputs.json", ".txt", ".exit",
                       ".result.json"):
            self.assertTrue((self.recorder_dir / ("capture-a" + suffix)).is_file(),
                            "the original capture of the first run is not consumed")
            self.assertFalse((self.recorder_dir / ("capture-c" + suffix)).exists(),
                             "a refused entry occupies no capture")
        return results

    def assert_a_foreign_lock_is_never_cleared(self):
        """A lock of somebody else is never removed by a refused entry.

        The write entries answer with the reason of the lock and the status
        answers with the lock it sees: no entry clears a lock that it does
        not own.
        """
        self.authority.mkdir(parents=True, exist_ok=True)
        lock = self.authority / run_delivery.LOCK_FILENAME
        lock.write_text(json.dumps({"nonce": "another-owner", "pid": 1}))
        before = lock.read_bytes()
        for command, extra in (("run", ("--command-id", "direct", "--run-id", "run-c")),
                               ("begin-write", ()),
                               ("rebind", ())):
            code, payload = self.cli(command, *extra)
            self.assertEqual(code, 2, command)
            self.assertEqual(payload.get("reason"), "LOCK_HELD_UNRECOGNISED", command)
            self.assertTrue(lock.exists(), "%s must not clear the lock of another owner" % command)
            self.assertEqual(lock.read_bytes(), before,
                             "%s must not rewrite the lock of another owner" % command)
        code, payload = self.cli("status")
        self.assertEqual(code, 0, "the status is read-only")
        self.assertEqual(payload.get("admission"), "BLOCKED")
        self.assertEqual(payload.get("blocked_reason"), "LOCK_IN_PLACE")
        self.assertTrue(lock.exists(), "the status must not clear the lock of another owner")
        self.assertEqual(lock.read_bytes(), before,
                         "the status must not rewrite the lock of another owner")
        lock.unlink()

    def test_an_ancestor_link_in_the_authority_path_is_refused_without_reading_it(self):
        """An ancestor of the authority that is a link moves the authority out.

        The foreign directory is never read and the authority of the project
        is never created inside it.  The probe watches the real content reads
        of the runner: the content of a file enters the runner at the
        descriptor it is read from.  The path API of the fixture is watched
        as well, so the foreign file is proven to be unread by both of them.
        """
        outside = self.root / "outside-var"
        outside.mkdir()
        sentinel = outside / "sentinel.txt"
        sentinel.write_text("sentinel-marker\n")
        self.project.joinpath("var").symlink_to(outside)
        reads = []
        path_reads = []
        real_read = run_delivery.read_descriptor_bytes
        real_read_bytes = Path.read_bytes
        real_read_text = Path.read_text

        def tracking_read(fd, path=None):
            # The content of a file crosses the tool at the descriptor it is
            # read from: that is the boundary this probe watches.  One call
            # is one buffer acquisition and not one chunk of a read.
            reads.append(str(path))
            return real_read(fd, path)

        def tracking_read_bytes(path_obj, *args, **kwargs):
            # The first argument of the path API is the path itself and not
            # the test case: the real function is called with it.
            path_reads.append(str(path_obj))
            return real_read_bytes(path_obj, *args, **kwargs)

        def tracking_read_text(path_obj, *args, **kwargs):
            path_reads.append(str(path_obj))
            return real_read_text(path_obj, *args, **kwargs)

        with mock.patch.object(run_delivery, "read_descriptor_bytes", tracking_read), \
                mock.patch.object(Path, "read_bytes", tracking_read_bytes), \
                mock.patch.object(Path, "read_text", tracking_read_text):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        # The artefact root of the release is the first level of the one
        # anchoring matrix and it catches the link before the authority is
        # touched.  The authority itself is anchored by the same matrix: the
        # linked authority has its own case.
        self.assertEqual(payload["reason"], "RELEASE_STATE_ROOT_NOT_ANCHORED",
                         "the refusal names the anchoring, not something else")
        self.assertEqual(self.fake.calls, [], "no child is started")
        # The positive control of the probe: the release of this project is
        # really acquired at the content seam, so the zero read of the
        # foreign file below is a fact and not a blind probe.
        self.assertIn(str(self.release_path), reads,
                      "the probe sees the content of the release: %s" % reads)
        self.assertFalse(any(str(sentinel) in path for path in reads),
                         "the foreign file is never read: %s" % reads)
        self.assertFalse(any(str(sentinel) in path for path in path_reads),
                         "the foreign file is never read: %s" % path_reads)
        self.assertEqual(sorted(path.name for path in outside.iterdir()), ["sentinel.txt"],
                         "the authority is never created inside the foreign directory")

    def test_a_linked_authority_state_is_never_read_through(self):
        """The state entry is a link: its content behind it is never read."""
        outside = self.root / "outside-state"
        outside.mkdir()
        sentinel = outside / "state.json"
        sentinel.write_text(json.dumps({"format": "narralens.proc0-state@2"}))
        self.authority.mkdir(parents=True, exist_ok=True)
        entry = self.authority / run_delivery.STATE_FILENAME
        entry.symlink_to(sentinel)
        reads = []
        real_read = run_delivery.read_descriptor_bytes

        def tracking_read(fd, path=None):
            # The content of a file crosses the tool at the descriptor it is
            # read from: that is the boundary this probe watches.
            reads.append(str(path))
            return real_read(fd, path)

        with mock.patch.object(run_delivery, "read_descriptor_bytes", tracking_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "STATE_ENTRY_UNRESOLVED")
        self.assertEqual(self.fake.calls, [], "no child is started")
        # The positive control of the probe: the release of this project is
        # really acquired at the content seam, so the zero read of the linked
        # content below is a fact and not a blind probe.
        self.assertIn(str(self.release_path), reads,
                      "the probe sees the content of the release: %s" % reads)
        self.assertFalse(any(str(sentinel) in path for path in reads),
                         "the linked content is never read: %s" % reads)
        # The same entry that is a dangling link is refused the same way.
        entry.unlink()
        entry.symlink_to(outside / "missing.json")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "STATE_ENTRY_UNRESOLVED")
        self.assertEqual(self.fake.calls, [], "no child is started on a dangling entry")

    def test_the_publication_that_committed_and_then_failed_keeps_its_observation(self):
        """The publication keeps its own observation entry after a failure.

        The publication really committed, its durability was proven inside the
        transaction, and only then the caller saw an ordinary error.  The
        observation of that transaction keeps what the transaction really
        proved: the event and the sequence that were committed, the proven
        durability and the real clearance of the barrier.  A failure that
        happens after the transaction completed never lowers what it proved.
        """
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-admitted":
                raise RuntimeError("boom")
            return result

        with mock.patch.object(run_delivery, "commit_event", failing_commit), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        journal = (self.authority / run_delivery.JOURNAL_FILENAME).read_text()
        records = [json.loads(line) for line in journal.splitlines() if line.strip()]
        published = [record for record in records if record.get("action") == "run-admitted"]
        self.assertEqual(len(published), 1, "the publication was written exactly once")
        observations = payload["commit_observation"]
        entries = [item for item in observations if item.get("phase") == "run-admitted"]
        self.assertEqual(len(entries), 1,
                         "the publication keeps one observation entry: %s" % observations)
        entry = entries[0]
        self.assertEqual(entry["commit"]["outcome"], "PROVEN",
                         "the committed event is proven by the authority")
        self.assertEqual(entry["commit"]["event_id"], published[0]["event_id"])
        self.assertEqual(entry["commit"]["sequence"], published[0]["sequence"])
        self.assertEqual(entry["commit"]["replacement"], "REPLACED")
        self.assertEqual(entry["commit"]["durability"], "PROVEN",
                         "the transaction proved its own durability before it failed: %s" % entry)
        self.assertEqual(entry["clearance"], "RELEASED",
                         "the real clearance of the barrier is kept")
        self.assertEqual(entry["cleanup"], "COMPLETE")
        # Two different records, two different names.  The entry is the
        # failure of the transaction itself: its phase is the action of the
        # transaction, its failure record is built from the failure stage
        # alone and therefore carries the default reason of that stage.
        self.assertEqual(entry["phase"], "run-admitted",
                         "the observation belongs to the publication")
        self.assertEqual(entry["failure"]["phase"], "publish",
                         "the failure happened in the publication")
        self.assertEqual(entry["failure"]["type"], "RuntimeError")
        self.assertEqual(entry["failure"]["reason"], "ORDINARY_PUBLISH_FAILED",
                         "the failure record carries the default reason of its stage")
        self.assertIn("boom", entry["failure"]["message"])
        # The facts of the authority and of the payload agree.
        observed = payload["observed_authority"]
        self.assertEqual(observed["committed_head"]["event_id"], published[0]["event_id"])
        self.assertEqual(observed["slot_publication"], "COMMITTED")
        self.assertEqual(observed["admission"], "READY")
        self.assertEqual(payload["admission"], "READY",
                         "the disk is really ready and the error does not masquerade as a block")
        self.assertEqual(payload["state_admission"], "READY")
        self.assertFalse(payload["admitted"],
                         "the call that saw the error reports that it did not finish")
        self.assertEqual(payload["status"], "PUBLISHED_WITH_CLIENT_ERROR",
                         "the error of the call is not a persistent block of the run")
        # The payload carries the other record: what the caller of the
        # publication saw.  Its reason is the explicit one of the uncertain
        # outcome, not the default reason of the failure record.
        publish_error = payload["publish_error"]
        self.assertEqual(publish_error["phase"], "publish")
        self.assertEqual(publish_error["type"], "RuntimeError")
        self.assertEqual(publish_error["reason"], "ORDINARY_PUBLISH_OUTCOME_UNKNOWN",
                         "the caller sees the uncertain outcome of the transaction")
        self.assertIn("boom", publish_error["message"])
        self.assertEqual(publish_error["clearance"], "RELEASED",
                         "the real clearance of the barrier is kept on both records")
        # The commit that really happened is the anchor of both records.
        self.assertEqual(payload["admitted_event_id"], published[0]["event_id"],
                         "the committed publication is the anchor of the caller")
        self.assertEqual(payload["admitted_sequence"], published[0]["sequence"])
        self.assertEqual(observed["committed_action"], "run-admitted")
        self.assertEqual(observed["committed_run_id"], "run-a")
        self.assertFalse((self.authority / run_delivery.LOCK_FILENAME).exists(),
                         "the barrier of the publication was released")
        state = self.state()
        self.assertEqual(state["admission"], "READY")
        self.assertEqual(state["slot"]["publication"], "COMMITTED")
        code, status = self.cli("status")
        self.assertEqual(code, 0)
        self.assertEqual(status["admission"], "READY",
                         "the next status agrees with the disk")

    def test_a_publication_whose_barrier_stayed_held_closes_the_successor(self):
        """A publication that committed behind a barrier that stayed is closed.

        The commit is proven, the barrier is held and the successor is
        refused by that barrier.  The payload reports the blocked barrier and
        not a ready authority.
        """
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event
        real_close = run_delivery._close_handle
        seen = {"fd": None, "identity": None}

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-admitted":
                raise RuntimeError("boom")
            return result

        def failing_close(fd, role="transaction"):
            if role == "publication":
                seen["fd"] = fd
                seen["identity"] = self.fd_identity(fd)
                self.register_fault_fd(fd)
                raise OSError(5, "close refused")
            return real_close(fd, role)

        with mock.patch.object(run_delivery, "commit_event", failing_commit), \
                mock.patch.object(run_delivery, "_close_handle", failing_close), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"])
        self.assertEqual(payload["admission"], "BLOCKED",
                         "a barrier that stayed in place is not an executable authority")
        self.assertEqual(payload["blocked_reason"], "COMMIT_CLEANUP_BLOCKED")
        entries = [item for item in payload["commit_observation"]
                   if item.get("phase") == "run-admitted"]
        self.assertEqual(len(entries), 1, "the publication keeps its observation entry")
        self.assertEqual(entries[0]["commit"]["outcome"], "PROVEN",
                         "the commit itself was proven before the barrier failed")
        self.assertEqual(entries[0]["clearance"], "HELD")
        self.assertEqual(entries[0]["cleanup"], "BLOCKED")
        self.assertTrue((self.authority / run_delivery.LOCK_FILENAME).exists(),
                        "the barrier stays in place")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED",
                         "the retained barrier closes the successor")
        self.assertEqual(len(self.fake.calls), 1, "the refused successor starts no child")
        self.close_fault_fd(seen["fd"], seen["identity"])

    def test_a_publication_whose_clearance_could_not_be_observed_closes_the_successor(self):
        """A publication whose barrier cannot be observed any more is closed.

        The commit is proven and the clearance of the barrier is unknown: the
        observation says UNKNOWN instead of a definite fact, the barrier stays
        on disk and the successor is refused by it.
        """
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event
        lock_path = self.authority / run_delivery.LOCK_FILENAME

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-admitted":
                # The identity of the barrier cannot be observed any more:
                # the entry on disk is no longer readable as a lock.
                lock_path.write_text("{not a lock")
                raise RuntimeError("boom")
            return result

        with mock.patch.object(run_delivery, "commit_event", failing_commit), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        self.assertFalse(payload["admitted"], "the call that saw the error did not finish")
        self.assertEqual(payload["admission"], "BLOCKED",
                         "a barrier that cannot be observed is not an executable authority")
        self.assertEqual(payload["blocked_reason"], "COMMIT_CLEANUP_BLOCKED")
        entries = [item for item in payload["commit_observation"]
                   if item.get("phase") == "run-admitted"]
        self.assertEqual(len(entries), 1, "the publication keeps its observation entry")
        self.assertEqual(entries[0]["commit"]["outcome"], "PROVEN",
                         "the commit itself was proven before the barrier failed")
        self.assertEqual(entries[0]["clearance"], "UNKNOWN",
                         "a clearance that cannot be observed is unknown and not definite")
        self.assertEqual(entries[0]["cleanup"], "UNKNOWN",
                         "the cleanup of an unobservable barrier is unknown and not blocked")
        self.assertTrue(lock_path.exists(), "the barrier stays in place")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED",
                         "the retained barrier closes the successor")
        self.assertEqual(len(self.fake.calls), 1, "the refused successor starts no child")

    def test_a_post_source_read_window_that_closes_keeps_the_outer(self):
        """The post source re-read fails: the outer exit is kept and the run is refused.

        The fault hits the narrow read window after the child was waited, not
        the preflight of the same files.
        """
        counting, waits = self.counting_popen()
        real_sha = run_delivery.sha256_constrained
        recorded = {str(self.project / row["path"])
                    for row in self.release["recorded_source"]}
        hits = {"n": 0, "read": 0}

        def failing_sha(path, base=None, pin=False):
            # The re-read of the recorded source after the child was waited is
            # the narrow window that is closed here.  The preflight of the same
            # source happens before the wait, and the capture digests are read
            # by another function, so neither of them is touched here.
            if self.fake.wait_called and str(path) in recorded:
                hits["n"] += 1
                if hits["n"] == 1:
                    raise run_delivery.AdmissionError("FILE_UNREADABLE",
                                                      {"path": str(path)})
            else:
                hits["read"] += 1
            return real_sha(path, base=base, pin=pin)

        with mock.patch.object(run_delivery, "sha256_constrained", failing_sha), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1, "the fault hit the post source read exactly once")
        self.assertGreater(hits["read"], 0,
                           "the normal path reads the recorded source: %s" % hits)
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        self.assertEqual(code, 2)
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the outer exit that was really observed is kept")
        self.assertTrue(payload["recorder_epoch_verified"],
                        "the identity that was really proven is kept")
        self.assertFalse(payload["metadata_ok"])
        self.assertFalse(payload["admitted"], "the run is not admitted")
        problems = [item for item in payload["metadata_problems"]
                    if item.get("phase") == "post-source-observation"]
        self.assertEqual(len(problems), 1, "the failure keeps its phase: %s"
                         % payload["metadata_problems"])
        self.assertEqual(problems[0]["reason"], "FILE_UNREADABLE")
        self.assertIsNone(payload["receipt_path"], "no receipt is written")
        self.assertIsNone(payload["admitted_event_id"], "nothing is published")
        # The successor is closed by the authority that this run left blocked.
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "ADMISSION_BLOCKED")
        self.assertEqual(len(self.fake.calls), 1,
                         "the refused successor starts no second child")

    def test_a_digest_row_failure_keeps_the_outer(self):
        """The digests of the pinned rows fail: the outer exit is kept."""
        counting, waits = self.counting_popen()
        hits = {"n": 0}

        def failing_rows(*args, **kwargs):
            hits["n"] += 1
            raise RuntimeError("boom")

        with mock.patch.object(run_delivery, "digest_rows", failing_rows), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1, "the fault hit the digest rows exactly once")
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        self.assertEqual(code, 2)
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the outer exit that was really observed is kept")
        self.assertFalse(payload["metadata_ok"])
        problems = [item for item in payload["metadata_problems"]
                    if item.get("phase") == "capture-digest"]
        self.assertEqual(len(problems), 1, "the failure keeps its phase: %s"
                         % payload["metadata_problems"])
        self.assertEqual(problems[0]["type"], "RuntimeError")
        self.assertIn("boom", problems[0]["message"])
        self.assertIsNone(payload["receipt_path"], "no receipt is written")
        # The successor is closed by the authority that this run left blocked.
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "ADMISSION_BLOCKED")
        self.assertEqual(len(self.fake.calls), 1,
                         "the refused successor starts no second child")

    def test_a_capture_digest_failure_keeps_the_outer(self):
        """The digests of the original pieces fail: the outer exit is kept."""
        counting, waits = self.counting_popen()
        hits = {"n": 0}

        def failing_digests(*args, **kwargs):
            hits["n"] += 1
            raise RuntimeError("boom")

        with mock.patch.object(run_delivery, "capture_digests", failing_digests), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1, "the fault hit the capture digests exactly once")
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        self.assertEqual(code, 2)
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the outer exit that was really observed is kept")
        self.assertFalse(payload["metadata_ok"])
        problems = [item for item in payload["metadata_problems"]
                    if item.get("phase") == "capture-digest"]
        self.assertEqual(len(problems), 1, "the failure keeps its phase: %s"
                         % payload["metadata_problems"])
        self.assertIsNone(payload["receipt_path"], "no receipt is written")
        # The successor is closed by the authority that this run left blocked.
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "ADMISSION_BLOCKED")
        self.assertEqual(len(self.fake.calls), 1,
                         "the refused successor starts no second child")

    def test_a_group_scan_failure_keeps_the_outer(self):
        """The scan of the group fails: the outer exit is kept.

        The fault hits the narrow scan of the group after the child was
        waited and it hits exactly once.  The resource of the run stays
        unknown, the exit that was really observed is kept and the successor
        is closed by the unknown slot that this run left behind.
        """
        counting, waits = self.counting_popen()
        hits = {"n": 0}

        def failing_scan(pgid, exclude_pids=()):
            hits["n"] += 1
            raise RuntimeError("boom")

        with mock.patch.object(run_delivery, "scan_group_members", failing_scan), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(hits["n"], 1, "the fault hit the group scan exactly once")
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        self.assertEqual(code, 2)
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the outer exit that was really observed is kept")
        self.assertTrue(payload["recorder_epoch_verified"],
                        "the identity that was really proven is kept")
        self.assertFalse(payload["metadata_ok"])
        self.assertEqual(payload["resource_status"], "UNKNOWN",
                         "a group that cannot be scanned is never signed clean")
        problems = [item for item in payload["metadata_problems"]
                    if item.get("phase") == "resource-group-scan"]
        self.assertEqual(len(problems), 1, "the failure keeps its phase: %s"
                         % payload["metadata_problems"])
        self.assertEqual(problems[0]["type"], "RuntimeError")
        self.assertIn("boom", problems[0]["message"])
        self.assertFalse(payload["admitted"], "the run is not admitted")
        self.assertIsNone(payload["receipt_path"], "no receipt is written")
        # The successor is closed by the unknown slot that this run left.
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY")
        self.assertEqual(len(self.fake.calls), 1,
                         "the refused successor starts no second child")

    def test_a_base_exception_in_the_narrow_layer_is_never_an_ordinary_refusal(self):
        """A BaseException in the narrow layer is not swallowed.

        The ordinary failures of the narrow layers are settled inside the run
        and they never become an unstructured error.  A BaseException is not
        an ordinary failure: it is never caught by that settlement and it
        never becomes a structured refusal of the entry.
        """
        counting, waits = self.counting_popen()

        def failing_scan(pgid, exclude_pids=()):
            raise KeyboardInterrupt("interrupted")

        with mock.patch.object(run_delivery, "scan_group_members", failing_scan), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            with self.assertRaises(KeyboardInterrupt):
                self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(waits["n"], 1, "the owner waited for the returned child exactly once")

    def test_a_wait_failure_leaves_the_exit_unknown_and_is_never_waited_twice(self):
        """The wait of the returned child fails: the exit stays unknown.

        The owner waits exactly once, the exit of the child was never observed
        and is not written as zero, the resource is unknown and the run is
        not admitted.
        """
        counting, waits = self.counting_popen()
        real_popen = self.fake.popen

        def failing_wait_popen(*args, **kwargs):
            child = real_popen(*args, **kwargs)

            def failing_wait():
                waits["n"] += 1
                raise RuntimeError("the wait failed")

            child.wait = failing_wait
            return child

        with mock.patch.object(run_delivery.subprocess, "Popen", failing_wait_popen):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        self.assertEqual(code, 2)
        self.assertIsNone(payload["recorder_wait_returncode"],
                          "the exit of the child was never observed and is not a zero")
        self.assertFalse(payload["admitted"], "the run is not admitted")
        self.assertEqual(payload["admission"], "BLOCKED")
        self.assertEqual(payload["resource_status"], "UNKNOWN",
                         "the resource of a child that was never observed is unknown")
        self.assertTrue(payload["recorder_epoch_verified"],
                        "the identity that was really proven is kept")
        # The exit that was never observed is its own problem; the failure
        # that caused it is kept in the detail of that problem.
        problems = [item for item in payload["metadata_problems"]
                    if item.get("problem") == "recorder_exit_never_observed"]
        self.assertEqual(len(problems), 1,
                         "the exit that was never observed is one problem: %s"
                         % payload["metadata_problems"])
        detail = problems[0].get("detail") or {}
        self.assertEqual(detail.get("phase"), "child-wait",
                         "the failure keeps its own phase")
        self.assertEqual(detail.get("type"), "RuntimeError")
        self.assertEqual(detail.get("reason"), "ORDINARY_CHILD_WAIT_FAILED")
        self.assertIn("the wait failed", detail.get("message") or "")
        context = detail.get("context") or {}
        self.assertTrue(context.get("recorder_epoch_verified"),
                        "the identity that was really proven is kept in the context")
        self.assertEqual((context.get("identity_persist") or {}).get("persisted"), True,
                         "the identity of the child was persisted")
        self.assertIsNone(payload["receipt_path"], "no receipt is written")
        self.assertIsNone(payload["admitted_event_id"], "nothing is published")
        # The successor is closed by the unknown slot that this run left.
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY")
        self.assertEqual(len(self.fake.calls), 1,
                         "the refused successor starts no second child")

    def test_a_bad_top_level_sequence_is_not_advanced_by_any_entry(self):
        """A state that contradicts its committed head is never advanced.

        The refusal comes from the one authority matrix: the state and the
        head are one fact and every entry answers with that fact.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        state = json.loads(original_state.decode("utf-8"))
        state["sequence"] = state["sequence"] + 5
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        broken_state = state_path.read_bytes()
        try:
            results = self.authority_entry_matrix(
                {"run": ("STATE_SCHEMA_INVALID",),
                 "begin-write": ("STATE_SCHEMA_INVALID",),
                 "end-write": ("STATE_SCHEMA_INVALID",),
                 "rebind": ("STATE_SCHEMA_INVALID",),
                 "request-cancel": ("STATE_SCHEMA_INVALID",)},
                broken_state, original_journal)
            detail = results["run"][1].get("detail") or {}
            self.assertIn("a committed state must agree with the committed head",
                          detail.get("problems") or [],
                          "the refusal comes from the one authority matrix")
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status is read-only")
            self.assertEqual(status["admission"], "UNKNOWN",
                             "a state that cannot be read is never reported as ready")
            self.assertEqual(status["blocked_reason"], "AUTHORITY_HISTORY_UNRESOLVED")
            self.assertEqual(status["state_error"]["reason"], "STATE_SCHEMA_INVALID")
            self.assert_a_foreign_lock_is_never_cleared()
        finally:
            state_path.write_bytes(original_state)
        code, status = self.cli("status")
        self.assertEqual(status["admission"], "READY",
                         "the restored authority is admissible again")

    def test_a_lease_of_another_binding_is_not_advanced_by_any_entry(self):
        """A write lease of another binding is never advanced by any entry."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        state = json.loads(original_state.decode("utf-8"))
        state["write_lease"] = {
            "owner_task": self.owner_task, "nonce": "0123456789abcdef", "generation": 1,
            "release_sha256": "c" * 64, "release_id": "OTHER",
            "started_at": "2026-01-01T00:00:00+00:00",
        }
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "WRITE_LEASE_HELD"
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        broken_state = state_path.read_bytes()
        try:
            results = self.authority_entry_matrix(
                {"run": ("STATE_SCHEMA_INVALID",),
                 "begin-write": ("STATE_SCHEMA_INVALID",),
                 "end-write": ("STATE_SCHEMA_INVALID",),
                 "rebind": ("STATE_SCHEMA_INVALID",),
                 "request-cancel": ("STATE_SCHEMA_INVALID",)},
                broken_state, original_journal)
            detail = results["run"][1].get("detail") or {}
            self.assertIn("the write lease does not belong to the bound release",
                          detail.get("problems") or [],
                          "the refusal comes from the one authority matrix")
            code, status = self.cli("status")
            self.assertEqual(code, 0)
            self.assertEqual(status["admission"], "UNKNOWN")
            self.assert_a_foreign_lock_is_never_cleared()
        finally:
            state_path.write_bytes(original_state)
        code, status = self.cli("status")
        self.assertEqual(status["admission"], "READY")

    def test_a_journal_of_another_format_is_not_advanced_by_any_entry(self):
        """A journal of another format is never advanced by any entry."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        records = [json.loads(line) for line in original_journal.decode("utf-8").splitlines()
                   if line.strip()]
        records[-1]["format"] = "narralens.proc0-event@1"
        journal_path.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))
        broken_journal = journal_path.read_bytes()
        try:
            results = self.authority_entry_matrix(
                {"run": ("JOURNAL_HISTORY_UNRESOLVED",),
                 "begin-write": ("JOURNAL_HISTORY_UNRESOLVED",),
                 # The end write needs a lease of its own: without one it
                 # answers with that reason and not with a fabricated one.
                 "end-write": ("NO_WRITE_LEASE",),
                 # The rebind of the very same release is refused by its own
                 # rule before it ever reaches the journal: the entry is
                 # closed, and it closes nothing.
                 "rebind": ("REBIND_NOT_A_NEW_RELEASE",),
                 "request-cancel": ("JOURNAL_HISTORY_UNRESOLVED",)},
                original_state, broken_journal)
            detail = results["run"][1].get("detail") or {}
            self.assertTrue(any("unsupported format" in problem
                                for problem in detail.get("problems") or []),
                            "the refusal comes from the one journal matrix: %s" % detail)
            code, status = self.cli("status")
            self.assertEqual(code, 0)
            self.assertEqual(status["admission"], "UNKNOWN",
                             "a history that cannot be proven is never ready")
            self.assertEqual(status["blocked_reason"], "AUTHORITY_HISTORY_UNRESOLVED")
            self.assert_a_foreign_lock_is_never_cleared()
        finally:
            journal_path.write_bytes(original_journal)
        code, status = self.cli("status")
        self.assertEqual(status["admission"], "READY")

    def test_a_journal_tail_beyond_the_head_is_not_advanced_by_any_entry(self):
        """A continuous tail beyond the committed head is never advanced."""
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        records = [json.loads(line) for line in original_journal.decode("utf-8").splitlines()
                   if line.strip()]
        last = records[-1]
        # The shape of that tail is not the fact under test: it carries the
        # action that this history knows and that has no frozen detail
        # shape, so the refusal is the one of the tail itself.
        tail = {
            "format": "narralens.proc0-event@2", "event_id": "evt-tail",
            "sequence": last["sequence"] + 1, "at": "2026-01-01T00:00:00+00:00",
            "action": "begin-write",
            "previous_head": {"sequence": last["sequence"], "event_id": last["event_id"]},
            "detail": {},
        }
        with open(journal_path, "a", encoding="utf-8") as handle:
            handle.write(json.dumps(tail, ensure_ascii=False, sort_keys=True) + "\n")
        broken_journal = journal_path.read_bytes()
        try:
            results = self.authority_entry_matrix(
                {"run": ("JOURNAL_HISTORY_UNRESOLVED",),
                 "begin-write": ("JOURNAL_HISTORY_UNRESOLVED",),
                 "end-write": ("NO_WRITE_LEASE",),
                 # The rebind of the very same release is refused by its own
                 # rule before it ever reaches the journal: the entry is
                 # closed, and it closes nothing.
                 "rebind": ("REBIND_NOT_A_NEW_RELEASE",),
                 "request-cancel": ("JOURNAL_HISTORY_UNRESOLVED",)},
                original_state, broken_journal)
            detail = results["run"][1].get("detail") or {}
            self.assertTrue(any("beyond the committed head" in problem
                                for problem in detail.get("problems") or []),
                            "the refusal comes from the one journal matrix: %s" % detail)
            code, status = self.cli("status")
            self.assertEqual(code, 0)
            self.assertEqual(status["admission"], "UNKNOWN",
                             "a history with a tail is never ready")
            self.assert_a_foreign_lock_is_never_cleared()
        finally:
            journal_path.write_bytes(original_journal)
        code, status = self.cli("status")
        self.assertEqual(status["admission"], "READY")

    def test_a_staged_publication_is_never_disclosed_as_a_published_one(self):
        """A staged publication is not a published one.

        The publication staged its state and the journal could not be
        appended: the slot on the disk already names a publication that was
        never committed.  The payload must not disclose that staged shape as
        a published one and the observation of the failed transaction must
        not claim a proven commit.
        """
        real_open = builtins.open
        real_commit = run_delivery.commit_event
        armed = {"on": False}

        def failing_journal(file, mode="r", *args, **kwargs):
            if armed["on"] and "a" in mode and str(file).endswith("journal.jsonl"):
                raise OSError(28, "no space left on device")
            return real_open(file, mode, *args, **kwargs)

        def arming_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            if action == "run-admitted":
                armed["on"] = True
            return real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)

        with mock.patch("builtins.open", failing_journal), \
                mock.patch.object(run_delivery, "commit_event", arming_commit):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"], "the run is not published")
        self.assertIsNone(payload["admitted_event_id"],
                          "a staged publication is not a published one: %s" % payload)
        self.assertIsNone(payload["admitted_sequence"])
        self.assertEqual(payload["admission"], "BLOCKED")
        state = self.state()
        self.assertTrue(state["pending_audit"], "the staged event stays pending")
        self.assertEqual(state["slot"]["publication"], "COMMITTED",
                         "the staged slot names the publication that was never committed")
        entries = [item for item in payload["commit_observation"]
                   if item.get("phase") == "run-admitted"]
        self.assertEqual(len(entries), 1, "the publication keeps its observation entry")
        self.assertNotEqual(entries[0]["commit"]["outcome"], "PROVEN",
                            "a transaction that did not sync is not proven: %s" % entries[0])
        self.assertEqual(entries[0]["commit"]["durability"], "UNKNOWN")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "LOCK_HELD_UNRECOGNISED",
                         "the retained barrier closes the successor")

    def test_a_publication_without_a_proven_commit_is_never_proven_by_a_read_back(self):
        """A publication that was not proven is not proven by the disk.

        The bytes of the event are on the disk and the durability of the
        transaction was never proven: the observation of the failed
        transaction must still say that it is unknown.
        """
        counting, waits = self.counting_popen()
        real_sync = run_delivery._fsync_dir_strict

        def failing_final_sync(path):
            # The final sync of a publication: the state on the disk already
            # names the committed event and is not the pending one.
            try:
                state = json.loads((self.authority / "state.json").read_text())
            except (OSError, ValueError):
                state = {}
            slot = state.get("slot") or {}
            if slot.get("publication") == "COMMITTED" and not state.get("pending_audit"):
                raise OSError(5, "the directory sync failed")
            return real_sync(path)

        with mock.patch.object(run_delivery, "_fsync_dir_strict", failing_final_sync), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        journal = (self.authority / run_delivery.JOURNAL_FILENAME).read_text()
        self.assertIn("run-admitted", journal, "the event really is on the disk")
        entries = [item for item in payload["commit_observation"]
                   if item.get("phase") == "run-admitted"]
        self.assertEqual(len(entries), 1, "the publication keeps its observation entry")
        self.assertEqual(entries[0]["commit"]["outcome"], "UNKNOWN",
                         "a read back of the disk never proves a transaction: %s" % entries[0])
        self.assertEqual(entries[0]["commit"]["durability"], "UNKNOWN")
        self.assertIsNone(payload["admitted_event_id"],
                          "a publication without a proof is not disclosed: %s" % payload)
        self.assertFalse(payload["admitted"], "the run is not published")
        self.assertEqual(payload["admission"], "BLOCKED",
                         "a publication that was not proven is not an executable authority")
        self.assertIsNotNone(payload.get("blocked_reason"),
                             "the refusal names the reason of the block: %s" % payload)

    def test_a_group_scan_that_fails_with_an_io_error_keeps_its_diagnosis(self):
        """A real I/O failure of the scan is more than an unknown resource."""
        counting, waits = self.counting_popen()

        def failing_scan(pgid, exclude_pids=()):
            raise OSError(5, "the group cannot be read")

        with mock.patch.object(run_delivery, "scan_group_members", failing_scan), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        self.assertEqual(payload["resource_status"], "UNKNOWN")
        problems = [item for item in payload["metadata_problems"]
                    if item.get("problem") == "resource_group_scan_failed"]
        self.assertEqual(len(problems), 1,
                         "the failure of the scan is kept: %s" % payload["metadata_problems"])
        self.assertEqual(problems[0]["phase"], "resource-group-scan")
        self.assertEqual(problems[0]["type"], "OSError")
        self.assertEqual(problems[0]["errno"], 5)
        self.assertFalse(payload["admitted"], "the run is not admitted")

    def test_a_publication_whose_late_cancel_belongs_to_another_terminal_is_refused(self):
        """A late cancel of another terminal does not publish this run.

        The late cancellation is proved on the committed prefix itself:
        the sequence that it names is not a committed sequence of that
        prefix, so the history is broken and the publication refuses it
        where every reader of that history reads it.
        """
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event

        def inserting_cancel(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-terminal":
                # A late cancellation of another terminal appears between the
                # terminal of this run and its publication.
                journal = Path(authority) / run_delivery.JOURNAL_FILENAME
                records = [json.loads(line) for line in
                           journal.read_text().splitlines() if line.strip()]
                last = records[-1]
                cancel = {
                    "format": "narralens.proc0-event@2",
                    "event_id": "evt-late-cancel-of-another-terminal",
                    "sequence": last["sequence"] + 1,
                    "at": "2026-01-01T00:00:00+00:00",
                    "action": "request-cancel-already-terminal",
                    "previous_head": {"sequence": last["sequence"],
                                      "event_id": last["event_id"]},
                    "detail": {"run_id": "another-run",
                               "terminal_event_id": last["event_id"],
                               "terminal_sequence": last["sequence"] + 7},
                }
                with open(journal, "a", encoding="utf-8") as handle:
                    handle.write(json.dumps(cancel, ensure_ascii=False,
                                             sort_keys=True) + "\n")
                # The tail is committed with it: the committed head of the
                # state follows the event, so the strict history of the
                # authority reaches it and the semantic gate judges it.
                state_path = Path(authority) / run_delivery.STATE_FILENAME
                state = json.loads(state_path.read_text())
                state["sequence"] = cancel["sequence"]
                state["event_id"] = cancel["event_id"]
                state["committed_head"] = {"sequence": cancel["sequence"],
                                           "event_id": cancel["event_id"]}
                state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
            return result

        with mock.patch.object(run_delivery, "commit_event", inserting_cancel), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"], "the run is not published")
        self.assertEqual(payload["publish_error"]["reason"], "JOURNAL_HISTORY_UNRESOLVED",
                         "the late cancel of another terminal is refused: %s" % payload)
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("the terminal sequence of a late cancellation is not committed"
                            in problem for problem in problems),
                        "the broken reference is named: %s" % problems)
        journal = (self.authority / run_delivery.JOURNAL_FILENAME).read_text()
        self.assertNotIn("run-admitted", journal, "no publication event is committed")
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2, "the next entry is refused")

    def test_a_publication_of_an_uncommitted_tail_is_refused_as_a_broken_history(self):
        """A tail of the journal that is not committed is a broken history.

        The late cancellation of another terminal is written after the
        committed head and the head is not moved: the strict history does not
        reach it, the publication is refused as an unresolved history and
        the tail is never taken for a committed one.
        """
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event

        def inserting_an_uncommitted_cancel(authority, new_state, action, detail=None,
                                            proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-terminal":
                journal = Path(authority) / run_delivery.JOURNAL_FILENAME
                records = [json.loads(line) for line in
                           journal.read_text().splitlines() if line.strip()]
                last = records[-1]
                cancel = {
                    "format": "narralens.proc0-event@2",
                    "event_id": "evt-uncommitted-tail",
                    "sequence": last["sequence"] + 1,
                    "at": "2026-01-01T00:00:00+00:00",
                    "action": "request-cancel-already-terminal",
                    "previous_head": {"sequence": last["sequence"],
                                      "event_id": last["event_id"]},
                    "detail": {"run_id": "another-run",
                               "terminal_event_id": last["event_id"],
                               "terminal_sequence": last["sequence"] + 7},
                }
                with open(journal, "a", encoding="utf-8") as handle:
                    handle.write(json.dumps(cancel, ensure_ascii=False,
                                             sort_keys=True) + "\n")
                # The committed head is not moved: the tail is not committed.
            return result

        with mock.patch.object(run_delivery, "commit_event",
                               inserting_an_uncommitted_cancel), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"], "the run is not published")
        self.assertEqual(payload["publish_error"]["reason"], "JOURNAL_HISTORY_UNRESOLVED",
                         "the commit refuses the history it cannot prove: %s" % payload)
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertEqual(problems, ["the journal has lines beyond the committed head"],
                         "the uncommitted tail is named: %s" % problems)
        journal = (self.authority / run_delivery.JOURNAL_FILENAME).read_text()
        self.assertNotIn("run-admitted", journal, "no publication event is committed")

    def test_the_authority_chain_is_proved_again_before_a_reservation(self):
        """A directory that an earlier call left behind is proved again.

        The first call creates the authority and cannot sync its parent: the
        directory stays.  The next call must not take it for a durable one:
        the chain is proved again before anything is reserved, and a chain
        that still cannot be proved reserves nothing and starts no child.
        """
        real_sync = run_delivery._fsync_dir_strict
        hits = {"n": 0}

        def failing_parent_sync(path):
            if Path(path).name == "process-admission":
                hits["n"] += 1
                return {"cleanup": "BLOCKED", "phase": "close", "errno": 5}
            return real_sync(path)

        with mock.patch.object(run_delivery, "_fsync_dir_strict", failing_parent_sync):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "AUTHORITY_DIRECTORY_CLEANUP_BLOCKED")
        self.assertEqual(hits["n"], 1, "the first call failed at the parent of the authority")
        self.assertTrue(self.authority.is_dir(), "the directory that was created stays")
        self.assertEqual(self.fake.calls, [], "no child is started")
        # The second call proves the chain again: it does not take the
        # leftover directory for a durable one.
        with mock.patch.object(run_delivery, "_fsync_dir_strict", failing_parent_sync):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "AUTHORITY_DIRECTORY_CLEANUP_BLOCKED")
        self.assertEqual(hits["n"], 2, "the chain was proved again before the reservation")
        self.assertEqual(self.fake.calls, [], "no child is started on the second call")
        # With the chain provable again the normal path works.
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0)
        self.assertEqual(len(self.fake.calls), 1, "the normal path starts its child")


    def test_a_recorder_behind_a_link_is_not_the_recorder_of_this_project(self):
        """A recorder behind a link is refused, whatever its bytes are.

        The file behind the link has the very same bytes, but the parent of
        the link is outside of the project: the recorder of this project is
        read through the directories of the project and never through a link
        that points out of it.  The refusal is the one of the constrained
        read itself, with the errno and the kind of the failure that really
        happened, and the content of the file behind the link is never read.
        """
        recorder = self.project / self.recorder_rel
        outside = self.root / "outside-docs"
        target = outside / Path(self.recorder_rel).relative_to("docs")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(recorder.read_bytes())
        real_read = run_delivery.read_descriptor_bytes
        content_reads = []

        def tracking_read(fd, path=None):
            content_reads.append(str(path))
            return real_read(fd, path)

        docs = self.project / "docs"
        os.rename(str(docs), str(self.root / "docs-moved"))
        docs.symlink_to(outside)
        with mock.patch.object(run_delivery, "read_descriptor_bytes", tracking_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the recorder behind a link is refused: %s" % payload)
        self.assertEqual(payload["reason"], "CONSTRAINED_READ_FAILED",
                         "the refusal names the constrained read: %s" % payload)
        detail = payload.get("detail") or {}
        self.assertEqual(detail.get("errno"), 20,
                         "the errno of the refusal is the one of the platform: %s" % detail)
        self.assertEqual(detail.get("reason"), "NotADirectoryError",
                         "the kind of the failure is kept: %s" % detail)
        self.assertEqual(detail.get("path"), str(recorder),
                         "the refusal names the file that could not be opened: %s" % detail)
        self.assertFalse(any(str(target) in path for path in content_reads),
                         "the file behind the link is never read: %s" % content_reads)
        self.assertEqual(self.fake.calls, [], "no child is started")
        self.assertFalse((self.authority / run_delivery.STATE_FILENAME).exists(),
                         "the refused run reserved nothing")
        # The control of the same probe: without the link the real recorder of
        # this project is really read.
        os.unlink(str(docs))
        os.rename(str(self.root / "docs-moved"), str(docs))
        content_reads[:] = []
        with mock.patch.object(run_delivery, "read_descriptor_bytes", tracking_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the restored recorder is read: %s" % payload)
        self.assertTrue(any(str(recorder) in path for path in content_reads),
                        "the real recorder of this project is really read: %s" % content_reads)

    def test_a_state_that_is_replaced_after_its_check_is_refused(self):
        """A file that is replaced after its check is refused before it is read.

        The authority of this project really exists and really holds a legal
        state: the presence of the state is checked and the file is replaced
        by a link right after that check.

        The refusal comes from the **pre-check layer** of the state read: the
        entry is now a link, so its own identity cannot be established and
        the content behind it is never read.  This case measures that layer;
        the race one layer later is measured by
        ``test_a_state_that_is_replaced_after_its_link_check_is_refused``.
        """
        # A legal authority with a legal state: the run before prepares it.
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the authority is prepared: %s" % payload)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        journal_before = journal_path.read_bytes()
        outside = self.root / "outside-state.json"
        outside.write_bytes(state_path.read_bytes())
        real_presence = run_delivery.path_presence
        real_read = run_delivery.read_descriptor_bytes
        # Every content read is recorded with the window it happened in: the
        # window opens when the swap is really complete, so a read before it
        # is the legal one and a read after it would be the violation.
        content_reads = []
        window = {"started": False}
        swapped = {"done": False}

        def swapping_presence(path):
            presence = real_presence(path)
            if not swapped["done"] and presence == "present" \
                    and Path(path) == state_path:
                swapped["done"] = True
                os.unlink(str(state_path))
                state_path.symlink_to(outside)
                window["started"] = True
            return presence

        def tracking_read(fd, path=None):
            content_reads.append([str(path), window["started"]])
            return real_read(fd, path)

        with mock.patch.object(run_delivery, "path_presence", swapping_presence), \
                mock.patch.object(run_delivery, "read_descriptor_bytes", tracking_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2, "the state that was replaced is refused: %s" % payload)
        self.assertTrue(swapped["done"], "the state was really replaced after its check")
        self.assertEqual(payload["reason"], "STATE_ENTRY_UNRESOLVED",
                         "the refusal comes from the identity of the entry: %s" % payload)
        detail = payload.get("detail") or {}
        self.assertEqual(detail.get("reason_detail"), "the entry is a link",
                         "the refusal names the link: %s" % detail)
        self.assertEqual(detail.get("path"), str(state_path),
                         "the refusal names the entry itself: %s" % detail)
        inside = [entry for entry in content_reads if entry[1]]
        before = [entry for entry in content_reads if not entry[1]]
        self.assertFalse(any(str(state_path) in entry[0] for entry in inside),
                         "after the swap the logical state is not read: %s" % content_reads)
        self.assertFalse(any(str(outside) in entry[0] for entry in inside),
                         "after the swap the state behind the link is not read: %s"
                         % content_reads)
        self.assertFalse(any(str(outside) in entry[0] for entry in content_reads),
                         "the state behind the link is never read: %s" % content_reads)
        # The preflight really read the legal state before the swap: that read
        # is on the record and is not a violation.
        self.assertTrue(any(str(state_path) in entry[0] for entry in before),
                        "the legal read before the swap is on the record: %s" % content_reads)
        self.assertEqual(journal_path.read_bytes(), journal_before,
                         "the refused run committed no event")
        self.assertTrue(state_path.is_symlink(),
                        "the state entry is still the link and was never written through")
        self.assertEqual(len(self.fake.calls), 1,
                         "the refused run starts no second child")


    def test_a_state_that_is_replaced_after_its_link_check_is_refused(self):
        """A state that is replaced after its link check is refused by the open.

        The authority of this project really exists and really holds a legal
        state.  The presence of the state is checked, the state is a regular
        file and the link check really answers "not a link"; right after that
        answer the file is replaced by a link.  The read that follows opens
        the name it was given under the constrained identity and the real
        open refuses it, so the content behind the link is never read.
        """
        case = self
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the authority is prepared: %s" % payload)
        state_path = case.authority / run_delivery.STATE_FILENAME
        journal_path = case.authority / run_delivery.JOURNAL_FILENAME
        journal_before = journal_path.read_bytes()
        outside = case.root / "outside-state-late.json"
        outside.write_bytes(state_path.read_bytes())
        real_is_symlink = Path.is_symlink
        real_read = run_delivery.read_descriptor_bytes
        content_reads = []
        window = {"started": False}
        swapped = {"done": False}
        answered = {"value": None}

        def swapping_is_symlink(path_self):
            # The real answer is taken first and the swap happens before that
            # answer is handed back, so the check really said "not a link".
            answer = real_is_symlink(path_self)
            if not swapped["done"] and answer is False \
                    and Path(path_self) == state_path:
                swapped["done"] = True
                answered["value"] = answer
                os.unlink(str(state_path))
                state_path.symlink_to(outside)
                window["started"] = True
            return answer

        def tracking_read(fd, path=None):
            content_reads.append([str(path), window["started"]])
            return real_read(fd, path)

        with mock.patch.object(Path, "is_symlink", swapping_is_symlink), \
                mock.patch.object(run_delivery, "read_descriptor_bytes", tracking_read):
            code, payload = case.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2, "the state that was replaced is refused: %s" % payload)
        self.assertTrue(swapped["done"],
                        "the state was really replaced after its link check")
        self.assertIs(answered["value"], False,
                      "the link check really answered that it is not a link")
        self.assertEqual(payload["reason"], "CONSTRAINED_READ_FAILED",
                         "the refusal comes from the constrained open: %s" % payload)
        detail = payload.get("detail") or {}
        self.assertEqual(detail.get("reason"), "OSError",
                         "the refusal is the one of the real open: %s" % detail)
        self.assertEqual(detail.get("errno"), errno.ELOOP,
                         "the errno of the open of a link: %s" % detail)
        inside = [entry for entry in content_reads if entry[1]]
        self.assertFalse(any(str(state_path) in entry[0] for entry in inside),
                         "after the swap the logical state is not read: %s" % content_reads)
        self.assertFalse(any(str(outside) in entry[0] for entry in inside),
                         "after the swap the state behind the link is not read: %s"
                         % content_reads)
        self.assertFalse(any(str(outside) in entry[0] for entry in content_reads),
                         "the state behind the link is never read: %s" % content_reads)
        # Here the link check really answered "not a link", so the logical
        # state is not read at all: not before the swap and not after it.
        self.assertFalse(any(str(state_path) in entry[0] for entry in content_reads),
                         "the logical state is never read in this race: %s" % content_reads)
        self.assertEqual(journal_path.read_bytes(), journal_before,
                         "the refused run committed no event")
        self.assertTrue(state_path.is_symlink(),
                        "the state entry is still the link and was never written through")
        self.assertEqual(len(case.fake.calls), 1,
                         "the refused run starts no second child")

    def test_the_content_probe_sees_the_state_of_a_normal_run(self):
        """The content probe really sees the logical state of a normal run.

        The probe watches the descriptor the state is read from, so a normal
        run has to show the logical state path in it.  Without this control a
        probe that never fires would look like a probe that proves nothing.
        """
        case = self
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the authority is prepared: %s" % payload)
        state_path = case.authority / run_delivery.STATE_FILENAME
        real_read = run_delivery.read_descriptor_bytes
        content_reads = []

        def tracking_read(fd, path=None):
            content_reads.append(str(path))
            return real_read(fd, path)

        with mock.patch.object(run_delivery, "read_descriptor_bytes", tracking_read):
            code, payload = case.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 0, "the normal run is admitted: %s" % payload)
        self.assertTrue(any(str(state_path) in path for path in content_reads),
                        "the probe really sees the logical state: %s" % content_reads)

    def test_a_no_child_commit_keeps_its_observation_beside_the_startup_error(self):
        """A run without a child keeps the facts of the commit that failed.

        The startup error stays the reason of the run and the observation of
        the transaction that could not be committed travels beside it: the
        durability of that transaction is unknown and it is never written as
        proven.
        """
        real_commit = run_delivery.commit_event

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            if action == "run-no-child":
                raise run_delivery.AdmissionError("STATE_REPLACE_FAILED", {})
            return real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)

        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError("cannot exec")), \
                mock.patch.object(run_delivery, "commit_event", failing_commit):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the real startup error stays the reason: %s" % payload)
        observation = (payload.get("detail") or {}).get("commit_observation")
        self.assertIsNotNone(observation,
                             "the observation of the failed commit is kept: %s" % payload)
        self.assertEqual(observation["phase"], "run-no-child")
        self.assertNotEqual(observation["commit"]["outcome"], "PROVEN",
                            "a transaction that did not commit is not proven: %s" % observation)
        self.assertFalse(self.fake.wait_called, "no child means no wait")


    def test_a_constrained_read_gives_the_same_bytes_with_and_without_a_base(self):
        """The base is a containment check, not a different path.

        The same harmless file is read with and without the project root as
        its base: the buffer, the digest and the identity of the file are the
        same, because the walk always starts at the filesystem root and
        covers every real ancestor of the target.
        """
        target = self.project / "docs" / "plain.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text('{"plain": true}\n')
        without = run_delivery.read_constrained_bytes(target)
        with_base = run_delivery.read_constrained_bytes(target, base=self.project)
        self.assertEqual(without[0], with_base[0], "the same file yields the same bytes")
        self.assertEqual(run_delivery.sha256_bytes(without[0]),
                         run_delivery.sha256_bytes(with_base[0]),
                         "the same file yields the same digest")
        self.assertEqual(without[1], with_base[1],
                         "the same file yields the same identity")
        # A base that does not contain the file is refused before it is read.
        with self.assertRaises(run_delivery.AdmissionError) as caught:
            run_delivery.read_constrained_bytes(target, base=self.recorder_dir)
        self.assertEqual(caught.exception.reason, "DERIVED_PATH_OUTSIDE_PROJECT")
        # A path that escapes its own root is refused on the lexical level.
        with self.assertRaises(run_delivery.AdmissionError) as caught:
            run_delivery.read_constrained_bytes(self.project / "docs" / ".." / "docs"
                                                / "plain.json")
        self.assertEqual(caught.exception.reason, "READ_PATH_ESCAPES_ITS_ROOT")


    # ------------------------------------------------------------------
    # P030-07: the lifecycle of the descriptors of a constrained read
    # ------------------------------------------------------------------

    def test_a_constrained_read_whose_ancestor_cannot_be_closed_is_refused(self):
        """A read whose descriptors cannot all be closed is not a trusted read.

        The close of one ancestor of the file fails at the real primitive:
        the read is refused, the descriptor is attempted exactly once and the
        bytes that were read are never handed to a caller as a fact.
        """
        target = self.project / "docs" / "plain.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text('{"plain": true}\n')
        real_close = os.close
        observed = os.stat(str(self.project))
        ancestor_identity = (observed.st_dev, observed.st_ino)
        closes = {"identities": []}

        def failing_close(fd):
            identity = self.fd_identity(fd)
            closes["identities"].append(identity)
            if identity == ancestor_identity:
                # The descriptor of this ancestor is left open: the fixture
                # owns it, so that the test does not leak it.
                self.register_fault_fd(fd)
                raise OSError(5, "the ancestor could not be closed")
            return real_close(fd)

        with mock.patch.object(run_delivery.os, "close", failing_close):
            with self.assertRaises(run_delivery.AdmissionError) as caught:
                run_delivery.read_constrained_bytes(target)
        self.assertEqual(caught.exception.reason, "CONSTRAINED_READ_CLOSE_FAILED",
                         "a read that cannot close its descriptors is refused")
        self.assertEqual(closes["identities"].count(ancestor_identity), 1,
                         "the unknown descriptor is attempted exactly once: %s"
                         % closes["identities"])
        self.assertEqual(len(closes["identities"]), len(set(closes["identities"])),
                         "no descriptor is closed twice: %s" % closes["identities"])

    def test_an_ancestor_that_cannot_be_inspected_is_closed_exactly_once(self):
        """A descriptor is registered before it is inspected.

        The inspection of one ancestor fails at the real primitive: the
        descriptor that was opened for it is closed exactly once and the
        read is refused.
        """
        target = self.project / "docs" / "plain.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text('{"plain": true}\n')
        real_fstat = os.fstat
        real_close = os.close
        observed = os.stat(str(self.project))
        ancestor_identity = (observed.st_dev, observed.st_ino)
        closes = {"identities": []}

        def failing_fstat(fd):
            try:
                info = real_fstat(fd)
            except (OSError, ValueError):
                info = None
            if info is not None and (info.st_dev, info.st_ino) == ancestor_identity:
                raise OSError(5, "the ancestor could not be inspected")
            return info

        def counting_close(fd):
            try:
                info = real_fstat(fd)
            except (OSError, ValueError):
                info = None
            closes["identities"].append(
                None if info is None else (info.st_dev, info.st_ino))
            return real_close(fd)

        with mock.patch.object(run_delivery.os, "fstat", failing_fstat), \
                mock.patch.object(run_delivery.os, "close", counting_close):
            with self.assertRaises(run_delivery.AdmissionError) as caught:
                run_delivery.read_constrained_bytes(target)
        self.assertEqual(caught.exception.reason, "CONSTRAINED_READ_FAILED",
                         "a read that cannot inspect its ancestor is refused")
        self.assertIn(ancestor_identity, closes["identities"],
                      "the descriptor of the ancestor is closed: %s" % closes["identities"])
        self.assertEqual(len(closes["identities"]), len(set(closes["identities"])),
                         "every descriptor is closed exactly once: %s" % closes["identities"])

    # ------------------------------------------------------------------
    # P030-02: every write entry proves the chain of the authority
    # ------------------------------------------------------------------

    def test_a_visible_authority_level_is_proved_again_by_the_next_write(self):
        """A directory that an earlier call left behind is proved again.

        The parent of the authority cannot be synced, so the first write is
        refused and the visible level stays behind.  The next run, the next
        write lease and the next rebind each find that level and prove it
        again: they are refused before they advance the state, the lease or
        the journal, and each of them hits the failing level exactly once.
        """
        real_fsync = run_delivery._fsync_dir_strict
        refused = {"count": 0}

        def failing_sync(path):
            if Path(path) == self.state_root:
                refused["count"] += 1
                raise OSError(5, "the parent of the authority could not be synced")
            return real_fsync(path)

        with mock.patch.object(run_delivery, "_fsync_dir_strict", failing_sync):
            code, payload = self.cli("begin-write")
        self.assertNotEqual(code, 0, "the first write is refused: %s" % payload)
        self.assertTrue(self.authority.is_dir(),
                        "the visible level is left behind: %s" % payload)
        self.assertEqual(refused["count"], 1,
                         "the first write failed at the parent of the authority: %s" % refused)
        for command in (("run", "--command-id", "direct", "--run-id", "run-a"),
                        ("begin-write",),
                        ("rebind",)):
            before = refused["count"]
            with mock.patch.object(run_delivery, "_fsync_dir_strict", failing_sync):
                code, payload = self.cli(*command)
            self.assertNotEqual(code, 0, "%s: the write is refused: %s"
                                % (command, payload))
            self.assertEqual(refused["count"], before + 1,
                             "%s: the chain is proved again and hits the level once: %s"
                             % (command, refused))
        self.assertFalse((self.authority / "state.json").exists(),
                         "no state is written")
        self.assertFalse((self.authority / "journal.jsonl").exists(),
                         "no journal event is written")
        self.assertEqual(self.fake.calls, [], "no child is started")

    # ------------------------------------------------------------------
    # P030-06: the anchor of the slot is an event of the committed history
    # ------------------------------------------------------------------

    def test_a_terminal_anchor_of_another_sequence_is_refused_before_a_write(self):
        """A slot whose anchor is not a committed event is refused by every entry.

        The terminal anchor of the slot names a sequence that the committed
        journal does not have: the status reports the unknown history and
        every write entry is refused before it advances the state, the lease
        or the journal.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the first run is legal: %s" % payload)
        state = self.state()
        anchor = dict(state["slot"]["terminal"])
        anchor["sequence"] = anchor["sequence"] + 41
        state["slot"]["terminal"] = anchor
        (self.authority / "state.json").write_text(
            json.dumps(state, indent=2, sort_keys=True))
        before_state = (self.authority / "state.json").read_bytes()
        before_journal = (self.authority / "journal.jsonl").read_bytes()
        code, payload = self.cli("status")
        self.assertEqual(payload["admission"], "UNKNOWN",
                         "a broken history is never executable: %s" % payload)
        self.assertEqual(payload["blocked_reason"], "AUTHORITY_HISTORY_UNRESOLVED",
                         "the broken history is named: %s" % payload)
        for command in (("run", "--command-id", "direct", "--run-id", "run-c"),
                        ("begin-write",),
                        ("request-cancel", "--run-id", "run-a")):
            code, payload = self.cli(*command)
            self.assertEqual(code, 2, "%s: the entry is refused: %s" % (command, payload))
            self.assertEqual(payload["reason"], "SLOT_ANCHOR_UNRESOLVED",
                             "%s: the anchor is refused against the committed history: %s"
                             % (command, payload))
        # The rebind needs a release that is really new: the same release is
        # not a rebind at all and would never reach the anchor of the slot.
        second = self.make_release(release_id="PROC0_TEST_RELEASE_2", generation=2)
        self.write_release(second)
        code, payload = self.cli("rebind")
        self.assertEqual(code, 2, "the rebind is refused: %s" % payload)
        self.assertEqual(payload["reason"], "SLOT_ANCHOR_UNRESOLVED",
                         "the rebind refuses the anchor against the committed history: %s"
                         % payload)
        self.assertEqual((self.authority / "state.json").read_bytes(), before_state,
                         "the state is never advanced")
        self.assertEqual((self.authority / "journal.jsonl").read_bytes(), before_journal,
                         "no journal event is written")
        self.assertEqual(len(self.fake.calls), 1, "no second child is started")

    def test_a_truthy_slot_that_is_not_an_object_is_refused_by_every_entry(self):
        """A slot that is not an object is refused by every entry.

        A legal write lease stands beside a slot that is not an object: the
        state is refused by its own shape, no entry reads a field of that
        slot and nothing on the disk is changed.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the first run is legal: %s" % payload)
        state = self.state()
        state["slot"] = "not-an-object"
        state["phase"] = "WRITING"
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "WRITE_LEASE_TAKEN"
        state["write_lease"] = {
            "owner_task": self.owner_task,
            "nonce": "0123456789abcdef",
            "release_sha256": self.release_sha,
            "release_id": self.release["release_id"],
            "generation": self.release["generation"],
            "started_at": "2026-01-01T00:00:00+00:00",
        }
        (self.authority / "state.json").write_text(
            json.dumps(state, indent=2, sort_keys=True))
        before_state = (self.authority / "state.json").read_bytes()
        before_journal = (self.authority / "journal.jsonl").read_bytes()
        code, payload = self.cli("status")
        self.assertEqual(payload["admission"], "UNKNOWN",
                         "a state that cannot be read is never executable: %s" % payload)
        self.assertEqual(payload["blocked_reason"], "AUTHORITY_HISTORY_UNRESOLVED",
                         "the damaged state is named: %s" % payload)
        for command in (("run", "--command-id", "direct", "--run-id", "run-c"),
                        ("begin-write",),
                        ("rebind",),
                        ("request-cancel", "--run-id", "run-a")):
            code, payload = self.cli(*command)
            self.assertEqual(code, 2, "%s: the damaged state is refused: %s"
                             % (command, payload))
            self.assertEqual(payload["reason"], "STATE_SCHEMA_INVALID",
                             "%s: the shape of the slot is the reason: %s"
                             % (command, payload))
        self.assertEqual((self.authority / "state.json").read_bytes(), before_state,
                         "the damaged state is never rewritten")
        self.assertEqual((self.authority / "journal.jsonl").read_bytes(), before_journal,
                         "no journal event is written")
        self.assertEqual(len(self.fake.calls), 1, "no second child is started")

    def test_a_journal_detail_that_is_not_an_object_is_refused(self):
        """A journal record whose detail is not an object is refused.

        The detail of the first record of the journal is a string: the
        strict history is broken and every entry refuses it before it reads
        a field of that detail.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the first run is legal: %s" % payload)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        records = [json.loads(line)
                   for line in journal.read_text().splitlines() if line.strip()]
        records[0]["detail"] = "not-an-object"
        journal.write_text("".join(json.dumps(record, sort_keys=True) + "\n"
                                   for record in records))
        before_journal = journal.read_bytes()
        code, payload = self.cli("status")
        self.assertEqual(payload["admission"], "UNKNOWN",
                         "a broken history is never executable: %s" % payload)
        self.assertEqual(payload["blocked_reason"], "AUTHORITY_HISTORY_UNRESOLVED",
                         "the broken history is named: %s" % payload)
        for command in (("run", "--command-id", "direct", "--run-id", "run-c"),
                        ("begin-write",),
                        ("request-cancel", "--run-id", "run-a")):
            code, payload = self.cli(*command)
            self.assertEqual(code, 2, "%s: the broken history is refused: %s"
                             % (command, payload))
            self.assertEqual(payload["reason"], "JOURNAL_HISTORY_UNRESOLVED",
                             "%s: the journal is the reason: %s" % (command, payload))
        # The rebind needs a release that is really new: the same release is
        # not a rebind at all and would never reach the journal.
        second = self.make_release(release_id="PROC0_TEST_RELEASE_2", generation=2)
        self.write_release(second)
        code, payload = self.cli("rebind")
        self.assertEqual(code, 2, "the rebind is refused: %s" % payload)
        self.assertEqual(payload["reason"], "JOURNAL_HISTORY_UNRESOLVED",
                         "the rebind refuses the journal of the authority: %s" % payload)
        self.assertEqual(journal.read_bytes(), before_journal,
                         "the broken journal is never rewritten")
        self.assertEqual(len(self.fake.calls), 1, "no second child is started")

    # ------------------------------------------------------------------
    # P030-09: the publication reads the same strict prefix
    # ------------------------------------------------------------------

    def test_a_publication_whose_history_cannot_be_read_is_refused(self):
        """The publication reads its history strictly and a read failure blocks it.

        The journal of the authority really carries a continuous late
        cancellation of another run, and the content read of that journal
        fails once at the real primitive: the publication is refused
        because the history could not be read, the fault is hit exactly
        once, a later read succeeds and the journal on the disk is intact.
        """
        real_commit = run_delivery.commit_event
        real_read = run_delivery.read_descriptor_bytes
        armed = {"value": False}
        hits = {"count": 0}

        def commit_then_add_a_late_cancel(authority, new_state, action, detail=None,
                                           proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-terminal":
                journal = Path(authority) / run_delivery.JOURNAL_FILENAME
                records = [json.loads(line)
                           for line in journal.read_text().splitlines() if line.strip()]
                last = records[-1]
                record = {
                    "format": run_delivery.EVENT_FORMAT,
                    "event_id": "evt-late-cancel-other-run",
                    "sequence": last["sequence"] + 1,
                    "at": last.get("at"),
                    "action": "request-cancel-already-terminal",
                    "previous_head": {"sequence": last["sequence"],
                                      "event_id": last["event_id"]},
                    "detail": {"run_id": "run-other",
                               "terminal_event_id": last["event_id"],
                               "terminal_sequence": last["sequence"]},
                }
                with journal.open("a", encoding="utf-8") as handle:
                    handle.write(json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n")
                state = run_delivery.read_authority_state(authority)
                state["sequence"] = record["sequence"]
                state["event_id"] = record["event_id"]
                state["committed_head"] = {"sequence": record["sequence"],
                                           "event_id": record["event_id"]}
                (Path(authority) / run_delivery.STATE_FILENAME).write_text(
                    json.dumps(state, indent=2, sort_keys=True))
                # The next content read of that journal fails once.
                armed["value"] = True
            return result

        def failing_read(fd, path=None):
            if armed["value"] and path is not None \
                    and str(path).endswith(run_delivery.JOURNAL_FILENAME):
                hits["count"] += 1
                armed["value"] = False
                raise OSError(5, "the journal could not be read")
            return real_read(fd, path)

        with mock.patch.object(run_delivery, "commit_event",
                               commit_then_add_a_late_cancel), \
                mock.patch.object(run_delivery, "read_descriptor_bytes", failing_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(payload["publish_error"], "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "JOURNAL_HISTORY_UNRESOLVED",
                         "the commit refuses the history it cannot read: %s"
                         % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertEqual(problems, ["the journal cannot be read: CONSTRAINED_READ_FAILED"],
                         "the read that failed is named: %s" % problems)
        self.assertEqual(hits["count"], 1,
                         "the fault of the journal is hit exactly once: %s" % hits)
        self.assertFalse(payload["admitted"], "the run is not admitted: %s" % payload)
        records = run_delivery.read_journal(self.authority)
        actions = [record.get("action") for record in records]
        self.assertIn("request-cancel-already-terminal", actions,
                      "the journal on the disk is readable and intact: %s" % actions)
        self.assertNotIn("run-admitted", actions,
                         "no admission event is written: %s" % actions)
        state = self.state()
        self.assertNotEqual(state["slot"]["publication"], "COMMITTED",
                            "the publication is never committed: %s" % state["slot"])
        self.assertNotEqual(state["admission"], "READY",
                            "the authority is not executable: %s" % state)
        receipt = Path(payload["receipt_path"]) if payload.get("receipt_path") else None
        self.assertIsNotNone(receipt, "the receipt of the run was written: %s" % payload)
        self.assertTrue(receipt.is_file(), "the receipt fact stays on the disk: %s" % receipt)

    def test_a_publication_of_a_late_cancel_of_another_run_is_refused(self):
        """The publication refuses a late cancellation that belongs to another run.

        The journal of the authority really carries a continuous late
        cancellation of another run and it can be read: the event names a
        terminal of **this** run while it declares another run, so the
        reference of the late cancellation is proved broken on the
        committed prefix and the history is refused.
        """
        real_commit = run_delivery.commit_event

        def commit_then_add_a_late_cancel(authority, new_state, action, detail=None,
                                           proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-terminal":
                journal = Path(authority) / run_delivery.JOURNAL_FILENAME
                records = [json.loads(line)
                           for line in journal.read_text().splitlines() if line.strip()]
                last = records[-1]
                record = {
                    "format": run_delivery.EVENT_FORMAT,
                    "event_id": "evt-late-cancel-other-run",
                    "sequence": last["sequence"] + 1,
                    "at": last.get("at"),
                    "action": "request-cancel-already-terminal",
                    "previous_head": {"sequence": last["sequence"],
                                      "event_id": last["event_id"]},
                    "detail": {"run_id": "run-other",
                               "terminal_event_id": last["event_id"],
                               "terminal_sequence": last["sequence"]},
                }
                with journal.open("a", encoding="utf-8") as handle:
                    handle.write(json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n")
                state = run_delivery.read_authority_state(authority)
                state["sequence"] = record["sequence"]
                state["event_id"] = record["event_id"]
                state["committed_head"] = {"sequence": record["sequence"],
                                           "event_id": record["event_id"]}
                (Path(authority) / run_delivery.STATE_FILENAME).write_text(
                    json.dumps(state, indent=2, sort_keys=True))
            return result

        with mock.patch.object(run_delivery, "commit_event",
                               commit_then_add_a_late_cancel):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(payload["publish_error"], "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "JOURNAL_HISTORY_UNRESOLVED",
                         "the event of another run is refused: %s" % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("the late cancellation names a terminal of another run"
                            in problem for problem in problems),
                        "the broken reference is named: %s" % problems)
        self.assertFalse(payload["admitted"], "the run is not admitted: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("run-admitted", actions,
                         "no admission event is written: %s" % actions)

    # ------------------------------------------------------------------
    # P030-01: the carrier is the source of the original facts
    # ------------------------------------------------------------------

    def test_the_original_anchor_is_disclosed_even_when_another_run_owns_the_slot(self):
        """The anchor of the original transaction comes from its carrier.

        The publication really committed and the client failed afterwards.  A
        legal successor really advances the slot of the authority: the anchor
        of the original transaction is still disclosed, because it was proven
        by the carrier and not by the slot that the authority holds now.
        """
        real_commit = run_delivery.commit_event
        successor = {"committed": False}

        def commit_then_succeed(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-admitted" and not successor["committed"]:
                successor["committed"] = True
                # A legal successor really advances the slot of the authority:
                # the same commit protocol, a slot that belongs to another
                # run and no terminal anchor of its own.
                current = run_delivery.read_authority_state(authority)
                slot = dict(current["slot"])
                slot["run_id"] = "run-successor"
                slot["command_id"] = "direct"
                slot["capture_basename"] = "capture-c"
                slot["phase"] = "STARTING"
                slot["publication"] = "NONE"
                slot["terminal"] = None
                current["slot"] = slot
                current["phase"] = "STARTING"
                current["admission"] = "BLOCKED"
                current["blocked_reason"] = "RUN_IN_FLIGHT"
                real_commit(authority, current, "run-starting",
                            {"run_id": "run-successor", "command_id": "direct",
                             "basename": "capture-c"})
                raise RuntimeError("the client failed after the publication")
            return result

        with mock.patch.object(run_delivery, "commit_event", commit_then_succeed):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the client failed: %s" % payload)
        self.assertIsNotNone(payload["publish_error"], "the publication failed: %s" % payload)
        published = [record for record in run_delivery.read_journal(self.authority)
                     if record.get("action") == "run-admitted"]
        self.assertEqual(len(published), 1,
                         "the publication really committed: %s" % published)
        self.assertEqual(payload["original_admission_anchor"]["event_id"],
                         published[0]["event_id"],
                         "the disclosed anchor is the event of the original run: %s" % payload)
        self.assertEqual(payload["original_admission_anchor"]["sequence"],
                         published[0]["sequence"],
                         "the disclosed sequence is the one of the original run: %s" % payload)
        self.assertEqual(payload["admitted_event_id"], published[0]["event_id"],
                         "the disclosed anchor is the event of the original run: %s" % payload)
        observed = payload["observed_authority"] or {}
        self.assertEqual(observed.get("slot_run_id"), "run-successor",
                         "the successor really advanced the slot: %s" % observed)
        self.assertFalse(payload["admitted"], "the client did not finish: %s" % payload)

    def test_the_original_anchor_is_disclosed_while_a_successor_holds_the_lock(self):
        """A successor that holds the lock closes the current admission.

        The publication really committed, the lock of the publication was
        released and a successor really took the lock of the authority: the
        anchor of the original transaction is still disclosed, the current
        admission is not executable and the status agrees.
        """
        real_commit = run_delivery.commit_event
        real_release = run_delivery.AuthorityLock._release_own_lock
        successor = {"lock": None}

        def commit_then_fail(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-admitted":
                raise RuntimeError("the client failed after the publication")
            return result

        def release_then_a_successor_holds_the_lock(lock):
            clearance = real_release(lock)
            if lock.role == "publication" and successor["lock"] is None:
                # A successor really takes the lock of the authority after
                # the original lock was released.
                successor["lock"] = run_delivery.AuthorityLock(lock.authority,
                                                               role="successor")
                successor["lock"].__enter__()
                self.addCleanup(successor["lock"].__exit__, None, None, None)
            return clearance

        with mock.patch.object(run_delivery, "commit_event", commit_then_fail), \
                mock.patch.object(run_delivery.AuthorityLock, "_release_own_lock",
                                  release_then_a_successor_holds_the_lock):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the client failed: %s" % payload)
        published = [record for record in run_delivery.read_journal(self.authority)
                     if record.get("action") == "run-admitted"]
        self.assertEqual(len(published), 1,
                         "the publication really committed: %s" % published)
        self.assertEqual(payload["original_admission_anchor"]["event_id"],
                         published[0]["event_id"],
                         "the disclosed anchor is the event of the original run: %s" % payload)
        self.assertNotEqual(payload["admission"], "READY",
                            "a locked authority is not executable: %s" % payload)
        self.assertEqual(payload["blocked_reason"], "LOCK_IN_PLACE",
                         "the lock is named as the reason: %s" % payload)
        observed = payload["observed_authority"] or {}
        self.assertTrue(observed.get("lock_present"),
                        "the observation sees the lock of the successor: %s" % observed)
        # The raw fact of the state and the effective admission are two
        # different facts: the state really says READY and the lock of the
        # successor closes the authority.
        self.assertEqual(observed.get("state_admission"), "READY",
                         "the raw fact of the state stays visible: %s" % observed)
        self.assertEqual(observed.get("admission"), "BLOCKED",
                         "a lock in place is never executable: %s" % observed)
        self.assertEqual(payload.get("state_admission"), "READY",
                         "the payload keeps the raw fact beside the effective one: %s"
                         % payload)
        code, status_payload = self.cli("status")
        self.assertEqual(status_payload["admission"], "BLOCKED",
                         "the status agrees: %s" % status_payload)
        self.assertEqual(status_payload["blocked_reason"], "LOCK_IN_PLACE",
                         "the status names the lock: %s" % status_payload)

    # ------------------------------------------------------------------
    # P030-08: the no-child branch keeps every fact of its failure
    # ------------------------------------------------------------------

    def test_a_no_child_commit_that_raises_an_ordinary_error_keeps_the_startup_failure(self):
        """An ordinary failure of the no-child branch keeps the original facts.

        The commit of the no-child transaction really completed and an
        ordinary error happened after it: the startup failure, the proof of
        the commit and the clearance of the barrier are kept side by side
        and none of them replaces another one.
        """
        real_commit = run_delivery.commit_event

        def commit_then_fail(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-no-child":
                raise RuntimeError("the client failed after the no-child commit")
            return result

        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "the recorder could not be started")), \
                mock.patch.object(run_delivery, "commit_event", commit_then_fail):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the startup failure stays the reason: %s" % payload)
        detail = payload["detail"]
        self.assertIn("ordinary_error", detail,
                      "the ordinary failure is kept beside it: %s" % detail)
        self.assertEqual(detail["ordinary_error"]["type"], "RuntimeError",
                         "the ordinary failure is described: %s" % detail)
        self.assertIn("commit_observation", detail,
                      "the observation of the commit is kept: %s" % detail)
        self.assertEqual(detail["commit_observation"]["commit"]["outcome"], "PROVEN",
                         "the commit that really happened stays proven: %s" % detail)

    # ------------------------------------------------------------------
    # P030-03: the facts that follow the run are the approved facts
    # ------------------------------------------------------------------

    def test_a_source_that_cannot_be_read_after_the_run_refuses_the_metadata(self):
        """A file of the inventory that cannot be read again refuses the run.

        The inventory is read before the run and it is read again after it:
        the second read fails and the run is not admitted, because the facts
        that follow the run are not the facts of the release any more.
        """
        real_read = run_delivery.read_constrained_bytes
        reads = {"count": 0}

        def failing_read(path, base=None, pin=False):
            if str(path).endswith("src/app.py"):
                reads["count"] += 1
                if reads["count"] > 1:
                    raise run_delivery.AdmissionError(
                        "CONSTRAINED_READ_FAILED",
                        {"path": str(path), "errno": 5, "reason": "OSError"})
            return real_read(path, base=base, pin=pin)

        with mock.patch.object(run_delivery, "read_constrained_bytes", failing_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the outer command refuses the run: %s" % payload)
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the real outer exit of the child is kept: %s" % payload)
        self.assertEqual(payload["inner_exit"], 0,
                         "the inner exit of the child is kept: %s" % payload)
        self.assertFalse(payload["metadata_ok"],
                         "the metadata of a run that cannot read its inventory is not ok: %s"
                         % payload)
        problems = [problem.get("problem") for problem in payload["metadata_problems"]]
        self.assertTrue("post_source_not_evaluable" in problems
                        or "post_inventory_not_read" in problems,
                        "the failure of the post observation is reported: %s" % problems)
        self.assertIsNone(payload["receipt_path"],
                          "no receipt is written: %s" % payload)
        self.assertFalse(payload["admitted"],
                         "a run whose inventory cannot be read again is not admitted: %s" % payload)
        self.assertNotEqual(payload["admission"], "READY",
                            "the authority is not executable: %s" % payload)
        self.assertEqual(len(self.fake.calls), 1, "no second child is started")



    def test_a_source_that_changed_after_the_verification_refuses_the_metadata(self):
        """A file that changed after the verification refuses the run.

        The inventory is verified before the run and it is observed again
        after it: the file changes in between, so the observation that
        follows the run does not carry the digest that the release approved
        and the run is not admitted.
        """
        real_scan = run_delivery.scan_group_members

        def scan_then_change(pgid, exclude_pids=()):
            result = real_scan(pgid, exclude_pids=exclude_pids)
            target = self.project / "src" / "app.py"
            target.write_text("# app changed after the verification\n")
            return result

        with mock.patch.object(run_delivery, "scan_group_members", scan_then_change):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the outer command refuses the run: %s" % payload)
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the real outer exit of the child is kept: %s" % payload)
        self.assertEqual(payload["inner_exit"], 0,
                         "the inner exit of the child is kept: %s" % payload)
        self.assertFalse(payload["metadata_ok"],
                         "the metadata of a run whose inventory changed is not ok: %s" % payload)
        problems = [problem.get("problem") for problem in payload["metadata_problems"]]
        self.assertIn("post_digest_differs_from_release", problems,
                      "the observation that follows the run is refused: %s" % problems)
        self.assertIsNone(payload["receipt_path"],
                          "no receipt is written: %s" % payload)
        self.assertFalse(payload["admitted"],
                         "a run whose inventory changed is not admitted: %s" % payload)
        self.assertNotEqual(payload["admission"], "READY",
                            "the authority is not executable: %s" % payload)
        self.assertEqual(len(self.fake.calls), 1, "no second child is started")

    def test_an_unreadable_recorder_epoch_keeps_its_errno_and_waits_once(self):
        """The identity of the recorder that cannot be read keeps its facts.

        The read of the epoch of the child fails with an errno: the pid, the
        phase, the type and the errno are kept, the owner waits for its
        child exactly once, the outer exit is preserved and the run is not
        published.
        """

        def failing_epoch(pid, wrapper_epoch):
            raise OSError(5, "the identity of the recorder could not be read")

        with mock.patch.object(run_delivery, "read_recorder_epoch", failing_epoch):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertNotEqual(code, 0, "the run is not a success: %s" % payload)
        state = self.state()
        epoch = state["slot"].get("recorder_epoch") or {}
        identity_error = epoch.get("identity_error") or {}
        self.assertEqual(epoch.get("pid"), 4242,
                         "the pid of the recorder is kept: %s" % epoch)
        self.assertEqual(identity_error.get("errno"), 5,
                         "the errno of the failed read is kept: %s" % identity_error)
        self.assertEqual(identity_error.get("phase"), "recorder-epoch-read",
                         "the phase of the failed read is kept: %s" % identity_error)
        self.assertEqual(identity_error.get("detail"), "OSError",
                         "the type of the failed read is kept: %s" % identity_error)
        self.assertEqual(identity_error.get("carrier_type"), "OSError",
                         "a failure that was not carried names its own type: %s"
                         % identity_error)
        self.assertFalse(epoch.get("identity_verified"),
                         "an epoch that could not be read is not verified: %s" % epoch)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for its child exactly once: %s" % self.fake.waits)
        self.assertEqual(payload["recorder_wait_returncode"], self.fake.inner_exit & 255,
                         "the outer exit is preserved: %s" % payload)
        self.assertFalse(payload["admitted"],
                         "a run whose epoch could not be read is not admitted: %s" % payload)
        self.assertNotEqual(payload["admission"], "READY",
                            "the authority is not executable: %s" % payload)



    def commit_a_legal_successor(self, authority, run_id="run-successor",
                                 command_id="direct", basename="capture-successor"):
        """A legal successor transaction: the real barrier and the real commit.

        The successor really takes the lock of the authority, really advances
        the slot to a legal STARTING slot that belongs to the binding that is
        in force, and really commits its own event: the head and the journal
        are connected by the production itself and nothing is written by
        hand.  The lock is released again before the helper returns, so the
        caller observes an authority that no successor holds.
        """
        with run_delivery.AuthorityLock(authority, role="successor"):
            current = run_delivery.read_authority_state(authority)
            self.assertIsNotNone(current,
                                 "the authority has a state to advance: %s" % current)
            slot = dict(current.get("slot") or {})
            for field in run_delivery.REQUIRED_SLOT_FIELDS:
                self.assertIn(field, slot,
                              "the slot of the run carries the field %s: %s"
                              % (field, slot))
            slot["run_id"] = run_id
            slot["command_id"] = command_id
            slot["capture_basename"] = basename
            slot["phase"] = "STARTING"
            slot["publication"] = "NONE"
            slot["terminal"] = None
            slot["started_at"] = run_delivery.now_iso()
            current["slot"] = slot
            current["phase"] = "STARTING"
            current["admission"] = "BLOCKED"
            current["blocked_reason"] = "RUN_IN_FLIGHT"
            run_delivery.commit_event(
                authority, current, "run-starting",
                {"run_id": run_id, "command_id": command_id, "basename": basename})
        # The barrier of the successor is released again here.
        self.assertFalse((Path(authority) / run_delivery.LOCK_FILENAME).exists(),
                         "the successor released its lock: %s" % authority)
        state = run_delivery.read_authority_state(authority)
        self.assertIsNotNone(state, "the state of the successor is legal: %s" % state)
        self.assertEqual(state.get("admission"), "BLOCKED",
                         "the successor holds the authority: %s" % state)
        return state

    # ------------------------------------------------------------------
    # P033-01: the current admission comes from a stable snapshot
    # ------------------------------------------------------------------

    def test_a_status_of_a_state_that_is_rewritten_while_it_is_read_is_not_ready(self):
        """A state that is rewritten while it is read is not a ready authority.

        The status reads the state once and proves it again: a successor that
        rewrites it in between makes the snapshot unstable and the status
        reports that, never a ready authority.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the first run is legal: %s" % payload)
        before = [record for record in run_delivery.read_journal(self.authority)]
        real_read = run_delivery.read_authority_state_with_digest
        reads = {"n": 0}
        successor = {"done": False}

        def rewriting_read(authority):
            state, digest = real_read(authority)
            reads["n"] += 1
            if reads["n"] == 2 and not successor["done"]:
                # A legal successor really advances the authority while the
                # status reads it: the real barrier, the real commit and the
                # real release.  The state that the status read first is the
                # one of the run, the state on the disk is the one of the
                # successor.
                successor["done"] = True
                self.commit_a_legal_successor(authority)
                state, digest = real_read(authority)
            return state, digest

        with mock.patch.object(run_delivery, "read_authority_state_with_digest",
                               rewriting_read):
            code, status = self.cli("status")
        self.assertEqual(code, 2,
                         "the status refuses a state that was rewritten: %s" % status)
        self.assertEqual(status["reason"], "STATUS_SNAPSHOT_UNSTABLE",
                         "the refusal of the status is named: %s" % status)
        self.assertEqual((status.get("detail") or {}).get("reason"), "state_changed",
                         "the state that changed is named: %s" % status)
        self.assertGreaterEqual(reads["n"], 2,
                                "the status really read the state again: %s" % reads)
        self.assertEqual(successor["done"], True,
                         "the successor really advanced the authority: %s" % successor)
        # The state on the disk is the legal state of the successor: the
        # schema accepts it and it is not executable.
        state = self.state()
        self.assertIsNotNone(state, "the state of the successor is readable")
        self.assertNotEqual(state.get("admission"), "READY",
                            "the state of the successor is not executable: %s" % state)
        self.assertEqual(state.get("phase"), "STARTING",
                         "the successor really advanced the slot: %s" % state)
        self.assertEqual((state.get("slot") or {}).get("run_id"), "run-successor",
                         "the slot belongs to the successor: %s" % state)
        self.assertEqual(len(self.fake.calls), 1, "the status starts no child")
        # The status writes no event and the successor writes its own: the
        # two are counted apart, so that the event of the successor never
        # hides the fact that the status itself wrote nothing.
        after = [record for record in run_delivery.read_journal(self.authority)]
        self.assertEqual(len(after), len(before) + 1,
                         "the status wrote no event of its own: %s" % after)
        added = [record for record in after if record not in before]
        self.assertEqual(len(added), 1,
                         "exactly one event was added in the window: %s" % after)
        self.assertEqual(added[0].get("action"), "run-starting",
                         "the added event is the one of the successor: %s" % added)
        self.assertEqual((added[0].get("detail") or {}).get("run_id"), "run-successor",
                         "the added event belongs to the successor: %s" % added)

    def test_an_observation_of_an_authority_that_a_successor_advances_is_not_ready(self):
        """The shared snapshot is not stable while a successor advances the slot.

        The successor really advances the slot of the authority after the
        state and its journal were read, and it releases its lock again: the
        observation that shares the snapshot with the status is not stable,
        it keeps the raw fact of the state and answers with an effective
        admission that is never executable, and the events of both
        transactions stay in the journal.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the first run is legal: %s" % payload)
        original = [record for record in run_delivery.read_journal(self.authority)
                    if record.get("action") == "run-terminal"]
        self.assertEqual(len(original), 1, "the chain has one terminal event")
        real_committed = run_delivery.committed_journal_records
        successors = {"n": 0}

        def committed_then_a_successor(authority, head):
            records, problems = real_committed(authority, head)
            if successors["n"] == 0:
                # The guard is set before the successor runs: the commit of
                # the successor reads the journal itself and it must never
                # start a second successor.
                successors["n"] += 1
                # The prefix that the observation really read is legal.
                self.assertEqual(problems, [],
                                 "the prefix that was read is legal: %s" % problems)
                # The successor really advances the authority now: the state
                # and its journal were read before, and the state is read
                # again after.  The barrier is taken and released again.
                self.commit_a_legal_successor(authority)
            return records, problems

        with mock.patch.object(run_delivery, "committed_journal_records",
                               committed_then_a_successor):
            observation = run_delivery.observed_authority(self.authority)
        self.assertEqual(successors["n"], 1,
                         "the successor really advanced the authority once: %s"
                         % successors)
        self.assertIsNotNone(observation, "the observation still reports the facts")
        self.assertFalse(observation["stable"],
                         "the snapshot is not stable while the successor advanced: %s"
                         % observation)
        self.assertEqual(observation["snapshot_reason"], "STATE_REWRITTEN",
                         "the reason of the unstable snapshot is named: %s" % observation)
        # The raw fact of the state keeps its own name and stays visible for
        # the audit: the first certain read of the state said READY.
        self.assertEqual(observation["state_admission"], "READY",
                         "the raw fact of the state stays visible: %s" % observation)
        # The admission of the observation is the effective one: a snapshot
        # that is not stable never carries the raw value as an executable
        # answer, and the reason of the instability is the precise one.
        self.assertEqual(observation["admission"], "UNKNOWN",
                         "an unstable snapshot is never executable: %s" % observation)
        self.assertEqual(observation["blocked_reason"], "STATE_REWRITTEN",
                         "the effective reason is the precise one: %s" % observation)
        self.assertNotEqual(observation["admission"], "READY",
                            "the raw READY is never an executable answer: %s" % observation)
        records = list(run_delivery.read_journal(self.authority))
        actions = [record.get("action") for record in records]
        self.assertIn("run-terminal", actions,
                      "the event of the original terminal stays in the journal: %s" % actions)
        self.assertIn("run-starting", actions,
                      "the successor really committed its transaction: %s" % actions)
        # The admission is counted per run: the original run published once
        # and the successor published nothing of its own.  The blanket claim
        # that the journal holds no admission at all would hide the event of
        # the original run.
        admitted = [record for record in records if record.get("action") == "run-admitted"]
        self.assertEqual(len(admitted), 1,
                         "the original run published exactly once: %s" % admitted)
        self.assertEqual((admitted[0].get("detail") or {}).get("run_id"), "run-a",
                         "the admission belongs to the original run: %s" % admitted)
        self.assertEqual(len([record for record in records
                               if record.get("action") == "run-starting"]), 2,
                         "every run starts once: %s" % records)
        successor_events = [record for record in records
                            if (record.get("detail") or {}).get("run_id")
                            == "run-successor"]
        self.assertEqual(len(successor_events), 1,
                         "the successor wrote only its own start: %s" % records)
        self.assertEqual(successor_events[0].get("action"), "run-starting",
                         "the successor published nothing: %s" % successor_events)

    # ------------------------------------------------------------------
    # P033-02: the parent chain and the abandon reach the caller
    # ------------------------------------------------------------------

    def test_a_parent_chain_that_cannot_be_synced_is_a_classified_refusal(self):
        """A sync of the parent chain that fails is a refusal, not an error.

        The parent of the authority cannot be synced when the chain is
        proved again: every write entry refuses it with the phase, the path
        and the errno, and no event, no lease and no child are added.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the first run is legal: %s" % payload)
        journal_before = (self.authority / run_delivery.JOURNAL_FILENAME).read_bytes()
        real_sync = run_delivery._fsync_dir_strict

        def failing_sync(path):
            if Path(path) == self.state_root:
                raise OSError(5, "the parent of the authority could not be synced")
            return real_sync(path)

        with mock.patch.object(run_delivery, "_fsync_dir_strict", failing_sync):
            for command in (("begin-write",),
                            ("rebind",),
                            ("run", "--command-id", "direct", "--run-id", "run-c")):
                code, payload = self.cli(*command)
                self.assertEqual(code, 2,
                                 "%s: the chain is refused, not an internal error: %s"
                                 % (command, payload))
                self.assertEqual(payload["reason"], "AUTHORITY_DIRECTORY_SYNC_FAILED",
                                 "%s: the chain refusal is named: %s" % (command, payload))
                detail = payload.get("detail") or {}
                self.assertEqual(detail.get("errno"), 5,
                                 "%s: the errno of the failure is kept: %s" % (command, detail))
                self.assertEqual(detail.get("path"), str(self.state_root),
                                 "%s: the path of the level is kept: %s" % (command, detail))
        self.assertEqual((self.authority / run_delivery.JOURNAL_FILENAME).read_bytes(),
                         journal_before, "no journal event is written")
        self.assertIsNone(self.state().get("write_lease"), "no lease is taken")
        self.assertEqual(len(self.fake.calls), 1, "no second child is started")

    def test_an_abandoned_barrier_publishes_the_ownership_that_it_observed(self):
        """The cleanup of an abandoned barrier names what it really observed.

        The identity of the lock cannot be persisted and the entry on the
        disk belongs to somebody else: the public refusal names the observed
        ownership, the failures of the cleanup and the clearance, and the
        lock of somebody else is not removed.
        """
        real_fsync = os.fsync
        lock_path = self.authority / run_delivery.LOCK_FILENAME
        foreign = {"written": None}

        def failing_fsync(handle):
            try:
                observed = os.fstat(handle)
                lock_stat = os.stat(str(lock_path))
            except (OSError, ValueError):
                return real_fsync(handle)
            if (observed.st_dev, observed.st_ino) == (lock_stat.st_dev, lock_stat.st_ino):
                # Somebody else holds the path now.
                foreign["written"] = json.dumps({
                    "nonce": "ffffffffffffffffffff", "pid": 1,
                    "epoch": "2026-01-01T00:00:00+00:00",
                    "created_at": "2026-01-01T00:00:00+00:00"})
                lock_path.write_text(foreign["written"])
                raise OSError(5, "the identity of the lock could not be persisted")
            return real_fsync(handle)

        with mock.patch.object(run_delivery.os, "fsync", failing_fsync):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        self.assertEqual(payload["reason"], "LOCK_PERSISTENCE_FAILED",
                         "the startup failure is the reason: %s" % payload)
        detail = payload.get("detail") or {}
        self.assertEqual(detail.get("observed_ownership"), "foreign",
                         "the ownership that was observed is named: %s" % detail)
        self.assertEqual(detail.get("clearance"), "UNKNOWN",
                         "a lock of somebody else is never released: %s" % detail)
        # The cleanup itself did not fail in this scenario: the close and the
        # unlink of the barrier both succeeded, so the list of the failures of
        # the cleanup is empty and the primary failure keeps its own errno.
        self.assertEqual(detail.get("release_errors"), [],
                         "the cleanup of the barrier had no failure: %s" % detail)
        self.assertEqual(detail.get("errno"), 5,
                         "the errno of the primary failure is kept: %s" % detail)
        self.assertIsNotNone(foreign["written"], "the foreign lock really was written")
        self.assertEqual(lock_path.read_text(), foreign["written"],
                         "the lock of somebody else is not removed")
        self.assertEqual(self.fake.calls, [], "no child is started")

    def test_an_abandoned_barrier_names_a_close_and_an_unlink_failure(self):
        """Both failures of the cleanup of a barrier are named.

        The identity of the lock cannot be persisted, the close of its
        handle fails and the unlink of its path fails: the public refusal
        names both failures with their own phase and their own errno, the
        primary failure keeps its own errno, and the handle of an unknown
        identity is not closed a second time.
        """
        real_fsync = os.fsync
        real_close = os.close
        real_unlink = os.unlink
        real_close_handle = run_delivery._close_handle
        lock_path = self.authority / run_delivery.LOCK_FILENAME
        closes = {"owned": 0, "readback": 0}
        owned_close = {"open": False}
        unlinks = {"n": 0}

        def lock_identity():
            try:
                return os.stat(str(lock_path))
            except OSError:
                return None

        def failing_fsync(handle):
            identity = lock_identity()
            if identity is not None:
                try:
                    observed = os.fstat(handle)
                except (OSError, ValueError):
                    observed = None
                if observed is not None and (observed.st_dev, observed.st_ino) == \
                        (identity.st_dev, identity.st_ino):
                    raise OSError(5, "the identity of the lock could not be persisted")
            return real_fsync(handle)

        def close_handle(fd, role="transaction"):
            # The context says: this call closes the handle that this lock
            # object owns.  The real helper is always the one that closes it
            # and it is always forwarded with its own arguments.
            owned_close["open"] = True
            try:
                return real_close_handle(fd, role)
            finally:
                owned_close["open"] = False

        def failing_close(handle, *args, **kwargs):
            if owned_close["open"]:
                # Only the close of the owned handle is a fault.  The handle
                # is never recognised by its number: the window says who
                # closes it, and the window holds no other open and no other
                # close, so the number cannot have been reused in between.
                closes["owned"] += 1
                raise OSError(9, "the handle of the lock could not be closed")
            identity = lock_identity()
            if identity is not None:
                try:
                    observed = os.fstat(handle)
                except (OSError, ValueError):
                    observed = None
                if observed is not None and (observed.st_dev, observed.st_ino) == \
                        (identity.st_dev, identity.st_ino):
                    # A read back handle of the same file is not the owned
                    # handle: it closes normally and it is counted by its own
                    # identity.
                    closes["readback"] += 1
            return real_close(handle, *args, **kwargs)

        def failing_unlink(path, *args, **kwargs):
            if str(path).endswith(run_delivery.LOCK_FILENAME):
                unlinks["n"] += 1
                raise OSError(13, "the lock could not be removed")
            return real_unlink(path, *args, **kwargs)

        with mock.patch.object(run_delivery.os, "fsync", failing_fsync), \
                mock.patch.object(run_delivery.os, "close", failing_close), \
                mock.patch.object(run_delivery.os, "unlink", failing_unlink), \
                mock.patch.object(run_delivery, "_close_handle", close_handle):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        self.assertEqual(payload["reason"], "LOCK_PERSISTENCE_FAILED",
                         "the primary failure is the reason: %s" % payload)
        detail = payload.get("detail") or {}
        errors = detail.get("release_errors") or []
        self.assertEqual([item.get("phase") for item in errors], ["close", "unlink"],
                         "both failures of the cleanup are named: %s" % errors)
        self.assertEqual([item.get("errno") for item in errors], [9, 13],
                         "every failure keeps its own errno: %s" % errors)
        self.assertEqual(detail.get("errno"), 5,
                         "the primary failure keeps its own errno: %s" % detail)
        self.assertEqual(closes["owned"], 1,
                         "the owned handle is closed exactly once: %s" % closes)
        self.assertGreaterEqual(closes["readback"], 1,
                                "the read back handles closed normally: %s" % closes)
        self.assertGreaterEqual(unlinks["n"], 1,
                               "the lock was really removed once: %s" % unlinks)
        self.assertEqual(detail.get("clearance"), "HELD",
                         "the lock that could not be removed is still held: %s" % detail)
        self.assertEqual(self.fake.calls, [], "no child is started")

    # ------------------------------------------------------------------
    # P033-07: the lower identity reads keep their facts
    # ------------------------------------------------------------------

    def test_a_proc_identity_that_cannot_be_read_keeps_its_errno(self):
        """The identity of the recorder that cannot be read keeps its facts.

        The read of the identity of the child fails at the real primitive:
        the phase, the type, the errno and the pid are kept, the owner waits
        for its child exactly once, the outer exit is preserved and the run
        is not published.
        """
        real_identity = run_delivery.read_proc_identity
        attempts = {"n": 0, "pid": None}

        def failing_identity(pid):
            attempts["n"] += 1
            attempts["pid"] = int(pid)
            if int(pid) == 4242:
                raise OSError(5, "the identity of the child could not be read")
            return real_identity(pid)

        with mock.patch.object(run_delivery, "read_identity_after_session",
                               REAL_READ_IDENTITY_AFTER_SESSION), \
                mock.patch.object(run_delivery, "read_proc_identity", failing_identity):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the outer command refuses the run: %s" % payload)
        self.assertGreater(attempts["n"], 0,
                           "the fault really reached the identity read: %s" % attempts)
        self.assertEqual(attempts["pid"], 4242,
                         "the pid that was read is the pid of the child: %s" % attempts)
        state = self.state()
        epoch = state["slot"].get("recorder_epoch") or {}
        identity_error = epoch.get("identity_error") or {}
        self.assertEqual(identity_error.get("phase"), "proc_identity",
                         "the phase of the failed read is named: %s" % identity_error)
        self.assertEqual(identity_error.get("errno"), 5,
                         "the errno of the failed read is kept: %s" % identity_error)
        # The payload names the type of the read that really failed and the
        # type of the carrier that carried it: neither of the two is lost.
        self.assertEqual(identity_error.get("detail"), "OSError",
                         "the type of the original read is named: %s" % identity_error)
        self.assertEqual(identity_error.get("carrier_type"), "RecorderIdentityError",
                         "the carrier of the failed read is named beside it: %s"
                         % identity_error)
        self.assertEqual(identity_error.get("pid"), 4242,
                         "the pid of the child is kept: %s" % identity_error)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for its child exactly once: %s" % self.fake.waits)
        self.assertEqual(payload["recorder_wait_returncode"], 0,
                         "the real outer exit is preserved: %s" % payload)
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertNotEqual(payload["admission"], "READY",
                            "the authority is not executable: %s" % payload)

    def test_a_boot_id_that_cannot_be_read_after_the_child_keeps_its_errno(self):
        """The boot identity of the recorder that cannot be read keeps its facts.

        The boot identity is read after the child was returned and the read
        fails at the real primitive: the phase, the type and the errno are
        kept, the owner waits exactly once and the run is not published.
        """
        real_boot = run_delivery.read_boot_id
        reads = {"n": 0}

        def failing_boot():
            reads["n"] += 1
            if reads["n"] > 1:
                # The read of the boot identity of the recorder fails.
                raise OSError(5, "the boot identity could not be read")
            return real_boot()

        with mock.patch.object(run_delivery, "read_boot_id", failing_boot):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertNotEqual(code, 0, "the run is not a success: %s" % payload)
        state = self.state()
        epoch = state["slot"].get("recorder_epoch") or {}
        identity_error = epoch.get("identity_error") or {}
        self.assertEqual(identity_error.get("phase"), "boot_id",
                         "the phase of the failed read is named: %s" % identity_error)
        self.assertEqual(identity_error.get("errno"), 5,
                         "the errno of the failed read is kept: %s" % identity_error)
        self.assertEqual(identity_error.get("detail"), "OSError",
                         "the type of the original read is named: %s" % identity_error)
        self.assertEqual(identity_error.get("carrier_type"), "RecorderIdentityError",
                         "the carrier of the failed read is named beside it: %s"
                         % identity_error)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for its child exactly once: %s" % self.fake.waits)
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)

    def test_a_start_failure_and_a_log_close_failure_keep_both_facts(self):
        """The failure of the start stays primary when the log close fails too.

        The recorder cannot be started and the close of the parent log fails
        as well: the refusal names the failure of the start and keeps the
        failure of the close beside it.
        """
        real_open = builtins.open
        closed = {"n": 0}

        class BadClose:
            def __init__(self, handle):
                self.handle = handle

            def __getattr__(self, name):
                return getattr(self.handle, name)

            def close(self):
                closed["n"] += 1
                raise OSError(5, "the parent log could not be closed")

        def failing_open(file, mode="r", *args, **kwargs):
            handle = real_open(file, mode, *args, **kwargs)
            if "w" in mode and str(file).endswith(".recorder.log"):
                return BadClose(handle)
            return handle

        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "the recorder could not be started")), \
                mock.patch("builtins.open", failing_open):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the failure of the start is the reason: %s" % payload)
        detail = payload.get("detail") or {}
        self.assertEqual(detail.get("errno"), 13,
                         "the errno of the start is kept: %s" % detail)
        self.assertIn("log_close_error", detail,
                      "the failure of the close is kept beside it: %s" % detail)
        self.assertEqual(closed["n"], 1, "the log was closed once: %s" % closed)
        self.assertEqual(self.fake.calls, [], "no child is started")

    # ------------------------------------------------------------------
    # P033-08: the publication judges the prefix that it appends to
    # ------------------------------------------------------------------

    def test_a_late_cancel_that_changes_before_the_commit_blocks_the_publication(self):
        """The publication judges the prefix that it really appends to.

        The history of the authority carries a late cancellation of another
        run after the publication read it and before the commit reads it
        again: the commit reads a prefix whose late cancellation names a
        terminal of another run, so the history is refused there, the
        terminal and the receipt stay and nothing is published.
        """
        real_read = run_delivery.read_json_and_digest_constrained

        def reading_and_changing_the_history(path, base=None, pin=False):
            document, digest = real_read(path, base=base, pin=pin)
            journal = self.authority / run_delivery.JOURNAL_FILENAME
            records = [json.loads(line) for line in
                       journal.read_text().splitlines() if line.strip()]
            last = records[-1]
            terminal = [record for record in records
                        if record.get("action") in ("run-terminal", "run-no-child")]
            anchor = terminal[-1] if terminal else last
            record = {
                "format": run_delivery.EVENT_FORMAT,
                "event_id": "evt-late-cancel-of-another-run",
                "sequence": last["sequence"] + 1,
                "at": last.get("at"),
                "action": "request-cancel-already-terminal",
                "previous_head": {"sequence": last["sequence"],
                                  "event_id": last["event_id"]},
                "detail": {"run_id": "another-run",
                           "terminal_event_id": anchor.get("event_id"),
                           "terminal_sequence": anchor.get("sequence")},
            }
            with journal.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n")
            # The committed head follows the event, so that the history is
            # continuous and the event is a committed one.
            state_path = self.authority / run_delivery.STATE_FILENAME
            state = json.loads(state_path.read_text())
            state["sequence"] = record["sequence"]
            state["event_id"] = record["event_id"]
            state["committed_head"] = {"sequence": record["sequence"],
                                       "event_id": record["event_id"]}
            state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
            return document, digest

        with mock.patch.object(run_delivery, "read_json_and_digest_constrained",
                               reading_and_changing_the_history):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                             "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "JOURNAL_HISTORY_UNRESOLVED",
                         "the late cancel of another run is refused: %s"
                         % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("the late cancellation names a terminal of another run"
                            in problem for problem in problems),
                        "the broken reference is named: %s" % problems)
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertNotEqual(payload["admission"], "READY",
                            "the authority is not executable: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)

    # ------------------------------------------------------------------
    # P033-09: the publication re-checks the epoch of the slot
    # ------------------------------------------------------------------

    def test_a_slot_epoch_that_changed_is_refused_by_the_publication(self):
        """The publication re-checks the recorder epoch of the slot.

        The slot of the authority carries another recorder_start_ticks after
        the terminal was committed: the publication refuses it, the terminal
        and the receipt stay and nothing is published.
        """
        real_commit = run_delivery.commit_event

        def commit_then_change_the_epoch(authority, new_state, action, detail=None,
                                         proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                                 terminal_anchor, expected_promises)
            if action == "run-terminal":
                # The epoch that the slot saves is changed after the terminal.
                state_path = Path(authority) / run_delivery.STATE_FILENAME
                state = json.loads(state_path.read_text())
                state["slot"]["recorder_start_ticks"] = 424242
                state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
            return result

        with mock.patch.object(run_delivery, "commit_event", commit_then_change_the_epoch):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                             "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "SLOT_RECORDER_EPOCH_CHANGED",
                         "the epoch of the slot is refused: %s" % payload["publish_error"])
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertNotEqual(payload["admission"], "READY",
                            "the authority is not executable: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertIsNotNone(payload.get("receipt_path"),
                             "the receipt of the run stays: %s" % payload)

    # ------------------------------------------------------------------
    # P038-04: the phase of a slot and the head of the state are matrices
    # ------------------------------------------------------------------

    def test_a_slot_of_an_unknown_phase_is_refused_by_every_entry(self):
        """A slot of a phase that the contract does not know is refused.

        The premise is the state of a finished run and only the phase of its
        slot changes: the anchor of the terminal, the receipt and every other
        fact of the state stay.  The matrix of the state refuses it, every
        entry that reads or writes the authority refuses it structurally, no
        event is written and no child is started.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the first run is legal: %s" % payload)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        state = json.loads(original_state.decode("utf-8"))
        state["slot"]["phase"] = "IDLE"
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            code, status = self.cli("status")
            self.assertEqual(code, 0,
                             "the status reports the state it cannot prove: %s" % status)
            self.assertEqual((status.get("state_error") or {}).get("reason"),
                             "STATE_SCHEMA_INVALID",
                             "the state matrix refuses the slot: %s" % status)
            self.assertEqual(status.get("admission"), "UNKNOWN",
                             "a state that cannot be proven is never ready: %s" % status)
            for command, extra in (("run", ("--command-id", "direct", "--run-id", "run-c")),
                                   ("begin-write", ()),
                                   ("rebind", ())):
                code, payload = self.cli(command, *extra)
                self.assertEqual(code, 2,
                                 "%s: the state of an unknown slot phase is refused: %s"
                                 % (command, payload))
                self.assertEqual(payload["reason"], "STATE_SCHEMA_INVALID",
                                 "%s: the refusal is the one of the state matrix: %s"
                                 % (command, payload))
            self.assertEqual(len(self.fake.calls), 1,
                             "no entry of the broken state starts a child: %s" % self.fake.calls)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "no entry of the broken state writes an event")
            state_after = json.loads(state_path.read_text())
            self.assertEqual((state_after.get("slot") or {}).get("phase"), "IDLE",
                             "a damaged state is never repaired: %s" % state_after)
        finally:
            state_path.write_bytes(original_state)

    def test_a_state_of_another_phase_or_head_is_refused_without_a_comparison(self):
        """A phase or a head of another type is refused and never compared.

        The premise is the state of a finished run and only one field of it
        changes: the phase of the authority takes a value that the contract
        does not know, and the sequence of the committed head takes every
        illegal type of the contract, the null, the boolean, the float, the
        string, the list and the object.  The refusal is the one of the
        matrix and it is a refusal, never an exception of a comparison.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the first run is legal: %s" % payload)
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = state_path.read_bytes()
        broken = []
        state = json.loads(original.decode("utf-8"))
        state["phase"] = "NOT-A-PHASE"
        broken.append(("the phase of the authority", state))
        for value in (None, True, 1.5, "1", [1], {"sequence": 1}):
            state = json.loads(original.decode("utf-8"))
            state["committed_head"]["sequence"] = value
            broken.append(("the sequence of the head %r" % (value,), state))
        try:
            for label, state in broken:
                with self.subTest(field=label):
                    state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
                    code, status = self.cli("status")
                    self.assertEqual(code, 0,
                                     "%s: the status reports the broken state: %s"
                                     % (label, status))
                    self.assertEqual((status.get("state_error") or {}).get("reason"),
                                     "STATE_SCHEMA_INVALID",
                                     "%s: the state matrix refuses it: %s" % (label, status))
                    self.assertEqual(status.get("admission"), "UNKNOWN",
                                     "%s: a state that cannot be proven is never ready: %s"
                                     % (label, status))
                    self.assertNotEqual(status.get("reason"), "UNEXPECTED_TypeError",
                                        "%s: the refusal is not an exception: %s"
                                        % (label, status))
        finally:
            state_path.write_bytes(original)

    # ------------------------------------------------------------------
    # P038-01: the journal buffer and the lock of the last probe
    # ------------------------------------------------------------------

    def test_a_journal_that_is_not_text_is_a_strict_history_failure(self):
        """A journal whose buffer is not text is a strict history failure.

        The premise is a publication that really committed and whose client
        then saw an ordinary error.  The journal of the authority is
        corrupted with one byte that is not text before the failure
        observation reads it: the history cannot be read and the current
        admission is unknown, but the commit that was really proven, the
        clearance of its barrier and the one wait of the owner are kept.
        """
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-admitted":
                # The buffer of the journal is not text any more.
                journal = Path(authority) / run_delivery.JOURNAL_FILENAME
                with open(journal, "ab") as handle:
                    handle.write(b"\xff\xfe\n")
                raise RuntimeError("boom")
            return result

        with mock.patch.object(run_delivery, "commit_event", failing_commit), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(waits["n"], 1, "the owner waits for the returned child exactly once")
        entries = [item for item in payload["commit_observation"]
                   if item.get("phase") == "run-admitted"]
        self.assertEqual(len(entries), 1,
                         "the publication keeps one observation entry: %s"
                         % payload["commit_observation"])
        entry = entries[0]
        # The commit that really happened is not lost by the failure of the
        # observation that follows it.
        self.assertEqual(entry["commit"]["outcome"], "PROVEN",
                         "the committed event is still proven: %s" % entry)
        self.assertTrue(entry["commit"]["event_id"],
                        "the committed event keeps its identity: %s" % entry)
        self.assertTrue(entry["commit"]["sequence"],
                        "the committed event keeps its sequence: %s" % entry)
        self.assertEqual(entry["clearance"], "RELEASED",
                         "the real clearance of the barrier is kept")
        self.assertEqual(entry["cleanup"], "COMPLETE")
        # The current view is unknown: the history of the authority cannot be
        # read any more and it is never written as a ready authority.
        current = entry.get("observation") or {}
        self.assertEqual(current.get("admission"), "UNKNOWN",
                         "the current admission is unknown: %s" % current)
        self.assertTrue(any("the journal cannot be decoded" in problem
                            for problem in (current.get("history_problems") or [])),
                        "the strict history failure is named: %s" % current)
        self.assertNotEqual(payload.get("admission"), "READY",
                            "the authority is not executable: %s" % payload)

    def test_an_observation_of_an_authority_whose_lock_is_taken_is_blocked(self):
        """A lock that the last probe really sees closes the admission.

        The premise is a finished run.  A legal successor takes the lock of
        the authority and advances its slot while the observation reads the
        state and its journal, and it keeps that lock: the snapshot is not
        stable and the lock is the more specific fact, so the effective
        admission is blocked with the lock as its reason.  The anchor of the
        original terminal is not changed by the observation.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the first run is legal: %s" % payload)
        original = [record for record in run_delivery.read_journal(self.authority)
                    if record.get("action") == "run-terminal"]
        self.assertEqual(len(original), 1, "the chain has one terminal event")
        real_committed = run_delivery.committed_journal_records
        successors = {"n": 0}
        successor_lock = None

        def committed_then_a_successor(authority, head):
            records, problems = real_committed(authority, head)
            if successors["n"] == 0:
                successors["n"] += 1
                # A legal successor takes the lock of the authority and keeps
                # it: it is a real barrier of a real client.
                nonlocal successor_lock
                successor_lock = run_delivery.AuthorityLock(authority, role="successor")
                successor_lock.__enter__()
                current = run_delivery.read_authority_state(authority)
                slot = dict(current["slot"])
                slot["run_id"] = "run-successor"
                slot["command_id"] = "direct"
                slot["capture_basename"] = "capture-successor"
                slot["phase"] = "STARTING"
                slot["publication"] = "NONE"
                slot["terminal"] = None
                current["slot"] = slot
                current["phase"] = "STARTING"
                current["admission"] = "BLOCKED"
                current["blocked_reason"] = "RUN_IN_FLIGHT"
                run_delivery.commit_event(
                    authority, current, "run-starting",
                    {"run_id": "run-successor", "command_id": "direct",
                     "basename": "capture-successor"})
            return records, problems

        try:
            with mock.patch.object(run_delivery, "committed_journal_records",
                                   committed_then_a_successor):
                observation = run_delivery.observed_authority(self.authority)
        finally:
            if successor_lock is not None:
                successor_lock.__exit__(None, None, None)
        self.assertEqual(successors["n"], 1,
                         "the successor really advanced the authority once: %s" % successors)
        self.assertIsNotNone(observation, "the observation still reports the facts")
        self.assertFalse(observation["stable"],
                         "the snapshot is not stable while the successor holds the lock: %s"
                         % observation)
        self.assertEqual(observation["admission"], "BLOCKED",
                         "the lock that was really seen closes the admission: %s" % observation)
        self.assertEqual(observation["blocked_reason"], "LOCK_IN_PLACE",
                         "the lock is named as the reason: %s" % observation)
        # The raw fact of the state is not the answer and the anchor of the
        # original terminal is not changed.
        self.assertEqual(observation["state_admission"], "READY",
                         "the raw fact of the state stays visible: %s" % observation)
        self.assertEqual(observation["slot_terminal"],
                         {"event_id": original[0]["event_id"],
                          "sequence": original[0]["sequence"]},
                         "the anchor of the original terminal stays: %s" % observation)

    # ------------------------------------------------------------------
    # P038-06: the proof of the no-child transaction has one output path
    # ------------------------------------------------------------------

    def test_a_no_child_commit_that_completed_keeps_its_proof(self):
        """A committed no-child transaction keeps its proof.

        The child could not be started, the no-child transaction really
        committed and its barrier was released, and only the observation
        after it fails: the client keeps the event, the sequence, the proven
        commit and the clearance of that transaction beside the original
        startup error, and the failure of the observation is reported beside
        them and never in place of them.
        """
        # `record_commit` is a nested function of `command_run` and not a
        # module attribute: it can never be the target of a patch.  The
        # module level function that it calls is the real seam, and the
        # observation of the transaction that really committed the
        # run-no-child event is the one that is failed there.
        real_commit_observation = run_delivery.commit_observation
        hits = {"n": 0}
        passed = {"n": 0}

        def committed_no_child_event():
            """The event of the run-no-child record that the journal carries.

            The journal is the record of what was really committed: the
            observation of that transaction names the event of that record,
            and no other observation of that run names it.
            """
            journal = self.authority / run_delivery.JOURNAL_FILENAME
            for line in journal.read_text().splitlines():
                if not line.strip():
                    continue
                record = json.loads(line)
                if record.get("action") == "run-no-child":
                    return record.get("event_id")
            return None

        def failing_on_the_no_child_observation(observation, lock):
            # The real observation is taken first: the fault is injected at
            # the seam of the production and never in place of it.
            item = real_commit_observation(observation, lock)
            target = committed_no_child_event()
            committed = (item.get("commit") or {}).get("event_id")
            if target is not None and committed == target:
                hits["n"] += 1
                raise RuntimeError("the observation of the no-child transaction failed")
            # Every other observation of that run is passed through.
            passed["n"] += 1
            return item

        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "the recorder could not be started")), \
                mock.patch.object(run_delivery, "commit_observation",
                                  failing_on_the_no_child_observation):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the real startup error stays the reason: %s" % payload)
        detail = payload.get("detail") or {}
        observation = detail.get("commit_observation")
        self.assertIsNotNone(observation,
                             "the observation of the committed transaction is kept: %s" % payload)
        self.assertEqual(observation["phase"], "run-no-child")
        self.assertEqual(observation["commit"]["outcome"], "PROVEN",
                         "the transaction that really committed is proven: %s" % observation)
        self.assertTrue(observation["commit"]["event_id"],
                        "the committed event keeps its identity: %s" % observation)
        self.assertTrue(observation["commit"]["sequence"],
                        "the committed event keeps its sequence: %s" % observation)
        self.assertEqual(observation["clearance"], "RELEASED",
                         "the real clearance of the barrier is kept: %s" % observation)
        self.assertEqual(observation["cleanup"], "COMPLETE")
        self.assertIsNotNone(detail.get("observation_error"),
                             "the failure of the observation is reported beside it: %s" % detail)
        self.assertEqual(detail.get("errno"), 13,
                         "the original errno of the startup failure is kept: %s" % detail)
        self.assertFalse(self.fake.wait_called, "no child means no wait")
        # The seam really was hit, and only there: the observation of the
        # run-no-child transaction failed exactly once and the observation of
        # the reservation was passed through.
        self.assertEqual(hits["n"], 1,
                         "the observation of the no-child transaction failed exactly once: %s"
                         % hits)
        self.assertGreaterEqual(passed["n"], 1,
                                "the reservation observation was passed through: %s" % passed)
        # The event that was really committed is on the disk and the client
        # names it: the proof is the one of that transaction.
        journal = (self.authority / run_delivery.JOURNAL_FILENAME).read_text()
        records = [json.loads(line) for line in journal.splitlines() if line.strip()]
        no_child = [record for record in records
                    if record.get("action") == "run-no-child"]
        self.assertEqual(len(no_child), 1,
                         "the run-no-child event is committed exactly once: %s" % records)
        self.assertEqual(observation["commit"]["event_id"], no_child[0]["event_id"],
                         "the client names the event that was really committed: %s"
                         % observation)
        self.assertEqual(observation["commit"]["sequence"], no_child[0]["sequence"],
                         "the client names the sequence that was really committed: %s"
                         % observation)

    # ------------------------------------------------------------------
    # P038-07: the anchor of a late cancellation is a strict integer
    # ------------------------------------------------------------------

    def test_a_late_cancel_with_a_float_anchor_sequence_is_refused(self):
        """A committed late cancellation with a float anchor is refused.

        The premise is a legal publication of a run whose terminal is
        committed.  A late cancellation of that very terminal is committed
        with the same anchor, and only the type of the anchor sequence is
        changed into a float: the record keeps its own sequence, its own
        event id and the connection of the head, and the history refuses
        the broken reference where every reader of it reads it.  No
        admission event is written and the committed record stays.
        """
        counting, waits = self.counting_popen()
        real_commit = run_delivery.commit_event

        def inserting_cancel(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-terminal":
                journal = Path(authority) / run_delivery.JOURNAL_FILENAME
                records = [json.loads(line) for line in
                           journal.read_text().splitlines() if line.strip()]
                last = records[-1]
                cancel = {
                    "format": "narralens.proc0-event@2",
                    "event_id": "evt-late-cancel-of-this-terminal",
                    "sequence": last["sequence"] + 1,
                    "at": "2026-01-01T00:00:00+00:00",
                    "action": "request-cancel-already-terminal",
                    "previous_head": {"sequence": last["sequence"],
                                      "event_id": last["event_id"]},
                    "detail": {"run_id": last["detail"]["run_id"],
                               "terminal_event_id": last["event_id"],
                               "terminal_sequence": float(last["sequence"])},
                }
                with open(journal, "a", encoding="utf-8") as handle:
                    handle.write(json.dumps(cancel, ensure_ascii=False,
                                            sort_keys=True) + "\n")
                # The tail is committed with it: the head of the state
                # follows the event, so the strict history reaches it.
                state_path = Path(authority) / run_delivery.STATE_FILENAME
                state = json.loads(state_path.read_text())
                state["sequence"] = cancel["sequence"]
                state["event_id"] = cancel["event_id"]
                state["committed_head"] = {"sequence": cancel["sequence"],
                                           "event_id": cancel["event_id"]}
                state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
            return result

        with mock.patch.object(run_delivery, "commit_event", inserting_cancel), \
                mock.patch.object(run_delivery.subprocess, "Popen", counting):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "JOURNAL_HISTORY_UNRESOLVED",
                         "the anchor of the late cancel is refused: %s" % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("the terminal sequence of a late cancellation is not an integer"
                            in problem for problem in problems),
                        "the broken reference is named: %s" % problems)
        journal = (self.authority / run_delivery.JOURNAL_FILENAME).read_text()
        self.assertNotIn("run-admitted", journal, "no publication event is committed")
        self.assertIn("request-cancel-already-terminal", journal,
                      "the record that was really committed stays: %s" % journal)

    # ------------------------------------------------------------------
    # P038-08: the epoch of the slot and the bytes of the receipt
    # ------------------------------------------------------------------

    def test_a_nested_recorder_epoch_that_changed_is_refused_by_the_publication(self):
        """The publication re-checks the epoch that the slot persisted.

        The premise is a run whose terminal is committed.  The nested epoch
        that the owner persisted in the slot carries another start_ticks and
        the flat fields of the slot and the receipt keep their own value:
        the publication refuses it, the terminal and the receipt stay and
        nothing is published.
        """
        real_commit = run_delivery.commit_event

        def commit_then_change_the_nested_epoch(authority, new_state, action, detail=None,
                                                 proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                                 terminal_anchor, expected_promises)
            if action == "run-terminal":
                state_path = Path(authority) / run_delivery.STATE_FILENAME
                state = json.loads(state_path.read_text())
                epoch = dict(state["slot"].get("recorder_epoch") or {})
                epoch["start_ticks"] = 424242
                state["slot"]["recorder_epoch"] = epoch
                state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
            return result

        with mock.patch.object(run_delivery, "commit_event",
                               commit_then_change_the_nested_epoch):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                             "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "SLOT_RECORDER_EPOCH_CHANGED",
                         "the nested epoch of the slot is refused: %s" % payload["publish_error"])
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertNotEqual(payload["admission"], "READY",
                            "the authority is not executable: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertIsNotNone(payload.get("receipt_path"),
                             "the receipt of the run stays: %s" % payload)

    def test_a_receipt_that_changed_after_it_was_written_is_refused(self):
        """The receipt that was written is the receipt that is published.

        The premise is a run whose terminal is committed and whose receipt
        is written.  The receipt is changed after it was written and before
        it is hashed: the digest of the bytes that the producer built is the
        digest of the receipt, so the change is refused, the terminal stays
        and nothing is published.
        """
        real_write = run_delivery._write_receipt

        def writing_then_changing(*args, **kwargs):
            path, producer_sha = real_write(*args, **kwargs)
            document = json.loads(Path(path).read_text())
            document["resource_status"] = "DIRTY"
            Path(path).write_text(json.dumps(document, indent=2, sort_keys=True))
            return path, producer_sha

        with mock.patch.object(run_delivery, "_write_receipt", writing_then_changing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        self.assertIsNotNone(payload.get("receipt_error"),
                             "the receipt that changed is refused: %s" % payload)
        self.assertEqual(payload["receipt_error"]["reason"], "RECEIPT_DIGEST_CHANGED",
                         "the digest of the receipt is refused: %s" % payload["receipt_error"])
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)

    # ------------------------------------------------------------------
    # P041-01: the publication of the slot is a state of the contract
    # ------------------------------------------------------------------

    def test_a_slot_with_a_publication_of_another_type_is_refused_by_every_entry(self):
        """A publication of the slot of another type is refused.

        The premise is a run whose terminal is really committed, whose
        receipt could not be written and whose barrier is released: the
        state is TERMINAL with a clean resource, a real terminal anchor, no
        pending audit and the publication of the slot is PENDING.  Only the
        publication is changed into a value of another type and every entry
        that would write the authority refuses it: no event, no lease and
        no child.  The legal PENDING publication is refused as well, by the
        unfinished publication itself.
        """
        def failing_receipt(*args, **kwargs):
            raise run_delivery.AdmissionError("RECEIPT_WRITE_FAILED", {})

        with mock.patch.object(run_delivery, "_write_receipt", failing_receipt):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        state = self.state()
        self.assertEqual(state["slot"]["publication"], "PENDING",
                         "the receipt that failed leaves the publication open: %s" % state)
        self.assertIs(state.get("pending_audit"), False,
                      "the state has no pending audit: %s" % state)
        self.assertIsNone(state.get("pending_event"),
                          "the state keeps no pending event: %s" % state)
        self.assertEqual(state["admission"], "BLOCKED")
        self.assertTrue(state["slot"].get("terminal"),
                        "the anchor of the terminal is real: %s" % state)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        try:
            # The positive control: the legal PENDING publication blocks the
            # entries that write the authority.
            for command, extra in (("begin-write", ()), ("rebind", ()),
                                   ("run", ("--command-id", "direct", "--run-id", "run-c"))):
                code, payload = self.cli(command, *extra)
                self.assertEqual(code, 2,
                                 "%s: the unfinished publication blocks the entry: %s"
                                 % (command, payload))
                self.assertIn(payload["reason"], ("PUBLICATION_BLOCKED",
                                                 "RECEIPT_PENDING"),
                              "%s: the unfinished publication is the reason: %s"
                              % (command, payload))
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the blocked entries write no event")
            self.assertEqual(len(self.fake.calls), 1,
                             "the blocked entries start no child: %s" % self.fake.calls)
            # The negative: the publication is a value of another type.
            # The state is broken on purpose: the bytes of that state are
            # the fact under test and they are read as bytes.  The reader
            # of the tool validates the state and refuses it, and that
            # refusal is what the entries below assert: a lease is a fact
            # of the disk and it is asked of the disk.
            for value in (None, True, ["NONE"], {"state": "NONE"}, "NOT-A-STATE"):
                with self.subTest(publication=value):
                    broken = json.loads(original.decode("utf-8"))
                    broken["slot"]["publication"] = value
                    state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
                    broken_bytes = state_path.read_bytes()
                    for command, extra in (("begin-write", ()), ("rebind", ()),
                                           ("run", ("--command-id", "direct",
                                                    "--run-id", "run-c"))):
                        code, payload = self.cli(command, *extra)
                        self.assertEqual(code, 2,
                                         "%s: the state of another publication is refused: %s"
                                         % (command, payload))
                        self.assertEqual(payload["reason"], "STATE_SCHEMA_INVALID",
                                         "%s: the state matrix refuses it: %s"
                                         % (command, payload))
                        self.assertEqual(state_path.read_bytes(), broken_bytes,
                                         "%s: the broken state is never repaired: %s"
                                         % (command, state_path.read_bytes()))
                        self.assertEqual(journal_path.read_bytes(), original_journal,
                                         "%s: no entry of a broken state writes an event"
                                         % (command,))
                        self.assertEqual(len(self.fake.calls), 1,
                                         "%s: no entry of a broken state starts a child: %s"
                                         % (command, self.fake.calls))
                    raw_state = json.loads(state_path.read_text())
                    self.assertEqual(raw_state["slot"]["publication"], value,
                                     "the broken publication is kept as it is: %s"
                                     % raw_state)
                    self.assertIsNone(raw_state.get("write_lease"),
                                      "no entry of a broken state takes a lease")
        finally:
            state_path.write_bytes(original)

    # ------------------------------------------------------------------
    # P042-01: the two failures of the history of a publication
    # ------------------------------------------------------------------

    def test_a_publication_of_a_history_that_cannot_be_proved_stops_at_that_fact(self):
        """A history that cannot be proved is refused before anything else.

        The premise is a run whose terminal is really committed and whose
        receipt is really written.  A line that is not committed is added
        to the journal of the authority: the strict history cannot be
        proven, the publication is refused with the reason that owns that
        fact, the promise of the terminal is never compared and the
        receipt is never read by the publication.  Nothing is admitted and
        nothing becomes ready, and the terminal of the run, the wait of
        the owner and the receipt stay where they are.
        """
        real_commit = run_delivery.commit_event
        real_verify = run_delivery.verify_promised_artefacts
        real_read = run_delivery.read_json_and_digest_constrained
        seen = {"publication_comparisons": 0, "receipt_reads": 0}

        def inserting_an_uncommitted_cancel(authority, new_state, action, detail=None,
                                            proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                                 terminal_anchor, expected_promises)
            if action == "run-terminal":
                journal = Path(authority) / run_delivery.JOURNAL_FILENAME
                records = [json.loads(line) for line in
                           journal.read_text().splitlines() if line.strip()]
                last = records[-1]
                cancel = {
                    "format": run_delivery.EVENT_FORMAT,
                    "event_id": "evt-uncommitted-tail-of-042",
                    "sequence": last["sequence"] + 1,
                    "at": last.get("at"),
                    "action": "request-cancel-already-terminal",
                    "previous_head": {"sequence": last["sequence"],
                                      "event_id": last["event_id"]},
                    "detail": {"run_id": "another-run",
                               "terminal_event_id": last["event_id"],
                               "terminal_sequence": last["sequence"]},
                }
                with open(journal, "a", encoding="utf-8") as handle:
                    handle.write(json.dumps(cancel, ensure_ascii=False,
                                             sort_keys=True) + "\n")
                # The committed head is not moved: the tail is not committed.
            return result

        def counting_the_verification(promised, terminal_detail=None):
            if terminal_detail is not None:
                seen["publication_comparisons"] += 1
            return real_verify(promised, terminal_detail)

        def counting_the_receipt_read(path, base=None, pin=False):
            seen["receipt_reads"] += 1
            return real_read(path, base, pin)

        with mock.patch.object(run_delivery, "commit_event",
                               inserting_an_uncommitted_cancel), \
                mock.patch.object(run_delivery, "verify_promised_artefacts",
                                  counting_the_verification), \
                mock.patch.object(run_delivery, "read_json_and_digest_constrained",
                                  counting_the_receipt_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                             "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "JOURNAL_HISTORY_UNRESOLVED",
                         "the history that cannot be proven owns the reason: %s"
                         % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertEqual(problems, ["the journal has lines beyond the committed head"],
                         "the history that cannot be proven is named: %s" % problems)
        self.assertEqual(seen["publication_comparisons"], 0,
                         "the promise of the terminal is never compared: %s" % seen)
        self.assertEqual(seen["receipt_reads"], 0,
                         "the receipt is never read by the publication: %s" % seen)
        self.assertFalse(payload["admitted"], "the run is not admitted: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal of the run stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertIsNotNone(payload.get("terminal_event_id"),
                             "the terminal of the run is disclosed: %s" % payload)
        self.assertEqual(payload.get("recorder_wait_returncode"), 0,
                         "the wait of the owner is not lost: %s" % payload)
        receipt = Path(payload["receipt_path"]) if payload.get("receipt_path") else None
        self.assertIsNotNone(receipt, "the receipt of the run stays: %s" % payload)
        self.assertTrue(receipt.is_file(), "the receipt of the run stays: %s" % receipt)
        state = self.state()
        self.assertIsNotNone((state.get("slot") or {}).get("terminal"),
                             "the anchor of the terminal stays: %s" % state)
        self.assertNotEqual(state["admission"], "READY",
                            "the authority is not executable: %s" % state)

    def test_a_publication_of_a_proved_history_without_that_terminal_is_refused(self):
        """A proven history that does not hold the terminal is a changed terminal.

        The premise is a run whose terminal is really committed.  The
        history of the authority stays strictly continuous and the head
        still names its last record, but the event that the slot anchors
        is not in that history any more: the publication is refused as a
        terminal that changed and the promise of the terminal is never
        compared with a terminal that does not exist.  Nothing is admitted
        and the terminal and the receipt of the run stay.
        """
        real_commit = run_delivery.commit_event
        real_verify = run_delivery.verify_promised_artefacts
        seen = {"publication_comparisons": 0}

        def renaming_the_anchored_terminal(authority, new_state, action, detail=None,
                                            proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                                 terminal_anchor, expected_promises)
            if action == "run-terminal":
                journal = Path(authority) / run_delivery.JOURNAL_FILENAME
                records = [json.loads(line) for line in
                           journal.read_text().splitlines() if line.strip()]
                last = records[-1]
                state_path = Path(authority) / run_delivery.STATE_FILENAME
                state = json.loads(state_path.read_text())
                # The event id of the anchored record changes and the head
                # of the state follows it: the history is still strictly
                # continuous and it still proves its head, but the event
                # that the slot anchors is not in it any more.
                last["event_id"] = "evt-renamed-terminal-of-042"
                state["event_id"] = last["event_id"]
                state["committed_head"]["event_id"] = last["event_id"]
                journal.write_text("".join(
                    json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                    for record in records))
                state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
            return result

        def counting_the_verification(promised, terminal_detail=None):
            if terminal_detail is not None:
                seen["publication_comparisons"] += 1
            return real_verify(promised, terminal_detail)

        with mock.patch.object(run_delivery, "commit_event",
                               renaming_the_anchored_terminal), \
                mock.patch.object(run_delivery, "verify_promised_artefacts",
                                  counting_the_verification):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                             "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "TERMINAL_EVENT_CHANGED",
                         "a proven history without the terminal is a changed terminal: %s"
                         % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertEqual(problems, ["the terminal event is not in the committed history"],
                         "the missing terminal is named: %s" % problems)
        self.assertEqual(seen["publication_comparisons"], 0,
                         "the promise is never compared with a terminal that does not "
                         "exist: %s" % seen)
        self.assertFalse(payload["admitted"], "the run is not admitted: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal of the run stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertIsNotNone(payload.get("terminal_event_id"),
                             "the terminal of the run is disclosed: %s" % payload)
        self.assertEqual(payload.get("recorder_wait_returncode"), 0,
                         "the wait of the owner is not lost: %s" % payload)
        receipt = Path(payload["receipt_path"]) if payload.get("receipt_path") else None
        self.assertIsNotNone(receipt, "the receipt of the run stays: %s" % payload)
        self.assertTrue(receipt.is_file(), "the receipt of the run stays: %s" % receipt)

    def test_a_publication_of_a_terminal_of_another_run_is_refused(self):
        """A proven history whose terminal names another run is a changed terminal.

        The premise is a run whose terminal is really committed.  The
        history stays strictly continuous and the head still names its
        last record, and the record that the slot anchors is still there,
        but it names another run: the publication is refused as a
        terminal that changed and the promise of the terminal is never
        compared with a terminal of another run.  Nothing is admitted and
        the terminal and the receipt of the run stay.
        """
        real_commit = run_delivery.commit_event
        real_verify = run_delivery.verify_promised_artefacts
        seen = {"publication_comparisons": 0}

        def giving_the_anchored_terminal_another_run(authority, new_state, action,
                                                      detail=None, proof=None,
                                                      terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                                 terminal_anchor, expected_promises)
            if action == "run-terminal":
                journal = Path(authority) / run_delivery.JOURNAL_FILENAME
                records = [json.loads(line) for line in
                           journal.read_text().splitlines() if line.strip()]
                records[-1]["detail"]["run_id"] = "run-other"
                journal.write_text("".join(
                    json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                    for record in records))
            return result

        def counting_the_verification(promised, terminal_detail=None):
            if terminal_detail is not None:
                seen["publication_comparisons"] += 1
            return real_verify(promised, terminal_detail)

        with mock.patch.object(run_delivery, "commit_event",
                               giving_the_anchored_terminal_another_run), \
                mock.patch.object(run_delivery, "verify_promised_artefacts",
                                  counting_the_verification):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                             "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "TERMINAL_EVENT_CHANGED",
                         "a terminal of another run is a changed terminal: %s"
                         % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertEqual(problems, ["the anchored terminal belongs to another run"],
                         "the terminal of another run is named: %s" % problems)
        self.assertEqual(seen["publication_comparisons"], 0,
                         "the promise is never compared with a terminal of another "
                         "run: %s" % seen)
        self.assertFalse(payload["admitted"], "the run is not admitted: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal of the run stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertIsNotNone(payload.get("terminal_event_id"),
                             "the terminal of the run is disclosed: %s" % payload)
        self.assertEqual(payload.get("recorder_wait_returncode"), 0,
                         "the wait of the owner is not lost: %s" % payload)
        receipt = Path(payload["receipt_path"]) if payload.get("receipt_path") else None
        self.assertIsNotNone(receipt, "the receipt of the run stays: %s" % payload)
        self.assertTrue(receipt.is_file(), "the receipt of the run stays: %s" % receipt)

    # ------------------------------------------------------------------
    # P041-02: an exit that was never evaluated is never certified
    # ------------------------------------------------------------------

    def test_a_capture_whose_exit_cannot_be_evaluated_is_never_certified(self):
        """An exit that was never evaluated is never certified.

        The exit file of the capture cannot be read: the inner exit of the
        run is unknown, the metadata of the run is not certified, the
        terminal says so with both facts and the publication is never
        started.  The state of that run is legal and it is not executable.
        """
        self.fake.exit_text = "not-a-number"
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2)
        records = [record for record in run_delivery.read_journal(self.authority)
                   if record.get("action") == "run-terminal"]
        self.assertEqual(len(records), 1,
                         "the terminal of the run is committed: %s" % records)
        detail = records[0].get("detail") or {}
        self.assertIsNone(detail.get("inner_exit"),
                           "the exit was never observed: %s" % detail)
        self.assertIs(detail.get("metadata_ok"), False,
                      "the metadata of an unevaluated exit is not certified: %s" % detail)
        self.assertEqual(detail.get("resource_status"), "CLEAN",
                         "the resource of the run is settled: %s" % detail)
        state = self.state()
        self.assertEqual(state["slot"]["publication"], "NONE",
                         "a run that never qualified does not publish: %s" % state)
        self.assertNotEqual(state["admission"], "READY",
                            "the authority is not executable: %s" % state)

    # ------------------------------------------------------------------
    # P041-06: the artefacts that the terminal promised are the facts
    # ------------------------------------------------------------------

    def observe_the_terminal_after_its_release(self, mutate):
        """Change one artefact where the run is really done with its barrier.

        The observation of the terminal transaction is the seam: it is
        taken after the lock of that transaction is released, the committed
        event of that transaction is the one that the slot anchors and the
        clearance of its barrier is proved there.  The mutation runs in that
        window and nowhere else.

        The identity of the terminal is read from the journal that is
        really committed, before the mutation changes it: the event id,
        the sequence and the run of that terminal are the facts that the
        case observes, and they are never taken from the state.
        """
        real_observation = run_delivery.commit_observation
        seen = {"clearance": None, "event_id": None, "sequence": None, "run_id": None}

        def observing_the_terminal(observation, lock):
            item = real_observation(observation, lock)
            commit = observation.get("commit") or {}
            committed = commit.get("event_id")
            anchor = None
            try:
                state = run_delivery.read_authority_state(self.authority) or {}
            except Exception:
                state = {}
            anchor = ((state.get("slot") or {}).get("terminal") or {}).get("event_id")
            if committed and anchor and committed == anchor \
                    and getattr(lock, "clearance", None) == "RELEASED":
                # The terminal of this run is really committed and its
                # barrier is really released: this is the window.
                seen["clearance"] = lock.clearance
                seen["event_id"] = committed
                record = self.the_committed_record_of_the_event(committed)
                identity = self.capture_the_identity_of_the_committed_terminal(
                    run_id=(record.get("detail") or {}).get("run_id"),
                    event_id=committed,
                    actions=("run-terminal", "run-no-child"))
                seen["sequence"] = identity["sequence"]
                seen["run_id"] = identity["run_id"]
                self.assertEqual(commit.get("sequence"), identity["sequence"],
                                 "the sequence of the commit is the sequence of the "
                                 "terminal: %s" % commit)
                mutate()
            return item

        return seen, observing_the_terminal

    def change_the_sidecar(self):
        """One non identity field of the sidecar changes."""
        sidecars = sorted((Path(self.state_root) / run_delivery.SIDECARS_DIRNAME)
                           .glob("*.json"))
        self.assertEqual(len(sidecars), 1,
                         "the run wrote one sidecar: %s" % sidecars)
        document = json.loads(sidecars[0].read_text())
        document["created_at"] = "2026-01-01T00:00:09+00:00"
        sidecars[0].write_text(json.dumps(document, indent=2, sort_keys=True))

    def change_the_credential(self):
        """One non identity field of the credential changes."""
        credentials = sorted((Path(self.state_root) / run_delivery.CREDENTIALS_DIRNAME)
                             .glob("*.json"))
        self.assertEqual(len(credentials), 1,
                         "the run wrote one credential: %s" % credentials)
        document = json.loads(credentials[0].read_text())
        document["created_at"] = "2026-01-01T00:00:09+00:00"
        credentials[0].write_text(json.dumps(document, indent=2, sort_keys=True))

    def test_a_sidecar_that_changed_after_the_terminal_is_not_published(self):
        """The artefacts that the terminal promised are the facts of the run.

        The premise is a run whose terminal is really committed and whose
        barrier is released.  The sidecar is changed in that window and
        before the receipt: the receipt of the run binds the bytes that the
        terminal promised, the change is refused, the terminal and the wait
        of the owner stay, no receipt is written and nothing is published.
        """
        seen, observing = self.observe_the_terminal_after_its_release(
            self.change_the_sidecar)
        with mock.patch.object(run_delivery, "commit_observation", observing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        self.assertEqual(seen["clearance"], "RELEASED",
                         "the barrier of the terminal was really released: %s" % seen)
        self.assertTrue(seen["event_id"],
                        "the terminal of the run was really committed: %s" % seen)
        self.assertIsNotNone(payload.get("receipt_error"),
                              "the receipt is not written: %s" % payload)
        self.assertEqual(payload["receipt_error"]["reason"], "PROMISED_ARTEFACT_CHANGED",
                         "the artefact that changed is refused: %s" % payload["receipt_error"])
        self.assertIsNone(payload.get("receipt_path"),
                          "no receipt binds the changed artefact: %s" % payload)
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertNotEqual(payload.get("admission"), "READY",
                            "the authority is not executable: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def test_a_credential_that_changed_after_the_terminal_is_not_published(self):
        """The credential of the run is a promised artefact as well.

        The premise is the same as for the sidecar and only the credential
        changes in that window: the receipt is refused, no receipt is
        written, the terminal and the wait of the owner stay and nothing is
        published.
        """
        seen, observing = self.observe_the_terminal_after_its_release(
            self.change_the_credential)
        with mock.patch.object(run_delivery, "commit_observation", observing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        self.assertEqual(seen["clearance"], "RELEASED",
                         "the barrier of the terminal was really released: %s" % seen)
        self.assertIsNotNone(payload.get("receipt_error"),
                              "the receipt is not written: %s" % payload)
        self.assertEqual(payload["receipt_error"]["reason"], "PROMISED_ARTEFACT_CHANGED",
                         "the artefact that changed is refused: %s" % payload["receipt_error"])
        self.assertIsNone(payload.get("receipt_path"),
                          "no receipt binds the changed artefact: %s" % payload)
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def test_an_artefact_that_changed_after_the_receipt_is_not_published(self):
        """The publication still binds the bytes that the terminal promised.

        The premise is a run whose terminal is committed, whose barrier is
        released and whose receipt is really written.  The sidecar changes
        after that receipt and before the publication: the receipt exists
        and it is the receipt of the producer, but the publication refuses
        the run because the bytes on the disk are not the ones that the
        terminal promised.
        """
        real_write = run_delivery._write_receipt
        seen = {"written": None}

        def writing_then_changing(*args, **kwargs):
            path, producer_sha = real_write(*args, **kwargs)
            seen["written"] = path
            # The artefact changes after the receipt was built and before
            # the publication reads it.
            self.change_the_sidecar()
            return path, producer_sha

        with mock.patch.object(run_delivery, "_write_receipt", writing_then_changing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        self.assertIsNotNone(seen["written"], "the receipt was really written")
        self.assertEqual(payload.get("receipt_path"), str(seen["written"]),
                         "the receipt of the run is the one that was written: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                              "the publication is refused: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "PROMISED_ARTEFACT_CHANGED",
                         "the artefact that changed is refused: %s" % payload["publish_error"])
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertNotEqual(payload.get("admission"), "READY",
                            "the authority is not executable: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    # ------------------------------------------------------------------
    # P045-01: only a clean run may be published
    # ------------------------------------------------------------------

    def change_the_resource_of_the_slot(self):
        """The resource of the committed slot becomes NO_CHILD."""
        state_path = self.authority / run_delivery.STATE_FILENAME
        state = json.loads(state_path.read_text())
        state["slot"]["resource_status"] = "NO_CHILD"
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))

    def assert_the_run_is_not_published(self, payload, seen):
        """The facts of a refused publication of a run that never had a child."""
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                              "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "STATE_SCHEMA_INVALID",
                         "the state matrix refuses the contradiction: %s"
                         % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("needs a clean resource" in problem for problem in problems),
                        "the clean resource is named: %s" % problems)
        self.assertNotEqual(payload.get("admission"), "READY",
                            "the authority is not executable: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)
        self.assertEqual(seen["clearance"], "RELEASED",
                         "the barrier of the terminal was really released: %s" % seen)

    def test_a_slot_that_became_no_child_after_its_terminal_is_not_published(self):
        """A run that never had a child is never published.

        The premise is a run whose terminal is really committed and whose
        barrier is released.  Only the resource of the committed slot
        becomes NO_CHILD in that window, before the receipt: the state
        contradicts itself, the publication is refused by the state
        matrix, no run-admitted event is written, the terminal and the
        receipt of the run stay and the owner waits exactly once.
        """
        seen, observing = self.observe_the_terminal_after_its_release(
            self.change_the_resource_of_the_slot)
        with mock.patch.object(run_delivery, "commit_observation", observing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["event_id"],
                        "the terminal of the run was really committed: %s" % seen)
        self.assert_the_run_is_not_published(payload, seen)
        receipt = Path(payload["receipt_path"]) if payload.get("receipt_path") else None
        self.assertIsNotNone(receipt, "the receipt of the run stays: %s" % payload)
        self.assertTrue(receipt.is_file(), "the receipt of the run stays: %s" % receipt)

    def test_a_slot_that_became_no_child_after_its_receipt_is_not_published(self):
        """The same contradiction after the receipt is refused as well.

        The premise is the same as for the window before the receipt: only
        the resource of the committed slot becomes NO_CHILD, this time
        after the receipt was really written.  The publication is
        refused, the receipt and the terminal stay, no run-admitted event
        is written and the owner waits exactly once.
        """
        real_write = run_delivery._write_receipt
        seen = {"written": None, "clearance": None, "event_id": None, "order": []}

        def writing_the_receipt_and_changing_the_resource(*args, **kwargs):
            result = real_write(*args, **kwargs)
            seen["written"] = result[0]
            seen["order"].append("receipt")
            # The resource of the committed slot changes only here: after the
            # receipt was really written.
            self.change_the_resource_of_the_slot()
            return result

        # The release of the terminal is observed in its own window: the
        # premise of this case is a terminal that is really committed and
        # really released, and the mutation of that observer changes
        # nothing on the disk.
        release, observing = self.observe_the_terminal_after_its_release(lambda: None)

        def observing_the_release(observation, lock):
            item = observing(observation, lock)
            # Every transaction of this run is observed through the same
            # observation: the reservation of the run comes before the
            # terminal and the publication comes after it.  Only the
            # observation of the terminal of this run is a fact of this
            # case: the reservation and the other transactions pass
            # through untouched and the terminal is recorded once.
            committed = (observation.get("commit") or {}).get("event_id")
            if (release["event_id"] and committed == release["event_id"]
                    and getattr(lock, "clearance", None) == "RELEASED"
                    and "release" not in seen["order"]):
                # The facts of the real observation are merged into the
                # facts of this case: the release and the event id are the
                # ones that the observation produced and they are not
                # written by the test.
                seen["clearance"] = release["clearance"]
                seen["event_id"] = release["event_id"]
                seen["order"].append("release")
            return item

        with mock.patch.object(run_delivery, "commit_observation", observing_the_release), \
                mock.patch.object(run_delivery, "_write_receipt",
                                  writing_the_receipt_and_changing_the_resource):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(seen["written"], "the receipt was really written")
        self.assertEqual(payload.get("receipt_path"), str(seen["written"]),
                         "the receipt of the run is the one that was written: %s" % payload)
        self.assertTrue(seen["event_id"],
                        "the terminal of the run was really committed: %s" % seen)
        self.assertEqual(seen["order"], ["release", "receipt"],
                         "the terminal was really released before the receipt: %s"
                         % seen)
        terminal = [record for record in run_delivery.read_journal(self.authority)
                    if record.get("action") == "run-terminal"]
        self.assertEqual(len(terminal), 1,
                         "the chain has the terminal of this run: %s" % terminal)
        self.assertEqual(seen["event_id"], terminal[0].get("event_id"),
                         "the observed event is the terminal of this run: %s" % seen)
        self.assert_the_run_is_not_published(payload, seen)

    # ------------------------------------------------------------------
    # P045-03: the committed terminal must carry its promises
    # ------------------------------------------------------------------

    def break_the_detail_of_the_committed_terminal(self, mutate):
        """Break the detail of the committed terminal in the journal.

        The mutation is a **detail mutator**: it changes a fact of the
        detail of the record, such as its certification.  The terminal of
        this run is really committed and its barrier is released: the
        journal is rewritten with the detail that the mutation leaves
        behind.  The head, the event id, the sequence and the run of that
        event stay exactly as they were, so the history is still proved and
        only the promise of the terminal is broken.

        The action that this helper returns takes **no argument**: it is
        the journal action of the detail mutator, and it is never given
        to the record mutator of the other helper.
        """
        def mutate_detail():
            journal = self.authority / run_delivery.JOURNAL_FILENAME
            records = [json.loads(line) for line in
                       journal.read_text().splitlines() if line.strip()]
            for record in records:
                if record.get("action") == "run-terminal":
                    detail = dict(record.get("detail") or {})
                    mutate(detail)
                    record["detail"] = detail
            journal.write_text("".join(
                json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                for record in records))
        return mutate_detail

    def publish_with_a_broken_terminal_promise(self, mutate, expected):
        """A terminal that does not promise its artefacts is not published.

        The premise is a run whose terminal is really committed and whose
        barrier is released.  The promise of the committed terminal is
        broken in that window: the memory of this call still holds the
        digests, the history is still proved and the publication is
        refused because the committed terminal does not promise the
        artefact at all.
        """
        seen, observing = self.observe_the_terminal_after_its_release(
            self.break_the_detail_of_the_committed_terminal(mutate))
        with mock.patch.object(run_delivery, "commit_observation", observing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["event_id"],
                        "the terminal of the run was really committed: %s" % seen)
        self.assertIsNotNone(payload.get("publish_error"),
                              "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "PROMISED_ARTEFACT_CHANGED",
                         "the promise that does not hold is refused: %s"
                         % payload["publish_error"])
        artefacts = ((payload["publish_error"].get("detail") or {}).get("artefacts") or [])
        self.assertTrue(any(expected in problem for problem in artefacts),
                        "%s is named: %s" % (expected, artefacts))
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertNotEqual(payload.get("admission"), "READY",
                            "the authority is not executable: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)
        receipt = Path(payload["receipt_path"]) if payload.get("receipt_path") else None
        self.assertIsNotNone(receipt, "the receipt of the run stays: %s" % payload)
        self.assertTrue(receipt.is_file(), "the receipt of the run stays: %s" % receipt)
        return payload

    def test_a_terminal_without_its_sidecar_digest_is_not_published(self):
        """The committed terminal must carry the digest of the sidecar.

        The premise is a run whose terminal is really committed and whose
        barrier is released.  The digest of the sidecar is not there any
        more in the committed detail: the memory of this call still holds
        it and the committed terminal no longer promises the sidecar at
        all.  The key of that digest is still a key of the detail, so the
        shape of the terminal holds and the promise is the fact that
        refuses the publication.
        """
        self.publish_with_a_broken_terminal_promise(
            lambda detail: detail.__setitem__("sidecar_sha256", None),
            "the sidecar is not committed by the terminal")

    def test_a_terminal_without_its_credential_digest_is_not_published(self):
        """The committed terminal must carry the digest of the credential.

        The premise is the same as for the sidecar and only the digest of
        the credential is not there any more in the committed detail.
        """
        self.publish_with_a_broken_terminal_promise(
            lambda detail: detail.__setitem__("credential_sha256", None),
            "the credential is not committed by the terminal")

    def test_a_terminal_without_its_original_pieces_is_not_published(self):
        """The committed terminal must carry the digests of the six pieces.

        The premise is the same as for the sidecar and the whole map of the
        original pieces is not there any more in the committed detail: the
        pieces are really on the disk and the committed terminal does not
        promise them any more.
        """
        self.publish_with_a_broken_terminal_promise(
            lambda detail: detail.__setitem__("capture_digests", None),
            "the original pieces are not committed by the terminal")

    def test_a_terminal_without_the_key_of_its_sidecar_digest_is_refused_by_the_history(self):
        """The committed history holds the shape of a terminal.

        The premise is a run whose terminal is really committed and whose
        barrier is released.  The key of the sidecar digest is not in the
        committed detail any more: the committed history does not hold the
        shape of a terminal, so the strict history refuses it before the
        promise of that terminal is read.  The receipt and the identity of
        the terminal stay and the owner waits exactly once.
        """
        seen, observing = self.observe_the_terminal_after_its_release(
            self.break_the_detail_of_the_committed_terminal(
                lambda detail: detail.pop("sidecar_sha256")))
        with mock.patch.object(run_delivery, "commit_observation", observing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["event_id"],
                        "the terminal of the run was really committed: %s" % seen)
        self.assert_the_publication_is_refused(
            payload, seen, "JOURNAL_HISTORY_UNRESOLVED",
            self.assert_the_terminal_kept_its_identity)
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("the sidecar_sha256 of a terminal event is missing" in problem
                            for problem in problems),
                        "the missing key is named: %s" % problems)

    def test_a_terminal_without_one_of_its_original_pieces_is_not_published(self):
        """The committed terminal must carry every one of the six pieces.

        The premise is the same as for the sidecar and one single suffix
        is removed from the digests of the original pieces: the other
        five are still promised and the one that is missing is named.
        """
        self.publish_with_a_broken_terminal_promise(
            lambda detail: detail["capture_digests"].pop(".cmd.json"),
            "the capture piece .cmd.json is not committed by the terminal")

    # ------------------------------------------------------------------
    # P045-04: the promise is proved on the prefix that is appended to
    # ------------------------------------------------------------------

    def test_a_terminal_that_changes_after_the_first_promise_check_is_not_published(self):
        """The commit proves the promise on the prefix that it appends to.

        The premise is a run whose terminal is really committed and whose
        promise really holds.  The digest of the sidecar of the committed
        terminal changes in the window between the first promise check and
        the commit of the publication: the commit reads the prefix again
        and refuses the terminal that no longer promises the sidecar, so
        nothing is published and the receipt and the terminal stay.
        """
        real_read = run_delivery.read_json_and_digest_constrained
        seen = {"changed": False}

        def changing_the_promise_when_the_receipt_is_read(path, base=None, pin=False):
            result = real_read(path, base=base, pin=pin)
            if not seen["changed"]:
                seen["changed"] = True
                self.break_the_detail_of_the_committed_terminal(
                    lambda detail: detail.__setitem__("sidecar_sha256", "c" * 64))()
            return result

        with mock.patch.object(run_delivery, "read_json_and_digest_constrained",
                               changing_the_promise_when_the_receipt_is_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["changed"], "the promise changed in the window of the receipt")
        self.assertIsNotNone(payload.get("publish_error"),
                              "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "PROMISED_ARTEFACT_CHANGED",
                         "the promise that no longer holds is refused: %s"
                         % payload["publish_error"])
        artefacts = ((payload["publish_error"].get("detail") or {}).get("artefacts") or [])
        self.assertTrue(any("the sidecar was promised twice with two different digests" in problem
                            for problem in artefacts),
                        "the two digests are named: %s" % artefacts)
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertNotEqual(payload.get("admission"), "READY",
                            "the authority is not executable: %s" % payload)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertIn("run-terminal", actions, "the terminal stays: %s" % actions)
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)
        receipt = Path(payload["receipt_path"]) if payload.get("receipt_path") else None
        self.assertIsNotNone(receipt, "the receipt of the run stays: %s" % payload)
        self.assertTrue(receipt.is_file(), "the receipt of the run stays: %s" % receipt)


    # ------------------------------------------------------------------
    # P048-01 and P048-03: the promise of the committed terminal
    # ------------------------------------------------------------------

    def break_the_committed_terminal_record(self, mutate):
        """Break the committed terminal record in the journal.

        The mutation is a **record mutator**: it changes a fact of the
        record itself, such as its action.  The terminal of this run is
        really committed and its barrier is released: the journal is
        rewritten with the record that the mutation leaves behind.  The
        head, the event id, the sequence and the run of that event stay
        exactly as they were, so the history is still proved and only the
        promise of the terminal is broken.

        The action that this helper returns takes **no argument**: it is
        the journal action of the record mutator, and it is never given
        to the detail mutator of the other helper.
        """
        def mutate_record():
            journal = self.authority / run_delivery.JOURNAL_FILENAME
            records = [json.loads(line) for line in
                       journal.read_text().splitlines() if line.strip()]
            for record in records:
                if record.get("action") in ("run-terminal", "run-no-child"):
                    mutate(record)
            journal.write_text("".join(
                json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                for record in records))
        return mutate_record

    def assert_the_terminal_kept_its_identity(self, record):
        """The terminal of the run kept its action and its certification."""
        self.assertEqual(record.get("action"), "run-terminal",
                         "the action of the terminal is the same: %s" % record)
        self.assertIs((record.get("detail") or {}).get("metadata_ok"), True,
                      "the certification of the terminal is the same: %s" % record)

    def assert_the_terminal_changed_its_action(self, record):
        """The action of the terminal of the run really changed."""
        self.assertEqual(record.get("action"), "run-no-child",
                         "the action of the terminal really changed: %s" % record)
        self.assertIs((record.get("detail") or {}).get("metadata_ok"), True,
                      "the certification of the terminal is the same: %s" % record)

    def assert_the_terminal_lost_its_certification(self, record):
        """The certification of the terminal of the run really changed."""
        self.assertEqual(record.get("action"), "run-terminal",
                         "the action of the terminal is the same: %s" % record)
        self.assertIs((record.get("detail") or {}).get("metadata_ok"), False,
                      "the certification of the terminal really changed: %s" % record)

    def assert_the_publication_is_refused(self, payload, seen, reason, expect=None):
        """The facts of a publication that the terminal of the run refused.

        The terminal and the receipt of the run stay, no admission event
        is written, the authority is not executable and the owner waited
        for the returned child exactly once.  The event that the slot
        anchors is still committed exactly once and it still carries the
        identity that the case observed before its mutation: the same
        event id, the same sequence and the same run, and the slot of the
        state anchors that very event.
        """
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                              "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], reason,
                         "the publication is refused: %s" % payload["publish_error"])
        self.assertNotEqual(payload.get("admission"), "READY",
                            "the authority is not executable: %s" % payload)
        for key in ("event_id", "sequence", "run_id"):
            self.assertIn(key, seen,
                          "the case observed the identity of the terminal: %s" % seen)
        event_id = seen["event_id"]
        sequence = seen["sequence"]
        run_id = seen["run_id"]
        self.assertTrue(event_id,
                        "the observed event id of the terminal is not empty: %s" % seen)
        records = run_delivery.read_journal(self.authority)
        anchored = [record for record in records
                    if record.get("event_id") == event_id]
        self.assertEqual(len(anchored), 1,
                         "the anchored event is still committed exactly once: %s" % records)
        record = anchored[0]
        self.assertEqual(record.get("sequence"), sequence,
                         "the sequence of the anchored event is the observed one: %s" % record)
        self.assertEqual((record.get("detail") or {}).get("run_id"), run_id,
                         "the run of the anchored event is the observed one: %s" % record)
        state = json.loads((self.authority / run_delivery.STATE_FILENAME).read_text())
        anchor = (state.get("slot") or {}).get("terminal") or {}
        self.assertEqual(anchor.get("event_id"), event_id,
                         "the slot anchors the observed event: %s" % anchor)
        self.assertEqual(anchor.get("sequence"), sequence,
                         "the slot anchors the observed sequence: %s" % anchor)
        self.assertEqual((state.get("slot") or {}).get("run_id"), run_id,
                         "the slot holds the observed run: %s" % state)
        actions = [item.get("action") for item in records]
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        if expect is not None:
            # The case proves its own variant of the promise on the record
            # that the publication was bound to.
            expect(record)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)
        receipt = Path(payload["receipt_path"]) if payload.get("receipt_path") else None
        self.assertIsNotNone(receipt, "the receipt of the run stays: %s" % payload)
        self.assertTrue(receipt.is_file(), "the receipt of the run stays: %s" % receipt)

    def test_a_publication_bound_to_a_terminal_of_another_action_is_refused(self):
        """A publication is bound to the terminal of a run that had a child.

        The premise is a run whose terminal is really committed and whose
        barrier is released.  Only the action of the committed terminal
        changes into the action of a run that never had a child: the event
        id, the sequence, the run and the detail stay as they were.  The
        publication is refused, no admission event is written, the terminal
        and the receipt of the run stay and the owner waits exactly once.
        """
        seen, observing = self.observe_the_terminal_after_its_release(
            self.break_the_committed_terminal_record(
                lambda record: record.__setitem__("action", "run-no-child")))
        with mock.patch.object(run_delivery, "commit_observation", observing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["event_id"],
                        "the terminal of the run was really committed: %s" % seen)
        self.assert_the_publication_is_refused(
            payload, seen, "TERMINAL_NOT_QUALIFIED",
            self.assert_the_terminal_changed_its_action)
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("not a run terminal" in problem for problem in problems),
                        "the action of the terminal is named: %s" % problems)

    def test_a_publication_bound_to_a_terminal_that_does_not_qualify_is_refused(self):
        """A publication is bound to a terminal that really qualified.

        The premise is the same as for the action: only the certification
        of the committed terminal changes into a false claim while the
        slot still says that its metadata is certified.  The publication is
        refused, no admission event is written, the terminal and the
        receipt of the run stay and the owner waits exactly once.
        """
        seen, observing = self.observe_the_terminal_after_its_release(
            self.break_the_detail_of_the_committed_terminal(
                lambda detail: detail.__setitem__("metadata_ok", False)))
        with mock.patch.object(run_delivery, "commit_observation", observing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["event_id"],
                        "the terminal of the run was really committed: %s" % seen)
        self.assert_the_publication_is_refused(
            payload, seen, "TERMINAL_NOT_QUALIFIED",
            self.assert_the_terminal_lost_its_certification)
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("does not certify its metadata" in problem for problem in problems),
                        "the certification of the terminal is named: %s" % problems)

    def test_a_terminal_that_commits_another_path_for_the_sidecar_is_not_published(self):
        """The committed terminal names the very path that the run derived.

        The premise is a run whose terminal is really committed and whose
        barrier is released.  Only the path of the sidecar of the committed
        terminal changes into the path of another file: the digest of that
        file is not the digest of the sidecar and the promise of the
        terminal is refused before the publication writes anything.
        """
        seen, observing = self.observe_the_terminal_after_its_release(
            self.break_the_detail_of_the_committed_terminal(
                lambda detail: detail.__setitem__("sidecar", "/tmp/proc0-another-sidecar.json")))
        with mock.patch.object(run_delivery, "commit_observation", observing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["event_id"],
                        "the terminal of the run was really committed: %s" % seen)
        self.assert_the_publication_is_refused(
            payload, seen, "PROMISED_ARTEFACT_CHANGED",
            self.assert_the_terminal_kept_its_identity)
        artefacts = ((payload["publish_error"].get("detail") or {}).get("artefacts") or [])
        self.assertTrue(any("the sidecar was committed with another path" in problem
                            for problem in artefacts),
                        "the other path is named: %s" % artefacts)

    def test_a_terminal_that_commits_another_piece_is_not_published(self):
        """The committed terminal promises exactly the six original pieces.

        The premise is a run whose terminal is really committed and whose
        barrier is released.  Only the map of the original pieces of the
        committed terminal gains another key: the six pieces are the frozen
        set and the promise of the terminal is refused.
        """
        seen, observing = self.observe_the_terminal_after_its_release(
            self.break_the_detail_of_the_committed_terminal(
                lambda detail: detail["capture_digests"].__setitem__(".extra.json", "d" * 64)))
        with mock.patch.object(run_delivery, "commit_observation", observing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["event_id"],
                        "the terminal of the run was really committed: %s" % seen)
        self.assert_the_publication_is_refused(
            payload, seen, "PROMISED_ARTEFACT_CHANGED",
            self.assert_the_terminal_kept_its_identity)
        artefacts = ((payload["publish_error"].get("detail") or {}).get("artefacts") or [])
        self.assertTrue(any("are not exactly the six pieces" in problem
                            for problem in artefacts),
                        "the extra piece is named: %s" % artefacts)

    def test_a_terminal_that_commits_another_path_after_the_first_check_is_not_published(self):
        """The path of the promise is proved on the prefix that is appended to.

        The premise is a run whose terminal is really committed and whose
        promise really holds.  The path of the sidecar of the committed
        terminal changes in the window between the first promise check and
        the commit of the publication: the commit reads the prefix again
        and refuses the terminal that no longer promises that path.
        """
        real_read = run_delivery.read_json_and_digest_constrained
        seen = {"changed": False, "event_id": None, "sequence": None, "run_id": None}

        def changing_the_path_when_the_receipt_is_read(path, base=None, pin=False):
            result = real_read(path, base=base, pin=pin)
            if not seen["changed"]:
                # The terminal of this run is really committed before the
                # receipt is read: its identity is read from the journal
                # that is really committed, before the mutation changes it.
                before = self.read_the_journal()
                seen.update(self.capture_the_identity_of_the_committed_terminal(
                    run_id="run-a"))
                seen["changed"] = True
                self.break_the_detail_of_the_committed_terminal(
                    lambda detail: detail.__setitem__("sidecar", "/tmp/proc0-another-sidecar.json"))()
                self.assert_the_promise_of_the_terminal_really_changed(
                    before, self.read_the_journal(), "sidecar",
                    "/tmp/proc0-another-sidecar.json")
            return result

        with mock.patch.object(run_delivery, "read_json_and_digest_constrained",
                               changing_the_path_when_the_receipt_is_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["changed"], "the path changed in the window of the receipt")
        self.assert_the_publication_is_refused(
            payload, seen, "PROMISED_ARTEFACT_CHANGED",
            self.assert_the_terminal_kept_its_identity)
        artefacts = ((payload["publish_error"].get("detail") or {}).get("artefacts") or [])
        self.assertTrue(any("the sidecar was committed with another path" in problem
                            for problem in artefacts),
                        "the other path is named: %s" % artefacts)

    # ------------------------------------------------------------------
    # P048-01: the current slot of the authority
    # ------------------------------------------------------------------

    def read_the_journal(self):
        """The records of the journal of this authority."""
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        return [json.loads(line) for line in
                journal.read_text().splitlines() if line.strip()]

    def assert_the_journal_only_changed_the_terminal(self, before, after):
        """The journal changed in one record and that record is the terminal.

        The identity of the history is proved here: the same events in the
        same order with the same sequences and the same runs, and exactly
        one record that differs.
        """
        self.assertEqual(len(before), len(after),
                         "no record was added or removed: %s / %s" % (before, after))
        changed = []
        for old, new in zip(before, after):
            self.assertEqual(old.get("event_id"), new.get("event_id"),
                             "the event id of a record is the same: %s / %s" % (old, new))
            self.assertEqual(old.get("sequence"), new.get("sequence"),
                             "the sequence of a record is the same: %s / %s" % (old, new))
            self.assertEqual((old.get("detail") or {}).get("run_id"),
                             (new.get("detail") or {}).get("run_id"),
                             "the run of a record is the same: %s / %s" % (old, new))
            if old != new:
                changed.append(new)
        self.assertEqual(len(changed), 1,
                         "exactly one record changed: %s" % changed)
        self.assertIn(changed[0].get("action"), ("run-terminal", "run-no-child"),
                      "the record that changed is the terminal of the run: %s" % changed)
        return changed[0]

    def the_committed_record_of_the_event(self, event_id):
        """The record of one event in the really committed journal.

        The journal is read as it is on the disk and the event is looked up
        in it: the record that holds that event id is the one that the
        really committed history holds, and it is found exactly once.
        """
        records = self.read_the_journal()
        matched = [record for record in records
                   if record.get("event_id") == event_id]
        self.assertEqual(len(matched), 1,
                         "the journal holds that event exactly once: %s" % records)
        return matched[0]

    def capture_the_identity_of_the_committed_terminal(self, run_id="run-a", event_id=None,
                                                       actions=("run-terminal",)):
        """The identity of the terminal of this run in the really committed journal.

        The journal is read as it is on the disk and the terminal of this
        run is the one record that is really committed for that run: the
        event id, the sequence and the run of that record are the identity
        that the case observes.  Nothing is taken from the state, so an
        event that was replaced can never be hidden by a state that was
        written after it.  When the case already observed the event id of
        the terminal, that event id has to be the one of that record.

        The actions are the kinds of event that may be the terminal of a
        run: a run that never had a child has a terminal of its own shape
        and the seam observes that one when it is really committed.
        """
        records = self.read_the_journal()
        terminals = [record for record in records
                     if record.get("action") in actions
                     and (record.get("detail") or {}).get("run_id") == run_id]
        self.assertEqual(len(terminals), 1,
                         "the journal holds exactly one terminal of this run: %s" % records)
        record = terminals[0]
        committed = record.get("event_id")
        self.assertIsInstance(committed, str,
                              "the event id of the terminal is a string: %s" % record)
        self.assertTrue(committed,
                        "the event id of the terminal is not empty: %s" % record)
        sequence = record.get("sequence")
        self.assertIsInstance(sequence, int,
                              "the sequence of the terminal is an integer: %s" % record)
        self.assertNotIsInstance(sequence, bool,
                                 "the sequence of the terminal is not a boolean: %s" % record)
        self.assertGreaterEqual(sequence, 1,
                                "the sequence of the terminal is positive: %s" % record)
        run = (record.get("detail") or {}).get("run_id")
        self.assertEqual(run, run_id,
                         "the run of the terminal is the run of this case: %s" % record)
        if event_id is not None:
            self.assertEqual(committed, event_id,
                             "the terminal of this run is the event that was "
                             "observed: %s" % record)
        return {"event_id": committed, "sequence": sequence, "run_id": run}

    def assert_the_promise_of_the_terminal_really_changed(self, before, after, field, value):
        """The terminal of the run changed the promised path and nothing else.

        The identity of the history is proved: exactly the terminal record
        changed and the event id, the sequence and the run of that record
        are the ones that they were.  The field that the case planned is
        really the field that changed.
        """
        record = self.assert_the_journal_only_changed_the_terminal(before, after)
        detail = record.get("detail") or {}
        if value is None:
            self.assertNotIn(field, detail,
                             "the promised path is really gone: %s" % record)
        else:
            self.assertEqual(detail.get(field), value,
                             "the promised path really changed: %s" % record)
        return record

    def a_run_whose_receipt_failed_and_whose_terminal_changed(self, action):
        """A run that qualified, whose receipt failed and whose terminal changed.

        The premise is a run whose terminal is really committed and whose
        barrier is released: the receipt of the run cannot be written, so
        the slot stays CLEAN and PENDING and nothing is admitted.  Only the
        committed terminal changes, and the authority contradicts itself.

        The action is the **journal action** of the helper that breaks the
        promise: the record mutator and the detail mutator are two
        different protocols and they are never mixed here.  The mutation is
        proved before the error is raised: exactly the terminal record
        changed and the identity of the history is untouched.
        """
        seen = {"refused": False, "terminal": None}

        def failing_the_receipt_and_changing_the_terminal(*args, **kwargs):
            before = self.read_the_journal()
            action()
            after = self.read_the_journal()
            seen["terminal"] = self.assert_the_journal_only_changed_the_terminal(
                before, after)
            seen["refused"] = True
            raise OSError(5, "the receipt could not be written")

        with mock.patch.object(run_delivery, "_write_receipt",
                               failing_the_receipt_and_changing_the_terminal):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        self.assertTrue(seen["refused"], "the receipt really failed")
        receipt_error = payload.get("receipt_error") or {}
        self.assertEqual(receipt_error.get("reason"), "OSError",
                         "the receipt failed with the injected error: %s" % receipt_error)
        self.assertIn("Errno 5", str(receipt_error.get("detail")),
                      "the errno of the injected error is kept: %s" % receipt_error)
        self.assertIsNone(payload.get("receipt_path"), "no receipt was written: %s" % payload)
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        state = json.loads((self.authority / run_delivery.STATE_FILENAME).read_text())
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "PENDING",
                         "the publication of the slot stays open: %s" % state)
        self.assertIsNone(state.get("write_lease"), "no lease is taken: %s" % state)
        return payload, state, seen["terminal"]

    def assert_the_authority_refuses_its_published_slot(self, expected):
        """The read only status and the write entries refuse that authority.

        The contradiction of the authority is proved on the committed
        history: the status reports it with the diagnostic of the rule that
        refused it, a write entry refuses it, and neither of them writes
        an event, a lease or a child.
        """
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "UNKNOWN",
                         "the authority is not proven: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any(expected in problem for problem in problems),
                        "the refusal of the authority is named: %s" % problems)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "RECEIPT_PENDING",
                         "the open publication blocks the entry: %s" % refused)
        after = json.loads((self.authority / run_delivery.STATE_FILENAME).read_text())
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("begin-write", actions, "no event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def test_a_published_slot_anchored_to_another_action_is_refused_by_the_authority(self):
        """A slot that is published is bound to the terminal that qualified.

        The premise is a run whose terminal is really committed and whose
        receipt could not be written: the slot stays CLEAN and PENDING and
        nothing is admitted.  Only the action of the committed terminal
        changes into the action of a run that never had a child: the
        authority contradicts itself, the read only status and the write
        entries refuse it, and no event, no lease and no child are added.
        """
        _payload, _state, terminal = self.a_run_whose_receipt_failed_and_whose_terminal_changed(
            self.break_the_committed_terminal_record(
                lambda record: record.__setitem__("action", "run-no-child")))
        self.assertEqual(terminal.get("action"), "run-no-child",
                         "the action of the terminal really changed: %s" % terminal)
        self.assert_the_authority_refuses_its_published_slot(
            "the published slot is bound to an event that is not a run terminal")

    def test_a_published_slot_anchored_to_a_terminal_that_does_not_qualify_is_refused(self):
        """A slot that is published is bound to a terminal that qualified.

        The premise is the same as for the action: only the certification
        of the committed terminal changes into a false claim while the slot
        still says that its metadata is certified.  The authority refuses
        itself and nothing is added to it.
        """
        _payload, _state, terminal = self.a_run_whose_receipt_failed_and_whose_terminal_changed(
            self.break_the_detail_of_the_committed_terminal(
                lambda detail: detail.__setitem__("metadata_ok", False)))
        self.assertEqual(terminal.get("action"), "run-terminal",
                         "the action of the terminal is the same: %s" % terminal)
        self.assertIs((terminal.get("detail") or {}).get("metadata_ok"), False,
                      "the certification of the terminal really changed: %s" % terminal)
        self.assert_the_authority_refuses_its_published_slot(
            "the terminal that the published slot binds does not certify its metadata")

    def test_a_committed_slot_anchored_to_another_action_is_refused_by_the_authority(self):
        """A committed slot is bound to the terminal that qualified.

        The premise is a run that really published itself.  Only the action
        of its committed terminal changes into the action of a run that
        never had a child: the authority contradicts itself, the status
        reports it and the write entry refuses it at the anchor of the
        committed slot, and no event, no lease and no child are added.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        state = json.loads((self.authority / run_delivery.STATE_FILENAME).read_text())
        self.assertEqual((state.get("slot") or {}).get("publication"), "COMMITTED",
                         "the publication of the slot is committed: %s" % state)
        self.break_the_committed_terminal_record(
            lambda record: record.__setitem__("action", "run-no-child"))()
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "UNKNOWN",
                         "the authority is not proven: %s" % status)
        problems = status.get("history_problems") or []
        # The history is proved before the slot is read: the admission event
        # of that chain binds a terminal that is not a run terminal any more,
        # and that is the first refusal of this authority.
        self.assertTrue(any("the admission event does not bind a committed run terminal"
                            in problem for problem in problems),
                        "the broken history is named: %s" % problems)
        self.assertTrue(any("the published slot is bound to an event that is not a run terminal"
                            in problem for problem in problems),
                        "the anchor of the published slot is named: %s" % problems)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "JOURNAL_HISTORY_UNRESOLVED",
                         "the broken history refuses the entry: %s" % refused)
        after = json.loads((self.authority / run_delivery.STATE_FILENAME).read_text())
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("begin-write", actions, "no event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    # ------------------------------------------------------------------
    # P048-03: the paths of the artefacts, in both windows
    # ------------------------------------------------------------------

    def publish_with_a_committed_path_of_an_artefact(self, field, value, window):
        """A terminal that commits another path for an artefact is refused.

        The window says where the promise is broken: in the first gate
        after the real release of the terminal, or in the window between
        that gate and the actual append of the publication.
        """
        def mutate_detail(detail):
            if value is None:
                detail.pop(field, None)
            else:
                detail[field] = value

        if window == "the first gate":
            seen, observing = self.observe_the_terminal_after_its_release(
                self.break_the_detail_of_the_committed_terminal(mutate_detail))
            with mock.patch.object(run_delivery, "commit_observation", observing):
                code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
            self.assertTrue(seen["event_id"],
                            "the terminal of the run was really committed: %s" % seen)
        else:
            real_read = run_delivery.read_json_and_digest_constrained
            seen = {"changed": False, "event_id": None, "sequence": None, "run_id": None}

            def changing_the_path_when_the_receipt_is_read(path, base=None, pin=False):
                result = real_read(path, base=base, pin=pin)
                if not seen["changed"]:
                    # The terminal of this run is really committed before
                    # the receipt is read: its identity is read from the
                    # journal that is really committed, before the
                    # mutation changes it.
                    before = self.read_the_journal()
                    seen.update(self.capture_the_identity_of_the_committed_terminal(
                        run_id="run-a"))
                    seen["changed"] = True
                    self.break_the_detail_of_the_committed_terminal(mutate_detail)()
                    self.assert_the_promise_of_the_terminal_really_changed(
                        before, self.read_the_journal(), field, value)
                return result

            with mock.patch.object(run_delivery, "read_json_and_digest_constrained",
                                   changing_the_path_when_the_receipt_is_read):
                code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
            self.assertTrue(seen["changed"], "the promise changed in the window of the receipt")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        if value is None:
            # The field itself is gone: the committed history does not hold
            # the shape of a terminal any more, so the strict history
            # refuses it before the promise of that terminal is read.
            self.assert_the_publication_is_refused(
                payload, seen, "JOURNAL_HISTORY_UNRESOLVED",
                self.assert_the_terminal_kept_its_identity)
            return ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assert_the_publication_is_refused(
            payload, seen, "PROMISED_ARTEFACT_CHANGED",
            self.assert_the_terminal_kept_its_identity)
        artefacts = ((payload["publish_error"].get("detail") or {}).get("artefacts") or [])
        return artefacts

    def test_a_terminal_without_the_path_of_the_sidecar_is_not_published(self):
        """The committed terminal names the path of the sidecar.

        The premise is a run whose terminal is really committed.  Only the
        path of the sidecar is removed from the committed detail: the
        committed history does not hold the shape of a terminal any more,
        so the strict history refuses it before the promise of that
        terminal is read.
        """
        refusals = self.publish_with_a_committed_path_of_an_artefact(
            "sidecar", None, "the first gate")
        self.assertTrue(any("the sidecar of a terminal event is missing" in problem
                            for problem in refusals),
                        "the missing path is named: %s" % refusals)

    def test_a_terminal_without_the_path_of_the_sidecar_is_not_published_after_the_first_check(self):
        """The path of the sidecar is proved on the prefix that is appended to.

        The premise is a run whose terminal is really committed and whose
        promise really holds.  The path of the sidecar of the committed
        terminal is removed in the window between the first promise check
        and the commit of the publication: the commit reads the prefix
        again and refuses the history that no longer holds that path.
        """
        refusals = self.publish_with_a_committed_path_of_an_artefact(
            "sidecar", None, "the actual append")
        self.assertTrue(any("the sidecar of a terminal event is missing" in problem
                            for problem in refusals),
                        "the missing path is named: %s" % refusals)

    def test_a_terminal_that_commits_another_path_for_the_credential_is_not_published(self):
        """The committed terminal names the path of the credential.

        The premise is a run whose terminal is really committed.  Only the
        path of the credential of the committed terminal changes into the
        path of another file: the promise of that path is refused in the
        first gate after the real release of the terminal.
        """
        artefacts = self.publish_with_a_committed_path_of_an_artefact(
            "credential", "/tmp/proc0-another-credential.json", "the first gate")
        self.assertTrue(any("the credential was committed with another path" in problem
                            for problem in artefacts),
                        "the other path is named: %s" % artefacts)

    def test_a_terminal_that_commits_another_path_for_the_credential_is_not_published_after_the_first_check(self):
        """The path of the credential is proved on the prefix that is appended to.

        The premise is a run whose terminal is really committed and whose
        promise really holds.  The path of the credential of the committed
        terminal changes in the window between the first promise check and
        the commit of the publication: the commit refuses it.
        """
        artefacts = self.publish_with_a_committed_path_of_an_artefact(
            "credential", "/tmp/proc0-another-credential.json", "the actual append")
        self.assertTrue(any("the credential was committed with another path" in problem
                            for problem in artefacts),
                        "the other path is named: %s" % artefacts)

    def test_a_terminal_without_the_path_of_the_credential_is_not_published(self):
        """The committed terminal names the path of the credential.

        The premise is a run whose terminal is really committed.  Only the
        path of the credential is removed from the committed detail: the
        committed history does not hold the shape of a terminal any more,
        so the strict history refuses it before the promise of that
        terminal is read.
        """
        refusals = self.publish_with_a_committed_path_of_an_artefact(
            "credential", None, "the first gate")
        self.assertTrue(any("the credential of a terminal event is missing" in problem
                            for problem in refusals),
                        "the missing path is named: %s" % refusals)

    def test_a_terminal_without_the_path_of_the_credential_is_not_published_after_the_first_check(self):
        """The path of the credential is proved on the prefix that is appended to.

        The premise is a run whose terminal is really committed and whose
        promise really holds.  The path of the credential of the committed
        terminal is removed in the window between the first promise check
        and the commit of the publication: the commit refuses the history
        that no longer holds that path.
        """
        refusals = self.publish_with_a_committed_path_of_an_artefact(
            "credential", None, "the actual append")
        self.assertTrue(any("the credential of a terminal event is missing" in problem
                            for problem in refusals),
                        "the missing path is named: %s" % refusals)

    # ------------------------------------------------------------------
    # P052-01: the exits of the terminal are the facts that the run observed
    # ------------------------------------------------------------------

    def change_the_exit_of_the_committed_terminal(self, field, value):
        """Change one exit of the committed terminal in the journal.

        The mutation is proved: exactly the terminal of this run changed,
        its identity is untouched and the field that changed is the one
        that the case planned.
        """
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        changed = []
        for record in records:
            if record.get("action") == "run-terminal":
                detail = dict(record.get("detail") or {})
                detail[field] = value
                record["detail"] = detail
                changed.append(record)
        self.assertEqual(len(changed), 1,
                         "the journal holds exactly one terminal of this run")
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))
        return changed[0]

    def assert_the_exit_of_the_terminal_is_the_observed_one(self, record, field):
        """The terminal of the run kept its identity and carries another exit.

        The mutation is proved: the exit that the case planned really
        changed, the other exit is the one that the run observed and the
        identity of the terminal is the one that was committed.
        """
        self.assertEqual(record.get("action"), "run-terminal",
                         "the terminal is still the terminal of that run: %s" % record)
        detail = record.get("detail") or {}
        self.assertEqual(detail.get(field), 1,
                         "the exit that the case planned really changed: %s" % record)
        other = "inner_exit" if field == "outer" else "outer"
        self.assertEqual(detail.get(other), 0,
                         "the other exit is the one that the run observed: %s" % record)
        self.assertEqual(detail.get("run_id"), "run-a",
                         "the run of the terminal is the same: %s" % record)
        self.assertTrue(record.get("event_id"),
                        "the terminal keeps its identity: %s" % record)

    def assert_the_publication_refused_the_other_exit(self, payload, field, boundary):
        """The publication refused the terminal that carries another exit.

        The producer reads the wait of the child and withdraws the
        certification of the metadata when that wait does not carry the
        exit of the run: a **certified** terminal that carries another
        wait is a fact that the producer never produced, so the shape of
        the record refuses it and the refusal belongs to the history.

        The two boundaries are two different facts and they are not mixed:
        the first read of the publication judges the terminal of the run
        itself, while the actual append reads the committed prefix again.
        Since the shape of the record is proved on that prefix, both
        boundaries are refused by the same layer now, and **which**
        boundary refused it is proved by the place where the case applied
        the mutation and not by the reason of the refusal.
        """
        self.assertFalse(payload["admitted"], "the run is not published: %s" % payload)
        reason = "JOURNAL_HISTORY_UNRESOLVED"
        named = "the wait of a terminal event does not carry the exit that it implies"
        self.assertEqual(payload["publish_error"]["reason"], reason,
                         "the history does not hold a certified terminal that "
                         "contradicts itself (%s): %s" % (boundary, payload["publish_error"]))
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any(named in problem for problem in problems),
                        "the wait of the terminal is named: %s" % problems)

    def test_a_terminal_that_carries_another_wait_is_not_published(self):
        """The wait of a terminal is the wait that the owner of that run observed.

        The premise is a run whose terminal is really committed, whose
        barrier is released and whose receipt is really written.  Only the
        wait of the committed terminal changes, from the observed zero to
        another strict integer, after that receipt and before the actual
        append of the publication: the publication binds the facts that the
        owner observed, so it refuses that terminal, writes no admission
        event, and the receipt and the identity of the terminal stay as
        they were.
        """
        seen = {"changed": None}
        real_commit = run_delivery.commit_event

        def changing_the_wait_before_the_append(authority, new_state, action,
                                                 detail=None, proof=None,
                                                 terminal_anchor=None,
                                                 expected_promises=None):
            if action == "run-admitted":
                # The mutation is between the receipt that was really
                # written and the strict prefix that the append really
                # reads: the commit itself refuses that terminal.
                seen["changed"] = self.change_the_exit_of_the_committed_terminal("outer", 1)
            return real_commit(authority, new_state, action, detail, proof,
                               terminal_anchor, expected_promises)

        with mock.patch.object(run_delivery, "commit_event",
                               changing_the_wait_before_the_append):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assert_the_publication_refused_the_other_exit(payload, "wait", "the actual append")
        changed = seen["changed"]
        self.assertIsNotNone(changed, "the terminal was really changed: %s" % seen)
        self.assert_the_exit_of_the_terminal_is_the_observed_one(changed, "outer")
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("recorder_wait_returncode"), 0,
                         "the slot still holds the wait that the run observed: %s" % state)
        self.assertEqual(slot.get("inner_exit"), 0,
                         "the slot still holds the exit that the run observed: %s" % state)
        self.assertEqual((slot.get("terminal") or {}).get("event_id"), changed.get("event_id"),
                         "the slot still anchors that terminal: %s" % state)
        self.assertNotEqual(state.get("admission"), "READY",
                            "the authority is not ready: %s" % state)
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        self.assertTrue(receipt.exists(), "the receipt of the run stays: %s" % payload)
        receipt_document = json.loads(receipt.read_text())
        self.assertEqual(receipt_document["recorder_wait_returncode"], 0,
                         "the receipt holds the wait that the run observed: %s"
                         % receipt_document)
        self.assertEqual(receipt_document["event_id"], changed.get("event_id"),
                         "the receipt binds the terminal that was committed: %s"
                         % receipt_document)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def test_a_terminal_that_carries_another_exit_is_not_published(self):
        """The exit of a terminal is the exit that the owner of that run observed.

        The premise is the same as for the wait: the terminal is really
        committed, its barrier is released and its receipt is really
        written.  Only the exit of the committed terminal changes, from
        the observed zero to another strict integer, before the actual
        append of the publication: the publication refuses that terminal
        and writes no admission event.
        """
        seen = {"changed": None}
        real_commit = run_delivery.commit_event

        def changing_the_exit_before_the_append(authority, new_state, action,
                                                 detail=None, proof=None,
                                                 terminal_anchor=None,
                                                 expected_promises=None):
            if action == "run-admitted":
                seen["changed"] = self.change_the_exit_of_the_committed_terminal("inner_exit", 1)
            return real_commit(authority, new_state, action, detail, proof,
                               terminal_anchor, expected_promises)

        with mock.patch.object(run_delivery, "commit_event",
                               changing_the_exit_before_the_append):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assert_the_publication_refused_the_other_exit(payload, "exit", "the actual append")
        changed = seen["changed"]
        self.assertIsNotNone(changed, "the terminal was really changed: %s" % seen)
        self.assert_the_exit_of_the_terminal_is_the_observed_one(changed, "inner_exit")
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("inner_exit"), 0,
                         "the slot still holds the exit that the run observed: %s" % state)
        self.assertNotEqual(state.get("admission"), "READY",
                            "the authority is not ready: %s" % state)
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        self.assertTrue(receipt.exists(), "the receipt of the run stays: %s" % payload)
        receipt_document = json.loads(receipt.read_text())
        self.assertEqual(receipt_document["inner_exit"], 0,
                         "the receipt holds the exit that the run observed: %s"
                         % receipt_document)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def test_a_terminal_that_carries_another_wait_is_not_published_before_the_first_read(self):
        """The first read of the publication binds the exits of the terminal too.

        The premise is the same as for the append: the terminal is really
        committed, its barrier is released and its receipt is really
        written.  Only the wait of the committed terminal changes, before
        the first strict read of the history that the publication makes:
        the first read refuses that terminal and no admission event is
        written.
        """
        seen = {"changed": None}
        real_record = run_delivery.committed_terminal_record

        def changing_the_wait_before_the_first_read(authority, head, event_id, run_id=None,
                                                    state=None):
            seen["changed"] = self.change_the_exit_of_the_committed_terminal("outer", 1)
            return real_record(authority, head, event_id, run_id, state)

        with mock.patch.object(run_delivery, "committed_terminal_record",
                               changing_the_wait_before_the_first_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assert_the_publication_refused_the_other_exit(payload, "wait", "the first read")
        changed = seen["changed"]
        self.assertIsNotNone(changed, "the terminal was really changed: %s" % seen)
        self.assert_the_exit_of_the_terminal_is_the_observed_one(changed, "outer")
        state = self.state()
        self.assertNotEqual(state.get("admission"), "READY",
                            "the authority is not ready: %s" % state)
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        self.assertTrue(receipt.exists(), "the receipt of the run stays: %s" % payload)
        receipt_document = json.loads(receipt.read_text())
        self.assertEqual(receipt_document["recorder_wait_returncode"], 0,
                         "the receipt holds the wait that the run observed: %s"
                         % receipt_document)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def test_a_committed_slot_whose_terminal_carries_another_wait_is_refused(self):
        """A committed slot is bound to the terminal that really qualified.

        The premise is a run that really published itself.  Only the wait
        of its committed terminal changes, from the observed zero to
        another strict integer: the slot still holds the wait that the
        owner observed, so the authority contradicts itself.  The status
        reports it and the write entry refuses it, and no event, no lease
        and no child are added.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("publication"), "COMMITTED",
                         "the publication of the slot is committed: %s" % state)
        changed = self.change_the_exit_of_the_committed_terminal("outer", 1)
        self.assert_the_exit_of_the_terminal_is_the_observed_one(changed, "outer")
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "UNKNOWN",
                         "the authority is not proven: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("the wait of a terminal event does not carry the exit "
                            "that it implies" in problem for problem in problems),
                        "the wait of the terminal is named: %s" % problems)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "JOURNAL_HISTORY_UNRESOLVED",
                         "the broken history refuses the entry: %s" % refused)
        after = self.state()
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("begin-write", actions, "no event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def test_a_specified_failure_that_really_qualified_is_published(self):
        """A run that was expected to fail and really failed is published.

        The observed exit of that run is not zero: the publication binds
        the facts that the owner of the run observed, and a terminal that
        carries them is published like any other.  This is the positive
        control of the exit facts: a success is never a zero exit.
        """
        self.fake.inner_exit = 1
        self.fake.log_text = "TOOL_HELPER_EXPECTED_FAILURE" + chr(10)
        code, payload = self.cli("run", "--command-id", "direct-fail", "--run-id", "run-b")
        self.assertEqual(code, 0, "the specified failure is published: %s" % payload)
        self.assertTrue(payload["admitted"], "the run is published: %s" % payload)
        self.assertEqual(payload["inner_exit"], 1,
                         "the observed exit is the one that was expected: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "COMMITTED",
                         "the publication of the slot is committed: %s" % state)
        self.assertEqual(slot.get("inner_exit"), 1,
                         "the slot holds the exit that the run observed: %s" % state)
        self.assertEqual(slot.get("recorder_wait_returncode"), 1,
                         "the slot holds the wait that the run observed: %s" % state)
        terminal = [record for record in run_delivery.read_journal(self.authority)
                    if record.get("action") == "run-terminal"]
        self.assertEqual(len(terminal), 1, "the chain has one terminal: %s" % terminal)
        detail = terminal[0].get("detail") or {}
        self.assertEqual(detail.get("inner_exit"), 1,
                         "the terminal holds the exit that the run observed: %s" % detail)
        self.assertEqual(detail.get("outer"), 1,
                         "the terminal holds the wait that the run observed: %s" % detail)

    def test_a_publication_whose_admission_binds_no_terminal_is_refused_by_the_authority(self):
        """A committed slot is proved by the admission event that published it.

        The premise is a run that really published itself.  Only the nested
        anchor of its admission event changes, into a null: the history
        does not prove that this publication published that terminal, so
        the authority contradicts itself.  The status reports it and the
        write entry refuses it on the prefix that it really reads, and no
        event, no lease and no child are added.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("publication"), "COMMITTED",
                         "the publication of the slot is committed: %s" % state)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        changed = [record for record in records if record.get("action") == "run-admitted"]
        self.assertEqual(len(changed), 1, "the chain has one admission event: %s" % records)
        detail = dict(changed[0].get("detail") or {})
        detail["terminal_anchor"] = None
        changed[0]["detail"] = detail
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "UNKNOWN",
                         "the authority is not proven: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("the terminal anchor of an admission event is not an object"
                            in problem for problem in problems),
                        "the broken anchor is named: %s" % problems)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "JOURNAL_HISTORY_UNRESOLVED",
                         "the broken history refuses the entry: %s" % refused)
        after = self.state()
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("begin-write", actions, "no event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def the_journal_baseline(self, label):
        """The real journal and the state facts that a refused entry must not change.

        The baseline is the state of the authority as it is **now**: the
        bytes of the journal, the count of its records, the record itself
        with its sequence and its event id, and the head, the slot and the
        lease of the authority.  A refused entry is measured against those
        facts and never against the facts that a mutation of the fixture
        replaced.
        """
        path = self.authority / run_delivery.JOURNAL_FILENAME
        raw = path.read_bytes()
        records = [json.loads(line) for line in raw.decode("utf-8").splitlines()
                   if line.strip()]
        state = self.state()
        return {
            "label": label,
            "bytes": raw,
            "count": len(records),
            "records": records,
            "identity": [(record.get("sequence"), record.get("event_id"))
                         for record in records],
            "head": state.get("committed_head"),
            "slot": state.get("slot"),
            "lease": state.get("write_lease"),
        }

    def assert_the_refused_entry_wrote_nothing(self, baseline):
        """The refused entry appended nothing and rewrote nothing.

        The comparison is the whole real journal and the whole real state:
        the bytes, the count of the records, the identity and the content
        of every record, and the head, the slot and the lease of the
        authority.  A write of the fixture is part of the baseline and it
        is never counted as a write of the entry under test.
        """
        label = baseline.get("label")
        path = self.authority / run_delivery.JOURNAL_FILENAME
        after = path.read_bytes()
        self.assertEqual(after, baseline["bytes"],
                         "%s: the journal is byte for byte the one of the baseline"
                         % label)
        records = [json.loads(line) for line in after.decode("utf-8").splitlines()
                   if line.strip()]
        self.assertEqual(len(records), baseline["count"],
                         "%s: no record was appended: %s" % (label, records))
        identity = [(record.get("sequence"), record.get("event_id")) for record in records]
        self.assertEqual(identity, baseline["identity"],
                         "%s: the identity of every record is the same: %s"
                         % (label, identity))
        for index, record in enumerate(records):
            self.assertEqual(record, baseline["records"][index],
                             "%s: the record %s was not rewritten: %s"
                             % (label, index, record))
        state = self.state()
        self.assertEqual(state.get("committed_head"), baseline["head"],
                         "%s: the committed head is the same: %s" % (label, state))
        self.assertEqual(state.get("slot"), baseline["slot"],
                         "%s: the slot is the same: %s" % (label, state))
        self.assertEqual(state.get("write_lease"), baseline["lease"],
                         "%s: no lease is taken: %s" % (label, state))

    def test_a_publication_whose_admission_is_another_action_is_refused_by_the_authority(self):
        """A committed slot is proved by the admission event that published it.

        The premise is a run that really published itself.  Only the action
        of its admission event changes, into another action that this
        history already knows: the history does not prove that this
        publication published that terminal any more, so the authority
        contradicts itself.  The status reports it and the write entry
        refuses it, and no event, no lease and no child are added.

        The mutation of the fixture is a write of the fixture: it renames
        the admission event into a begin-write action, so the journal holds
        such an action from the moment of the mutation on.  The refusal of
        the write entry is therefore measured against the journal **after**
        that mutation: the entry under test appended nothing and rewrote
        nothing, and the renamed event of the fixture is still there.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("publication"), "COMMITTED",
                         "the publication of the slot is committed: %s" % state)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        admitted = [record for record in records if record.get("action") == "run-admitted"]
        self.assertEqual(len(admitted), 1, "the chain has one admission event: %s" % records)
        admitted[0]["action"] = "begin-write"
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))
        # The baseline is the journal after the write of the fixture: the
        # renamed event is part of it and it is not a write of the entry
        # under test.
        baseline = self.the_journal_baseline("the mutation of the fixture")
        renamed = [record for record in baseline["records"]
                   if record.get("event_id") == admitted[0].get("event_id")]
        self.assertEqual(len(renamed), 1,
                         "the renamed event is in the baseline: %s" % baseline["records"])
        self.assertEqual(renamed[0].get("action"), "begin-write",
                         "the mutation of the fixture is really there: %s" % renamed)
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "UNKNOWN",
                         "the authority is not proven: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("the published slot has not exactly one committed admission event"
                            in problem for problem in problems),
                        "the missing proof is named: %s" % problems)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                         "the slot of the authority refuses the entry: %s" % refused)
        self.assert_the_refused_entry_wrote_nothing(baseline)
        after = self.state()
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        self.assertEqual(len(self.fake.calls), 1,
                         "no child is started: %s" % self.fake.calls)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)
        # The restored history is the one of the run and it is admissible
        # again: the rename of the fixture is undone with the bytes.
        journal.write_bytes(original)
        code, status = self.cli("status")
        self.assertEqual(status.get("admission"), "READY",
                         "the restored history is ready again: %s" % status)

    def test_a_history_whose_no_child_run_is_not_an_identifier_is_refused(self):
        """The run of a terminal that never had a child is a real run.

        The premise is a run whose child was never started: its terminal
        is really committed and it carries the detail of that other shape.
        Only the run of that terminal changes, into a null and into a
        space: the committed history does not hold the run of that run any
        more, so the authority is refused before any transaction grows on
        it.
        """
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "the recorder could not start")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run that never had a child is refused: %s" % payload)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the refusal names the reason of that run: %s" % payload)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        no_child = [record for record in records if record.get("action") == "run-no-child"]
        self.assertEqual(len(no_child), 1,
                         "the journal holds one terminal without a child: %s" % records)
        try:
            for value in (None, " "):
                detail = dict(no_child[0].get("detail") or {})
                detail["run_id"] = value
                no_child[0]["detail"] = detail
                journal.write_text("".join(
                    json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                    for record in records))
                code, status = self.cli("status")
                self.assertEqual(code, 0, "the status reports the authority: %s" % status)
                self.assertNotEqual(status.get("admission"), "READY",
                                    "the authority is not proven: %s" % status)
                problems = status.get("history_problems") or []
                self.assertTrue(any("the run of a no child terminal is not a valid run"
                                    in problem for problem in problems),
                                "the invalid run is named: %s" % problems)
                code, refused = self.cli("begin-write")
                self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
                self.assertEqual(refused.get("reason"), "JOURNAL_HISTORY_UNRESOLVED",
                                 "the broken history refuses the entry: %s" % refused)
                after = self.state()
                self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
                actions = [record.get("action")
                           for record in run_delivery.read_journal(self.authority)]
                self.assertNotIn("begin-write", actions,
                                 "no event is written: %s" % actions)
                # the next variant starts from the original run of that terminal
                detail["run_id"] = "run-a"
                no_child[0]["detail"] = detail
                journal.write_text("".join(
                    json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                    for record in records))
        finally:
            journal.write_bytes(original)
        code, status = self.cli("status")
        self.assertNotEqual(status.get("admission"), "READY",
                            "the restored history is not a ready authority: %s" % status)

    # ------------------------------------------------------------------
    # P052-01: the exits of the terminal are the facts that the run observed
    # ------------------------------------------------------------------

    def test_a_committed_slot_whose_terminal_carries_another_exit_is_refused(self):
        """A committed slot is bound to the terminal that really qualified.

        The premise is a run that really published itself.  Only the exit
        of its committed terminal changes, from the observed zero to
        another strict integer: the slot still holds the exit that the
        owner observed, so the authority contradicts itself.  The status
        reports it and the write entry refuses it, and no event, no lease
        and no child are added.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("publication"), "COMMITTED",
                         "the publication of the slot is committed: %s" % state)
        changed = self.change_the_exit_of_the_committed_terminal("inner_exit", 1)
        self.assert_the_exit_of_the_terminal_is_the_observed_one(changed, "inner_exit")
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "UNKNOWN",
                         "the authority is not proven: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("the wait of a terminal event does not carry the exit "
                            "that it implies" in problem for problem in problems),
                        "the exit of the terminal is named: %s" % problems)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "JOURNAL_HISTORY_UNRESOLVED",
                         "the broken history refuses the entry: %s" % refused)
        after = self.state()
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("begin-write", actions, "no event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def test_a_pending_slot_whose_terminal_carries_another_exit_is_refused(self):
        """An open publication is bound to the terminal that really qualified.

        The premise is a run whose terminal is really committed and whose
        receipt is really written, but whose publication is refused: the
        slot of that run stays open with the terminal that it anchors.
        Only the exit of that terminal changes, from the observed zero to
        another strict integer: the open slot still holds the exit that
        the owner observed, so the authority contradicts itself.  The
        status reports it, the open publication keeps the write entry out
        and no event, no lease and no child are added.
        """
        seen = {"changed": None}
        real_record = run_delivery.committed_terminal_record

        def changing_the_exit_before_the_first_read(authority, head, event_id, run_id=None,
                                                    state=None):
            seen["changed"] = self.change_the_exit_of_the_committed_terminal("inner_exit", 1)
            return real_record(authority, head, event_id, run_id, state)

        with mock.patch.object(run_delivery, "committed_terminal_record",
                               changing_the_exit_before_the_first_read):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        changed = seen["changed"]
        self.assertIsNotNone(changed, "the terminal was really changed: %s" % seen)
        self.assert_the_exit_of_the_terminal_is_the_observed_one(changed, "inner_exit")
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "PENDING",
                         "the publication of the slot is still open: %s" % state)
        self.assertEqual(slot.get("inner_exit"), 0,
                         "the slot still holds the exit that the run observed: %s" % state)
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "UNKNOWN",
                         "the authority is not proven: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("the wait of a terminal event does not carry the exit "
                            "that it implies" in problem for problem in problems),
                        "the exit of the terminal is named: %s" % problems)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        # The open publication is the barrier that keeps the write entry
        # out: it is refused before the authority is read any further.
        self.assertEqual(refused.get("reason"), "RECEIPT_PENDING",
                         "the open publication refuses the entry: %s" % refused)
        after = self.state()
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("begin-write", actions, "no event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def test_a_publication_whose_receipt_carries_another_exit_is_refused(self):
        """The receipt and the terminal of a run hold the same exits.

        The premise is a run whose terminal is really committed and whose
        barrier is released.  The receipt that is really written carries
        another exit than the terminal that was committed: the receipt is
        the second copy of the facts that the owner of the run observed,
        so the publication refuses that pair, writes no admission event
        and leaves the terminal and the receipt as they are.
        """
        seen = {"changed": False}
        real_write = run_delivery._write_receipt

        def writing_a_receipt_with_another_exit(*args, **kwargs):
            path, _digest = real_write(*args, **kwargs)
            document = json.loads(path.read_text())
            document["inner_exit"] = 7
            raw = run_delivery._encode_json(document)
            path.write_bytes(raw)
            seen["changed"] = True
            return path, run_delivery.sha256_bytes(raw)

        with mock.patch.object(run_delivery, "_write_receipt",
                               writing_a_receipt_with_another_exit):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["changed"], "the receipt of the run really changed: %s" % seen)
        self.assertEqual(payload["publish_error"]["reason"], "TERMINAL_NOT_QUALIFIED",
                         "the terminal does not qualify: %s" % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("the receipt that the publication binds carries another exit "
                            "than the terminal" in problem for problem in problems),
                        "the exit of the receipt is named: %s" % problems)
        actions = [record.get("action") for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    # ------------------------------------------------------------------
    # P052-02: the proof of a publication is read on the prefix that is
    # appended to, and P052-03: the predecessor is a strict head
    # ------------------------------------------------------------------

    def test_an_admission_that_changes_before_the_actual_append_is_refused(self):
        """The proof of a committed publication is read on the prefix that is appended to.

        The premise is a run that really published itself.  Only the
        action of the committed admission event changes, in the window
        between the read of the committed prefix and the actual append of
        the write entry: the append reads the prefix again and the
        authority does not hold the proof of its committed publication
        any more, so the write entry is refused and no event, no lease
        and no child are added.

        The mutation of the fixture is a write of the fixture and it
        happens **inside** the window: the journal holds a begin-write
        action from the moment of the mutation on.  The refusal of the
        append is therefore measured against the journal **after** that
        mutation and never against the one that the mutation replaced:
        the append appended nothing and rewrote nothing, and the renamed
        event of the fixture is still there.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("publication"), "COMMITTED",
                         "the publication of the slot is committed: %s" % state)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        seen = {"changed": False, "baseline": None, "renamed": None}
        real_commit = run_delivery.commit_event

        def changing_the_action_before_the_append(authority, new_state, action,
                                                  detail=None, proof=None,
                                                  terminal_anchor=None,
                                                  expected_promises=None):
            if action == "begin-write":
                # The mutation is between the read of the committed prefix
                # and the append that really writes: the append itself
                # refuses the authority.
                journal = self.authority / run_delivery.JOURNAL_FILENAME
                records = [json.loads(line) for line in
                           journal.read_text().splitlines() if line.strip()]
                changed = [record for record in records
                           if record.get("action") == "run-admitted"]
                self.assertEqual(len(changed), 1,
                                 "the chain holds one admission event: %s" % records)
                changed[0]["action"] = "begin-write"
                journal.write_text("".join(
                    json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                    for record in records))
                seen["changed"] = True
                # The baseline is the journal as it is **after** the
                # mutation of the fixture: the renamed event belongs to
                # it and it is not a write of the entry under test.
                seen["baseline"] = self.the_journal_baseline(
                    "the mutation of the fixture")
                seen["renamed"] = (changed[0].get("event_id"),
                                   changed[0].get("sequence"))
            return real_commit(authority, new_state, action, detail, proof,
                               terminal_anchor, expected_promises)

        with mock.patch.object(run_delivery, "commit_event",
                               changing_the_action_before_the_append):
            code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertTrue(seen["changed"], "the admission event really changed: %s" % seen)
        self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                         "the slot of the authority refuses the entry: %s" % refused)
        problems = ((refused.get("detail") or {}).get("problems") or [])
        self.assertTrue(any("the published slot has not exactly one committed admission event"
                            in problem for problem in problems),
                        "the missing proof is named: %s" % problems)
        self.assert_the_refused_entry_wrote_nothing(seen["baseline"])
        renamed = [record for record in seen["baseline"]["records"]
                   if record.get("event_id") == seen["renamed"][0]]
        self.assertEqual(len(renamed), 1,
                         "the renamed event is in the baseline: %s" % seen["baseline"]["records"])
        self.assertEqual(renamed[0].get("action"), "begin-write",
                         "the mutation of the fixture is still there: %s" % renamed)
        self.assertEqual(renamed[0].get("sequence"), seen["renamed"][1],
                         "the renamed event kept its sequence: %s" % renamed)
        after = self.state()
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        self.assertEqual(len(self.fake.calls), 1,
                         "no child is started: %s" % self.fake.calls)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)
        # The restored history is the one of the run and it is admissible
        # again: the rename of the fixture is undone with the bytes.
        journal.write_bytes(original)
        code, status = self.cli("status")
        self.assertEqual(status.get("admission"), "READY",
                         "the restored history is ready again: %s" % status)

    def test_a_predecessor_of_another_type_is_refused_by_the_authority(self):
        """The predecessor of a record is a strict head before it is compared.

        The premise is a run that really published itself.  Only the
        predecessor of the second record of the committed history
        changes: its sequence becomes the same number of another type, a
        float and a boolean.  The committed history does not hold a
        strict head, so the authority refuses itself: the status reports
        it and the write entry refuses it, and no event, no lease and no
        child are added.  The restored history is ready again.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        second = [record for record in records if record.get("sequence") == 2]
        self.assertEqual(len(second), 1, "the history has a second record: %s" % records)
        predecessor = dict(second[0].get("previous_head") or {})
        self.assertEqual(predecessor.get("sequence"), 1,
                         "the second record follows the first one: %s" % second)
        try:
            for label, value in (("a float sequence", 1.0), ("a boolean sequence", True)):
                with self.subTest(predecessor=label):
                    broken = dict(predecessor)
                    broken["sequence"] = value
                    for record in records:
                        if record.get("sequence") == 2:
                            record["previous_head"] = broken
                    journal.write_text("".join(
                        json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                        for record in records))
                    written = [json.loads(line) for line in
                               journal.read_text().splitlines() if line.strip()]
                    mutated = [record for record in written
                               if record.get("sequence") == 2]
                    self.assertEqual(mutated[0].get("previous_head"), broken,
                                     "the predecessor really changed: %s" % mutated)
                    code, status = self.cli("status")
                    self.assertEqual(code, 0, "the status reports the authority: %s" % status)
                    self.assertEqual(status.get("admission"), "UNKNOWN",
                                     "the authority is not proven: %s" % status)
                    problems = status.get("history_problems") or []
                    self.assertTrue(any("the journal predecessor of the event 2 is not a "
                                        "strict head" in problem for problem in problems),
                                    "the broken predecessor is named: %s" % problems)
                    code, refused = self.cli("begin-write")
                    self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
                    self.assertEqual(refused.get("reason"), "JOURNAL_HISTORY_UNRESOLVED",
                                     "the broken history refuses the entry: %s" % refused)
                    after = self.state()
                    self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
                    actions = [record.get("action")
                               for record in run_delivery.read_journal(self.authority)]
                    self.assertNotIn("begin-write", actions,
                                     "no event is written: %s" % actions)
                    journal.write_bytes(original)
                    code, status = self.cli("status")
                    self.assertEqual(status.get("admission"), "READY",
                                     "the restored history is ready again: %s" % status)
        finally:
            journal.write_bytes(original)

    # ------------------------------------------------------------------
    # P052-01: the slot of an open or committed publication carries the
    # strict exits of its run, and they are proved before they are compared
    # ------------------------------------------------------------------

    def change_the_exit_field_of_the_slot(self, mutate):
        """Change one exit field of the slot of the authority.

        The state is rewritten with the slot that the mutation leaves
        behind: the journal, the receipt and every other fact of the run
        keep their bytes.  The mutation is proved: the field that the
        case planned really changed and the other one did not.
        """
        path = self.authority / run_delivery.STATE_FILENAME
        state = json.loads(path.read_text())
        slot = dict(state.get("slot") or {})
        before = dict(slot)
        mutate(slot)
        state["slot"] = slot
        path.write_text(json.dumps(state, indent=2, sort_keys=True))
        # The type of the value is part of the fact: a boolean zero and a
        # float zero are not the integer zero that the slot held.
        def shape(item):
            return {key: (type(value).__name__, value) for key, value in item.items()}
        before_shape = shape(before)
        after_shape = shape(slot)
        changed = sorted(key for key in set(before_shape) | set(after_shape)
                         if before_shape.get(key) != after_shape.get(key))
        return changed

    def the_broken_exits_of_a_slot(self):
        """The four ways in which a slot stops holding a strict exit.

        Every one of them keeps the value of the terminal in the journal
        and it is a value that Python would compare as equal: a missing
        field is no value at all, a null is no value, a boolean is the
        number zero and a float is the number zero.  Only the strict
        shape of the slot can tell them apart from the exit that the run
        really observed.
        """
        return (("a missing exit", lambda slot, field: slot.pop(field)),
                ("a null exit", lambda slot, field: slot.__setitem__(field, None)),
                ("a boolean exit", lambda slot, field: slot.__setitem__(field, False)),
                ("a float of the same value",
                 lambda slot, field: slot.__setitem__(field, 0.0)))

    def assert_the_authority_refuses_a_slot_without_its_exit(self, named):
        """The read only status and the write entries refuse that authority.

        The exit of the slot is proved before it is compared, so the
        diagnostic names the field that the slot does not hold and not a
        difference of two values.  No event, no lease and no child are
        added by the refusal.
        """
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "UNKNOWN",
                         "the authority is not proven: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("the slot carries no strict %s" % named in problem
                            for problem in problems),
                        "the missing exit of the slot is named: %s" % problems)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                         "the anchor of the slot refuses the entry: %s" % refused)
        after = self.state()
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("begin-write", actions, "no event is written: %s" % actions)

    def test_a_published_slot_without_the_exit_of_its_run_is_refused(self):
        """A committed publication carries the strict exits of its run.

        The premise is a run that really published itself.  Only one exit
        field of the slot of that run changes: it is missing, it is null,
        it is a boolean or it is the same number of another type.  The
        journal and the receipt of the run keep their values, but the slot
        no longer holds a strict exit, so the authority contradicts itself:
        the status reports it and the write entry refuses it, and no event,
        no lease and no child are added.  The restored slot is ready again.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "COMMITTED",
                         "the publication of the slot is committed: %s" % state)
        self.assertEqual(slot.get("inner_exit"), 0,
                         "the slot holds the exit that the run observed: %s" % state)
        self.assertEqual(slot.get("recorder_wait_returncode"), 0,
                         "the slot holds the wait that the run observed: %s" % state)
        path = self.authority / run_delivery.STATE_FILENAME
        for field in ("inner_exit", "recorder_wait_returncode"):
            for label, mutate in self.the_broken_exits_of_a_slot():
                with self.subTest(field=field, exit=label):
                    original = path.read_bytes()
                    try:
                        changed = self.change_the_exit_field_of_the_slot(
                            lambda slot, f=field, m=mutate: m(slot, f))
                        self.assertEqual(changed, [field],
                                         "exactly one field of the slot changed: %s" % changed)
                        self.assert_the_authority_refuses_a_slot_without_its_exit(field)
                    finally:
                        path.write_bytes(original)
                    code, status = self.cli("status")
                    self.assertEqual(status.get("admission"), "READY",
                                     "the restored slot is ready again: %s" % status)

    def test_an_open_publication_without_the_exit_of_its_run_is_refused(self):
        """An open publication carries the strict exits of its run.

        The premise is a run whose terminal is really committed and whose
        receipt could not be written: the slot of that run stays open with
        the terminal that it anchors.  Only the exit of that slot changes,
        into a null and into the same number of another type: the open
        slot no longer holds a strict exit, so the authority contradicts
        itself.  The status reports it, the open publication keeps the
        write entry out, and no event, no lease and no child are added.
        """
        def failing_the_receipt(*args, **kwargs):
            raise OSError(5, "the receipt could not be written")

        with mock.patch.object(run_delivery, "_write_receipt", failing_the_receipt):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "PENDING",
                         "the publication of the slot stays open: %s" % state)
        self.assertEqual(slot.get("inner_exit"), 0,
                         "the slot holds the exit that the run observed: %s" % state)
        path = self.authority / run_delivery.STATE_FILENAME
        for label, mutate in (("a null exit",
                               lambda slot: slot.__setitem__("inner_exit", None)),
                              ("a float of the same value",
                               lambda slot: slot.__setitem__("inner_exit", 0.0))):
            with self.subTest(exit=label):
                original = path.read_bytes()
                try:
                    changed = self.change_the_exit_field_of_the_slot(mutate)
                    self.assertEqual(changed, ["inner_exit"],
                                     "exactly one field of the slot changed: %s" % changed)
                    code, status = self.cli("status")
                    self.assertEqual(code, 0, "the status reports the authority: %s" % status)
                    self.assertEqual(status.get("admission"), "UNKNOWN",
                                     "the authority is not proven: %s" % status)
                    problems = status.get("history_problems") or []
                    self.assertTrue(any("the slot carries no strict inner_exit" in problem
                                        for problem in problems),
                                    "the missing exit of the slot is named: %s" % problems)
                    code, refused = self.cli("begin-write")
                    self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
                    # The open publication is the barrier that keeps the
                    # write entry out and it is refused before the
                    # authority is read any further.
                    self.assertEqual(refused.get("reason"), "RECEIPT_PENDING",
                                     "the open publication refuses the entry: %s" % refused)
                    after = self.state()
                    self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
                    actions = [record.get("action")
                               for record in run_delivery.read_journal(self.authority)]
                    self.assertNotIn("begin-write", actions,
                                     "no event is written: %s" % actions)
                finally:
                    path.write_bytes(original)

    def test_a_terminal_with_an_exit_that_was_never_evaluated_is_still_provable(self):
        """The exit that was never evaluated is a saved unknown, not a hole.

        The premise is a run whose capture carries an exit that cannot be
        read: the metadata of that run is not certified, its terminal says
        so with a false claim, a clean resource and a known wait, and the
        run is never published.  That terminal is a legal history: the
        status reports the blocked authority and it reports no broken
        history at all, because the unknown exit is a fact that was really
        saved and not a required fact that is missing.
        """
        self.fake.exit_text = "not-a-number"
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        records = [record for record in run_delivery.read_journal(self.authority)
                   if record.get("action") == "run-terminal"]
        self.assertEqual(len(records), 1, "the terminal of the run is committed: %s" % records)
        detail = records[0].get("detail") or {}
        self.assertIsNone(detail.get("inner_exit"),
                           "the exit was never observed: %s" % detail)
        self.assertIs(detail.get("metadata_ok"), False,
                      "the metadata of an unevaluated exit is not certified: %s" % detail)
        self.assertEqual(detail.get("resource_status"), "CLEAN",
                         "the resource of the run is settled: %s" % detail)
        self.assertIsInstance(detail.get("outer"), int,
                              "the wait of the run is known: %s" % detail)
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the authority is blocked and it is proven: %s" % status)
        self.assertEqual(status.get("history_problems"), None,
                         "the saved unknown exit is not a broken history: %s" % status)

    def test_an_unsettled_run_with_an_unknown_exit_keeps_the_responsibility(self):
        """The owner of an unsettled run keeps the responsibility of that run.

        The premise is a run whose capture carries an exit that cannot be
        read and whose recorder still has a live group member: the
        metadata of the run is not certified, its resource is not settled,
        its terminal says so with both facts and the run is never
        published.  That terminal carries an unknown exit and an unsettled
        resource, and that is exactly the shape that the producer reports
        honestly for a run that never qualified: the committed history is
        a provable history and the status names no broken shape.

        The responsibility of the run does not move: every entry refuses
        that authority with the reason of the resource that holds it, and
        that reason is the one of the run and not the one of the history.
        The raw facts of the authority stay visible in the status.
        """
        self.fake.exit_text = "not-a-number"
        with mock.patch.object(run_delivery, "scan_group_members",
                               return_value=([{"pid": 555, "state": "S", "start_ticks": 3}], 0, 0)):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        self.assertEqual(payload.get("resource_status"), "DIRTY",
                         "the resource of the run is not settled: %s" % payload)
        self.assertIs(payload.get("metadata_ok"), False,
                      "the metadata of the run is not certified: %s" % payload)
        self.assertEqual(payload.get("blocked_reason"), "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                         "the reason of the refusal is named: %s" % payload)
        records = [record for record in run_delivery.read_journal(self.authority)
                   if record.get("action") == "run-terminal"]
        self.assertEqual(len(records), 1, "the terminal of the run is committed: %s" % records)
        detail = records[0].get("detail") or {}
        self.assertIsNone(detail.get("inner_exit"),
                           "the exit was never observed: %s" % detail)
        self.assertEqual(detail.get("resource_status"), "DIRTY",
                         "the resource of the run is not settled: %s" % detail)
        self.assertIs(detail.get("metadata_ok"), False,
                      "the terminal says that the run never qualified: %s" % detail)
        self.assertIsInstance(detail.get("outer"), int,
                              "the wait of the run is known: %s" % detail)
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        # The history of the authority is provable: the terminal of the
        # run reports its unknown exit honestly and it is not a broken
        # shape, so the authority keeps its own reason and does not lose
        # the evidence of the runs that came before it.
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the authority is blocked by the resource: %s" % status)
        self.assertEqual(status.get("history_problems"), None,
                         "the honest unknown exit is not a broken history: %s" % status)
        # The raw facts of the authority stay visible: the reason of the run
        # is the one that holds the responsibility.
        self.assertEqual(status.get("state_blocked_reason"),
                         "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                         "the reason of the run stays visible: %s" % status)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                         "the resource holds the responsibility: %s" % refused)
        code, refused = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
        self.assertEqual(code, 2, "the next run is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                         "the resource holds the responsibility: %s" % refused)
        after = self.state()
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        self.assertEqual(len(self.fake.calls), 1,
                         "no second child is started: %s" % self.fake.calls)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)
        # The run that never qualified never published: it has no receipt
        # and no admission event, and the authority never became ready.
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("run-admitted", actions,
                         "the run that never qualified never published: %s" % actions)
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)

    # ------------------------------------------------------------------
    # P055-01: the complete identity of a run binds the terminal, the
    # receipt and the admission to the same ticket
    # ------------------------------------------------------------------

    def the_identity_fields_of_a_run(self):
        """The seven identity fields and a legal value that is not the one of the run.

        Every value keeps the type that the contract asks for: a digest is
        a digest, a generation is a strict integer, a run is a run of the
        same syntax.  Only the value of the field is another one, so the
        mutation cannot be refused by a type gate instead of the relation
        that this case measures.

        The phase is the one field without a second legal value: the runner
        only ever produces TOOL_RUNTIME, so a phase that it never produces
        is refused by the shape of the record that carries it.  That field
        is therefore measured by the shape and its own wording says so.
        """
        return (("release_sha256", "b" * 64),
                ("owner_task", "another-owner"),
                ("generation", 2),
                ("phase", "OTHER_PHASE"),
                ("run_id", "run-other"),
                ("command_id", "other-command"),
                ("capture_basename", "capture-other"))

    def change_the_identity_field_of_the_committed_terminal(self, field, value):
        """Change one identity field of the committed terminal.

        The mutation is proved: exactly the terminal of this run changed,
        the other identity fields keep their values and the identity of
        the terminal (its event id and its sequence) is untouched.
        """
        changed = self.change_the_exit_of_the_committed_terminal(field, value)
        detail = changed.get("detail") or {}
        for other, _value in self.the_identity_fields_of_a_run():
            if other != field and other in detail:
                self.assertIn(other, detail, "the other identity fields stay: %s" % detail)
        self.assertTrue(changed.get("event_id"),
                        "the terminal keeps its identity: %s" % changed)
        return changed

    def the_identity_rows_of_a_publication(self):
        """Every identity field, its legal wrong value and the refusal it produces.

        The run of the terminal is checked by the read of the terminal
        itself and the other six fields by the identity of the run: the
        two layers are two different facts and each of them has its own
        reason.  Every value keeps the type of the contract, so the
        mutation cannot be refused by a type gate instead of the relation
        that this case measures.

        The rows are the coverage of the **identity table**: the seven
        fields are proved one by one at the layer that holds the terminal
        of a published run, and the two publication boundaries prove the
        same seven fields with the generation as their representative.
        """
        rows = []
        for field, value in self.the_identity_fields_of_a_run():
            if field == "run_id":
                rows.append((field, value, "TERMINAL_EVENT_CHANGED",
                             "the anchored terminal belongs to another run"))
            else:
                rows.append((field, value, "TERMINAL_NOT_QUALIFIED",
                             "the %s of the terminal that the publication binds "
                             "does not match the run" % field))
        return rows

    def test_a_terminal_that_carries_another_identity_is_not_published_before_the_first_read(self):
        """The terminal of a run carries the identity of its ticket.

        The premise is a run whose terminal is really committed, whose
        barrier is released and whose receipt is really written.  Only the
        generation of the committed terminal changes, into another strict
        integer, after the release of the terminal's own lock: the
        terminal no longer carries the identity of the run, so the first
        read of the publication refuses it before it writes anything.
        No admission event is written, the authority is not ready, the
        receipt and the identity of the terminal stay and the owner waits
        exactly once.

        The seven identity fields are proved one by one at the layer of
        the published history (`test_a_published_slot_whose_terminal_carries_another_identity_is_refused`):
        this case is the representative of the **first read** of that
        same rule, and the append has its own representative.
        """
        # The identity of the run is the seven fields at this boundary.
        self.assert_the_identity_of_the_run_is_the_seven_fields()
        seen, observing = self.observe_the_terminal_after_its_release(
            lambda: self.change_the_identity_field_of_the_committed_terminal(
                "generation", 2))
        with mock.patch.object(run_delivery, "commit_observation", observing):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["event_id"],
                        "the terminal of the run was really committed: %s" % seen)
        self.assertEqual(payload["publish_error"]["reason"], "TERMINAL_NOT_QUALIFIED",
                         "the terminal does not qualify: %s" % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("the generation of the terminal that the publication binds "
                            "does not match the run" in problem for problem in problems),
                        "the generation of the terminal is named: %s" % problems)
        state = self.state()
        self.assertNotEqual(state.get("admission"), "READY",
                            "the authority is not ready: %s" % state)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("run-admitted", actions, "no admission event is written: %s" % actions)
        receipt = Path(payload["receipt_path"]) if payload.get("receipt_path") else None
        self.assertIsNotNone(receipt, "the receipt of the run stays: %s" % payload)
        self.assertTrue(receipt.is_file(), "the receipt of the run stays: %s" % payload)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def test_a_terminal_that_carries_another_generation_is_not_published_at_the_append(self):
        """The prefix that the append really reads is the prefix that is proved.

        The premise is a run whose terminal is really committed, whose
        barrier is released and whose receipt is really written.  Only the
        generation of the committed terminal changes, into another strict
        integer, in the window between the receipt that was read and the
        actual append of the publication: the append reads the committed
        prefix again and refuses the terminal that no longer carries the
        identity of the run.  The mutation of the fixture is measured
        against the journal after it and the append itself writes nothing.

        The first refusal of that append is the **anchor of the slot**:
        the anchor is proved before the publication is judged and the
        terminal of that slot no longer carries the identity of the run.
        The first read of the same publication is a different boundary and
        it keeps its own first refusal.
        """
        # The identity of the run is the seven fields at this boundary.
        self.assert_the_identity_of_the_run_is_the_seven_fields()
        seen = {"changed": False, "baseline": None}
        real_commit = run_delivery.commit_event

        def changing_the_generation_before_the_append(authority, new_state, action,
                                                      detail=None, proof=None,
                                                      terminal_anchor=None,
                                                      expected_promises=None):
            if action == "run-admitted":
                # The mutation is between the receipt that was really read
                # and the append that really writes: the append itself
                # refuses the terminal.
                self.change_the_identity_field_of_the_committed_terminal("generation", 2)
                seen["changed"] = True
                seen["baseline"] = self.the_journal_baseline(
                    "the mutation of the fixture")
            return real_commit(authority, new_state, action, detail, proof,
                               terminal_anchor, expected_promises)

        with mock.patch.object(run_delivery, "commit_event",
                               changing_the_generation_before_the_append):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the publication is refused: %s" % payload)
        self.assertTrue(seen["changed"], "the terminal really changed: %s" % seen)
        self.assertEqual(payload["publish_error"]["reason"], "SLOT_ANCHOR_UNRESOLVED",
                         "the anchor of the slot refuses the append: %s" % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        self.assertTrue(any("the generation of the terminal that the published slot binds "
                            "does not match the run" in problem for problem in problems),
                        "the generation of the terminal is named: %s" % problems)
        self.assert_the_refused_entry_wrote_nothing(seen["baseline"])
        state = self.state()
        self.assertNotEqual(state.get("admission"), "READY",
                            "the authority is not ready: %s" % state)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s" % self.fake.waits)

    def the_slot_identity_fields_of_a_run(self):
        """The six identity fields that the slot of the authority carries.

        The slot carries **no phase of the run**: the phase of the slot is
        the lifecycle phase of the state and the phase of the run is the
        phase of the release.  The slot layer can therefore compare only
        the six fields that the slot really holds, and the enumeration is
        proved against the table of the production so that no field is
        silently dropped.
        """
        fields = [field for field, _value in self.the_identity_fields_of_a_run()
                  if field in run_delivery.SLOT_IDENTITY_FIELDS]
        self.assertEqual(set(fields), set(run_delivery.SLOT_IDENTITY_FIELDS),
                         "the six fields of the slot are the ones of the production: %s"
                         % fields)
        self.assertEqual(len(fields), 6,
                         "the slot carries six identity fields: %s" % fields)
        self.assertNotIn("phase", fields,
                         "the slot holds no phase of the run: %s" % fields)
        return fields

    def assert_the_identity_of_the_run_is_the_seven_fields(self):
        """The publication and the history compare the seven fields of the identity.

        The slot layer compares the six fields that the slot holds, but the
        publication of the first read, the actual append and the committed
        history compare the **complete** identity of the run, the phase of
        the release included.  This assertion pins that rule so that it
        cannot be narrowed silently.
        """
        self.assertEqual(set(run_delivery.RUN_IDENTITY_FIELDS),
                         set(field for field, _value in self.the_identity_fields_of_a_run()),
                         "the publication compares the seven fields of the identity: %s"
                         % (run_delivery.RUN_IDENTITY_FIELDS,))

    def test_an_open_publication_whose_terminal_carries_another_identity_is_refused(self):
        """An open publication binds its slot to the terminal of the run.

        The premise is a run that really qualified and whose receipt
        could not be written: the slot of that run stays open with the
        terminal that it anchors and the authority holds **no admission
        event** for it.  Only one identity field of the committed terminal
        changes, into another value of its own type: the slot still holds
        the identity of the run, so the anchor of the slot is the first
        refusal of that authority.

        This is the direct proof of the slot comparison: with no admission
        event in the history, nothing else can refuse it first.  The write
        entry is still kept out by the open publication, and no event, no
        lease and no child are added.
        """
        def failing_the_receipt(*args, **kwargs):
            raise OSError(5, "the receipt could not be written")

        with mock.patch.object(run_delivery, "_write_receipt", failing_the_receipt):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        receipt_error = payload.get("receipt_error") or {}
        self.assertEqual(receipt_error.get("reason"), "OSError",
                         "the receipt failed with the injected error: %s" % receipt_error)
        self.assertIn("Errno 5", str(receipt_error.get("detail")),
                      "the errno of the injected error is kept: %s" % receipt_error)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "PENDING",
                         "the publication of the slot stays open: %s" % state)
        self.assertEqual(state.get("admission"), "BLOCKED",
                         "the authority is blocked by the receipt: %s" % state)
        self.assertEqual(state.get("blocked_reason"), "RECEIPT_PENDING",
                         "the reason of the authority is the receipt: %s" % state)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("run-admitted", actions,
                         "the authority holds no admission event: %s" % actions)
        # The identity of the run is still the seven fields at the
        # publication and at the history; only the slot holds six of them.
        self.assert_the_identity_of_the_run_is_the_seven_fields()
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        values = dict(self.the_identity_fields_of_a_run())
        for field in self.the_slot_identity_fields_of_a_run():
            with self.subTest(field=field):
                # Every round starts from the same original bytes: no round
                # inherits the field that a previous round broke.
                journal.write_bytes(original)
                try:
                    changed = self.change_the_identity_field_of_the_committed_terminal(
                        field, values[field])
                    detail = changed.get("detail") or {}
                    self.assertEqual(detail.get(field), values[field],
                                     "%s: the identity field really changed: %s"
                                     % (field, detail))
                    named = ("the %s of the terminal that the published slot binds "
                             "does not match the run" % field)
                    code, status = self.cli("status")
                    self.assertEqual(code, 0, "the status reports the authority: %s" % status)
                    self.assertEqual(status.get("admission"), "UNKNOWN",
                                     "%s: the authority is not proven: %s" % (field, status))
                    problems = status.get("history_problems") or []
                    self.assertTrue(any(named in problem for problem in problems),
                                    "%s: the anchor of the slot names the identity: %s"
                                    % (field, problems))
                    code, refused = self.cli("begin-write")
                    self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
                    # The open publication is the barrier that keeps the
                    # write entry out and it is refused before the authority
                    # is read any further.
                    self.assertEqual(refused.get("reason"), "RECEIPT_PENDING",
                                     "%s: the open publication refuses the entry: %s"
                                     % (field, refused))
                    after = self.state()
                    self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
                    actions = [record.get("action")
                               for record in run_delivery.read_journal(self.authority)]
                    self.assertNotIn("begin-write", actions,
                                     "no event is written: %s" % actions)
                finally:
                    # The journal of the authority is restored byte for byte
                    # after every round.
                    journal.write_bytes(original)
                # The restored authority is the open publication that it was:
                # the run is still blocked by its receipt and the history
                # holds no contradiction.
                code, status = self.cli("status")
                self.assertEqual(code, 0, "the status reports the authority: %s" % status)
                self.assertEqual(status.get("admission"), "BLOCKED",
                                 "%s: the restored authority is the blocked one: %s"
                                 % (field, status))
                self.assertEqual(status.get("history_problems"), None,
                                 "%s: the restored history has no contradiction: %s"
                                 % (field, status))
                restored = self.state()
                self.assertEqual((restored.get("slot") or {}).get("publication"), "PENDING",
                                 "%s: the restored publication stays open: %s"
                                 % (field, restored))
                self.assertEqual(restored.get("blocked_reason"), "RECEIPT_PENDING",
                                 "%s: the restored reason is the receipt: %s"
                                 % (field, restored))

    def the_history_identity_message(self, field, action="run-terminal"):
        """The diagnostic that the history layer produces for one field.

        The admission event of that run is already committed and it binds
        the terminal that this case changes: the run of the terminal is
        checked first and the identity of the run is checked after it.

        The phase of a run is a fact of the run itself and the runner only
        ever produces TOOL_RUNTIME: a phase that it never produces is
        refused by the **shape** of the record that carries it, before
        that record is compared with any other one.  There is no second
        legal phase, so this field is not a relation and it is not
        measured as one.  The wording names the record that refuses it.
        """
        if field == "run_id":
            return "the admission event binds a terminal of another run"
        if field == "phase":
            # The producer names the record with its **complete** label and
            # builds the wording from that label: "a terminal event" and
            # "an admission event" are two different labels and the article
            # belongs to the label, not to the template.  Both complete
            # messages are written out here, so that no template can put
            # the wrong article in front of a word that never takes it.
            if action == "run-terminal":
                return ("the phase of a terminal event is not a phase "
                        "that the runner produces")
            return ("the phase of an admission event is not a phase "
                    "that the runner produces")
        return "the %s of the admission event does not match the run" % field

    def test_a_published_history_whose_terminal_carries_another_identity_is_refused(self):
        """The committed history binds the terminal and the admission of one run.

        The premise is a run that really published itself: its admission
        event is committed and it binds the terminal of that run.  Only one
        identity field of the committed terminal changes, into another value
        of its own type: the admission no longer carries the identity of
        the terminal that it binds, so the **history** of the authority
        contradicts itself and that is the first refusal.

        The slot of that authority holds the same identity as the run, so
        the status may name the slot as well; the slot is **not** the first
        refusal here and this case does not claim to prove it.  The direct
        proof of the slot comparison is the open publication of the next
        case, where the authority holds no admission event at all.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("publication"), "COMMITTED",
                         "the publication of the slot is committed: %s" % state)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        # The identity of the run is the seven fields at this boundary.
        self.assert_the_identity_of_the_run_is_the_seven_fields()
        for field, value in self.the_identity_fields_of_a_run():
            with self.subTest(field=field):
                # Every round starts from the same original bytes: no round
                # inherits the field that a previous round broke.
                journal.write_bytes(original)
                changed = self.change_the_identity_field_of_the_committed_terminal(
                    field, value)
                detail = changed.get("detail") or {}
                self.assertEqual(detail.get(field), value,
                                 "the identity field really changed: %s" % detail)
                named = self.the_history_identity_message(field)
                code, status = self.cli("status")
                self.assertEqual(code, 0, "the status reports the authority: %s" % status)
                self.assertEqual(status.get("admission"), "UNKNOWN",
                                 "the authority is not proven: %s" % status)
                problems = status.get("history_problems") or []
                self.assertTrue(any(named in problem for problem in problems),
                                "%s: the history names the identity: %s" % (field, problems))
                code, refused = self.cli("begin-write")
                self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
                self.assertEqual(refused.get("reason"), "JOURNAL_HISTORY_UNRESOLVED",
                                 "%s: the broken history refuses the entry: %s"
                                 % (field, refused))
                refused_problems = ((refused.get("detail") or {}).get("problems") or [])
                self.assertTrue(any(named in problem for problem in refused_problems),
                                "%s: the history names the identity: %s"
                                % (field, refused_problems))
                after = self.state()
                self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
                actions = [record.get("action")
                           for record in run_delivery.read_journal(self.authority)]
                self.assertNotIn("begin-write", actions,
                                 "no event is written: %s" % actions)

    # ------------------------------------------------------------------
    # P055-02: the proof of a committed publication carries the complete
    # identity and a real declaration of the receipt
    # ------------------------------------------------------------------

    def change_the_field_of_the_committed_admission(self, field, value):
        """Change one field of the committed admission event.

        The mutation is proved: exactly the admission event of this run
        changed, its identity is untouched and the terminal of the run
        keeps its own bytes.  A value of _REMOVED removes the field:
        a key that is not there any more is not a fact of another type.
        A value of None writes an **actual null**, which is a value of the
        field and not a missing key: the two obligations are never merged.
        """
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        changed = []
        for record in records:
            if record.get("action") == "run-admitted":
                detail = dict(record.get("detail") or {})
                if value is _REMOVED:
                    detail.pop(field, None)
                else:
                    detail[field] = value
                record["detail"] = detail
                changed.append(record)
        self.assertEqual(len(changed), 1,
                         "the journal holds exactly one admission event of this run")
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))
        return changed[0]

    def the_receipt_declaration_variants(self):
        """The ways in which the receipt declaration of a proof can be broken.

        A key that is not there any more and a key that is there with a
        null or with a value of another type are **two different
        obligations**: the missing key is caught by the required shape of
        the admission event and the present but wrong one by the
        declaration of the receipt.  The two are never merged into one
        wording and the deletion is never turned into a null.

        The declaration of the receipt is a path that the platform has to
        be able to interpret: a path with a NUL inside it is not a path at
        all and it is refused in the declaration itself, without reading
        it.  The basename of the declaration is the name of the run and a
        declaration of another run names another receipt.
        """
        receipts = str(self.authority / "receipts")
        return (("a missing receipt path", "receipt", _REMOVED,
                 "the receipt of a admission event is missing"),
                ("a null receipt path", "receipt", None,
                 "the receipt of an admission event names no receipt"),
                ("an empty receipt path", "receipt", "",
                 "the receipt of an admission event names no receipt"),
                ("a receipt path of another type", "receipt", 42,
                 "the receipt of an admission event names no receipt"),
                ("a receipt path that the platform cannot interpret", "receipt",
                 receipts + "/bro\x00ken/run-a.json",
                 "the receipt of an admission event names a path that the platform "
                 "cannot interpret"),
                ("the receipt of another run", "receipt",
                 receipts + "/run-other.json",
                 "the receipt of an admission event names the receipt of another run"),
                ("a missing receipt digest", "receipt_sha256", _REMOVED,
                 "the receipt_sha256 of a admission event is missing"),
                ("a null receipt digest", "receipt_sha256", None,
                 "the receipt digest of an admission event is not a digest"),
                ("an empty receipt digest", "receipt_sha256", "",
                 "the receipt digest of an admission event is not a digest"),
                ("a receipt digest of another type", "receipt_sha256", 42,
                 "the receipt digest of an admission event is not a digest"),
                ("a receipt digest of a bad format", "receipt_sha256", "z" * 64,
                 "the receipt digest of an admission event is not a digest"))

    def assert_the_authority_refuses_the_broken_proof(self, named):
        """The broken proof is refused by the history and by the write entry.

        The history of the authority is broken by the mutation, so the
        status reports it and the write entry refuses it.  Neither of them
        writes an event, a lease or a child.
        """
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "UNKNOWN",
                         "the authority is not proven: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any(named in problem for problem in problems),
                        "the broken proof is named: %s" % problems)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "JOURNAL_HISTORY_UNRESOLVED",
                         "the broken history refuses the entry: %s" % refused)
        after = self.state()
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("begin-write", actions, "no event is written: %s" % actions)

    def test_a_publication_whose_admission_carries_another_identity_is_refused(self):
        """The admission carries the complete identity of the run it publishes.

        The premise is a run that really published itself.  Only one
        identity field of the committed admission event changes, into
        another value of its own type: the proof of the publication no
        longer carries the identity of the terminal that it binds, so the
        history is broken and the authority refuses itself.  The seven
        fields are proved one by one here.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        for field, value, _reason, _named in self.the_identity_rows_of_a_publication():
            with self.subTest(field=field):
                # Every round starts from the same original bytes: no round
                # inherits the field that a previous round broke.
                journal.write_bytes(original)
                changed = self.change_the_field_of_the_committed_admission(field, value)
                detail = changed.get("detail") or {}
                self.assertEqual(detail.get(field), value,
                                 "%s: the identity field really changed: %s" % (field, detail))
                # The run of the terminal is checked before the identity of
                # the run: the run id has its own wording.
                self.assert_the_authority_refuses_the_broken_proof(
                    self.the_history_identity_message(field, "run-admitted"))

    def test_a_publication_whose_admission_declares_no_real_receipt_is_refused(self):
        """The proof of a publication declares the receipt of that run.

        The premise is a run that really published itself.  Only the
        declaration of the receipt in the committed admission event
        changes: the path is missing, null or of another type, or the
        digest is missing, null, of another type or of a bad format.  A
        proof that does not declare a receipt is not a proof, so the
        history is broken and the authority refuses itself.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        for label, field, value, named in self.the_receipt_declaration_variants():
            with self.subTest(declaration=label):
                # Every round starts from the same original bytes: no round
                # inherits the declaration that a previous round broke.
                journal.write_bytes(original)
                changed = self.change_the_field_of_the_committed_admission(field, value)
                detail = changed.get("detail") or {}
                if value is _REMOVED:
                    self.assertNotIn(field, detail,
                                     "%s: the key is really gone: %s" % (label, detail))
                else:
                    self.assertEqual(detail.get(field), value,
                                     "%s: the declaration really changed: %s" % (label, detail))
                self.assert_the_authority_refuses_the_broken_proof(named)

    # ------------------------------------------------------------------
    # P060: the intrinsic shape of a run, an interpretable receipt
    # declaration and the observation that the slot and the terminal
    # hold together
    # ------------------------------------------------------------------

    def the_committed_terminal_of_this_run(self):
        """The committed terminal of this run, read from the real journal."""
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        for line in journal.read_text().splitlines():
            if not line.strip():
                continue
            record = json.loads(line)
            if record.get("action") == "run-terminal":
                return record
        raise AssertionError("the journal holds no terminal of this run")

    def break_the_committed_terminal(self, field, value):
        """Break exactly one field of the committed terminal of this run.

        The mutation is proved: exactly the terminal of this run changed,
        every other field of its detail keeps its value and the identity
        of the record (its event id and its sequence) is untouched.  A
        value of _REMOVED removes the key: a key that is not there any
        more is not a fact of another type.  A value of None writes an
        **actual null**, which is a value of the field and not a missing
        key.
        """
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_text()
        records = [json.loads(line) for line in original.splitlines() if line.strip()]
        changed = []
        for record in records:
            if record.get("action") != "run-terminal":
                continue
            detail = dict(record.get("detail") or {})
            before = dict(detail)
            if value is _REMOVED:
                detail.pop(field, None)
            else:
                detail[field] = value
            record["detail"] = detail
            changed.append((record, before, detail))
        self.assertEqual(len(changed), 1,
                         "the journal holds exactly one terminal of this run")
        record, before, detail = changed[0]
        for other in sorted(before):
            if other == field:
                continue
            self.assertEqual(detail.get(other), before.get(other),
                             "%s: the field %s is untouched" % (field, other))
        self.assertTrue(record.get("event_id"),
                        "the terminal keeps its identity: %s" % record)
        journal.write_text("".join(
            json.dumps(item, ensure_ascii=False, sort_keys=True) + "\n"
            for item in records))
        return record

    def test_a_pending_publication_whose_terminal_carries_an_illegal_phase_is_refused(self):
        """The phase of a run is a fact of the run itself.

        The premise is a real run whose terminal was really committed,
        whose own lock was released and whose receipt could not be
        written: the publication of the slot stays open, the state is
        blocked by the receipt and the history holds no admission event
        at all.  Only the phase of the committed terminal changes: into a
        phase that the runner never produces, into a null, into a value
        of another type or into no value at all.

        The phase of a run is proved without reading any release and
        before the terminal is compared with any other record, so the
        history is broken at once.  The status reports the broken
        history, the real request-cancel refuses to append its late
        cancellation, and nothing is written: no event, no lease and no
        second child.  The legal late cancellation of the same anchor
        still works once the real bytes are back.
        """
        def failing_the_receipt(*args, **kwargs):
            raise OSError(5, "the receipt could not be written")

        with mock.patch.object(run_delivery, "_write_receipt", failing_the_receipt):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run is refused: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "PENDING",
                         "the publication of the slot stays open: %s" % state)
        self.assertEqual(state.get("blocked_reason"), "RECEIPT_PENDING",
                         "the reason of the authority is the receipt: %s" % state)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("run-admitted", actions,
                         "the history holds no admission event: %s" % actions)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        real_phase = (self.the_committed_terminal_of_this_run().get("detail")
                      or {}).get("phase")
        self.assertEqual(real_phase, "TOOL_RUNTIME",
                         "the phase of the run is the phase of the release: %s" % real_phase)
        variants = (
            ("the phase of the bootstrap observer", "BOOTSTRAP_CODE",
             "the phase of a terminal event is not a phase that the runner produces"),
            ("another phase that the runner never produces", "OTHER_PHASE",
             "the phase of a terminal event is not a phase that the runner produces"),
            ("a null phase", None,
             "the phase of a terminal event is not a phase that the runner produces"),
            ("a phase of another type", 42,
             "the phase of a terminal event is not a phase that the runner produces"),
            ("no phase at all", _REMOVED,
             "the phase of a terminal event is missing"),
        )
        try:
            for label, value, named in variants:
                with self.subTest(phase=label):
                    # Every round starts from the same original bytes: no
                    # round inherits the phase that a previous round broke.
                    journal.write_bytes(original)
                    changed = self.break_the_committed_terminal("phase", value)
                    detail = changed.get("detail") or {}
                    if value is _REMOVED:
                        self.assertNotIn("phase", detail,
                                         "%s: the key is really gone: %s" % (label, detail))
                    else:
                        self.assertEqual(detail.get("phase"), value,
                                         "%s: the phase really changed: %s" % (label, detail))
                    self.assertNotEqual(detail.get("phase"), real_phase,
                                        "%s: the phase is another one than the real one"
                                        % label)
                    # The baseline is taken after the mutation of the
                    # fixture: the refused entries are measured against the
                    # history that they really find.
                    baseline = self.the_journal_baseline("the broken phase")
                    code, status = self.cli("status")
                    self.assertEqual(code, 0, "the status reports the authority: %s" % status)
                    self.assertEqual(status.get("admission"), "UNKNOWN",
                                     "%s: the authority is not proven: %s" % (label, status))
                    self.assertEqual(status.get("blocked_reason"),
                                     "AUTHORITY_HISTORY_UNRESOLVED",
                                     "%s: the reason of the authority: %s" % (label, status))
                    problems = status.get("history_problems") or []
                    self.assertTrue(any(named in problem for problem in problems),
                                    "%s: the history names the phase: %s" % (label, problems))
                    code, refused = self.cli("request-cancel", "--run-id", "run-a")
                    self.assertEqual(code, 2,
                                     "%s: the late cancellation is refused: %s"
                                     % (label, refused))
                    self.assertEqual(refused.get("reason"), "JOURNAL_HISTORY_UNRESOLVED",
                                     "%s: the broken history refuses the entry: %s"
                                     % (label, refused))
                    refused_problems = ((refused.get("detail") or {}).get("problems") or [])
                    self.assertTrue(any(named in problem for problem in refused_problems),
                                    "%s: the history names the phase: %s"
                                    % (label, refused_problems))
                    self.assert_the_refused_entry_wrote_nothing(baseline)
                    self.assertEqual(len(self.fake.calls), 1,
                                     "%s: no second child is started: %s"
                                     % (label, self.fake.calls))
                    after = self.state()
                    self.assertIsNone(after.get("write_lease"),
                                      "%s: no lease is taken: %s" % (label, after))
                    actions = [record.get("action")
                               for record in run_delivery.read_journal(self.authority)]
                    self.assertNotIn("request-cancel-already-terminal", actions,
                                     "%s: no late cancellation is written: %s"
                                     % (label, actions))
            # The positive control: the real bytes of the same anchor are
            # accepted again and the late cancellation of that very anchor
            # is still the legal one.
            journal.write_bytes(original)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assertEqual(status.get("admission"), "BLOCKED",
                             "the restored authority is the blocked one: %s" % status)
            self.assertEqual(status.get("history_problems"), None,
                             "the restored history has no contradiction: %s" % status)
            code, payload = self.cli("request-cancel", "--run-id", "run-a")
            self.assertEqual(code, 0, "the legal late cancellation is accepted: %s" % payload)
            self.assertEqual(payload.get("result"), "ALREADY_TERMINAL",
                             "the late cancellation of the same anchor: %s" % payload)
        finally:
            journal.write_bytes(original)

    def test_a_publication_whose_receipt_declaration_cannot_be_interpreted_is_refused_by_every_entry(self):
        """The declaration of the receipt is a path that the platform can read.

        The premise is a run that really published itself: its admission
        event is committed and it declares the receipt of that run.  Only
        the declaration of the receipt changes, into a path whose
        directory carries a NUL: the basename of the declaration stays
        exactly the name of the run, so the declaration alone is broken.

        A path that the platform cannot interpret is refused in the
        declaration itself and it is never read.  Every write entry of the
        authority refuses it and none of them writes an event, a lease or
        a child.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run is published: %s" % payload)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        broken_path = str(self.authority / "receipts") + "/bro\x00ken/run-a.json"
        try:
            journal.write_bytes(original)
            changed = self.change_the_field_of_the_committed_admission(
                "receipt", broken_path)
            detail = changed.get("detail") or {}
            self.assertEqual(detail.get("receipt"), broken_path,
                             "the declaration really changed: %s" % detail)
            self.assertEqual(os.path.basename(broken_path), "run-a.json",
                             "the basename of the declaration stays the name of the run")
            state_bytes = (self.authority / run_delivery.STATE_FILENAME).read_bytes()
            journal_bytes = journal.read_bytes()
            results = self.authority_entry_matrix(
                {"run": ("JOURNAL_HISTORY_UNRESOLVED",),
                 "begin-write": ("JOURNAL_HISTORY_UNRESOLVED",),
                 "end-write": ("NO_WRITE_LEASE",),
                 "rebind": ("REBIND_NOT_A_NEW_RELEASE",),
                 "request-cancel": ("JOURNAL_HISTORY_UNRESOLVED",)},
                state_bytes, journal_bytes)
            named = ("the receipt of an admission event names a path that the platform "
                     "cannot interpret")
            for command in ("run", "begin-write", "request-cancel"):
                detail = ((results[command][1].get("detail") or {}).get("problems") or [])
                self.assertTrue(any(named in problem for problem in detail),
                                "%s: the declaration is named: %s" % (command, detail))
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assertEqual(status.get("admission"), "UNKNOWN",
                             "the authority is not proven: %s" % status)
            problems = status.get("history_problems") or []
            self.assertTrue(any(named in problem for problem in problems),
                            "the history names the declaration: %s" % problems)
            self.assertEqual(len(self.fake.calls), 1,
                             "no second child is started: %s" % self.fake.calls)
        finally:
            journal.write_bytes(original)
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "READY",
                         "the restored authority is the ready one: %s" % status)
        self.assertEqual(status.get("history_problems"), None,
                         "the restored history has no contradiction: %s" % status)

    def test_a_none_slot_that_contradicts_its_committed_terminal_is_refused(self):
        """The slot of a run that never published holds the same observation.

        The premise is a real run that never qualified: the group of the
        recorder still holds a member, so the resource of the run is
        DIRTY, the slot of the authority is UNKNOWN with the publication
        NONE and the committed terminal reports the very same resource.
        Only the journal changes: the resource of the terminal becomes
        CLEAN, which is a legal shape on its own, or the exit that was
        really observed becomes another legal integer.  The resource may
        also become a state that the producer never reports or a value
        of another type: that shape is refused on its own, even when
        both exits are strict integers and the metadata is not
        certified.

        The slot holds the observation of the owner and the committed
        terminal holds the same one: a terminal that claims another
        resource or another exit contradicts the slot that it anchors.
        The status reports the contradiction and nothing is written.  The
        four write entries stay blocked by the unsettled resource and the
        owner waits exactly once.
        """
        with mock.patch.object(run_delivery, "scan_group_members",
                               return_value=([{"pid": 555, "state": "S",
                                               "start_ticks": 3}], 0, 0)):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never qualifies: %s" % payload)
        self.assertEqual(payload.get("resource_status"), "DIRTY",
                         "the resource of the run is dirty: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "NONE",
                         "the run never published: %s" % state)
        self.assertEqual(slot.get("phase"), "UNKNOWN",
                         "the slot keeps the unsettled resource: %s" % state)
        self.assertEqual(slot.get("resource_status"), "DIRTY",
                         "the slot holds the resource of the run: %s" % state)
        journal = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal.read_bytes()
        terminal = self.the_committed_terminal_of_this_run()
        detail = terminal.get("detail") or {}
        self.assertEqual(detail.get("resource_status"), "DIRTY",
                         "the terminal holds the resource of the run: %s" % detail)
        self.assertEqual(detail.get("inner_exit"), slot.get("inner_exit"),
                         "the terminal holds the exit of the run: %s" % detail)
        variants = (
            ("the resource of the terminal", "resource_status", "CLEAN",
             "the resource_status of the slot that the terminal binds contradicts "
             "the terminal that it binds"),
            ("the exit of the terminal", "inner_exit", 5,
             "the inner_exit of the slot that the terminal binds contradicts "
             "the terminal that it binds"),
            ("a resource that the producer never reports", "resource_status",
             "SETTLED",
             "the resource of a terminal event is not a resource that the producer "
             "reports"),
            ("a resource of another type", "resource_status", 42,
             "the resource of a terminal event is not a resource that the producer "
             "reports"),
        )
        try:
            for label, field, value, named in variants:
                with self.subTest(observation=label):
                    journal.write_bytes(original)
                    changed = self.break_the_committed_terminal(field, value)
                    new_detail = changed.get("detail") or {}
                    self.assertEqual(new_detail.get(field), value,
                                     "%s: the observation really changed: %s"
                                     % (label, new_detail))
                    self.assertNotEqual(new_detail.get(field), detail.get(field),
                                        "%s: the observation is another one than the real one"
                                        % label)
                    baseline = self.the_journal_baseline("the broken observation")
                    code, status = self.cli("status")
                    self.assertEqual(code, 0, "the status reports the authority: %s" % status)
                    self.assertEqual(status.get("admission"), "UNKNOWN",
                                     "%s: the authority is not proven: %s" % (label, status))
                    problems = status.get("history_problems") or []
                    self.assertTrue(any(named in problem for problem in problems),
                                    "%s: the history names the observation: %s"
                                    % (label, problems))
                    self.assert_the_refused_entry_wrote_nothing(baseline)
                    self.assertEqual(len(self.fake.calls), 1,
                                     "%s: no second child is started: %s"
                                     % (label, self.fake.calls))
                    after = self.state()
                    self.assertIsNone(after.get("write_lease"),
                                      "%s: no lease is taken: %s" % (label, after))
            # The restored bytes are the unsettled run of before: the four
            # write entries stay blocked by the resource that it holds.
            journal.write_bytes(original)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assertEqual(status.get("admission"), "BLOCKED",
                             "the restored authority is the blocked one: %s" % status)
            self.assertEqual(status.get("history_problems"), None,
                             "the restored history has no contradiction: %s" % status)
            state_bytes = (self.authority / run_delivery.STATE_FILENAME).read_bytes()
            journal_bytes = journal.read_bytes()
            results = self.authority_entry_matrix(
                {"run": ("UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",),
                 "begin-write": ("UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",),
                 "end-write": ("NO_WRITE_LEASE",),
                 "rebind": ("UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",),
                 "request-cancel": ("UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",)},
                state_bytes, journal_bytes)
            self.assertEqual(len(self.fake.calls), 1,
                             "the owner waits for the returned child exactly once: %s"
                             % self.fake.calls)
        finally:
            journal.write_bytes(original)

    # ------------------------------------------------------------------
    # P062-01: a finished slot holds the anchor that the producer
    # committed for it
    # ------------------------------------------------------------------

    def assert_a_finished_slot_without_its_anchor_is_refused(self, calls, waits):
        """A finished slot without the anchor of its terminal is refused.

        The **real** baseline of the premise is taken here, at the entry
        of the helper: the caller states how many children the premise
        really started and how many times the owner really waited, and the
        helper proves that the refused entries start **no** further child
        and wait **no** further time.  The count is never a constant of
        the helper: the premise of a run that never had a child really
        started no child at all, and the premise of a run that had one
        really started one.

        The state on the disk is the one of the premise and the anchor of
        the slot is the only thing that is removed.  A slot of a run that
        really closed holds the anchor that the producer committed for
        it: the terminal event of a run that had a child or the no child
        event of a run that never had one.  A slot without that anchor is
        a slot whose terminal was never committed, and the relations of
        the authority refuse it.

        The status reports the broken relations, the real request-cancel
        refuses to record a late cancellation on a terminal that does not
        exist, and nothing is written: no event, no lease and no child.
        The real bytes are restored and the legal late cancellation of
        the same anchor works again.
        """
        baseline_calls = len(self.fake.calls)
        baseline_waits = self.fake.waits
        self.assertEqual(baseline_calls, calls,
                         "the premise really started %d children: %s"
                         % (calls, self.fake.calls))
        self.assertEqual(baseline_waits, waits,
                         "the premise really waited %d times: %s"
                         % (waits, self.fake.waits))
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = json.loads(original_state.decode("utf-8"))
        state = dict(original)
        slot = dict(original.get("slot") or {})
        self.assertEqual(slot.get("publication"), "NONE",
                         "the run never published: %s" % state)
        self.assertEqual(slot.get("phase"), "TERMINAL",
                         "the slot of a run that closed: %s" % state)
        anchor = slot.get("terminal")
        self.assertIsInstance(anchor, dict,
                              "the finished slot holds its anchor: %s" % state)
        self.assertTrue(anchor.get("event_id"),
                        "the finished slot holds its anchor: %s" % state)
        # The mutation is proved: the anchor is the only thing that changes
        # and every other field of the state and of the slot keeps its value.
        for field, value in state.items():
            if field == "slot":
                continue
            self.assertEqual(value, original.get(field),
                             "the field %s is untouched" % field)
        for field, value in slot.items():
            if field == "terminal":
                continue
            self.assertEqual(value, original["slot"].get(field),
                             "the field %s of the slot is untouched" % field)
        slot["terminal"] = None
        state["slot"] = slot
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assertNotEqual(status.get("admission"), "READY",
                                "the authority is not ready: %s" % status)
            error = status.get("state_error") or {}
            self.assertEqual(error.get("reason"), "STATE_SCHEMA_INVALID",
                             "the relations of the authority refuse it: %s" % status)
            problems = ((error.get("detail") or {}).get("problems") or [])
            self.assertTrue(any("a terminal slot needs the anchor of its terminal"
                                in problem for problem in problems),
                            "the missing anchor is named: %s" % problems)
            # The baseline is taken after the mutation of the fixture: the
            # refused entries are measured against the state that they
            # really find.  The state is read as bytes: the relations of
            # the authority refuse it and it cannot be read through the
            # production any more.
            baseline_journal = journal_path.read_bytes()
            baseline_records = [json.loads(line) for line in
                                baseline_journal.decode("utf-8").splitlines() if line.strip()]
            baseline_state = json.loads(state_path.read_text())
            baseline_head = baseline_state.get("committed_head")
            baseline_slot = baseline_state.get("slot")
            code, refused = self.cli("request-cancel", "--run-id", "run-a")
            self.assertEqual(code, 2, "the late cancellation is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "STATE_SCHEMA_INVALID",
                             "the broken state refuses the entry: %s" % refused)
            self.assertEqual(journal_path.read_bytes(), baseline_journal,
                             "the refused entry wrote no journal byte: %s" % refused)
            self.assertEqual([json.loads(line) for line in
                              journal_path.read_text().splitlines() if line.strip()],
                             baseline_records,
                             "the refused entry appended no record: %s" % refused)
            after_state = json.loads(state_path.read_text())
            self.assertEqual(after_state.get("committed_head"), baseline_head,
                             "the refused entry advanced no head: %s" % after_state)
            self.assertEqual(after_state.get("slot"), baseline_slot,
                             "the refused entry changed no slot: %s" % after_state)
            self.assertIsNone(after_state.get("write_lease"),
                              "no lease is taken: %s" % after_state)
            self.assertEqual(len(self.fake.calls), baseline_calls,
                             "no further child is started: %s" % self.fake.calls)
            self.assertEqual(self.fake.waits, baseline_waits,
                             "the owner does not wait again: %s" % self.fake.waits)
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("request-cancel-already-terminal", actions,
                             "no late cancellation is written: %s" % actions)
            # The positive control: the real bytes of the premise are back
            # and the legal late cancellation of the same anchor works.
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
            code, payload = self.cli("request-cancel", "--run-id", "run-a")
            self.assertEqual(code, 0, "the legal late cancellation is accepted: %s" % payload)
            self.assertEqual(payload.get("result"), "ALREADY_TERMINAL",
                             "the late cancellation of the same anchor: %s" % payload)
            self.assertEqual(len(self.fake.calls), baseline_calls,
                             "the late cancellation started no child: %s" % self.fake.calls)
            self.assertEqual(self.fake.waits, baseline_waits,
                             "the late cancellation waited for nothing: %s" % self.fake.waits)
        finally:
            # The late cancellation of the positive control really advanced
            # the journal and the state: both are restored together, so that
            # no half of that advance survives.
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_no_child_slot_without_its_terminal_anchor_is_refused(self):
        """A run that never had a child still holds the anchor of that fact.

        The premise is a real run whose child was never returned: the
        producer committed a no child event and the slot of that run is a
        NONE slot in the TERMINAL phase with the resource NO_CHILD.

        Only the anchor of the slot is removed.  The status reports the
        broken relations, the real request-cancel refuses to record a late
        cancellation on a terminal that does not exist, nothing is written
        and the legal late cancellation of the same anchor works again
        once the real bytes are back.
        """
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError("cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never had a child: %s" % payload)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the reason of that run is named: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("resource_status"), "NO_CHILD",
                         "the slot holds the resource of that run: %s" % state)
        self.assertEqual((state.get("slot") or {}).get("publication"), "NONE",
                         "the run never published: %s" % state)
        # The premise of this case really started **no** child: the
        # recorder was never created, so there is nothing to wait for.
        self.assertEqual(self.fake.calls, [],
                         "the premise never started a child: %s" % self.fake.calls)
        self.assertEqual(self.fake.waits, 0,
                         "the premise never waited: %s" % self.fake.waits)
        self.assert_a_finished_slot_without_its_anchor_is_refused(calls=0, waits=0)

    def test_an_unqualified_slot_without_its_terminal_anchor_is_refused(self):
        """A run that settled its resource but never qualified holds its anchor.

        The premise is a real run whose resource really settled and whose
        metadata did not qualify: the producer committed a terminal event
        and the slot of that run is a NONE slot in the TERMINAL phase with
        the resource CLEAN.

        Only the anchor of the slot is removed.  The status reports the
        broken relations, the real request-cancel refuses to record a late
        cancellation on a terminal that does not exist, nothing is written
        and the legal late cancellation of the same anchor works again
        once the real bytes are back.
        """
        self.fake.inner_exit = 7
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never qualifies: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("resource_status"), "CLEAN",
                         "the slot holds the resource of that run: %s" % state)
        self.assertEqual(slot.get("publication"), "NONE",
                         "the run never published: %s" % state)
        self.assertIs(slot.get("metadata_ok"), False,
                      "the metadata of that run did not qualify: %s" % state)
        # The premise of this case really started **one** child and the
        # owner really waited for it exactly once.
        self.assertEqual(len(self.fake.calls), 1,
                         "the premise started one child: %s" % self.fake.calls)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waited for the returned child exactly once: %s"
                         % self.fake.waits)
        self.assert_a_finished_slot_without_its_anchor_is_refused(calls=1, waits=1)

    # ------------------------------------------------------------------
    # P063-01: the anchor of a run that has not closed is legal
    # ------------------------------------------------------------------

    def test_a_slot_without_an_anchor_is_legal_while_its_run_has_not_closed(self):
        """A slot without an anchor is a slot of a run that has not closed.

        The premise is the real one: the reservation of a real run is
        committed and its recorder was never created, so the slot of that
        run is STARTING, it has no terminal anchor and the history holds
        no terminal of that run at all.

        A slot without an anchor is legal while the reservation of that
        slot is **proved**: the status reports the block of the run in
        flight, it carries **no** list of history problems at all, and the
        authority is not executable.

        The three other shapes of that old matrix are not built here any
        more: an authority without a slot, a run whose child came back and
        a run whose end cannot be confirmed each have their own case, and
        the mapping is in the OWN report.  A shape is never built on top
        of an unresolved one, and a slot that the history never reserved
        is a broken relation and not a legal shape.
        """
        self.run_that_reserved_its_slot_and_never_started_a_child()
        # The history of that authority holds the reservation of the run and
        # no terminal of it: the end of that run is not confirmed.
        records = run_delivery.read_journal(self.authority)
        reservations = [record for record in records
                        if record.get("action") == "run-starting"]
        self.assertEqual(len(reservations), 1,
                         "the run was really reserved once: %s" % records)
        terminals = [record for record in records
                     if record.get("action") in ("run-terminal", "run-no-child")]
        self.assertEqual(terminals, [],
                         "the history holds no terminal of that run: %s" % records)
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the authority is blocked by the run in flight: %s" % status)
        self.assertEqual(status.get("blocked_reason"), "RUN_IN_FLIGHT",
                         "the block of that run is named: %s" % status)
        # The absence of the anchor is not a broken history at all: the
        # list of the problems of the history is empty and not merely free
        # of one wording.
        self.assertEqual(status.get("history_problems"), None,
                         "the absence of the anchor is not a broken history: %s" % status)
        problems = status.get("history_problems") or []
        self.assertFalse(any("the anchor of its terminal" in problem
                             for problem in problems),
                         "no anchor is missing: %s" % problems)
        self.assertFalse(any("the slot of a run that closed" in problem
                             for problem in problems),
                         "the run has not closed: %s" % problems)
        self.assertFalse(any("the reservation of the current slot" in problem
                             for problem in problems),
                         "the reservation of that slot is proved: %s" % problems)

    def test_an_authority_without_a_slot_has_no_missing_anchor(self):
        """An authority without a slot has no anchor to miss.

        The premise is an authority that really committed one event and
        that holds **no** slot at all: there is no run in it and no run
        that has not closed.  The status of that authority carries **no**
        list of history problems and the authority is not executable.
        """
        state = run_delivery.read_authority_state(self.authority) \
            or run_delivery.initial_state()
        state["slot"] = None
        state["phase"] = "TERMINAL"
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY"
        state["bound_release_sha256"] = self.release_sha
        state["bound_owner_task"] = self.owner_task
        state["generation"] = 1
        run_delivery.commit_event(self.authority, state, "seed-no-slot")
        records = run_delivery.read_journal(self.authority)
        terminals = [record for record in records
                     if record.get("action") in ("run-terminal", "run-no-child")]
        self.assertEqual(terminals, [],
                         "the history holds no terminal: %s" % records)
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertNotEqual(status.get("admission"), "READY",
                            "the authority is not executable: %s" % status)
        self.assertEqual(status.get("history_problems"), None,
                         "an authority without a slot has no broken history: %s" % status)

    def test_a_running_slot_without_an_anchor_is_legal_while_its_run_has_not_closed(self):
        """A run whose child came back is a slot of a run that has not closed.

        The premise is the real one: a real run starts, its recorder is
        really created, its child really comes back and the owner is
        really waiting for it.  The slot of that run is RUNNING, it has no
        terminal anchor and the history holds no terminal of that run.

        The status of that authority carries **no** list of history
        problems and the authority is not executable: the run in flight
        holds it.  The owner waits for its child exactly once, the gate of
        that wait is released and the thread of the run is joined before
        this case ends, and nothing of the run in flight is changed while
        it is observed.
        """
        gate = threading.Event()
        running_persisted = threading.Event()
        self.fake.wait_gate = gate
        real_commit = run_delivery.commit_event

        def commit_and_signal(authority, new_state, action, detail=None, proof=None,
                              terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                                 terminal_anchor, expected_promises)
            if action == "run-running":
                running_persisted.set()
            return result

        holder = {}

        def worker():
            try:
                holder["result"] = run_delivery.command_run(self.run_args())
            except run_delivery.AdmissionError as error:
                holder["result"] = {"status": "REJECTED", "reason": error.reason}
            except Exception as error:
                holder["error"] = repr(error)

        with mock.patch.object(run_delivery, "commit_event", commit_and_signal):
            thread = threading.Thread(target=worker, daemon=True)
            thread.start()
            try:
                self.assertTrue(running_persisted.wait(20),
                                "the run must reach a persisted RUNNING state")
                # The owner really waits for its child there: the running
                # transaction released the authority lock before that point,
                # so the status of the authority is a stable snapshot.
                self.assertTrue(self.fake.wait_entered.wait(20),
                                "the owner must reach the wait of its child")
                state = self.state()
                slot = state.get("slot") or {}
                self.assertEqual(slot.get("phase"), "RUNNING",
                                 "the slot of that run is in flight: %s" % state)
                self.assertIsNone(slot.get("terminal"),
                                  "the slot of a run in flight has no anchor: %s" % state)
                records = run_delivery.read_journal(self.authority)
                terminals = [record for record in records
                             if record.get("action") in ("run-terminal", "run-no-child")]
                self.assertEqual(terminals, [],
                                 "the history holds no terminal of that run: %s" % records)
                code, status = self.cli("status")
                self.assertEqual(code, 0, "the status reports the authority: %s" % status)
                self.assertEqual(status.get("admission"), "BLOCKED",
                                 "the authority is blocked by the run in flight: %s" % status)
                self.assertEqual(status.get("blocked_reason"), "RUN_IN_FLIGHT",
                                 "the block of that run is named: %s" % status)
                self.assertEqual(status.get("history_problems"), None,
                                 "the absence of the anchor is not a broken history: %s"
                                 % status)
            finally:
                # The gate is released and the thread is joined: the owner
                # waits for its child exactly once and the run really ends.
                gate.set()
                thread.join(20)
        self.assertFalse(thread.is_alive(), "the worker thread must be finished")
        self.assertIsNone(holder.get("error"),
                          "the background run raised: %s" % holder.get("error"))
        self.assertEqual(self.fake.waits, 1,
                         "the owner waited for its child exactly once: %s" % self.fake.waits)

    # ------------------------------------------------------------------
    # P064-01: the run id of a ticket may be used again by a later
    # generation
    # ------------------------------------------------------------------

    def test_a_run_id_that_an_older_no_child_used_may_run_again_in_a_later_generation(self):
        """The run id of a ticket may be used again by a later generation.

        The premise is a real authority and three real tickets, each of
        them a file of its own with its own state root and its own
        capture.  The file of a ticket is written once and is never
        written again by a later ticket.  The run of the first ticket
        never started a child, so the producer committed a no child event
        for it and the slot of that run holds its anchor.  The second
        ticket takes the authority and its run really replaces the slot.
        The third ticket is a higher generation that uses the **same run
        id** as the first one with a new capture: its run must really
        start, really wait once and really publish.

        The no child event of the older generation is not the terminal of
        that new run: the reservation of the new run is what says which
        run the slot holds, and the older event belongs to an older
        reservation.
        """
        # The first ticket: a real run that never starts a child.  Every
        # ticket is a file of its own: the file of a ticket is written once
        # and is never written again by a later ticket.
        ticket_a_path = self.root / "TICKET_A.json"
        self.release_path = ticket_a_path
        first = self.make_a_legal_ticket("PROC0_TEST_TICKET_A", 1, "run-a", "capture-a",
                                          "ticket-a")
        self.write_release(first)
        ticket_a_sha = self.release_sha
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never had a child: %s" % payload)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the reason of that run is named: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("resource_status"), "NO_CHILD",
                         "the slot holds the resource of that run: %s" % state)
        self.assertTrue(slot.get("terminal"),
                        "the slot holds the anchor of that no child event: %s" % state)
        self.assertEqual(self.fake.waits, 0,
                         "no child means no wait: %s" % self.fake.waits)
        self.assertEqual(len(self.fake.calls), 0,
                         "no child means no recorder: %s" % self.fake.calls)
        code, status = self.cli("status")
        self.assertNotEqual(status.get("admission"), "READY",
                            "the authority is blocked by that run: %s" % status)
        self.assertFalse(any("the anchor of its terminal" in problem
                             for problem in (status.get("history_problems") or [])),
                         "the anchor of the slot is valid: %s" % status)
        # The second ticket: a later generation that really replaces the slot.
        # Its file is its own and the file of the first ticket is not
        # touched again.
        ticket_b_path = self.root / "TICKET_B.json"
        self.release_path = ticket_b_path
        second = self.make_a_legal_ticket("PROC0_TEST_TICKET_B", 2, "run-b", "capture-b",
                                           "ticket-b")
        self.write_release(second)
        ticket_b_sha = self.release_sha
        code, payload = self.cli("rebind")
        self.assertEqual(code, 0, "the second ticket takes the authority: %s" % payload)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-b")
        self.assertEqual(code, 0, "the run of the second ticket really publishes: %s" % payload)
        self.assertTrue(payload.get("admitted"),
                        "the run of the second ticket is admitted: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("run_id"), "run-b",
                         "the slot is the one of the second run: %s" % state)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waited once for the returned child: %s" % self.fake.waits)
        # The third ticket: a higher generation that uses the run id of the
        # first ticket again, with a capture and a file of its own.
        ticket_c_path = self.root / "TICKET_C.json"
        self.release_path = ticket_c_path
        third = self.make_a_legal_ticket("PROC0_TEST_TICKET_C", 3, "run-a", "capture-c",
                                          "ticket-c")
        self.write_release(third)
        ticket_c_sha = self.release_sha
        code, payload = self.cli("rebind")
        self.assertEqual(code, 0, "the third ticket takes the authority: %s" % payload)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0,
                         "the run of the reused run id really publishes: %s" % payload)
        self.assertTrue(payload.get("admitted"),
                        "the run of the reused run id is admitted: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("run_id"), "run-a",
                         "the slot is the one of that run: %s" % state)
        self.assertEqual(slot.get("publication"), "COMMITTED",
                         "the run of the reused run id really published: %s" % state)
        self.assertEqual(self.fake.waits, 2,
                         "the owner waited once for each returned child: %s" % self.fake.waits)
        # The capture of the first ticket was never written: the child of
        # that run never started, and the capture of the third ticket is a
        # file of its own.
        self.assertFalse((self.recorder_dir / "capture-a.exit").exists(),
                         "the capture of the first ticket was never written")
        self.assertTrue((self.recorder_dir / "capture-c.exit").exists(),
                        "the capture of the third ticket is its own: %s"
                        % sorted(p.name for p in self.recorder_dir.glob("capture-*")))
        # The three tickets are three files of their own and none of them was
        # written again by a later ticket: their digests are the frozen ones.
        self.assertEqual(sha256_of(ticket_a_path), ticket_a_sha,
                         "the file of the first ticket was never written again")
        self.assertEqual(sha256_of(ticket_b_path), ticket_b_sha,
                         "the file of the second ticket was never written again")
        self.assertEqual(sha256_of(ticket_c_path), ticket_c_sha,
                         "the file of the third ticket was never written again")
        self.assertEqual(len({ticket_a_path, ticket_b_path, ticket_c_path}), 3,
                         "the three tickets are three files of their own")

    def test_a_late_cancel_of_a_no_child_run_is_kept_and_proved(self):
        """A late cancellation of a run that never had a child is kept and proved.

        The premise is a real run that never started a child: the
        producer committed a slim no child terminal for it and the slot of
        that run holds its anchor.  The owner asks for a cancellation
        after that terminal and the authority really records it.

        The slim no child terminal carries no owner of its own, so the
        owner of that request is not proved by the terminal and it is not
        refused for it: a limit of the facts is not a broken fact.  The
        request that the authority keeps is still the request of the
        event that it names, and the history of that authority has no
        problem at all: the CLI reports the problems of a history only
        when there are some, so the absence of that key is the proof, and
        the effective admission stays BLOCKED for the reason of that run
        and never becomes UNKNOWN.
        """
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never had a child: %s" % payload)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the reason of that run is named: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("resource_status"), "NO_CHILD",
                         "the slot holds the resource of that run: %s" % state)
        terminal = slot.get("terminal") or {}
        self.assertTrue(terminal.get("event_id"),
                        "the slot holds the anchor of that no child event: %s" % state)
        code, payload = self.cli("request-cancel", "--run-id", "run-a")
        self.assertEqual(code, 0, "the late cancellation is recorded: %s" % payload)
        self.assertEqual(payload.get("result"), "ALREADY_TERMINAL",
                         "the late cancellation of that terminal is recorded: %s" % payload)
        state = self.state()
        requests = state.get("late_cancel_requests") or []
        self.assertEqual(len(requests), 1,
                         "the authority keeps the one request: %s" % requests)
        self.assertEqual(requests[0].get("run_id"), "run-a",
                         "the request names the run: %s" % requests[0])
        self.assertEqual(requests[0].get("terminal_event_id"), terminal.get("event_id"),
                         "the request names the anchor of the terminal: %s" % requests[0])
        self.assertEqual(requests[0].get("terminal_sequence"), terminal.get("sequence"),
                         "the request names the sequence of the terminal: %s" % requests[0])
        self.assertEqual(requests[0].get("event_id"), state.get("event_id"),
                         "the request names its own event: %s" % requests[0])
        self.assertEqual(requests[0].get("owner_task"), self.owner_task,
                         "the request keeps the owner that asked for it: %s" % requests[0])
        # The history of that authority is proved: the slim terminal names
        # no owner and the request is not refused for a fact that the
        # history does not carry.  The CLI reports the problems of the
        # history **only when there are some** (`run-delivery.py`: the key
        # is set inside the branch of a snapshot that carries problems), so
        # the absence of that key is the proof that the new gate did not
        # refuse this request.  The effective admission stays BLOCKED for
        # the reason of that run and never becomes UNKNOWN.
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status is read only and it succeeds")
        self.assertEqual(status.get("status"), "OK",
                         "the status of that authority is not a refusal: %s" % status)
        self.assertNotIn("history_problems", status,
                         "the CLI reports the problems of the history only when there "
                         "are some: %s" % status)
        self.assertNotIn("state_error", status,
                         "the state of that authority was really read: %s" % status)
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the authority is blocked by the run that never had a child "
                         "and the new gate did not turn it unknown: %s" % status)
        self.assertEqual(status.get("blocked_reason"), "POPEN_FAILED_NO_CHILD",
                         "the block is the reason of that run: %s" % status)
        self.assertEqual(status.get("state_admission"), "BLOCKED",
                         "the raw fact of the state stays visible: %s" % status)
        self.assertFalse(status.get("pending_audit"),
                         "no pending audit is left behind: %s" % status)

    def run_with_a_current_slot_that_is_broken(self, mutate, mutate_journal=None,
                                               tripwire=True):
        """One real run whose current slot is broken in the publication window.

        The premise is the real one: the terminal is committed, a **legal**
        late cancellation of the same anchor stands between the terminal and
        the publication, the receipt of the run is really written and its
        first digest after that write is really verified against the digest
        of the producer.  Only then, in the window between that
        verification and the publication lock, the given mutation breaks
        the **current slot** of the authority.  Nothing else changes: the
        journal, the head, the late requests, the anchor, the receipt and
        the six original pieces stay exactly as they were.

        With ``mutate_journal`` the **reservation** of the run is broken in
        that same window instead: the given mutation receives the detail of
        the committed ``run-starting`` of this run and may change it.  Only
        that detail changes: the sequence, the previous head, the event id
        and the head of the authority keep their values and the journal
        stays continuous.  The broken journal is the one that the tested
        run really reads, and the cleanup restores the journal of the
        fixture afterwards.

        The reader of the artefacts of the run is a tripwire: if the
        publication ever reaches it, the run fails instead of hiding the
        order of the refusals.  The refusals themselves are reported.
        With ``tripwire`` off the reader only **counts** the reads of the
        artefacts of the run: that is the control of the probe, the run
        that is not broken really reads them and really publishes.

        The evidence of the tested run is collected **before** the
        cleanup: the bytes that the run really left on the disk are read
        and kept, and only then is the authority restored, so that a run
        that wrote something cannot hide behind that restore.  The cleanup
        restores the state and the journal of the authority and the
        fixture stays consistent.
        """
        real_receipt = run_delivery._write_receipt
        real_sha = run_delivery.sha256_file
        real_json = run_delivery.read_json_and_digest_constrained
        observed = {"reads": [], "tripwire": False, "injected": 0,
                    "first_sha": None, "producer_sha": None, "receipt_path": None,
                    "original_state": None, "original_journal": None,
                    "preinject_receipt": None, "injected_state": None,
                    "injected_journal": None,
                    "after_run_state": None, "after_run_journal": None,
                    "after_run_receipt": None}
        window = {"open": False}
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        state_path = self.authority / run_delivery.STATE_FILENAME

        def is_an_artefact_of_the_run(path):
            """The paths of the run that are not the control plane.

            The state and the journal of the authority are the control
            plane of this read: they are not the artefacts of the run and
            their reads are not counted.
            """
            text = str(path)
            if text.startswith(str(self.authority) + os.sep):
                return False
            if text.startswith(str(self.recorder_dir) + os.sep):
                return True
            return text.startswith(str(self.state_root) + os.sep)

        def counted_sha(path):
            if window["open"] and is_an_artefact_of_the_run(path):
                observed["reads"].append("sha256_file " + str(path))
                observed["tripwire"] = True
                if tripwire:
                    raise RuntimeError("the artefact reader was reached")
            digest = real_sha(path)
            if observed["producer_sha"] is not None and observed["first_sha"] is None \
                    and str(path) == observed["receipt_path"]:
                # The first read of the receipt after its write is the legal
                # verification of the digest of the producer: the slot is
                # broken **after** it and the publication phase starts here.
                observed["first_sha"] = digest
                observed["original_state"] = state_path.read_bytes()
                observed["original_journal"] = journal_path.read_bytes()
                observed["preinject_receipt"] = Path(
                    observed["receipt_path"]).read_bytes()
                state = json.loads(observed["original_state"].decode("utf-8"))
                slot = state.get("slot") or {}
                mutate(slot)
                state["slot"] = slot
                state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
                # The baseline of the comparison of the tested run: the
                # state **after** the mutation, with the broken field and
                # nothing else.  The tested run must leave exactly this
                # state on the disk.
                observed["injected_state"] = state_path.read_bytes()
                if mutate_journal is not None:
                    # The reservation of this run is broken in the journal
                    # of the authority: only the detail of the committed
                    # run-starting changes and every other line of the
                    # journal keeps its bytes, so the prefix stays
                    # continuous and the head does not move.
                    lines = journal_path.read_text().splitlines(True)
                    broken = []
                    changed = False
                    for line in lines:
                        if not line.strip() or changed:
                            broken.append(line)
                            continue
                        record = json.loads(line)
                        if record.get("action") == "run-starting":
                            detail = dict(record.get("detail") or {})
                            mutate_journal(detail)
                            record = dict(record)
                            record["detail"] = detail
                            line = json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                            changed = True
                        broken.append(line)
                    journal_path.write_text("".join(broken))
                    observed["injected_journal"] = journal_path.read_bytes()
                observed["injected"] += 1
                window["open"] = True
            return digest

        def counted_json(path, base=None, pin=False):
            if window["open"] and is_an_artefact_of_the_run(path):
                observed["reads"].append("read_json_and_digest_constrained " + str(path))
                observed["tripwire"] = True
                if tripwire:
                    raise RuntimeError("the receipt reader was reached")
            return real_json(path, base=base, pin=pin)

        def receipt_after_a_legal_late_cancel(*args, **kwargs):
            # The legal late cancellation of the same anchor stands between
            # the terminal and the publication: the run really commits it.
            cancel_args = argparse.Namespace(
                release=str(self.release_path),
                expected_release_sha256=self.release_sha,
                owner_task=self.owner_task, run_id="run-a")
            result = run_delivery.command_request_cancel(cancel_args)
            self.assertEqual(result.get("result"), "ALREADY_TERMINAL",
                             "the late cancellation is recorded: %s" % result)
            path, digest = real_receipt(*args, **kwargs)
            observed["receipt_path"] = str(path)
            observed["producer_sha"] = digest
            return path, digest

        code = None
        payload = None
        raised = None
        try:
            with mock.patch.object(run_delivery, "_write_receipt",
                                   receipt_after_a_legal_late_cancel), \
                    mock.patch.object(run_delivery, "sha256_file", counted_sha), \
                    mock.patch.object(run_delivery, "read_json_and_digest_constrained",
                                      counted_json):
                code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        except BaseException as error:
            raised = error
        finally:
            # The counting window is closed and the facts of the run are
            # collected **before** the cleanup: the evidence of the tested
            # path is what the run really left on the disk, never what the
            # cleanup restores.  An unexpected failure is preserved as well
            # and it is never hidden behind a restore.
            window["open"] = False
            if observed["original_state"] is not None:
                observed["after_run_state"] = state_path.read_bytes()
                observed["after_run_journal"] = journal_path.read_bytes()
                if observed["receipt_path"] is not None:
                    observed["after_run_receipt"] = Path(
                        observed["receipt_path"]).read_bytes()
            # The cleanup restores the authority: the fixture stays the one
            # that the real run left behind.
            if observed["original_state"] is not None:
                state_path.write_bytes(observed["original_state"])
                journal_path.write_bytes(observed["original_journal"])
        if raised is not None:
            raise raised
        observed["code"] = code
        observed["payload"] = payload
        return observed

    def assert_the_publication_refused_the_broken_slot(self, observed, reason, named,
                                                        injected_journal=None):
        """The publication refused the broken slot before it read an artefact.

        Every fact below comes from the bytes that the **tested run**
        really left on the disk: they were collected before the cleanup
        restored the authority, so a run that wrote something cannot hide
        behind that restore.  The fixture itself is checked apart, and its
        consistency is never the proof that the tested run wrote nothing.

        With ``injected_journal`` the journal that the injection really
        left behind is the baseline of the journal: the broken
        reservation stays broken in the journal of the tested run and the
        tested run is never asked to restore it.
        """
        payload = observed["payload"]
        self.assertEqual(observed["code"], 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                             "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], reason,
                         "the refusal names the broken relation: %s" % payload["publish_error"])
        problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
        if named is not None:
            self.assertTrue(any(named in problem for problem in problems),
                            "the broken fact is named: %s" % problems)
        # The window really opened and the artefact reader was never reached.
        self.assertEqual(observed["injected"], 1,
                         "the slot was broken exactly once: %s" % observed)
        self.assertEqual(observed["first_sha"], observed["producer_sha"],
                         "the first digest of the receipt is the digest of the producer: %s"
                         % observed)
        self.assertEqual(observed["reads"], [],
                         "no artefact of the run is read below the refusal: %s"
                         % observed["reads"])
        self.assertFalse(observed["tripwire"],
                         "the artefact reader was never reached: %s" % observed["reads"])
        # The facts of the tested run are read from the bytes that the run
        # left on the disk, never from the bytes that the cleanup restored
        # and never through a reader that would refuse a broken state.
        after_state = observed["after_run_state"]
        after_journal = observed["after_run_journal"]
        self.assertIsNotNone(after_state,
                              "the state of the tested run was collected")
        self.assertIsNotNone(after_journal,
                              "the journal of the tested run was collected")
        # The tested run wrote nothing to the state: it is the state that
        # the injection left behind, byte for byte.  The broken field is
        # still the broken one: a run that repaired it would have written.
        self.assertEqual(after_state, observed["injected_state"],
                         "the tested run wrote no state byte: %s"
                         % json.loads(after_state.decode("utf-8")))
        # The tested run wrote nothing to the journal: it is the journal of
        # the run before the injection, byte for byte.  When the injection
        # broke the reservation, the journal of the tested run is the
        # broken one and the tested run is never asked to restore it.
        expected_journal = observed["original_journal"] if injected_journal is None \
            else injected_journal
        self.assertEqual(after_journal, expected_journal,
                         "the tested run wrote no journal byte")
        records = [json.loads(line) for line in
                   after_journal.decode("utf-8").splitlines() if line.strip()]
        actions = [record.get("action") for record in records]
        self.assertNotIn("run-admitted", actions,
                         "no admission event is written: %s" % actions)
        state = json.loads(after_state.decode("utf-8"))
        injected = json.loads(observed["injected_state"].decode("utf-8"))
        self.assertNotEqual(state.get("admission"), "READY",
                            "the authority is not published: %s" % state)
        self.assertFalse(state.get("pending_audit"),
                         "no pending write is left behind: %s" % state)
        self.assertIsNone(state.get("write_lease"),
                          "no write lease is left behind: %s" % state)
        self.assertEqual(state.get("committed_head"), injected.get("committed_head"),
                         "the committed head did not move")
        # The receipt of the run is the very same bytes.
        self.assertIsNotNone(observed["preinject_receipt"],
                              "the receipt of the run was really written")
        self.assertIsNotNone(observed["after_run_receipt"],
                              "the receipt of the run was collected after the run")
        self.assertEqual(observed["after_run_receipt"], observed["preinject_receipt"],
                         "the receipt of the run was not changed")
        # The terminal of that run is still the one record of the journal.
        terminals = [record for record in records
                     if record.get("action") == "run-terminal"]
        self.assertEqual(len(terminals), 1,
                         "the terminal of that run is still the one record: %s" % records)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s"
                         % self.fake.waits)
        # The fixture is restored: that is a fact of the fixture and it is
        # **not** the proof that the tested run wrote nothing.
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        self.assertEqual(state_path.read_bytes(), observed["original_state"],
                         "the fixture restored the state of the authority")
        self.assertEqual(journal_path.read_bytes(), observed["original_journal"],
                         "the fixture restored the journal of the authority")

    def run_with_a_broken_slot_at_the_actual_append(self, generation):
        """One real run whose slot is broken in the window of the append.

        The premise is the real one: the terminal is committed, the
        receipt is really written, the epoch is really compared and the
        first read of the publication passes.  Only then, in the window
        between that first read and the **actual append**, is the state
        that is on the disk broken: the generation of the current slot
        takes the given value while the candidate of the transaction stays
        a legal integer.

        The real commit reads the authority again and it refuses: the
        earliest gate that it reaches is the comparison of the slot that is
        on the disk with the candidate of the transaction, because a
        boolean is not the integer one.  No pending write, no staged state,
        no admitted event, no ready authority, no new lease and no new head
        or event.  The facts are collected from the bytes that the run
        really left on the disk, before the fixture is restored.
        """
        real_commit = run_delivery.commit_event
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        receipt_path = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        observed = {"original_state": None, "broken_state": None,
                    "original_journal": None, "broken_journal": None,
                    "original_receipt": None, "after_run_receipt": None}

        def commit_with_a_broken_slot(authority, new_state, action, detail=None,
                                       proof=None, terminal_anchor=None,
                                       expected_promises=None):
            if action == "run-admitted":
                # Only the state on the disk is broken.  The candidate of
                # this transaction is the legal one that the run built.
                original = state_path.read_bytes()
                observed["original_state"] = original
                observed["original_journal"] = journal_path.read_bytes()
                # The receipt of that run is already written when the
                # publication appends: its bytes are the baseline of the
                # proof that the refused append did not touch it.
                if receipt_path.is_file():
                    observed["original_receipt"] = receipt_path.read_bytes()
                broken = json.loads(original.decode("utf-8"))
                slot = broken.get("slot") or {}
                slot["generation"] = generation
                broken["slot"] = slot
                state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
                observed["broken_state"] = state_path.read_bytes()
                observed["broken_journal"] = journal_path.read_bytes()
            return real_commit(authority, new_state, action, detail, proof,
                               terminal_anchor, expected_promises)

        try:
            with mock.patch.object(run_delivery, "commit_event",
                                   commit_with_a_broken_slot):
                code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
            # The facts of the run are collected before the cleanup.
            observed["code"] = code
            observed["payload"] = payload
            observed["after_run_state"] = state_path.read_bytes()
            observed["after_run_journal"] = journal_path.read_bytes()
            if receipt_path.is_file():
                observed["after_run_receipt"] = receipt_path.read_bytes()
        finally:
            if observed["original_state"] is not None:
                state_path.write_bytes(observed["original_state"])
                journal_path.write_bytes(observed["original_journal"])
        return observed

    def assert_the_broken_slot_refused_the_actual_append(self, observed):
        """The real append refused the slot that it read from the disk.

        The **earliest** reachable gate is the one that compares the slot
        that is on the disk with the candidate of the transaction: the
        candidate keeps the legal integer and the slot on the disk carries
        a boolean, and a boolean is not the integer one.  The anchor gate
        comes after it and is not reached here; the anchor gate of the
        same relation is proved by the stable state entry of the handoff
        suite, and this case does not claim it.
        """
        payload = observed["payload"]
        self.assertEqual(observed["code"], 2, "the publication is refused: %s" % payload)
        self.assertIsNotNone(payload.get("publish_error"),
                             "the publication failed: %s" % payload)
        self.assertEqual(payload["publish_error"]["reason"], "SLOT_IDENTITY_MISMATCH",
                         "the broken slot is refused: %s" % payload["publish_error"])
        detail = payload["publish_error"].get("detail") or {}
        self.assertEqual(detail.get("authoritative_run_id"), "run-a",
                         "the slot of the disk names that run: %s" % detail)
        self.assertEqual(detail.get("given_run_id"), "run-a",
                         "the candidate names that run: %s" % detail)
        observation = detail.get("commit_observation") or {}
        commit = observation.get("commit") or {}
        self.assertEqual(commit.get("outcome"), "NOT_COMMITTED",
                         "the transaction did not commit: %s" % observation)
        self.assertEqual(commit.get("replacement"), "NOT_REPLACED",
                         "the state of the disk was not replaced: %s" % observation)
        self.assertEqual(commit.get("durability"), "NOT_PROVEN",
                         "the durability was never proven: %s" % observation)
        self.assertEqual(commit.get("reason"), "SLOT_IDENTITY_MISMATCH",
                         "the refusal owns the reason: %s" % observation)
        # The state that the run really left is the broken one: nothing was
        # staged, nothing was admitted and no head moved.
        self.assertEqual(observed["after_run_state"], observed["broken_state"],
                         "the refused append wrote no state byte")
        self.assertEqual(observed["after_run_journal"], observed["broken_journal"],
                         "the refused append wrote no journal byte")
        state = json.loads(observed["after_run_state"].decode("utf-8"))
        broken = json.loads(observed["broken_state"].decode("utf-8"))
        self.assertFalse(state.get("pending_audit"),
                         "no pending write is left behind: %s" % state)
        self.assertIsNone(state.get("write_lease"),
                          "no write lease is left behind: %s" % state)
        self.assertEqual(state.get("committed_head"), broken.get("committed_head"),
                         "the committed head did not move")
        self.assertNotEqual(state.get("admission"), "READY",
                            "the authority is not published: %s" % state)
        records = [json.loads(line) for line in
                   observed["after_run_journal"].decode("utf-8").splitlines() if line.strip()]
        actions = [record.get("action") for record in records]
        self.assertNotIn("run-admitted", actions,
                         "no admission event is written: %s" % actions)
        self.assertIn("run-terminal", actions,
                      "the terminal of that run stays: %s" % actions)
        receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        # The receipt of that run is the very same bytes: the baseline was
        # taken at the injection point and the state after the run was taken
        # before the fixture was restored.
        self.assertIsNotNone(observed["original_receipt"],
                              "the receipt of that run was written before the append")
        self.assertIsNotNone(observed["after_run_receipt"],
                              "the receipt of that run was collected after the run")
        self.assertEqual(observed["after_run_receipt"], observed["original_receipt"],
                         "the refused append did not touch the receipt of that run")
        self.assertTrue(receipt.is_file(),
                        "the receipt of that run stays: %s" % payload)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s"
                         % self.fake.waits)

    def test_a_publication_of_a_slot_whose_generation_is_a_boolean_is_refused_at_the_append(self):
        """The actual append refuses the slot whose generation is a boolean.

        The premise is the real run: the terminal is committed, the receipt
        is written, the epoch is compared and the first read of the
        publication passes.  Only then is the state on the disk broken: the
        generation of the current slot becomes a boolean while the
        candidate of the transaction stays a legal integer.

        The real commit reads the authority again and it refuses the slot
        that it reads: nothing is staged, nothing is admitted, the head
        does not move and the owner waits exactly once.
        """
        observed = self.run_with_a_broken_slot_at_the_actual_append(True)
        self.assert_the_broken_slot_refused_the_actual_append(observed)

    def test_a_publication_of_a_slot_whose_generation_is_a_float_is_refused_at_the_append(self):
        """The actual append refuses the slot whose generation is a float.

        The premise is the real run: the terminal is committed, the receipt
        is written, the epoch is compared and the first read of the
        publication passes.  Only then is the state on the disk broken: the
        generation of the current slot becomes a float while the candidate
        of the transaction stays a legal integer.

        The real commit reads the authority again and it refuses the slot
        that it reads: nothing is staged, nothing is admitted, the head
        does not move and the owner waits exactly once.
        """
        observed = self.run_with_a_broken_slot_at_the_actual_append(1.0)
        self.assert_the_broken_slot_refused_the_actual_append(observed)

    def run_with_a_no_child_slot_that_is_broken(self, mutate):
        """A real run that never had a child, with one broken field.

        The premise is the real one: the producer cannot start the child,
        it commits the slim no child terminal and the slot of that run
        holds its anchor.  Only the field that the mutation touches is
        then broken; the binding, the generation of the authority, the
        journal, the head, the terminal anchor and every other field of
        the slot keep the value that the run really left them with.

        The three entries are called on that same state: the status, the
        write entry and a cancellation of the same owner.  The facts are
        collected from the bytes that the entries really left on the disk
        before the fixture is restored.
        """
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never had a child: %s" % payload)
        self.assertEqual(payload.get("reason"), "POPEN_FAILED_NO_CHILD",
                         "the reason of that run is named: %s" % payload)
        authority = self.authority
        state_path = authority / run_delivery.STATE_FILENAME
        journal_path = authority / run_delivery.JOURNAL_FILENAME
        receipt_path = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original_receipt = receipt_path.read_bytes() if receipt_path.is_file() else None
        broken = json.loads(original_state.decode("utf-8"))
        slot = broken.get("slot") or {}
        before_slot = dict(slot)
        mutate(slot)
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        observed = {"broken_state": state_path.read_bytes(),
                    "original_state": original_state,
                    "original_journal": original_journal,
                    "original_receipt": original_receipt,
                    "receipt_path": str(receipt_path),
                    "before_slot": before_slot,
                    "after_slot": dict(slot),
                    "run_code": code, "run_payload": payload}
        try:
            status = run_delivery.command_status(argparse.Namespace(
                release=str(self.release_path),
                expected_release_sha256=self.release_sha,
                owner_task=self.owner_task))
            observed["status"] = status
            observed["state_after_status"] = state_path.read_bytes()
            observed["journal_after_status"] = journal_path.read_bytes()
            observed["receipt_after_status"] = (
                receipt_path.read_bytes() if receipt_path.is_file() else None)
            observed["temp_after_status"] = self.temporary_files()
            refused = None
            lease = None
            try:
                lease = run_delivery.command_begin_write(argparse.Namespace(
                    release=str(self.release_path),
                    expected_release_sha256=self.release_sha,
                    owner_task=self.owner_task))
            except run_delivery.AdmissionError as error:
                refused = error
            observed["refused"] = refused
            observed["lease"] = lease
            observed["state_after_write"] = state_path.read_bytes()
            observed["journal_after_write"] = journal_path.read_bytes()
            observed["receipt_after_write"] = (
                receipt_path.read_bytes() if receipt_path.is_file() else None)
            observed["temp_after_write"] = self.temporary_files()
            cancel_refused = None
            cancel_result = None
            try:
                cancel_result = run_delivery.command_request_cancel(argparse.Namespace(
                    release=str(self.release_path),
                    expected_release_sha256=self.release_sha,
                    owner_task=self.owner_task, run_id="run-a"))
            except run_delivery.AdmissionError as error:
                cancel_refused = error
            observed["cancel_refused"] = cancel_refused
            observed["cancel_result"] = cancel_result
            observed["state_after_cancel"] = state_path.read_bytes()
            observed["journal_after_cancel"] = journal_path.read_bytes()
            observed["receipt_after_cancel"] = (
                receipt_path.read_bytes() if receipt_path.is_file() else None)
            observed["temp_after_cancel"] = self.temporary_files()
            # The rebind of a later ticket is refused as well: the broken
            # slot is the slot of that authority and no new binding may
            # grow on it.  The ticket is a file of its own, so the release
            # of the tested run is not touched.
            rebind_refused = None
            rebind_result = None
            ticket_path = self.root / "TICKET_B.json"
            ticket = self.make_a_legal_ticket("PROC0_TEST_TICKET_B", 2, "run-b",
                                              "capture-b", "ticket-b")
            ticket_path.write_text(json.dumps(ticket, indent=2, sort_keys=True))
            ticket_sha = sha256_of(ticket_path)
            try:
                rebind_result = run_delivery.command_rebind(argparse.Namespace(
                    release=str(ticket_path),
                    expected_release_sha256=ticket_sha,
                    owner_task=self.owner_task))
            except run_delivery.AdmissionError as error:
                rebind_refused = error
            observed["rebind_refused"] = rebind_refused
            observed["rebind_result"] = rebind_result
            observed["state_after_rebind"] = state_path.read_bytes()
            observed["journal_after_rebind"] = journal_path.read_bytes()
            observed["temp_after_rebind"] = self.temporary_files()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        return observed

    def temporary_files(self):
        """The temporary files of the authority that a transaction may leave.

        A staged state is written to a file of its own and it is replaced by
        the real one; a transaction that is refused before it writes
        anything leaves no such file behind.
        """
        if not self.authority.is_dir():
            return []
        return sorted(name for name in os.listdir(self.authority)
                      if name.startswith(".") and ".tmp-" in name)

    def assert_the_no_child_slot_of_another_shape_is_refused(self, observed, named,
                                                             cancel_reason):
        """Every entry refuses a slot whose own identity is not legal.

        The status is read only and it names the broken field of the slot.
        The write entry and the cancellation of the same owner are refused
        with the reason of the earliest gate that each of them really
        reaches, and neither of them writes one byte of the state or of the
        journal.  Every fact below is read from the bytes that the entries
        really left on the disk, collected before the fixture was restored.
        """
        status = observed["status"]
        self.assertEqual(status.get("admission"), "UNKNOWN",
                         "the broken history is not an executable authority: %s" % status)
        self.assertEqual(status.get("blocked_reason"), "AUTHORITY_HISTORY_UNRESOLVED",
                         "the broken history is named: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any(named in problem for problem in problems),
                        "the status names the broken field: %s" % problems)
        self.assertEqual(observed["state_after_status"], observed["broken_state"],
                         "the status wrote no state byte")
        self.assertEqual(observed["journal_after_status"], observed["original_journal"],
                         "the status wrote no journal byte")
        # The write entry is refused and it writes nothing at all.
        self.assertIsNotNone(observed["refused"],
                             "the write entry is refused: %s" % observed["lease"])
        self.assertEqual(observed["refused"].reason, "SLOT_ANCHOR_UNRESOLVED",
                         "the broken slot is refused: %s" % observed["refused"])
        self.assertEqual(observed["state_after_write"], observed["broken_state"],
                         "the refused write entry wrote no state byte")
        self.assertEqual(observed["journal_after_write"], observed["original_journal"],
                         "the refused write entry wrote no journal byte")
        self.assertEqual(observed["temp_after_write"], [],
                         "the refused write entry left no temporary file")
        # A cancellation of the same owner is refused as well: the late
        # request of a broken authority is never committed.
        self.assertIsNotNone(observed["cancel_refused"],
                             "the cancellation is refused: %s" % observed["cancel_result"])
        self.assertEqual(observed["cancel_refused"].reason, cancel_reason,
                         "the cancellation is refused by its earliest gate: %s"
                         % observed["cancel_refused"])
        self.assertEqual(observed["state_after_cancel"], observed["broken_state"],
                         "the refused cancellation wrote no state byte")
        self.assertEqual(observed["journal_after_cancel"], observed["original_journal"],
                         "the refused cancellation wrote no journal byte")
        self.assertEqual(observed["temp_after_cancel"], [],
                         "the refused cancellation left no temporary file")
        # The rebind of a later ticket is refused as well: no new binding
        # grows on a broken slot and nothing is written.
        self.assertIsNotNone(observed["rebind_refused"],
                             "the rebind is refused: %s" % observed["rebind_result"])
        self.assertEqual(observed["rebind_refused"].reason, "SLOT_ANCHOR_UNRESOLVED",
                         "the broken slot is refused: %s" % observed["rebind_refused"])
        self.assertEqual(observed["state_after_rebind"], observed["broken_state"],
                         "the refused rebind wrote no state byte")
        self.assertEqual(observed["journal_after_rebind"], observed["original_journal"],
                         "the refused rebind wrote no journal byte")
        self.assertEqual(observed["temp_after_rebind"], [],
                         "the refused rebind left no temporary file")
        state = json.loads(observed["state_after_cancel"].decode("utf-8"))
        broken_state = json.loads(observed["broken_state"].decode("utf-8"))
        self.assertEqual(state.get("late_cancel_requests") or [], [],
                         "no late request was committed: %s" % state)
        self.assertFalse(state.get("pending_audit"),
                         "no pending write is left behind: %s" % state)
        self.assertIsNone(state.get("write_lease"),
                          "no write lease is left behind: %s" % state)
        self.assertEqual(state.get("committed_head"), broken_state.get("committed_head"),
                         "the committed head did not move")
        self.assertEqual(state.get("sequence"), broken_state.get("sequence"),
                         "the state did not advance")
        # A run that never had a child never publishes and never receipts.
        self.assertIsNone(observed["original_receipt"],
                          "a run that never had a child produces no receipt")
        self.assertIsNone(observed["receipt_after_status"],
                          "the status wrote no receipt: %s" % observed["status"])
        self.assertIsNone(observed["receipt_after_write"],
                          "the write entry wrote no receipt")
        self.assertIsNone(observed["receipt_after_cancel"],
                          "the cancellation wrote no receipt")
        actions = [json.loads(line).get("action") for line in
                   observed["journal_after_cancel"].decode("utf-8").splitlines()
                   if line.strip()]
        self.assertNotIn("run-admitted", actions,
                         "no admission event is written: %s" % actions)
        self.assertNotIn("request-cancel-already-terminal", actions,
                         "no late request was committed: %s" % actions)

    def test_a_no_child_slot_whose_generation_is_a_boolean_is_refused(self):
        """A boolean is not the integer generation of that slot.

        The premise is the real one: the producer never started a child, it
        committed the slim no child terminal and the slot of that run holds
        its anchor.  Only the generation of that slot becomes a boolean: the
        binding, the generation of the authority, the journal, the head, the
        anchor and every other field of the slot keep the value that the run
        really left them with.

        The slim no child record carries no generation to compare the slot
        with and a terminal slot never walks the live generation check: the
        shape of the slot is the only place where that fact can be proved.
        The status names it, the write entry refuses it and the
        cancellation of the same owner commits no late request.
        """
        observed = self.run_with_a_no_child_slot_that_is_broken(
            lambda slot: slot.__setitem__("generation", True))
        self.assert_the_no_child_slot_of_another_shape_is_refused(
            observed, "the generation of the current slot is not a strict integer",
            "SLOT_ANCHOR_UNRESOLVED")

    def test_a_no_child_slot_whose_generation_is_a_float_is_refused(self):
        """A float is not the integer generation of that slot.

        The premise is the real one and only the generation of the slot of
        the run that never had a child becomes a float.  A float is not the
        integer one: the shape of the slot is refused before the slot is
        compared with anything, and the cancellation of the same owner
        commits no late request.
        """
        observed = self.run_with_a_no_child_slot_that_is_broken(
            lambda slot: slot.__setitem__("generation", 1.0))
        self.assert_the_no_child_slot_of_another_shape_is_refused(
            observed, "the generation of the current slot is not a strict integer",
            "SLOT_ANCHOR_UNRESOLVED")

    def test_a_no_child_slot_whose_generation_is_a_negative_integer_is_refused(self):
        """A negative generation is not the generation of a release.

        The premise is the real one and only the generation of the slot of
        the run that never had a child becomes a negative integer.  The
        generation of a release is a non negative integer and a negative one
        is refused with its own reason, which is not the reason of another
        type.
        """
        observed = self.run_with_a_no_child_slot_that_is_broken(
            lambda slot: slot.__setitem__("generation", -1))
        self.assert_the_no_child_slot_of_another_shape_is_refused(
            observed, "the generation of the current slot is negative",
            "SLOT_ANCHOR_UNRESOLVED")

    def test_a_no_child_slot_whose_generation_is_a_string_is_refused(self):
        """A string is not the integer generation of that slot.

        The premise is the real one and only the generation of the slot of
        the run that never had a child becomes a string.  The generation is
        one fact with one type: the string is never read as the integer that
        it spells.
        """
        observed = self.run_with_a_no_child_slot_that_is_broken(
            lambda slot: slot.__setitem__("generation", "1"))
        self.assert_the_no_child_slot_of_another_shape_is_refused(
            observed, "the generation of the current slot is not a strict integer",
            "SLOT_ANCHOR_UNRESOLVED")

    def test_a_no_child_slot_whose_run_id_is_null_is_refused(self):
        """A null run is not the run of that slot.

        The premise is the real one and only the run of the slot of the run
        that never had a child becomes null.  The slot carries its own
        identity and the anchor of that run names the run that it really
        closed: a null is a value of a fact and it is never read as the
        absence of that fact.
        """
        observed = self.run_with_a_no_child_slot_that_is_broken(
            lambda slot: slot.__setitem__("run_id", None))
        self.assert_the_no_child_slot_of_another_shape_is_refused(
            observed, "the run of the current slot is not an identifier of the approved syntax",
            "RUN_NOT_FOUND")

    def test_a_no_child_slot_whose_run_id_is_empty_is_refused(self):
        """An empty run is not the run of that slot.

        The premise is the real one and only the run of the slot of the run
        that never had a child becomes empty.  An empty name is not an
        identifier of the approved syntax and it is never read as one.
        """
        observed = self.run_with_a_no_child_slot_that_is_broken(
            lambda slot: slot.__setitem__("run_id", ""))
        self.assert_the_no_child_slot_of_another_shape_is_refused(
            observed, "the run of the current slot is not an identifier of the approved syntax",
            "RUN_NOT_FOUND")

    def test_a_no_child_slot_whose_run_id_is_not_an_identifier_is_refused(self):
        """A run of another syntax is not the run of that slot.

        The premise is the real one and only the run of the slot of the run
        that never had a child becomes a name that the approved syntax does
        not allow.  The rule of that syntax is the one that the release
        already applies to every run that it books: no new syntax is
        invented here.
        """
        observed = self.run_with_a_no_child_slot_that_is_broken(
            lambda slot: slot.__setitem__("run_id", "run id"))
        self.assert_the_no_child_slot_of_another_shape_is_refused(
            observed, "the run of the current slot is not an identifier of the approved syntax",
            "RUN_NOT_FOUND")

    def test_a_no_child_slot_of_a_legal_shape_is_accepted(self):
        """The legal shape of the slot of a run that never had a child.

        The premise is the real one: the producer never started a child, it
        committed the slim no child terminal and the slot of that run holds
        its anchor, its strict integer generation and its own run id.

        The healthy contract is the one that really is: the status reports
        the block of that run and it carries **no** list of history
        problems, a legal late cancellation of the same owner is really
        committed and the real write entry is granted a real lease.  A run
        that never had a child still publishes nothing: it has no receipt
        and no admission event.
        """
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never had a child: %s" % payload)
        self.assertEqual(payload.get("reason"), "POPEN_FAILED_NO_CHILD",
                         "the reason of that run is named: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("resource_status"), "NO_CHILD",
                         "the slot holds the resource of that run: %s" % state)
        self.assertEqual(slot.get("run_id"), "run-a",
                         "the slot holds the run of that call: %s" % state)
        self.assertTrue(run_delivery._is_strict_int(slot.get("generation")),
                        "the generation of the slot is a strict integer: %s" % state)
        self.assertGreaterEqual(slot.get("generation"), 0,
                                "the generation of the slot is not negative: %s" % state)
        self.assertTrue(slot.get("terminal"),
                        "the slot holds the anchor of that no child event: %s" % state)
        # The healthy status: the block of that run and no problem of the
        # history at all.
        status = run_delivery.command_status(argparse.Namespace(
            release=str(self.release_path),
            expected_release_sha256=self.release_sha,
            owner_task=self.owner_task))
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the authority is blocked by that run: %s" % status)
        self.assertEqual(status.get("blocked_reason"), "POPEN_FAILED_NO_CHILD",
                         "the block of that run is named: %s" % status)
        self.assertFalse(status.get("history_problems"),
                         "the healthy status carries no problem of the history: %s" % status)
        # A legal late cancellation of the same owner is really committed.
        result = run_delivery.command_request_cancel(argparse.Namespace(
            release=str(self.release_path),
            expected_release_sha256=self.release_sha,
            owner_task=self.owner_task, run_id="run-a"))
        self.assertEqual(result.get("result"), "ALREADY_TERMINAL",
                         "the late cancellation is recorded: %s" % result)
        state = self.state()
        self.assertEqual(len(state.get("late_cancel_requests") or []), 1,
                         "the authority keeps the one real request: %s" % state)
        # The real write entry is granted a real lease.
        lease = run_delivery.command_begin_write(argparse.Namespace(
            release=str(self.release_path),
            expected_release_sha256=self.release_sha,
            owner_task=self.owner_task))
        self.assertTrue(lease.get("write_lease"),
                        "the write entry is granted a lease: %s" % lease)
        state = self.state()
        self.assertIsNotNone(state.get("write_lease"),
                             "the lease is really written: %s" % state)
        # A run that never had a child never publishes and never receipts.
        receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
        self.assertFalse(receipt.exists(),
                         "a run that never had a child produces no receipt: %s" % receipt)
        actions = [record.get("action") for record in
                   run_delivery.read_journal(self.authority)]
        self.assertNotIn("run-admitted", actions,
                         "no admission event is written: %s" % actions)

    def test_a_rebind_keeps_the_older_but_legal_generation_of_a_no_child_slot(self):
        """A rebind does not make the older generation of the slot illegal.

        The premise is the real one: a run that never had a child committed
        the slim no child terminal and the slot of that run holds its
        anchor.  A later ticket of a higher generation takes the authority:
        the generation of the **authority** is the one of the new ticket and
        the slot keeps the generation of the run that really closed, which
        is older and still a strict integer.

        The shape of the slot is a fact of its own: the older generation is
        legal, the status reports no problem of the history, and the run of
        the new ticket really runs and really publishes.
        """
        ticket_a_path = self.root / "TICKET_A.json"
        self.release_path = ticket_a_path
        first = self.make_a_legal_ticket("PROC0_TEST_TICKET_A", 1, "run-a", "capture-a",
                                          "ticket-a")
        self.write_release(first)
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never had a child: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("generation"), 1,
                         "the slot holds the generation of that run: %s" % state)
        # The second ticket: a later generation that really takes the
        # authority.
        ticket_b_path = self.root / "TICKET_B.json"
        self.release_path = ticket_b_path
        second = self.make_a_legal_ticket("PROC0_TEST_TICKET_B", 2, "run-b", "capture-b",
                                           "ticket-b")
        self.write_release(second)
        code, payload = self.cli("rebind")
        self.assertEqual(code, 0, "the second ticket takes the authority: %s" % payload)
        state = self.state()
        self.assertEqual(state.get("generation"), 2,
                         "the authority carries the generation of the new ticket: %s" % state)
        self.assertEqual((state.get("slot") or {}).get("generation"), 1,
                         "the slot keeps the older generation of that run: %s" % state)
        status = run_delivery.command_status(argparse.Namespace(
            release=str(ticket_b_path),
            expected_release_sha256=self.release_sha,
            owner_task=self.owner_task))
        self.assertEqual(status.get("admission"), "READY",
                         "the older generation does not block the authority: %s" % status)
        self.assertFalse(status.get("history_problems"),
                         "the older generation is legal: %s" % status)
        # The run of the new ticket really runs and really publishes.
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-b")
        self.assertEqual(code, 0, "the run of the second ticket really publishes: %s" % payload)
        self.assertTrue(payload.get("admitted"),
                        "the run of the second ticket is admitted: %s" % payload)

    def run_that_reserved_its_slot_and_never_started_a_child(self):
        """A real run that reserved its slot and never started a child.

        The premise is the real one: the reservation of a real run is
        committed, so the slot of that run is STARTING, the authority is
        blocked for the run in flight and the owner keeps the
        responsibility of that run.  The recorder is never created: the
        start of the child fails with an ordinary error, which is not the
        no child case and never commits a terminal.

        The state that this leaves behind is read from the disk and not
        built by the test: the anchor of that slot is absent, the barrier
        of the transaction is released and the journal holds the
        reservation and no terminal at all.
        """
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=RuntimeError("the recorder could not be started")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never started a child: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("phase"), "STARTING",
                         "the slot of that run is in flight: %s" % state)
        self.assertIsNone(slot.get("terminal"),
                          "the slot of a run in flight has no anchor: %s" % state)
        self.assertEqual(state.get("phase"), "STARTING",
                         "the authority follows that live slot: %s" % state)
        self.assertEqual(state.get("admission"), "BLOCKED",
                         "the authority is blocked by the run in flight: %s" % state)
        self.assertEqual(state.get("blocked_reason"), "RUN_IN_FLIGHT",
                         "the block of that run is named: %s" % state)
        self.assertFalse((self.authority / run_delivery.LOCK_FILENAME).exists(),
                         "the barrier of that transaction is released")
        actions = [record.get("action") for record in
                   run_delivery.read_journal(self.authority)]
        self.assertIn("run-starting", actions,
                      "the reservation of that run is committed: %s" % actions)
        self.assertNotIn("run-terminal", actions,
                         "no terminal was committed for that run: %s" % actions)
        self.assertNotIn("run-no-child", actions,
                         "no no child terminal was committed either: %s" % actions)
        self.assertEqual(self.fake.waits, 0,
                         "no child means no wait: %s" % self.fake.waits)
        return state

    def run_with_a_live_slot_that_is_broken(self, mutate):
        """A real run in flight whose slot carries one broken field.

        The premise is the real one: the reservation of a real run is
        committed and its recorder was never created, so the slot of that
        run is STARTING and it has **no terminal anchor**.  Only the field
        that the mutation touches is broken; the binding, the generation of
        the authority, the journal, the head and every other field of the
        slot keep the value that the run really left them with.

        The entries are called on that same state and the facts are
        collected from the bytes that the entries really left on the disk
        before the fixture is restored.
        """
        self.run_that_reserved_its_slot_and_never_started_a_child()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken = json.loads(original_state.decode("utf-8"))
        slot = broken.get("slot") or {}
        mutate(slot)
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        observed = {"broken_state": state_path.read_bytes(),
                    "original_state": original_state,
                    "original_journal": original_journal}
        try:
            observed["status"] = run_delivery.command_status(argparse.Namespace(
                release=str(self.release_path),
                expected_release_sha256=self.release_sha,
                owner_task=self.owner_task))
            observed["state_after_status"] = state_path.read_bytes()
            observed["journal_after_status"] = journal_path.read_bytes()
            cancel_refused = None
            cancel_result = None
            try:
                cancel_result = run_delivery.command_request_cancel(argparse.Namespace(
                    release=str(self.release_path),
                    expected_release_sha256=self.release_sha,
                    owner_task=self.owner_task, run_id="run-a"))
            except run_delivery.AdmissionError as error:
                cancel_refused = error
            observed["cancel_refused"] = cancel_refused
            observed["cancel_result"] = cancel_result
            observed["state_after_cancel"] = state_path.read_bytes()
            observed["journal_after_cancel"] = journal_path.read_bytes()
            write_refused = None
            lease = None
            try:
                lease = run_delivery.command_begin_write(argparse.Namespace(
                    release=str(self.release_path),
                    expected_release_sha256=self.release_sha,
                    owner_task=self.owner_task))
            except run_delivery.AdmissionError as error:
                write_refused = error
            observed["write_refused"] = write_refused
            observed["lease"] = lease
            observed["state_after_write"] = state_path.read_bytes()
            observed["journal_after_write"] = journal_path.read_bytes()
            observed["temp_after_write"] = self.temporary_files()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        return observed

    def test_a_live_slot_of_a_legal_shape_keeps_the_responsibility_of_its_run(self):
        """A run in flight keeps the responsibility of its owner.

        The premise is the real one: the reservation of a real run is
        committed and its recorder was never created, so the slot of that
        run is STARTING and it has no terminal anchor.

        The shape of that slot is legal and the absence of its anchor is
        legal as well: the status reports the block of the run in flight
        and it carries **no** list of history problems, the write entry is
        refused because the run in flight holds the authority, and a
        cancellation of the same owner is really recorded.
        """
        self.run_that_reserved_its_slot_and_never_started_a_child()
        status = run_delivery.command_status(argparse.Namespace(
            release=str(self.release_path),
            expected_release_sha256=self.release_sha,
            owner_task=self.owner_task))
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the authority is blocked by the run in flight: %s" % status)
        self.assertEqual(status.get("blocked_reason"), "RUN_IN_FLIGHT",
                         "the block of that run is named: %s" % status)
        self.assertFalse(status.get("history_problems"),
                         "the healthy status carries no problem of the history: %s" % status)
        # The write entry is refused by the run in flight and it writes nothing.
        write_refused = None
        try:
            run_delivery.command_begin_write(argparse.Namespace(
                release=str(self.release_path),
                expected_release_sha256=self.release_sha,
                owner_task=self.owner_task))
        except run_delivery.AdmissionError as error:
            write_refused = error
        self.assertIsNotNone(write_refused, "the write entry is refused")
        self.assertEqual(write_refused.reason, "ACTIVE_RUN_BLOCKS_WRITE",
                         "the run in flight holds the authority: %s" % write_refused)
        # A cancellation of the same owner is really recorded: the run in
        # flight is not a terminal and the request is an ordinary one.
        result = run_delivery.command_request_cancel(argparse.Namespace(
            release=str(self.release_path),
            expected_release_sha256=self.release_sha,
            owner_task=self.owner_task, run_id="run-a"))
        self.assertEqual(result.get("result"), "CANCEL_REQUESTED",
                         "the cancellation is recorded: %s" % result)
        state = self.state()
        self.assertTrue(state.get("cancel_requested"),
                        "the request is kept: %s" % state)
        self.assertFalse(state.get("pending_audit"),
                         "no pending write is left behind: %s" % state)
        self.assertIsNone(state.get("write_lease"),
                          "no write lease is left behind: %s" % state)

    def test_a_live_slot_whose_command_is_not_a_name_is_refused(self):
        """A live slot carries the same identity as any other slot.

        The premise is the real one: a real run reserved its slot and its
        recorder was never created, so the slot of that run is STARTING and
        it has **no terminal anchor**.

        Only the command of that slot becomes a value that is not a name.
        The absence of the anchor is not an excuse for the shape: the
        status names the broken field of the slot, and the cancellation of
        the same owner is refused by the anchor gate instead of being
        recorded.  The write entry keeps its own earlier refusal: the run
        in flight holds the authority.
        """
        observed = self.run_with_a_live_slot_that_is_broken(
            lambda slot: slot.__setitem__("command_id", 42))
        status = observed["status"]
        self.assertNotEqual(status.get("admission"), "READY",
                            "the broken history is not an executable authority: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("the command of the current slot is not a name" in problem
                            for problem in problems),
                        "the status names the broken field: %s" % problems)
        self.assertEqual(observed["state_after_status"], observed["broken_state"],
                         "the status wrote no state byte")
        self.assertEqual(observed["journal_after_status"], observed["original_journal"],
                         "the status wrote no journal byte")
        # The cancellation of the same owner is refused by the anchor gate:
        # the shape of the slot is proved even though it has no anchor.
        self.assertIsNotNone(observed["cancel_refused"],
                             "the cancellation is refused: %s" % observed["cancel_result"])
        self.assertEqual(observed["cancel_refused"].reason, "SLOT_ANCHOR_UNRESOLVED",
                         "the broken slot is refused: %s" % observed["cancel_refused"])
        self.assertEqual(observed["state_after_cancel"], observed["broken_state"],
                         "the refused cancellation wrote no state byte")
        self.assertEqual(observed["journal_after_cancel"], observed["original_journal"],
                         "the refused cancellation wrote no journal byte")
        # The write entry keeps the earlier refusal of a run in flight: the
        # shape of the slot is not what refuses that entry.
        self.assertIsNotNone(observed["write_refused"],
                             "the write entry is refused: %s" % observed["lease"])
        self.assertEqual(observed["write_refused"].reason, "ACTIVE_RUN_BLOCKS_WRITE",
                         "the run in flight holds the authority: %s" % observed["write_refused"])
        self.assertEqual(observed["state_after_write"], observed["broken_state"],
                         "the refused write entry wrote no state byte")
        self.assertEqual(observed["journal_after_write"], observed["original_journal"],
                         "the refused write entry wrote no journal byte")
        self.assertEqual(observed["temp_after_write"], [],
                         "the refused write entry left no temporary file")
        state = json.loads(observed["state_after_write"].decode("utf-8"))
        broken_state = json.loads(observed["broken_state"].decode("utf-8"))
        self.assertFalse(state.get("cancel_requested"),
                         "no cancellation was recorded: %s" % state)
        self.assertFalse(state.get("pending_audit"),
                         "no pending write is left behind: %s" % state)
        self.assertIsNone(state.get("write_lease"),
                          "no write lease is left behind: %s" % state)
        self.assertEqual(state.get("committed_head"), broken_state.get("committed_head"),
                         "the committed head did not move")

    def test_a_publication_refuses_a_current_slot_that_is_not_the_terminal_of_the_run(self):
        """The current slot must be the one that the committed terminal holds.

        The premise is the real one: the terminal is committed, a legal
        late cancellation of the same anchor stands between the terminal
        and the publication, the receipt is really written and its first
        digest after that write is really verified.  Only the **command**
        of the current slot is then broken, in the window between that
        verification and the publication lock.  The journal, the head, the
        late requests, the anchor, the exits, the epoch and every artefact
        of the run stay exactly as they were.

        The journal agrees with the original call, but the slot of the
        authority is a fact of its own: it names another command and it is
        not the slot of that run.  The publication refuses it before it
        reads one piece of evidence of the run, and the refusal is the
        relation of the slot and the terminal, not the generic one.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: slot.__setitem__("command_id", "another-command"))
        self.assert_the_publication_refused_the_broken_slot(
            observed, "SLOT_ANCHOR_UNRESOLVED",
            "the command_id of the current slot is not the one of the terminal of this run")

    def test_a_publication_refuses_a_current_slot_with_another_capture(self):
        """The capture of the current slot is the capture of that terminal.

        The premise is the real one and only the **capture** of the current
        slot is broken in the publication window.  The slot names another
        capture and it is not the slot of that run, so the publication
        refuses the relation of the slot and the terminal before it reads
        one piece of evidence of the run.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: slot.__setitem__("capture_basename", "another-capture"))
        self.assert_the_publication_refused_the_broken_slot(
            observed, "SLOT_ANCHOR_UNRESOLVED",
            "the capture_basename of the current slot is not the one of the terminal "
            "of this run")

    def test_a_publication_refuses_a_current_slot_of_another_run(self):
        """The run of the current slot is refused before the slot relation.

        The premise is the real one and only the **run** of the current
        slot is broken in the publication window.  That field is the run
        identity of the slot and the publication checks it against the run
        of this call **before** the relation of the slot and the terminal
        is proved: the exact early refusal is recorded here and the inner
        relation of the slot is not claimed to be the one that refuses.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: slot.__setitem__("run_id", "another-run"))
        self.assert_the_publication_refused_the_broken_slot(
            observed, "RUN_IDENTITY_MISMATCH", None)

    def test_a_publication_refuses_a_current_slot_without_its_command(self):
        """A current slot without its command is refused by the schema.

        The premise is the real one and only the **command** of the
        current slot is removed in the publication window.  A slot without
        that field is not a slot at all: the schema of the authority
        refuses the state before the publication judges it, and the exact
        early refusal is recorded here.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: slot.pop("command_id"))
        self.assert_the_publication_refused_the_broken_slot(
            observed, "STATE_SCHEMA_INVALID", None)

    def test_a_publication_refuses_a_current_slot_whose_generation_is_a_boolean(self):
        """A generation of another type is not the generation of that run.

        The premise is the real one and only the **generation** of the
        current slot becomes a boolean in the publication window.  A
        boolean is not the integer one, and the relation of the slot and
        the terminal is a comparison of facts: the publication refuses it
        before it reads one piece of evidence of the run.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: slot.__setitem__("generation", True))
        self.assert_the_publication_refused_the_broken_slot(
            observed, "SLOT_ANCHOR_UNRESOLVED",
            "the generation of the current slot is not the one of the terminal of this run")

    def test_a_publication_refuses_a_current_slot_whose_owner_is_another_owner(self):
        """The owner of the current slot is the owner of that terminal.

        The premise is the real one and only the **owner** of the current
        slot names another legal owner in the publication window.  The
        owner of the slot and the owner of the terminal are one fact and
        the publication refuses the relation of the slot and the terminal
        before it reads one piece of evidence of the run.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: slot.__setitem__("owner_task", "another-owner"))
        self.assert_the_publication_refused_the_broken_slot(
            observed, "SLOT_ANCHOR_UNRESOLVED",
            "the owner_task of the current slot is not the one of the terminal of this run")

    def test_a_publication_refuses_a_current_slot_with_another_release(self):
        """The release of the current slot is the release of that terminal.

        The premise is the real one and only the **release** of the
        current slot names another digest in the publication window.  The
        release of the slot and the release of the terminal are one fact
        and the publication refuses the relation of the slot and the
        terminal before it reads one piece of evidence of the run.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: slot.__setitem__("release_sha256", "0" * 64))
        self.assert_the_publication_refused_the_broken_slot(
            observed, "SLOT_ANCHOR_UNRESOLVED",
            "the release_sha256 of the current slot is not the one of the terminal of "
            "this run")

    def test_a_publication_refuses_a_current_slot_whose_anchor_names_another_sequence(self):
        """The anchor of the current slot names the sequence of its terminal.

        The premise is the real one and only the **sequence** of the
        anchor of the current slot is broken in the publication window.
        The publication compares that anchor with the event and the
        sequence of this run **before** the relation of the slot and the
        terminal is proved: the exact early refusal is recorded here.

        The inner relation of the slot and the terminal compares the
        anchor with the sequence of the located terminal as well, but in
        this path the outer gate is the one that refuses: the located
        terminal is the terminal of this run and its sequence is the one
        the anchor would have to name.  The inner comparison is a defence
        in depth for a caller that locates the terminal another way; it is
        not claimed to be the gate that refuses here.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: slot["terminal"].__setitem__("sequence", 999))
        self.assert_the_publication_refused_the_broken_slot(
            observed, "TERMINAL_ANCHOR_CHANGED", None)

    def test_a_publication_reads_no_artefact_of_a_broken_relation(self):
        """A broken relation is refused before one artefact of the run is read.

        The premise is a real run that really reached its publication: the
        terminal is committed, a **legal** late cancellation of the same
        anchor stands between the terminal and the publication, the receipt
        of the run is really written and its first digest after that write
        is really verified against the digest of the producer.

        Only the list that the authority keeps is broken, and it is broken
        in the window between that first digest verification and the
        publication lock: one structurally legal entry is added that no
        committed event backs.  The journal, the head, the slot, the
        anchor, the receipt and the six original pieces stay exactly as
        they were.

        The publication refuses the broken relation **before** it reads
        the artefacts of the run: the six pieces, the sidecar and the
        credential are not hashed and the receipt is not read.  The
        refusal is the real global gate, no admission event is written,
        the terminal and the receipt are not changed and the owner waits
        for the returned child exactly once.
        """
        real_receipt = run_delivery._write_receipt
        real_sha = run_delivery.sha256_file
        real_json = run_delivery.read_json_and_digest_constrained
        reads = []
        window = {"open": False}
        injected = {"times": 0}
        first_read = {"path": None, "sha": None, "producer_sha": None}
        tripwire = {"fired": False}
        restored = {"bytes": None}
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        state_path = self.authority / run_delivery.STATE_FILENAME

        def is_an_artefact_of_the_run(path):
            """The paths of the run that are not the control plane.

            The state and the journal of the authority are the control
            plane of this read: they are not the artefacts of the run and
            their reads are not counted.
            """
            text = str(path)
            if text.startswith(str(self.authority) + os.sep):
                return False
            if text.startswith(str(self.recorder_dir) + os.sep):
                return True
            return text.startswith(str(self.state_root) + os.sep)

        def break_the_relation_of_the_authority():
            """Add one structurally legal request that no event backs.

            Nothing else changes: the journal, the head, the slot, the
            anchor, the receipt and the six original pieces stay exactly
            as they were.
            """
            original = state_path.read_bytes()
            restored["bytes"] = original
            state = json.loads(original.decode("utf-8"))
            kept = list(state.get("late_cancel_requests") or [])
            self.assertEqual(len(kept), 1,
                             "the authority keeps the one real request: %s" % kept)
            terminal = (state.get("slot") or {}).get("terminal") or {}
            head = state.get("committed_head") or {}
            # The baselines of the facts that must not change: the anchor of
            # the slot, the record of the terminal, the bytes of the receipt
            # and the bytes of the journal.
            restored["anchor"] = dict(terminal)
            restored["head"] = dict(head)
            restored["receipt"] = Path(first_read["path"]).read_bytes()
            restored["journal"] = journal_path.read_bytes()
            records = [json.loads(line) for line in
                       restored["journal"].decode("utf-8").splitlines() if line.strip()]
            terminals = [record for record in records
                         if record.get("action") == "run-terminal"]
            self.assertEqual(len(terminals), 1,
                             "the journal holds the terminal of that run: %s" % records)
            restored["terminal_record"] = terminals[0]
            kept.append({
                "request_id": "late-cancel-orphan",
                "owner_task": self.owner_task,
                "run_id": "run-a",
                "terminal_event_id": terminal.get("event_id"),
                "terminal_sequence": terminal.get("sequence"),
                "requested_at": "2026-01-01T00:00:05+00:00",
                "event_id": "evt-orphan-that-was-never-committed",
                "sequence": int(head.get("sequence") or 0) + 1,
            })
            state["late_cancel_requests"] = kept
            state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
            injected["times"] += 1

        def counted_sha(path):
            if window["open"] and is_an_artefact_of_the_run(path):
                reads.append("sha256_file " + str(path))
                # The tripwire: a reader that is really reached fails here.
                # The refusal of the broken relation must happen before it.
                tripwire["fired"] = True
                raise RuntimeError("the artefact reader was reached")
            digest = real_sha(path)
            if first_read["path"] is not None and str(path) == first_read["path"] \
                    and first_read["sha"] is None:
                # The first read of the receipt after its write is the
                # legal verification of the digest of the producer: the
                # relation is broken **after** that read and the publication
                # phase starts here.
                first_read["sha"] = digest
                break_the_relation_of_the_authority()
                window["open"] = True
            return digest

        def counted_json(path, base=None, pin=False):
            if window["open"] and is_an_artefact_of_the_run(path):
                reads.append("read_json_and_digest_constrained " + str(path))
                tripwire["fired"] = True
                raise RuntimeError("the receipt reader was reached")
            return real_json(path, base=base, pin=pin)

        def receipt_after_a_legal_late_cancel(*args, **kwargs):
            # The legal late cancellation of the same anchor stands between
            # the terminal and the publication: the run really commits it.
            cancel_args = argparse.Namespace(
                release=str(self.release_path),
                expected_release_sha256=self.release_sha,
                owner_task=self.owner_task, run_id="run-a")
            result = run_delivery.command_request_cancel(cancel_args)
            self.assertEqual(result.get("result"), "ALREADY_TERMINAL",
                             "the late cancellation is recorded: %s" % result)
            path, digest = real_receipt(*args, **kwargs)
            first_read["path"] = str(path)
            first_read["producer_sha"] = digest
            return path, digest

        try:
            with mock.patch.object(run_delivery, "_write_receipt",
                                   receipt_after_a_legal_late_cancel), \
                    mock.patch.object(run_delivery, "sha256_file", counted_sha), \
                    mock.patch.object(run_delivery, "read_json_and_digest_constrained",
                                      counted_json):
                code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
            # The verification below reads the artefacts of the run: the
            # counting window is closed before it, so a read of the proof
            # is never counted as a read of the publication.
            window["open"] = False
            self.assertEqual(code, 2, "the publication is refused: %s" % payload)
            self.assertIsNotNone(payload.get("publish_error"),
                                 "the publication failed: %s" % payload)
            self.assertEqual(payload["publish_error"]["reason"], "JOURNAL_HISTORY_UNRESOLVED",
                             "the broken relation is the real global gate: %s"
                             % payload["publish_error"])
            problems = ((payload["publish_error"].get("detail") or {}).get("problems") or [])
            self.assertTrue(any("the kept request names no committed late cancellation"
                                in problem for problem in problems),
                            "the orphan request is named: %s" % problems)
            # The injection really happened once, and the legal first
            # digest of the receipt really was the digest of the producer.
            self.assertEqual(injected["times"], 1,
                             "the relation was broken exactly once: %s" % injected)
            self.assertIsNotNone(first_read["path"],
                                 "the receipt was really written and read back")
            self.assertEqual(first_read["sha"], first_read["producer_sha"],
                             "the first digest of the receipt is the digest of the "
                             "producer: %s" % first_read)
            # The publication read no artefact of the run below the refusal.
            self.assertEqual(reads, [],
                             "no artefact of the run is read below the refusal: %s" % reads)
            self.assertFalse(tripwire["fired"],
                             "the artefact reader was never reached: %s" % reads)
            # No admission event is written and the authority stays open.
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("run-admitted", actions,
                             "no admission event is written: %s" % actions)
            state = self.state()
            self.assertNotEqual(state.get("admission"), "READY",
                                "the authority is not published: %s" % state)
            self.assertFalse(state.get("pending_audit"),
                             "no pending write is left behind: %s" % state)
            slot = state.get("slot") or {}
            self.assertEqual(slot.get("publication"), "PENDING",
                             "the publication of the slot is still open: %s" % state)
            self.assertEqual(slot.get("resource_status"), "CLEAN",
                             "the resource of that run stays settled: %s" % state)
            self.assertEqual(slot.get("terminal"), restored["anchor"],
                             "the terminal anchor of that run stays: %s" % state)
            self.assertEqual(state.get("committed_head"), restored["head"],
                             "the committed head did not move: %s" % state)
            # The receipt of the run is the very same bytes.
            receipt = Path(first_read["path"])
            self.assertTrue(receipt.exists(),
                            "the receipt of the run stays: %s" % payload)
            self.assertEqual(receipt.read_bytes(), restored["receipt"],
                             "the receipt of the run was not changed")
            # The journal of the authority is the very same bytes: the
            # terminal that it holds is the very same record.
            self.assertEqual(journal_path.read_bytes(), restored["journal"],
                             "the journal of the authority was not changed")
            records_after = [json.loads(line) for line in
                             journal_path.read_bytes().decode("utf-8").splitlines()
                             if line.strip()]
            terminals_after = [record for record in records_after
                               if record.get("action") == "run-terminal"]
            self.assertEqual(terminals_after, [restored["terminal_record"]],
                             "the terminal record of that run is unchanged")
            self.assertEqual(self.fake.waits, 1,
                             "the owner waits for the returned child exactly once: %s"
                             % self.fake.waits)
        finally:
            window["open"] = False
            if restored["bytes"] is not None:
                # The injection is undone: the state of the authority is the
                # one that the real run really left behind.
                state_path.write_bytes(restored["bytes"])

    def test_a_candidate_that_reuses_a_committed_event_id_is_refused(self):
        """A candidate may not take the event id that the history already holds.

        The premise is a real run that really published itself and **one**
        real legal late cancellation of it: the authority keeps the request
        of that cancellation and it is bound to the event of the journal.

        The candidate of the next write entry takes the event id of an
        event that the committed history already holds: only the eight byte
        event id of the journal is fixed, the six byte request id and the
        twelve byte nonce of the lock stay real and independent, so that no
        other collision is mixed into this one.  The candidate is refused
        **before** anything is written: the state and the journal are byte
        for byte the same, no pending audit, no new head and no lease are
        left behind, the barrier of the refused transaction is really
        released and the late request of the authority is still proved.

        The event id of every event of the history counts, not only the
        late cancellations: a candidate that takes the id of an ordinary
        terminal is refused in the same way.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run really publishes itself: %s" % payload)
        code, payload = self.cli("request-cancel", "--run-id", "run-a")
        self.assertEqual(code, 0, "the late cancellation is recorded: %s" % payload)
        self.assertEqual(payload.get("result"), "ALREADY_TERMINAL",
                         "the late cancellation of that run is recorded: %s" % payload)
        state = self.state()
        requests = state.get("late_cancel_requests") or []
        self.assertEqual(len(requests), 1,
                         "the authority keeps the one request: %s" % requests)
        records = run_delivery.read_journal(self.authority)
        cancels = [record for record in records
                   if record.get("action") == "request-cancel-already-terminal"]
        self.assertEqual(len(cancels), 1,
                         "the history holds one late cancellation: %s" % records)
        terminals = [record for record in records
                     if record.get("action") == "run-terminal"]
        self.assertEqual(len(terminals), 1,
                         "the history holds one terminal: %s" % records)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        real_token_hex = run_delivery.secrets.token_hex
        targets = (
            ("the event of the late cancellation", cancels[0].get("event_id")),
            ("the event of the terminal", terminals[0].get("event_id")),
        )
        try:
            for label, event_id in targets:
                with self.subTest(candidate=label):
                    self.assertTrue(event_id and event_id.startswith("evt-"),
                                    "the target has its own identity: %s" % event_id)
                    fixed = event_id[len("evt-"):]
                    state_before = state_path.read_bytes()
                    journal_before = journal_path.read_bytes()

                    def token_hex(nbytes=None):
                        # Only the eight byte event id of the journal is
                        # fixed: the six byte request id and the twelve
                        # byte nonce of the lock stay real and independent.
                        if nbytes == 8:
                            return fixed
                        return real_token_hex(nbytes)

                    with mock.patch.object(run_delivery.secrets, "token_hex",
                                           side_effect=token_hex):
                        code, refused = self.cli("begin-write")
                    self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
                    self.assertEqual(refused.get("reason"), "CANDIDATE_EVENT_ID_DUPLICATE",
                                     "the repeated event id is refused: %s" % refused)
                    self.assertEqual(state_path.read_bytes(), state_before,
                                     "the refused transaction wrote no state byte")
                    self.assertEqual(journal_path.read_bytes(), journal_before,
                                     "the refused transaction wrote no journal byte")
                    after = json.loads(state_path.read_bytes().decode("utf-8"))
                    self.assertFalse(after.get("pending_audit"),
                                     "no pending audit is left behind: %s" % after)
                    self.assertIsNone(after.get("write_lease"),
                                      "no write lease is left behind: %s" % after)
                    self.assertEqual(after.get("committed_head"),
                                     json.loads(state_before.decode("utf-8")).get(
                                         "committed_head"),
                                     "the committed head did not move")
                    self.assertFalse((self.authority / "lock").exists(),
                                     "the barrier of the refused transaction is released")
                    # The published authority and its late request are still
                    # proved.
                    code, status = self.cli("status")
                    self.assertEqual(code, 0, "the status is read only and it succeeds")
                    self.assertEqual(status.get("admission"), "READY",
                                     "the authority is still executable: %s" % status)
                    self.assertNotIn("history_problems", status,
                                     "the history of that authority has no problem: %s"
                                     % status)
                    self.assertEqual(len(self.state().get("late_cancel_requests") or []), 1,
                                     "the late request of the authority is still kept")
        finally:
            # Nothing may be left behind: the state and the journal of the
            # authority are the bytes that the run really left behind.  The
            # assertions above report a write that happened; this restores
            # the authority so that the fixture stays consistent.
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)


    # ------------------------------------------------------------------
    # P072-01: the anchor of the current slot must be the terminal of
    # the reservation that this slot holds
    # ------------------------------------------------------------------

    def the_reused_run_id_premise(self, ready_for_a_run=False,
                                  late_cancel_of_the_first=False):
        """Three real tickets on one authority and two real no child anchors.

        The first ticket books the run ``run-a`` with the capture
        ``capture-a``; its child is never created, so the producer commits
        a slim no child terminal and the slot of that run holds the anchor
        of that very event.  The second ticket books another run with a
        capture of its own and that run really publishes: it takes the
        authority and it replaces the slot.  The third ticket is a higher
        generation that books the **same run id** as the first one with a
        new capture; its child is never created either, so the authority
        holds a second real no child anchor of the same run id.

        Every ticket is a file of its own and none of them is written
        again by a later ticket.  Both anchors are read back from the
        disk: the test never writes an anchor of its own.

        With ``ready_for_a_run`` the premise takes one more ticket and
        one more rebind and nothing else: the admission of the authority
        is READY again and the slot of the third ticket still holds its
        own anchor, so that the run entry reaches the transaction that
        proves the anchor of the slot.
        """
        ticket_a_path = self.root / "TICKET_A.json"
        self.release_path = ticket_a_path
        first = self.make_a_legal_ticket("PROC0_TEST_TICKET_A", 1, "run-a", "capture-a",
                                          "ticket-a")
        self.write_release(first)
        ticket_a_sha = self.release_sha
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run of the first ticket never had a child: %s" % payload)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the reason of that run is named: %s" % payload)
        state = self.state()
        anchor_a = dict((state.get("slot") or {}).get("terminal") or {})
        self.assertTrue(anchor_a.get("event_id"),
                        "the first ticket holds a real anchor: %s" % state)
        self.assertTrue(run_delivery._is_strict_int(anchor_a.get("sequence")),
                        "the first anchor names a strict sequence: %s" % anchor_a)
        if late_cancel_of_the_first:
            # The late cancellation of the first ticket is made while that
            # ticket is the current one: it is legal then and it is legal
            # later, when a later ticket has taken the authority.
            code, payload = self.cli("request-cancel", "--run-id", "run-a")
            self.assertEqual(code, 0,
                             "the late cancellation of the first ticket is "
                             "recorded: %s" % payload)
            self.assertEqual(payload.get("result"), "ALREADY_TERMINAL",
                             "the late cancellation of that terminal is recorded: %s"
                             % payload)
            requests = self.state().get("late_cancel_requests") or []
            self.assertEqual(len(requests), 1,
                             "the authority keeps the one request: %s" % requests)
            self.assertEqual(requests[0].get("terminal_event_id"),
                             anchor_a.get("event_id"),
                             "the request names the anchor of the first ticket: %s"
                             % requests[0])
        # The second ticket: another run that really publishes and that
        # really replaces the slot of the authority.
        ticket_b_path = self.root / "TICKET_B.json"
        self.release_path = ticket_b_path
        second = self.make_a_legal_ticket("PROC0_TEST_TICKET_B", 2, "run-b", "capture-b",
                                           "ticket-b")
        self.write_release(second)
        ticket_b_sha = self.release_sha
        code, payload = self.cli("rebind")
        self.assertEqual(code, 0, "the second ticket takes the authority: %s" % payload)
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-b")
        self.assertEqual(code, 0, "the run of the second ticket really publishes: %s" % payload)
        self.assertTrue(payload.get("admitted"),
                        "the run of the second ticket is admitted: %s" % payload)
        self.assertEqual((self.state().get("slot") or {}).get("run_id"), "run-b",
                         "the slot is the one of the second run: %s" % self.state())
        # The third ticket: the same run id as the first one, a new capture.
        ticket_c_path = self.root / "TICKET_C.json"
        self.release_path = ticket_c_path
        third = self.make_a_legal_ticket("PROC0_TEST_TICKET_C", 3, "run-a", "capture-c",
                                          "ticket-c")
        self.write_release(third)
        ticket_c_sha = self.release_sha
        code, payload = self.cli("rebind")
        self.assertEqual(code, 0, "the third ticket takes the authority: %s" % payload)
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run of the third ticket never had a child: %s" % payload)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the reason of that run is named: %s" % payload)
        state = self.state()
        anchor_c = dict((state.get("slot") or {}).get("terminal") or {})
        self.assertTrue(anchor_c.get("event_id"),
                        "the third ticket holds a real anchor: %s" % state)
        self.assertTrue(run_delivery._is_strict_int(anchor_c.get("sequence")),
                        "the third anchor names a strict sequence: %s" % anchor_c)
        self.assertNotEqual(anchor_c.get("event_id"), anchor_a.get("event_id"),
                            "the two anchors are two different events: %s" % state)
        self.assertGreater(anchor_c.get("sequence"), anchor_a.get("sequence"),
                           "the second anchor is the later one: %s" % state)
        premise = {
            "ticket_a": (ticket_a_path, ticket_a_sha),
            "ticket_b": (ticket_b_path, ticket_b_sha),
            "ticket_c": (ticket_c_path, ticket_c_sha),
            "anchor_a": anchor_a,
            "anchor_c": anchor_c,
        }
        if not ready_for_a_run:
            return premise
        # One more ticket and one more rebind: the admission of the
        # authority is READY again and the slot of the third ticket still
        # holds its own anchor.  The fourth ticket books a run of its own:
        # a run of the same id would be refused by the identity relation
        # of the commit before the anchor of the slot is proved at all.
        ticket_d_path = self.root / "TICKET_D.json"
        self.release_path = ticket_d_path
        fourth = self.make_a_legal_ticket("PROC0_TEST_TICKET_D", 4, "run-d", "capture-d",
                                           "ticket-d")
        self.write_release(fourth)
        premise["ticket_d"] = (ticket_d_path, self.release_sha)
        code, payload = self.cli("rebind")
        self.assertEqual(code, 0, "the fourth ticket takes the authority: %s" % payload)
        state = self.state()
        self.assertEqual(state.get("admission"), "READY",
                         "the authority is executable again: %s" % state)
        self.assertEqual((state.get("slot") or {}).get("terminal"), anchor_c,
                         "the slot of the third ticket still holds its own anchor: %s" % state)
        return premise

    def replace_the_anchor_of_the_current_slot(self, anchor):
        """Replace the whole anchor object of the current slot with another one.

        The anchor is written as a pair: the event id and the sequence of
        one real event.  Nothing else of the slot, of the state, of the
        journal or of the tickets changes, so the refusal that follows is
        the refusal of that one relation and not of a broken history.
        """
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        slot = dict(original.get("slot") or {})
        slot["terminal"] = {"event_id": anchor.get("event_id"),
                            "sequence": anchor.get("sequence")}
        broken = dict(original)
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_reservation_of_the_current_run(self):
        """The last reservation of the run of the current slot, as it is committed."""
        state = self.state()
        run_id = (state.get("slot") or {}).get("run_id")
        records = run_delivery.read_journal(self.authority)
        starting = [record for record in records
                    if record.get("action") == "run-starting"
                    and (record.get("detail") or {}).get("run_id") == run_id]
        self.assertTrue(starting, "the run of the slot was reserved: %s" % records)
        return starting[-1]

    def test_a_no_child_anchor_of_an_older_generation_is_refused(self):
        """The anchor of the current slot must be the terminal of this reservation.

        The premise is the real one: three real tickets on one authority.
        The first ticket books the run ``run-a`` and its child is never
        created, so the authority holds a real no child anchor of that
        run.  The second ticket really publishes another run.  The third
        ticket books the **same run id** again with a new capture and its
        child is never created either, so the authority holds a second
        real no child anchor of the same run id.

        Only the anchor object of the current slot is replaced by the
        anchor of the older generation: the event id and the sequence are
        the two real values of that older event and they are replaced as a
        pair.  Every other fact of the slot, of the state and of the
        journal keeps its value.

        The run id of a ticket may be used again by a later generation, so
        a terminal that carries that run id is not the terminal of the
        reservation that the current slot holds.  The status reports the
        broken relation and the authority is not healthy because of it.
        """
        premise = self.the_reused_run_id_premise()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.replace_the_anchor_of_the_current_slot(
            premise["anchor_a"])
        try:
            # The mutation is proved: the anchor is the only thing that
            # changed and every other field keeps its value.
            broken = json.loads(broken_state.decode("utf-8"))
            self.assertEqual(broken.get("committed_head"), original.get("committed_head"),
                             "the committed head did not move: %s" % broken)
            for field, value in original.items():
                if field == "slot":
                    continue
                self.assertEqual(broken.get(field), value,
                                 "the field %s of the state is untouched" % field)
            for field, value in (original.get("slot") or {}).items():
                if field == "terminal":
                    continue
                self.assertEqual((broken.get("slot") or {}).get(field), value,
                                 "the field %s of the slot is untouched" % field)
            self.assertEqual((broken.get("slot") or {}).get("terminal"),
                             {"event_id": premise["anchor_a"].get("event_id"),
                              "sequence": premise["anchor_a"].get("sequence")},
                             "the anchor is the one of the older event: %s" % broken)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the journal was not touched")
            # The status of that authority is not healthy: the relation is
            # broken and the status names it.
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status is read only and it succeeds")
            self.assertNotEqual(status.get("admission"), "READY",
                                "the authority is not executable: %s" % status)
            self.assertEqual(status.get("blocked_reason"), "AUTHORITY_HISTORY_UNRESOLVED",
                             "the history of that authority is unresolved: %s" % status)
            problems = status.get("history_problems") or []
            self.assertTrue(any("the slot terminal anchor does not name a terminal "
                                "after the reservation of that run" in problem
                                for problem in problems),
                            "the broken relation is named: %s" % problems)
            # The status is read only: it wrote nothing.
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the status wrote no journal byte")
            self.assertFalse((self.authority / "lock").exists(),
                             "the status leaves no barrier behind")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_late_cancel_is_not_bound_to_an_anchor_of_an_older_generation(self):
        """A late cancellation is never bound to the terminal of an older generation.

        The premise is the real one of the reused run id: three real
        tickets, two real no child anchors of the same run id and a real
        third slot that holds its own anchor.  Only the anchor object of
        that slot is replaced by the anchor of the older generation.

        The request of the third ticket is refused: the request would
        name the terminal of the older generation and the history would
        keep that request as a fact of a run that never closed.  No late
        request is registered, no event is appended and no byte of the
        state or of the journal moves.
        """
        premise = self.the_reused_run_id_premise()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.replace_the_anchor_of_the_current_slot(
            premise["anchor_a"])
        try:
            code, refused = self.cli("request-cancel", "--run-id", "run-a")
            self.assertEqual(code, 2, "the late cancellation is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the broken anchor refuses the request: %s" % refused)
            problems = (refused.get("detail") or {}).get("problems") or []
            self.assertTrue(any("the slot terminal anchor does not name a terminal "
                                "after the reservation of that run" in problem
                                for problem in problems),
                            "the broken relation is named: %s" % refused)
            # Nothing was written: the facts of the tested path are read
            # before the fixture is restored.
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the refused request wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused request wrote no journal byte")
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertEqual(after.get("late_cancel_requests"),
                             original.get("late_cancel_requests"),
                             "no late request was registered: %s" % after)
            self.assertFalse(after.get("pending_audit"),
                             "no pending audit is left behind: %s" % after)
            self.assertIsNone(after.get("write_lease"),
                              "no write lease is left behind: %s" % after)
            self.assertEqual(after.get("committed_head"), original.get("committed_head"),
                             "the committed head did not move: %s" % after)
            self.assertFalse((self.authority / "lock").exists(),
                             "the barrier of the refused request is released")
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("request-cancel-already-terminal", actions,
                             "no late cancellation was written: %s" % actions)
            for request in after.get("late_cancel_requests") or []:
                self.assertNotEqual(request.get("terminal_event_id"),
                                    premise["anchor_a"].get("event_id"),
                                    "no request names the terminal of the older "
                                    "generation: %s" % request)
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_broken_anchor_takes_no_write_lease(self):
        """A broken anchor of the current slot takes no write lease.

        The premise is the real one of the reused run id and only the
        anchor object of the current slot is replaced by the anchor of the
        older generation.  The write entry is refused: the lease would be
        taken on a broken authority.  No lease is taken, no staged file is
        left behind, the committed head does not move and the state keeps
        the bytes of the broken baseline.
        """
        premise = self.the_reused_run_id_premise()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.replace_the_anchor_of_the_current_slot(
            premise["anchor_a"])
        try:
            # The premise really holds an anchor of its own and the
            # corruption really replaced it with another real event.
            reservation = self.the_reservation_of_the_current_run()
            self.assertNotEqual(reservation.get("sequence"),
                                json.loads(broken_state.decode("utf-8"))
                                .get("slot", {}).get("terminal", {}).get("sequence"),
                                "the corrupted anchor is not the terminal of this "
                                "reservation")
            code, refused = self.cli("begin-write")
            self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the broken anchor refuses the write: %s" % refused)
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the refused write wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused write wrote no journal byte")
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertIsNone(after.get("write_lease"),
                              "no write lease is left behind: %s" % after)
            self.assertFalse(after.get("pending_audit"),
                             "no pending audit is left behind: %s" % after)
            self.assertEqual(after.get("committed_head"), original.get("committed_head"),
                             "the committed head did not move: %s" % after)
            leftovers = sorted(path.name for path in self.authority.iterdir()
                               if path.name not in ("state.json", "journal.jsonl"))
            self.assertEqual(leftovers, [],
                             "no staged file is left behind: %s" % leftovers)
            self.assertFalse((self.authority / "lock").exists(),
                             "the barrier of the refused write is released")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_broken_anchor_takes_no_rebind(self):
        """A broken anchor of the current slot takes no new binding.

        The premise is the real one of the reused run id and only the
        anchor object of the current slot is replaced by the anchor of the
        older generation.  A rebind of a higher generation is refused: the
        binding of the authority would be moved by a transaction that
        extends a broken history.  The binding keeps its value, the
        committed head does not move and no event is appended.
        """
        premise = self.the_reused_run_id_premise()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.replace_the_anchor_of_the_current_slot(
            premise["anchor_a"])
        try:
            # A ticket of its own with a higher generation: the rebind is
            # not refused for the generation of the release.
            rebinds_before = len([record for record in run_delivery.read_journal(self.authority)
                                  if record.get("action") == "rebind"])
            ticket_d_path = self.root / "TICKET_D.json"
            self.release_path = ticket_d_path
            fourth = self.make_a_legal_ticket("PROC0_TEST_TICKET_D", 4, "run-d",
                                               "capture-d", "ticket-d")
            self.write_release(fourth)
            code, refused = self.cli("rebind")
            self.assertEqual(code, 2, "the rebind is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the broken anchor refuses the rebind: %s" % refused)
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the refused rebind wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused rebind wrote no journal byte")
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertEqual(after.get("bound_release_sha256"),
                             original.get("bound_release_sha256"),
                             "the binding of the authority did not move: %s" % after)
            self.assertEqual(after.get("generation"), original.get("generation"),
                             "the generation of the authority did not move: %s" % after)
            self.assertFalse(after.get("pending_audit"),
                             "no pending audit is left behind: %s" % after)
            rebinds_after = len([record for record in run_delivery.read_journal(self.authority)
                                 if record.get("action") == "rebind"])
            self.assertEqual(rebinds_after, rebinds_before,
                             "no rebind was written")
            self.assertFalse((self.authority / "lock").exists(),
                             "the barrier of the refused rebind is released")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_broken_anchor_starts_no_child(self):
        """A broken anchor of the current slot starts no child.

        The premise is the real one of the reused run id with one more
        ticket: the authority is READY again and the slot of the third
        ticket still holds its own anchor.  Only that anchor object is
        replaced by the anchor of the older generation.

        The run entry is refused by the transaction that proves the anchor
        of the slot, and it is refused before any child is started: the
        producer never creates the recorder of a run whose authority is
        broken.
        """
        premise = self.the_reused_run_id_premise(ready_for_a_run=True)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        calls = len(self.fake.calls)
        broken_state, original = self.replace_the_anchor_of_the_current_slot(
            premise["anchor_a"])
        try:
            reservations = [record for record in run_delivery.read_journal(self.authority)
                            if record.get("action") == "run-starting"]
            code, refused = self.cli("run", "--command-id", "direct", "--run-id", "run-d")
            self.assertEqual(code, 2, "the run is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the broken anchor refuses the run: %s" % refused)
            self.assertEqual(len(self.fake.calls), calls,
                             "no child was started: %s" % self.fake.calls)
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the refused run wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused run wrote no journal byte")
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertFalse(after.get("pending_audit"),
                             "no pending audit is left behind: %s" % after)
            self.assertEqual(after.get("committed_head"), original.get("committed_head"),
                             "the committed head did not move: %s" % after)
            after_reservations = [record for record in run_delivery.read_journal(self.authority)
                                  if record.get("action") == "run-starting"]
            self.assertEqual(len(after_reservations), len(reservations),
                             "no reservation was written: %s" % after_reservations)
            self.assertFalse(any((record.get("detail") or {}).get("run_id") == "run-d"
                                 for record in after_reservations),
                             "the run of the fourth ticket was never reserved: %s"
                             % after_reservations)
            self.assertFalse((self.authority / "lock").exists(),
                             "the barrier of the refused run is released")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_the_reservation_boundary_of_the_anchor_of_the_current_slot(self):
        """The anchor of the current slot must be the terminal of this reservation.

        One premise, one boundary, many cases.  The premise is the real one
        of the reused run id and every case replaces exactly one fact of
        the current slot:

        - the anchor of an older generation of the same run id,
        - the anchor of the reservation of the run itself,
        - a run id that the authority never reserved,
        - another command for the same run,
        - another capture for the same run,
        - the capture of the older generation of the same run, which an
          older match of the reservation would hide behind it,
        - and the anchor of the run itself, which is legal.

        The legal case is proved as well: the boundary refuses what it must
        refuse and it keeps what it must keep.  Every case is a single
        fact of the slot and the journal of the authority is never
        touched.
        """
        premise = self.the_reused_run_id_premise()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = json.loads(original_state.decode("utf-8"))
        reservation = self.the_reservation_of_the_current_run()
        self.assertTrue(run_delivery._is_strict_int(reservation.get("sequence")),
                        "the reservation of the run names a strict sequence: %s" % reservation)
        cases = [
            ("the anchor of an older generation of the same run",
             {"terminal": {"event_id": premise["anchor_a"].get("event_id"),
                           "sequence": premise["anchor_a"].get("sequence")}},
             "the slot terminal anchor does not name a terminal after the reservation "
             "of that run"),
            ("the anchor of the reservation of the run itself",
             {"terminal": {"event_id": reservation.get("event_id"),
                           "sequence": reservation.get("sequence")}},
             "the slot terminal anchor does not name a terminal after the reservation "
             "of that run"),
            ("a run id that the authority never reserved",
             {"run_id": "run-absent"},
             "the reservation of the current slot cannot be proved"),
            ("another command for the same run",
             {"command_id": "direct-other"},
             "the reservation of the current slot cannot be proved"),
            ("another capture for the same run",
             {"capture_basename": "capture-other"},
             "the reservation of the current slot cannot be proved"),
            ("the capture of the older generation of the same run",
             {"capture_basename": "capture-a"},
             "the reservation of the current slot cannot be proved"),
        ]
        try:
            for label, mutation, named in cases:
                with self.subTest(case=label):
                    slot = dict(original.get("slot") or {})
                    for field, value in mutation.items():
                        slot[field] = value
                    broken = dict(original)
                    broken["slot"] = slot
                    broken_bytes = json.dumps(broken, indent=2, sort_keys=True).encode("utf-8")
                    state_path.write_bytes(broken_bytes)
                    code, status = self.cli("status")
                    self.assertEqual(code, 0, "the status is read only: %s" % status)
                    problems = status.get("history_problems") or []
                    self.assertTrue(problems,
                                    "the broken relation is reported: %s" % status)
                    self.assertTrue(any(named in problem for problem in problems),
                                    "the broken relation is named: %s" % problems)
                    self.assertNotEqual(status.get("admission"), "READY",
                                        "the authority is not executable: %s" % status)
                    self.assertEqual(state_path.read_bytes(), broken_bytes,
                                     "the status wrote no state byte")
                    self.assertEqual(journal_path.read_bytes(), original_journal,
                                     "the status wrote no journal byte")
            # The legal anchor of the run is kept: the boundary refuses
            # nothing when the slot holds its own terminal.
            state_path.write_bytes(original_state)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status is read only: %s" % status)
            self.assertNotIn("history_problems", status,
                             "the history of that authority has no problem: %s" % status)
            self.assertNotEqual(status.get("admission"), "READY",
                                "the authority is still blocked by the run that never "
                                "had a child: %s" % status)
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_the_legal_anchor_of_a_reused_run_id_is_still_proved(self):
        """The anchor of the current slot is legal and it still works.

        The premise is the real one of the reused run id and nothing is
        broken.  The late cancellation of the third ticket is recorded
        against the anchor of that ticket and not against the anchor of
        the older generation, and the write lease is granted after it.
        The history of that authority has no problem at all.
        """
        premise = self.the_reused_run_id_premise()
        anchor_c = premise["anchor_c"]
        code, payload = self.cli("request-cancel", "--run-id", "run-a")
        self.assertEqual(code, 0, "the late cancellation is recorded: %s" % payload)
        self.assertEqual(payload.get("result"), "ALREADY_TERMINAL",
                         "the late cancellation of that terminal is recorded: %s" % payload)
        state = self.state()
        requests = state.get("late_cancel_requests") or []
        self.assertEqual(len(requests), 1, "the authority keeps the one request: %s" % requests)
        self.assertEqual(requests[0].get("terminal_event_id"), anchor_c.get("event_id"),
                         "the request names the anchor of the third ticket: %s" % requests[0])
        self.assertEqual(requests[0].get("terminal_sequence"), anchor_c.get("sequence"),
                         "the request names the sequence of that anchor: %s" % requests[0])
        self.assertNotEqual(requests[0].get("terminal_event_id"),
                            premise["anchor_a"].get("event_id"),
                            "the request does not name the anchor of the older generation")
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status is read only and it succeeds")
        self.assertNotIn("history_problems", status,
                         "the history of that authority has no problem: %s" % status)
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the authority is still blocked by the run that never had a "
                         "child: %s" % status)
        # The write lease is granted after the late cancellation: the anchor
        # of the slot is the terminal of its own reservation.
        code, payload = self.cli("begin-write")
        self.assertEqual(code, 0, "the write entry is granted: %s" % payload)
        self.assertIsNotNone(payload.get("write_lease"),
                              "the lease of the write entry is real: %s" % payload)

    def test_the_late_cancellation_of_an_older_generation_is_still_kept(self):
        """A late cancellation that was legal when it was made is still legal.

        The premise is the real one of the reused run id and the late
        cancellation of the **first** ticket is made while that ticket is
        the current one.  The second and the third ticket take the
        authority after it, and the history of that authority is proved at
        the end: the request of the older generation is still kept and the
        boundary of the anchor does not deny a cancellation that was
        really legal when it was made.
        """
        premise = self.the_reused_run_id_premise(late_cancel_of_the_first=True)
        requests = self.state().get("late_cancel_requests") or []
        self.assertEqual(len(requests), 1,
                         "the request of the older generation is still kept: %s" % requests)
        self.assertEqual(requests[0].get("terminal_event_id"),
                         premise["anchor_a"].get("event_id"),
                         "the request still names the terminal of the first ticket: %s"
                         % requests[0])
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status is read only and it succeeds")
        self.assertNotIn("history_problems", status,
                         "the history of that authority has no problem: %s" % status)
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the authority is still blocked by the run that never had a "
                         "child: %s" % status)


    # ------------------------------------------------------------------
    # P073-01: the slot of a run in flight must belong to the
    # reservation that this run really made
    # ------------------------------------------------------------------

    def test_a_starting_slot_whose_command_is_not_the_reserved_one_is_refused(self):
        """A run in flight must be the run that the history reserved.

        The premise is the real one: the reservation of a real run is
        committed and its recorder was never created, so the slot of that
        run is STARTING and it has no terminal anchor.  The shape of that
        slot is legal and the run really has no terminal yet.

        Only the **command** of that slot becomes another legal name.  The
        slot is then not the slot of the reservation that the history
        holds for that run, and the absence of a terminal is not the
        reason: the status names the reservation and the real cancellation
        of the same owner is refused by the anchor gate instead of being
        recorded.
        """
        observed = self.run_with_a_live_slot_that_is_broken(
            lambda slot: slot.__setitem__("command_id", "direct-other"))
        status = observed["status"]
        self.assertNotEqual(status.get("admission"), "READY",
                            "the broken relation is not an executable authority: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("the reservation of the current slot cannot be proved"
                            in problem for problem in problems),
                        "the status names the reservation: %s" % problems)
        self.assertFalse(any("the command of the current slot is not a name"
                             in problem for problem in problems),
                         "the shape of that field is legal: %s" % problems)
        self.assertFalse(any("the current slot has no reservation of its run"
                             in problem for problem in problems),
                         "the run really was reserved: %s" % problems)
        self.assertEqual(observed["state_after_status"], observed["broken_state"],
                         "the status wrote no state byte")
        self.assertEqual(observed["journal_after_status"], observed["original_journal"],
                         "the status wrote no journal byte")
        # The real cancellation of the same owner is refused by the anchor
        # gate and it writes nothing at all.
        self.assertIsNotNone(observed["cancel_refused"],
                             "the cancellation is refused: %s" % observed["cancel_result"])
        self.assertEqual(observed["cancel_refused"].reason, "SLOT_ANCHOR_UNRESOLVED",
                         "the broken reservation refuses the request: %s"
                         % observed["cancel_refused"])
        self.assertEqual(observed["state_after_cancel"], observed["broken_state"],
                         "the refused cancellation wrote no state byte")
        self.assertEqual(observed["journal_after_cancel"], observed["original_journal"],
                         "the refused cancellation wrote no journal byte")
        state = json.loads(observed["state_after_cancel"].decode("utf-8"))
        self.assertFalse(state.get("cancel_requested"),
                         "no cancellation was recorded: %s" % state)
        self.assertFalse(state.get("pending_audit"),
                         "no pending write is left behind: %s" % state)
        self.assertIsNone(state.get("write_lease"),
                          "no write lease is left behind: %s" % state)
        self.assertEqual(state.get("committed_head"),
                         json.loads(observed["broken_state"].decode("utf-8"))
                         .get("committed_head"),
                         "the committed head did not move: %s" % state)
        actions = [record.get("action")
                   for record in run_delivery.read_journal(self.authority)]
        self.assertNotIn("request-cancel", actions,
                         "no cancellation event was written: %s" % actions)
        # The write entry keeps its own earlier refusal: the run in flight
        # holds the authority and that is not the reservation gate.
        self.assertIsNotNone(observed["write_refused"],
                             "the write entry is refused: %s" % observed["lease"])
        self.assertEqual(observed["write_refused"].reason, "ACTIVE_RUN_BLOCKS_WRITE",
                         "the run in flight holds the authority: %s" % observed["write_refused"])
        self.assertEqual(observed["state_after_write"], observed["broken_state"],
                         "the refused write entry wrote no state byte")
        self.assertEqual(observed["journal_after_write"], observed["original_journal"],
                         "the refused write entry wrote no journal byte")
        self.assertEqual(observed["temp_after_write"], [],
                         "the refused write entry left no temporary file")

    def test_a_starting_slot_whose_capture_is_not_the_reserved_one_is_refused(self):
        """The capture of a run in flight is the capture of its reservation.

        The premise is the real one: the reservation of a real run is
        committed and its recorder was never created, so the slot of that
        run is STARTING and it has no terminal anchor.  The shape of that
        slot is legal and the run really has no terminal yet.

        Only the **capture** of that slot becomes another legal
        identifier.  The slot is then not the slot of the reservation that
        the history holds for that run, and the status names the
        reservation instead of reading the slot as a run in flight.
        """
        observed = self.run_with_a_live_slot_that_is_broken(
            lambda slot: slot.__setitem__("capture_basename", "capture-other"))
        status = observed["status"]
        self.assertNotEqual(status.get("admission"), "READY",
                            "the broken relation is not an executable authority: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("the reservation of the current slot cannot be proved"
                            in problem for problem in problems),
                        "the status names the reservation: %s" % problems)
        self.assertFalse(any("the capture of the current slot is not an identifier"
                             in problem for problem in problems),
                         "the shape of that field is legal: %s" % problems)
        self.assertEqual(observed["state_after_status"], observed["broken_state"],
                         "the status wrote no state byte")
        self.assertEqual(observed["journal_after_status"], observed["original_journal"],
                         "the status wrote no journal byte")
        self.assertIsNotNone(observed["cancel_refused"],
                             "the cancellation is refused: %s" % observed["cancel_result"])
        self.assertEqual(observed["cancel_refused"].reason, "SLOT_ANCHOR_UNRESOLVED",
                         "the broken reservation refuses the request: %s"
                         % observed["cancel_refused"])
        self.assertEqual(observed["state_after_cancel"], observed["broken_state"],
                         "the refused cancellation wrote no state byte")
        self.assertEqual(observed["journal_after_cancel"], observed["original_journal"],
                         "the refused cancellation wrote no journal byte")

    def test_a_starting_slot_without_a_reservation_is_refused(self):
        """A slot of a run that the history never reserved is a broken relation.

        The premise is the real one: the reservation of a real run is
        committed and its recorder was never created, so the slot of that
        run is STARTING and it has no terminal anchor.  Only the **run id**
        of that slot becomes another legal identifier: the history holds
        no run-starting of that run at all, so the source of the
        responsibility of that slot cannot be proved.

        That is a different obligation from the one of a reservation that
        does not agree with the slot, and the status names it as such: no
        anchor and no terminal are invented for the slot and the
        responsibility is not cleared.
        """
        observed = self.run_with_a_live_slot_that_is_broken(
            lambda slot: slot.__setitem__("run_id", "run-absent"))
        status = observed["status"]
        self.assertNotEqual(status.get("admission"), "READY",
                            "the broken relation is not an executable authority: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("the current slot has no reservation of its run"
                            in problem for problem in problems),
                        "the status names the missing reservation: %s" % problems)
        self.assertFalse(any("the reservation of the current slot cannot be proved"
                             in problem for problem in problems),
                         "the reservation exists and it disagrees, it is not absent: %s"
                         % problems)
        self.assertEqual(observed["state_after_status"], observed["broken_state"],
                         "the status wrote no state byte")
        self.assertEqual(observed["journal_after_status"], observed["original_journal"],
                         "the status wrote no journal byte")
        # The cancellation of that run is refused by the earlier gate of the
        # run that is not found: that refusal is not the reservation gate
        # and it is not counted as one.
        self.assertIsNotNone(observed["cancel_refused"],
                             "the cancellation is refused: %s" % observed["cancel_result"])
        self.assertEqual(observed["cancel_refused"].reason, "RUN_NOT_FOUND",
                         "the run of that request is not the run of the slot: %s"
                         % observed["cancel_refused"])
        self.assertEqual(observed["state_after_cancel"], observed["broken_state"],
                         "the refused cancellation wrote no state byte")
        self.assertEqual(observed["journal_after_cancel"], observed["original_journal"],
                         "the refused cancellation wrote no journal byte")

    # ------------------------------------------------------------------
    # P073-02: the publication proves the reservation of the anchor on
    # the prefix that its first read proved
    # ------------------------------------------------------------------

    def test_the_publication_refuses_a_reservation_that_agrees_with_no_slot(self):
        """The publication proves the reservation of the anchor before it reads.

        The premise is the real one: the terminal is committed, a legal
        late cancellation of the same anchor stands between the terminal
        and the publication, the receipt of the run is really written and
        its first digest after that write is really verified.  Only then,
        in the window between that verification and the publication lock,
        the **command** of the committed run-starting becomes another legal
        name.  The sequence, the previous head, the event id, the head,
        the slot, the terminal, the receipt and every artefact of the run
        stay exactly as they were.

        The publication reads the artefacts of the run only after it proved
        that the anchor of the slot belongs to the reservation that the
        same prefix holds.  The reservation no longer agrees with the
        slot, so the publication refuses it before it reads one piece of
        evidence of the run.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: None,
            lambda detail: detail.__setitem__("command_id", "direct-other"))
        self.assert_the_publication_refused_the_broken_slot(
            observed, "SLOT_ANCHOR_UNRESOLVED",
            "the reservation of the current slot cannot be proved",
            injected_journal=observed["injected_journal"])
        # The broken reservation really is the one of the committed run and
        # the prefix of the journal is still continuous.
        records = [json.loads(line) for line in
                   observed["after_run_journal"].decode("utf-8").splitlines() if line.strip()]
        starting = [record for record in records
                    if record.get("action") == "run-starting"]
        self.assertEqual(len(starting), 1,
                         "the run was really reserved once: %s" % records)
        self.assertEqual((starting[0].get("detail") or {}).get("command_id"),
                         "direct-other",
                         "the reservation of the run is the broken one: %s" % starting[0])
        self.assertEqual([record.get("sequence") for record in records],
                         list(range(1, len(records) + 1)),
                         "the prefix of the journal is still continuous: %s" % records)
        for record in records:
            self.assertTrue(record.get("event_id"),
                            "every record keeps its identity: %s" % record)

    def test_the_publication_refuses_a_reservation_with_another_capture(self):
        """The capture of the reservation is proved before the publication reads.

        The premise is the real one: the terminal is committed, a legal
        late cancellation of the same anchor stands between the terminal
        and the publication, the receipt of the run is really written and
        its first digest after that write is really verified.  Only then,
        in the window between that verification and the publication lock,
        the **capture** of the committed run-starting becomes another legal
        identifier.  Everything else stays exactly as it was.

        The publication refuses the reservation before it reads one piece
        of evidence of the run, and the refusal names the reservation.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: None,
            lambda detail: detail.__setitem__("basename", "capture-other"))
        self.assert_the_publication_refused_the_broken_slot(
            observed, "SLOT_ANCHOR_UNRESOLVED",
            "the reservation of the current slot cannot be proved",
            injected_journal=observed["injected_journal"])
        records = [json.loads(line) for line in
                   observed["after_run_journal"].decode("utf-8").splitlines() if line.strip()]
        starting = [record for record in records
                    if record.get("action") == "run-starting"]
        self.assertEqual(len(starting), 1,
                         "the run was really reserved once: %s" % records)
        self.assertEqual((starting[0].get("detail") or {}).get("basename"),
                         "capture-other",
                         "the reservation of the run is the broken one: %s" % starting[0])
        self.assertEqual([record.get("sequence") for record in records],
                         list(range(1, len(records) + 1)),
                         "the prefix of the journal is still continuous: %s" % records)


    def test_the_publication_of_an_unchanged_reservation_reads_the_artefacts(self):
        """The same window with an unchanged reservation really reads the artefacts.

        The premise is the real one: the terminal is committed, a legal
        late cancellation of the same anchor stands between the terminal
        and the publication, the receipt of the run is really written and
        its first digest after that write is really verified.  Nothing is
        broken in that window: the slot and the reservation of the run
        keep their values.

        The publication really reads the artefacts of the run there and it
        really publishes.  That is the control of the probe: a reader that
        never counts a read of the artefacts of the run would make the
        refusal of a broken reservation vacuous.
        """
        observed = self.run_with_a_current_slot_that_is_broken(
            lambda slot: None, tripwire=False)
        payload = observed["payload"]
        self.assertEqual(observed["code"], 0,
                         "the publication of an unchanged reservation succeeds: %s" % payload)
        self.assertTrue(payload.get("admitted"),
                        "the run is really admitted: %s" % payload)
        self.assertEqual(observed["injected"], 1,
                         "the window really opened: %s" % observed)
        self.assertEqual(observed["first_sha"], observed["producer_sha"],
                         "the first digest of the receipt is the digest of the producer: %s"
                         % observed)
        self.assertTrue(observed["reads"],
                        "the publication really read the artefacts of the run: %s"
                        % observed["reads"])
        records = [json.loads(line) for line in
                   observed["after_run_journal"].decode("utf-8").splitlines() if line.strip()]
        actions = [record.get("action") for record in records]
        self.assertIn("run-admitted", actions,
                      "the admission event is really written: %s" % actions)
        state = json.loads(observed["after_run_state"].decode("utf-8"))
        self.assertEqual(state.get("admission"), "READY",
                         "the authority is really published: %s" % state)
        self.assertEqual(self.fake.waits, 1,
                         "the owner waits for the returned child exactly once: %s"
                         % self.fake.waits)


    # ------------------------------------------------------------------
    # P074-01: a run in flight cannot hold the anchor of a committed
    # terminal
    # ------------------------------------------------------------------

    def run_that_never_had_a_child(self):
        """A real run whose child was never created and that closed as NO_CHILD.

        The premise is the real one: the start of the child fails before
        the recorder is created, so the producer commits the slim no
        child terminal of that run and the slot of that run holds the
        anchor of that very event.  The slot is TERMINAL, its resource is
        NO_CHILD, its publication is NONE, the authority is blocked and
        no cancellation was recorded.
        """
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never had a child: %s" % payload)
        self.assertEqual(payload["reason"], "POPEN_FAILED_NO_CHILD",
                         "the reason of that run is named: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("phase"), "TERMINAL",
                         "the slot of that run is closed: %s" % state)
        self.assertEqual(slot.get("resource_status"), "NO_CHILD",
                         "the slot holds the resource of that run: %s" % state)
        self.assertEqual(slot.get("publication"), "NONE",
                         "the run that never had a child is never published: %s" % state)
        self.assertFalse(state.get("cancel_requested"),
                         "no cancellation was recorded: %s" % state)
        anchor = slot.get("terminal") or {}
        self.assertTrue(anchor.get("event_id"),
                        "the slot holds the anchor of that event: %s" % state)
        self.assertTrue(run_delivery._is_strict_int(anchor.get("sequence")),
                        "the anchor names a strict sequence: %s" % anchor)
        return dict(anchor)

    def the_slot_claims_to_be_in_flight(self, phase):
        """Make the slot claim the phase of a run in flight, and nothing else.

        The lifecycle of a slot is one fact that the authority phase and
        the slot phase both express: **both** are changed together, so
        that the relation of the two phases still holds and the case
        does not fall into an earlier gate.  Every other fact of the
        slot, of the state, of the journal and of the tickets keeps its
        value: the anchor of the committed terminal of that run stays
        the anchor of that slot.
        """
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        slot = dict(original.get("slot") or {})
        slot["phase"] = phase
        broken["slot"] = slot
        broken["phase"] = phase
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def assert_the_in_flight_claim_is_refused(self, phase):
        """The slot of a closed run cannot be declared to be in flight.

        The premise is a real run that never created a child: the
        producer committed the slim no child terminal of that run and the
        slot of that run holds the anchor of that very event.  Only the
        lifecycle of that slot is changed: the authority phase and the
        slot phase are both ``phase`` now, because they express one and
        the same fact.  Every other fact keeps its value.

        A run in flight has not committed a terminal, so that slot cannot
        hold the anchor of one.  The status names the contradiction and
        the authority is not healthy, and the real cancellation of the
        same owner is refused by the gate of the anchor: no ordinary
        request, no late request, no in flight flag, no head, no lease
        and no pending write.

        The facts of the tested path are read from the bytes that the
        run really left on the disk, before the fixture is restored.
        """
        anchor = self.run_that_never_had_a_child()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.the_slot_claims_to_be_in_flight(phase)
        try:
            # The mutation is proved: only the two phases changed and the
            # anchor of the committed terminal is still the anchor of the
            # slot.
            broken = json.loads(broken_state.decode("utf-8"))
            self.assertEqual(broken.get("phase"), phase,
                             "the authority claims the phase of a run in flight: %s" % broken)
            self.assertEqual((broken.get("slot") or {}).get("phase"), phase,
                             "the slot claims the phase of a run in flight: %s" % broken)
            self.assertEqual((broken.get("slot") or {}).get("terminal"), anchor,
                             "the anchor of the committed terminal is untouched: %s" % broken)
            for field, value in original.items():
                if field in ("slot", "phase"):
                    continue
                self.assertEqual(broken.get(field), value,
                                 "the field %s of the state is untouched" % field)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the journal was not touched")
            # The status of that authority is not healthy and it names the
            # contradiction between the phase and the committed terminal.
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assertNotEqual(status.get("admission"), "READY",
                                "the broken relation is not an executable authority: %s" % status)
            problems = status.get("history_problems") or []
            self.assertTrue(any("the slot of a run in flight cannot hold the anchor "
                                "of a committed terminal" in problem
                                for problem in problems),
                            "the contradiction is named: %s" % problems)
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the status wrote no journal byte")
            # The real cancellation of the same owner is refused by the gate
            # of the anchor and it writes nothing at all.
            code, refused = self.cli("request-cancel", "--run-id", "run-a")
            self.assertEqual(code, 2, "the cancellation is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the gate of the anchor refuses the request: %s" % refused)
            refused_problems = ((refused.get("detail") or {}).get("problems") or [])
            self.assertTrue(any("the slot of a run in flight cannot hold the anchor "
                                "of a committed terminal" in problem
                                for problem in refused_problems),
                            "the contradiction is named by the refusal: %s" % refused)
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the refused cancellation wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused cancellation wrote no journal byte")
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertFalse(after.get("cancel_requested"),
                             "no in flight flag was set: %s" % after)
            self.assertFalse((after.get("slot") or {}).get("cancel_requested"),
                             "no in flight flag was set on the slot: %s" % after)
            self.assertFalse(after.get("pending_audit"),
                             "no pending write is left behind: %s" % after)
            self.assertIsNone(after.get("write_lease"),
                              "no write lease is left behind: %s" % after)
            self.assertEqual(after.get("committed_head"), original.get("committed_head"),
                             "the committed head did not move: %s" % after)
            self.assertEqual(after.get("sequence"), original.get("sequence"),
                             "the state did not advance: %s" % after)
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("request-cancel", actions,
                             "no ordinary cancellation was written: %s" % actions)
            self.assertNotIn("request-cancel-already-terminal", actions,
                             "no late cancellation was written: %s" % actions)
            # The run that never had a child has no receipt at all and that
            # absence is a fact of its own.
            receipt = Path(self.state_root) / run_delivery.RECEIPTS_DIRNAME / "run-a.json"
            self.assertFalse(receipt.exists(),
                             "the run that never had a child has no receipt: %s" % receipt)
            leftovers = sorted(path.name for path in self.authority.iterdir()
                               if path.name not in ("state.json", "journal.jsonl"))
            self.assertEqual(leftovers, [],
                             "no staged file is left behind: %s" % leftovers)
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_no_child_slot_that_claims_to_be_starting_is_refused(self):
        """A run that really closed cannot be declared to be in flight.

        The premise is the real one and the two phases are changed
        together, because they express one and the same fact.  The gate
        of the anchor refuses the claim and the real cancellation writes
        nothing.
        """
        self.assert_the_in_flight_claim_is_refused("STARTING")

    def test_a_no_child_slot_that_claims_to_be_running_is_refused(self):
        """A run that really closed cannot be declared to be running.

        The premise is the real one and the two phases are changed
        together, because they express one and the same fact.  The gate
        of the anchor refuses the claim and the real cancellation writes
        nothing.
        """
        self.assert_the_in_flight_claim_is_refused("RUNNING")

    def test_a_late_cancel_of_a_no_child_run_does_not_set_the_in_flight_flags(self):
        """A late cancellation never claims that a run is still in flight.

        The premise is the real one: the start of the child failed before
        the recorder was created, so the producer committed the slim no
        child terminal of that run and the slot of that run holds the
        anchor of that very event.

        The owner asks for a cancellation after that terminal and the
        authority really records it as a **late** request of that very
        anchor.  The in flight flags of the authority and of the slot stay
        false: a request that arrives after a terminal never claims that
        the run is still running, it is a request of a run that is closed.
        """
        anchor = self.run_that_never_had_a_child()
        code, payload = self.cli("request-cancel", "--run-id", "run-a")
        self.assertEqual(code, 0, "the late cancellation is recorded: %s" % payload)
        self.assertEqual(payload.get("result"), "ALREADY_TERMINAL",
                         "the late cancellation of that terminal is recorded: %s" % payload)
        state = self.state()
        requests = state.get("late_cancel_requests") or []
        self.assertEqual(len(requests), 1, "the authority keeps the one request: %s" % requests)
        self.assertEqual(requests[0].get("terminal_event_id"), anchor.get("event_id"),
                         "the request names the anchor of that terminal: %s" % requests[0])
        self.assertEqual(requests[0].get("terminal_sequence"), anchor.get("sequence"),
                         "the request names the sequence of that anchor: %s" % requests[0])
        self.assertFalse(state.get("cancel_requested"),
                         "a late request does not claim that the run is in flight: %s" % state)
        self.assertFalse((state.get("slot") or {}).get("cancel_requested"),
                         "a late request does not claim that the slot is in flight: %s" % state)
        self.assertFalse(state.get("pending_audit"),
                         "no pending write is left behind: %s" % state)
        self.assertIsNone(state.get("write_lease"),
                          "no write lease is left behind: %s" % state)
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertNotIn("history_problems", status,
                         "the history of that authority has no problem: %s" % status)
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the authority is still blocked by the run that never had a "
                         "child: %s" % status)


    # ------------------------------------------------------------------
    # P075-01 / P075-02: the candidate terminal of this run and the
    # resource of a slot that keeps a responsibility
    # ------------------------------------------------------------------

    def run_that_never_qualified(self):
        """A real run that really closed but never qualified.

        The premise is the real one: the child of the run really came
        back with an exit that the ticket did not expect, so the producer
        committed the **detailed** terminal of that run: its resource
        settled (CLEAN) but its metadata was not certified, the run was
        never published and the authority holds no admission event for it.
        The slot of that run is TERMINAL and it holds the anchor of that
        terminal.
        """
        self.fake.inner_exit = 7
        try:
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        finally:
            self.fake.inner_exit = 0
        self.assertEqual(code, 2, "the run never qualified: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("phase"), "TERMINAL",
                         "the slot of that run is closed: %s" % state)
        self.assertEqual(slot.get("resource_status"), "CLEAN",
                         "the resource of that run settled: %s" % state)
        self.assertIs(slot.get("metadata_ok"), False,
                      "the metadata of that run is not certified: %s" % state)
        self.assertEqual(slot.get("publication"), "NONE",
                         "the run that never qualified is never published: %s" % state)
        anchor = slot.get("terminal") or {}
        self.assertTrue(anchor.get("event_id"),
                        "the slot holds the anchor of that terminal: %s" % state)
        records = run_delivery.read_journal(self.authority)
        admitted = [record for record in records if record.get("action") == "run-admitted"]
        self.assertEqual(admitted, [],
                         "the run that never qualified is never admitted: %s" % records)
        terminals = [record for record in records if record.get("action") == "run-terminal"]
        self.assertEqual(len(terminals), 1,
                         "the terminal of that run is committed: %s" % records)
        return dict(anchor)

    def the_slot_claims_the_phase_of(self, phase):
        """Make the slot claim that phase, and nothing else.

        The lifecycle of a slot is one fact that the authority phase and
        the slot phase both express: **both** are changed together, so
        that the relation of the two phases still holds.  The anchor of
        the slot, its resource, its identity and every other fact keep
        their value.
        """
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        slot = dict(original.get("slot") or {})
        slot["phase"] = phase
        broken["slot"] = slot
        broken["phase"] = phase
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_terminal_of_the_run_claims_another_command(self, command_id):
        """Make the committed terminal of this run carry another command.

        Only the command of the detail of that terminal changes: the
        journal stays continuous, the sequence, the previous head, the
        event id and the head of the authority keep their values, and the
        run id of the terminal, its resource and its exits are the ones
        that the producer really wrote.
        """
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal_path.read_bytes()
        lines = original.decode("utf-8").splitlines(True)
        broken = []
        changed = False
        for line in lines:
            if not line.strip() or changed:
                broken.append(line)
                continue
            record = json.loads(line)
            if record.get("action") == "run-terminal":
                detail = dict(record.get("detail") or {})
                detail["command_id"] = command_id
                record = dict(record)
                record["detail"] = detail
                line = json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                changed = True
            broken.append(line)
        self.assertTrue(changed, "the run really committed a terminal")
        journal_path.write_text("".join(broken))
        return journal_path.read_bytes(), original

    def test_a_contradictory_terminal_of_this_run_is_not_a_run_in_flight(self):
        """A terminal of this run that contradicts the slot is a broken history.

        The premise is the real one: the child of the run really came
        back with an exit that the ticket did not expect, so the producer
        committed the detailed terminal of that run: its resource settled
        but its metadata was not certified and the run was never
        published.  The reservation of the run, the head of the authority
        and the journal of that run are the ones that the producer really
        wrote.

        The slot is then dressed as a run in flight: the authority phase
        and the slot phase are both RUNNING, because they express one and
        the same fact, the anchor of the slot is removed and the terminal
        of that run claims another command.  The six identities of the
        slot are still legal shapes.

        That terminal is the candidate of **this** run: it sits after the
        reservation that is proved and it carries the run id of that run.
        It contradicts the slot, and that contradiction is a broken
        history and not the absence of a terminal: the status names it
        and the real cancellation of the same owner is refused by the
        gate of the anchor.  It writes nothing: no in flight flag, no
        event, no head, no lease and no pending write.
        """
        self.run_that_never_qualified()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        try:
            # Only the command of the committed terminal changes; the
            # journal stays continuous and its head does not move.
            broken_journal, _original = self.the_terminal_of_the_run_claims_another_command(
                "direct-other")
            self.assertNotEqual(broken_journal, original_journal,
                                "the terminal of the run really changed")
            # The slot is then dressed as a run in flight: the two phases
            # change together and the anchor of the slot is removed.
            broken = json.loads(original_state.decode("utf-8"))
            slot = dict(broken.get("slot") or {})
            self.assertTrue(slot.get("terminal"),
                            "the premise holds the anchor of the terminal: %s" % broken)
            slot["terminal"] = None
            slot["phase"] = "RUNNING"
            broken["slot"] = slot
            broken["phase"] = "RUNNING"
            state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
            broken_state = state_path.read_bytes()
            # The status names the contradiction between the slot and the
            # terminal of that run.
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assertNotEqual(status.get("admission"), "READY",
                                "the broken relation is not an executable authority: %s"
                                % status)
            problems = status.get("history_problems") or []
            self.assertTrue(any("the command_id of the terminal of that run does not "
                                "match the run" in problem for problem in problems),
                            "the contradiction is named: %s" % problems)
            self.assertFalse(any("the slot of a run that closed needs the anchor of "
                                 "its terminal" in problem for problem in problems),
                             "the terminal of that run is not simply missing: %s" % problems)
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), broken_journal,
                             "the status wrote no journal byte")
            # The real cancellation of the same owner is refused by the gate
            # of the anchor and it writes nothing at all.
            code, refused = self.cli("request-cancel", "--run-id", "run-a")
            self.assertEqual(code, 2, "the cancellation is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the gate of the anchor refuses the request: %s" % refused)
            refused_problems = ((refused.get("detail") or {}).get("problems") or [])
            self.assertTrue(any("the command_id of the terminal of that run does not "
                                "match the run" in problem
                                for problem in refused_problems),
                            "the contradiction is named by the refusal: %s" % refused)
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the refused cancellation wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), broken_journal,
                             "the refused cancellation wrote no journal byte")
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertFalse(after.get("cancel_requested"),
                             "no in flight flag was set: %s" % after)
            self.assertFalse((after.get("slot") or {}).get("cancel_requested"),
                             "no in flight flag was set on the slot: %s" % after)
            self.assertFalse(after.get("pending_audit"),
                             "no pending write is left behind: %s" % after)
            self.assertIsNone(after.get("write_lease"),
                              "no write lease is left behind: %s" % after)
            self.assertEqual(after.get("committed_head"),
                             json.loads(broken_state.decode("utf-8")).get("committed_head"),
                             "the committed head did not move: %s" % after)
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("request-cancel", actions,
                             "no ordinary cancellation was written: %s" % actions)
            self.assertNotIn("request-cancel-already-terminal", actions,
                             "no late cancellation was written: %s" % actions)
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_an_unknown_slot_that_holds_a_settled_terminal_is_refused(self):
        """A slot of an unknown resource cannot hold the anchor of a settled terminal.

        The premise is the real one: the start of the child failed before
        the recorder was created, so the producer committed the slim no
        child terminal of that run and the slot of that run holds the
        anchor of that very event.  Its resource settled: that run never
        had a child and it settled that.

        Only the lifecycle of that slot is changed: the authority phase
        and the slot phase are both UNKNOWN, because they express one and
        the same fact.  The anchor, the resource, the reservation, the
        owner and every other fact keep their value.

        A slot that is UNKNOWN keeps the responsibility of a resource
        that never settled; the run of that slot settled its resource, so
        the slot is a closed run that is dressed as an open one.  The
        status names the contradiction and the authority is not healthy.
        """
        anchor = self.run_that_never_had_a_child()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.the_slot_claims_the_phase_of("UNKNOWN")
        try:
            broken = json.loads(broken_state.decode("utf-8"))
            self.assertEqual((broken.get("slot") or {}).get("terminal"), anchor,
                             "the anchor of that terminal is untouched: %s" % broken)
            self.assertEqual((broken.get("slot") or {}).get("resource_status"), "NO_CHILD",
                             "the resource of that run is untouched: %s" % broken)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assertNotEqual(status.get("admission"), "READY",
                                "the broken relation is not an executable authority: %s"
                                % status)
            problems = status.get("history_problems") or []
            self.assertTrue(any("the slot of an unknown resource holds the anchor of a "
                                "terminal that settled its resource" in problem
                                for problem in problems),
                            "the contradiction is named: %s" % problems)
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the status wrote no journal byte")
            code, refused = self.cli("request-cancel", "--run-id", "run-a")
            self.assertEqual(code, 2, "the cancellation is refused: %s" % refused)
            # The slot is UNKNOWN, so the **earlier** gate of the unresolved
            # resource refuses the request and the gate of the anchor is
            # never reached by this entry.  That earlier refusal is not
            # evidence that the anchor relation was proved: the status
            # above is the evidence of that.
            self.assertEqual(refused.get("reason"), "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                             "the resource holds the responsibility: %s" % refused)
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the refused cancellation wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused cancellation wrote no journal byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_an_unknown_slot_that_holds_a_clean_terminal_is_refused(self):
        """A slot of an unknown resource cannot hold the anchor of a clean terminal.

        The premise is the real one: the child of the run really came
        back with an exit that the ticket did not expect, so the producer
        committed the detailed terminal of that run: its resource settled
        (CLEAN) but its metadata was not certified and the run was never
        published.

        Only the lifecycle of that slot is changed: the authority phase
        and the slot phase are both UNKNOWN, because they express one and
        the same fact.  The anchor, the resource, the reservation and
        every other fact keep their value.

        The resource of that run settled, so the slot is a closed run that
        is dressed as an open one: the status names the contradiction and
        the authority is not healthy.
        """
        anchor = self.run_that_never_qualified()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.the_slot_claims_the_phase_of("UNKNOWN")
        try:
            broken = json.loads(broken_state.decode("utf-8"))
            self.assertEqual((broken.get("slot") or {}).get("terminal"), anchor,
                             "the anchor of that terminal is untouched: %s" % broken)
            self.assertEqual((broken.get("slot") or {}).get("resource_status"), "CLEAN",
                             "the resource of that run is untouched: %s" % broken)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assertNotEqual(status.get("admission"), "READY",
                                "the broken relation is not an executable authority: %s"
                                % status)
            problems = status.get("history_problems") or []
            self.assertTrue(any("the slot of an unknown resource holds the anchor of a "
                                "terminal that settled its resource" in problem
                                for problem in problems),
                            "the contradiction is named: %s" % problems)
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the status wrote no journal byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_an_unknown_slot_of_an_unsettled_resource_keeps_its_responsibility(self):
        """A slot of a resource that never settled keeps its responsibility.

        The premise is the real one: the child of the run really came
        back with an exit that could not be read and its recorder really
        still held a live group member, so the producer committed the
        terminal of that run, its resource never settled (DIRTY) and the
        slot of that run is UNKNOWN and holds the anchor of that terminal.

        That is the shape that keeps a responsibility: the resource of the
        slot and the resource of the terminal that it anchors are the same
        unsettled resource, the history of that authority is provable and
        the status carries **no** list of history problems.  The write
        entry is refused by the resource that holds it and not by the
        history, and the responsibility is not cleared.
        """
        self.fake.exit_text = "not-a-number"
        with mock.patch.object(run_delivery, "scan_group_members",
                               return_value=([{"pid": 555, "state": "S",
                                               "start_ticks": 3}], 0, 0)):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the run never qualified: %s" % payload)
        self.assertEqual(payload.get("resource_status"), "DIRTY",
                         "the resource of that run never settled: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("phase"), "UNKNOWN",
                         "the slot of that run is unknown: %s" % state)
        self.assertEqual(slot.get("resource_status"), "DIRTY",
                         "the resource of that run never settled: %s" % state)
        self.assertTrue(slot.get("terminal"),
                        "the slot holds the anchor of that terminal: %s" % state)
        code, status = self.cli("status")
        self.assertEqual(code, 0, "the status reports the authority: %s" % status)
        self.assertEqual(status.get("history_problems"), None,
                         "a responsibility that is really kept is not a broken history: %s"
                         % status)
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the resource holds the authority: %s" % status)
        self.assertEqual(status.get("state_blocked_reason"),
                         "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                         "the reason of the run stays visible: %s" % status)
        code, refused = self.cli("begin-write")
        self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
        self.assertEqual(refused.get("reason"), "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                         "the resource holds the responsibility: %s" % refused)
        after = self.state()
        self.assertIsNone(after.get("write_lease"),
                          "no write lease is taken: %s" % after)


    # ------------------------------------------------------------------
    # P077: the proved history and the current authority must agree
    # ------------------------------------------------------------------

    def run_that_never_settled(self):
        """A real run whose resource never settled.

        The premise is the real one: the exit of the child cannot be read
        and the recorder of the run still holds a live group member, so the
        producer committed the terminal of that run with an unsettled
        resource (DIRTY).  The slot of that run is UNKNOWN, it holds the
        anchor of that terminal, its publication is NONE, the authority is
        blocked with the reason of that responsibility and it keeps the
        owner of that run.
        """
        self.fake.exit_text = "not-a-number"
        try:
            with mock.patch.object(run_delivery, "scan_group_members",
                                   return_value=([{"pid": 555, "state": "S",
                                                   "start_ticks": 3}], 0, 0)):
                code, payload = self.cli("run", "--command-id", "direct",
                                         "--run-id", "run-a")
        finally:
            self.fake.exit_text = None
        self.assertEqual(code, 2, "the run never qualified: %s" % payload)
        self.assertEqual(payload.get("resource_status"), "DIRTY",
                         "the resource of that run never settled: %s" % payload)
        state = self.state()
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("phase"), "UNKNOWN",
                         "the slot of that run is unknown: %s" % state)
        self.assertEqual(slot.get("publication"), "NONE",
                         "that run never published: %s" % state)
        self.assertEqual(state.get("phase"), "UNKNOWN",
                         "the authority follows that slot: %s" % state)
        self.assertEqual(state.get("admission"), "BLOCKED",
                         "the authority is blocked by that resource: %s" % state)
        self.assertEqual(state.get("blocked_reason"),
                         "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                         "the reason of that responsibility is named: %s" % state)
        self.assertTrue(slot.get("owner_task"),
                        "the slot keeps the owner of that run: %s" % state)
        anchor = slot.get("terminal") or {}
        self.assertTrue(anchor.get("event_id"),
                        "the slot holds the anchor of that terminal: %s" % state)
        return dict(anchor)

    def the_slot_of_the_unsettled_run_is_dropped(self):
        """Drop the slot that keeps the responsibility of an unsettled run.

        The lifecycle of the authority and the slot that keeps its
        responsibility are two expressions of one fact, and this mutation
        changes **both**: the authority claims to be TERMINAL and it holds
        no slot at all.  Everything else keeps its value: the journal,
        the head, the binding, the reason of that responsibility, the
        owner and the evidence of the resource that never settled.
        """
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        broken["slot"] = None
        broken["phase"] = "TERMINAL"
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_admission_claims_to_be_ready(self):
        """Make the admission of the authority claim to be READY.

        Only that one field changes: the run of that ticket really failed
        and it was never published, and every other fact of the state
        keeps its value.
        """
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        broken["admission"] = "READY"
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_unknown_slot_claims_an_open_publication(self):
        """Make the unknown slot claim that a publication really started.

        Only that one field of the slot changes: the run whose resource
        never settled never published, and every other fact keeps its
        value.
        """
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        slot = dict(original.get("slot") or {})
        slot["publication"] = "BLOCKED"
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_unknown_reason_is_cleared(self):
        """Clear the reason of the responsibility that is kept.

        Only that one field of the authority changes: the reason names
        the responsibility that the unknown resource keeps, and every
        other fact keeps its value.
        """
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        broken["blocked_reason"] = None
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_terminal_of_that_run_claims(self, run_id, resource_status):
        """Make the terminal of that run report another resource.

        The terminal is chosen by the run id **and** by the reservation
        interval of that run: the terminal of the reservation that the
        anchor of the slot follows, and never the first terminal of the
        journal.  Only the resource of its detail changes: the sequence,
        the previous head, the event id, the run id and every other field
        of that record keep their values and the prefix stays continuous.
        """
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original = journal_path.read_bytes()
        records = [json.loads(line) for line in
                   original.decode("utf-8").splitlines() if line.strip()]
        reservations = [record for record in records
                        if record.get("action") == "run-starting"
                        and (record.get("detail") or {}).get("run_id") == run_id]
        self.assertTrue(reservations,
                        "that run was really reserved: %s" % records)
        first = reservations[0]
        following = [record.get("sequence") for record in reservations[1:]]
        candidates = [record for record in records
                      if record.get("action") in ("run-terminal", "run-no-child")
                      and (record.get("detail") or {}).get("run_id") == run_id
                      and record.get("sequence") > first.get("sequence")
                      and all(record.get("sequence") < limit for limit in following)]
        self.assertEqual(len(candidates), 1,
                         "that run committed exactly one terminal: %s" % candidates)
        target = candidates[0]
        lines = original.decode("utf-8").splitlines(True)
        broken = []
        changed = 0
        for line in lines:
            if not line.strip():
                broken.append(line)
                continue
            record = json.loads(line)
            if record.get("event_id") == target.get("event_id"):
                detail = dict(record.get("detail") or {})
                detail["resource_status"] = resource_status
                record = dict(record)
                record["detail"] = detail
                line = json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                changed += 1
            broken.append(line)
        self.assertEqual(changed, 1, "exactly one terminal of that run changed")
        journal_path.write_text("".join(broken))
        return journal_path.read_bytes(), original

    def the_slot_claims_another_release(self, digest):
        """Make the slot of the authority claim another release.

        Only that one field of the slot changes: it names another legal
        digest and nothing else.  No rebind really happened, so the
        history does not install that binding.
        """
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        slot = dict(original.get("slot") or {})
        slot["release_sha256"] = digest
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_publication_of_the_run_claims_none(self):
        """Make the open publication of the run claim that it never started.

        Only the publication of the slot changes: the terminal of that run
        really qualified, its publication really started and it never
        completed, and the slot now claims that it never published.
        """
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        slot = dict(original.get("slot") or {})
        slot["publication"] = "NONE"
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_reason_of_the_responsibility_is_blank(self):
        """Make the reason of the responsibility blank.

        Only that one field of the authority changes: it becomes a single
        ASCII space and names nothing.
        """
        state_path = self.authority / run_delivery.STATE_FILENAME
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        broken["blocked_reason"] = " "
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_running_run_of_the_authority(self):
        """A real run that is really running and whose owner really waits.

        The premise is the real one: the recorder of the run is really
        created, its child really comes back and the owner really enters
        the wait of that child.  The terminal of the run is not committed
        yet: the run is in flight and it keeps the responsibility of its
        owner.

        The thread of the run and the gate of that wait are returned, so
        that the case can observe the authority while the run is really
        in flight and can release and join the thread before it ends.
        """
        gate = threading.Event()
        self.fake.wait_gate = gate
        real_commit = run_delivery.commit_event

        def commit_and_signal(authority, new_state, action, detail=None, proof=None,
                              terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                                 terminal_anchor, expected_promises)
            if action == "run-running":
                self.fake.wait_entered.set()
            return result

        holder = {}

        def worker():
            try:
                holder["result"] = run_delivery.command_run(self.run_args())
            except Exception as error:  # pragma: no cover - the failure is reported
                holder["error"] = repr(error)

        with mock.patch.object(run_delivery, "commit_event", commit_and_signal):
            thread = threading.Thread(target=worker, daemon=True)
            thread.start()
            self.assertTrue(self.fake.wait_entered.wait(20),
                            "the run must reach the wait of its child")
        return thread, gate, holder

    def assert_the_history_gate_refused(self, status, named):
        """The status names the broken relation and is not executable."""
        self.assertNotEqual(status.get("admission"), "READY",
                            "the broken authority is not executable: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any(named in problem for problem in problems),
                        "the broken relation is named: %s" % problems)
        return problems


    def test_a_dropped_unsettled_slot_takes_no_lease_and_no_rebind(self):
        """The responsibility of a run that never settled cannot disappear.

        The premise is the real one: the resource of the run never
        settled, so the producer committed the terminal of that run with
        an unsettled resource, the slot of that run is UNKNOWN and it
        holds the anchor of that terminal.  The authority is blocked with
        the reason of that responsibility and the slot keeps its owner.

        The slot that keeps that responsibility is then dropped and the
        authority claims to be TERMINAL.  The journal, the head, the
        binding, the reason and the evidence of the resource all stay.

        The write entry and a legal rebind of a higher generation are
        both refused: a responsibility that never settled is never
        cleared by a rebind and never by a new ticket.  Nothing is
        written: no event, no lease, no binding and no head.
        """
        self.run_that_never_settled()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.the_slot_of_the_unsettled_run_is_dropped()
        try:
            broken = json.loads(broken_state.decode("utf-8"))
            self.assertIsNone(broken.get("slot"),
                              "the slot that kept the responsibility is dropped: %s" % broken)
            self.assertEqual(broken.get("phase"), "TERMINAL",
                             "the authority claims to be closed: %s" % broken)
            self.assertEqual(broken.get("blocked_reason"),
                             "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                             "the reason of that responsibility is untouched: %s" % broken)
            self.assertEqual(broken.get("bound_release_sha256"),
                             original.get("bound_release_sha256"),
                             "the binding is untouched: %s" % broken)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the journal is untouched")
            # The status names the dropped responsibility.
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "the run whose resource never settled must keep its slot")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            # The write entry is refused and it writes nothing.
            code, refused = self.cli("begin-write")
            self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the common history gate refuses the write: %s" % refused)
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
            self.assertFalse(after.get("pending_audit"),
                             "no pending write is left behind: %s" % after)
            self.assertEqual(after.get("committed_head"), original.get("committed_head"),
                             "the committed head did not move: %s" % after)
            self.assertEqual(after.get("bound_release_sha256"),
                             original.get("bound_release_sha256"),
                             "the binding did not move: %s" % after)
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("begin-write", actions, "no event was written: %s" % actions)
            # A legal rebind of a higher generation is refused as well.
            self.release_path = self.root / "TICKET_HIGHER.json"
            higher = self.make_a_legal_ticket("PROC0_TEST_TICKET_HIGHER", 2, "run-higher",
                                              "capture-higher", "ticket-higher")
            self.write_release(higher)
            code, refused = self.cli("rebind")
            self.assertEqual(code, 2, "the rebind is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the common history gate refuses the rebind: %s" % refused)
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertEqual(after.get("bound_release_sha256"),
                             original.get("bound_release_sha256"),
                             "the binding did not move: %s" % after)
            self.assertEqual(after.get("generation"), original.get("generation"),
                             "the generation did not move: %s" % after)
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("rebind", actions, "no rebind was written: %s" % actions)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused rebind wrote no journal byte")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the refused rebind wrote no state byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_ready_admission_after_a_no_child_run_starts_no_run(self):
        """A ready admission must not stand on a run that never published.

        The premise is the real one: the start of the child failed before
        the recorder was created, so the producer committed the slim no
        child terminal of that run and the authority is blocked with the
        reason of that run.  That run was never published.

        Only the admission of the authority changes: it claims to be
        READY while the run of that ticket failed and was never
        published.

        The status does not report a ready authority, and the second
        allocation of that same ticket really runs: it appends no
        reservation, it starts no child, and the journal, the head and the
        authority keep their bytes.
        """
        self.run_that_never_had_a_child()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.the_admission_claims_to_be_ready()
        try:
            self.assertEqual(json.loads(broken_state.decode("utf-8")).get("admission"),
                             "READY", "the admission really claims to be ready")
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "a ready authority must not stand on an unfinished run "
                        "of its binding")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            # The second allocation of that same ticket is legal and unused:
            # it may not start because the run of that ticket failed.
            calls = len(self.fake.calls)
            # Before the refused run, the second run of that ticket had no
            # record at all: only the first run was ever reserved.
            before = run_delivery.read_journal(self.authority)
            second_run_before = [record for record in before
                                 if (record.get("detail") or {}).get("run_id") == "run-b"]
            self.assertEqual(second_run_before, [],
                             "the second run was never reserved before: %s" % before)
            code, refused = self.cli("run", "--command-id", "direct-fail",
                                     "--run-id", "run-b")
            self.assertEqual(code, 2, "the run is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the common history gate refuses the run: %s" % refused)
            self.assertEqual(len(self.fake.calls), calls,
                             "no child was started: %s" % self.fake.calls)
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertEqual(after.get("committed_head"), original.get("committed_head"),
                             "the committed head did not move: %s" % after)
            self.assertEqual(after.get("slot"), original.get("slot"),
                             "the slot of the authority is untouched: %s" % after)
            # The reservation of the second run is what the refused run
            # would have appended: before the refusal that run had no
            # record at all, and after it the journal is byte for byte the
            # one that was there, so the first run keeps its own
            # reservation and its own terminal.
            records = run_delivery.read_journal(self.authority)
            second_run_after = [record for record in records
                                if (record.get("detail") or {}).get("run_id") == "run-b"]
            self.assertEqual(second_run_after, [],
                             "the refused run appended no reservation: %s" % records)
            first_run_before = [record for record in before
                                if (record.get("detail") or {}).get("run_id") == "run-a"]
            first_run_after = [record for record in records
                              if (record.get("detail") or {}).get("run_id") == "run-a"]
            self.assertEqual(first_run_after, first_run_before,
                             "the reservation and the terminal of the first run are "
                             "untouched: %s" % records)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused run wrote no journal byte")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the refused run wrote no state byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_ready_admission_after_a_failed_qualification_starts_no_run(self):
        """A ready admission must not stand on a run that never published.

        The premise is the real one: the child of the run really came
        back with an exit that the ticket did not expect, so the producer
        committed the detailed terminal of that run, its resource settled
        but its metadata was not certified and the run was never
        published.  The authority is blocked with the reason of that run.

        Only the admission of the authority changes: it claims to be
        READY while the run of that ticket failed and was never
        published.

        The status does not report a ready authority, and the second
        allocation of that same ticket really runs: it appends no
        reservation, it starts no child, and the journal, the head and the
        authority keep their bytes.
        """
        self.run_that_never_qualified()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.the_admission_claims_to_be_ready()
        try:
            self.assertEqual(json.loads(broken_state.decode("utf-8")).get("admission"),
                             "READY", "the admission really claims to be ready")
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "a ready authority must not stand on an unfinished run "
                        "of its binding")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            calls = len(self.fake.calls)
            # Before the refused run, the second run of that ticket had no
            # record at all: only the first run was ever reserved.
            before = run_delivery.read_journal(self.authority)
            second_run_before = [record for record in before
                                 if (record.get("detail") or {}).get("run_id") == "run-b"]
            self.assertEqual(second_run_before, [],
                             "the second run was never reserved before: %s" % before)
            code, refused = self.cli("run", "--command-id", "direct-fail",
                                     "--run-id", "run-b")
            self.assertEqual(code, 2, "the run is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the common history gate refuses the run: %s" % refused)
            self.assertEqual(len(self.fake.calls), calls,
                             "no child was started: %s" % self.fake.calls)
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertEqual(after.get("committed_head"), original.get("committed_head"),
                             "the committed head did not move: %s" % after)
            self.assertEqual(after.get("slot"), original.get("slot"),
                             "the slot of the authority is untouched: %s" % after)
            # The reservation of the second run is what the refused run
            # would have appended: before the refusal that run had no
            # record at all, and after it the journal is byte for byte the
            # one that was there, so the first run keeps its own
            # reservation and its own terminal.
            records = run_delivery.read_journal(self.authority)
            second_run_after = [record for record in records
                                if (record.get("detail") or {}).get("run_id") == "run-b"]
            self.assertEqual(second_run_after, [],
                             "the refused run appended no reservation: %s" % records)
            first_run_before = [record for record in before
                                if (record.get("detail") or {}).get("run_id") == "run-a"]
            first_run_after = [record for record in records
                              if (record.get("detail") or {}).get("run_id") == "run-a"]
            self.assertEqual(first_run_after, first_run_before,
                             "the reservation and the terminal of the first run are "
                             "untouched: %s" % records)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused run wrote no journal byte")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the refused run wrote no state byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_an_unknown_slot_that_claims_an_open_publication_is_refused(self):
        """A run whose resource never settled never published.

        The premise is the real one: the resource of the run never
        settled, so the slot of that run is UNKNOWN, its publication is
        NONE and the authority is blocked with the reason of that
        responsibility.

        Only the publication of that slot changes: it claims that a
        publication really started.  A slot whose resource never settled
        cannot carry an open publication, and the relation is proved for
        the state and not only beside the anchor of the slot.

        The status names the contradiction and the authority is not
        healthy; the broken state is left exactly as the injection left
        it.
        """
        self.run_that_never_settled()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.the_unknown_slot_claims_an_open_publication()
        try:
            broken = json.loads(broken_state.decode("utf-8"))
            self.assertEqual((broken.get("slot") or {}).get("publication"), "BLOCKED",
                             "the slot really claims an open publication: %s" % broken)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "an unknown slot cannot carry an open publication")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the status wrote no journal byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_an_unknown_slot_without_a_reason_is_refused(self):
        """The reason of an unresolved resource is never cleared.

        The premise is the real one: the resource of the run never
        settled, so the slot of that run is UNKNOWN, the authority is
        blocked with the reason of that responsibility and the reason
        names the responsibility that is kept.

        Only that reason changes: it is cleared.  An authority that holds
        an unknown resource without a reason has no responsibility left
        to name, and the relation is proved for the state and not only
        beside the anchor of the slot.

        The status names the contradiction and the authority is not
        healthy; the broken state is left exactly as the injection left
        it.
        """
        self.run_that_never_settled()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        broken_state, original = self.the_unknown_reason_is_cleared()
        try:
            broken = json.loads(broken_state.decode("utf-8"))
            self.assertIsNone(broken.get("blocked_reason"),
                              "the reason of that responsibility is really cleared: %s"
                              % broken)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "an unknown resource must keep the reason of that responsibility")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the status wrote no journal byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)


    def test_an_older_unsettled_run_is_not_covered_by_a_later_terminal(self):
        """A later terminal never covers the responsibility of an older run.

        The premise is the real one: the run of the first ticket really
        closed and never qualified (its resource settled but its metadata
        was not certified and it was never published), and then a **real**
        higher generation ticket really took the authority and its run
        really closed without a child.  The state, the head, the binding
        and the legitimate successor keep their values.

        Only one fact changes: the terminal of the **older** run reports
        a resource that never settled.  That responsibility is still open
        and the current slot is the slot of the **later** run, so the
        responsibility of the older run would disappear with it.

        The status names the open responsibility, and the write entry and
        a legal higher generation rebind are both refused: nothing is
        written, no lease is taken, no binding and no head move.
        """
        self.run_that_never_qualified()
        # A real higher generation ticket takes the authority and its run
        # really closes without a child.
        self.release_path = self.root / "TICKET_B.json"
        higher = self.make_a_legal_ticket("PROC0_TEST_TICKET_B", 2, "run-b",
                                          "capture-b", "ticket-b")
        self.write_release(higher)
        code, payload = self.cli("rebind")
        self.assertEqual(code, 0, "the second ticket takes the authority: %s" % payload)
        with mock.patch.object(run_delivery.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-b")
        self.assertEqual(code, 2, "the run of the second ticket never had a child: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("run_id"), "run-b",
                         "the current slot is the slot of the second run: %s" % state)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        try:
            broken_journal, _original = self.the_terminal_of_that_run_claims(
                "run-a", "DIRTY")
            self.assertNotEqual(broken_journal, original_journal,
                                "the older terminal really changed: %s" % broken_journal)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "the run whose resource never settled must keep its slot")
            self.assertEqual(journal_path.read_bytes(), broken_journal,
                             "the status wrote no journal byte")
            # The write entry is refused and it writes nothing.
            code, refused = self.cli("begin-write")
            self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the common history gate refuses the write: %s" % refused)
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
            self.assertFalse(after.get("pending_audit"),
                             "no pending write is left behind: %s" % after)
            self.assertEqual(after.get("committed_head"),
                             json.loads(original_state.decode("utf-8")).get("committed_head"),
                             "the committed head did not move: %s" % after)
            self.assertEqual(after.get("bound_release_sha256"),
                             json.loads(original_state.decode("utf-8")).get("bound_release_sha256"),
                             "the binding did not move: %s" % after)
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("begin-write", actions, "no event was written: %s" % actions)
            # A legal higher generation rebind is refused as well.
            self.release_path = self.root / "TICKET_C.json"
            third = self.make_a_legal_ticket("PROC0_TEST_TICKET_C", 3, "run-c",
                                             "capture-c", "ticket-c")
            self.write_release(third)
            code, refused = self.cli("rebind")
            self.assertEqual(code, 2, "the rebind is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the common history gate refuses the rebind: %s" % refused)
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertEqual(after.get("bound_release_sha256"),
                             json.loads(original_state.decode("utf-8")).get("bound_release_sha256"),
                             "the binding did not move: %s" % after)
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("rebind", actions, "no rebind was written: %s" % actions)
            self.assertEqual(journal_path.read_bytes(), broken_journal,
                             "the refused rebind wrote no journal byte")
            self.assertEqual(state_path.read_bytes(), original_state,
                             "the refused rebind wrote no state byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_running_run_that_loses_its_slot_takes_no_lease(self):
        """A run that is really running keeps its slot and its responsibility.

        The premise is the real one: the recorder of the run is really
        created, its child really comes back and the owner really enters
        the wait of that child.  The terminal of the run is not committed
        yet: the run is in flight and it keeps the responsibility of its
        owner.

        The slot that keeps that responsibility is then dropped and the
        authority claims to be TERMINAL.  The in flight run is proved by
        the events of the prefix, not by the claims of the state.

        The status names the open run and the write entry is refused.  The
        facts are read while the run is really in flight, and the gate of
        that wait is released and the thread of the run is joined before
        this case ends: no background thread is left behind.
        """
        thread, gate, holder = self.the_running_run_of_the_authority()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        try:
            state = self.state()
            slot = state.get("slot") or {}
            self.assertEqual(slot.get("phase"), "RUNNING",
                             "the run is really in flight: %s" % state)
            self.assertIsNone(slot.get("terminal"),
                              "the run in flight has no terminal: %s" % state)
            broken_state, original = self.the_slot_of_the_unsettled_run_is_dropped()
            injected = json.loads(broken_state.decode("utf-8"))
            self.assertIsNone(injected.get("slot"),
                              "the slot that kept the run is dropped: %s" % injected)
            self.assertEqual(injected.get("phase"), "TERMINAL",
                             "the authority claims to be closed: %s" % injected)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "the run that never closed must keep its slot")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            code, refused = self.cli("begin-write")
            self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the common history gate refuses the write: %s" % refused)
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
            self.assertFalse(after.get("pending_audit"),
                             "no pending write is left behind: %s" % after)
            self.assertEqual(after.get("committed_head"),
                             json.loads(original_state.decode("utf-8")).get("committed_head"),
                             "the committed head did not move: %s" % after)
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("begin-write", actions, "no event was written: %s" % actions)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused write wrote no journal byte")
            # The authority is restored before the gate of the wait is
            # released, so that the run really finishes on the bytes it
            # expects and this case does not depend on a broken authority.
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        finally:
            # The gate of the wait is released and the thread of the run is
            # joined: no background thread is left behind.
            gate.set()
            thread.join(20)
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assertFalse(thread.is_alive(), "the thread of the run must be finished")
        self.assertIsNone(holder.get("error"), "the run raised: %s" % holder.get("error"))
        self.assertEqual(self.fake.waits, 1,
                         "the owner waited for its child exactly once: %s" % self.fake.waits)

    def test_a_ready_admission_with_an_unproved_release_starts_no_run(self):
        """A ready admission needs a binding that the history installed.

        The premise is the real one: the run of that ticket really closed
        without a child and it was never published, so the authority is
        blocked with the reason of that run.

        Two facts change: the admission claims to be READY and the slot
        claims another legal release.  **No** rebind really happened, so
        the history does not install that binding and the failed run of
        that ticket still holds it.

        The status does not report a ready authority, and the second
        allocation of that same ticket really runs into the refusal: it
        appends no reservation, it starts no child and the journal, the
        head and the authority keep their bytes.
        """
        self.run_that_never_had_a_child()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        try:
            broken_state, original = self.the_admission_claims_to_be_ready()
            broken_state, original = self.the_slot_claims_another_release("b" * 64)
            injected = json.loads(broken_state.decode("utf-8"))
            self.assertEqual(injected.get("admission"), "READY",
                             "the admission really claims to be ready: %s" % injected)
            self.assertEqual((injected.get("slot") or {}).get("release_sha256"), "b" * 64,
                             "the slot really claims another release: %s" % injected)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "a ready authority must not stand on an unfinished run "
                        "of its binding")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            calls = len(self.fake.calls)
            before = run_delivery.read_journal(self.authority)
            second_run_before = [record for record in before
                                 if (record.get("detail") or {}).get("run_id") == "run-b"]
            self.assertEqual(second_run_before, [],
                             "the second run was never reserved before: %s" % before)
            code, refused = self.cli("run", "--command-id", "direct-fail",
                                     "--run-id", "run-b")
            self.assertEqual(code, 2, "the run is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the common history gate refuses the run: %s" % refused)
            self.assertEqual(len(self.fake.calls), calls,
                             "no child was started: %s" % self.fake.calls)
            records = run_delivery.read_journal(self.authority)
            second_run_after = [record for record in records
                               if (record.get("detail") or {}).get("run_id") == "run-b"]
            self.assertEqual(second_run_after, [],
                             "the refused run appended no reservation: %s" % records)
            first_run_before = [record for record in before
                                if (record.get("detail") or {}).get("run_id") == "run-a"]
            first_run_after = [record for record in records
                              if (record.get("detail") or {}).get("run_id") == "run-a"]
            self.assertEqual(first_run_after, first_run_before,
                             "the reservation and the terminal of the first run are "
                             "untouched: %s" % records)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused run wrote no journal byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_ready_admission_after_a_closed_write_starts_no_run(self):
        """An earlier publication never covers a write that really closed.

        The premise is the real one: the run of that ticket really
        published, then a real write lease was really taken and really
        closed, so the authority is blocked with the reason of that
        closure and the historical published slot is still there.

        Only one fact changes: the admission claims to be READY.  The
        earlier publication of that ticket does not cover the closure that
        came after it: only an explicit new ticket may clear it.

        The status does not report a ready authority, and the second
        allocation of that same ticket really runs into the refusal: it
        appends no reservation, it starts no child and the journal, the
        head and the authority keep their bytes.
        """
        code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 0, "the run really published: %s" % payload)
        code, payload = self.cli("begin-write")
        self.assertEqual(code, 0, "the write lease is really taken: %s" % payload)
        nonce = payload["nonce"]
        code, payload = self.cli("end-write", "--nonce", nonce, "--generation", "1")
        self.assertEqual(code, 0, "the write really closed: %s" % payload)
        self.assertEqual(payload.get("blocked_reason"),
                         "STALE_PIN_AFTER_AUTHORIZED_SOURCE_CHANGE",
                         "the reason of that closure is named: %s" % payload)
        state = self.state()
        self.assertEqual(state.get("admission"), "BLOCKED",
                         "the authority is blocked by that closure: %s" % state)
        self.assertEqual((state.get("slot") or {}).get("publication"), "COMMITTED",
                         "the historical published slot is still there: %s" % state)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        try:
            broken_state, original = self.the_admission_claims_to_be_ready()
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "a ready authority must not stand on a closed write of "
                        "its binding")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            calls = len(self.fake.calls)
            before = run_delivery.read_journal(self.authority)
            second_run_before = [record for record in before
                                 if (record.get("detail") or {}).get("run_id") == "run-b"]
            self.assertEqual(second_run_before, [],
                             "the second run was never reserved before: %s" % before)
            code, refused = self.cli("run", "--command-id", "direct-fail",
                                     "--run-id", "run-b")
            self.assertEqual(code, 2, "the run is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the common history gate refuses the run: %s" % refused)
            self.assertEqual(len(self.fake.calls), calls,
                             "no child was started: %s" % self.fake.calls)
            records = run_delivery.read_journal(self.authority)
            second_run_after = [record for record in records
                               if (record.get("detail") or {}).get("run_id") == "run-b"]
            self.assertEqual(second_run_after, [],
                             "the refused run appended no reservation: %s" % records)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused run wrote no journal byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_a_publication_that_really_started_may_not_claim_none(self):
        """A publication that really started never claims that it never did.

        The premise is the real one: the receipt of the run could not be
        written, so the producer committed the terminal of that run, its
        metadata was certified, its publication really started and it
        never completed, and the authority is blocked with the reason of
        that open publication.

        Only one fact changes: the publication of the slot claims NONE.
        The terminal of that run really qualified and was never admitted,
        so the history shows a publication that really started.

        The status names the contradiction, and the write entry and a
        legal higher generation rebind are both refused: nothing is
        written, no lease is taken, no binding and no head move.
        """
        with mock.patch.object(run_delivery.os, "fdopen",
                               side_effect=OSError(28, "no space left on device")):
            code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertEqual(code, 2, "the receipt of that run could not be written: %s" % payload)
        state = self.state()
        self.assertEqual((state.get("slot") or {}).get("publication"), "PENDING",
                         "the publication of that run really started: %s" % state)
        self.assertEqual(state.get("admission"), "BLOCKED",
                         "the authority is blocked by that open publication: %s" % state)
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        try:
            broken_state, original = self.the_publication_of_the_run_claims_none()
            injected = json.loads(broken_state.decode("utf-8"))
            self.assertEqual((injected.get("slot") or {}).get("publication"), "NONE",
                             "the slot really claims that it never published: %s" % injected)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "the publication of that run really started and it never completed")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            code, refused = self.cli("begin-write")
            self.assertEqual(code, 2, "the write entry is refused: %s" % refused)
            self.assertEqual(refused.get("reason"), "SLOT_ANCHOR_UNRESOLVED",
                             "the common history gate refuses the write: %s" % refused)
            after = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)
            self.assertEqual(after.get("committed_head"),
                             json.loads(original_state.decode("utf-8")).get("committed_head"),
                             "the committed head did not move: %s" % after)
            actions = [record.get("action")
                       for record in run_delivery.read_journal(self.authority)]
            self.assertNotIn("begin-write", actions, "no event was written: %s" % actions)
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the refused write wrote no journal byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)

    def test_an_unknown_reason_may_not_be_blank(self):
        """The reason of an unresolved resource names that responsibility.

        The premise is the real one: the resource of the run never
        settled, so the slot of that run is UNKNOWN and the authority is
        blocked with the reason of that responsibility.

        Only that reason changes: it becomes a single ASCII space.  A
        reason that names nothing is not a reason, and the real code of
        that responsibility is not replaced by a new one.

        The status names the contradiction and the authority is not
        healthy; the broken state is left exactly as the injection left
        it.
        """
        self.run_that_never_settled()
        state_path = self.authority / run_delivery.STATE_FILENAME
        journal_path = self.authority / run_delivery.JOURNAL_FILENAME
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        try:
            broken_state, original = self.the_reason_of_the_responsibility_is_blank()
            injected = json.loads(broken_state.decode("utf-8"))
            self.assertEqual(injected.get("blocked_reason"), " ",
                             "the reason really names nothing: %s" % injected)
            code, status = self.cli("status")
            self.assertEqual(code, 0, "the status reports the authority: %s" % status)
            self.assert_the_history_gate_refused(
                status, "an unknown resource must keep the reason of that responsibility")
            self.assertEqual(state_path.read_bytes(), broken_state,
                             "the status wrote no state byte")
            self.assertEqual(journal_path.read_bytes(), original_journal,
                             "the status wrote no journal byte")
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)


if __name__ == "__main__":
    unittest.main(verbosity=2)
