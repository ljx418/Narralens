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
import hashlib
import importlib.util
import io
import json
import os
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


def load_tool(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


run_delivery = load_tool(TOOL_PATH, "run_delivery_tool")


def sha256_of(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class FakeRecorder:
    """Simulates the original recorder: it writes the six original pieces."""

    def __init__(self, recorder_dir, recorded_source):
        self.recorder_dir = Path(recorder_dir)
        self.recorded_source = recorded_source
        self.calls = []
        self.wait_called = False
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
            "phase": "BOOTSTRAP_CODE",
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
                    "runtime_class": "PURE_MOCK",
                    "expected_inner_exit": 0,
                    "allowed_phases": ["BOOTSTRAP_CODE"],
                },
                "direct-fail": {
                    "argv": ["/usr/bin/python3.12", "-I", "-S", "-B", "tests/test_sample.py",
                             "specified-fail"],
                    "cwd": str(self.project),
                    "runtime_class": "PURE_MOCK",
                    "expected_inner_exit": 1,
                    "allowed_phases": ["BOOTSTRAP_CODE"],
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
                    "phase": "BOOTSTRAP_CODE",
                    "case_ids": ["PROC0-13"],
                    "recorder_directory": str(self.recorder_dir),
                },
                {
                    "basename": "capture-b",
                    "command_id": "direct-fail",
                    "run_id": "run-b",
                    "phase": "BOOTSTRAP_CODE",
                    "case_ids": ["PROC0-13"],
                    "recorder_directory": str(self.recorder_dir),
                },
                {
                    "basename": "capture-c",
                    "command_id": "direct",
                    "run_id": "run-c",
                    "phase": "BOOTSTRAP_CODE",
                    "case_ids": ["PROC0-13"],
                    "recorder_directory": str(self.recorder_dir),
                },
                {
                    "basename": "capture-d",
                    "command_id": "direct-fail",
                    "run_id": "run-d",
                    "phase": "BOOTSTRAP_CODE",
                    "case_ids": ["PROC0-13"],
                    "recorder_directory": str(self.recorder_dir),
                },
            ],
        }
        release.update(overrides)
        return release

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
            "runtime_class": "PURE_MOCK",
            "expected_inner_exit": 0,
            "allowed_phases": ["BOOTSTRAP_CODE"],
        }
        release["commands"]["signed-shell"] = {
            "argv": ["/bin/sh", "-c", "true"],
            "cwd": str(self.project),
            "runtime_class": "PURE_MOCK",
            "expected_inner_exit": 0,
            "allowed_phases": ["BOOTSTRAP_CODE"],
        }
        release["capture_allocations"].extend([
            {"basename": "capture-corepack", "command_id": "corepack-node",
             "run_id": "run-corepack", "phase": "BOOTSTRAP_CODE", "case_ids": ["PROC0-13"],
             "recorder_directory": str(self.recorder_dir)},
            {"basename": "capture-shell", "command_id": "signed-shell", "run_id": "run-shell",
             "phase": "BOOTSTRAP_CODE", "case_ids": ["PROC0-13"],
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

        def commit_and_signal(authority, new_state, action, detail=None):
            result = real_commit(authority, new_state, action, detail)
            if action == "run-running":
                running_persisted.set()
            return result

        holder = {}

        def worker():
            try:
                holder["result"] = run_delivery.command_run(self.run_args())
            except run_delivery.AdmissionError as error:
                holder["result"] = {"status": "REJECTED", "reason": error.reason}

        with mock.patch.object(run_delivery, "commit_event", commit_and_signal):
            thread = threading.Thread(target=worker, daemon=True)
            thread.start()
            try:
                self.assertTrue(running_persisted.wait(20),
                                "the run must reach a persisted RUNNING state")
                state = self.state()
                self.assertEqual(state["slot"]["phase"], "RUNNING")
                self.assertEqual(state["admission"], "BLOCKED")

                code, payload = self.cli("request-cancel", "--run-id", "run-a")
                self.assertEqual(code, 0)
                self.assertEqual(payload["result"], "CANCEL_REQUESTED")

                state = self.state()
                self.assertTrue(state["cancel_requested"], "the request is sticky")
                self.assertEqual(state["slot"]["phase"], "RUNNING",
                                 "a request must not release the in-flight slot")
                self.assertTrue(state["slot"]["cancel_requested"])

                code, payload = self.cli("run", "--command-id", "direct", "--run-id", "run-c")
                self.assertEqual(code, 2)
                self.assertEqual(payload["reason"], "RUN_SLOT_BUSY")
                self.assertEqual(len(self.fake.calls), 1,
                                 "a cancel request must not free the slot for another run")
            finally:
                gate.set()
                thread.join(20)
        self.assertFalse(thread.is_alive(), "the worker thread must be finished")

        result = holder["result"]
        self.assertTrue(result.get("cancel_requested"), "the terminal record keeps the request")
        self.assertEqual(result["resource_status"], "CLEAN")

        code, payload = self.cli("request-cancel", "--run-id", "run-a")
        self.assertEqual(code, 0)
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

        def failing_persist(authority, new_state, action, detail=None):
            if action == "run-running":
                raise run_delivery.AdmissionError("STATE_REPLACE_FAILED", {})
            return real_commit(authority, new_state, action, detail)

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

        def failing_persist(authority, new_state, action, detail=None):
            if action == "run-running":
                raise OSError("raw write failure")
            return real_commit(authority, new_state, action, detail)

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

        def failing_publish(authority, new_state, action, detail=None):
            if action == "run-admitted":
                raise run_delivery.AdmissionError("PUBLISH_FAILED", {})
            return real_commit(authority, new_state, action, detail)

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
        first = run_delivery._write_receipt(*args)
        self.assertTrue(first.is_file())
        content = first.read_bytes()
        refused = None
        try:
            run_delivery._write_receipt(*args)
        except run_delivery.AdmissionError as error:
            refused = error
        self.assertIsNotNone(refused, "a second receipt for the same run is refused")
        self.assertEqual(refused.reason, "RECEIPT_ALREADY_EXISTS")
        self.assertEqual(first.read_bytes(), content,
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
            path = real_receipt(*args, **kwargs)
            state = run_delivery.read_authority_state(self.authority) or run_delivery.initial_state()
            state = dict(state)
            state["history"] = list(state.get("history") or []) + [{"run_id": "other"}]
            run_delivery.commit_event(self.authority, state, "interleaved-write", {})
            return path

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
            path = real_receipt(*args, **kwargs)
            if not state["cancelled"]:
                state["cancelled"] = True
                code, payload = self.cli("request-cancel", "--run-id", "run-a")
                self.assertEqual(code, 0)
                self.assertEqual(payload["result"], "ALREADY_TERMINAL")
            return path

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
        """An ordinary exception after the child was returned still waits exactly once."""
        with mock.patch.object(run_delivery, "read_recorder_epoch",
                               side_effect=RuntimeError("epoch exploded")):
            with self.assertRaises(RuntimeError):
                self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertTrue(self.fake.wait_called, "the owner waits for the returned child")
        self.assertEqual(len(self.fake.calls), 1, "the child is started exactly once")

    def test_a_failing_observation_never_skips_the_owner_wait(self):
        """A failure of a later observation still lets the owner wait exactly once."""
        real_record = run_delivery.commit_observation
        seen = {"count": 0}

        def failing_record(observation, lock):
            seen["count"] += 1
            if seen["count"] > 1:
                # Only a later observation, after the child was returned, fails;
                # the first reservation observation still succeeds.
                raise RuntimeError("observation exploded")
            return real_record(observation, lock)

        with mock.patch.object(run_delivery, "commit_observation", failing_record):
            with self.assertRaises(RuntimeError):
                self.cli("run", "--command-id", "direct", "--run-id", "run-a")
        self.assertTrue(self.fake.wait_called,
                        "the owner waited before the observation failed")
        self.assertEqual(len(self.fake.calls), 1, "the child is started exactly once")
        self.assertGreaterEqual(seen["count"], 2,
                                "the first reservation observation did not fail")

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


if __name__ == "__main__":
    unittest.main(verbosity=2)
