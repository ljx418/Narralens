#!/usr/bin/env python3
"""PROC-0 L1 direct tests for the metadata checker and the producer chain.

Standard library only.  The tests build a complete synthetic project with real
files on disk and drive the real checker and the real runner.  They never
re-implement the checker's own predicates: every negative branch must be
refused by the checker itself.

The chain tests close the producer gap: the real runner writes the original
capture pieces, the sidecar, the failure credential and the terminal receipt
(the recorder itself is mocked, nothing is really executed), and the real
checker must accept exactly that material and refuse it as soon as one piece no
longer matches.

Run with:
    python3.12 -I -S -B tests/process/test_delivery_handoff.py
"""

import argparse
import contextlib
import copy
import hashlib
import importlib.util
import io
import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[2]
CHECKER_PATH = REPO_ROOT / "tools" / "check-delivery-spec.py"
RUNNER_PATH = REPO_ROOT / "tools" / "run-delivery.py"
HELPER_PATH = REPO_ROOT / "tests" / "process" / "fixtures" / "admission_helper.py"


def load_tool(path, name):
    """Load a tool by path; isolated mode has no script dir on sys.path."""
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


checker = load_tool(CHECKER_PATH, "check_delivery_spec_tool")
runner = load_tool(RUNNER_PATH, "run_delivery_tool")


def sha256_of(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


@contextlib.contextmanager
def content_read_probe(module, reads):
    """A spy on the real content reads of one tool.

    The content of a file enters a tool at the descriptor it is read from:
    that descriptor read is the only seam that observes a real content read.
    The spy forwards the real function with the real arguments, so the tool
    behaves exactly as it does without the spy, and it records the path of
    every file whose buffer is acquired.  One call is one buffer acquisition
    and not one chunk of a read, so the number of records is the number of
    parsed snapshots.

    The records are collected by the caller and classified afterwards: the
    spy itself never reads the evidence it watches.
    """
    real_read_descriptor_bytes = module.read_descriptor_bytes

    def tracking_read_descriptor_bytes(fd, path=None):
        reads.append(str(path))
        return real_read_descriptor_bytes(fd, path)

    with mock.patch.object(module, "read_descriptor_bytes",
                           tracking_read_descriptor_bytes):
        yield reads


class HandoffCase(unittest.TestCase):
    """A synthetic metadata handoff with real files on disk."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="proc0-handoff-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.fixture = checker.build_synthetic_fixture(self.root)
        self.release_path = self.fixture["release_path"]
        self.release_sha = self.fixture["release_sha"]
        self.packet = self.fixture["packet"]
        self.packet_path = self.fixture["packet_path"]

    def write_packet(self, packet, name):
        path = self.root / name
        path.write_text(json.dumps(packet, ensure_ascii=False, indent=2, sort_keys=True))
        return path

    def check_packet(self, packet, name):
        return checker.check(self.release_path, self.release_sha, self.write_packet(packet, name))

    def test_the_complete_packet_is_admitted_for_review(self):
        problems = checker.check(self.release_path, self.release_sha, self.packet_path)
        self.assertEqual(problems, [])

    def test_the_cli_never_runs_without_the_external_trust_root(self):
        with self.assertRaises(SystemExit) as raised:
            with contextlib.redirect_stdout(io.StringIO()):
                checker.main(["--packet", str(self.packet_path)])
        self.assertEqual(raised.exception.code, 2)

    def test_a_ready_packet_exits_zero_and_never_claims_business_acceptance(self):
        buffer = io.StringIO()
        with self.assertRaises(SystemExit) as raised:
            with contextlib.redirect_stdout(buffer):
                checker.main([
                    "--release", str(self.release_path),
                    "--expected-release-sha256", self.release_sha,
                    "--packet", str(self.packet_path),
                ])
        self.assertEqual(raised.exception.code, 0)
        payload = json.loads(buffer.getvalue())
        self.assertEqual(payload["status"], "METADATA_READY_FOR_REVIEW")
        self.assertFalse(payload["business_acceptance"])

    def test_proc0_14_a_partial_or_trimmed_packet_is_refused(self):
        partial = copy.deepcopy(self.packet)
        partial["status"] = "PARTIAL"
        self.assertTrue(self.check_packet(partial, "partial.json"))

        trimmed_cases = copy.deepcopy(self.packet)
        trimmed_cases["required_cases"] = []
        self.assertTrue(self.check_packet(trimmed_cases, "trimmed-cases.json"))

        trimmed_source = copy.deepcopy(self.packet)
        trimmed_source["source"] = trimmed_source["source"][:-1]
        self.assertTrue(self.check_packet(trimmed_source, "trimmed-source.json"))

        replaced = copy.deepcopy(self.packet)
        replaced["release"] = {"path": str(self.release_path), "sha256": "c" * 64}
        self.assertTrue(self.check_packet(replaced, "replaced-release.json"))

        old_format = copy.deepcopy(self.packet)
        old_format["format"] = "narralens.delivery-packet@1"
        self.assertTrue(self.check_packet(old_format, "old-format.json"))

        self.assertTrue(checker.check(self.release_path, "0" * 64, self.packet_path))

        for slot_id in ("L1_DIRECT", "L3_SUCCESS", "L3_EXPECTED_FAILURE"):
            missing = copy.deepcopy(self.packet)
            for case in missing["cases"]:
                if case["id"] == "PROC0-13":
                    case["evidence"] = [row for row in case["evidence"]
                                        if row["slot_id"] != slot_id]
            self.assertTrue(self.check_packet(missing, "missing-%s.json" % slot_id))

    def test_proc0_14_an_unapproved_same_source_stage_release_is_refused(self):
        broken = copy.deepcopy(self.packet)
        for case in broken["cases"]:
            if case["id"] == "PROC0-13":
                for row in case["evidence"]:
                    if row["slot_id"] == "L3_SUCCESS":
                        row["stage_release"] = {
                            "path": str(self.root / "unauthorized-same-source-release.json"),
                            "sha256": "b" * 64, "phase": "TOOL_RUNTIME",
                            "recorded_source": self.fixture["recorded_source"],
                            "protected_inputs": self.fixture["protected_inputs"],
                        }
        problems = self.check_packet(broken, "unapproved-stage.json")
        self.assertTrue(problems)
        self.assertTrue(any("UNAPPROVED_STAGE_RELEASE" in problem for problem in problems))

    def test_proc0_14_a_missing_contract_binding_is_refused(self):
        missing = copy.deepcopy(self.packet)
        missing.pop("contract", None)
        problems = self.check_packet(missing, "missing-contract.json")
        self.assertTrue(problems)
        self.assertTrue(any("contract" in problem for problem in problems))

    def test_proc0_15_a_capture_from_another_case_is_refused(self):
        swapped = copy.deepcopy(self.packet)
        by_case = {case["id"]: case for case in swapped["cases"]}
        first = by_case["PROC0-13"]["evidence"][0]
        second = by_case["PROC0-13"]["evidence"][1]
        first["capture_basename"], second["capture_basename"] = (
            second["capture_basename"], first["capture_basename"])
        first["run_id"], second["run_id"] = second["run_id"], first["run_id"]
        first["command_capture"], second["command_capture"] = (
            second["command_capture"], first["command_capture"])
        first["sidecar"], second["sidecar"] = second["sidecar"], first["sidecar"]
        problems = self.check_packet(swapped, "swapped.json")
        self.assertTrue(problems)
        self.assertTrue(any("SLOT_BINDING_MISMATCH" in problem for problem in problems))

    def test_an_artefact_outside_the_derived_location_is_never_read(self):
        """An artefact outside the derived location is never read.

        The content of a file enters the checker at the descriptor it is read
        from: the probe watches `checker.read_descriptor_bytes`, that seam,
        and the path API of the fixture is watched as well.  The sidecar of
        the slot is refused before its content is acquired, and the sentinel
        of the foreign location is never read through either of the two
        APIs.
        """
        derived_sidecar = self.fixture["captures"]["example-direct-001"]["sidecar"]
        # The positive control of the probe: the same check really acquires
        # the content of the sidecar at its derived location.  The zero read
        # below is a fact of this chain and not a blind probe.
        control_reads = []
        with content_read_probe(checker, control_reads):
            control_problems = checker.check(self.release_path, self.release_sha,
                                             self.packet_path)
        self.assertEqual(control_problems, [], "the unmodified packet is admitted")
        self.assertIn(derived_sidecar, control_reads,
                      "the probe sees the content of the derived sidecar")
        sentinel = self.root / "sentinel.json"
        sentinel.write_text(json.dumps({"marker": "sentinel-marker"}))
        packet = copy.deepcopy(self.packet)
        for case in packet["cases"]:
            for row in case["evidence"]:
                if row["slot_id"] == "L1_DIRECT":
                    row["sidecar"] = str(sentinel)
        packet_path = self.write_packet(packet, "packet-external.json")
        reads = []
        path_reads = []
        real_read_text = Path.read_text
        real_read_bytes = Path.read_bytes

        def tracking_read_text(path_obj, *args, **kwargs):
            # The first argument of the path API is the path itself and not
            # the test case: the real function is called with it.
            path_reads.append(str(path_obj))
            return real_read_text(path_obj, *args, **kwargs)

        def tracking_read_bytes(path_obj, *args, **kwargs):
            path_reads.append(str(path_obj))
            return real_read_bytes(path_obj, *args, **kwargs)

        with content_read_probe(checker, reads), \
                mock.patch.object(Path, "read_text", tracking_read_text), \
                mock.patch.object(Path, "read_bytes", tracking_read_bytes):
            problems = checker.check(self.release_path, self.release_sha, packet_path)
        self.assertTrue(problems)
        self.assertFalse(any(str(sentinel) in path for path in reads),
                         "an artefact outside the derived location must never be read: %s"
                         % reads)
        self.assertFalse(any(str(sentinel) in path for path in path_reads),
                         "an artefact outside the derived location must never be read: %s"
                         % path_reads)
        self.assertNotIn("sentinel-marker", json.dumps(problems))

    def test_the_real_checker_self_test_completes_with_its_established_negatives(self):
        """The real self test must run to the end.

        Nothing is caught here: an AttributeError inside the self test has to
        fail this test instead of being swallowed as a pass.
        """
        result = checker.self_test()
        self.assertEqual(result["scope"], "SYNTHETIC_METADATA_ONLY")
        self.assertFalse(result["business_acceptance"])
        branches = result["negative_branches"]
        for label in (
            "complete_packet_admitted", "missing_l1_direct", "missing_l3_success",
            "missing_l3_expected_failure", "empty_evidence", "partial_status",
            "replaced_release_reference", "missing_contract_binding",
            "trimmed_source_inventory", "trimmed_case_inventory", "stage_alias_swapped",
            "unapproved_same_source_stage", "wrong_evidence_level",
            "capture_from_another_case", "external_sidecar_path", "external_capture_path",
            "credential_references_another_credential", "sidecar_is_not_an_object",
            "credential_is_not_an_object", "sidecar_inner_differs_from_originals",
            "assertion_not_reached_in_log", "terminal_receipt_missing",
            "receipt_names_an_uncommitted_event", "credential_cleanup_source_differs",
            "wrong_external_sha_rejected",
        ):
            self.assertIn(label, branches, label)

    def test_the_helper_barrier_validation_is_bounded(self):
        """The barrier belongs to one real project and never leaves it."""
        helper = load_tool(HELPER_PATH, "admission_helper_tool")
        self.assertIn("barrier", helper.MODES)
        # The trusted root is the running project, never an argument.
        self.assertEqual(helper.trusted_project_root(), str(Path.cwd().resolve()))
        own_project = str(Path(helper.__file__).resolve().parents[3])
        self.assertTrue(helper.helper_is_in_project(own_project))
        self.assertFalse(helper.helper_is_in_project("/tmp/other-project"))
        self.assertEqual(helper.project_selftest_root("/tmp/project"),
                         Path("/tmp/project/var/process-admission/selftest"))
        trusted = "/tmp/project"
        area = trusted + "/var/process-admission/selftest"
        with self.assertRaises(ValueError):
            helper.resolve_barrier_root(trusted, "/tmp/outside-the-selftest-area")
        with self.assertRaises(ValueError):
            helper.resolve_barrier_root(trusted, "relative/path")
        with self.assertRaises(ValueError):
            helper.resolve_barrier_root(trusted, area + "/../other")
        with self.assertRaises(ValueError):
            helper.resolve_barrier_root(trusted, area)
        with self.assertRaises(ValueError):
            helper.resolve_barrier_root(trusted, area + "/run-001/nested")
        with self.assertRaises(ValueError):
            helper.resolve_barrier_root("/tmp/other-project", area + "/run-001")
        root = helper.resolve_barrier_root(trusted, area + "/run-001")
        self.assertTrue(root.endswith("run-001"))
        for bad in ("nan", "inf", "-inf", "0", "-1"):
            with self.assertRaises(ValueError):
                helper.validate_barrier_hold(bad)
        self.assertEqual(helper.validate_barrier_hold("2.5"), 2.5)
        with self.assertRaises(ValueError):
            helper.validate_barrier_markers(root, "name with space")
        with self.assertRaises(ValueError):
            helper.validate_barrier_markers(root, "name/with/slash")
        self.assertFalse((Path("/tmp/project/var/process-admission/selftest")).exists(),
                         "the barrier is never executed during L1")

    def test_the_helper_marker_name_profile_is_exact(self):
        """The marker name is one exact profile: letters, digits, _ and - only."""
        helper = load_tool(HELPER_PATH, "admission_helper_tool_name_profile")
        with tempfile.TemporaryDirectory(prefix="proc0-barrier-name-") as tmp:
            root = str(Path(tmp))
            for legal in ("A", "z9", "run001", "run_001", "run-001", "a_b-c", "0"):
                held, release = helper.validate_barrier_markers(root, legal)
                self.assertEqual(held.name, legal + ".held")
                self.assertEqual(release.name, legal + ".release")
                self.assertFalse(held.exists(),
                                 "a legal name creates no marker by itself")
                self.assertFalse(release.exists(),
                                 "a legal name creates no marker by itself")
            for illegal in ("", " ", "  ", "name with space", " name", "name ",
                            "\t", "\n", "name\n", "name\t", "naïve", "名称",
                            ".", "..", "a/b", "a\\b", "/absolute", "../escape"):
                with self.assertRaises(ValueError):
                    helper.validate_barrier_markers(root, illegal)

    def test_the_helper_barrier_root_must_be_new_and_free_of_links(self):
        """A barrier root is a new subroot and no level of it may be a link."""
        helper = load_tool(HELPER_PATH, "admission_helper_tool_new_root")
        with tempfile.TemporaryDirectory(prefix="proc0-barrier-") as tmp:
            base = Path(tmp)
            project = base / "project"
            area = project / "var" / "process-admission" / "selftest"
            area.mkdir(parents=True)
            # The positive control: a new named subroot of the real area.
            root = helper.resolve_barrier_root(str(project), str(area / "run-001"))
            self.assertEqual(root, str(area / "run-001"))
            self.assertFalse((area / "run-001").exists(),
                             "the validator creates nothing")

    def test_the_helper_refuses_an_existing_barrier_root(self):
        """An existing ordinary directory is never reused as a barrier root."""
        helper = load_tool(HELPER_PATH, "admission_helper_tool_existing")
        with tempfile.TemporaryDirectory(prefix="proc0-barrier-") as tmp:
            base = Path(tmp)
            project = base / "project"
            area = project / "var" / "process-admission" / "selftest"
            area.mkdir(parents=True)
            (area / "run-001").mkdir()
            with self.assertRaises(ValueError) as caught:
                helper.resolve_barrier_root(str(project), str(area / "run-001"))
            self.assertIn("BARRIER_ROOT_ALREADY_EXISTS", str(caught.exception))

    def test_the_helper_refuses_a_link_at_every_level_of_the_chain(self):
        """A link in the project, in var, in the area or in the leaf is refused."""
        helper = load_tool(HELPER_PATH, "admission_helper_tool_links")
        for level in ("project", "var", "selftest", "leaf"):
            with self.subTest(level=level):
                with tempfile.TemporaryDirectory(prefix="proc0-barrier-") as tmp:
                    base = Path(tmp)
                    real = base / "real"
                    real.mkdir()
                    target = base / "link-target"
                    target.mkdir()
                    project = base / "project"
                    area = project / "var" / "process-admission" / "selftest"
                    trusted = str(project)
                    if level == "project":
                        project.symlink_to(real)
                    elif level == "var":
                        project.mkdir()
                        (project / "var").symlink_to(real)
                    elif level == "selftest":
                        (project / "var" / "process-admission").mkdir(parents=True)
                        area.symlink_to(real)
                    else:
                        area.mkdir(parents=True)
                        (area / "run-001").symlink_to(target)
                    with self.assertRaises(ValueError) as caught:
                        helper.resolve_barrier_root(trusted, str(area / "run-001"))
                    self.assertIn("BARRIER_ROOT_IS_A_LINK", str(caught.exception))

    def test_the_helper_refuses_an_unobservable_barrier_chain(self):
        """An observation that cannot be made is never read as an absence."""
        helper = load_tool(HELPER_PATH, "admission_helper_tool_unobservable")
        real_presence = helper.path_presence
        with tempfile.TemporaryDirectory(prefix="proc0-barrier-") as tmp:
            base = Path(tmp)
            project = base / "project"
            area = project / "var" / "process-admission" / "selftest"
            area.mkdir(parents=True)

            def unknown_for_the_area(path):
                if str(path).endswith("selftest"):
                    return "unknown"
                return real_presence(path)

            with mock.patch.object(helper, "path_presence", unknown_for_the_area):
                with self.assertRaises(ValueError) as caught:
                    helper.resolve_barrier_root(str(project), str(area / "run-001"))
            self.assertIn("BARRIER_ROOT_CHAIN_UNOBSERVABLE", str(caught.exception))

    def test_the_helper_barrier_refuses_a_link_in_its_own_path(self):
        """No link of the whole ancestor chain is a barrier root of this project."""
        helper = load_tool(HELPER_PATH, "admission_helper_tool")
        with tempfile.TemporaryDirectory(prefix="proc0-barrier-") as tmp:
            base = Path(tmp)
            outside = base / "outside"
            outside.mkdir()
            project = base / "project"
            area = project / "var" / "process-admission" / "selftest"
            area.mkdir(parents=True)
            # a linked leaf
            (area / "linked").symlink_to(outside)
            with self.assertRaises(ValueError):
                helper.resolve_barrier_root(str(project), str(area / "linked"))
            # a linked selftest area
            other = base / "other"
            (other / "var" / "process-admission").mkdir(parents=True)
            (other / "var" / "process-admission" / "selftest").symlink_to(outside)
            with self.assertRaises(ValueError):
                helper.resolve_barrier_root(str(other), str(outside / "run-001"))
            # a linked var level
            linked_var = base / "linked-var"
            linked_var.mkdir()
            (linked_var / "var").symlink_to(outside)
            with self.assertRaises(ValueError):
                helper.resolve_barrier_root(str(linked_var), str(linked_var / "var" / "x"))
            # a linked project root
            linked_project = base / "linked-project"
            linked_project.symlink_to(outside)
            with self.assertRaises(ValueError):
                helper.resolve_barrier_root(str(linked_project),
                                           str(outside / "var" / "process-admission"
                                               / "selftest" / "run-001"))
            # the validator is pure: nothing was created
            self.assertFalse((outside / "run-001").exists())
            # A marker that is a dangling link is an owner, not a free name.
            (area / "run-002.held").symlink_to(base / "missing.held")
            with self.assertRaises(ValueError):
                helper.validate_barrier_markers(str(area), "run-002")


# A sentinel that tells a field that is missing from a field that is null.
_REMOVED = object()


class ChainRecorder:
    """Writes the six original pieces the way the original recorder does."""

    def __init__(self, recorder_dir, recorded_source, inner_exit=0, log_text="chain log\n"):
        self.recorder_dir = Path(recorder_dir)
        self.recorded_source = recorded_source
        self.inner_exit = inner_exit
        self.log_text = log_text
        # The text of the exit file of the capture.  It is the exit of the
        # recorder when it is not set; a text that is not a number is the exit
        # that could not be evaluated.
        self.exit_text = None
        # The error that the wait of the owner raises, when it is set.  It is
        # the failure of the wait itself and not a failure of the fixture:
        # the owner waits once and the wait raises.
        self.wait_error = None
        self.calls = []
        self.wait_called = False

    def popen(self, argv, cwd=None, stdout=None, stderr=None, stdin=None, start_new_session=False):
        argv = list(argv)
        basename = argv[5]
        inner_argv = list(argv[6:])
        self.calls.append(list(argv))
        base = self.recorder_dir / basename
        (self.recorder_dir / (basename + ".claim.json")).write_text(json.dumps({
            "runner_version": 3, "name": basename, "argv": inner_argv,
            "claimed_at": "2026-01-01T00:00:00+00:00"}))
        (self.recorder_dir / (basename + ".cmd.json")).write_text(json.dumps({
            "argv": inner_argv, "cwd": cwd, "started_at": "2026-01-01T00:00:00+00:00",
            "runner_version": 3, "git_head": "0" * 40}))
        (self.recorder_dir / (basename + ".inputs.json")).write_text(json.dumps(
            {row["path"]: row["sha256"] for row in self.recorded_source}, indent=2))
        (self.recorder_dir / (basename + ".txt")).write_text(self.log_text)
        exit_text = self.exit_text
        if exit_text is None:
            exit_text = "%d\n" % self.inner_exit
        (self.recorder_dir / (basename + ".exit")).write_text(exit_text)
        (self.recorder_dir / (basename + ".result.json")).write_text(json.dumps({
            "exit": self.inner_exit, "source_changed": [], "source_added": [],
            "log_sha256": sha256_of(self.recorder_dir / (basename + ".txt")),
            "finished_at": "2026-01-01T00:00:01+00:00"}))

        def wait():
            self.wait_called = True
            if self.wait_error is not None:
                raise self.wait_error
            return self.inner_exit & 255

        return types.SimpleNamespace(pid=4242, argv=argv, wait=wait)


class ChainCase(unittest.TestCase):
    """The real runner output must be readable by the real checker."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="proc0-chain-")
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
            for relative in runner.discover_recorded_source(self.project, self.recorder_rel)
        ]
        self.protected_inputs = [
            {"path": "AGENTS.md", "sha256": sha256_of(self.project / "AGENTS.md")}
        ]
        self.contract = {"path": "CONTRACT.md",
                         "sha256": sha256_of(self.project / "CONTRACT.md")}
        self.artefact_root = self.project / "var" / "process-admission" / "ticket-l3"
        self.owner_task = "chain-owner"
        self.fake = ChainRecorder(self.recorder_dir, self.recorded_source)
        self.patches = [
            mock.patch.object(runner.subprocess, "Popen", self.fake.popen),
            mock.patch.object(runner, "read_identity_after_session",
                              lambda pid, settle_seconds=2.0: (self.child_identity(), None)),
            mock.patch.object(runner, "read_boot_id", lambda: "0" * 32),
            mock.patch.object(runner, "read_proc_identity", self.identity_for),
            mock.patch.object(runner, "scan_group_members",
                              lambda pgid, exclude_pids=(): ([], 0, 0)),
        ]
        for patcher in self.patches:
            patcher.start()
            self.addCleanup(patcher.stop)

    def child_identity(self):
        """The identity of the mocked child, with this wrapper as its parent."""
        return {"pid": 4242, "state": "S", "ppid": os.getpid(), "pgid": 4242,
                "sid": 4242, "start_ticks": 7}

    def identity_for(self, pid):
        """The wrapper tuple and the child tuple are different real facts."""
        if pid == os.getpid():
            return {"pid": os.getpid(), "state": "S", "ppid": 1, "pgid": os.getpid(),
                    "sid": os.getpid(), "start_ticks": 3}
        return self.child_identity()

    def make_stage_release(self, extra_allocations=None):
        """The stage release of this project and the runs that it books.

        A run that never creates a child needs a capture and a run id of
        its own.  Its allocation is a parameter of this release, so that
        the file of the stage release stays one file with one digest and
        the authority of this project stays bound to that file.
        """
        helper0 = {
            "argv": ["/usr/bin/python3.12", "-I", "-S", "-B",
                     "tests/process/fixtures/admission_helper.py", "pass"],
            "cwd": str(self.project),
            "runtime_class": "FINITE_TOOL_HELPER",
            "expected_inner_exit": 0,
            "allowed_phases": ["TOOL_RUNTIME"],
        }
        helper1 = {
            "argv": ["/usr/bin/python3.12", "-I", "-S", "-B",
                     "tests/process/fixtures/admission_helper.py", "specified-fail"],
            "cwd": str(self.project),
            "runtime_class": "FINITE_TOOL_HELPER",
            "expected_inner_exit": 1,
            "allowed_phases": ["TOOL_RUNTIME"],
        }
        slots = [
            {"slot_id": "L3_SUCCESS", "approved_stage_release": "SELF", "command_id": "helper0",
             "capture_basename": "chain-pass-001", "run_id": "chain-run-pass",
             "level": "TOOL_RUNTIME", "expected_inner_exit": 0,
             "expected_failure_requirement": None},
            {"slot_id": "L3_EXPECTED_FAILURE", "approved_stage_release": "SELF",
             "command_id": "helper1", "capture_basename": "chain-fail-001",
             "run_id": "chain-run-fail", "level": "TOOL_RUNTIME", "expected_inner_exit": 1,
             "expected_failure_requirement": {"assertion": "TOOL_HELPER_EXPECTED_FAILURE",
                                               "cleanup_required": True}},
        ]
        release = {
            "format": "narralens.proc0-release@3", "release_id": "CHAIN_L3",
            "phase": "TOOL_RUNTIME", "owner_task": self.owner_task, "generation": 1,
            "project_root": str(self.project), "state_root": str(self.artefact_root),
            "contract": self.contract,
            "recorder": {"path": self.recorder_rel,
                         "sha256": sha256_of(self.project / self.recorder_rel)},
            "recorded_source": self.recorded_source,
            "protected_inputs": self.protected_inputs,
            "commands": {"helper0": helper0, "helper1": helper1},
            "required_cases": ["PROC0-13"],
            "case_bindings": {"PROC0-13": {"required_evidence": slots, "alternatives": []}},
            "capture_allocations": [
                {"basename": "chain-pass-001", "command_id": "helper0",
                 "run_id": "chain-run-pass", "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
                 "recorder_directory": str(self.recorder_dir)},
                {"basename": "chain-fail-001", "command_id": "helper1",
                 "run_id": "chain-run-fail", "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
                 "recorder_directory": str(self.recorder_dir)},
            ] + list(extra_allocations or []),
        }
        path = self.root / "L3_CHAIN.json"
        path.write_text(json.dumps(release, ensure_ascii=False, indent=2, sort_keys=True))
        return path, sha256_of(path), release

    def run_chain(self, command_id, run_id, inner_exit, log_text,
                  extra_allocations=None):
        self.fake.inner_exit = inner_exit
        self.fake.log_text = log_text
        stage_path, stage_sha, _release = self.make_stage_release(extra_allocations)
        args = argparse.Namespace(
            release=str(stage_path), expected_release_sha256=stage_sha,
            owner_task=self.owner_task, command_id=command_id, run_id=run_id)
        payload = runner.command_run(args)
        return stage_path, stage_sha, payload

    def build_final(self, stage_path, stage_sha, payloads, final_name="FINAL_CHAIN.json",
                    packet_name="PACKET_CHAIN.json", required_slots=None):
        """The final release of this chain and the packet that carries its evidence.

        The two names and the slots that the declaration of that final
        release requires are parameters: a **separate** declaration for one
        run only is a separate pair of files with its own complete
        required evidence, and it never touches the complete two slot pair
        of the chain.  Without those parameters the pair is exactly the
        one that the chain of this project has always had.
        """
        success_slot = {
            "slot_id": "L3_SUCCESS", "approved_stage_release": "L3",
            "command_id": "helper0", "capture_basename": "chain-pass-001",
            "run_id": "chain-run-pass", "level": "TOOL_RUNTIME",
            "expected_inner_exit": 0, "expected_failure_requirement": None}
        failure_slot = {
            "slot_id": "L3_EXPECTED_FAILURE", "approved_stage_release": "L3",
            "command_id": "helper1", "capture_basename": "chain-fail-001",
            "run_id": "chain-run-fail", "level": "TOOL_RUNTIME", "expected_inner_exit": 1,
            "expected_failure_requirement": {"assertion": "TOOL_HELPER_EXPECTED_FAILURE",
                                              "cleanup_required": True}}
        declared = [success_slot, failure_slot]
        if required_slots is not None:
            declared = [slot for slot in declared if slot["slot_id"] in required_slots]
        final = {
            "format": "narralens.proc0-release@3", "release_id": "CHAIN_FINAL",
            "phase": "FINAL_METADATA", "owner_task": self.owner_task, "generation": 2,
            "project_root": str(self.project),
            "state_root": str(self.project / "var" / "process-admission" / "ticket-final"),
            "contract": self.contract,
            "recorder": {"path": self.recorder_rel,
                         "sha256": sha256_of(self.project / self.recorder_rel)},
            "recorded_source": self.recorded_source,
            "protected_inputs": self.protected_inputs,
            "commands": {},
            "required_cases": ["PROC0-13"],
            "case_bindings": {"PROC0-13": {"required_evidence": declared,
                                           "alternatives": []}},
            "capture_allocations": [],
            "approved_stage_releases": {
                "L3": {"path": str(stage_path), "sha256": stage_sha, "phase": "TOOL_RUNTIME",
                       "recorded_source": self.recorded_source,
                       "protected_inputs": self.protected_inputs},
            },
        }
        final_path = self.root / final_name
        final_path.write_text(json.dumps(final, ensure_ascii=False, indent=2, sort_keys=True))
        evidence = []
        for payload, slot_id, command_id, run_id, basename, artifact in payloads:
            evidence.append({
                "slot_id": slot_id, "approved_stage_release": "L3", "command_id": command_id,
                "capture_basename": basename, "run_id": run_id, "level": "TOOL_RUNTIME",
                "expected_inner_exit": payload["inner_exit"],
                "expected_failure_requirement": (
                    {"assertion": "TOOL_HELPER_EXPECTED_FAILURE", "cleanup_required": True}
                    if artifact else None),
                "stage_release": {
                    "path": str(stage_path), "sha256": stage_sha, "phase": "TOOL_RUNTIME",
                    "recorded_source": self.recorded_source,
                    "protected_inputs": self.protected_inputs},
                "command_capture": str(self.recorder_dir / basename),
                "sidecar": payload["sidecar_path"],
                "expected_failure_artifact": payload["credential_path"] if artifact else None,
            })
        packet = {
            "format": "narralens.delivery-packet@2", "status": "READY_FOR_REVIEW",
            "release": {"path": str(final_path), "sha256": sha256_of(final_path)},
            "contract": self.contract, "source": self.recorded_source,
            "required_cases": ["PROC0-13"],
            "cases": [{"id": "PROC0-13", "implementation": "COMPLETE",
                       "production_entry": "tools/run-delivery.py::run",
                       "test_name": "chain direct test, not executed",
                       "evidence": evidence}],
        }
        packet_path = self.root / packet_name
        packet_path.write_text(json.dumps(packet, ensure_ascii=False, indent=2, sort_keys=True))
        return final_path, sha256_of(final_path), packet_path

    def build_two_run_chain(self, extra_allocations=None):
        """The two slot chain of this project: a success and a specified failure.

        A run that never creates a child is booked by the same file of the
        stage release: its allocation is a parameter, so that the authority
        of this project stays bound to one file with one digest.
        """
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n",
            extra_allocations)
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n",
            extra_allocations)
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass", "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        return final_path, final_sha, packet_path

    def authority_dir(self):
        return self.project / "var" / "process-admission" / "authority"

    def slot_of_run(self, packet_path, run_id):
        """The packet slot id of one run."""
        packet = json.loads(Path(packet_path).read_text())
        for case in packet.get("cases") or []:
            for evidence in case.get("evidence") or []:
                if evidence.get("run_id") == run_id:
                    return evidence.get("slot_id")
        return None

    def other_slot_of_run(self, packet_path, run_id):
        """The packet slot id of the run that is not the given one."""
        packet = json.loads(Path(packet_path).read_text())
        for case in packet.get("cases") or []:
            for evidence in case.get("evidence") or []:
                if evidence.get("run_id") != run_id:
                    return evidence.get("slot_id")
        return None

    def target_run(self):
        """The run of the authority slot: the last run of this chain."""
        state = json.loads((self.authority_dir() / "state.json").read_text())
        return (state.get("slot") or {}).get("run_id")

    def test_a_changed_original_piece_is_refused_by_the_real_checker(self):
        """The sidecar is bound to the actual bytes of the original pieces."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        piece = self.recorder_dir / "chain-pass-001.cmd.json"
        piece.write_text(piece.read_text() + "\n")
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems, "a changed original piece is refused")

    def test_a_capture_piece_that_leaves_the_recorder_directory_is_refused(self):
        """A capture piece that is a link out of the recorder directory is never read."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        outside = self.root / "outside.txt"
        outside.write_text("sentinel\n")
        piece = self.recorder_dir / "chain-pass-001.cmd.json"
        piece.unlink()
        piece.symlink_to(outside)
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("escapes the recorder directory" in problem for problem in problems),
                        "the exact refusal reason must be reported: %s" % problems)

    def test_a_receipt_without_a_committed_admission_is_refused(self):
        """A legal terminal without its own publication is refused precisely."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        authority = self.authority_dir()
        journal = authority / "journal.jsonl"
        state_path = authority / "state.json"
        original_journal = journal.read_bytes()
        original_state = state_path.read_bytes()
        state = json.loads(original_state.decode("utf-8"))
        target_run = (state.get("slot") or {}).get("run_id")
        self.assertTrue(target_run, "the authority holds the slot of a real run")
        target_slot = self.slot_of_run(packet_path, target_run)
        other_slot = self.other_slot_of_run(packet_path, target_run)
        self.assertTrue(target_slot and other_slot, "the packet names both slots")
        records = [json.loads(line) for line in
                   original_journal.decode("utf-8").splitlines() if line.strip()]
        last = records[-1]
        self.assertEqual(last.get("action"), "run-admitted",
                         "the last event of the journal is the publication")
        self.assertEqual((last.get("detail") or {}).get("run_id"), target_run,
                         "the last event publishes the target run")
        kept = records[:-1]
        self.assertTrue(any(record.get("action") == "run-admitted"
                            and (record.get("detail") or {}).get("run_id") != target_run
                            for record in kept),
                        "the previous run keeps its own publication")
        terminal = kept[-1]
        self.assertEqual((terminal.get("detail") or {}).get("run_id"), target_run,
                         "the last kept event is the terminal of the target run")
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n" for record in kept))
        # The state becomes the legal state of a committed terminal whose own
        # publication is not committed: no pending audit, no residue, and the
        # head is the terminal that is really committed.
        state["committed_head"] = {"sequence": terminal["sequence"],
                                   "event_id": terminal["event_id"]}
        state["sequence"] = terminal["sequence"]
        state["event_id"] = terminal["event_id"]
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "RECEIPT_PENDING"
        slot = dict(state.get("slot") or {})
        slot["publication"] = "PENDING"
        slot["publication_error"] = None
        state["slot"] = slot
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        # The production history check comes first: the shortened journal must
        # still be a legal journal before the full check is asked about it.
        history_problems = []
        history, _state, _digest, _status = checker.committed_history(self.project, history_problems)
        self.assertEqual(history_problems, [],
                         "the shortened journal is still a legal journal: %s" % history_problems)
        self.assertTrue(any(record.get("action") == "run-terminal"
                            and (record.get("detail") or {}).get("run_id") == target_run
                            for record in history),
                        "the terminal of the target run is still committed")
        self.assertTrue(any(record.get("action") == "run-admitted"
                            and (record.get("detail") or {}).get("run_id") != target_run
                            for record in history),
                        "the publication of the other run is still committed")
        self.assertFalse(any(record.get("action") == "run-admitted"
                             and (record.get("detail") or {}).get("run_id") == target_run
                             for record in history),
                        "only the publication of the target run is missing")
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(
            any("%s: no committed run-admitted event publishes this run" % target_slot in problem
                for problem in problems),
            "the missing publication must be reported exactly: %s" % problems)
        self.assertFalse(any("REJECTED_JOURNAL_BROKEN" in problem for problem in problems),
                         "the refusal is not a broken journal: %s" % problems)
        self.assertFalse(any(other_slot in problem for problem in problems),
                         "the untouched slot is not refused by this mutation: %s" % problems)
        journal.write_bytes(original_journal)
        state_path.write_bytes(original_state)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_pending_audit_refuses_every_piece_of_evidence(self):
        """Any pending audit refuses the history, even when the lock is gone."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        authority = self.authority_dir()
        state = json.loads((authority / "state.json").read_text())
        state["pending_audit"] = True
        state["pending_event"] = {
            "event_id": "evt-pending", "action": "run-admitted",
            "sequence": state["sequence"] + 1,
            "previous_head": dict(state["committed_head"]),
        }
        state["admission"] = "BLOCKED"
        (authority / "state.json").write_text(json.dumps(state, indent=2, sort_keys=True))
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("REJECTED_PENDING_AUDIT" in problem for problem in problems),
                        "the pending audit must be reported: %s" % problems)

    def rewrite_journal(self, authority, action, run_id, field, value=None):
        """Change exactly one field of exactly one journal event of one run.

        Without a value the field is broken with a wrong value of its own
        type, so that the strict integer check cannot refuse the event
        before the binding that is measured here is reached.

        The target is chosen by action and run id, so only that one event is
        touched and every other event keeps its content.  The return value
        proves what was really hit: the target event, the fields that changed
        and the number of records of the journal.
        """
        journal = authority / "journal.jsonl"
        records = [json.loads(line) for line in journal.read_text().splitlines() if line.strip()]
        targets = [record for record in records
                   if record.get("action") == action
                   and (record.get("detail") or {}).get("run_id") == run_id]
        if len(targets) != 1:
            raise AssertionError("the journal holds %d %s events of %s, not exactly one"
                                 % (len(targets), action, run_id))
        event = targets[0]
        detail = event.get("detail")
        detail = dict(detail) if isinstance(detail, dict) else {}
        before = dict(detail)
        if value is None:
            # The wrong value of the right type.  A field of a strict integer
            # type is broken with another integer of that type: the strict
            # type check must not stand in front of the binding that this
            # matrix really measures.  The type refusal itself is proved by
            # the cases that break a field with a string of another type.
            # Every strict integer of the contract is broken that way: the
            # generation of the terminal and of the admission, the terminal
            # sequence of the admission, the exit and the wait of the
            # terminal.  The digest of the release is broken with another
            # digest of the same format, for the same reason: the syntax
            # of a digest is not the binding that this matrix measures.
            strict_ints = set(checker.TERMINAL_DETAIL_INTS) | set(checker.ADMISSION_DETAIL_INTS)
            if field in strict_ints:
                current = before.get(field)
                value = (current + 1
                         if isinstance(current, int) and not isinstance(current, bool)
                         else 1)
            elif field == "release_sha256":
                current = before.get(field)
                current = current if isinstance(current, str) else ""
                value = ("f" if not current.startswith("f") else "e") + current[1:]
                value = (value + "0" * 64)[:64]
            else:
                value = "changed-" + field
        detail[field] = value
        event["detail"] = detail
        changed = sorted(key for key in set(before) | set(detail)
                         if detail.get(key) != before.get(key))
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n" for record in records))
        return event, changed, len(records)

    def test_a_single_changed_identity_field_of_the_terminal_is_refused(self):
        """Every identity field of the terminal event is bound on its own.

        Six of the fields are bound by the identity of the event itself and
        are refused with that per-field diagnosis.  The run of the terminal is
        bound by the anchor of the slot as well, and that relation is proved
        at the authority layer: the change of the run is refused there, with
        that reason and before any evidence of the run is read.  Both are the
        same obligation found at two different layers, and the case names the
        layer that really refuses it in each case.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        authority = self.authority_dir()
        journal = authority / "journal.jsonl"
        original = journal.read_bytes()
        record_count = len(original.decode("utf-8").splitlines())
        target_run = self.target_run()
        target_slot = self.slot_of_run(packet_path, target_run)
        other_slot = self.other_slot_of_run(packet_path, target_run)
        self.assertTrue(target_slot and other_slot, "the packet names both slots")
        fields = ("run_id", "command_id", "capture_basename", "release_sha256",
                  "owner_task", "generation", "phase")
        # The exact first refusal of every field, as the production makes
        # it.  The history of the authority is read before the evidence of
        # the run: the admission event that publishes the terminal binds
        # the **complete identity** of that run, so a terminal that
        # carries another identity is refused there, with that wording, and
        # before a single piece of evidence is read.  The run of the
        # terminal is bound by the same relation and it is checked before
        # the identity of the run.
        earlier_refusal = {
            "run_id": "REJECTED_JOURNAL_BROKEN: the admission event binds a "
                      "terminal of another run",
            "command_id": "REJECTED_JOURNAL_BROKEN: the command_id of the "
                          "admission event does not match the run",
            "capture_basename": "REJECTED_JOURNAL_BROKEN: the capture_basename "
                                "of the admission event does not match the run",
            "release_sha256": "REJECTED_JOURNAL_BROKEN: the release_sha256 of "
                              "the admission event does not match the run",
            "owner_task": "REJECTED_JOURNAL_BROKEN: the owner_task of the "
                          "admission event does not match the run",
            "generation": "REJECTED_JOURNAL_BROKEN: the generation of the "
                          "admission event does not match the run",
            # The phase of a run has no second legal value: the runner only
            # ever produces TOOL_RUNTIME.  A phase that it never produces is
            # refused by the shape of the terminal that carries it, before
            # that terminal is compared with the admission that binds it.
            "phase": "REJECTED_JOURNAL_BROKEN: the phase of a terminal event "
                     "is not a phase that the runner produces",
        }
        layout = self.chain_evidence_layout()
        for field in fields:
            with self.subTest(field=field):
                # Every round starts from the same original bytes, so no round
                # inherits the field that a previous round broke.
                journal.write_bytes(original)
                self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                 "the chain is admissible before the mutation")
                event, changed, count = self.rewrite_journal(
                    authority, "run-terminal", target_run, field)
                self.assertEqual(changed, [field],
                                 "exactly one field of exactly one event changed")
                self.assertEqual(count, record_count,
                                 "no record was added or removed")
                self.assertEqual(event.get("action"), "run-terminal",
                                 "the target is the terminal event of this run")
                problems = checker.check(final_path, final_sha, packet_path)
                self.assertTrue(problems, field)
                self.assertTrue(
                    any(earlier_refusal[field] in problem for problem in problems),
                    "%s is refused at the authority layer: %s" % (field, problems))
                # The same refusal is proved below the history layer: no
                # piece of evidence of the run is read.
                _problems, read_paths = self.check_with_read_probe(
                    final_path, final_sha, packet_path)
                self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                 "no evidence of the run is read below the refusal: %s"
                                 % read_paths)
                self.assertFalse(any(other_slot in problem for problem in problems),
                                 "the untouched slot is not refused: %s" % problems)
                journal.write_bytes(original)
                self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                 "the restored chain is admissible again")
        journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_single_changed_identity_field_of_the_admission_is_refused(self):
        """Every identity field of the admission event is bound on its own."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        authority = self.authority_dir()
        journal = authority / "journal.jsonl"
        original = journal.read_bytes()
        record_count = len(original.decode("utf-8").splitlines())
        target_run = self.target_run()
        target_slot = self.slot_of_run(packet_path, target_run)
        other_slot = self.other_slot_of_run(packet_path, target_run)
        self.assertTrue(target_slot and other_slot, "the packet names both slots")
        layout = self.chain_evidence_layout()
        # The exact refusal of every field, as the production check really
        # makes it: the run id is the key that locates the publication, the
        # other six identity fields are compared one by one and the last
        # three bind the receipt of this run.
        # The exact first refusal of every field, as the production makes
        # it.  The history of the authority is read before the evidence of
        # the run: the admission event binds the **complete identity** of
        # the run that it publishes and it declares a receipt of that run,
        # so those fields are refused there, with that wording, and before
        # a single piece of evidence is read.  The run of the admission is
        # bound by the same relation and it is checked before the
        # identity of the run.
        expected = {
            "run_id": "REJECTED_JOURNAL_BROKEN: the admission event binds a "
                      "terminal of another run",
            "command_id": "REJECTED_JOURNAL_BROKEN: the command_id of the "
                          "admission event does not match the run",
            "capture_basename": "REJECTED_JOURNAL_BROKEN: the capture_basename "
                                "of the admission event does not match the run",
            "release_sha256": "REJECTED_JOURNAL_BROKEN: the release_sha256 of "
                              "the admission event does not match the run",
            "owner_task": "REJECTED_JOURNAL_BROKEN: the owner_task of the "
                          "admission event does not match the run",
            "generation": "REJECTED_JOURNAL_BROKEN: the generation of the "
                          "admission event does not match the run",
            # The phase of a run has no second legal value: the runner only
            # ever produces TOOL_RUNTIME.  A phase that it never produces is
            # refused by the shape of the admission that carries it, before
            # that admission is compared with the terminal that it binds.
            "phase": "REJECTED_JOURNAL_BROKEN: the phase of an admission event "
                     "is not a phase that the runner produces",
            "terminal_event_id":
                "REJECTED_JOURNAL_BROKEN: the terminal anchor of an admission "
                "event names another event",
            "terminal_sequence":
                "REJECTED_JOURNAL_BROKEN: the terminal anchor of an admission "
                "event names another sequence",
            "receipt_sha256":
                "REJECTED_JOURNAL_BROKEN: the receipt digest of an admission "
                "event is not a digest",
        }
        fields = ("run_id", "command_id", "capture_basename", "release_sha256",
                  "owner_task", "generation", "phase", "terminal_event_id",
                  "terminal_sequence", "receipt_sha256")
        for field in fields:
            with self.subTest(field=field):
                # Every round starts from the same original bytes, so no round
                # inherits the field that a previous round broke.
                journal.write_bytes(original)
                self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                 "the chain is admissible before the mutation")
                event, changed, count = self.rewrite_journal(
                    authority, "run-admitted", target_run, field)
                self.assertEqual(changed, [field],
                                 "exactly one field of exactly one event changed")
                self.assertEqual(count, record_count,
                                 "no record was added or removed")
                self.assertEqual(event.get("action"), "run-admitted",
                                 "the target is the publication of this run")
                problems = checker.check(final_path, final_sha, packet_path)
                self.assertTrue(problems, field)
                self.assertTrue(any(expected[field] in problem for problem in problems),
                                "%s must be refused on its own: %s" % (field, problems))
                # The refusal is proved below the history layer: no piece of
                # evidence of the run is read.
                _problems, read_paths = self.check_with_read_probe(
                    final_path, final_sha, packet_path)
                self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                 "no evidence of the run is read below the refusal: %s"
                                 % read_paths)
                self.assertFalse(any(other_slot in problem for problem in problems),
                                 "the untouched slot is not refused: %s" % problems)
                journal.write_bytes(original)
                self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                 "the restored chain is admissible again")
        journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_broken_authority_is_refused_and_never_raises(self):
        """Every broken authority shape is refused by the checker entry itself.

        Two different faults are told apart.  A state that contradicts its own
        committed head breaks the state itself, and the state invariant is
        then the first reason the checker gives: the journal below it is not
        even read.  A state that agrees with itself but whose journal does
        not reach its head breaks the history, and the journal is then the
        first reason.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        authority = self.authority_dir()
        state_path = authority / "state.json"
        journal_path = authority / "journal.jsonl"
        original = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        state = json.loads(original.decode("utf-8"))

        # no state at all
        state_path.unlink()
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems, "a missing state is refused")
        state_path.write_bytes(original)

        # the committed head of the state does not agree with the state
        broken = dict(state)
        broken["committed_head"] = {"sequence": state["committed_head"]["sequence"] + 1,
                                    "event_id": state["committed_head"]["event_id"]}
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        mutated = state_path.read_bytes()
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems, "a head beyond the journal is refused")
        self.assertTrue(any("REJECTED_UNSTABLE_AUTHORITY" in problem
                            and "the committed state does not agree with the committed head"
                            in problem for problem in problems),
                        "the exact reason must be reported: %s" % problems)
        self.assertEqual(state_path.read_bytes(), mutated,
                         "the read-only checker does not advance the state")

        # the committed head names another event
        broken = dict(state)
        broken["committed_head"] = {"sequence": state["committed_head"]["sequence"],
                                    "event_id": "evt-not-the-head"}
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        mutated = state_path.read_bytes()
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems, "a head that names another event is refused")
        self.assertTrue(any("REJECTED_UNSTABLE_AUTHORITY" in problem
                            and "the committed state does not agree with the committed head"
                            in problem for problem in problems),
                        "the exact reason must be reported: %s" % problems)
        self.assertEqual(state_path.read_bytes(), mutated,
                         "the read-only checker does not advance the state")
        state_path.write_bytes(original)

        # the state agrees with itself but the journal does not reach its head
        records = [line for line in original_journal.decode("utf-8").splitlines()
                   if line.strip()]
        journal_path.write_text("".join(line + "\n" for line in records[:-1]))
        try:
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems, "a journal that does not reach the head is refused")
            self.assertTrue(any("REJECTED_JOURNAL_BROKEN" in problem for problem in problems),
                            "the exact reason must be reported: %s" % problems)
        finally:
            journal_path.write_bytes(original_journal)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored authority is admissible again")

    def test_the_real_runner_output_is_accepted_by_the_real_checker(self):
        _stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        self.assertTrue(pass_payload["metadata_ok"])
        self.assertTrue(fail_payload["metadata_ok"])
        final_path, final_sha, packet_path = self.build_final(
            _stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass", "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail", "chain-fail-001",
              True)])
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertEqual(problems, [])

    def test_the_chain_uses_the_project_var_area_and_no_second_authority(self):
        """The current L3 shape enters the producer and is admitted by the real checker."""
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        authority = self.project / "var" / "process-admission" / "authority" / "state.json"
        self.assertTrue(authority.is_file(), "the authority belongs to the project var area")
        self.assertFalse((self.project / "process-admission").exists(),
                         "no authority may appear outside the project var area")
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass", "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the current L3 shape is admitted by the real checker")

    def test_a_stage_release_whose_root_leaves_the_var_area_is_refused(self):
        """The bad-root stage is cited consistently, so the root check is really reached."""
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        bad = json.loads(stage_path.read_text())
        bad["state_root"] = str(self.project / "process-admission" / "ticket-l3")
        bad_path = self.root / "L3_CHAIN_BAD_ROOT.json"
        bad_path.write_text(json.dumps(bad, ensure_ascii=False, indent=2, sort_keys=True))
        bad_sha = sha256_of(bad_path)
        final_path, final_sha, packet_path = self.build_final(
            bad_path, bad_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass", "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("artefact root is outside" in problem for problem in problems),
                        "the exact refusal reason must be reported: %s" % problems)

    def test_a_substituted_stage_release_is_refused(self):
        """A stage release that is replaced by another file is refused as well."""
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        release = json.loads(stage_path.read_text())
        release["state_root"] = str(self.project / "process-admission" / "ticket-l3")
        wrong_path = self.root / "L3_CHAIN_WRONG.json"
        wrong_path.write_text(json.dumps(release, ensure_ascii=False, indent=2, sort_keys=True))
        wrong_sha = sha256_of(wrong_path)
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass", "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        final = json.loads(final_path.read_text())
        final["approved_stage_releases"]["L3"]["path"] = str(wrong_path)
        final["approved_stage_releases"]["L3"]["sha256"] = wrong_sha
        final_path = self.root / "FINAL_CHAIN_WRONG.json"
        final_path.write_text(json.dumps(final, ensure_ascii=False, indent=2, sort_keys=True))
        problems = checker.check(final_path, sha256_of(final_path), packet_path)
        self.assertTrue(problems, "a substituted stage release is refused")

    def test_a_run_without_an_exact_slot_match_is_refused_by_the_real_checker(self):
        stage_path, stage_sha, payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        credential = json.loads(Path(payload["credential_path"]).read_text())
        self.assertTrue(credential["case_qualified"])
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail", "chain-fail-001", True)])
        # the packet claims another run than the one that produced the artefacts
        packet = json.loads(packet_path.read_text())
        for row in packet["cases"][0]["evidence"]:
            row["run_id"] = "chain-other-run"
        packet_path.write_text(json.dumps(packet, ensure_ascii=False, indent=2, sort_keys=True))
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems)

    def test_a_tampered_capture_piece_is_refused_by_the_real_checker(self):
        stage_path, stage_sha, payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(payload, "L3_SUCCESS", "helper0", "chain-run-pass", "chain-pass-001", False)])
        (self.recorder_dir / "chain-pass-001.exit").write_text("7\n")
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems)

    def test_an_unsettled_resource_never_yields_a_verified_credential(self):
        with mock.patch.object(runner, "scan_group_members",
                               return_value=([{"pid": 555, "state": "S", "start_ticks": 3}], 0, 0)):
            stage_path, stage_sha, payload = self.run_chain(
                "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        self.assertEqual(payload["resource_status"], "DIRTY")
        credential = json.loads(Path(payload["credential_path"]).read_text())
        self.assertFalse(credential["cleanup"]["verified"])
        self.assertFalse(credential["case_passed"])
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail", "chain-fail-001", True)])
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems)

    def test_an_after_return_identity_read_error_keeps_the_wait(self):
        with mock.patch.object(runner, "read_identity_after_session",
                               side_effect=OSError("proc entry vanished")):
            _stage_path, _stage_sha, payload = self.run_chain(
                "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        self.assertTrue(self.fake.wait_called, "the owner of a returned child must wait")
        self.assertEqual(payload["resource_status"], "UNKNOWN")
        self.assertEqual(payload["admission"], "BLOCKED")

    def test_a_raw_write_error_keeps_the_wait_and_the_responsibility(self):
        real_commit = runner.commit_event

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            if action == "run-running":
                raise OSError("raw write failure")
            return real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)

        with mock.patch.object(runner, "commit_event", failing_commit):
            _stage_path, _stage_sha, payload = self.run_chain(
                "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        self.assertTrue(self.fake.wait_called, "the owner of a returned child must wait")
        self.assertFalse(payload["identity_persist"]["persisted"])
        self.assertEqual(payload["resource_status"], "UNKNOWN")
        self.assertEqual(payload["admission"], "BLOCKED")


    def test_an_unresolved_authority_stops_the_reading_of_the_evidence(self):
        """An authority that cannot be read stops the check before the evidence."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        authority = self.authority_dir()
        state_path = authority / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        state["pending_audit"] = True
        state["pending_event"] = {"event_id": "evt-pending", "action": "run-admitted",
                                  "sequence": state["sequence"] + 1,
                                  "previous_head": dict(state["committed_head"])}
        state["admission"] = "BLOCKED"
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        layout = self.chain_evidence_layout()
        try:
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("REJECTED_PENDING_AUDIT" in problem for problem in problems),
                            "the pending audit is reported: %s" % problems)
            read_artefacts = self.run_evidence_reads(read_paths, layout)
            self.assertEqual(read_artefacts, [],
                             "no capture, sidecar, credential or receipt is read")
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored authority is admissible again")

    def test_an_authority_state_that_changes_during_the_check_is_refused(self):
        """The state of the check must be the state that was read at its start."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        real_read = checker.read_authority_state
        calls = {"n": 0}

        def changing_state(project_root):
            calls["n"] += 1
            state, digest = real_read(project_root)
            if calls["n"] == 1:
                return state, digest
            changed = dict(state)
            changed["admission"] = "BLOCKED"
            changed["blocked_reason"] = "CHANGED_DURING_THE_CHECK"
            raw = json.dumps(changed, indent=2, sort_keys=True).encode("utf-8")
            return changed, hashlib.sha256(raw).hexdigest()

        with mock.patch.object(checker, "read_authority_state", changing_state):
            problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("the authority state changed during the check" in problem
                            for problem in problems),
                        "the changed state is refused: %s" % problems)

    def test_the_two_sidecar_formats_are_not_interchangeable(self):
        """A runtime sidecar is not a bootstrap observation."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        packet = json.loads(Path(packet_path).read_text())
        sidecar_path = None
        for case in packet["cases"]:
            for row in case["evidence"]:
                if row.get("slot_id") == "L3_SUCCESS":
                    sidecar_path = Path(row["sidecar"])
        self.assertIsNotNone(sidecar_path, "the packet names the sidecar of the run")
        sidecar = json.loads(sidecar_path.read_text())
        sidecar["format"] = "narralens.proc0-bootstrap-observation@1"
        sidecar_path.write_text(json.dumps(sidecar, indent=2, sort_keys=True))
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("unsupported TOOL_RUNTIME format" in problem for problem in problems),
                        "the swapped format is refused: %s" % problems)

    def test_a_run_without_its_credential_is_refused(self):
        """A successful run is bound to the credential it really produced."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        credential_path = Path(stage["state_root"]) / "credentials" / "chain-run-pass.json"
        self.assertTrue(credential_path.is_file(), "the run produced a credential")
        credential_path.unlink()
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("run credential is missing" in problem for problem in problems),
                        "the missing credential is refused: %s" % problems)


    def chain_evidence_layout(self):
        """The run evidence of this chain: the exact paths and their identity.

        The layout is built from the artefacts the producer really wrote and
        from the contract derived locations: the six pieces of every capture
        basename and the sidecar, the credential and the receipt of every run
        of every slot.  The release, the contract, the recorder source and the
        authority state and journal are trusted inputs, not evidence, and stay
        readable.
        """
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        exact = set()
        derived = {str(state_root / "sidecars"),
                   str(state_root / "credentials"),
                   str(state_root / "receipts")}
        piece_suffixes = (".inputs.json", ".cmd.json", ".txt", ".exit",
                          ".result.json", ".claim.json")
        for allocation in stage.get("capture_allocations") or []:
            basename = allocation["basename"]
            for suffix in piece_suffixes:
                exact.add(str(self.recorder_dir / (basename + suffix)))
            run_id = allocation["run_id"]
            exact.add(str(state_root / "sidecars" / (run_id + ".json")))
            exact.add(str(state_root / "credentials" / (run_id + ".json")))
            exact.add(str(state_root / "receipts" / (run_id + ".json")))
        return exact, derived, piece_suffixes

    def run_evidence_reads(self, read_paths, layout):
        """The reads of the run evidence among the recorded reads.

        A path is evidence when it is one of the exact paths of this chain or
        when it carries an established evidence suffix inside a derived
        directory of the chain: a piece that was renamed is still evidence.
        The recorder source and the trusted inputs are not.
        """
        exact, derived, piece_suffixes = layout
        reads = []
        for path in read_paths:
            if path in exact:
                reads.append(path)
                continue
            parent = os.path.dirname(path)
            if parent == str(self.recorder_dir) and path.endswith(piece_suffixes):
                reads.append(path)
                continue
            if parent in derived and path.endswith(".json"):
                reads.append(path)
        return reads

    def check_with_read_probe(self, final_path, final_sha, packet_path):
        """The real checker entry under a spy on the real content reads.

        The spy is hooked on the only place where the content of a file
        enters the checker: `checker.read_descriptor_bytes`, the descriptor
        read.  It forwards the real function with the real arguments, so the
        checker behaves exactly as it does without the spy, and it records
        the path of every file whose buffer is really acquired.  One record
        is one buffer acquisition and not one chunk of a read.

        The classification of the records happens after the check, so the
        spy itself never reads the evidence it watches.
        """
        read_paths = []
        with content_read_probe(checker, read_paths):
            problems = checker.check(final_path, final_sha, packet_path)
        return problems, read_paths

    def test_the_read_probe_sees_the_evidence_of_a_normal_chain(self):
        """The same spy observes the evidence of a chain that is admitted.

        This is the control of the probe: the spy must really see the six
        pieces, the sidecar, the credential and the receipt of the run, and
        the recorder source pin stays a readable trusted input.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [], "the normal chain is admitted")
        evidence_reads = self.run_evidence_reads(read_paths, layout)
        state_root = Path(json.loads((self.root / "L3_CHAIN.json").read_text())["state_root"])
        categories = {"piece": 0, "sidecar": 0, "credential": 0, "receipt": 0}
        for path in evidence_reads:
            parent = os.path.dirname(path)
            if parent == str(self.recorder_dir):
                categories["piece"] += 1
            elif parent == str(state_root / "sidecars"):
                categories["sidecar"] += 1
            elif parent == str(state_root / "credentials"):
                categories["credential"] += 1
            elif parent == str(state_root / "receipts"):
                categories["receipt"] += 1
        for name in sorted(categories):
            self.assertGreater(categories[name], 0,
                               "the spy must see the %s of the run: %s"
                               % (name, evidence_reads))
        recorder_reads = [path for path in read_paths if path.endswith("run-recorded.py")]
        self.assertTrue(recorder_reads,
                        "the recorder source pin is read and stays readable")
        self.assertEqual(self.run_evidence_reads(recorder_reads, layout), [],
                         "the recorder source is not run evidence")

    def test_a_broken_journal_stops_the_reading_of_the_evidence(self):
        """A journal that is broken is refused before any evidence is read."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        broken_tail = original + b"{ not json\n"
        records = [json.loads(line) for line in original.decode("utf-8").splitlines()
                   if line.strip()]
        records[-1]["sequence"] = records[-1]["sequence"] + 5
        broken_sequence = "".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records).encode("utf-8")
        layout = self.chain_evidence_layout()
        for label, content in (("a broken tail", broken_tail),
                               ("a broken sequence", broken_sequence)):
            with self.subTest(journal=label):
                journal.write_bytes(content)
                try:
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems)
                    self.assertTrue(any("REJECTED_JOURNAL_BROKEN" in problem
                                        for problem in problems),
                                    "the broken journal is reported: %s" % problems)
                    read_artefacts = self.run_evidence_reads(read_paths, layout)
                    self.assertEqual(read_artefacts, [],
                                     "no capture, sidecar, credential or receipt is read")
                finally:
                    journal.write_bytes(original)
                self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                 "the restored chain is admissible again")

    def test_a_contradictory_authority_slot_stops_the_reading_of_the_evidence(self):
        """A slot that contradicts the authority is refused before any evidence."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        # The slot of the authority claims to be live while the authority
        # itself is terminal: the two contradict each other.
        state["slot"]["phase"] = "RUNNING"
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        layout = self.chain_evidence_layout()
        try:
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            self.assertTrue(problems)
            # The precise diagnostic of the relation that is broken: the
            # authority phase must follow the live slot.  The reason of the
            # ready state that holds a live slot is named beside it, and
            # neither of the two is generalised into "any error".
            self.assertTrue(any("the authority phase must follow the live slot" in problem
                                for problem in problems),
                            "the contradictory slot is reported: %s" % problems)
            self.assertTrue(any("a ready state cannot hold a live slot" in problem
                                for problem in problems),
                            "the ready state that holds a live slot is named: %s" % problems)
            read_artefacts = self.run_evidence_reads(read_paths, layout)
            self.assertEqual(read_artefacts, [],
                             "no capture, sidecar, credential or receipt is read")
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored authority is admissible again")

    def test_two_artefacts_that_agree_with_each_other_are_refused(self):
        """Two declarations that agree with each other are not the real bytes."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        receipt_path = Path(stage["state_root"]) / "receipts" / "chain-run-pass.json"
        journal = self.authority_dir() / "journal.jsonl"
        original_journal = journal.read_bytes()
        original_receipt = receipt_path.read_bytes()
        receipt = json.loads(original_receipt.decode("utf-8"))
        fake = {suffix: "f" * 64 for suffix in receipt["capture_digests"]}
        receipt["capture_digests"] = fake
        receipt_path.write_text(json.dumps(receipt, indent=2, sort_keys=True))
        records = [json.loads(line) for line in original_journal.decode("utf-8").splitlines()
                   if line.strip()]
        for record in records:
            if record.get("action") == "run-terminal" \
                    and record.get("detail", {}).get("run_id") == receipt["run_id"]:
                record["detail"]["capture_digests"] = fake
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))
        try:
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("differ from the original pieces of this run" in problem
                                for problem in problems),
                            "the receipt is refused against the real pieces: %s" % problems)
            self.assertFalse(any("REJECTED_SLOT_BINDING_MISMATCH" in problem
                                 for problem in problems),
                             "the refusal is not an unrelated one: %s" % problems)
        finally:
            journal.write_bytes(original_journal)
            receipt_path.write_bytes(original_receipt)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_run_whose_assertion_was_not_reached_is_never_published(self):
        """The expected exit alone does not publish a run without its assertion."""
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

        with mock.patch.object(runner.subprocess, "Popen", counting_popen):
            stage_path, stage_sha, payload = self.run_chain(
                "helper1", "chain-run-fail", 1, "the helper failed without the assertion\n")
        credential = json.loads(Path(payload["credential_path"]).read_text())
        self.assertFalse(credential["case_passed"],
                         "the credential does not sign a case that was not reached")
        self.assertFalse(credential["assertion_reached"])
        self.assertEqual(waits["n"], 1,
                         "the owner waits for the returned child exactly once")
        self.assertEqual(payload["admitted"], False)
        self.assertIsNone(payload["admitted_event_id"],
                          "a run without its assertion is never published")
        self.assertIsNone(payload["receipt_path"],
                          "a run without its assertion publishes no receipt")
        self.assertEqual(payload["admission"], "BLOCKED")
        self.assertEqual(payload["blocked_reason"], "CASE_QUALIFICATION_NOT_PROVEN")
        state = json.loads((self.authority_dir() / "state.json").read_text())
        self.assertEqual(state["admission"], "BLOCKED")
        self.assertNotEqual(state.get("slot", {}).get("publication"), "COMMITTED")
        journal = (self.authority_dir() / "journal.jsonl").read_text()
        self.assertNotIn("run-admitted", journal,
                         "no publication event is written for an unqualified run")

    def test_a_run_whose_assertion_was_reached_is_published(self):
        """The positive control of the qualification: the assertion is reached."""
        stage_path, stage_sha, payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        credential = json.loads(Path(payload["credential_path"]).read_text())
        self.assertTrue(credential["case_passed"])
        self.assertTrue(credential["assertion_reached"])
        self.assertTrue(payload["admitted"])
        self.assertIsNotNone(payload["admitted_event_id"])
        journal = (self.authority_dir() / "journal.jsonl").read_text()
        self.assertIn("run-admitted", journal)

    def build_bootstrap_observation_fixture(self, sidecar_format=None):
        """A pure fixture in the field shape of the fixed observer's output.

        The six original pieces, the bootstrap observation and the two
        releases are built here from the current source.  Nothing of the real
        017 capture is read, converted or overwritten, and the observer itself
        is never called: this proves that the checker still accepts the
        original format, not that the real 017 final run was verified.
        """
        basename = "observer-direct-001"
        run_id = "observer-run-direct"
        command = {
            "argv": ["/usr/bin/python3.12", "-I", "-S", "-B", "tests/test_sample.py"],
            "cwd": str(self.project),
            "runtime_class": "PURE_MOCK",
            "expected_inner_exit": 0,
            "allowed_phases": ["BOOTSTRAP_CODE"],
        }
        pieces = {
            ".claim.json": json.dumps({
                "runner_version": 3, "name": basename, "argv": command["argv"],
                "claimed_at": "2026-01-01T00:00:00+00:00"}),
            ".cmd.json": json.dumps({
                "argv": command["argv"], "cwd": command["cwd"],
                "started_at": "2026-01-01T00:00:00+00:00",
                "runner_version": 3, "git_head": "0" * 40}),
            ".inputs.json": json.dumps(
                {row["path"]: row["sha256"] for row in self.recorded_source}, indent=2),
            ".txt": "observer log\n",
            ".exit": "0\n",
        }
        for suffix, text in pieces.items():
            (self.recorder_dir / (basename + suffix)).write_text(text)
        log_sha = sha256_of(self.recorder_dir / (basename + ".txt"))
        (self.recorder_dir / (basename + ".result.json")).write_text(json.dumps({
            "exit": 0, "source_changed": [], "source_added": [],
            "log_sha256": log_sha, "finished_at": "2026-01-01T00:00:01+00:00"}))
        digests = {suffix: sha256_of(self.recorder_dir / (basename + suffix))
                   for suffix in (".inputs.json", ".cmd.json", ".txt", ".exit",
                                  ".result.json", ".claim.json")}
        stage_root = self.project / "var" / "process-admission" / "observer-fixture"
        stage = {
            "format": "narralens.proc0-release@3", "release_id": "OBSERVER_L1",
            "phase": "BOOTSTRAP_CODE", "owner_task": self.owner_task, "generation": 1,
            "project_root": str(self.project), "state_root": str(stage_root),
            "contract": self.contract,
            "recorder": {"path": self.recorder_rel,
                         "sha256": sha256_of(self.project / self.recorder_rel)},
            "recorded_source": self.recorded_source, "protected_inputs": self.protected_inputs,
            "commands": {"direct": command},
            "required_cases": ["PROC0-13"],
            "case_bindings": {"PROC0-13": {"required_evidence": [{
                "slot_id": "L1_DIRECT", "approved_stage_release": "SELF",
                "command_id": "direct", "capture_basename": basename, "run_id": run_id,
                "level": "D1", "expected_inner_exit": 0,
                "expected_failure_requirement": None}], "alternatives": []}},
            "capture_allocations": [{
                "basename": basename, "command_id": "direct", "run_id": run_id,
                "phase": "BOOTSTRAP_CODE", "case_ids": ["PROC0-13"],
                "recorder_directory": str(self.recorder_dir)}],
        }
        stage_path = self.root / "OBSERVER_L1.json"
        stage_path.write_text(json.dumps(stage, ensure_ascii=False, indent=2, sort_keys=True))
        stage_sha = sha256_of(stage_path)
        # The epoch and the cleanup source carry exactly the fields the fixed
        # observer writes: the observer writes no boot identity inside the
        # epoch, no verification flag and no resource status in the cleanup.
        epoch = {"pid": 4242, "state": "S", "ppid": os.getpid(), "pgid": 4242, "sid": 4242,
                 "start_ticks": 1}
        cleanup_source = {
            "kind": "MAIN_bootstrap_wait_and_owned_group_observation", "pgid": 4242,
            "observed_members": [], "vanished_entries": 0, "undeterminable_entries": 0,
            "waited_returncode": 0, "scanned_at": "2026-01-01T00:00:02+00:00"}
        observation = {
            "format": sidecar_format or "narralens.proc0-bootstrap-observation@1",
            "evidence_layer": "BOOTSTRAP",
            "release_sha256": stage_sha,
            "run_id": run_id, "command_id": "direct", "capture_basename": basename,
            "source": self.recorded_source, "protected": self.protected_inputs,
            "source_pre": self.recorded_source, "source_post": self.recorded_source,
            "protected_pre": self.protected_inputs, "protected_post": self.protected_inputs,
            "capture_digests": digests,
            "inner_exit": 0, "recorder_wait_returncode": 0,
            "epoch": epoch, "boot_id": "0" * 32, "identity_error": None,
            "resource_status": "CLEAN", "metadata_ok": True,
            "cleanup_source": cleanup_source,
            "scope_limit": ("L1 pure test recorder only; not a full fork transcript "
                            "or product acceptance"),
        }
        sidecar_path = stage_root / "bootstrap" / (run_id + ".json")
        sidecar_path.parent.mkdir(parents=True, exist_ok=True)
        sidecar_path.write_text(json.dumps(observation, ensure_ascii=False, indent=2,
                                          sort_keys=True))
        final = {
            "format": "narralens.proc0-release@3", "release_id": "OBSERVER_FINAL",
            "phase": "FINAL_METADATA", "owner_task": self.owner_task, "generation": 2,
            "project_root": str(self.project),
            "state_root": str(self.project / "var" / "process-admission" / "observer-final"),
            "contract": self.contract,
            "recorder": {"path": self.recorder_rel,
                         "sha256": sha256_of(self.project / self.recorder_rel)},
            "recorded_source": self.recorded_source, "protected_inputs": self.protected_inputs,
            "commands": {},
            "required_cases": ["PROC0-13"],
            "case_bindings": {"PROC0-13": {"required_evidence": [{
                "slot_id": "L1_DIRECT", "approved_stage_release": "L1",
                "command_id": "direct", "capture_basename": basename, "run_id": run_id,
                "level": "D1", "expected_inner_exit": 0,
                "expected_failure_requirement": None}], "alternatives": []}},
            "capture_allocations": [],
            "approved_stage_releases": {
                "L1": {"path": str(stage_path), "sha256": stage_sha,
                       "phase": "BOOTSTRAP_CODE", "recorded_source": self.recorded_source,
                       "protected_inputs": self.protected_inputs},
            },
        }
        final_path = self.root / "OBSERVER_FINAL.json"
        final_path.write_text(json.dumps(final, ensure_ascii=False, indent=2, sort_keys=True))
        packet = {
            "format": "narralens.delivery-packet@2", "status": "READY_FOR_REVIEW",
            "release": {"path": str(final_path), "sha256": sha256_of(final_path)},
            "contract": self.contract, "source": self.recorded_source,
            "required_cases": ["PROC0-13"],
            "cases": [{"id": "PROC0-13", "implementation": "COMPLETE",
                       "production_entry": "tools/run-delivery.py::run",
                       "test_name": "bootstrap observation fixture, not executed",
                       "evidence": [{
                           "slot_id": "L1_DIRECT", "approved_stage_release": "L1",
                           "command_id": "direct", "capture_basename": basename,
                           "run_id": run_id, "level": "D1", "expected_inner_exit": 0,
                           "expected_failure_requirement": None,
                           "stage_release": {"path": str(stage_path), "sha256": stage_sha,
                                             "phase": "BOOTSTRAP_CODE",
                                             "recorded_source": self.recorded_source,
                                             "protected_inputs": self.protected_inputs},
                           "command_capture": str(self.recorder_dir / basename),
                           "sidecar": str(sidecar_path),
                       }]}],
        }
        packet_path = self.root / "OBSERVER_PACKET.json"
        packet_path.write_text(json.dumps(packet, ensure_ascii=False, indent=2, sort_keys=True))
        return final_path, sha256_of(final_path), packet_path

    def test_the_original_bootstrap_observation_is_still_admitted(self):
        """The original observation format still closes a historical stage."""
        final_path, final_sha, packet_path = self.build_bootstrap_observation_fixture()
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertEqual(problems, [], "the bootstrap observation is admitted: %s" % problems)

    def test_the_run_sidecar_is_refused_in_a_bootstrap_slot(self):
        """The runtime sidecar is not a bootstrap observation."""
        final_path, final_sha, packet_path = self.build_bootstrap_observation_fixture(
            sidecar_format="narralens.proc0-run-sidecar@2")
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("unsupported BOOTSTRAP_CODE format" in problem
                            for problem in problems),
                        "the run sidecar is refused in a bootstrap slot: %s" % problems)

    # -- the post021 repairs: the actual bytes and the layer by layer refusal --

    def evidence_categories(self, read_paths, layout):
        """The evidence reads of a probe, grouped by their kind.

        The four kinds are the six original pieces, the sidecar, the
        credential and the receipt.
        """
        state_root = Path(json.loads((self.root / "L3_CHAIN.json").read_text())["state_root"])
        categories = {"piece": [], "sidecar": [], "credential": [], "receipt": []}
        for path in self.run_evidence_reads(read_paths, layout):
            parent = os.path.dirname(path)
            if parent == str(self.recorder_dir):
                categories["piece"].append(path)
            elif parent == str(state_root / "sidecars"):
                categories["sidecar"].append(path)
            elif parent == str(state_root / "credentials"):
                categories["credential"].append(path)
            elif parent == str(state_root / "receipts"):
                categories["receipt"].append(path)
        return categories

    def evidence_of_run(self, read_paths, layout, basename, run_id):
        """The evidence reads of exactly one run among the recorded reads.

        The original pieces of a run carry its capture basename and the
        three derived artefacts carry its run id.  A branch that is refused
        must leave the evidence of its own run unread, while the evidence of
        the other run of the same chain stays readable.
        """
        reads = []
        for path in self.run_evidence_reads(read_paths, layout):
            name = os.path.basename(path)
            if name.startswith(basename) or name.startswith(run_id):
                reads.append(path)
        return reads

    def test_the_terminal_event_binds_the_real_sidecar_and_credential(self):
        """The committed terminal names the artefacts it really produced.

        The digests of the terminal event are bound to the bytes of the
        sidecar and of the credential of this run.  Each digest is broken on
        its own; every other field of the event stays untouched.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        authority = self.authority_dir()
        target_run = self.target_run()
        target_slot = self.slot_of_run(packet_path, target_run)
        self.assertTrue(target_slot, "the packet names the slot of the target run")
        journal = authority / "journal.jsonl"
        original = journal.read_bytes()
        record_count = len(original.decode("utf-8").splitlines())
        for field, reason in (("sidecar_sha256",
                               "the committed terminal event does not bind the sidecar"),
                              ("credential_sha256",
                               "the committed terminal event does not bind the credential")):
            with self.subTest(field=field):
                journal.write_bytes(original)
                self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                 "the chain is admissible before the mutation")
                event, changed, count = self.rewrite_journal(
                    authority, "run-terminal", target_run, field, "f" * 64)
                self.assertEqual(changed, [field],
                                 "exactly one field of exactly one event changed")
                self.assertEqual(count, record_count,
                                 "no record was added or removed")
                problems = checker.check(final_path, final_sha, packet_path)
                self.assertTrue(problems, field)
                self.assertTrue(any("%s: %s" % (target_slot, reason) in problem
                                    for problem in problems),
                                "%s must be refused on its own: %s" % (field, problems))
                journal.write_bytes(original)
        journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_the_receipt_binds_the_release_and_the_epoch(self):
        """The receipt names the stage, the owner and the epoch of its run."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        receipt_path = Path(stage["state_root"]) / "receipts" / "chain-run-pass.json"
        original = receipt_path.read_bytes()
        for field, reason in (("release_sha256",
                               "the receipt is not bound to the stage release"),
                              ("owner_task", "the receipt belongs to another owner"),
                              ("generation", "the receipt belongs to another generation"),
                              ("phase", "the receipt belongs to another phase"),
                              ("recorder_epoch", "the receipt epoch differs from the sidecar")):
            with self.subTest(field=field):
                receipt_path.write_bytes(original)
                broken = json.loads(original.decode("utf-8"))
                if field == "generation":
                    # The generation is a strict integer of the contract: the
                    # binding is measured with another integer of that type,
                    # so that the strict type gate does not stand in front of
                    # the binding that this matrix measures.
                    broken[field] = int(broken[field]) + 1
                else:
                    broken[field] = "changed-" + field
                receipt_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
                problems = checker.check(final_path, final_sha, packet_path)
                self.assertTrue(problems, field)
                self.assertTrue(any(reason in problem for problem in problems),
                                "%s must be refused on its own: %s" % (field, problems))
                receipt_path.write_bytes(original)
        receipt_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_the_credential_binds_the_run_and_the_sidecar(self):
        """The credential of a successful run names its own run.

        The inner exit of the credential is compared with the sidecar
        before the receipt of the run is opened, so that comparison refuses
        it at that earlier layer; the other fields are refused by the
        qualification of the credential itself.  The probe proves that only
        the comparison moved: the receipt of the refused run is never read
        and the receipt of the other run of the chain still is.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        credential_path = Path(stage["state_root"]) / "credentials" / "chain-run-pass.json"
        original = credential_path.read_bytes()
        for field, reason in (("command_id", "the credential belongs to another command"),
                              ("inner_exit", "the credential inner exit differs from the sidecar"),
                              ("release_sha256",
                               "the credential is not bound to the stage release"),
                              ("owner_task", "the credential belongs to another owner"),
                              ("generation", "the credential belongs to another generation")):
            with self.subTest(field=field):
                credential_path.write_bytes(original)
                broken = json.loads(original.decode("utf-8"))
                # The wrong value of the right type: the inner exit and the
                # generation are strict integers, and a string would be
                # refused by the type check before the binding that this
                # matrix measures is ever reached.
                broken[field] = (int(broken[field]) + 1
                                 if field in ("inner_exit", "generation")
                                 else "changed-" + field)
                credential_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
                problems = checker.check(final_path, final_sha, packet_path)
                self.assertTrue(problems, field)
                self.assertTrue(any(reason in problem for problem in problems),
                                "%s must be refused on its own: %s" % (field, problems))
                credential_path.write_bytes(original)
        # The comparison of the inner exit moved in front of the receipt: the
        # receipt of the refused run is not read, while the receipt of the
        # other run of the chain still is.  The probe proves that only the
        # comparison moved and that the refusal is not a general one.
        state_root = Path(stage["state_root"])
        broken = json.loads(original.decode("utf-8"))
        # The inner exit is a strict integer: the probe breaks it with
        # another integer of that type, so that the comparison with the
        # sidecar is the refusal and not the type of the field.
        broken["inner_exit"] = int(broken["inner_exit"]) + 1
        credential_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the credential inner exit differs from the sidecar" in problem
                                for problem in problems),
                            "the comparison that moved is the one that refuses: %s" % problems)
            self.assertNotIn(str(state_root / "receipts" / "chain-run-pass.json"),
                             read_paths,
                             "the receipt of the refused run is never read: %s" % read_paths)
            self.assertIn(str(state_root / "receipts" / "chain-run-fail.json"),
                          read_paths,
                          "the receipt of the other run is still read: %s" % read_paths)
        finally:
            credential_path.write_bytes(original)
        credential_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_the_sidecar_binds_its_owner_and_its_generation(self):
        """The runtime sidecar names the owner and the generation of its run."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        sidecar_path = Path(stage["state_root"]) / "sidecars" / "chain-run-pass.json"
        original = sidecar_path.read_bytes()
        for field, reason in (("owner_task", "the sidecar belongs to another owner"),
                              ("generation", "the sidecar belongs to another generation")):
            with self.subTest(field=field):
                sidecar_path.write_bytes(original)
                broken = json.loads(original.decode("utf-8"))
                # The wrong value of the right type: the generation is a
                # strict integer of the contract.
                broken[field] = (int(broken[field]) + 1 if field == "generation"
                                 else "changed-" + field)
                sidecar_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
                problems = checker.check(final_path, final_sha, packet_path)
                self.assertTrue(problems, field)
                self.assertTrue(any(reason in problem for problem in problems),
                                "%s must be refused on its own: %s" % (field, problems))
                sidecar_path.write_bytes(original)
        sidecar_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def insert_late_cancel(self, authority, run_id, detail_overrides):
        """Insert a late cancellation between the terminal and the publication.

        Every later event is renumbered and the committed head of the state
        moves with it, so the history stays a legal history and only the new
        event carries the mutated binding.
        """
        journal = authority / "journal.jsonl"
        state_path = authority / "state.json"
        records = [json.loads(line) for line in journal.read_text().splitlines()
                   if line.strip()]
        index = None
        for position, record in enumerate(records):
            if record.get("action") == "run-terminal" \
                    and (record.get("detail") or {}).get("run_id") == run_id:
                index = position
                break
        if index is None:
            raise AssertionError("the journal holds no terminal of %s" % run_id)
        terminal = records[index]
        detail = {
            "run_id": run_id,
            "terminal_event_id": terminal["event_id"],
            "terminal_sequence": terminal["sequence"],
            "request_id": "late-cancel-fixture",
        }
        detail.update(detail_overrides)
        cancel = {
            "format": "narralens.proc0-event@2",
            "event_id": "evt-late-cancel-fixture",
            "sequence": terminal["sequence"] + 1,
            "at": "2026-01-01T00:00:04+00:00",
            "action": "request-cancel-already-terminal",
            "previous_head": {"sequence": terminal["sequence"],
                              "event_id": terminal["event_id"]},
            "detail": detail,
        }
        rebuilt = list(records[:index + 1])
        rebuilt.append(cancel)
        previous = {"sequence": cancel["sequence"], "event_id": cancel["event_id"]}
        for record in records[index + 1:]:
            moved = dict(record)
            moved["sequence"] = record["sequence"] + 1
            moved["previous_head"] = dict(previous)
            rebuilt.append(moved)
            previous = {"sequence": moved["sequence"], "event_id": moved["event_id"]}
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in rebuilt))
        state = json.loads(state_path.read_text())
        state["committed_head"] = dict(previous)
        state["sequence"] = previous["sequence"]
        state["event_id"] = previous["event_id"]
        # The producer writes the request of a late cancellation twice: in
        # the event of the journal and in the list of the late requests
        # that the authority keeps.  The fixture writes both, so that the
        # authority holds the fact that the production holds.
        requests = list(state.get("late_cancel_requests") or [])
        requests.append({
            "request_id": detail.get("request_id"),
            "owner_task": self.owner_task,
            "run_id": detail.get("run_id"),
            "terminal_event_id": detail.get("terminal_event_id"),
            "terminal_sequence": detail.get("terminal_sequence"),
            "requested_at": "2026-01-01T00:00:04+00:00",
            "event_id": cancel["event_id"],
            "sequence": cancel["sequence"],
        })
        state["late_cancel_requests"] = requests
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        return cancel

    def test_a_late_cancellation_is_bound_to_its_run_and_sequence(self):
        """A late cancellation names the run and the sequence of its terminal.

        The reference of a late cancellation is proved on the committed
        prefix itself: the run that it declares, the event that it names
        and the sequence that it carries must be one and the same
        terminal that was really committed before it.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        authority = self.authority_dir()
        target_run = self.target_run()
        journal = authority / "journal.jsonl"
        state_path = authority / "state.json"
        original_journal = journal.read_bytes()
        original_state = state_path.read_bytes()
        try:
            # The positive control: a late cancellation of this very terminal.
            self.insert_late_cancel(authority, target_run, {})
            self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                             "a late cancellation of this terminal is allowed")
            # The negative: the same event names another run.
            journal.write_bytes(original_journal)
            state_path.write_bytes(original_state)
            self.insert_late_cancel(authority, target_run, {"run_id": "another-run"})
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the late cancellation names a terminal of another run"
                                in problem for problem in problems),
                            "the wrong run is refused: %s" % problems)
            # And the wrong sequence.
            journal.write_bytes(original_journal)
            state_path.write_bytes(original_state)
            self.insert_late_cancel(authority, target_run, {"terminal_sequence": 999})
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the terminal sequence of a late cancellation is not committed"
                                in problem for problem in problems),
                            "the wrong sequence is refused: %s" % problems)
        finally:
            journal.write_bytes(original_journal)
            state_path.write_bytes(original_state)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_the_bootstrap_observation_binds_its_epoch_and_its_identity(self):
        """The bootstrap observation carries the facts of the fixed observer.

        The epoch of the recorder is its own session and its own group, the
        identity was read without an error and the cleanup is the one named
        kind.  Each fact is broken on its own.
        """
        final_path, final_sha, packet_path = self.build_bootstrap_observation_fixture()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        packet = json.loads(Path(packet_path).read_text())
        sidecar_path = None
        for case in packet["cases"]:
            for row in case["evidence"]:
                sidecar_path = Path(row["sidecar"])
        self.assertIsNotNone(sidecar_path, "the packet names the observation of the run")
        original = sidecar_path.read_bytes()
        cases = (
            ("the session of the recorder",
             lambda o: o["epoch"].__setitem__("sid", 9999),
             "the bootstrap epoch session is not the recorder pid"),
            ("the group of the recorder",
             lambda o: o["epoch"].__setitem__("pgid", 9999),
             "the bootstrap epoch group is not the recorder pid"),
            ("the identity error",
             lambda o: o.__setitem__("identity_error", "OSError"),
             "the bootstrap observation reports an identity error"),
            ("the cleanup kind",
             lambda o: o["cleanup_source"].__setitem__("kind", "owned_group_scan"),
             "the bootstrap observation cleanup kind is"),
            ("the cleanup group",
             lambda o: o["cleanup_source"].__setitem__("pgid", 9999),
             "the bootstrap cleanup group is not the recorder pid"),
        )
        for label, mutate, reason in cases:
            with self.subTest(fact=label):
                sidecar_path.write_bytes(original)
                broken = json.loads(original.decode("utf-8"))
                mutate(broken)
                sidecar_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
                problems = checker.check(final_path, final_sha, packet_path)
                self.assertTrue(problems, label)
                self.assertTrue(any(reason in problem for problem in problems),
                                "%s must be refused on its own: %s" % (label, problems))
                sidecar_path.write_bytes(original)
        sidecar_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored observation is admissible again")

    def test_a_broken_stage_root_stops_the_reading_of_the_evidence(self):
        """A stage whose root leaves the var area ends the branch at once.

        Both slots of this chain cite the same stage, so no piece of the
        chain is read below the stage.
        """
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        broken = json.loads(stage_path.read_text())
        broken["state_root"] = str(self.project / "process-admission" / "ticket-l3")
        broken_path = self.root / "L3_CHAIN_PROBE_ROOT.json"
        broken_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        final_path, final_sha, packet_path = self.build_final(
            broken_path, sha256_of(broken_path),
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass", "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("artefact root is outside" in problem for problem in problems),
                        "the exact refusal reason must be reported: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for kind in ("piece", "sidecar", "credential", "receipt"):
            self.assertEqual(categories[kind], [],
                             "no %s of the chain may be read: %s" % (kind, categories[kind]))

    def test_a_case_that_is_not_allocated_stops_the_reading_of_the_evidence(self):
        """An allocation that does not cover the case ends its branch.

        The other run of the same chain is still read: the refusal stops the
        branch of the slot that is broken and not the whole check.
        """
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        broken = json.loads(stage_path.read_text())
        broken["capture_allocations"][0]["case_ids"] = ["PROC0-99"]
        broken_path = self.root / "L3_CHAIN_PROBE_CASE.json"
        broken_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        final_path, final_sha, packet_path = self.build_final(
            broken_path, sha256_of(broken_path),
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass", "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("the allocation does not cover this case" in problem
                            for problem in problems),
                        "the exact refusal reason must be reported: %s" % problems)
        refused = self.evidence_of_run(read_paths, layout, "chain-pass-001", "chain-run-pass")
        self.assertEqual(refused, [],
                         "no evidence of the refused run may be read: %s" % refused)
        other = self.evidence_of_run(read_paths, layout, "chain-fail-001", "chain-run-fail")
        self.assertTrue(other, "the other run of the chain is still read")

    def test_a_broken_original_stops_the_reading_of_the_sidecar(self):
        """An original that disagrees with the command ends its branch."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        piece = self.recorder_dir / "chain-pass-001.cmd.json"
        original = piece.read_bytes()
        command = json.loads(original.decode("utf-8"))
        command["argv"] = ["/usr/bin/python3.12", "-I", "-S", "-B", "tests/other_test.py"]
        piece.write_text(json.dumps(command, indent=2, sort_keys=True))
        try:
            layout = self.chain_evidence_layout()
            problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("cmd argv does not match the approved command" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            below = [path for path in self.evidence_of_run(
                read_paths, layout, "chain-pass-001", "chain-run-pass")
                if "/sidecars/" in path or "/credentials/" in path or "/receipts/" in path]
            self.assertEqual(below, [],
                             "no sidecar, credential or receipt of the refused run may be "
                             "read: %s" % below)
            other = self.evidence_of_run(read_paths, layout, "chain-fail-001", "chain-run-fail")
            self.assertTrue(other, "the other run of the chain is still read")
        finally:
            piece.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_refused_sidecar_stops_the_reading_of_the_credential(self):
        """A sidecar that is refused ends the branch below it."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        sidecar_path = Path(stage["state_root"]) / "sidecars" / "chain-run-pass.json"
        original = sidecar_path.read_bytes()
        broken = json.loads(original.decode("utf-8"))
        broken["metadata_ok"] = False
        sidecar_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        try:
            layout = self.chain_evidence_layout()
            problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("does not certify the metadata" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            below = [path for path in self.evidence_of_run(
                read_paths, layout, "chain-pass-001", "chain-run-pass")
                if "credentials" in path or "receipts" in path]
            self.assertEqual(below, [],
                             "no credential or receipt of the refused run may be read: %s"
                             % below)
            other = self.evidence_of_run(read_paths, layout, "chain-fail-001", "chain-run-fail")
            self.assertTrue(other, "the other run of the chain is still read")
        finally:
            sidecar_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_wrong_credential_declaration_stops_the_reading_of_the_credential(self):
        """A failure artefact that points at another run ends its branch."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        packet = json.loads(Path(packet_path).read_text())
        for case in packet["cases"]:
            for row in case["evidence"]:
                if row["slot_id"] == "L3_EXPECTED_FAILURE":
                    row["expected_failure_artifact"] = str(
                        Path(stage["state_root"]) / "credentials" / "chain-run-pass.json")
        packet_path.write_text(json.dumps(packet, ensure_ascii=False, indent=2, sort_keys=True))
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("the failure artifact path is not the derived location" in problem
                            for problem in problems),
                        "the exact refusal reason must be reported: %s" % problems)
        below = [path for path in self.evidence_of_run(
            read_paths, layout, "chain-fail-001", "chain-run-fail")
            if "credentials" in path or "receipts" in path]
        self.assertEqual(below, [],
                         "no credential or receipt of the refused run may be read: %s" % below)
        other = self.evidence_of_run(read_paths, layout, "chain-pass-001", "chain-run-pass")
        self.assertTrue(other, "the other run of the chain is still read")

    def test_a_broken_packet_binding_stops_the_reading_of_the_evidence(self):
        """A broken global binding of the packet ends the whole check."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        packet = json.loads(Path(packet_path).read_text())
        packet["status"] = "PARTIAL"
        packet_path.write_text(json.dumps(packet, ensure_ascii=False, indent=2, sort_keys=True))
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
        self.assertTrue(problems)
        self.assertTrue(any("packet status is" in problem for problem in problems),
                        "the exact refusal reason must be reported: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for kind in ("piece", "sidecar", "credential", "receipt"):
            self.assertEqual(categories[kind], [],
                             "no %s of the chain may be read: %s" % (kind, categories[kind]))

    def test_the_committed_state_must_agree_with_the_committed_head(self):
        """The committed state and the committed head are one fact."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        state["sequence"] = state["sequence"] + 5
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            layout = self.chain_evidence_layout()
            problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("REJECTED_UNSTABLE_AUTHORITY" in problem
                                and "committed state does not agree" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            categories = self.evidence_categories(read_paths, layout)
            for kind in ("piece", "sidecar", "credential", "receipt"):
                self.assertEqual(categories[kind], [],
                                 "no %s of the chain may be read: %s"
                                 % (kind, categories[kind]))
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored authority is admissible again")

    def test_the_helper_must_be_the_one_exact_helper_of_the_project(self):
        """The helper is bound to one exact path, not to a suffix.

        A file with the same last four path parts, one level deeper in the
        same project, is not the helper of that project.  The helper is
        never started by this test: only its pure validator is called.
        """
        helper = load_tool(HELPER_PATH, "admission_helper_tool_exact_path")
        own_project = str(Path(helper.__file__).resolve().parents[3])
        self.assertTrue(helper.helper_is_in_project(own_project),
                        "the real helper is the helper of its own project")
        self.assertFalse(helper.helper_is_in_project("/tmp/other-project"),
                         "a helper of another project is not this helper")
        with tempfile.TemporaryDirectory(prefix="proc0-helper-copy-") as tmp:
            project = Path(tmp) / "project"
            copy_path = (project / "nested" / "tests" / "process" / "fixtures"
                         / "admission_helper.py")
            copy_path.parent.mkdir(parents=True)
            copy_path.write_bytes(Path(HELPER_PATH).read_bytes())
            copy = load_tool(copy_path, "admission_helper_tool_copy")
            self.assertFalse(copy.helper_is_in_project(str(project)),
                             "a same suffix copy one level deeper is not the helper")
            self.assertTrue(helper.helper_is_in_project(own_project),
                            "the real helper stays the helper of its own project")

    # -- the post021 completeness repair: paths, read windows and authority --

    def legal_authority_files(self, authority):
        """A legal authority of this project: a state and a journal that agree.

        The pair is the one that the checker accepts as a usable history.  It
        is built here so that a refusal can never be blamed on a broken
        authority: the refusal has to be about the moment it appeared.
        """
        state = {
            "format": "narralens.proc0-state@2", "sequence": 1,
            "event_id": "evt-late-authority", "generation": 1,
            "bound_release_sha256": None, "bound_owner_task": None,
            "phase": "IDLE", "admission": "READY", "blocked_reason": None,
            "cancel_requested": False, "pending_audit": False, "pending_event": None,
            "write_lease": None, "slot": None, "history": [],
            "committed_head": {"sequence": 1, "event_id": "evt-late-authority"},
            "late_cancel_requests": [],
        }
        record = {
            "format": "narralens.proc0-event@2", "event_id": "evt-late-authority",
            "sequence": 1, "at": "2026-01-01T00:00:00+00:00", "action": "begin-write",
            "previous_head": {"sequence": 0, "event_id": None}, "detail": {},
        }
        return (json.dumps(state, indent=2, sort_keys=True),
                json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n")

    def test_a_linked_authority_is_refused_without_reading_the_evidence(self):
        """An authority that is a link out of the project is never read.

        The foreign directory holds a sentinel: its content is never read and
        no piece of the chain below the authority is read either.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        authority = self.authority_dir()
        # The positive control of the probe: the authority of this chain is
        # really read at the content seam.  The zero read of the foreign file
        # below is a fact of this chain and not a blind probe.
        control_problems, control_reads = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(control_problems, [])
        self.assertIn(str(authority / "state.json"), control_reads,
                      "the probe sees the content of the authority state")
        outside = self.root / "outside-authority"
        outside.mkdir()
        sentinel = outside / "sentinel.txt"
        sentinel.write_text("sentinel-marker\n")
        moved = self.root / "authority-moved"
        # The ancestor of the authority is the link: the whole area of the
        # authority leaves the project through it.
        authority.parent.rename(moved)
        authority.parent.symlink_to(outside)
        layout = self.chain_evidence_layout()
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the authority escapes the project" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            categories = self.evidence_categories(read_paths, layout)
            for kind in ("piece", "sidecar", "credential", "receipt"):
                self.assertEqual(categories[kind], [],
                                 "no %s of the chain may be read: %s"
                                 % (kind, categories[kind]))
            self.assertFalse(any(str(sentinel) in path for path in read_paths),
                             "the foreign file is never read: %s" % read_paths)
        finally:
            authority.parent.unlink()
            moved.rename(authority.parent)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored authority is admissible again")

    def test_a_dangling_authority_state_is_refused_without_reading_the_evidence(self):
        """A state entry that is a link is never read through."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        authority = self.authority_dir()
        # The positive control of the probe: the state of this chain is really
        # read at the content seam.  The zero read of the linked content
        # below is a fact of this chain and not a blind probe.
        control_problems, control_reads = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(control_problems, [])
        self.assertIn(str(authority / "state.json"), control_reads,
                      "the probe sees the content of the authority state")
        outside = self.root / "outside-state"
        outside.mkdir()
        sentinel = outside / "state.json"
        sentinel.write_text(json.dumps({"format": "narralens.proc0-state@2"}))
        entry = authority / "state.json"
        original = entry.read_bytes()
        entry.unlink()
        entry.symlink_to(sentinel)
        layout = self.chain_evidence_layout()
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the authority state cannot be read" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            categories = self.evidence_categories(read_paths, layout)
            for kind in ("piece", "sidecar", "credential", "receipt"):
                self.assertEqual(categories[kind], [],
                                 "no %s of the chain may be read: %s"
                                 % (kind, categories[kind]))
            self.assertFalse(any(str(sentinel) in path for path in read_paths),
                             "the linked content is never read: %s" % read_paths)
        finally:
            entry.unlink()
            entry.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored authority is admissible again")

    def test_an_authority_that_appears_during_the_check_is_refused(self):
        """An authority that appears between two stable snapshots is refused.

        The authority that appears is a legal one: the refusal is about the
        read window and not about the content of the authority.  The same
        authority, present from the start, is admissible.

        The fault is injected at the real content boundary of the checker:
        the first original piece is acquired after the first snapshot of the
        authority, so the authority appears inside that window.
        """
        final_path, final_sha, packet_path = self.build_bootstrap_observation_fixture()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the bootstrap chain without an authority is admitted")
        authority = self.authority_dir()
        state_text, journal_text = self.legal_authority_files(authority)
        real_read_descriptor_bytes = checker.read_descriptor_bytes
        seen = {"materialised": False}

        def materialise():
            if seen["materialised"]:
                return
            seen["materialised"] = True
            authority.mkdir(parents=True, exist_ok=True)
            (authority / "state.json").write_text(state_text)
            (authority / "journal.jsonl").write_text(journal_text)

        def tracking_read_descriptor_bytes(fd, path=None):
            if str(path).endswith(".claim.json"):
                # The first original piece is acquired after the first snapshot
                # of the authority: the authority appears inside that window.
                materialise()
            return real_read_descriptor_bytes(fd, path)

        try:
            with mock.patch.object(checker, "read_descriptor_bytes",
                                   tracking_read_descriptor_bytes):
                problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(seen["materialised"], "the authority appeared inside the window")
            self.assertTrue(problems)
            self.assertTrue(any("an authority appeared during the check" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            # The positive control: the same legal authority, present from the
            # start, is admissible.  The refusal is about the window.
            self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                             "the same authority is admissible when it never moved")
        finally:
            for name in ("state.json", "journal.jsonl"):
                path = authority / name
                if path.exists():
                    path.unlink()

    def bootstrap_evidence_layout(self):
        """The run evidence of the bootstrap fixture: the pieces and the observation."""
        stage = json.loads((self.root / "OBSERVER_L1.json").read_text())
        state_root = Path(stage["state_root"])
        allocation = stage["capture_allocations"][0]
        piece_suffixes = (".inputs.json", ".cmd.json", ".txt", ".exit",
                          ".result.json", ".claim.json")
        exact = set(str(self.recorder_dir / (allocation["basename"] + suffix))
                    for suffix in piece_suffixes)
        exact.add(str(state_root / "bootstrap" / (allocation["run_id"] + ".json")))
        return exact, set(), piece_suffixes

    def test_a_bootstrap_slot_without_an_authority_is_judged_by_its_approved_chain(self):
        """A bootstrap slot needs no authority: its own chain is the evidence."""
        final_path, final_sha, packet_path = self.build_bootstrap_observation_fixture()
        layout = self.bootstrap_evidence_layout()
        problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the bootstrap chain without an authority is admitted: %s" % problems)
        reads = self.run_evidence_reads(read_paths, layout)
        self.assertTrue(any(path.endswith(".claim.json") for path in reads),
                        "the original pieces of the bootstrap run are read: %s" % reads)
        self.assertTrue(any("/bootstrap/" in path for path in reads),
                        "the bootstrap observation is read: %s" % reads)
        self.assertFalse(any("/credentials/" in path or "/receipts/" in path
                             for path in reads),
                         "a bootstrap run has no credential and no terminal receipt")

    def test_a_runtime_slot_without_an_authority_is_refused_before_its_evidence_is_read(self):
        """A runtime slot needs the committed authority of this project.

        The refusal comes before a single byte of the runtime evidence is
        read.  The same chain with its authority is admitted.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        authority = self.authority_dir()
        layout = self.chain_evidence_layout()
        # The positive control of the probe: the same chain really hands its
        # evidence to the checker at the content seam.  The zero read below is
        # a fact of this chain and not a blind probe.
        control_problems, control_reads = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(control_problems, [])
        control_categories = self.evidence_categories(control_reads, layout)
        for kind in ("piece", "sidecar", "credential", "receipt"):
            self.assertTrue(control_categories[kind],
                            "the probe sees the %s of the chain: %s"
                            % (kind, control_categories[kind]))
        moved = self.root / "authority-moved"
        authority.rename(moved)
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("a runtime slot needs the committed authority" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            categories = self.evidence_categories(read_paths, layout)
            for kind in ("piece", "sidecar", "credential", "receipt"):
                self.assertEqual(categories[kind], [],
                                 "no %s of the runtime chain may be read: %s"
                                 % (kind, categories[kind]))
        finally:
            moved.rename(authority)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain with its authority is admissible again")

    def test_a_publication_that_committed_and_then_failed_is_still_admitted(self):
        """A publication that really committed is usable by the successor.

        The client of that call saw an ordinary error, the authority holds a
        committed publication and the checker admits the chain of it.  The
        chain carries both required slots: the second one is produced by a
        normal run of its own after the injection has ended, so the packet is
        not weakened for this case and the second run is not broken by the
        fault of the first one.
        """
        real_commit = runner.commit_event

        def failing_commit(authority, new_state, action, detail=None, proof=None, terminal_anchor=None, expected_promises=None):
            result = real_commit(authority, new_state, action, detail, proof,
                         terminal_anchor, expected_promises)
            if action == "run-admitted":
                raise RuntimeError("boom")
            return result

        with mock.patch.object(runner, "commit_event", failing_commit):
            stage_path, stage_sha, pass_payload = self.run_chain(
                "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        self.assertFalse(pass_payload["admitted"],
                         "the call that saw the error reports that it did not finish")
        self.assertEqual(pass_payload["admission"], "READY",
                         "the committed fact of the authority is not a persistent block")
        entries = [item for item in pass_payload["commit_observation"]
                   if item.get("phase") == "run-admitted"]
        self.assertEqual(len(entries), 1, "the publication keeps its observation entry")
        self.assertEqual(entries[0]["commit"]["outcome"], "PROVEN")
        self.assertEqual(entries[0]["clearance"], "RELEASED")
        # The injection is over.  The second required slot is a normal run of
        # its own, with its own capture, receipt and terminal event.
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        self.assertTrue(fail_payload["admitted"],
                        "the second run is not broken by the fault of the first one")
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass", "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the chain of a committed publication is admitted: %s" % problems)

    def test_a_case_with_a_broken_head_is_not_read(self):
        """A case whose head is refused does not have its evidence read.

        The head of a case is a structure: when it is refused the evidence of
        that case is not read at all and nothing below it is consumed.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        packet = json.loads(Path(packet_path).read_text())
        for case in packet["cases"]:
            case["implementation"] = "PENDING"
        broken_path = self.root / "PACKET_CHAIN_BROKEN_HEAD.json"
        broken_path.write_text(json.dumps(packet, indent=2, sort_keys=True))
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(final_path, final_sha, broken_path)
        self.assertTrue(problems)
        self.assertTrue(any("incomplete implementation" in problem for problem in problems),
                        "the exact refusal reason must be reported: %s" % problems)
        self.assertEqual(self.evidence_of_run(read_paths, layout,
                                              "chain-pass-001", "chain-run-pass"), [],
                         "no evidence of the refused case may be read")

    def test_a_credential_that_is_not_an_object_ends_the_branch(self):
        """A credential that is not an object is refused before the receipt."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        credential = Path(stage["state_root"]) / "credentials" / "chain-run-pass.json"
        original = credential.read_bytes()
        credential.write_text("[]")
        try:
            state_root = Path(stage["state_root"])
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the run credential is not a JSON object" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            # The branch of this run ends with its own credential: the receipt
            # of this run is never read, while the other run of the chain is
            # still judged on its own evidence.
            self.assertIn(str(credential), read_paths,
                          "the refused credential itself is read: %s" % read_paths)
            self.assertNotIn(str(state_root / "receipts" / "chain-run-pass.json"),
                             read_paths,
                             "the receipt below a refused credential is never read: %s"
                             % read_paths)
            self.assertIn(str(state_root / "receipts" / "chain-run-fail.json"),
                          read_paths,
                          "the receipt of the other run is still read: %s" % read_paths)
        finally:
            credential.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_an_authority_with_a_sequence_that_is_not_an_integer_is_refused(self):
        """A sequence that is not a strict integer is refused, not compared."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        state["sequence"] = str(state["sequence"])
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            # The state matrix refuses the shape of the field before the
            # relation of the state is read: the precise reason is the one of
            # the field that is not an integer.
            self.assertTrue(any("the authority field sequence is not an integer" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored authority is admissible again")

    def test_a_credential_whose_cleanup_differs_from_the_sidecar_is_refused(self):
        """The cleanup of the credential is the cleanup of the sidecar."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        credential = Path(stage["state_root"]) / "credentials" / "chain-run-pass.json"
        original = credential.read_bytes()
        document = json.loads(original.decode("utf-8"))
        document["cleanup"]["source"]["pgid"] = 999
        credential.write_text(json.dumps(document, indent=2, sort_keys=True))
        try:
            state_root = Path(stage["state_root"])
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the credential cleanup source differs from the sidecar"
                                in problem for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            # The branch of this run ends with its own credential: the receipt
            # of this run is never read, while the other run of the chain is
            # still judged on its own evidence.
            self.assertIn(str(credential), read_paths,
                          "the refused credential itself is read: %s" % read_paths)
            self.assertNotIn(str(state_root / "receipts" / "chain-run-pass.json"),
                             read_paths,
                             "the receipt below a broken cleanup is never read: %s"
                             % read_paths)
            self.assertIn(str(state_root / "receipts" / "chain-run-fail.json"),
                          read_paths,
                          "the receipt of the other run is still read: %s" % read_paths)
        finally:
            credential.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")


    def test_a_recorder_behind_a_link_is_refused_by_the_checker(self):
        """A recorder behind a link is not the recorder of this project.

        The file behind the link has the very same bytes, but the parent of
        the link is outside of the project: the checker reads the recorder of
        this project through the directories of the project and never through
        a link that points out of it.

        The refusal comes from the inventory of the recorded source: the
        pinned path of the recorder cannot be read under the constrained
        identity of this project, so the check refuses it and reads no
        evidence at all.  The name of the case is kept because the recorder
        behind a link is still not the recorder of this project; the refusal
        is reported at the layer that really refuses it.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        recorder = self.project / self.recorder_rel
        outside = self.root / "outside-docs"
        target = outside / Path(self.recorder_rel).relative_to("docs")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(recorder.read_bytes())
        docs = self.project / "docs"
        os.rename(str(docs), str(self.root / "docs-moved"))
        docs.symlink_to(outside)
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
        self.assertTrue(problems,
                        "the recorder behind a link is refused: %s" % problems)
        self.assertTrue(any("recorded source cannot be read" in problem
                            and self.recorder_rel in problem
                            for problem in problems),
                        "the refusal names the row of the recorder: %s" % problems)
        self.assertFalse(any("digest mismatch" in problem and self.recorder_rel in problem
                             for problem in problems),
                         "a file that cannot be read is not a mismatch: %s" % problems)
        self.assertNotIn(str(recorder), read_paths,
                         "the recorder of this project is never read: %s" % read_paths)
        self.assertNotIn(str(target), read_paths,
                         "the content behind the link is never read: %s" % read_paths)
        # The refusal is global: no piece, no sidecar, no credential and no
        # receipt of any run of the chain is read below it.  The trusted
        # inputs above the refusal are not evidence and are not counted here.
        for basename, run_id in (("chain-pass-001", "chain-run-pass"),
                                 ("chain-fail-001", "chain-run-fail")):
            self.assertEqual(self.evidence_of_run(read_paths, layout, basename, run_id), [],
                             "the evidence of %s is not read at all: %s"
                             % (run_id, read_paths))
        # The directory is restored: the link is removed first, because a
        # directory is not renamed over a link on every platform, and the
        # link is unlinked without touching the directory it points to.
        os.unlink(str(docs))
        os.rename(str(self.root / "docs-moved"), str(docs))
        problems, read_paths = self.check_with_read_probe(final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the restored chain is admissible again: %s" % problems)
        self.assertIn(str(recorder), read_paths,
                      "the restored recorder is really read: %s" % read_paths)
        # The control of the restore: the legal evidence of every run of the
        # chain is read again.
        for basename, run_id in (("chain-pass-001", "chain-run-pass"),
                                 ("chain-fail-001", "chain-run-fail")):
            self.assertTrue(self.evidence_of_run(read_paths, layout, basename, run_id),
                            "the evidence of %s is read again: %s" % (run_id, read_paths))

    def test_a_pinned_row_that_cannot_be_read_is_refused_as_unreadable(self):
        """A pinned file that exists but cannot be read is refused.

        The existence check of the row passes and the constrained read of the
        very same file fails: the refusal must name that row and say that it
        cannot be read.  It must not be reported as a digest mismatch and it
        must not let the check succeed.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        recorder = self.project / self.recorder_rel
        real_read = checker.read_constrained_bytes

        def failing_read(path, base=None, pin=False):
            if Path(path) == recorder:
                raise OSError(20, "the pinned file cannot be read")
            return real_read(path, base=base, pin=pin)

        with mock.patch.object(checker, "read_constrained_bytes", failing_read):
            problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems,
                        "a pinned file that cannot be read refuses the check: %s" % problems)
        self.assertTrue(any("recorded source cannot be read" in problem
                            and self.recorder_rel in problem
                            for problem in problems),
                        "the refusal names the row that cannot be read: %s" % problems)
        self.assertFalse(any("digest mismatch" in problem and self.recorder_rel in problem
                             for problem in problems),
                         "a file that cannot be read is not a mismatch: %s" % problems)


    def test_a_sidecar_that_does_not_prove_the_identity_is_refused(self):
        """The runtime sidecar must prove the identity of its recorder."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        sidecar = Path(stage["state_root"]) / "sidecars" / "chain-run-pass.json"
        original = sidecar.read_bytes()
        document = json.loads(original.decode("utf-8"))
        document["recorder_epoch"]["identity_verified"] = False
        sidecar.write_text(json.dumps(document, indent=2, sort_keys=True))
        try:
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the recorder epoch is not verified" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
        finally:
            sidecar.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_receipt_that_names_another_sidecar_is_refused(self):
        """The receipt of a run names the sidecar of that very run."""
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        receipt = Path(stage["state_root"]) / "receipts" / "chain-run-pass.json"
        original = receipt.read_bytes()
        document = json.loads(original.decode("utf-8"))
        document["sidecar"] = str(Path(stage["state_root"]) / "sidecars"
                                  / "chain-run-fail.json")
        receipt.write_text(json.dumps(document, indent=2, sort_keys=True))
        try:
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the receipt names another sidecar" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
        finally:
            receipt.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")


    # ------------------------------------------------------------------
    # P030-05: the credential is qualified before its receipt is opened
    # ------------------------------------------------------------------

    def test_a_credential_that_is_bound_to_another_release_never_reads_its_receipt(self):
        """The qualification of a credential is decided before its receipt.

        Only the credential of the success run is bound to another release:
        the receipt of that run is never read, while the receipt of the
        other run of the chain is still read.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        credential = state_root / "credentials" / "chain-run-pass.json"
        original = credential.read_bytes()
        document = json.loads(original.decode("utf-8"))
        document["release_sha256"] = "0" * 64
        credential.write_text(json.dumps(document, indent=2, sort_keys=True))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the credential is not bound to the stage release" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            self.assertIn(str(credential), read_paths,
                          "the refused credential itself is read: %s" % read_paths)
            self.assertNotIn(str(state_root / "receipts" / "chain-run-pass.json"),
                             read_paths,
                             "the receipt below a refused credential is never read: %s"
                             % read_paths)
            self.assertIn(str(state_root / "receipts" / "chain-run-fail.json"),
                          read_paths,
                          "the receipt of the other run is still read: %s" % read_paths)
        finally:
            credential.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P030-04: the derived path of the receipt is really checked
    # ------------------------------------------------------------------

    def test_an_admission_event_that_names_another_receipt_is_refused(self):
        """The admission event names the receipt of that run.

        The chain publishes one admission for the success run and one for
        the other run of the chain.  The event of the success run is the
        target: it names the path of another receipt, the declaration of
        the proof is checked and the chain is refused.  The event of the
        other run keeps its own content.

        The declaration of the proof is checked in the **history** of the
        authority, before the evidence of the run is read: the path of the
        receipt of a proof must be the path of the receipt of that run.
        The later stage that compares the declared path with the receipt
        that was really read is therefore **masked** here and this case
        does not claim to prove it.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        records = [json.loads(line)
                   for line in original.decode("utf-8").splitlines() if line.strip()]
        # The chain publishes one admission for the success run: the target is
        # chosen by the run that the evidence names, and the event of the
        # other run keeps its own content.
        targets = [index for index, record in enumerate(records)
                   if record.get("action") == "run-admitted"
                   and (record.get("detail") or {}).get("run_id") == "chain-run-pass"]
        self.assertEqual(len(targets), 1,
                         "the success run publishes exactly one admission: %s" % records)
        layout = self.chain_evidence_layout()
        target = records[targets[0]]
        others = [record for index, record in enumerate(records) if index != targets[0]]
        others_before = json.dumps(others, sort_keys=True)
        target["detail"] = dict(target.get("detail") or {})
        target["detail"]["receipt"] = str(self.root / "another-receipt.json")
        journal.write_text("".join(json.dumps(record, sort_keys=True) + "\n"
                                   for record in records))
        try:
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("REJECTED_JOURNAL_BROKEN: the receipt of an admission "
                                "event names the receipt of another run" in problem
                                for problem in problems),
                            "the declaration of the receipt is checked: %s" % problems)
            self.assertEqual(json.dumps(others, sort_keys=True), others_before,
                             "the event of the other run is not touched")
            self.assertEqual((target.get("detail") or {}).get("run_id"), "chain-run-pass",
                             "the changed event belongs to the success run")
            # The refusal is proved below the history layer: no piece of
            # evidence of the run is read.
            _problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no evidence of the run is read below the refusal: %s"
                             % read_paths)
        finally:
            journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_runtime_wrapper_without_its_whole_identity_is_refused(self):
        """The wrapper epoch carries the whole identity of the wrapper.

        One field of the wrapper of the sidecar is missing: the sidecar is
        refused and the chain is not admitted.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        sidecar = state_root / "sidecars" / "chain-run-pass.json"
        original = sidecar.read_bytes()
        document = json.loads(original.decode("utf-8"))
        wrapper = dict(document["wrapper_epoch"])
        wrapper.pop("group", None)
        document["wrapper_epoch"] = wrapper
        sidecar.write_text(json.dumps(document, indent=2, sort_keys=True))
        try:
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the wrapper epoch group is not an integer" in problem
                                for problem in problems),
                            "the missing field of the wrapper is named: %s" % problems)
        finally:
            sidecar.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P030-03: a file that cannot be read is a refusal of its own
    # ------------------------------------------------------------------

    def test_a_sidecar_that_declares_no_digest_for_a_file_that_cannot_be_read_is_refused(self):
        """A file that cannot be read is a refusal and not an absent digest.

        The sidecar declares no digest for one pinned source and that file
        cannot be read any more: the sidecar is refused, because the facts
        that follow the run must be the facts of the release.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        sidecar = state_root / "sidecars" / "chain-run-pass.json"
        original = sidecar.read_bytes()
        document = json.loads(original.decode("utf-8"))
        source = dict(document["source_post"][0])
        source["sha256"] = None
        document["source_post"] = [source] + list(document["source_post"][1:])
        sidecar.write_text(json.dumps(document, indent=2, sort_keys=True))
        target = self.project / source["path"]
        real_digest = checker.digest
        reads = {"count": 0}

        def failing_digest(path, base=None, pin=False):
            if Path(path) == target:
                reads["count"] += 1
                if reads["count"] > 1:
                    # The first read is the pin of the release and it
                    # succeeds: the failure happens in the observation that
                    # follows the run.
                    raise OSError(5, "the pinned file cannot be read")
            return real_digest(path, base=base, pin=pin)

        try:
            with mock.patch.object(checker, "digest", failing_digest):
                problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("cannot be read" in problem for problem in problems),
                            "the unreadable file is named: %s" % problems)
            self.assertTrue(any("sidecar source post values differ from the approved release"
                                in problem for problem in problems),
                            "the declared facts are refused: %s" % problems)
            self.assertTrue(any("sidecar source post values are not the current files"
                                in problem for problem in problems),
                            "the observation of the file is refused: %s" % problems)
        finally:
            sidecar.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P030-06: the anchor of the slot is an event of the committed history
    # ------------------------------------------------------------------

    def test_a_slot_anchor_of_another_sequence_is_refused(self):
        """The anchor of the slot is an event of the committed history.

        The terminal anchor of the slot names a sequence that the committed
        journal does not have: the history is unresolved and no evidence of
        the run is read below it.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        layout = self.chain_evidence_layout()
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        anchor = dict((state.get("slot") or {}).get("terminal") or {})
        anchor["sequence"] = anchor.get("sequence", 0) + 41
        state["slot"]["terminal"] = anchor
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("REJECTED_UNSTABLE_AUTHORITY" in problem
                                and "terminal anchor" in problem
                                for problem in problems),
                            "the anchor is refused against the committed history: %s"
                            % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no evidence is read below a broken history: %s" % read_paths)
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")



    def fd_identity(self, fd):
        """The (device, inode) of an open descriptor, or None when it is closed."""
        try:
            observed = os.fstat(fd)
        except (OSError, ValueError):
            return None
        return (observed.st_dev, observed.st_ino)

    # ------------------------------------------------------------------
    # P030-07: the checker has its own constrained read
    # ------------------------------------------------------------------

    def test_a_checker_read_whose_ancestor_cannot_be_closed_is_refused(self):
        """A checker read whose descriptors cannot all be closed is refused.

        The close of one ancestor of the file fails at the real primitive:
        the read raises, the descriptor is attempted exactly once and no
        buffer of it is returned to the caller.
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
                raise OSError(5, "the ancestor could not be closed")
            return real_close(fd)

        with mock.patch.object(checker.os, "close", failing_close):
            with self.assertRaises(OSError) as caught:
                checker.read_constrained_bytes(target)
        self.assertIn("could not be closed", str(caught.exception),
                      "the failure of the close is the reason: %s" % caught.exception)
        self.assertEqual(closes["identities"].count(ancestor_identity), 1,
                         "the unknown descriptor is attempted exactly once: %s"
                         % closes["identities"])
        self.assertEqual(len(closes["identities"]), len(set(closes["identities"])),
                         "no descriptor is closed twice: %s" % closes["identities"])

    def test_a_checker_ancestor_that_cannot_be_inspected_is_closed_exactly_once(self):
        """A descriptor of the checker is registered before it is inspected.

        The inspection of one ancestor fails at the real primitive: the
        descriptor that was opened for it is closed exactly once and the
        read raises.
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

        with mock.patch.object(checker.os, "fstat", failing_fstat), \
                mock.patch.object(checker.os, "close", counting_close):
            with self.assertRaises(OSError) as caught:
                checker.read_constrained_bytes(target)
        self.assertIn("could not be inspected", str(caught.exception),
                      "the failure of the inspection is the reason: %s" % caught.exception)
        self.assertIn(ancestor_identity, closes["identities"],
                      "the descriptor of the ancestor is closed: %s" % closes["identities"])
        self.assertEqual(len(closes["identities"]), len(set(closes["identities"])),
                         "every descriptor is closed exactly once: %s" % closes["identities"])

    # ------------------------------------------------------------------
    # P030-04/05: the sidecar path and the capture digests are decided
    # before the receipt of the run is opened
    # ------------------------------------------------------------------

    def test_a_credential_that_names_another_sidecar_never_reads_its_receipt(self):
        """The sidecar that the credential names is decided before the receipt.

        Only the credential of the success run names another sidecar: the
        receipt of that run is never read, while the receipt of the other run
        of the chain is still read.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        credential = state_root / "credentials" / "chain-run-pass.json"
        original = credential.read_bytes()
        document = json.loads(original.decode("utf-8"))
        document["sidecar"] = str(state_root / "sidecars" / "chain-run-fail.json")
        credential.write_text(json.dumps(document, indent=2, sort_keys=True))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the credential does not reference the verified sidecar"
                                in problem for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            self.assertNotIn(str(state_root / "receipts" / "chain-run-pass.json"),
                             read_paths,
                             "the receipt below a refused credential is never read: %s"
                             % read_paths)
            self.assertIn(str(state_root / "receipts" / "chain-run-fail.json"),
                          read_paths,
                          "the receipt of the other run is still read: %s" % read_paths)
        finally:
            credential.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_credential_with_the_digests_of_another_capture_never_reads_its_receipt(self):
        """The digests of the capture that the credential carries are decided
        before the receipt of the run is opened.

        Only the credential of the success run carries the digests of
        another capture: the receipt of that run is never read, while the
        receipt of the other run of the chain is still read.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        credential = state_root / "credentials" / "chain-run-pass.json"
        original = credential.read_bytes()
        document = json.loads(original.decode("utf-8"))
        digests = dict(document["capture_digests"])
        digests[".txt"] = "0" * 64
        document["capture_digests"] = digests
        credential.write_text(json.dumps(document, indent=2, sort_keys=True))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems)
            self.assertTrue(any("the credential digests differ from the original pieces"
                                in problem for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            self.assertNotIn(str(state_root / "receipts" / "chain-run-pass.json"),
                             read_paths,
                             "the receipt below a refused credential is never read: %s"
                             % read_paths)
            self.assertIn(str(state_root / "receipts" / "chain-run-fail.json"),
                          read_paths,
                          "the receipt of the other run is still read: %s" % read_paths)
        finally:
            credential.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_wrapper_without_a_list_of_missing_fields_is_refused(self):
        """The wrapper epoch names what it could not observe as a list.

        The field of the missing fields is absent, empty as an object or
        null: the sidecar is refused in every one of those shapes.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        sidecar = state_root / "sidecars" / "chain-run-pass.json"
        original = sidecar.read_bytes()
        document = json.loads(original.decode("utf-8"))
        for shape in ("ABSENT", None, {}):
            with self.subTest(shape=shape):
                wrapper = dict(document["wrapper_epoch"])
                if shape == "ABSENT":
                    wrapper.pop("missing", None)
                else:
                    wrapper["missing"] = shape
                document["wrapper_epoch"] = wrapper
                sidecar.write_text(json.dumps(document, indent=2, sort_keys=True))
                problems = checker.check(final_path, final_sha, packet_path)
                self.assertTrue(problems)
                self.assertTrue(any("the wrapper epoch does not name its missing fields"
                                    " as a list" in problem for problem in problems),
                                "the shape of the missing fields is refused: %s" % problems)
        sidecar.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P030-01: the checker refuses a chain whose authority is locked
    # ------------------------------------------------------------------

    def test_the_checker_refuses_a_runtime_chain_while_a_successor_holds_the_lock(self):
        """A successor that holds the lock closes the chain for the checker.

        The lock of the authority is really held while the chain is checked:
        the checker refuses the runtime evidence of that authority and the
        state on the disk is not touched.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        state_path = self.authority_dir() / "state.json"
        before = state_path.read_bytes()
        with runner.AuthorityLock(self.authority_dir(), role="successor"):
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems,
                            "a chain whose authority is locked is refused: %s" % problems)
            self.assertTrue(any("a lock is in place" in problem for problem in problems),
                            "the lock is named as the reason: %s" % problems)
        self.assertEqual(state_path.read_bytes(), before,
                         "the state of the authority is not touched")
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the released chain is admissible again")

    # ------------------------------------------------------------------
    # P030-03: an unreadable file is a refusal and not an absent digest
    # ------------------------------------------------------------------

    def test_a_source_and_a_protected_input_that_both_declare_no_digest_are_refused(self):
        """Two absent digests do not cancel each other out.

        The sidecar of the success run declares no digest for one pinned
        source and for one protected input.  The initial pin of the release
        and of the protected inputs succeeds and the sidecar is really read;
        the two files then fail in the narrow window of the observation that
        follows the reading of that sidecar, where the real content is read.
        Both refusals are reported and neither of them cancels the other one
        out.  The window belongs to the refused run alone: the observation of
        the other run is not disturbed and its receipt is really read in the
        same check, while the receipt of the refused run is never read.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [])
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        sidecar = state_root / "sidecars" / "chain-run-pass.json"
        original = sidecar.read_bytes()
        document = json.loads(original.decode("utf-8"))
        source = dict(document["source_post"][0])
        source["sha256"] = None
        document["source_post"] = [source] + list(document["source_post"][1:])
        protected = dict(document["protected_post"][0])
        protected["sha256"] = None
        document["protected_post"] = [protected] + list(document["protected_post"][1:])
        sidecar.write_text(json.dumps(document, indent=2, sort_keys=True))
        source_target = self.project / source["path"]
        protected_target = self.project / protected["path"]
        target_run = "chain-run-pass"
        target_sidecar = str(state_root / "sidecars" / (target_run + ".json"))
        real_check_sidecar = checker.check_sidecar
        real_observed_rows = checker.observed_rows
        real_read = checker.read_descriptor_bytes
        context = {"run_id": None, "sidecar": None}
        window = {"open": False}
        reads = {"paths": [], "hits": []}

        def staged_check_sidecar(root, evidence, stage, stage_sha, capture_result, problems):
            # The real sidecar check is made.  The context of the run comes
            # from the evidence that names it and from the derived path of
            # its own sidecar, and it is restored when the check returns.
            previous_run = context["run_id"]
            previous_sidecar = context["sidecar"]
            context["run_id"] = (evidence or {}).get("run_id")
            context["sidecar"] = str(checker.derive_sidecar_path(stage, context["run_id"]))
            try:
                return real_check_sidecar(root, evidence, stage, stage_sha,
                                          capture_result, problems)
            finally:
                context["run_id"] = previous_run
                context["sidecar"] = previous_sidecar

        def staged_observed_rows(root, rows, label, problems):
            # The window is open only for the observation that follows the
            # reading of the sidecar of the refused run: the observation of
            # the other run and the initial inventory are not in it.
            window["open"] = (context["run_id"] == target_run
                               and context["sidecar"] == target_sidecar)
            try:
                return real_observed_rows(root, rows, label, problems)
            finally:
                window["open"] = False

        def failing_read(fd, path=None):
            reads["paths"].append((None if path is None else str(path), window["open"]))
            if window["open"] and path is not None \
                    and Path(path) in (source_target, protected_target):
                reads["hits"].append((context["run_id"], str(path)))
                raise OSError(5, "the pinned file cannot be read")
            return real_read(fd, path)

        try:
            with mock.patch.object(checker, "check_sidecar", staged_check_sidecar), \
                    mock.patch.object(checker, "observed_rows", staged_observed_rows), \
                    mock.patch.object(checker, "read_descriptor_bytes", failing_read):
                problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems)
            # The sidecar of the refused run was really read, so the refusal
            # belongs to the observation that follows the run.
            self.assertIn(target_sidecar, [path for path, _ in reads["paths"]],
                          "the sidecar of the refused run was really read: %s"
                          % reads["paths"])
            # The initial pin of the release and of the protected inputs
            # succeeded: those reads happened before the window was open.
            for target in (source_target, protected_target):
                outside = [path for path, inside in reads["paths"]
                           if path == str(target) and not inside]
                self.assertTrue(outside,
                                "the initial pin really read %s: %s" % (target, reads["paths"]))
            # Each target is hit exactly once, in the window of the refused
            # run, and no other run is disturbed.
            self.assertEqual(len(reads["hits"]), 2,
                             "both targets were hit once in the window of the refused run: %s"
                             % reads["hits"])
            self.assertEqual(sorted(path for _, path in reads["hits"]),
                             sorted([str(source_target), str(protected_target)]),
                             "each target is hit exactly once: %s" % reads["hits"])
            self.assertEqual(set(run for run, _ in reads["hits"]), {target_run},
                             "only the refused run is disturbed: %s" % reads["hits"])
            # The two diagnoses are independent of each other: the declared
            # facts do not match the approved pins and the files could not be
            # read.
            self.assertTrue(any("sidecar source post values differ from the approved release"
                                in problem for problem in problems),
                            "the declared source facts are refused: %s" % problems)
            self.assertTrue(any("sidecar protected post values differ from the approved release"
                                in problem for problem in problems),
                            "the declared protected facts are refused: %s" % problems)
            unreadable = [problem for problem in problems if "cannot be read" in problem]
            self.assertGreaterEqual(len(unreadable), 2,
                                    "both files are reported as unreadable: %s" % problems)
            # Only the receipt of the refused run is not read: the receipt of
            # the other run of the chain is really read in the same check.
            receipts = [path for path, _ in reads["paths"]
                        if path is not None and "/receipts/" in path]
            self.assertNotIn(str(state_root / "receipts" / (target_run + ".json")),
                             receipts,
                             "the receipt of the refused run is never read: %s" % receipts)
            self.assertIn(str(state_root / "receipts" / "chain-run-fail.json"),
                          receipts,
                          "the receipt of the other run is really read: %s" % receipts)
        finally:
            sidecar.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")



    # ------------------------------------------------------------------
    # P033-05: the checker applies the state contract of the runner
    # ------------------------------------------------------------------

    def test_a_writing_phase_without_a_lease_is_refused_before_any_evidence_is_read(self):
        """A writing authority without a lease is refused by the checker.

        The phase of the authority is WRITING and it carries no lease: the
        runner refuses such a state and so does the checker, before a single
        piece of business evidence is read.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        state["phase"] = "WRITING"
        state["admission"] = "BLOCKED"
        state["blocked_reason"] = "WRITE_LEASE_TAKEN"
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "the writing phase without a lease is refused")
            self.assertTrue(any("the writing phase needs a complete write lease" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no business evidence is read below the refusal: %s" % read_paths)
            # A writing authority that carries a complete lease is not refused
            # by that rule.
            state["write_lease"] = {
                "owner_task": "chain-owner",
                "nonce": "0123456789abcdef",
                "generation": state.get("generation"),
                "release_sha256": state.get("bound_release_sha256"),
                "release_id": "CHAIN_L3",
                "started_at": "2026-01-01T00:00:00+00:00",
            }
            state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertFalse(any("the writing phase needs a complete write lease" in problem
                                 for problem in problems),
                             "a writing phase with a complete lease is not refused: %s"
                             % problems)
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_state_without_the_pending_audit_field_is_refused(self):
        """A state that does not carry the pending audit is refused.

        The field is missing: it is never read as a missing field that means
        "no audit", and no business evidence is read below the refusal.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        state.pop("pending_audit", None)
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "a state without the pending audit is refused")
            self.assertTrue(any("the authority state lacks pending_audit" in problem
                                for problem in problems),
                            "the missing field is named: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no business evidence is read below the refusal: %s" % read_paths)
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_journal_record_without_a_detail_is_refused(self):
        """A journal record without a detail is a broken record.

        The detail of a record that is not the terminal one is removed: the
        strict history is broken and no business evidence is read below it.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        records = [json.loads(line)
                   for line in original.decode("utf-8").splitlines() if line.strip()]
        changed = 0
        for record in records:
            if record.get("action") == "run-starting":
                record.pop("detail", None)
                changed += 1
        self.assertGreater(changed, 0, "the chain has a starting event")
        journal.write_text("".join(json.dumps(record, sort_keys=True) + "\n"
                                   for record in records))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "a broken record is refused")
            self.assertTrue(any("the detail of a journal record is not an object" in problem
                                for problem in problems),
                            "the broken record is named: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no business evidence is read below the refusal: %s" % read_paths)
        finally:
            journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_terminal_anchor_that_names_another_event_of_the_same_run_is_refused(self):
        """The anchor of a published slot may not name another event of its run.

        The premise is a chain that really published itself: the slot of the
        authority is published, so the rule of the published slot is the rule
        that refuses its anchor.  The anchor of the slot points at the
        starting event of the same run: that event is not a run terminal and
        the history is refused before any business evidence is read.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line)
                   for line in journal.read_text().splitlines() if line.strip()]
        starting = [record for record in records
                    if record.get("action") == "run-starting"
                    and (record.get("detail") or {}).get("run_id")
                    == (state.get("slot") or {}).get("run_id")]
        self.assertEqual(len(starting), 1, "the chain has one starting event of the run")
        self.assertEqual((state.get("slot") or {}).get("publication"), "COMMITTED",
                         "the slot of the chain is published: %s" % state)
        state["slot"]["terminal"] = {"event_id": starting[0]["event_id"],
                                     "sequence": starting[0]["sequence"]}
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "the anchor of another event is refused")
            self.assertTrue(any("the published slot is bound to an event that is not a run terminal"
                                in problem for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no business evidence is read below the refusal: %s" % read_paths)
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P033-03: the integer facts are strict integers
    # ------------------------------------------------------------------

    def test_a_terminal_event_with_a_boolean_inner_exit_is_refused(self):
        """A boolean is not the integer zero.

        The inner exit of the terminal event is the boolean false: the type
        of the fact is refused where it is found and no business evidence is
        read below the refusal.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        records = [json.loads(line)
                   for line in original.decode("utf-8").splitlines() if line.strip()]
        changed = 0
        for record in records:
            if record.get("action") == "run-terminal":
                record["detail"] = dict(record["detail"])
                record["detail"]["inner_exit"] = False
                changed += 1
        self.assertGreater(changed, 0, "the chain has a terminal event")
        journal.write_text("".join(json.dumps(record, sort_keys=True) + "\n"
                                   for record in records))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "a boolean exit is refused")
            self.assertTrue(any("the inner_exit of a terminal event is not an integer"
                                in problem for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no business evidence is read below the refusal: %s" % read_paths)
        finally:
            journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_receipt_with_a_boolean_inner_exit_is_refused(self):
        """The receipt of a run that declares a boolean exit is refused.

        The inner exit of the receipt of the success run is the boolean
        false: the type of the fact is refused before it is compared with
        the sidecar and with the capture.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        receipt = state_root / "receipts" / "chain-run-pass.json"
        original = receipt.read_bytes()
        document = json.loads(original.decode("utf-8"))
        document["inner_exit"] = False
        receipt.write_text(json.dumps(document, indent=2, sort_keys=True))
        try:
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems, "a boolean exit is refused")
            self.assertTrue(any("the inner_exit is not an integer" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
        finally:
            receipt.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P033-04: the qualification of a specified failure comes first
    # ------------------------------------------------------------------

    def test_a_credential_that_does_not_report_the_assertion_never_reads_the_receipt(self):
        """A credential that did not reach the assertion ends the branch of its run.

        Only the assertion_reached of the credential of the specified failure
        is false: the receipt of that run is never read, while the receipt of
        the independent success run still is.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        credential = state_root / "credentials" / "chain-run-fail.json"
        original = credential.read_bytes()
        document = json.loads(original.decode("utf-8"))
        document["assertion_reached"] = False
        credential.write_text(json.dumps(document, indent=2, sort_keys=True))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "the credential is refused")
            self.assertTrue(any("the credential does not report the assertion as reached"
                                in problem for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            self.assertNotIn(str(state_root / "receipts" / "chain-run-fail.json"),
                             read_paths,
                             "the receipt of the refused run is never read: %s" % read_paths)
            self.assertIn(str(state_root / "receipts" / "chain-run-pass.json"),
                          read_paths,
                          "the receipt of the independent run is really read: %s" % read_paths)
        finally:
            credential.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P033-06: the production chain keeps the errno of the failure
    # ------------------------------------------------------------------

    def test_the_sidecar_read_that_cannot_close_its_ancestor_keeps_the_errno(self):
        """The failure of the cleanup of a read reaches the problem of the sidecar.

        The close of the ancestor of the sidecar fails at the real
        primitive: the problem of the sidecar names the phase, the type and
        the errno of the cleanup, and no evidence of the run is read below it.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        sidecars = state_root / "sidecars"
        target_run = "chain-run-pass"
        other_run = "chain-run-fail"
        target_sidecar = sidecars / (target_run + ".json")
        target_credential = state_root / "credentials" / (target_run + ".json")
        target_receipt = state_root / "receipts" / (target_run + ".json")
        other_receipt = state_root / "receipts" / (other_run + ".json")
        # The control of the probe: in the chain that is admitted the target
        # content is really read and the receipt of the independent run is
        # really read.  The zero read below is proved against these two, and
        # not against an empty record.
        problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                          packet_path)
        self.assertEqual(problems, [], "the complete chain is admissible")
        self.assertIn(str(target_sidecar), read_paths,
                      "the target content is really read in the admitted chain: %s"
                      % read_paths)
        self.assertIn(str(other_receipt), read_paths,
                      "the receipt of the independent run is really read: %s" % read_paths)
        observed = os.stat(str(sidecars))
        ancestor_identity = (observed.st_dev, observed.st_ino)
        real_close = checker.os.close
        real_check_sidecar = checker.check_sidecar
        armed = {"value": False}
        hits = {"n": 0}

        def failing_close(fd, *args, **kwargs):
            if armed["value"]:
                identity = self.fd_identity(fd)
                if identity == ancestor_identity:
                    hits["n"] += 1
                    raise OSError(5, "the ancestor could not be closed")
            return real_close(fd, *args, **kwargs)

        def armed_check_sidecar(root, evidence, stage, stage_sha, capture_result, problems):
            # The fault is bound to the target run: the sidecar of the
            # independent run is read outside the window and is never
            # touched by it.  The real function is always the one that runs
            # and it is always forwarded with its own arguments.
            if evidence.get("run_id") != target_run:
                return real_check_sidecar(root, evidence, stage, stage_sha, capture_result,
                                          problems)
            armed["value"] = True
            try:
                return real_check_sidecar(root, evidence, stage, stage_sha, capture_result,
                                          problems)
            finally:
                armed["value"] = False

        with mock.patch.object(checker.os, "close", failing_close), \
                mock.patch.object(checker, "check_sidecar", armed_check_sidecar):
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
        self.assertTrue(problems, "the sidecar that cannot be closed is refused")
        self.assertEqual(hits["n"], 1,
                         "the ancestor of the target sidecar is closed once: %s" % hits)
        self.assertTrue(any("cleanup close OSError errno 5" in problem for problem in problems),
                        "the phase, the type and the errno of the cleanup are named: %s"
                        % problems)
        # The capture of the target and its sidecar are above the failure and
        # they may already have been read.  The untrusted sidecar does not
        # carry the run further: the credential and the receipt of the
        # target are never read.
        self.assertNotIn(str(target_credential), read_paths,
                         "the credential below the refused sidecar is never read: %s"
                         % read_paths)
        self.assertNotIn(str(target_receipt), read_paths,
                         "the receipt below the refused sidecar is never read: %s"
                         % read_paths)
        # The independent run is judged on its own evidence: its receipt is
        # still read in the same check.
        self.assertIn(str(other_receipt), read_paths,
                      "the receipt of the independent run is still read: %s" % read_paths)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P038-04: the state matrix of the authority
    # ------------------------------------------------------------------

    def test_a_slot_of_an_unknown_phase_is_refused_before_any_evidence(self):
        """A slot of a phase that the contract does not know is refused.

        The premise is the chain of two real runs and only the phase of the
        slot of the authority changes: the anchor of the terminal, the
        receipt and the rest of the state stay.  The state matrix refuses
        it before any business evidence is read and the refusal names the
        relation that is broken.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        state["slot"]["phase"] = "IDLE"
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "the slot of an unknown phase is refused")
            self.assertTrue(any("the slot has an unknown phase" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no business evidence is read below the refusal: %s" % read_paths)
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_state_of_another_phase_or_head_is_refused_before_any_evidence(self):
        """A phase or a head of another type is refused and never compared.

        The premise is the chain of two real runs and only one field of the
        state changes: the phase of the authority takes a value that the
        contract does not know, the admission takes one that it does not
        know, and the sequence of the committed head takes every illegal
        type of the contract.  The refusal is the one of the matrix, it is a
        refusal and never an exception of a comparison, and no business
        evidence is read below it.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        broken = []
        state = json.loads(original.decode("utf-8"))
        state["phase"] = "NOT-A-PHASE"
        broken.append(("the phase of the authority", state,
                       "the authority phase is not a known phase"))
        state = json.loads(original.decode("utf-8"))
        state["admission"] = "MAYBE"
        broken.append(("the admission of the authority", state,
                       "the authority admission is not a known admission"))
        for value in (None, True, 1.5, "1", [1], {"sequence": 1}):
            state = json.loads(original.decode("utf-8"))
            state["committed_head"]["sequence"] = value
            broken.append(("the sequence of the head %r" % (value,), state,
                           "the committed head sequence is not a non-negative integer"))
        try:
            for label, state, reason in broken:
                with self.subTest(field=label):
                    state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
                    problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                                      packet_path)
                    self.assertTrue(problems, "%s: the state is refused" % label)
                    self.assertTrue(any(reason in problem for problem in problems),
                                    "%s: the exact refusal reason must be reported: %s"
                                    % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no business evidence is read below the refusal: %s"
                                     % (label, read_paths))
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P038-02: the outer wait and the sequence of the receipt
    # ------------------------------------------------------------------

    def rebind_the_publication_of(self, run_id, receipt):
        """Bind the publication of a run to the bytes of its receipt.

        The digest that the publication names is the digest of the receipt
        that is really on the disk: the refusal that follows is the one of
        the fact that was changed and not a digest that fails first.
        """
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        changed = 0
        for record in records:
            if record.get("action") == "run-admitted" \
                    and (record.get("detail") or {}).get("run_id") == run_id:
                record["detail"] = dict(record["detail"])
                record["detail"]["receipt_sha256"] = sha256_of(receipt)
                changed += 1
        self.assertEqual(changed, 1,
                         "the publication of %s is bound to the new bytes" % run_id)
        journal.write_text("".join(json.dumps(record, ensure_ascii=False, sort_keys=True)
                                   + "\n" for record in records))

    def test_a_receipt_with_a_boolean_outer_wait_is_refused(self):
        """The outer wait of the receipt is a strict integer.

        The premise is the chain of two real runs.  The outer wait of the
        receipt of the success run is the boolean false and the publication
        of that run is re-bound to the bytes that were really written, so
        that the refusal is the type of the fact and not a digest that fails
        first.  The receipt of the independent run is still read.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        receipt = state_root / "receipts" / "chain-run-pass.json"
        original = receipt.read_bytes()
        journal = self.authority_dir() / "journal.jsonl"
        original_journal = journal.read_bytes()
        document = json.loads(original.decode("utf-8"))
        document["recorder_wait_returncode"] = False
        receipt.write_text(json.dumps(document, indent=2, sort_keys=True))
        self.rebind_the_publication_of("chain-run-pass", receipt)
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "a boolean outer wait is refused")
            self.assertTrue(any("the recorder_wait_returncode is not an integer" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            self.assertFalse(any("does not bind the receipt digest" in problem
                                 for problem in problems),
                             "the refusal is not a digest that fails first: %s" % problems)
            self.assertIn(str(state_root / "receipts" / "chain-run-fail.json"), read_paths,
                          "the receipt of the independent run is still read: %s" % read_paths)
        finally:
            receipt.write_bytes(original)
            journal.write_bytes(original_journal)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_receipt_with_a_sequence_of_another_type_is_refused(self):
        """The sequence of the receipt is a strict integer before it is compared.

        The premise is the chain of two real runs.  The sequence of the
        receipt of the success run is the string "3" and the publication of
        that run is re-bound to the bytes that were really written: the
        branch of that run ends with the type of the fact and the checker
        never compares a sequence with a string.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        receipt = state_root / "receipts" / "chain-run-pass.json"
        original = receipt.read_bytes()
        journal = self.authority_dir() / "journal.jsonl"
        original_journal = journal.read_bytes()
        document = json.loads(original.decode("utf-8"))
        document["sequence"] = "3"
        receipt.write_text(json.dumps(document, indent=2, sort_keys=True))
        self.rebind_the_publication_of("chain-run-pass", receipt)
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "a sequence of another type is refused")
            self.assertTrue(any("the sequence is not an integer" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            # The bytes of the receipt are read: that read is the premise of
            # knowing that its sequence is a string, and the refusal is the
            # type of the fact and not a read that was skipped.
            self.assertIn(str(state_root / "receipts" / "chain-run-pass.json"), read_paths,
                          "the receipt of the refused run is read: %s" % read_paths)
            self.assertIn(str(state_root / "receipts" / "chain-run-fail.json"), read_paths,
                          "the receipt of the independent run is still read: %s" % read_paths)
        finally:
            receipt.write_bytes(original)
            journal.write_bytes(original_journal)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P038-03: a terminal that never qualified is a legal history
    # ------------------------------------------------------------------

    def build_unobserved_exit_chain(self, middle="unobserved_exit"):
        """A real chain with a run that never carried a usable exit.

        The chain is a successful run that was published, a middle run that
        never qualified and, after an explicit rebind, another successful run
        that was published.  The middle run is not part of the packet: only
        its history is there.  With `middle` set to "unobserved_exit" the
        exit file of that run cannot be read and its terminal carries an
        unknown exit; with "no_child" the child was never started and its
        terminal carries the detail of that other shape.

        The middle run of the "no_child" shape is refused by the runner with
        an `AdmissionError` and it has no payload at all: that refusal is
        caught here as the fact it is, it is proved by its reason and by its
        errno, and the facts of that run are then read from the disk.
        """
        stage_path, stage_sha, release = self.make_stage_release()

        def run_with(release_file, release_digest, command_id, run_id, log_text):
            self.fake.inner_exit = 0
            self.fake.log_text = log_text
            args = argparse.Namespace(
                release=str(release_file), expected_release_sha256=release_digest,
                owner_task=self.owner_task, command_id=command_id, run_id=run_id)
            return runner.command_run(args)

        self.fake.exit_text = None
        first = run_with(stage_path, stage_sha, "helper0", "chain-run-pass",
                         "ADMISSION_HELPER_PASS\n")
        # The mode of the chain and the payload of the middle run are two
        # different facts: the mode says which shape the middle run has and
        # the payload is what that run really returned.  A run that never
        # had a child is refused by the runner and it has no payload at all.
        middle_payload = None
        if middle == "no_child":
            # The child of that run was never started: its terminal carries
            # the detail of that other shape and it is never published.
            with mock.patch.object(runner.subprocess, "Popen",
                                   side_effect=OSError(13, "the recorder could not start")):
                # The refusal is the fact of that run and only that class of
                # refusal is accepted here: any other failure escapes.
                with self.assertRaises(runner.AdmissionError) as raised:
                    run_with(stage_path, stage_sha, "helper1", "chain-run-fail",
                             "TOOL_HELPER_EXPECTED_FAILURE\n")
            refusal = raised.exception
            self.assertIs(type(refusal), runner.AdmissionError,
                          "the run that never had a child is refused: %s" % refusal)
            self.assertEqual(refusal.reason, "POPEN_FAILED_NO_CHILD",
                             "the refusal names the reason of that run: %s" % refusal)
            self.assertEqual((refusal.detail or {}).get("errno"), 13,
                             "the errno of the start that failed is kept: %s" % refusal)
            # The refusal is a fact of the authority: the run never had a
            # child, it never published anything and it has no receipt.
            state = json.loads((self.authority_dir() / "state.json").read_text())
            slot = state.get("slot") or {}
            self.assertEqual(slot.get("resource_status"), "NO_CHILD",
                             "the run never had a child: %s" % slot)
            self.assertEqual(slot.get("publication"), "NONE",
                             "the run that never had a child is never published: %s"
                             % slot)
            self.assertNotEqual(state.get("admission"), "READY",
                                "the authority is not executable: %s" % state)
            self.assertFalse(
                (Path(release["state_root"]) / runner.RECEIPTS_DIRNAME
                 / "chain-run-fail.json").exists(),
                "the run that never had a child has no receipt")
            records = [json.loads(line) for line in
                       (self.authority_dir() / "journal.jsonl").read_text().splitlines()
                       if line.strip()]
            no_child = [record for record in records
                        if record.get("action") == "run-no-child"]
            self.assertEqual(len(no_child), 1,
                             "the authority holds the terminal of the run that never "
                             "started: %s" % records)
        else:
            self.fake.exit_text = "not-a-number\n"
            middle_payload = run_with(stage_path, stage_sha, "helper1", "chain-run-fail",
                                      "TOOL_HELPER_EXPECTED_FAILURE\n")
            self.fake.exit_text = None
            self.assertNotEqual(middle_payload.get("admission"), "READY",
                                "the middle run never qualified: %s" % middle_payload)
            self.assertIsNone(middle_payload.get("receipt_path"),
                              "the middle run has no receipt: %s" % middle_payload)
        rebound = dict(release)
        rebound["release_id"] = "CHAIN_L3_REBOUND"
        rebound["generation"] = 2
        rebound["capture_allocations"] = list(release["capture_allocations"]) + [
            {"basename": "chain-pass2-001", "command_id": "helper0",
             "run_id": "chain-run-pass2", "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
             "recorder_directory": str(self.recorder_dir)},
        ]
        rebound_path = self.root / "L3_CHAIN_REBOUND.json"
        rebound_path.write_text(json.dumps(rebound, indent=2, sort_keys=True))
        rebound_sha = sha256_of(rebound_path)
        rebind_args = argparse.Namespace(
            release=str(rebound_path), expected_release_sha256=rebound_sha,
            owner_task=self.owner_task)
        runner.command_rebind(rebind_args)
        last = run_with(rebound_path, rebound_sha, "helper0", "chain-run-pass2",
                        "ADMISSION_HELPER_PASS\n")
        self.assertEqual(last.get("admission"), "READY",
                         "the run after the rebind is published: %s" % last)
        final = {
            "format": "narralens.proc0-release@3", "release_id": "CHAIN_FINAL",
            "phase": "FINAL_METADATA", "owner_task": self.owner_task, "generation": 3,
            "project_root": str(self.project),
            "state_root": str(self.project / "var" / "process-admission" / "ticket-final"),
            "contract": self.contract,
            "recorder": {"path": self.recorder_rel,
                         "sha256": sha256_of(self.project / self.recorder_rel)},
            "recorded_source": self.recorded_source,
            "protected_inputs": self.protected_inputs,
            "commands": {},
            "required_cases": ["PROC0-13"],
            "case_bindings": {"PROC0-13": {"required_evidence": [
                {"slot_id": "L3_FIRST", "approved_stage_release": "L3",
                 "command_id": "helper0", "capture_basename": "chain-pass-001",
                 "run_id": "chain-run-pass", "level": "TOOL_RUNTIME",
                 "expected_inner_exit": 0, "expected_failure_requirement": None},
                {"slot_id": "L3_LAST", "approved_stage_release": "L3B",
                 "command_id": "helper0", "capture_basename": "chain-pass2-001",
                 "run_id": "chain-run-pass2", "level": "TOOL_RUNTIME",
                 "expected_inner_exit": 0, "expected_failure_requirement": None},
            ], "alternatives": []}},
            "capture_allocations": [],
            "approved_stage_releases": {
                "L3": {"path": str(stage_path), "sha256": stage_sha, "phase": "TOOL_RUNTIME",
                       "recorded_source": self.recorded_source,
                       "protected_inputs": self.protected_inputs},
                "L3B": {"path": str(rebound_path), "sha256": rebound_sha,
                        "phase": "TOOL_RUNTIME",
                        "recorded_source": self.recorded_source,
                        "protected_inputs": self.protected_inputs},
            },
        }
        final_path = self.root / "FINAL_CHAIN.json"
        final_path.write_text(json.dumps(final, ensure_ascii=False, indent=2, sort_keys=True))
        evidence = []
        for payload, slot_id, alias, basename, run_id in (
                (first, "L3_FIRST", "L3", "chain-pass-001", "chain-run-pass"),
                (last, "L3_LAST", "L3B", "chain-pass2-001", "chain-run-pass2")):
            evidence.append({
                "slot_id": slot_id, "approved_stage_release": alias, "command_id": "helper0",
                "capture_basename": basename, "run_id": run_id, "level": "TOOL_RUNTIME",
                "expected_inner_exit": 0, "expected_failure_requirement": None,
                "stage_release": {
                    "path": str(stage_path if alias == "L3" else rebound_path),
                    "sha256": stage_sha if alias == "L3" else rebound_sha,
                    "phase": "TOOL_RUNTIME",
                    "recorded_source": self.recorded_source,
                    "protected_inputs": self.protected_inputs},
                "command_capture": str(self.recorder_dir / basename),
                "sidecar": payload["sidecar_path"],
                "expected_failure_artifact": None,
            })
        packet = {
            "format": "narralens.delivery-packet@2", "status": "READY_FOR_REVIEW",
            "release": {"path": str(final_path), "sha256": sha256_of(final_path)},
            "contract": self.contract, "source": self.recorded_source,
            "required_cases": ["PROC0-13"],
            "cases": [{"id": "PROC0-13", "implementation": "COMPLETE",
                       "production_entry": "tools/run-delivery.py::run",
                       "test_name": "chain direct test, not executed",
                       "evidence": evidence}],
        }
        packet_path = self.root / "PACKET_CHAIN.json"
        packet_path.write_text(json.dumps(packet, ensure_ascii=False, indent=2, sort_keys=True))
        return final_path, sha256_of(final_path), packet_path

    def test_a_terminal_that_never_qualified_does_not_break_the_history(self):
        """A terminal whose exit was never observed does not break the history.

        The premise is a real chain of three runs: a successful run that was
        published, a run whose exit could not be evaluated (the exit file of
        its capture cannot be read, so its metadata is not certified and it
        is never published) and, after an explicit rebind, another
        successful run that was published.  The history carries the
        unobserved exit of the middle run as an explicit fact, the evidence
        of the two published runs is still verifiable and the middle run
        has no receipt and no admission of its own.
        """
        stage_path, stage_sha, release = self.make_stage_release()
        def run_with(release_file, release_digest, command_id, run_id, log_text):
            self.fake.inner_exit = 0
            self.fake.log_text = log_text
            args = argparse.Namespace(
                release=str(release_file), expected_release_sha256=release_digest,
                owner_task=self.owner_task, command_id=command_id, run_id=run_id)
            return runner.command_run(args)

        # The first run is a normal successful run: its exit is observed.
        self.fake.exit_text = None
        first = run_with(stage_path, stage_sha, "helper0", "chain-run-pass",
                         "ADMISSION_HELPER_PASS\n")
        self.fake.exit_text = None
        # The middle run: the exit of its capture cannot be read, so the
        # metadata is not certified and the run is never published.
        self.fake.exit_text = "not-a-number\n"
        middle = run_with(stage_path, stage_sha, "helper1", "chain-run-fail",
                          "TOOL_HELPER_EXPECTED_FAILURE\n")
        self.fake.exit_text = None
        self.assertNotEqual(middle.get("admission"), "READY",
                            "the run whose exit is unknown is not published: %s" % middle)
        self.assertIsNone(middle.get("receipt_path"),
                          "the run whose exit is unknown has no receipt: %s" % middle)
        # An explicit rebind: a new release of a newer generation.
        rebound = dict(release)
        rebound["release_id"] = "CHAIN_L3_REBOUND"
        rebound["generation"] = 2
        rebound["capture_allocations"] = list(release["capture_allocations"]) + [
            {"basename": "chain-pass2-001", "command_id": "helper0",
             "run_id": "chain-run-pass2", "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
             "recorder_directory": str(self.recorder_dir)},
        ]
        rebound_path = self.root / "L3_CHAIN_REBOUND.json"
        rebound_path.write_text(json.dumps(rebound, indent=2, sort_keys=True))
        rebound_sha = sha256_of(rebound_path)
        rebind_args = argparse.Namespace(
            release=str(rebound_path), expected_release_sha256=rebound_sha,
            owner_task=self.owner_task)
        runner.command_rebind(rebind_args)
        # The run after the rebind is a normal successful run.
        last = run_with(rebound_path, rebound_sha, "helper0", "chain-run-pass2",
                        "ADMISSION_HELPER_PASS\n")
        self.assertEqual(last.get("admission"), "READY",
                         "the run after the rebind is published: %s" % last)
        # The middle run keeps its unobserved exit in the history.
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        terminals = [record for record in records
                     if record.get("action") == "run-terminal"
                     and (record.get("detail") or {}).get("run_id") == "chain-run-fail"]
        self.assertEqual(len(terminals), 1,
                         "the terminal of the middle run is committed: %s" % records)
        self.assertIsNone((terminals[0].get("detail") or {}).get("inner_exit"),
                           "the unobserved exit stays unknown: %s" % terminals[0])
        self.assertNotEqual((terminals[0].get("detail") or {}).get("metadata_ok"), True,
                            "the terminal that never qualified is not certified: %s"
                            % terminals[0])
        admitted = [record for record in records
                    if record.get("action") == "run-admitted"]
        published = {(record.get("detail") or {}).get("run_id") for record in admitted}
        self.assertNotIn("chain-run-fail", published,
                         "the middle run is never published: %s" % published)
        self.assertIn("chain-run-pass", published,
                      "the first run keeps its publication: %s" % published)
        self.assertIn("chain-run-pass2", published,
                      "the run after the rebind has its own publication: %s" % published)
        # The evidence of the two published runs is still verifiable.
        final = {
            "format": "narralens.proc0-release@3", "release_id": "CHAIN_FINAL",
            "phase": "FINAL_METADATA", "owner_task": self.owner_task, "generation": 3,
            "project_root": str(self.project),
            "state_root": str(self.project / "var" / "process-admission" / "ticket-final"),
            "contract": self.contract,
            "recorder": {"path": self.recorder_rel,
                         "sha256": sha256_of(self.project / self.recorder_rel)},
            "recorded_source": self.recorded_source,
            "protected_inputs": self.protected_inputs,
            "commands": {},
            "required_cases": ["PROC0-13"],
            "case_bindings": {"PROC0-13": {"required_evidence": [
                {"slot_id": "L3_FIRST", "approved_stage_release": "L3",
                 "command_id": "helper0", "capture_basename": "chain-pass-001",
                 "run_id": "chain-run-pass", "level": "TOOL_RUNTIME",
                 "expected_inner_exit": 0, "expected_failure_requirement": None},
                {"slot_id": "L3_LAST", "approved_stage_release": "L3B",
                 "command_id": "helper0", "capture_basename": "chain-pass2-001",
                 "run_id": "chain-run-pass2", "level": "TOOL_RUNTIME",
                 "expected_inner_exit": 0, "expected_failure_requirement": None},
            ], "alternatives": []}},
            "capture_allocations": [],
            "approved_stage_releases": {
                "L3": {"path": str(stage_path), "sha256": stage_sha, "phase": "TOOL_RUNTIME",
                       "recorded_source": self.recorded_source,
                       "protected_inputs": self.protected_inputs},
                "L3B": {"path": str(rebound_path), "sha256": rebound_sha,
                        "phase": "TOOL_RUNTIME",
                        "recorded_source": self.recorded_source,
                        "protected_inputs": self.protected_inputs},
            },
        }
        final_path = self.root / "FINAL_CHAIN.json"
        final_path.write_text(json.dumps(final, ensure_ascii=False, indent=2, sort_keys=True))
        evidence = []
        for payload, slot_id, stage_file, stage_digest, basename in (
                (first, "L3_FIRST", stage_path, stage_sha, "chain-pass-001"),
                (last, "L3_LAST", rebound_path, rebound_sha, "chain-pass2-001")):
            evidence.append({
                "slot_id": slot_id,
                "approved_stage_release": "L3" if slot_id == "L3_FIRST" else "L3B",
                "command_id": "helper0", "capture_basename": basename,
                "run_id": payload["run_id"], "level": "TOOL_RUNTIME",
                "expected_inner_exit": 0, "expected_failure_requirement": None,
                "stage_release": {
                    "path": str(stage_file), "sha256": stage_digest, "phase": "TOOL_RUNTIME",
                    "recorded_source": self.recorded_source,
                    "protected_inputs": self.protected_inputs},
                "command_capture": str(self.recorder_dir / basename),
                "sidecar": payload["sidecar_path"],
                "expected_failure_artifact": None,
            })
        packet = {
            "format": "narralens.delivery-packet@2", "status": "READY_FOR_REVIEW",
            "release": {"path": str(final_path), "sha256": sha256_of(final_path)},
            "contract": self.contract, "source": self.recorded_source,
            "required_cases": ["PROC0-13"],
            "cases": [{"id": "PROC0-13", "implementation": "COMPLETE",
                       "production_entry": "tools/run-delivery.py::run",
                       "test_name": "chain direct test, not executed",
                       "evidence": evidence}],
        }
        packet_path = self.root / "PACKET_CHAIN.json"
        packet_path.write_text(json.dumps(packet, ensure_ascii=False, indent=2, sort_keys=True))
        self.assertEqual(checker.check(final_path, sha256_of(final_path), packet_path), [],
                         "the evidence of the two published runs is still verifiable")

    # ------------------------------------------------------------------
    # P038-05: the readers of the checker keep the facts of a failure
    # ------------------------------------------------------------------

    def test_a_capture_piece_that_cannot_be_closed_is_unreadable_and_not_missing(self):
        """A capture piece that cannot be closed is unreadable, not missing.

        The premise is the chain of two real runs.  The close of the handle
        of one capture piece of the success run fails with a real errno:
        the piece is there and it cannot be read, the refusal names the
        facts of that failure and it does not call the piece missing, and
        the sidecar, the credential and the receipt of that run are never
        read.  The receipt of the independent run is still read.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        piece = self.recorder_dir / "chain-pass-001.cmd.json"
        observed = os.stat(str(piece))
        piece_identity = (observed.st_dev, observed.st_ino)
        real_close = checker.os.close
        hits = {"n": 0}

        def failing_close(fd, *args, **kwargs):
            identity = self.fd_identity(fd)
            if identity == piece_identity:
                hits["n"] += 1
                raise OSError(5, "the piece could not be closed")
            return real_close(fd, *args, **kwargs)

        with mock.patch.object(checker.os, "close", failing_close):
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
        self.assertTrue(problems, "the piece that cannot be closed is refused")
        self.assertEqual(hits["n"], 1,
                         "the close of the piece really failed once: %s" % hits)
        self.assertTrue(any("capture piece .cmd.json is unreadable" in problem
                            for problem in problems),
                        "the piece is unreadable and not missing: %s" % problems)
        self.assertTrue(any("cleanup close OSError errno 5" in problem
                            for problem in problems),
                        "the facts of the cleanup are named: %s" % problems)
        self.assertFalse(any("capture piece .cmd.json is missing" in problem
                             for problem in problems),
                         "the piece is not called missing: %s" % problems)
        self.assertNotIn(str(state_root / "sidecars" / "chain-run-pass.json"), read_paths,
                         "the sidecar of the refused run is not read: %s" % read_paths)
        self.assertNotIn(str(state_root / "credentials" / "chain-run-pass.json"), read_paths,
                         "the credential of the refused run is not read: %s" % read_paths)
        self.assertNotIn(str(state_root / "receipts" / "chain-run-pass.json"), read_paths,
                         "the receipt of the refused run is not read: %s" % read_paths)
        self.assertIn(str(state_root / "receipts" / "chain-run-fail.json"), read_paths,
                      "the receipt of the independent run is still read: %s" % read_paths)

    def test_an_authority_state_that_cannot_be_read_is_refused_before_any_evidence(self):
        """A state that cannot be read is refused before any evidence.

        The premise is the chain of two real runs.  The close of the handle
        of the state of the authority fails with a real errno: the state
        cannot be read, the refusal names the facts of that failure and no
        business evidence is read below it.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        state_path = self.authority_dir() / "state.json"
        observed = os.stat(str(state_path))
        state_identity = (observed.st_dev, observed.st_ino)
        real_close = checker.os.close
        hits = {"n": 0}

        def failing_close(fd, *args, **kwargs):
            identity = self.fd_identity(fd)
            if identity == state_identity:
                hits["n"] += 1
                raise OSError(5, "the state could not be closed")
            return real_close(fd, *args, **kwargs)

        with mock.patch.object(checker.os, "close", failing_close):
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
        self.assertTrue(problems, "the state that cannot be read is refused")
        self.assertEqual(hits["n"], 1,
                         "the close of the state really failed once: %s" % hits)
        self.assertTrue(any("the authority state cannot be read" in problem
                            for problem in problems),
                        "the state is refused: %s" % problems)
        self.assertTrue(any("cleanup close OSError errno 5" in problem
                            for problem in problems),
                        "the facts of the cleanup are named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no business evidence is read below the refusal: %s" % read_paths)

    # ------------------------------------------------------------------
    # P038-07: the anchor of a late cancellation is a strict integer
    # ------------------------------------------------------------------

    def test_a_late_cancel_with_a_float_anchor_sequence_is_refused(self):
        """A committed late cancellation with a float anchor is refused.

        The premise is the chain of two real runs and the run of the slot
        itself.  A late cancellation of the terminal of that run is committed
        with the same anchor of that terminal and only the type of the anchor
        sequence is changed into a float: the record keeps its own sequence,
        its own event id and the connection of the head, the checker refuses
        it at the late cancellation gate and the evidence of that run is not
        admitted.

        The run of the slot is the one whose terminal the slot anchors: the
        helper renumbers the events behind the cancellation, and a
        cancellation of an earlier run would move the terminal that the slot
        anchors, so that the anchor of the slot would refuse the chain
        before the late cancellation is ever judged.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        authority = self.authority_dir()
        journal = authority / "journal.jsonl"
        state_path = authority / "state.json"
        original = journal.read_bytes()
        original_state = state_path.read_bytes()
        target_run = self.target_run()
        records = [json.loads(line) for line in
                   original.decode("utf-8").splitlines() if line.strip()]
        terminal = None
        for record in records:
            if record.get("action") == "run-terminal" \
                    and (record.get("detail") or {}).get("run_id") == target_run:
                terminal = record
                break
        self.assertIsNotNone(terminal, "the chain has the terminal of the slot run")
        try:
            # The premise: a late cancellation of that very terminal with an
            # integer anchor is legal and the chain stays admissible.  The
            # helper moves the events behind the cancellation, so the journal
            # and the state are restored before the negative.
            self.insert_late_cancel(authority, target_run, {})
            self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                             "a late cancellation with an integer anchor is legal")
            journal.write_bytes(original)
            state_path.write_bytes(original_state)
            # The negative: only the type of the anchor sequence changes.
            self.insert_late_cancel(
                authority, target_run,
                {"terminal_sequence": float(terminal["sequence"])})
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems, "a float anchor of a late cancel is refused")
            self.assertTrue(any("the terminal sequence of a late cancellation is not an integer"
                                in problem for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            self.assertFalse(any("the slot terminal anchor" in problem
                                 for problem in problems),
                             "the anchor of the slot is still valid: %s" % problems)
            self.assertFalse(any("the receipt names no committed authority event" in problem
                                 for problem in problems),
                             "the refusal is not of another kind: %s" % problems)
        finally:
            journal.write_bytes(original)
            state_path.write_bytes(original_state)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P041-01: the publication of the slot is a state of the contract
    # ------------------------------------------------------------------

    def test_a_slot_with_a_publication_of_another_type_is_refused_before_any_evidence(self):
        """A publication of the slot of another type is refused.

        The premise is the chain of two real runs and only the publication
        of the slot of the authority is changed: a value of another type is
        not a state of the contract and the checker refuses the authority
        before any business evidence is read.  A publication that is a
        string outside of the enumeration is refused as well.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        try:
            for value, reason in ((None, "the publication of the slot is not a string"),
                                  (True, "the publication of the slot is not a string"),
                                  (["NONE"], "the publication of the slot is not a string"),
                                  ({"state": "NONE"}, "the publication of the slot is not a string"),
                                  ("NOT-A-STATE", "the slot has an unknown publication state")):
                with self.subTest(publication=value):
                    broken = json.loads(original.decode("utf-8"))
                    broken["slot"]["publication"] = value
                    state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
                    problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                                      packet_path)
                    self.assertTrue(problems, "a publication of another type is refused")
                    self.assertTrue(any(reason in problem for problem in problems),
                                    "the exact refusal reason must be reported: %s" % problems)
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "no business evidence is read below the refusal: %s"
                                     % read_paths)
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P041-02: the exception of an unobserved exit has an exact shape
    # ------------------------------------------------------------------

    def test_a_terminal_with_a_broken_metadata_claim_is_refused_before_any_evidence(self):
        """The exception of an unobserved exit has an exact shape.

        The premise is a real chain with a run whose exit was never
        observed: its terminal says so with a false metadata claim, a clean
        resource and a known wait.  Only that claim is changed into a null,
        into a missing field or into a value of another type: the history is
        a broken history then and the checker refuses it before any business
        evidence is read.

        The unsettled resource is **not** one of those broken shapes: a run
        that never qualified reports a dirty or an unobservable resource
        honestly and that report is a legal history.  The variant that is
        refused here is the report that contradicts itself: a certified
        metadata beside an exit that was never observed.
        """
        final_path, final_sha, packet_path = self.build_unobserved_exit_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain with the unobserved exit is admissible")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        records = [json.loads(line) for line in
                   original.decode("utf-8").splitlines() if line.strip()]
        terminal = None
        for record in records:
            if record.get("action") == "run-terminal" \
                    and (record.get("detail") or {}).get("run_id") == "chain-run-fail":
                terminal = record
                break
        self.assertIsNotNone(terminal, "the chain has the terminal of that run")
        self.assertIs((terminal.get("detail") or {}).get("metadata_ok"), False,
                      "the terminal of that run carries the false claim: %s" % terminal)
        try:
            for label, detail in (("a null claim", {"metadata_ok": None}),
                                  ("a claim of another type", {"metadata_ok": "false"}),
                                  ("a missing claim", {"metadata_ok": None, "drop": True}),
                                  ("a certified claim with an unknown exit",
                                   {"metadata_ok": True}),
                                  ("a missing wait", {"outer": None, "drop": True})):
                with self.subTest(claim=label):
                    broken = [json.loads(line) for line in
                              original.decode("utf-8").splitlines() if line.strip()]
                    for record in broken:
                        if record.get("action") == "run-terminal" \
                                and (record.get("detail") or {}).get("run_id") == "chain-run-fail":
                            new_detail = dict(record.get("detail") or {})
                            if detail.get("drop"):
                                for field in detail:
                                    if field != "drop":
                                        new_detail.pop(field, None)
                            else:
                                new_detail.update(detail)
                            record["detail"] = new_detail
                    journal.write_text("".join(
                        json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                        for record in broken))
                    problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                                      packet_path)
                    self.assertTrue(problems, "%s: the history is refused" % label)
                    self.assertTrue(any("REJECTED_JOURNAL_BROKEN" in problem
                                        for problem in problems),
                                    "%s: the broken history is named: %s" % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no business evidence is read below the refusal: %s"
                                     % (label, read_paths))
        finally:
            journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_terminal_of_a_run_that_never_started_a_child_is_a_legal_history(self):
        """The terminal of a run that never started a child has its own shape.

        The premise is a chain with a run whose child was never started:
        its terminal carries the detail of that other shape and it is never
        published.  The chain is admissible, the terminal of that run is in
        the history and it carries neither the exit nor the wait of a run
        that never had one.

        This is a case of its own because it needs an authority of its own:
        the chain of the metadata case above has already bound its authority
        to a newer release and a second chain on that authority could never
        start.
        """
        final_path, final_sha, packet_path = self.build_unobserved_exit_chain(
            middle="no_child")
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain with a run that never started a child is admissible")
        records = [json.loads(line) for line in
                   (self.authority_dir() / "journal.jsonl").read_text().splitlines()
                   if line.strip()]
        no_child = [record for record in records
                    if record.get("action") == "run-no-child"]
        self.assertEqual(len(no_child), 1,
                         "the chain has the terminal of the run that never started: %s"
                         % records)
        detail = no_child[0].get("detail") or {}
        self.assertNotIn("inner_exit", detail,
                         "that terminal carries no exit of its own: %s" % detail)
        self.assertNotIn("outer", detail,
                         "that terminal carries no wait of its own: %s" % detail)

    # ------------------------------------------------------------------
    # P041-03: a refused receipt ends the branch of that run
    # ------------------------------------------------------------------

    def test_a_receipt_with_a_bad_integer_ends_the_branch_of_that_run(self):
        """A refused receipt ends the branch of that run and not another one.

        The premise is the chain of two real runs and only the sequence of
        the receipt of the specified failure run is changed into a string:
        the receipt is read and refused, the evidence below it of that run
        is not read any more, and the other run of the chain is still judged
        on its own evidence.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        receipt = state_root / "receipts" / "chain-run-fail.json"
        original = receipt.read_bytes()
        journal = self.authority_dir() / "journal.jsonl"
        original_journal = journal.read_bytes()
        document = json.loads(original.decode("utf-8"))
        document["sequence"] = "3"
        receipt.write_text(json.dumps(document, indent=2, sort_keys=True))
        # The publication of that run is re-bound to the bytes that were
        # really written: the refusal is the type of the fact and not a
        # digest that fails first.
        self.rebind_the_publication_of("chain-run-fail", receipt)
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "a receipt of another type is refused")
            self.assertTrue(any("the sequence is not an integer" in problem
                                for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
            # The receipt of that run was read: the refusal is about its type.
            self.assertIn(str(receipt), read_paths,
                          "the refused receipt was read: %s" % read_paths)
            # The evidence below the receipt of that run is not read any
            # more: no source row and no protected row of the project is read
            # below it.
            below = read_paths[read_paths.index(str(receipt)):]
            for row in self.recorded_source + self.protected_inputs:
                self.assertNotIn(str(self.project / row["path"]), below,
                                 "nothing below the refused receipt is read: %s" % below)
            # The other run of the chain is still judged on its own evidence.
            self.assertIn(str(state_root / "receipts" / "chain-run-pass.json"), read_paths,
                          "the receipt of the other run is still read: %s" % read_paths)
        finally:
            receipt.write_bytes(original)
            journal.write_bytes(original_journal)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P041-04: the readers of the checker keep the facts of a failure
    # ------------------------------------------------------------------

    def test_the_readers_of_the_checker_keep_the_facts_of_a_failure(self):
        """The readers of the checker keep the facts of a failure.

        Three real readings of the checker are broken one at a time: the
        pinned recorder of the stage cannot be closed, the occupancy of a
        capture piece cannot be observed, and the state cannot be read
        again at the end of the check.  Every refusal keeps the facts of
        that failure and none of them calls an unobserved file a missing
        one.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        # The pinned recorder of the stage is read and it cannot be closed.
        # The fault is armed in the context of the reader of the stage and
        # nowhere else: the common inventory of the project is read normally
        # and the failure is the one of that reading.
        recorder = self.project / self.recorder_rel
        observed = os.stat(str(recorder))
        recorder_identity = (observed.st_dev, observed.st_ino)
        real_close = checker.os.close
        real_read = checker.read_constrained_bytes
        real_descriptor = checker.read_descriptor_bytes
        armed = {"value": False}
        hits = {"close": 0, "read": 0}

        def is_the_pinned_recorder(path):
            """The pinned recorder of this project, by its real identity.

            The path is compared with the real file, not with its name: the
            stage release names the recorder of the project and the check
            reads that very file.
            """
            if path is None:
                return False
            try:
                return os.path.samefile(str(path), str(recorder))
            except OSError:
                return False

        def failing_close(fd, *args, **kwargs):
            # The close fault belongs to the descriptor of the pinned
            # recorder and to the window of its read: no other descriptor
            # is ever closed with an error.
            if armed["value"] and self.fd_identity(fd) == recorder_identity:
                hits["close"] += 1
                raise OSError(5, "the recorder could not be closed")
            return real_close(fd, *args, **kwargs)

        def failing_descriptor(fd, path=None):
            # The read fault belongs to the content read of the pinned
            # recorder: the read of the stage release and the read of the
            # common inventory are not armed.
            if armed["value"] and path is not None and is_the_pinned_recorder(path):
                hits["read"] += 1
                raise OSError(5, "the recorder could not be read")
            return real_descriptor(fd, path)

        def reading_the_stage_recorder(path, base=None, pin=False):
            # The window is the read of the pinned recorder inside the stage
            # release check: the stage release itself is read normally.
            in_stage = sys._getframe(1).f_code.co_name == "check_stage_release"
            armed["value"] = bool(in_stage and is_the_pinned_recorder(path))
            try:
                return real_read(path, base=base, pin=pin)
            finally:
                armed["value"] = False

        with mock.patch.object(checker.os, "close", failing_close), \
                mock.patch.object(checker, "read_descriptor_bytes", failing_descriptor), \
                mock.patch.object(checker, "read_constrained_bytes", reading_the_stage_recorder):
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems, "the recorder that cannot be read is refused")
            self.assertGreaterEqual(hits["read"], 1,
                                   "the read of the recorder really failed: %s" % hits)
            self.assertGreaterEqual(hits["close"], 1,
                                   "the close of the recorder really failed: %s" % hits)
            self.assertTrue(any("stage release recorder cannot be read" in problem
                                for problem in problems),
                            "the recorder is refused: %s" % problems)
            self.assertTrue(any("cleanup close OSError errno 5" in problem
                                for problem in problems),
                            "the facts of the cleanup are kept: %s" % problems)
            self.assertTrue(any("read OSError errno 5" in problem
                                for problem in problems),
                            "the first error of the reading is kept: %s" % problems)
            # The probe runs in the same armed window: it watches the reads
            # of the very round that the fault refused and the fault still
            # hits through it.
            probe_problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                                    packet_path)
            self.assertTrue(any("stage release recorder cannot be read" in problem
                                for problem in probe_problems),
                            "the probe sees the same refusal: %s" % probe_problems)
            # The reading is short by layer: the inventory of the recorded
            # source may read the original pieces of the capture, but the
            # derived evidence of a run (its sidecar, its credential and
            # its receipt) is never opened below the refusal of its stage.
            _exact, derived, _pieces = self.chain_evidence_layout()
            below = [path for path in read_paths if os.path.dirname(path) in derived]
            self.assertEqual(below, [],
                             "no sidecar, credential or receipt is read below the refusal "
                             "of the stage recorder: %s" % below)
        # The occupancy of a capture piece cannot be observed: the piece is
        # there and the checker cannot see it.  The substitute replaces the
        # interface that the capture consumer really calls, so the case
        # reaches that consumer, and it is transparent for every other
        # path.
        piece = self.recorder_dir / "chain-pass-001.cmd.json"
        real_detail = checker.path_presence_detail

        def unknown_detail(path):
            if str(path) == str(piece):
                # The occupancy of this piece cannot be observed in this
                # synthetic case.  The diagnosis is the one of this test
                # and it claims nothing about a real syscall: the errno of
                # a real lstat failure is proved by the case below.
                return "unknown", None
            return real_detail(path)

        with mock.patch.object(checker, "path_presence_detail", unknown_detail):
            problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems, "the piece of an unobserved occupancy is refused")
        self.assertTrue(any("capture piece .cmd.json is unreadable" in problem
                            for problem in problems),
                        "the unobserved occupancy is named: %s" % problems)
        self.assertTrue(any("the occupancy of the piece is unknown" in problem
                            for problem in problems),
                        "the unobserved occupancy is the reason: %s" % problems)
        self.assertFalse(any("capture piece .cmd.json is missing" in problem
                             for problem in problems),
                         "an unobserved occupancy is not a missing piece: %s" % problems)
        # The capture piece cannot be read at the bottom: the metadata of the
        # piece is an EIO of the real read and the facts of it are kept.
        piece_reads = {"n": 0}
        real_descriptor = checker.read_descriptor_bytes

        def failing_descriptor(fd, path=None):
            if path is not None and str(path) == str(piece):
                piece_reads["n"] += 1
                raise OSError(5, "the piece could not be read")
            return real_descriptor(fd, path)

        with mock.patch.object(checker, "read_descriptor_bytes", failing_descriptor):
            problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems, "the piece that cannot be read is refused")
        self.assertGreaterEqual(piece_reads["n"], 1,
                                "the piece was really read: %s" % piece_reads)
        self.assertTrue(any("capture piece .cmd.json is unreadable" in problem
                            for problem in problems),
                        "the unreadable piece is named: %s" % problems)
        self.assertTrue(any("OSError errno 5" in problem for problem in problems),
                        "the facts of the failure are kept: %s" % problems)
        # The state cannot be read again at the end of the check.
        real_state = checker.read_authority_state
        real_state_descriptor = checker.read_descriptor_bytes
        state_reads = {"n": 0}

        def failing_state_descriptor(fd, path=None):
            if path is not None and str(path).endswith(runner.STATE_FILENAME):
                state_reads["n"] += 1
                if state_reads["n"] > 1:
                    raise OSError(5, "the state could not be read")
            return real_state_descriptor(fd, path)

        def failing_state(project_root):
            try:
                return real_state(project_root)
            except OSError as error:
                return {"__unresolved__": True,
                        "unreadable": checker.unreadable_reason(error)}, None

        with mock.patch.object(checker, "read_descriptor_bytes", failing_state_descriptor), \
                mock.patch.object(checker, "read_authority_state", failing_state):
            problems = checker.check(final_path, final_sha, packet_path)
        self.assertTrue(problems, "the state that cannot be read again is refused")
        self.assertGreaterEqual(state_reads["n"], 2,
                                "the state was really read again: %s" % state_reads)
        self.assertTrue(any("the authority state cannot be read again" in problem
                            for problem in problems),
                        "the facts of the last read are kept: %s" % problems)
        self.assertTrue(any("OSError errno 5" in problem for problem in problems),
                        "the facts of the failure are named: %s" % problems)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P041-05: the nested identity facts are strictly typed
    # ------------------------------------------------------------------

    def test_the_nested_identity_facts_are_strictly_typed(self):
        """The nested identity facts are strictly typed before they are compared.

        The premise is the chain of two real runs and one field is changed
        at a time: the terminal anchor of the admission becomes a float and
        the start ticks of the epoch of the receipt become a float.  The
        float is equal to the integer it replaces, but it is not that
        integer and it is refused before the binding is accepted.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        journal = self.authority_dir() / "journal.jsonl"
        original_journal = journal.read_bytes()
        # The terminal anchor of the admission is a float.
        records = [json.loads(line) for line in
                   original_journal.decode("utf-8").splitlines() if line.strip()]
        for record in records:
            if record.get("action") == "run-admitted" \
                    and (record.get("detail") or {}).get("run_id") == "chain-run-pass":
                detail = dict(record.get("detail") or {})
                detail["terminal_sequence"] = float(detail["terminal_sequence"])
                record["detail"] = detail
        journal.write_text("".join(json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                                   for record in records))
        try:
            problems = checker.check(final_path, final_sha, packet_path)
            self.assertTrue(problems, "a float terminal anchor is refused")
            self.assertTrue(any("the terminal_sequence of an admission event is not an integer"
                                in problem for problem in problems),
                            "the exact refusal reason must be reported: %s" % problems)
        finally:
            journal.write_bytes(original_journal)
        # Every identity fact of the epoch of the receipt is a strict
        # integer and the verification is a boolean: each of them is broken
        # on its own, with a boolean, with a float of the same value and
        # with a null or a missing field.
        receipt = state_root / "receipts" / "chain-run-pass.json"
        original = receipt.read_bytes()
        base = json.loads(original.decode("utf-8"))
        base_epoch = dict(base.get("recorder_epoch") or {})
        try:
            for field in ("pid", "start_ticks", "ppid", "session", "group"):
                for label, value in (("a boolean", False),
                                     ("a float of the same value",
                                      float(base_epoch.get(field) or 0)),
                                     ("a null", None),
                                     ("a missing field", None)):
                    with self.subTest(field=field, broken=label):
                        document = json.loads(original.decode("utf-8"))
                        epoch = dict(document.get("recorder_epoch") or {})
                        if value is None and label == "a missing field":
                            epoch.pop(field, None)
                        else:
                            epoch[field] = value
                        document["recorder_epoch"] = epoch
                        receipt.write_text(json.dumps(document, indent=2, sort_keys=True))
                        self.rebind_the_publication_of("chain-run-pass", receipt)
                        problems = checker.check(final_path, final_sha, packet_path)
                        self.assertTrue(problems,
                                        "%s of %s is refused" % (label, field))
                        if label == "a boolean" or label == "a float of the same value":
                            reason = ("the %s of the receipt epoch is not an integer" % field)
                        else:
                            reason = ("the %s of the receipt epoch is missing" % field)
                        self.assertTrue(any(reason in problem for problem in problems),
                                        "%s of %s: the exact refusal reason must be "
                                        "reported: %s" % (label, field, problems))
                        receipt.write_bytes(original)
                        journal.write_bytes(original_journal)
            # The verification of the epoch is a boolean that is true.
            for label, value in (("a boolean that is false", False),
                                 ("a value of another type", "true"),
                                 ("a null", None),
                                 ("a missing field", None)):
                with self.subTest(verified=label):
                    document = json.loads(original.decode("utf-8"))
                    epoch = dict(document.get("recorder_epoch") or {})
                    if value is None and label == "a missing field":
                        epoch.pop("identity_verified", None)
                    else:
                        epoch["identity_verified"] = value
                    document["recorder_epoch"] = epoch
                    receipt.write_text(json.dumps(document, indent=2, sort_keys=True))
                    self.rebind_the_publication_of("chain-run-pass", receipt)
                    problems = checker.check(final_path, final_sha, packet_path)
                    self.assertTrue(problems, "%s is refused" % label)
                    self.assertTrue(any("the receipt epoch is not verified" in problem
                                        for problem in problems),
                                    "%s: the exact refusal reason must be reported: %s"
                                    % (label, problems))
                    receipt.write_bytes(original)
                    journal.write_bytes(original_journal)
        finally:
            receipt.write_bytes(original)
            journal.write_bytes(original_journal)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P045-01: a published slot of a run that never had a child
    # ------------------------------------------------------------------

    def test_a_state_that_is_no_child_and_published_is_refused_before_any_evidence(self):
        """A published slot of a run that never had a child is refused.

        The premise is a chain of two real runs: the authority of this
        project really published the last run and its resource was really
        clean.  Only the resource of that slot becomes NO_CHILD: the
        state contradicts itself, the checker refuses it before a single
        piece of evidence is read and the chain of the other run is not
        read either.  The restored chain is admissible again.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain is admissible before the change")
        state_path = self.authority_dir() / "state.json"
        original = state_path.read_bytes()
        state = json.loads(original.decode("utf-8"))
        state["slot"]["resource_status"] = "NO_CHILD"
        state_path.write_text(json.dumps(state, indent=2, sort_keys=True))
        layout = self.chain_evidence_layout()
        try:
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "the contradictory state is refused: %s" % problems)
            self.assertTrue(any("an open or committed publication needs a clean resource"
                                in problem for problem in problems),
                            "the clean resource is named: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no piece of evidence is read below the refusal: %s"
                             % read_paths)
        finally:
            state_path.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P045-02: the required shape of the detail of a terminal
    # ------------------------------------------------------------------

    def test_a_terminal_without_its_exit_or_generation_is_refused_before_any_evidence(self):
        """The detail of a terminal has a required shape.

        The premise is a chain of two real runs.  Only one required fact
        of the terminal of the second run is removed from the journal: the
        history is broken then, the checker refuses it before a single
        piece of evidence is read and the chain of the other run is not
        read either.  The restored chain is admissible again.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain is admissible before the change")
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        layout = self.chain_evidence_layout()
        try:
            for field in ("inner_exit", "generation"):
                with self.subTest(field=field):
                    records = [json.loads(line) for line in
                               original.decode("utf-8").splitlines() if line.strip()]
                    for record in records:
                        if (record.get("action") == "run-terminal"
                                and (record.get("detail") or {}).get("run_id")
                                == "chain-run-fail"):
                            detail = dict(record.get("detail") or {})
                            detail.pop(field, None)
                            record["detail"] = detail
                    journal.write_text("".join(
                        json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                        for record in records))
                    problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                                      packet_path)
                    self.assertTrue(problems,
                                    "%s: the broken history is refused: %s" % (field, problems))
                    self.assertTrue(any("REJECTED_JOURNAL_BROKEN" in problem
                                        for problem in problems),
                                    "%s: the broken history is named: %s"
                                    % (field, problems))
                    self.assertTrue(any("the %s of a terminal event is missing" % field
                                        in problem for problem in problems),
                                    "%s: the missing fact is named: %s" % (field, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (field, read_paths))
                    journal.write_bytes(original)
                    self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                     "%s: the restored chain is admissible again" % field)
        finally:
            journal.write_bytes(original)

    # ------------------------------------------------------------------
    # P045-05: the facts of an occupancy that cannot be observed
    # ------------------------------------------------------------------

    def test_the_occupancy_of_a_capture_piece_keeps_the_errno_of_its_lstat(self):
        """The occupancy of a piece that cannot be observed keeps its facts.

        The premise is a chain of two real runs and every piece of every
        capture is really there.  Only the occupancy observation of one
        existing piece of the first run fails: the piece is not missing, it
        is unreadable, the phase, the type and the errno of the syscall
        are named, the evidence of that run is not read below the refusal
        and the other run is still read.

        The fault belongs to that observation alone: the checker looks at
        the same piece once more when it proves that the piece stays
        inside the recorder directory, and that look is not armed and keeps
        working.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain is admissible before the change")
        target = str(self.recorder_dir / "chain-pass-001.cmd.json")
        real_lstat = checker.os.lstat
        real_detail = checker.path_presence_detail
        armed = {"value": False}
        seen = {"failures": 0, "observations": 0}

        def failing_lstat(*args, **kwargs):
            # The fault belongs to the armed window only: the syscall of
            # the same path outside it is not touched and it is forwarded
            # with its own arguments.
            if armed["value"] and args and str(args[0]) == target:
                seen["failures"] += 1
                raise OSError(5, "the piece could not be observed")
            return real_lstat(*args, **kwargs)

        def observing_the_occupancy(path):
            # The window is the occupancy observation of the target piece:
            # the real observation runs inside it, the real syscall fails
            # there and the carrier of the checker normalises the failure.
            is_target = str(path) == target
            if is_target:
                seen["observations"] += 1
            armed["value"] = is_target
            try:
                return real_detail(path)
            finally:
                armed["value"] = False

        with mock.patch.object(checker.os, "lstat", failing_lstat), \
                mock.patch.object(checker, "path_presence_detail",
                                  observing_the_occupancy):
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
        self.assertTrue(problems, "the piece that cannot be observed is refused: %s"
                        % problems)
        self.assertTrue(any("capture piece .cmd.json is unreadable" in problem
                            for problem in problems),
                        "the piece is named: %s" % problems)
        self.assertTrue(any("the occupancy of the piece is unknown" in problem
                            and "OSError errno 5" in problem
                            for problem in problems),
                        "the facts of the syscall are named: %s" % problems)
        self.assertFalse(any("capture piece .cmd.json is missing" in problem
                             for problem in problems),
                         "an unobserved occupancy is not a missing piece: %s" % problems)
        self.assertEqual(seen["failures"], 1,
                         "the lstat of the piece failed exactly once: %s" % seen)
        self.assertEqual(seen["observations"], 1,
                         "the occupancy of the piece was observed exactly once: %s" % seen)
        refused = [path for path in read_paths if "chain-run-pass" in path]
        other = [path for path in read_paths if "chain-run-fail" in path]
        self.assertEqual(refused, [],
                         "the evidence of the refused run is not read: %s" % refused)
        self.assertTrue(other, "the other run is still read: %s" % read_paths)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")


    # ------------------------------------------------------------------
    # P048-02: the identity of the events of the strict history
    # ------------------------------------------------------------------

    def rewriting_the_detail_of_an_action(self, action, run_id, field, value):
        """Write one field of the detail of one event of the history.

        The event id, the sequence, the action and every other field of
        that record stay exactly as they were, so the history is still
        continuous and only the fact under test is broken.
        """
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        for record in records:
            if (record.get("action") == action
                    and (record.get("detail") or {}).get("run_id") == run_id):
                detail = dict(record.get("detail") or {})
                if value is _REMOVED:
                    detail.pop(field, None)
                else:
                    detail[field] = value
                record["detail"] = detail
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))

    def test_an_admission_with_a_broken_nested_anchor_is_refused_before_any_evidence(self):
        """The nested anchor of a publication is the identity of its terminal.

        The premise is a chain of two real runs whose publications are
        real.  Only the nested anchor of one admission event changes: it
        is a null, it is not an object, it names another event or it names
        another sequence.  The strict history refuses each of them before
        a single piece of evidence is read and the restored chain is
        admissible again.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain is admissible before the change")
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        layout = self.chain_evidence_layout()
        admitted = [record for record in
                    [json.loads(line) for line in
                     original.decode("utf-8").splitlines() if line.strip()]
                    if record.get("action") == "run-admitted"]
        self.assertTrue(admitted, "the chain publishes at least one run")
        anchor = (admitted[0].get("detail") or {}).get("terminal_anchor")
        self.assertIsInstance(anchor, dict, "the published anchor is an object: %s" % anchor)
        broken = (
            ("a null anchor", None),
            ("an anchor that is not an object", "not-an-anchor"),
            ("an anchor of another event",
             {"event_id": "evt-another-terminal", "sequence": anchor.get("sequence")}),
            ("an anchor of another sequence",
             {"event_id": anchor.get("event_id"), "sequence": int(anchor.get("sequence")) + 1}),
            ("an anchor whose sequence is not a strict integer",
             {"event_id": anchor.get("event_id"), "sequence": float(anchor.get("sequence"))}),
        )
        try:
            for label, value in broken:
                with self.subTest(anchor=label):
                    self.rewriting_the_detail_of_an_action(
                        "run-admitted", (admitted[0].get("detail") or {}).get("run_id"),
                        "terminal_anchor", value)
                    problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                                      packet_path)
                    self.assertTrue(problems,
                                    "%s: the broken history is refused: %s" % (label, problems))
                    self.assertTrue(any("REJECTED_JOURNAL_BROKEN" in problem
                                        for problem in problems),
                                    "%s: the broken history is named: %s"
                                    % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    journal.write_bytes(original)
                    self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                     "%s: the restored chain is admissible again" % label)
        finally:
            journal.write_bytes(original)

    def test_a_no_child_terminal_without_a_valid_run_is_refused_before_any_evidence(self):
        """The run of a terminal that never had a child is a real run.

        The premise is a chain with a run whose child was never started.
        Only the run of that historical terminal changes: it is a null, it
        is missing, it is another type or it is empty.  The strict history
        refuses each of them before a single piece of evidence is read and
        the restored chain is admissible again.
        """
        final_path, final_sha, packet_path = self.build_unobserved_exit_chain(
            middle="no_child")
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain is admissible before the change")
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        layout = self.chain_evidence_layout()
        broken = (
            ("a null run", None),
            ("a missing run", _REMOVED),
            ("a run of another type", 12345),
            ("an empty run", ""),
        )
        try:
            for label, value in broken:
                with self.subTest(run=label):
                    self.rewriting_the_detail_of_an_action(
                        "run-no-child", "chain-run-fail", "run_id", value)
                    problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                                      packet_path)
                    self.assertTrue(problems,
                                    "%s: the broken history is refused: %s" % (label, problems))
                    self.assertTrue(any("REJECTED_JOURNAL_BROKEN" in problem
                                        for problem in problems),
                                    "%s: the broken history is named: %s"
                                    % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    journal.write_bytes(original)
                    self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                     "%s: the restored chain is admissible again" % label)
        finally:
            journal.write_bytes(original)

    # ------------------------------------------------------------------
    # P048-01: the current slot of the authority
    # ------------------------------------------------------------------

    def test_a_published_slot_anchored_to_another_action_is_refused_before_any_evidence(self):
        """The current slot of the authority is bound to the terminal that qualified.

        The premise is a chain of two real runs whose last run was really
        published.  Only the action of the committed terminal of that run
        changes into the action of a run that never had a child: the
        authority contradicts itself and the checker refuses it before a
        single piece of evidence is read.  The restored chain is
        admissible again.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain is admissible before the change")
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        layout = self.chain_evidence_layout()
        state = json.loads((self.authority_dir() / "state.json").read_text())
        anchor = (state.get("slot") or {}).get("terminal") or {}
        self.assertEqual((state.get("slot") or {}).get("publication"), "COMMITTED",
                         "the slot of the chain is published: %s" % state)
        try:
            records = [json.loads(line) for line in
                       original.decode("utf-8").splitlines() if line.strip()]
            for record in records:
                if record.get("event_id") == anchor.get("event_id"):
                    record["action"] = "run-no-child"
            journal.write_text("".join(
                json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                for record in records))
            problems, read_paths = self.check_with_read_probe(final_path, final_sha,
                                                              packet_path)
            self.assertTrue(problems, "the contradictory authority is refused: %s" % problems)
            # The history is proved before the slot is read: the
            # admission event of that chain binds a terminal that is not a
            # run terminal any more, and that is the first refusal of this
            # authority.
            self.assertTrue(any("REJECTED_JOURNAL_BROKEN: the admission event does not "
                                "bind a committed run terminal" in problem
                                for problem in problems),
                            "the broken relation is named: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no evidence is read below the refusal: %s" % read_paths)
        finally:
            journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def rewriting_the_record_of_an_action(self, action, run_id, field, value):
        """Write one field of the record of one event of the history.

        The event id, the sequence, the action and the detail of that
        record stay exactly as they were, so the history is still
        continuous and only the fact under test is broken.
        """
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        for record in records:
            if (record.get("action") == action
                    and (record.get("detail") or {}).get("run_id") == run_id):
                record[field] = value
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))

    def rewriting_the_predecessor_of_a_record(self, sequence, value):
        """Change the predecessor that one record of the history names.

        The record is the one of that sequence: its own identity, its
        action and its detail stay exactly as they were, so only the shape
        of that predecessor is broken.
        """
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        for record in records:
            if record.get("sequence") == sequence:
                record["previous_head"] = value
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))

    def test_a_publication_whose_admission_binds_no_terminal_is_refused_before_any_evidence(self):
        """A committed publication is proved by the admission event that published it.

        The premise is a chain of two real runs whose publications are
        real.  Only the nested anchor of the admission event of the run of
        the slot changes, into a null and into another event: the strict
        history does not prove that this publication published that
        terminal, so it refuses the history before a single piece of
        evidence is read and the restored chain is admissible again.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        target = self.target_run()
        anchor = None
        for record in [json.loads(line) for line in
                       journal.read_text().splitlines() if line.strip()]:
            if record.get("action") == "run-admitted" \
                    and (record.get("detail") or {}).get("run_id") == target:
                anchor = (record.get("detail") or {}).get("terminal_anchor")
        self.assertIsInstance(anchor, dict, "the published anchor is an object: %s" % anchor)
        broken = (
            ("a null anchor", None),
            ("an anchor of another event",
             {"event_id": "evt-another-terminal", "sequence": anchor.get("sequence")}),
        )
        try:
            for label, value in broken:
                with self.subTest(anchor=label):
                    self.rewriting_the_detail_of_an_action(
                        "run-admitted", target, "terminal_anchor", value)
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "%s: the broken history is refused: %s" % (label, problems))
                    if value is None:
                        expected = ("REJECTED_JOURNAL_BROKEN: the terminal anchor of an "
                                    "admission event is not an object")
                    else:
                        expected = ("REJECTED_JOURNAL_BROKEN: the terminal anchor of an "
                                    "admission event names another event")
                    self.assertTrue(any(expected in problem for problem in problems),
                                    "%s: the broken anchor is named: %s" % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    journal.write_bytes(original)
                    self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                     "%s: the restored chain is admissible again" % label)
        finally:
            journal.write_bytes(original)

    def test_a_history_whose_no_child_run_is_not_an_identifier_is_refused_before_any_evidence(self):
        """The run of a terminal that never had a child is a real run.

        The premise is a chain with a run that never had a child.  Only the
        run of that historical terminal changes, into a null and into a
        space: the strict history does not hold the run of that run any
        more, so it refuses the history before a single piece of evidence
        is read and the restored chain is admissible again.
        """
        final_path, final_sha, packet_path = self.build_unobserved_exit_chain(
            middle="no_child")
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        try:
            for label, value in (("a null run", None), ("a run of spaces", " ")):
                with self.subTest(run=label):
                    self.rewriting_the_detail_of_an_action(
                        "run-no-child", "chain-run-fail", "run_id", value)
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "%s: the broken history is refused: %s" % (label, problems))
                    self.assertTrue(any("REJECTED_JOURNAL_BROKEN: the run of a no child "
                                        "terminal is not a valid run" in problem
                                        for problem in problems),
                                    "%s: the invalid run is named: %s" % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    journal.write_bytes(original)
                    self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                     "%s: the restored chain is admissible again" % label)
        finally:
            journal.write_bytes(original)

    def test_a_publication_whose_admission_is_another_action_is_refused_before_any_evidence(self):
        """A committed publication is proved by the admission event that published it.

        The premise is a chain of two real runs whose publications are
        real.  Only the action of the admission event of the run of the
        slot changes, into another action that this history already knows:
        the history does not prove that this publication published that
        terminal any more, so it refuses the history before a single piece
        of evidence is read and the restored chain is admissible again.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        target = self.target_run()
        try:
            self.rewriting_the_record_of_an_action(
                "run-admitted", target, "action", "begin-write")
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            self.assertTrue(problems, "the broken history is refused: %s" % problems)
            self.assertTrue(any("REJECTED_UNSTABLE_AUTHORITY: the published slot has not "
                                "exactly one committed admission event" in problem
                                for problem in problems),
                            "the missing proof is named: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no evidence is read below the refusal: %s" % read_paths)
        finally:
            journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_predecessor_of_another_type_is_refused_before_any_evidence(self):
        """The predecessor of a record is a strict head before it is compared.

        The premise is a chain of two real runs whose publications are
        real.  Only the predecessor of the second record changes: its
        sequence becomes the same number of another type, a float and a
        boolean.  The strict history refuses the shape of that predecessor
        before a single piece of evidence is read and the restored chain
        is admissible again.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        second = [record for record in records if record.get("sequence") == 2]
        self.assertEqual(len(second), 1, "the chain has a second record: %s" % records)
        predecessor = dict(second[0].get("previous_head") or {})
        self.assertEqual(predecessor.get("sequence"), 1,
                         "the second record follows the first one: %s" % second)
        try:
            for label, value in (("a float sequence", 1.0), ("a boolean sequence", True)):
                with self.subTest(predecessor=label):
                    broken = dict(predecessor)
                    broken["sequence"] = value
                    self.rewriting_the_predecessor_of_a_record(2, broken)
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "%s: the broken history is refused: %s" % (label, problems))
                    self.assertTrue(any("REJECTED_JOURNAL_BROKEN: the journal predecessor of "
                                        "a record is not a strict head" in problem
                                        for problem in problems),
                                    "%s: the broken predecessor is named: %s"
                                    % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    journal.write_bytes(original)
                    self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                     "%s: the restored chain is admissible again" % label)
        finally:
            journal.write_bytes(original)

    # ------------------------------------------------------------------
    # P052-01: the exits of a terminal are the facts that the run observed
    # ------------------------------------------------------------------

    def test_a_terminal_that_carries_another_exit_is_refused_before_any_evidence(self):
        """The exits of a terminal are the facts that the owner of the run observed.

        The premise is a chain of two real runs whose publications are
        real.  Only the exit of the committed terminal of the run of the
        slot changes, from the observed value to another strict integer:
        the slot still holds the exit that the owner observed, so the
        authority contradicts itself and the checker refuses it before a
        single piece of evidence is read.  The restored chain is
        admissible again.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        target = self.target_run()
        state = json.loads((self.authority_dir() / "state.json").read_text())
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "COMMITTED",
                         "the slot of the chain is published: %s" % state)
        observed = slot.get("recorder_wait_returncode")
        self.assertIsInstance(observed, int,
                              "the slot holds the wait that the run observed: %s" % state)
        try:
            for field, value, named in (
                    ("outer", observed + 1, "another wait than the run observed"),
                    ("inner_exit", observed + 1, "another exit than the run observed")):
                with self.subTest(exit=field):
                    self.rewriting_the_detail_of_an_action(
                        "run-terminal", target, field, value)
                    written = [json.loads(line) for line in
                               journal.read_text().splitlines() if line.strip()]
                    mutated = [record for record in written
                               if record.get("action") == "run-terminal"
                               and (record.get("detail") or {}).get("run_id") == target]
                    self.assertEqual(len(mutated), 1,
                                     "the chain holds one terminal of that run: %s" % written)
                    self.assertEqual((mutated[0].get("detail") or {}).get(field), value,
                                     "the exit really changed: %s" % mutated)
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "the contradictory authority is refused: %s" % problems)
                    # A certified terminal carries the wait that its exit
                    # implies: the producer withdraws the certification when
                    # the two disagree, so the **shape** of the record is
                    # broken and the history is refused before any evidence
                    # of the run is read.
                    self.assertTrue(any("the wait of a terminal event does not carry "
                                        "the exit that it implies" in problem
                                        for problem in problems),
                                    "the exit of the terminal is named (%s): %s"
                                    % (named, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "no evidence is read below the refusal: %s" % read_paths)
                    journal.write_bytes(original)
                    self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                     "the restored chain is admissible again")
        finally:
            journal.write_bytes(original)

    # ------------------------------------------------------------------
    # P052-01: the slot of an open or committed publication carries the
    # strict exits of its run, and they are proved before they are compared
    # ------------------------------------------------------------------

    def change_the_exit_field_of_the_slot(self, mutate):
        """Change one exit field of the slot of the authority.

        The state is rewritten with the slot that the mutation leaves
        behind: the journal, the receipt and every other fact of the runs
        keep their bytes.  The mutation is proved: the field that the case
        planned really changed and the other one did not.
        """
        path = self.authority_dir() / "state.json"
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

    def test_a_published_slot_without_the_exit_of_its_run_is_refused_before_any_evidence(self):
        """A committed publication carries the strict exits of its run.

        The premise is a chain of two real runs whose publications are
        real.  Only one exit field of the slot of the authority changes: it
        is missing, it is null, it is a boolean or it is the same number of
        another type.  The journal and the receipt of the runs keep their
        values, but the slot no longer holds a strict exit, so the
        authority contradicts itself: the checker refuses it before a
        single piece of evidence is read and the restored chain is
        admissible again.

        The slot of that chain holds the exit of a run that was expected to
        fail, so the legal non-zero exit of that run is the positive
        control of this case: it is proved by the chain that is admissible
        before the change.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        path = self.authority_dir() / "state.json"
        # The state of the authority is read as the bytes that it really
        # has: the restore of this case writes those very bytes back and it
        # never re-encodes them.
        original_state_bytes = path.read_bytes()
        state = json.loads(original_state_bytes)
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "COMMITTED",
                         "the slot of the chain is published: %s" % state)
        self.assertEqual(slot.get("inner_exit"), 1,
                         "the slot holds the exit of the run that was expected to fail: %s"
                         % state)
        self.assertEqual(slot.get("recorder_wait_returncode"), 1,
                         "the slot holds the wait of that run: %s" % state)
        broken_exits = (("a missing exit", lambda slot, field: slot.pop(field)),
                        ("a null exit", lambda slot, field: slot.__setitem__(field, None)),
                        ("a boolean exit", lambda slot, field: slot.__setitem__(field, False)),
                        ("a float of the same value",
                         lambda slot, field: slot.__setitem__(field, 1.0)))
        try:
            for field in ("inner_exit", "recorder_wait_returncode"):
                for label, mutate in broken_exits:
                    with self.subTest(field=field, exit=label):
                        original = path.read_bytes()
                        try:
                            changed = self.change_the_exit_field_of_the_slot(
                                lambda slot, f=field, m=mutate: m(slot, f))
                            self.assertEqual(changed, [field],
                                             "exactly one field of the slot changed: %s"
                                             % changed)
                            problems, read_paths = self.check_with_read_probe(
                                final_path, final_sha, packet_path)
                            self.assertTrue(problems,
                                            "%s: the contradictory authority is refused: %s"
                                            % (label, problems))
                            self.assertTrue(any("the slot carries no strict %s" % field
                                                in problem for problem in problems),
                                            "%s: the missing exit of the slot is named: %s"
                                            % (label, problems))
                            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                             "%s: no evidence is read below the refusal: %s"
                                             % (label, read_paths))
                        finally:
                            path.write_bytes(original)
                        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                         "%s: the restored chain is admissible again" % label)
        finally:
            # The state is restored byte for byte: the bytes that this case
            # read are the bytes that it writes back, and the state is never
            # re-encoded on the way out.
            path.write_bytes(original_state_bytes)

    # ------------------------------------------------------------------
    # P055-01 and P055-02: the complete identity of a run and the proof
    # of a committed publication
    # ------------------------------------------------------------------

    def change_the_field_of_the_committed_record(self, action, run_id, field, value):
        """Change one field of one committed record of one run.

        The event id, the sequence, the action and every other field of
        that record stay exactly as they were, so the history is still
        continuous and only the fact under test is broken.  The mutation
        is proved: exactly one record changed.

        A value of _REMOVED removes the key: a key that is not there
        any more is not a fact of another type.  A value of None writes an
        **actual null**, which is a value of the field and not a missing
        key: the two obligations are never merged.
        """
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        changed = []
        for record in records:
            if record.get("action") == action \
                    and (record.get("detail") or {}).get("run_id") == run_id:
                detail = dict(record.get("detail") or {})
                if value is _REMOVED:
                    # A key that is not there any more is not a fact of
                    # another type: the field is removed.
                    detail.pop(field, None)
                else:
                    detail[field] = value
                record["detail"] = detail
                changed.append(record)
        self.assertEqual(len(changed), 1,
                         "the journal holds one %s event of %s: %s"
                         % (action, run_id, records))
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))
        return changed[0]

    def the_committed_record_of_the_run(self, run_id, action):
        """The committed record of one action of one run, as it was committed.

        The identity of a run is a fact of the record and not a table of
        constant values: it is read from the committed journal before any
        mutation, so that a wrong value can always be another value than
        the one that was really committed.
        """
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        targets = [record for record in records
                   if record.get("action") == action
                   and (record.get("detail") or {}).get("run_id") == run_id]
        self.assertEqual(len(targets), 1,
                         "the journal holds exactly one %s event of that run: %s"
                         % (action, records))
        return targets[0]

    def the_bound_record_of_the_run(self, run_id, action):
        """The record that the terminal or the admission of a run is bound to."""
        other = "run-admitted" if action == "run-terminal" else "run-terminal"
        return self.the_committed_record_of_the_run(run_id, other)

    def the_wrong_identity_value(self, field, real, bound):
        """The wrong value of one identity field, of the same legal type.

        The value is never the value that was really committed and never
        the value of the record that it is bound to: the mutation is a
        contradiction and not a copy.  A generation is the next strict
        integer of the real one, because a fixed constant collides with a
        release of that very generation.
        """
        if field == "generation":
            self.assertIsInstance(real, int)
            self.assertNotIsInstance(real, bool)
            value = real + 1
            while value == bound:
                value += 1
            return value
        value = dict(self.the_identity_fields_of_a_run())[field]
        while value == real or value == bound:
            value = value + "!"
        return value

    def change_one_identity_field(self, run_id, action, field, bound=None):
        """Change exactly one identity field of one committed record.

        The wrong value keeps the legal type of the real one and it is
        never the real value, so the mutation is proved before it is
        written: exactly that field differs, the identity of the record
        (its event id and its sequence) is untouched and every other field
        of the detail keeps its value.  The run of the record is the field
        under test itself in that one variant, and it is not required to
        keep its own value there.
        """
        record = self.the_committed_record_of_the_run(run_id, action)
        detail = dict(record.get("detail") or {})
        if bound is None:
            bound = dict((self.the_bound_record_of_the_run(run_id, action).get("detail")
                          or {}))
        real = detail.get(field)
        value = self.the_wrong_identity_value(field, real, bound.get(field))
        self.assertNotEqual(value, real,
                            "%s: the wrong value is another one than the real one" % field)
        self.assertIs(type(value), type(real),
                      "%s: the wrong value keeps the type of the real one" % field)
        changed = self.change_the_field_of_the_committed_record(
            action, run_id, field, value)
        new_detail = changed.get("detail") or {}
        for other in sorted(detail):
            if other == field: continue
            if other == "run_id" and field == "run_id": continue
            self.assertEqual(new_detail.get(other), detail.get(other),
                             "%s: the field %s is untouched" % (field, other))
        self.assertEqual(changed.get("event_id"), record.get("event_id"),
                         "%s: the event id of the record is untouched" % field)
        self.assertEqual(changed.get("sequence"), record.get("sequence"),
                         "%s: the sequence of the record is untouched" % field)
        self.assertEqual(new_detail.get(field), value,
                         "%s: the field really changed" % field)
        return changed, value, real

    def the_identity_fields_of_a_run(self):
        """The seven identity fields and a legal value that is not the one of the run.

        Every value keeps the type that the contract asks for, so the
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
        receipts = str(self.authority_dir() / "receipts")
        run_id = self.target_run()
        return (("a missing receipt path", "receipt", _REMOVED,
                 "the receipt of a admission event is missing"),
                ("a null receipt path", "receipt", None,
                 "the receipt of an admission event names no receipt"),
                ("an empty receipt path", "receipt", "",
                 "the receipt of an admission event names no receipt"),
                ("a receipt path of another type", "receipt", 42,
                 "the receipt of an admission event names no receipt"),
                ("a receipt path that the platform cannot interpret", "receipt",
                 receipts + "/bro\x00ken/" + run_id + ".json",
                 "the receipt of an admission event names a path that the platform "
                 "cannot interpret"),
                ("the receipt of another run", "receipt",
                 receipts + "/" + run_id + "-other.json",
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

    def test_a_published_history_whose_terminal_carries_another_identity_is_refused_before_any_evidence(self):
        """The committed history binds the terminal and the admission of one run.

        The premise is a chain of two real runs whose publications are
        real.  Only one identity field of the committed terminal of the run
        of the slot changes, into another value of its own type: the
        admission no longer carries the identity of the terminal that it
        binds, so the **history** of the authority contradicts itself and
        that is the first refusal of the checker.

        The slot of that authority holds the same identity as the run, but
        the history is read before the slot and the slot comparison is
        therefore **masked** here; this case does not claim to prove it.
        The direct proof of the slot comparison is the open publication of
        the next case, where the authority holds no admission event at all.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        target = self.target_run()
        try:
            for field, _value in self.the_identity_fields_of_a_run():
                with self.subTest(field=field):
                    # Every round starts from the same original bytes: no
                    # round inherits the field that a previous round broke.
                    journal.write_bytes(original)
                    changed, _value, _real = self.change_one_identity_field(
                        target, "run-terminal", field)
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "%s: the contradictory authority is refused: %s"
                                    % (field, problems))
                    named = self.the_history_identity_message(field)
                    self.assertTrue(any(named in problem for problem in problems),
                                    "%s: the history names the identity: %s"
                                    % (field, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (field, read_paths))
            journal.write_bytes(original)
            self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                             "the restored chain is admissible again")
        finally:
            journal.write_bytes(original)

    def test_a_publication_whose_admission_carries_another_identity_is_refused_before_any_evidence(self):
        """The admission carries the complete identity of the run it publishes.

        The premise is a chain of two real runs whose publications are
        real.  Only one identity field of the committed admission event
        changes, into another value of its own type: the proof of the
        publication no longer carries the identity of the terminal that
        it binds, so the checker refuses the history before a single
        piece of evidence is read.  The seven fields are proved one by
        one here and the restored chain is admissible again.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        target = self.target_run()
        try:
            for field, _value in self.the_identity_fields_of_a_run():
                with self.subTest(field=field):
                    # Every round starts from the same original bytes: no
                    # round inherits the field that a previous round broke.
                    journal.write_bytes(original)
                    changed, _value, _real = self.change_one_identity_field(
                        target, "run-admitted", field)
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "%s: the contradictory authority is refused: %s"
                                    % (field, problems))
                    named = self.the_history_identity_message(field, "run-admitted")
                    self.assertTrue(any(named in problem for problem in problems),
                                    "%s: the history names the identity: %s"
                                    % (field, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (field, read_paths))
        finally:
            journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    def test_a_publication_whose_admission_declares_no_real_receipt_is_refused_before_any_evidence(self):
        """The proof of a publication declares the receipt of that run.

        The premise is a chain of two real runs whose publications are
        real.  Only the declaration of the receipt in the committed
        admission event changes: the path is missing, null or of another
        type, or the digest is missing, null, of another type or of a bad
        format.  A proof that does not declare a receipt is not a proof,
        so the checker refuses the history before a single piece of
        evidence is read.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        target = self.target_run()
        try:
            for label, field, value, named in self.the_receipt_declaration_variants():
                with self.subTest(declaration=label):
                    # Every round starts from the same original bytes: no
                    # round inherits the declaration that a previous round
                    # broke.
                    journal.write_bytes(original)
                    # The declaration is broken against the value that was
                    # really committed: the mutation is a contradiction and
                    # not a copy of the real value.
                    real = (self.the_committed_record_of_the_run(target, "run-admitted")
                            .get("detail") or {}).get(field)
                    if value is _REMOVED:
                        self.assertIsNotNone(real,
                                             "%s: the real declaration is there" % label)
                    else:
                        self.assertNotEqual(value, real,
                                            "%s: the new declaration is another one "
                                            "than the real one" % label)
                    changed = self.change_the_field_of_the_committed_record(
                        "run-admitted", target, field, value)
                    detail = changed.get("detail") or {}
                    if value is _REMOVED:
                        self.assertNotIn(field, detail,
                                         "%s: the key is really gone: %s" % (label, detail))
                    else:
                        self.assertEqual(detail.get(field), value,
                                         "%s: the declaration really changed: %s"
                                         % (label, detail))
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "%s: the contradictory authority is refused: %s"
                                    % (label, problems))
                    self.assertTrue(any(named in problem for problem in problems),
                                    "%s: the declaration is named: %s" % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
        finally:
            journal.write_bytes(original)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the restored chain is admissible again")

    # ------------------------------------------------------------------
    # P055-03: an unsettled successor does not take the evidence of the
    # published run before it away
    # ------------------------------------------------------------------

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
                  if field in checker.SLOT_IDENTITY_FIELDS]
        self.assertEqual(set(fields), set(checker.SLOT_IDENTITY_FIELDS),
                         "the six fields of the slot are the ones of the production: %s"
                         % fields)
        self.assertEqual(len(fields), 6,
                         "the slot carries six identity fields: %s" % fields)
        self.assertNotIn("phase", fields,
                         "the slot holds no phase of the run: %s" % fields)
        return fields

    def assert_the_identity_of_the_run_is_the_seven_fields(self):
        """The history and the publication compare the seven fields of the identity.

        The slot layer compares the six fields that the slot holds, but the
        committed history and the publication compare the **complete**
        identity of the run, the phase of the release included.  This
        assertion pins that rule so that it cannot be narrowed silently.
        """
        self.assertEqual(set(checker.RUN_IDENTITY_FIELDS),
                         set(field for field, _value in self.the_identity_fields_of_a_run()),
                         "the history compares the seven fields of the identity: %s"
                         % (checker.RUN_IDENTITY_FIELDS,))

    def the_complete_old_packet(self):
        """The complete old packet of this authority and its frozen bytes.

        The old packet is the complete two slot chain of this project: two
        runs that really published themselves and the packet that carries
        their evidence.  It is verified **before** the successor runs and
        its bytes are frozen: the release that it cites and the packet
        itself never change again, so the verification after the
        successor is the verification of the very same packet.

        The old packet is never rebuilt with fewer requirements and the
        successor is never given evidence of its own.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old packet is admissible before the successor: %s" % problems)
        return {"final_path": final_path, "final_sha": final_sha,
                "packet_path": packet_path, "packet_sha": sha256_of(packet_path)}

    def assert_the_old_packet_is_unchanged(self, old):
        """The old packet and the release that it cites are the very same bytes.

        The successor of the old packet never rewrites them: the check
        after the successor is the check of the same bytes that were
        verified before it.
        """
        self.assertEqual(sha256_of(old["final_path"]), old["final_sha"],
                         "the release of the old packet is unchanged: %s" % old["final_path"])
        self.assertEqual(sha256_of(old["packet_path"]), old["packet_sha"],
                         "the old packet is unchanged: %s" % old["packet_path"])

    def book_a_successor_on_a_later_generation(self, command_id, run_id, basename):
        """Book a successor run on a later generation of the release.

        The rebind writes a **new** release file with a new generation, a
        new allocation, a new capture and a new run id.  The release that
        the old packet cites is another file and it is never touched, so
        the old packet stays the old packet and the successor is a legal
        run of the same authority.
        """
        stage_path = self.root / "L3_CHAIN.json"
        stage_release = json.loads(stage_path.read_text())
        rebound = dict(stage_release)
        rebound["release_id"] = "CHAIN_L3_REBOUND_" + run_id
        rebound["generation"] = int(stage_release["generation"]) + 1
        rebound["capture_allocations"] = list(stage_release["capture_allocations"]) + [
            {"basename": basename, "command_id": command_id, "run_id": run_id,
             "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
             "recorder_directory": str(self.recorder_dir)},
        ]
        path = self.root / ("REBOUND_" + run_id + ".json")
        path.write_text(json.dumps(rebound, indent=2, sort_keys=True))
        digest = sha256_of(path)
        rebind_args = argparse.Namespace(
            release=str(path), expected_release_sha256=digest,
            owner_task=self.owner_task)
        runner.command_rebind(rebind_args)
        return path, digest

    def book_and_run_a_later_ticket(self, command_id, run_id, basename):
        """Book a later ticket on a really higher generation and run it.

        The generation is read from the authority that is in force now, so
        that the new ticket is really newer than the one that is bound.
        The ticket is a **new file** with its own capture and its own
        state root, and the run that follows it really replaces the slot
        of the authority: the old slot becomes a historical one.

        The release that the old packet cites is another file and it is
        never touched.
        """
        authority = self.authority_dir()
        state = json.loads((authority / "state.json").read_text())
        generation = int(state.get("generation") or 0) + 1
        stage_path = self.root / "L3_CHAIN.json"
        stage_release = json.loads(stage_path.read_text())
        later = dict(stage_release)
        later["release_id"] = "CHAIN_L3_LATER_" + run_id
        later["generation"] = generation
        later["state_root"] = str(self.artefact_root.parent / ("later-" + run_id))
        later["capture_allocations"] = list(stage_release["capture_allocations"]) + [
            {"basename": basename, "command_id": command_id, "run_id": run_id,
             "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
             "recorder_directory": str(self.recorder_dir)},
        ]
        path = self.root / ("LATER_" + run_id + ".json")
        path.write_text(json.dumps(later, indent=2, sort_keys=True))
        digest = sha256_of(path)
        rebind_args = argparse.Namespace(
            release=str(path), expected_release_sha256=digest,
            owner_task=self.owner_task)
        runner.command_rebind(rebind_args)
        inner_exit, log_text = self.fake.inner_exit, self.fake.log_text
        self.fake.inner_exit = 0
        self.fake.log_text = "ADMISSION_HELPER_PASS\n"
        try:
            run_args = argparse.Namespace(
                release=str(path), expected_release_sha256=digest,
                owner_task=self.owner_task, command_id=command_id, run_id=run_id)
            payload = runner.command_run(run_args)
        finally:
            self.fake.inner_exit = inner_exit
            self.fake.log_text = log_text
        return path, digest, payload

    def run_the_successor(self, path, digest, command_id, run_id, mode):
        """Run the successor of the old packet; it never publishes.

        The mode says how that run ends: an unsettled resource with an
        exit that cannot be evaluated, a wait of the owner that fails, or
        a receipt that cannot be written.  The run is a real production
        run of the real runner and it is booked on its own ticket.
        """
        args = argparse.Namespace(
            release=str(path), expected_release_sha256=digest,
            owner_task=self.owner_task, command_id=command_id, run_id=run_id)
        inner_exit, log_text = self.fake.inner_exit, self.fake.log_text
        self.fake.inner_exit = 0
        self.fake.log_text = "ADMISSION_HELPER_PASS\n"
        try:
            if mode == "unqualified":
                # The exit that the run observed is not the one that the
                # release expected: the resource really settled, the
                # metadata did not qualify and the run never published.
                self.fake.inner_exit = 7
                return runner.command_run(args)
            if mode == "wait_failed":
                # The wait of the owner fails: the exit of the child was
                # never observed and the resource is never signed clean.
                self.fake.exit_text = "not-a-number\n"
                self.fake.wait_error = OSError(5, "the wait of the child failed")
                try:
                    return runner.command_run(args)
                finally:
                    self.fake.wait_error = None
                    self.fake.exit_text = None
            if mode == "unsettled":
                # The exit cannot be evaluated and the group of the
                # recorder still holds a member.
                self.fake.exit_text = "not-a-number\n"
                try:
                    with mock.patch.object(
                            runner, "scan_group_members",
                            return_value=([{"pid": 555, "state": "S",
                                            "start_ticks": 3}], 0, 0)):
                        return runner.command_run(args)
                finally:
                    self.fake.exit_text = None
            # The open publication: the run qualifies and the receipt of
            # that qualification cannot be written.
            def failing_the_receipt(*args, **kwargs):
                raise OSError(5, "the receipt could not be written")
            with mock.patch.object(runner, "_write_receipt", failing_the_receipt):
                return runner.command_run(args)
        finally:
            self.fake.inner_exit = inner_exit
            self.fake.log_text = log_text

    def assert_the_authority_refuses_every_entry(self, chain,
                                                 reason="UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY"):
        """Every entry of that authority is refused with the reason that holds it.

        The write entry, the next run, the rebind and the late cancel are
        all refused with the reason that holds the responsibility of that
        authority: the resource that never settled, or the receipt that
        was never written.  None of them takes a lease or starts a child.
        """
        args = argparse.Namespace(
            release=str(chain["release_path"]),
            expected_release_sha256=chain["release_sha"],
            owner_task=self.owner_task)
        with self.assertRaises(runner.AdmissionError) as raised:
            runner.command_begin_write(args)
        self.assertEqual(raised.exception.reason, reason,
                         "the write entry is refused: %s" % raised.exception)
        run_args = argparse.Namespace(
            release=str(chain["release_path"]),
            expected_release_sha256=chain["release_sha"],
            owner_task=self.owner_task, command_id="helper0", run_id="chain-run-pass")
        with self.assertRaises(runner.AdmissionError) as raised:
            runner.command_run(run_args)
        self.assertEqual(raised.exception.reason, reason,
                         "the next run is refused: %s" % raised.exception)
        with self.assertRaises(runner.AdmissionError) as raised:
            runner.command_rebind(args)
        self.assertEqual(raised.exception.reason, reason,
                         "the rebind is refused: %s" % raised.exception)
        after = json.loads((self.authority_dir() / "state.json").read_text())
        self.assertIsNone(after.get("write_lease"), "no lease is taken: %s" % after)

    def assert_the_authority_refuses_the_late_cancel(self, chain,
                                                     reason="UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY"):
        """The late cancel of that authority is refused by the reason that holds it.

        A run whose resource never settled is not a terminal that a late
        cancel may be recorded for: the cancel is refused with the reason
        of the resource that holds the responsibility.
        """
        cancel_args = argparse.Namespace(
            release=str(chain["release_path"]),
            expected_release_sha256=chain["release_sha"],
            owner_task=self.owner_task, run_id=chain["run_id"])
        with self.assertRaises(runner.AdmissionError) as raised:
            runner.command_request_cancel(cancel_args)
        self.assertEqual(raised.exception.reason, reason,
                         "the late cancel is refused: %s" % raised.exception)

    def assert_the_successor_never_published(self, run_id):
        """The successor of the old packet has no receipt and no admission.

        The run never qualified, so it never published: the history of the
        authority holds its terminal and no admission event, and the
        receipts of the authority hold nothing of it.
        """
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        admitted = [record for record in records
                    if record.get("action") == "run-admitted"
                    and (record.get("detail") or {}).get("run_id") == run_id]
        self.assertEqual(admitted, [],
                         "the successor never published itself: %s" % records)
        receipts = Path(self.artefact_root) / "receipts"
        self.assertFalse((receipts / (run_id + ".json")).exists(),
                         "the successor has no receipt: %s"
                         % sorted(os.listdir(receipts)))

    def test_a_published_run_stays_verifiable_after_an_unsettled_successor(self):
        """An unsettled successor does not take the evidence of the old packet away.

        The premise is the complete old packet of this project: two runs
        that really published themselves and the packet that carries their
        evidence.  That packet is verified and its bytes are frozen before
        the successor runs.

        The successor is a new run of the same authority, booked on a
        later generation of the release with its own allocation, its own
        capture and its own run id: it returned a child whose exit cannot
        be evaluated while the recorder still holds a live group member.
        It never qualified, it reports that honestly, and the old packet
        is still verified afterwards.

        The responsibility of the successor does not move: it has no
        receipt and no admission event, and every entry of that authority
        is refused with the reason of the resource that holds it.
        """
        old = self.the_complete_old_packet()
        path, digest = self.book_a_successor_on_a_later_generation(
            "helper0", "chain-run-successor", "chain-successor-001")
        payload = self.run_the_successor(path, digest, "helper0",
                                         "chain-run-successor", "unsettled")
        self.assertNotEqual(payload.get("admission"), "READY",
                            "the successor is not published: %s" % payload)
        self.assertEqual(payload.get("resource_status"), "DIRTY",
                         "the resource of the successor is not settled: %s" % payload)
        self.assertIs(payload.get("metadata_ok"), False,
                      "the successor never qualified: %s" % payload)
        self.assert_the_successor_never_published("chain-run-successor")
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        unsettled = [record for record in records if record.get("action") == "run-terminal"
                     and (record.get("detail") or {}).get("run_id") == "chain-run-successor"]
        self.assertEqual(len(unsettled), 1,
                         "the successor has a terminal of its own: %s" % records)
        detail = unsettled[0].get("detail") or {}
        self.assertIsNone(detail.get("inner_exit"),
                           "the exit of the successor was never observed: %s" % detail)
        self.assertEqual(detail.get("resource_status"), "DIRTY",
                         "the resource of the successor is not settled: %s" % detail)
        self.assertIs(detail.get("metadata_ok"), False,
                      "the successor never qualified: %s" % detail)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        self.assertEqual(state.get("admission"), "BLOCKED",
                         "the authority is blocked by the resource: %s" % state)
        self.assertEqual(state.get("blocked_reason"), "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                         "the reason of the successor holds the responsibility: %s" % state)
        self.assert_the_old_packet_is_unchanged(old)
        problems = checker.check(old["final_path"], old["final_sha"], old["packet_path"])
        self.assertEqual(problems, [],
                         "the old packet is still verified: %s" % problems)
        self.assert_the_authority_refuses_every_entry(
            {"release_path": path, "release_sha": digest, "run_id": "chain-run-successor"})
        self.assert_the_authority_refuses_the_late_cancel(
            {"release_path": path, "release_sha": digest, "run_id": "chain-run-successor"})

    def test_a_published_run_stays_verifiable_after_a_wait_that_failed(self):
        """A successor whose wait failed does not take the evidence of the old packet away.

        The premise is the complete old packet of this project, verified
        and frozen before the successor runs.

        The successor is a new run of the same authority, booked on a later
        generation of the release with its own allocation, its own capture
        and its own run id: it returned a child and the wait of the owner
        failed, so the exit was never observed and the resource was never
        signed clean.  It never qualified and it reports that honestly,
        and the old packet is still verified afterwards.

        The responsibility of the successor does not move: it has no
        receipt and no admission event, and every entry of that authority
        is refused with the reason of the resource that holds it.
        """
        old = self.the_complete_old_packet()
        path, digest = self.book_a_successor_on_a_later_generation(
            "helper0", "chain-run-waited", "chain-waited-001")
        payload = self.run_the_successor(path, digest, "helper0",
                                         "chain-run-waited", "wait_failed")
        self.assertNotEqual(payload.get("admission"), "READY",
                            "the successor is not published: %s" % payload)
        self.assertIsNone(payload.get("recorder_wait_returncode"),
                          "the wait of the successor failed: %s" % payload)
        self.assertEqual(payload.get("resource_status"), "UNKNOWN",
                         "the resource of the successor is not settled: %s" % payload)
        self.assertIs(payload.get("metadata_ok"), False,
                      "the successor never qualified: %s" % payload)
        self.assert_the_successor_never_published("chain-run-waited")
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        unsettled = [record for record in records if record.get("action") == "run-terminal"
                     and (record.get("detail") or {}).get("run_id") == "chain-run-waited"]
        self.assertEqual(len(unsettled), 1,
                         "the successor has a terminal of its own: %s" % records)
        detail = unsettled[0].get("detail") or {}
        self.assertIsNone(detail.get("inner_exit"),
                           "the exit of the successor was never observed: %s" % detail)
        self.assertIsNone(detail.get("outer"),
                          "the wait of the successor failed: %s" % detail)
        self.assertEqual(detail.get("resource_status"), "UNKNOWN",
                         "the resource of the successor is not settled: %s" % detail)
        self.assertIs(detail.get("metadata_ok"), False,
                      "the successor never qualified: %s" % detail)
        self.assert_the_old_packet_is_unchanged(old)
        problems = checker.check(old["final_path"], old["final_sha"], old["packet_path"])
        self.assertEqual(problems, [],
                         "the old packet is still verified: %s" % problems)
        self.assert_the_authority_refuses_every_entry(
            {"release_path": path, "release_sha": digest, "run_id": "chain-run-waited"})
        self.assert_the_authority_refuses_the_late_cancel(
            {"release_path": path, "release_sha": digest, "run_id": "chain-run-waited"})

    def test_an_open_publication_whose_terminal_carries_another_identity_is_refused_before_any_evidence(self):
        """An open publication binds its slot to the terminal of the run.

        The premise is the complete old packet of this project, verified
        and frozen before the successor runs.

        The successor is a new run of the same authority, booked on a
        later generation of the release: it really qualified and the
        receipt of that qualification could not be written, so the slot of
        that run stays open with the terminal that it anchors and the
        authority holds **no admission event** for it.

        Only one identity field of that committed terminal changes, into
        another value of its own type: the slot still holds the identity
        of the run, so the anchor of the slot is the first refusal of
        the checker.  With no admission event in the history nothing else
        can refuse it first, so this is the direct proof of the slot
        comparison.  The restored chain is admissible again.
        """
        old = self.the_complete_old_packet()
        path, digest = self.book_a_successor_on_a_later_generation(
            "helper0", "chain-run-open", "chain-open-001")
        payload = self.run_the_successor(path, digest, "helper0",
                                         "chain-run-open", "open_publication")
        receipt_error = payload.get("receipt_error") or {}
        self.assertEqual(receipt_error.get("reason"), "OSError",
                         "the receipt failed with the injected error: %s" % receipt_error)
        self.assertIn("Errno 5", str(receipt_error.get("detail")),
                      "the errno of the injected error is kept: %s" % receipt_error)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        self.assertEqual((state.get("slot") or {}).get("publication"), "PENDING",
                         "the publication of the slot stays open: %s" % state)
        self.assertEqual(state.get("blocked_reason"), "RECEIPT_PENDING",
                         "the reason of the authority is the receipt: %s" % state)
        self.assert_the_successor_never_published("chain-run-open")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        target = "chain-run-open"
        # The identity of the run is still the seven fields at the history
        # and at the publication; only the slot holds six of them.
        self.assert_the_identity_of_the_run_is_the_seven_fields()
        # The slot of the authority is the record that the terminal of
        # that run is compared with: it holds the same six fields.
        slot_detail = dict(state.get("slot") or {})
        for field in self.the_slot_identity_fields_of_a_run():
            with self.subTest(field=field):
                # Every round starts from the same original bytes: no round
                # inherits the field that a previous round broke.
                journal.write_bytes(original)
                try:
                    changed, _value, _real = self.change_one_identity_field(
                        target, "run-terminal", field, bound=slot_detail)
                    problems, read_paths = self.check_with_read_probe(
                        old["final_path"], old["final_sha"], old["packet_path"])
                    self.assertTrue(problems,
                                    "%s: the contradictory authority is refused: %s"
                                    % (field, problems))
                    self.assertTrue(any("the %s of the terminal that the published slot "
                                        "binds does not match the run" % field in problem
                                        for problem in problems),
                                    "%s: the anchor of the slot names the identity: %s"
                                    % (field, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (field, read_paths))
                finally:
                    # The journal of the authority is restored byte for byte
                    # after every round.
                    journal.write_bytes(original)
                # The restored authority is the open publication that it
                # was: the old packet is admissible again and the history
                # holds no contradiction.
                problems = checker.check(old["final_path"], old["final_sha"],
                                         old["packet_path"])
                self.assertEqual(problems, [],
                                 "%s: the restored chain is admissible again: %s"
                                 % (field, problems))
                restored = json.loads((self.authority_dir() / "state.json").read_text())
                self.assertEqual((restored.get("slot") or {}).get("publication"), "PENDING",
                                 "%s: the restored publication stays open: %s"
                                 % (field, restored))
                self.assertEqual(restored.get("blocked_reason"), "RECEIPT_PENDING",
                                 "%s: the restored reason is the receipt: %s"
                                 % (field, restored))
        self.assert_the_old_packet_is_unchanged(old)
        self.assert_the_authority_refuses_every_entry(
            {"release_path": path, "release_sha": digest, "run_id": "chain-run-open"},
            reason="RECEIPT_PENDING")

    # ------------------------------------------------------------------
    # P060: the intrinsic shape of a run, an interpretable receipt
    # declaration and the observation that the slot and the terminal
    # hold together
    # ------------------------------------------------------------------

    def the_phase_of_a_committed_run(self, run_id, action):
        """The phase that a committed record of a run really carries."""
        detail = (self.the_committed_record_of_the_run(run_id, action)
                  .get("detail") or {})
        self.assertEqual(detail.get("phase"), "TOOL_RUNTIME",
                         "the phase of the run is the phase of the release: %s" % detail)
        return detail.get("phase")

    def break_the_phase_of_the_records_of_a_run(self, run_id, actions, value):
        """Break the phase of the named records of one run.

        The mutation is proved: exactly the named records of that run
        changed, every other field of their detail keeps its value and
        the identity of the records (their event id and their sequence)
        is untouched.  The same value goes into every one of them, so
        the records still agree with each other and only the **shape** of
        the run can refuse them.
        """
        journal = self.authority_dir() / "journal.jsonl"
        records = [json.loads(line) for line in
                   journal.read_text().splitlines() if line.strip()]
        touched = []
        for record in records:
            if record.get("action") not in actions:
                continue
            detail = dict(record.get("detail") or {})
            if detail.get("run_id") != run_id:
                continue
            before = dict(detail)
            detail["phase"] = value
            record["detail"] = detail
            for other in sorted(before):
                if other == "phase":
                    continue
                self.assertEqual(detail.get(other), before.get(other),
                                 "%s: the field %s is untouched" % (record.get("action"), other))
            self.assertNotEqual(detail.get("phase"), before.get("phase"),
                                "%s: the phase is another one than the real one"
                                % record.get("action"))
            touched.append(record.get("action"))
        self.assertEqual(sorted(touched), sorted(actions),
                         "the named records of that run really changed: %s" % touched)
        journal.write_text("".join(
            json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
            for record in records))
        return touched

    def test_a_committed_chain_whose_two_records_carry_the_same_illegal_phase_is_refused(self):
        """A phase that the runner never produces is refused by its own shape.

        The premise is the complete two run chain: both publications are
        real and every record of the history carries the phase of the
        release.  Only the phase of the terminal **and** of the admission
        of the last run change, into the same phase that the runner never
        produces: the two records still agree with each other, so the
        relation between them proves nothing, and only the shape of the
        run can refuse it.

        The refusal is the first one of the checker and no piece of
        evidence is read below it.  The restored chain is admissible
        again and it still carries a history that a rebind may bind a new
        generation to: the shape gate refuses the illegal phase and
        nothing else.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        target = self.target_run()
        try:
            for label, value in (("the phase of the bootstrap observer", "BOOTSTRAP_CODE"),
                                 ("another phase that the runner never produces",
                                  "OTHER_PHASE")):
                with self.subTest(phase=label):
                    journal.write_bytes(original)
                    self.the_phase_of_a_committed_run(target, "run-terminal")
                    self.the_phase_of_a_committed_run(target, "run-admitted")
                    self.break_the_phase_of_the_records_of_a_run(
                        target, ("run-terminal", "run-admitted"), value)
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "%s: the contradictory authority is refused: %s"
                                    % (label, problems))
                    named = ("REJECTED_JOURNAL_BROKEN: the phase of a terminal event "
                             "is not a phase that the runner produces")
                    self.assertTrue(any(named in problem for problem in problems),
                                    "%s: the shape of the run is named: %s"
                                    % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    journal.write_bytes(original)
                    self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                     "%s: the restored chain is admissible again" % label)
        finally:
            journal.write_bytes(original)
        # The positive control: the old history still carries a binding
        # that a new generation may be bound to.  The shape gate refuses
        # the illegal phase and nothing else.
        path, digest = self.book_a_successor_on_a_later_generation(
            "helper0", "chain-run-rebound", "chain-rebound-001")
        self.assertTrue(path.is_file(),
                        "the rebind of the restored history wrote its release: %s" % path)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        self.assertEqual(state.get("bound_release_sha256"), digest,
                         "the authority is bound to the new generation: %s" % state)

    def test_an_open_publication_whose_terminal_carries_an_illegal_phase_is_refused_before_any_evidence(self):
        """The phase of a run is a fact of the run itself.

        The premise is the complete old packet of this project, verified
        and frozen before the successor runs.  The successor really
        qualified and the receipt of that qualification could not be
        written, so the slot of that run stays open and the authority
        holds **no admission event** for it: nothing else can compare the
        terminal of that run with another record.

        Only the phase of the committed terminal of that run changes,
        into a phase that the runner never produces.  The phase is proved
        without reading any release, so the history is broken before
        anything else is read: no piece of evidence is read below that
        refusal and the restored chain is admissible again.
        """
        old = self.the_complete_old_packet()
        path, digest = self.book_a_successor_on_a_later_generation(
            "helper0", "chain-run-open", "chain-open-001")
        payload = self.run_the_successor(path, digest, "helper0",
                                         "chain-run-open", "open_publication")
        receipt_error = payload.get("receipt_error") or {}
        self.assertEqual(receipt_error.get("reason"), "OSError",
                         "the receipt failed with the injected error: %s" % receipt_error)
        self.assert_the_successor_never_published("chain-run-open")
        layout = self.chain_evidence_layout()
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        target = "chain-run-open"
        try:
            for label, value in (("the phase of the bootstrap observer", "BOOTSTRAP_CODE"),
                                 ("another phase that the runner never produces",
                                  "OTHER_PHASE"),
                                 ("a phase of another type", 42)):
                with self.subTest(phase=label):
                    journal.write_bytes(original)
                    self.the_phase_of_a_committed_run(target, "run-terminal")
                    self.break_the_phase_of_the_records_of_a_run(
                        target, ("run-terminal",), value)
                    problems, read_paths = self.check_with_read_probe(
                        old["final_path"], old["final_sha"], old["packet_path"])
                    self.assertTrue(problems,
                                    "%s: the contradictory authority is refused: %s"
                                    % (label, problems))
                    named = ("REJECTED_JOURNAL_BROKEN: the phase of a terminal event "
                             "is not a phase that the runner produces")
                    self.assertTrue(any(named in problem for problem in problems),
                                    "%s: the shape of the run is named: %s"
                                    % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    journal.write_bytes(original)
                    self.assertEqual(checker.check(old["final_path"], old["final_sha"],
                                                    old["packet_path"]), [],
                                     "%s: the restored chain is admissible again" % label)
        finally:
            journal.write_bytes(original)
        self.assert_the_old_packet_is_unchanged(old)

    def test_an_unsettled_successor_whose_terminal_contradicts_its_slot_is_refused(self):
        """The slot of an unsettled run holds the same observation as its terminal.

        The premise is the complete old packet of this project, verified
        and frozen before the successor runs, and a successor that never
        qualified: the group of the recorder still holds a member, so the
        resource of the run is DIRTY, the slot of the authority is UNKNOWN
        with the publication NONE and the committed terminal reports the
        very same resource.

        Only the journal changes: the resource of the terminal becomes
        CLEAN, which is a legal shape on its own, or the wait that was
        really observed becomes another legal integer.  The slot holds
        the observation of the owner and the committed terminal holds the
        same one, so a terminal that claims another resource or another
        wait contradicts the slot that it anchors.  The checker refuses
        the contradiction before a single piece of evidence is read.

        The responsibility does not move: the successor still has no
        receipt and no admission event, the old packet is still verified
        after the real bytes are back and every entry of that authority
        stays refused with the reason of the resource that holds it.
        """
        old = self.the_complete_old_packet()
        path, digest = self.book_a_successor_on_a_later_generation(
            "helper0", "chain-run-successor", "chain-successor-001")
        payload = self.run_the_successor(path, digest, "helper0",
                                         "chain-run-successor", "unsettled")
        self.assertEqual(payload.get("resource_status"), "DIRTY",
                         "the resource of the successor is not settled: %s" % payload)
        self.assert_the_successor_never_published("chain-run-successor")
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        records = [json.loads(line) for line in
                   original.decode("utf-8").splitlines() if line.strip()]
        terminal = [record for record in records
                    if record.get("action") == "run-terminal"
                    and (record.get("detail") or {}).get("run_id") == "chain-run-successor"]
        self.assertEqual(len(terminal), 1,
                         "the successor has a terminal of its own: %s" % records)
        detail = terminal[0].get("detail") or {}
        self.assertEqual(detail.get("resource_status"), "DIRTY",
                         "the terminal holds the resource of the run: %s" % detail)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("resource_status"), "DIRTY",
                         "the slot holds the resource of the run: %s" % state)
        self.assertEqual(slot.get("recorder_wait_returncode"), detail.get("outer"),
                         "the slot holds the wait of the run: %s" % state)
        layout = self.chain_evidence_layout()
        variants = (
            ("the resource of the terminal", "resource_status", "CLEAN",
             "REJECTED_UNSTABLE_AUTHORITY: the resource_status of the slot that the "
             "terminal binds contradicts the terminal that it binds"),
            ("the wait of the terminal", "outer", 5,
             "REJECTED_UNSTABLE_AUTHORITY: the recorder_wait_returncode of the slot "
             "that the terminal binds contradicts the terminal that it binds"),
        )
        try:
            for label, field, value, named in variants:
                with self.subTest(observation=label):
                    journal.write_bytes(original)
                    broken = [json.loads(line) for line in
                              original.decode("utf-8").splitlines() if line.strip()]
                    touched = 0
                    for record in broken:
                        if record.get("action") == "run-terminal" \
                                and (record.get("detail") or {}).get("run_id") \
                                == "chain-run-successor":
                            new_detail = dict(record.get("detail") or {})
                            before = dict(new_detail)
                            new_detail[field] = value
                            record["detail"] = new_detail
                            for other in sorted(before):
                                if other == field:
                                    continue
                                self.assertEqual(new_detail.get(other), before.get(other),
                                                 "%s: the field %s is untouched"
                                                 % (label, other))
                            self.assertNotEqual(new_detail.get(field), before.get(field),
                                                "%s: the observation is another one than "
                                                "the real one" % label)
                            touched += 1
                    self.assertEqual(touched, 1,
                                     "%s: exactly one terminal of the successor changed"
                                     % label)
                    journal.write_text("".join(
                        json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                        for record in broken))
                    problems, read_paths = self.check_with_read_probe(
                        old["final_path"], old["final_sha"], old["packet_path"])
                    self.assertTrue(problems,
                                    "%s: the contradictory authority is refused: %s"
                                    % (label, problems))
                    self.assertTrue(any(named in problem for problem in problems),
                                    "%s: the contradiction is named: %s"
                                    % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    journal.write_bytes(original)
                    self.assertEqual(checker.check(old["final_path"], old["final_sha"],
                                                    old["packet_path"]), [],
                                     "%s: the restored chain is admissible again" % label)
        finally:
            journal.write_bytes(original)
        self.assert_the_successor_never_published("chain-run-successor")
        self.assert_the_old_packet_is_unchanged(old)
        problems = checker.check(old["final_path"], old["final_sha"], old["packet_path"])
        self.assertEqual(problems, [],
                         "the old packet is still verified: %s" % problems)
        self.assert_the_authority_refuses_every_entry(
            {"release_path": path, "release_sha": digest, "run_id": "chain-run-successor"})
        self.assert_the_authority_refuses_the_late_cancel(
            {"release_path": path, "release_sha": digest, "run_id": "chain-run-successor"})

    # ------------------------------------------------------------------
    # P062-01 and P062-02: the anchor of a finished slot and the
    # certified exits of a run
    # ------------------------------------------------------------------

    def test_an_unsettled_successor_whose_anchor_claims_no_child_is_refused(self):
        """The anchor of a slot and the child fact of that slot are one fact.

        The premise is the complete old packet of this project, verified
        and frozen before the successor runs, and a successor that never
        qualified: the group of the recorder still holds a member, so the
        resource of the run is DIRTY, the slot of the authority is UNKNOWN
        with the publication NONE, and the terminal that the slot anchors
        is the terminal of that very run.

        Only the action of the anchored journal event changes, into the
        action of a run that never had a child: the slot still holds the
        resource of a run that really had one, so the two contradict each
        other and the history is broken.  Both ends refuse it before a
        single piece of evidence is read, the responsibility of the
        successor and the blocking of its write entries stay exactly as
        they were, and the restored bytes make the old packet admissible
        again.
        """
        old = self.the_complete_old_packet()
        path, digest = self.book_a_successor_on_a_later_generation(
            "helper0", "chain-run-successor", "chain-successor-001")
        payload = self.run_the_successor(path, digest, "helper0",
                                         "chain-run-successor", "unsettled")
        self.assertEqual(payload.get("resource_status"), "DIRTY",
                         "the resource of the successor is not settled: %s" % payload)
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        state_path = self.authority_dir() / "state.json"
        original_state = state_path.read_bytes()
        state = json.loads(original_state.decode("utf-8"))
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "NONE",
                         "the successor never published: %s" % state)
        self.assertEqual(slot.get("resource_status"), "DIRTY",
                         "the slot holds the resource of the successor: %s" % state)
        anchor = slot.get("terminal") or {}
        self.assertTrue(anchor.get("event_id"),
                        "the successor holds the anchor of its terminal: %s" % state)
        try:
            # Only the action of the anchored event changes: its detail,
            # its event id, its sequence and the slot of the authority keep
            # their values.
            records = [json.loads(line) for line in
                       original.decode("utf-8").splitlines() if line.strip()]
            touched = 0
            for record in records:
                if record.get("event_id") != anchor.get("event_id"):
                    continue
                self.assertEqual(record.get("action"), "run-terminal",
                                 "the anchored event is the terminal of the run: %s" % record)
                record["action"] = "run-no-child"
                touched += 1
            self.assertEqual(touched, 1,
                             "exactly the anchored event changed: %s" % records)
            journal.write_text("".join(
                json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                for record in records))
            layout = self.chain_evidence_layout()
            problems, read_paths = self.check_with_read_probe(
                old["final_path"], old["final_sha"], old["packet_path"])
            self.assertTrue(problems,
                            "the contradictory authority is refused: %s" % problems)
            self.assertTrue(any("REJECTED_UNSTABLE_AUTHORITY: the slot terminal anchor "
                                "does not name the terminal of the run" in problem
                                for problem in problems),
                            "the anchor is refused: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no evidence is read below the refusal: %s" % read_paths)
            # The runner reads the same history and refuses it too.
            status = runner.command_status(argparse.Namespace(
                release=str(path), expected_release_sha256=digest,
                owner_task=self.owner_task))
            self.assertNotEqual(status.get("admission"), "READY",
                                "the authority is not proven: %s" % status)
            self.assertTrue(any("the slot terminal anchor does not name the terminal "
                                "of the run" in problem
                                for problem in (status.get("history_problems") or [])),
                            "the anchor is refused by the runner too: %s" % status)
            # The responsibility of the successor does not move: it has no
            # receipt and no admission event and every entry of that
            # authority is still refused by the resource that holds it.
            self.assert_the_successor_never_published("chain-run-successor")
            self.assert_the_authority_refuses_every_entry(
                {"release_path": path, "release_sha": digest,
                 "run_id": "chain-run-successor"})
            self.assert_the_authority_refuses_the_late_cancel(
                {"release_path": path, "release_sha": digest,
                 "run_id": "chain-run-successor"})
        finally:
            journal.write_bytes(original)
        # The state of the authority was never touched by the mutation: it
        # is a journal event that changed and the state is restored to the
        # very bytes of the premise.
        self.assertEqual(state_path.read_bytes(), original_state,
                         "the state of the authority is unchanged")
        problems = checker.check(old["final_path"], old["final_sha"], old["packet_path"])
        self.assertEqual(problems, [],
                         "the restored chain is admissible again: %s" % problems)
        self.assert_the_old_packet_is_unchanged(old)

    def test_a_certified_terminal_that_is_no_longer_the_slot_contradicts_its_exit(self):
        """A certified terminal keeps the wait that its exit implies.

        The premise is the complete two run chain: both publications are
        real and both terminals are certified.  The current slot of the
        authority is the terminal of the **second** run, so the terminal of
        the first run is a historical one.

        Only the wait of that historical terminal changes, from the
        observed zero to another strict integer, while its exit, its
        resource, its certification, its anchor, its identity and its
        receipt stay: the producer reads the wait of the child and
        withdraws the certification when the two disagree, so that
        terminal is a fact that the producer never produced.

        The history is broken and both ends refuse it: the runner's status
        reports it and a real write entry advances neither the journal nor
        the head, and the checker refuses the history before a single
        piece of evidence is read.  The refusal does not depend on what
        the packet consumes: the complete two slot packet of the chain
        and a **separate** legal declaration that requires only the other
        run are refused the same way.  The restored bytes make both of
        them admissible again and none of the four files was rewritten.
        """
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass",
              "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        # A **separate** declaration for the other run only: it has its own
        # final release, its own complete required evidence and its own
        # packet, and it never touches the pair of the chain.  It is a
        # legal declaration and not a packet with a missing item: the
        # binding of that final release requires exactly the slot of that
        # run and the packet carries exactly that evidence.  It is
        # verified and frozen **before** the mutation.
        one_run_path, one_run_sha, one_run_packet = self.build_final(
            stage_path, stage_sha,
            [(fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)],
            final_name="FINAL_CHAIN_ONE_RUN.json",
            packet_name="PACKET_CHAIN_ONE_RUN.json",
            required_slots=("L3_EXPECTED_FAILURE",))
        self.assertEqual(checker.check(one_run_path, one_run_sha, one_run_packet), [],
                         "the one run declaration is admissible before the change")
        # The bytes of all four files are frozen before the mutation.
        frozen = {
            "final": sha256_of(final_path),
            "packet": sha256_of(packet_path),
            "one_run_final": sha256_of(one_run_path),
            "one_run_packet": sha256_of(one_run_packet),
        }
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        state = json.loads((self.authority_dir() / "state.json").read_text())
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("run_id"), "chain-run-fail",
                         "the current slot is the terminal of the second run: %s" % state)
        layout = self.chain_evidence_layout()
        try:
            # Only the wait of the terminal of the **first** run changes:
            # the historical terminal is not the terminal of the current
            # slot any more.
            records = [json.loads(line) for line in
                       original.decode("utf-8").splitlines() if line.strip()]
            touched = 0
            for record in records:
                if record.get("action") != "run-terminal":
                    continue
                detail = dict(record.get("detail") or {})
                if detail.get("run_id") != "chain-run-pass":
                    continue
                self.assertEqual(detail.get("outer"), 0,
                                 "the terminal holds the wait that the run observed: %s" % detail)
                self.assertEqual(detail.get("inner_exit"), 0,
                                 "the terminal holds the exit that the run observed: %s" % detail)
                self.assertIs(detail.get("metadata_ok"), True,
                              "the terminal of that run was certified: %s" % detail)
                detail["outer"] = 1
                record["detail"] = detail
                touched += 1
            self.assertEqual(touched, 1,
                             "exactly the terminal of the first run changed: %s" % records)
            journal.write_text("".join(
                json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                for record in records))
            # The refusal does not depend on what the packet consumes: the
            # complete two slot packet and the separate one run packet are
            # both refused the same way and neither of them reads a byte of
            # evidence.
            for label, packet_args in (
                    ("the complete two slot packet",
                     (final_path, final_sha, packet_path)),
                    ("the separate one run packet",
                     (one_run_path, one_run_sha, one_run_packet))):
                problems, read_paths = self.check_with_read_probe(*packet_args)
                self.assertTrue(problems,
                                "%s: the contradictory history is refused: %s"
                                % (label, problems))
                self.assertTrue(any("REJECTED_JOURNAL_BROKEN: the wait of a terminal event "
                                    "does not carry the exit that it implies" in problem
                                    for problem in problems),
                                "%s: the wait of the terminal is named: %s" % (label, problems))
                self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                 "%s: no evidence is read below the refusal: %s"
                                 % (label, read_paths))
            # The runner reads the same history and refuses it, and a real
            # write entry advances neither the journal nor the head.
            status = runner.command_status(argparse.Namespace(
                release=str(stage_path), expected_release_sha256=stage_sha,
                owner_task=self.owner_task))
            self.assertNotEqual(status.get("admission"), "READY",
                                "the authority is not proven: %s" % status)
            self.assertTrue(any("the wait of a terminal event does not carry the exit "
                                "that it implies" in problem
                                for problem in (status.get("history_problems") or [])),
                            "the wait of the terminal is named: %s" % status)
            state_before = json.loads((self.authority_dir() / "state.json").read_text())
            journal_before = journal.read_bytes()
            with self.assertRaises(runner.AdmissionError) as raised:
                runner.command_begin_write(argparse.Namespace(
                    release=str(stage_path), expected_release_sha256=stage_sha,
                    owner_task=self.owner_task))
            self.assertEqual(raised.exception.reason, "JOURNAL_HISTORY_UNRESOLVED",
                             "the broken history refuses the write entry: %s"
                             % raised.exception)
            self.assertEqual(journal.read_bytes(), journal_before,
                             "the refused write entry wrote no journal byte")
            self.assertEqual(json.loads((self.authority_dir() / "state.json").read_text())
                             .get("committed_head"), state_before.get("committed_head"),
                             "the refused write entry advanced no head")
            after_state = json.loads((self.authority_dir() / "state.json").read_text())
            self.assertIsNone(after_state.get("write_lease"),
                              "the refused write entry took no lease: %s" % after_state)
        finally:
            journal.write_bytes(original)
        # The restored chain is admissible again and **none** of the four
        # files of the declarations was rewritten: the complete two slot
        # pair of the chain and the separate one run pair keep their bytes.
        self.assertEqual(sha256_of(final_path), frozen["final"],
                         "the final release of the chain is unchanged")
        self.assertEqual(sha256_of(packet_path), frozen["packet"],
                         "the packet of the chain is unchanged")
        self.assertEqual(sha256_of(one_run_path), frozen["one_run_final"],
                         "the final release of the one run declaration is unchanged")
        self.assertEqual(sha256_of(one_run_packet), frozen["one_run_packet"],
                         "the packet of the one run declaration is unchanged")
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the restored chain is admissible again: %s" % problems)
        problems = checker.check(one_run_path, one_run_sha, one_run_packet)
        self.assertEqual(problems, [],
                         "the restored one run declaration is admissible again: %s" % problems)

    # ------------------------------------------------------------------
    # P063: the anchor of a run that really closed and the reference of
    # every committed late cancellation
    # ------------------------------------------------------------------

    def test_a_committed_unsettled_successor_whose_anchor_is_lost_is_refused(self):
        """A run that really closed keeps the anchor of the terminal it committed.

        The premise is the complete old packet of this project, verified and
        frozen before the successor runs, and a successor that never
        qualified: the group of the recorder still holds a member, so the
        resource of the run is DIRTY, the slot of the authority is UNKNOWN
        with the publication NONE, and the terminal of that run **is
        committed** with its own anchor in that slot.

        Only the anchor of the slot is removed: the terminal of the run is
        really committed in the same proven prefix, so the slot of a run
        that closed must name it.  Both ends refuse it: the status names
        the missing anchor and the checker refuses the history before a
        single piece of evidence is read.

        The responsibility of the successor does not move: it has no
        receipt and no admission event and every entry of that authority
        is still refused by the resource that holds it.  The restored
        bytes make the old packet admissible again.
        """
        old = self.the_complete_old_packet()
        path, digest = self.book_a_successor_on_a_later_generation(
            "helper0", "chain-run-successor", "chain-successor-001")
        payload = self.run_the_successor(path, digest, "helper0",
                                         "chain-run-successor", "unsettled")
        self.assertEqual(payload.get("resource_status"), "DIRTY",
                         "the resource of the successor is not settled: %s" % payload)
        state_path = self.authority_dir() / "state.json"
        original_state = state_path.read_bytes()
        state = json.loads(original_state.decode("utf-8"))
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "NONE",
                         "the successor never published: %s" % state)
        self.assertEqual(slot.get("phase"), "UNKNOWN",
                         "the slot keeps the unsettled resource: %s" % state)
        anchor = slot.get("terminal") or {}
        self.assertTrue(anchor.get("event_id"),
                        "the successor holds the anchor of its terminal: %s" % state)
        # The positive control: the committed terminal and the anchor of
        # that slot agree and the authority reports the resource, not a
        # missing anchor.
        status = runner.command_status(argparse.Namespace(
            release=str(path), expected_release_sha256=digest,
            owner_task=self.owner_task))
        self.assertEqual(status.get("admission"), "BLOCKED",
                         "the authority is blocked by the resource: %s" % status)
        self.assertFalse(any("the anchor of its terminal" in problem
                             for problem in (status.get("history_problems") or [])),
                         "the anchor of the slot is still valid: %s" % status)
        try:
            # Only the anchor of the slot is removed: every other field of
            # the state keeps its value.
            broken_slot = dict(slot)
            broken_slot["terminal"] = None
            broken_state = dict(state)
            broken_state["slot"] = broken_slot
            state_path.write_text(json.dumps(broken_state, indent=2, sort_keys=True))
            layout = self.chain_evidence_layout()
            problems, read_paths = self.check_with_read_probe(
                old["final_path"], old["final_sha"], old["packet_path"])
            self.assertTrue(problems,
                            "the authority without its anchor is refused: %s" % problems)
            self.assertTrue(any("REJECTED_UNSTABLE_AUTHORITY: the slot of a run that "
                                "closed needs the anchor of its terminal" in problem
                                for problem in problems),
                            "the missing anchor is named: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no evidence is read below the refusal: %s" % read_paths)
            status = runner.command_status(argparse.Namespace(
                release=str(path), expected_release_sha256=digest,
                owner_task=self.owner_task))
            self.assertNotEqual(status.get("admission"), "READY",
                                "the authority is not proven: %s" % status)
            self.assertTrue(any("the slot of a run that closed needs the anchor of "
                                "its terminal" in problem
                                for problem in (status.get("history_problems") or [])),
                            "the missing anchor is named by the runner: %s" % status)
            # The responsibility of the successor does not move.
            self.assert_the_successor_never_published("chain-run-successor")
            self.assert_the_authority_refuses_every_entry(
                {"release_path": path, "release_sha": digest,
                 "run_id": "chain-run-successor"})
            self.assert_the_authority_refuses_the_late_cancel(
                {"release_path": path, "release_sha": digest,
                 "run_id": "chain-run-successor"})
        finally:
            state_path.write_bytes(original_state)
        problems = checker.check(old["final_path"], old["final_sha"], old["packet_path"])
        self.assertEqual(problems, [],
                         "the restored chain is admissible again: %s" % problems)
        self.assert_the_old_packet_is_unchanged(old)

    def test_a_committed_late_cancel_whose_anchor_is_broken_is_refused(self):
        """Every committed late cancellation names a terminal that really exists.

        The premise is the complete two run chain with both publications
        real and a **real** late cancellation of the second run: the owner
        asked for a cancellation after the publication and the authority
        recorded it as a late cancellation of that very terminal, after the
        run-admitted event.

        Only the reference of that committed late cancellation is broken:
        the sequence is missing, a null, of another type or of another
        value, the event is another one, the run is another one, or the
        event that it names is not a terminal at all.  The history is
        refused by both ends before a single piece of evidence is read, a
        real write entry writes nothing and takes no lease, and the
        restored bytes make the chain admissible again.

        The chain holds **two** real late cancellations of that terminal,
        each of them with its own request id and its own kept request.
        The **later** one is the target of the mutation: it is selected by
        its own event id, exactly one record is touched in every round,
        the earlier cancellation stays byte for byte the same and its own
        kept request stays untouched.  Every round starts again from the
        two real requests.
        """
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass",
              "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        authority = self.authority_dir()
        journal = authority / "journal.jsonl"
        state_path = authority / "state.json"
        original_journal = journal.read_bytes()
        original_state = state_path.read_bytes()
        target_run = self.target_run()
        # The real late cancellation of the published run: the owner asked
        # for it after the publication and the authority recorded it.
        cancel_args = argparse.Namespace(
            release=str(stage_path), expected_release_sha256=stage_sha,
            owner_task=self.owner_task, run_id=target_run)
        result = runner.command_request_cancel(cancel_args)
        self.assertEqual(result.get("result"), "ALREADY_TERMINAL",
                         "the late cancellation of a published run is recorded: %s" % result)
        # The positive control: a **second** real late cancellation of the
        # same terminal, with its own request id, is legal and the history
        # of the two requests stays usable.
        second = runner.command_request_cancel(cancel_args)
        self.assertEqual(second.get("result"), "ALREADY_TERMINAL",
                         "the second late cancellation is recorded: %s" % second)
        after_cancel_journal = journal.read_bytes()
        after_cancel_state = state_path.read_bytes()
        requests = json.loads(after_cancel_state.decode("utf-8")).get("late_cancel_requests") or []
        self.assertEqual(len(requests), 2,
                         "the authority keeps both requests: %s" % requests)
        self.assertEqual(len({item.get("request_id") for item in requests}), 2,
                         "the two requests have their own identity: %s" % requests)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain with its late cancellation is admissible")
        records = [json.loads(line) for line in
                   after_cancel_journal.decode("utf-8").splitlines() if line.strip()]
        cancels = [record for record in records
                   if record.get("action") == "request-cancel-already-terminal"]
        self.assertEqual(len(cancels), 2,
                         "the chain holds two late cancellations: %s" % records)
        self.assertEqual(len({record.get("event_id") for record in cancels}), 2,
                         "the two cancellations have their own event: %s" % cancels)
        self.assertEqual(len({(record.get("detail") or {}).get("request_id")
                              for record in cancels}), 2,
                         "the two cancellations have their own request id: %s" % cancels)
        # The target of the mutation is the **later** of the two requests: the
        # earlier one stays legal in every round, so every refusal of a round
        # belongs to the target and to nothing else.
        target = cancels[1]
        other = cancels[0]
        target_event_id = target.get("event_id")
        other_event_id = other.get("event_id")
        target_request_id = (target.get("detail") or {}).get("request_id")
        other_request_id = (other.get("detail") or {}).get("request_id")
        self.assertTrue(target_event_id and target_request_id,
                        "the target has its own identity: %s" % target)
        self.assertNotEqual(target_event_id, other_event_id,
                            "the two events are different: %s" % cancels)
        self.assertNotEqual(target_request_id, other_request_id,
                            "the two request ids are different: %s" % cancels)
        detail = target.get("detail") or {}
        target_items = [item for item in requests
                        if item.get("request_id") == target_request_id]
        other_items = [item for item in requests
                       if item.get("request_id") == other_request_id]
        self.assertEqual(len(target_items), 1,
                         "the authority keeps the request of the target: %s" % requests)
        self.assertEqual(len(other_items), 1,
                         "the authority keeps the request of the other event: %s" % requests)
        target_item = target_items[0]
        other_item = other_items[0]
        # The two copies of the target are one fact: the kept request really
        # names the event and the sequence of the journal event.
        self.assertEqual(target_item.get("event_id"), target_event_id,
                         "the kept request names the event of the target: %s" % target_item)
        self.assertEqual(target_item.get("sequence"), target.get("sequence"),
                         "the kept request names the sequence of the target: %s" % target_item)
        terminals = [record for record in records
                     if record.get("action") in ("run-terminal", "run-no-child")
                     and (record.get("detail") or {}).get("run_id") == target_run]
        self.assertEqual(len(terminals), 1,
                         "the chain holds one terminal of that run: %s" % records)
        self.assertEqual(detail.get("run_id"), target_run,
                         "the late cancellation names the run: %s" % detail)
        self.assertEqual(detail.get("terminal_event_id"), terminals[0].get("event_id"),
                         "the late cancellation names the event of its terminal: %s" % detail)
        self.assertEqual(detail.get("terminal_sequence"), terminals[0].get("sequence"),
                         "the late cancellation names the sequence of its terminal: %s" % detail)
        # Both cancellations name that very terminal: only the target of the
        # round is broken, the other one stays a legal request.
        self.assertEqual((other.get("detail") or {}).get("terminal_event_id"),
                         detail.get("terminal_event_id"),
                         "the two cancellations name the same terminal: %s" % cancels)
        self.assertEqual((other.get("detail") or {}).get("terminal_sequence"),
                         detail.get("terminal_sequence"),
                         "the two cancellations name the same sequence: %s" % cancels)
        original_lines = [line for line in
                          after_cancel_journal.decode("utf-8").splitlines() if line.strip()]
        other_positions = [index for index, record in enumerate(records)
                           if record.get("event_id") == other_event_id]
        self.assertEqual(len(other_positions), 1,
                         "the other event is one record of the journal: %s" % records)
        other_position = other_positions[0]
        first = records[0]
        self.assertNotIn(first.get("action"), ("run-terminal", "run-no-child"),
                         "the first record of the chain is not a terminal: %s" % first)
        layout = self.chain_evidence_layout()
        variants = (
            ("a missing sequence", {"terminal_sequence": _REMOVED},
             "the terminal sequence of a late cancellation is missing"),
            ("a null sequence", {"terminal_sequence": None},
             "the terminal sequence of a late cancellation is not an integer"),
            ("a boolean sequence", {"terminal_sequence": True},
             "the terminal sequence of a late cancellation is not an integer"),
            ("a float sequence", {"terminal_sequence": 1.0},
             "the terminal sequence of a late cancellation is not an integer"),
            ("a strict integer of another value", {"terminal_sequence": 999},
             "the terminal sequence of a late cancellation is not committed"),
            ("another terminal event", {"terminal_event_id": "evt-another-terminal"},
             "the late cancellation names another terminal event"),
            ("a missing terminal event", {"terminal_event_id": _REMOVED},
             "the terminal event of a late cancellation is missing"),
            ("a null terminal event", {"terminal_event_id": None},
             "the late cancellation names no terminal event"),
            ("another run", {"run_id": "another-run"},
             "the late cancellation names a terminal of another run"),
            ("a missing run", {"run_id": _REMOVED},
             "the run of a late cancellation is missing"),
            ("a missing request id", {"request_id": _REMOVED},
             "the request id of a late cancellation is missing"),
            ("a null request id", {"request_id": None},
             "the request id of a late cancellation is not a real request"),
            ("an empty request id", {"request_id": ""},
             "the request id of a late cancellation is not a real request"),
            ("another request id", {"request_id": "late-cancel-another"},
             "the late cancellation names no kept request"),
            ("an event that is not a terminal",
             {"terminal_event_id": first.get("event_id"),
              "terminal_sequence": first.get("sequence")},
             "the late cancellation names an event that is not a terminal"),
        )
        try:
            for label, overrides, named in variants:
                with self.subTest(reference=label):
                    journal.write_bytes(after_cancel_journal)
                    state_path.write_bytes(after_cancel_state)
                    # Every round really starts from the two legal requests.
                    baseline = [json.loads(line) for line in
                                after_cancel_journal.decode("utf-8").splitlines()
                                if line.strip()]
                    baseline_cancels = [record for record in baseline
                                        if record.get("action")
                                        == "request-cancel-already-terminal"]
                    self.assertEqual(len(baseline_cancels), 2,
                                     "%s: the round starts from two late cancellations"
                                     % label)
                    baseline_requests = json.loads(
                        after_cancel_state.decode("utf-8")).get("late_cancel_requests") or []
                    self.assertEqual(len(baseline_requests), 2,
                                     "%s: the round starts from two kept requests" % label)
                    broken = [json.loads(line) for line in
                              after_cancel_journal.decode("utf-8").splitlines()
                              if line.strip()]
                    touched = 0
                    for record in broken:
                        if record.get("event_id") != target_event_id:
                            continue
                        new_detail = dict(record.get("detail") or {})
                        for field, value in overrides.items():
                            if value is _REMOVED:
                                new_detail.pop(field, None)
                            else:
                                new_detail[field] = value
                        record["detail"] = new_detail
                        touched += 1
                    self.assertEqual(touched, 1,
                                     "%s: exactly the target really changed" % label)
                    journal.write_text("".join(
                        json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                        for record in broken))
                    # The mutation is proved: the reference really differs,
                    # every other field of the target keeps its value, the
                    # other late cancellation is byte for byte the same and
                    # the kept request of the other event is untouched.
                    written_lines = [line for line in
                                     journal.read_text().splitlines() if line.strip()]
                    written = [json.loads(line) for line in written_lines]
                    changed = [record for record in written
                               if record.get("event_id") == target_event_id]
                    self.assertEqual(len(changed), 1,
                                     "%s: exactly the target is written" % label)
                    self.assertEqual(len([record for record in written
                                          if record.get("action")
                                          == "request-cancel-already-terminal"]), 2,
                                     "%s: the chain still holds two late cancellations"
                                     % label)
                    new_detail = changed[0].get("detail") or {}
                    for field, value in overrides.items():
                        if value is _REMOVED:
                            self.assertNotIn(field, new_detail,
                                             "%s: the field %s is really gone"
                                             % (label, field))
                        else:
                            self.assertEqual(new_detail.get(field), value,
                                             "%s: the field %s really changed"
                                             % (label, field))
                    for field, value in detail.items():
                        if field in overrides:
                            continue
                        self.assertEqual(new_detail.get(field), value,
                                         "%s: the field %s is untouched"
                                         % (label, field))
                    # The other late cancellation is really untouched: same
                    # content, same bytes and its own kept request.
                    other_written = [record for record in written
                                     if record.get("event_id") == other_event_id]
                    self.assertEqual(len(other_written), 1,
                                     "%s: the other event is written once" % label)
                    self.assertEqual(other_written[0], other,
                                     "%s: the other late cancellation is untouched" % label)
                    self.assertEqual(written_lines[other_position],
                                     original_lines[other_position],
                                     "%s: the other late cancellation is byte for byte "
                                     "the same" % label)
                    written_state = json.loads(state_path.read_text())
                    written_requests = written_state.get("late_cancel_requests") or []
                    written_other = [item for item in written_requests
                                     if item.get("request_id") == other_request_id]
                    written_target = [item for item in written_requests
                                      if item.get("request_id") == target_request_id]
                    self.assertEqual(len(written_other), 1,
                                     "%s: the kept request of the other event is there "
                                     "once" % label)
                    self.assertEqual(written_other[0], other_item,
                                     "%s: the kept request of the other event is untouched"
                                     % label)
                    self.assertEqual(len(written_target), 1,
                                     "%s: the kept request of the target is there once"
                                     % label)
                    self.assertEqual(written_target[0], target_item,
                                     "%s: the kept request of the target is untouched"
                                     % label)
                    # The checker refuses the history before any evidence.
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "%s: the broken reference is refused: %s"
                                    % (label, problems))
                    self.assertTrue(any("REJECTED_JOURNAL_BROKEN: %s" % named in problem
                                        for problem in problems),
                                    "%s: the broken reference is named: %s"
                                    % (label, problems))
                    self.assertIn("REJECTED_JOURNAL_BROKEN: %s" % named, problems[0],
                                  "%s: the first refusal names the broken reference: %s"
                                  % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    # The runner refuses the same history and a real write
                    # entry writes nothing and takes no lease.
                    status = runner.command_status(argparse.Namespace(
                        release=str(stage_path), expected_release_sha256=stage_sha,
                        owner_task=self.owner_task))
                    self.assertNotEqual(status.get("admission"), "READY",
                                        "%s: the authority is not proven: %s"
                                        % (label, status))
                    self.assertTrue(any(named in problem
                                        for problem in (status.get("history_problems") or [])),
                                    "%s: the broken reference is named by the runner: %s"
                                    % (label, status))
                    self.assertIn(named, (status.get("history_problems") or [""])[0],
                                  "%s: the first refusal of the runner names the broken "
                                  "reference: %s" % (label, status))
                    state_before = state_path.read_bytes()
                    journal_before = journal.read_bytes()
                    with self.assertRaises(runner.AdmissionError) as raised:
                        runner.command_begin_write(argparse.Namespace(
                            release=str(stage_path), expected_release_sha256=stage_sha,
                            owner_task=self.owner_task))
                    self.assertEqual(raised.exception.reason, "JOURNAL_HISTORY_UNRESOLVED",
                                     "%s: the broken history refuses the write entry: %s"
                                     % (label, raised.exception))
                    self.assertEqual(state_path.read_bytes(), state_before,
                                     "%s: the refused write entry wrote no state byte"
                                     % label)
                    self.assertEqual(journal.read_bytes(), journal_before,
                                     "%s: the refused write entry wrote no journal byte"
                                     % label)
        finally:
            journal.write_bytes(original_journal)
            state_path.write_bytes(original_state)
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the restored chain is admissible again: %s" % problems)

    def test_a_kept_request_that_contradicts_its_event_is_refused(self):
        """The request that the authority keeps is the one of the event.

        The premise is the complete two run chain with both publications
        real and a **real** late cancellation of the second run: the
        authority keeps the request of that cancellation in its list of
        late requests, bound to the event and the sequence of the journal.

        Only the kept request changes: its own sequence or its own
        terminal sequence becomes a boolean, a float, a missing key, a
        null or another strict integer.  The two copies of one request are
        one fact and a boolean is not the integer one: the history is
        refused by both ends before a single piece of evidence is read, a
        real write entry writes nothing and takes no lease, and the
        restored bytes make the chain admissible again.
        """
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass",
              "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        authority = self.authority_dir()
        journal = authority / "journal.jsonl"
        state_path = authority / "state.json"
        original_journal = journal.read_bytes()
        original_state = state_path.read_bytes()
        target_run = self.target_run()
        cancel_args = argparse.Namespace(
            release=str(stage_path), expected_release_sha256=stage_sha,
            owner_task=self.owner_task, run_id=target_run)
        result = runner.command_request_cancel(cancel_args)
        self.assertEqual(result.get("result"), "ALREADY_TERMINAL",
                         "the late cancellation of a published run is recorded: %s" % result)
        after_cancel_journal = journal.read_bytes()
        after_cancel_state = state_path.read_bytes()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain with its late cancellation is admissible")
        requests = json.loads(after_cancel_state.decode("utf-8")).get("late_cancel_requests") or []
        self.assertEqual(len(requests), 1,
                         "the authority keeps the one request: %s" % requests)
        layout = self.chain_evidence_layout()
        variants = (
            ("a boolean sequence", {"sequence": True},
             "the sequence of the kept request is not an integer"),
            ("a float sequence", {"sequence": 1.0},
             "the sequence of the kept request is not an integer"),
            ("a null sequence", {"sequence": None},
             "the sequence of the kept request is not an integer"),
            ("a missing sequence", {"sequence": _REMOVED},
             "the kept request has no sequence"),
            ("another strict integer sequence", {"sequence": 999},
             "the sequence of the kept request is not the one of the event"),
            ("a boolean terminal sequence", {"terminal_sequence": True},
             "the terminal_sequence of the kept request is not an integer"),
            ("a float terminal sequence", {"terminal_sequence": 1.0},
             "the terminal_sequence of the kept request is not an integer"),
            ("a null terminal sequence", {"terminal_sequence": None},
             "the terminal_sequence of the kept request is not an integer"),
            ("a missing terminal sequence", {"terminal_sequence": _REMOVED},
             "the kept request has no terminal_sequence"),
            ("another strict integer terminal sequence", {"terminal_sequence": 999},
             "the terminal_sequence of the kept request is not the one of the event"),
        )
        try:
            for label, overrides, named in variants:
                with self.subTest(request=label):
                    state_path.write_bytes(after_cancel_state)
                    journal.write_bytes(after_cancel_journal)
                    # Only the kept request changes: the journal of the
                    # event stays exactly as it was committed.
                    broken = json.loads(after_cancel_state.decode("utf-8"))
                    items = broken.get("late_cancel_requests") or []
                    self.assertEqual(len(items), 1,
                                     "%s: the authority keeps one request: %s" % (label, items))
                    item = dict(items[0])
                    for field, value in overrides.items():
                        if value is _REMOVED:
                            item.pop(field, None)
                        else:
                            item[field] = value
                    broken["late_cancel_requests"] = [item]
                    state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
                    # The mutation is proved: the field really differs and
                    # the journal of the event is untouched.
                    written = json.loads(state_path.read_text())
                    written_item = (written.get("late_cancel_requests") or [])[0]
                    for field, value in overrides.items():
                        if value is _REMOVED:
                            self.assertNotIn(field, written_item,
                                             "%s: the field %s is really gone"
                                             % (label, field))
                        else:
                            self.assertEqual(written_item.get(field), value,
                                             "%s: the field %s really changed"
                                             % (label, field))
                    self.assertEqual(journal.read_bytes(), after_cancel_journal,
                                     "%s: the journal of the event is untouched" % label)
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "%s: the broken request is refused: %s" % (label, problems))
                    self.assertTrue(any("REJECTED_JOURNAL_BROKEN: %s" % named in problem
                                        for problem in problems),
                                    "%s: the broken request is named: %s"
                                    % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    status = runner.command_status(argparse.Namespace(
                        release=str(stage_path), expected_release_sha256=stage_sha,
                        owner_task=self.owner_task))
                    self.assertNotEqual(status.get("admission"), "READY",
                                        "%s: the authority is not proven: %s"
                                        % (label, status))
                    self.assertTrue(any(named in problem
                                        for problem in (status.get("history_problems") or [])),
                                    "%s: the broken request is named by the runner: %s"
                                    % (label, status))
                    state_before = state_path.read_bytes()
                    journal_before = journal.read_bytes()
                    with self.assertRaises(runner.AdmissionError) as raised:
                        runner.command_begin_write(argparse.Namespace(
                            release=str(stage_path), expected_release_sha256=stage_sha,
                            owner_task=self.owner_task))
                    self.assertEqual(raised.exception.reason, "JOURNAL_HISTORY_UNRESOLVED",
                                     "%s: the broken history refuses the write entry: %s"
                                     % (label, raised.exception))
                    self.assertEqual(state_path.read_bytes(), state_before,
                                     "%s: the refused write entry wrote no state byte"
                                     % label)
                    self.assertEqual(journal.read_bytes(), journal_before,
                                     "%s: the refused write entry wrote no journal byte"
                                     % label)
        finally:
            journal.write_bytes(original_journal)
            state_path.write_bytes(original_state)
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the restored chain is admissible again: %s" % problems)

    def test_a_late_cancel_of_a_terminal_that_never_settled_is_refused(self):
        """A late cancellation names a terminal that can really receive one.

        The premise is the complete old packet of this project, verified
        and frozen before the successor runs, and a successor whose
        resource really settled but whose metadata never qualified: that
        terminal is a NONE one and it may receive a late cancellation, so
        the owner asks for one and the authority really records it.

        A later generation then takes the authority, so that the current
        slot is **not** the old target any more: the relation of the late
        cancellation is a relation of the history and not of the slot.
        Only the resource of that old target changes, from CLEAN to DIRTY:
        a terminal that never settled keeps the responsibility of its
        owner and it is not a terminal that a late cancellation may be
        recorded for.

        Both ends refuse the history before a single piece of evidence is
        read, a real write entry writes nothing and takes no lease, and
        the restored bytes make the old packet admissible again.
        """
        old = self.the_complete_old_packet()
        path, digest = self.book_a_successor_on_a_later_generation(
            "helper0", "chain-run-unqualified", "chain-unqualified-001")
        payload = self.run_the_successor(path, digest, "helper0",
                                         "chain-run-unqualified", "unqualified")
        self.assertEqual(payload.get("resource_status"), "CLEAN",
                         "the resource of that run really settled: %s" % payload)
        self.assertIs(payload.get("metadata_ok"), False,
                      "the metadata of that run never qualified: %s" % payload)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("publication"), "NONE",
                         "that run never published: %s" % state)
        self.assertEqual(slot.get("phase"), "TERMINAL",
                         "that run really closed: %s" % state)
        # The real late cancellation of that terminal.
        cancel_args = argparse.Namespace(
            release=str(path), expected_release_sha256=digest,
            owner_task=self.owner_task, run_id="chain-run-unqualified")
        result = runner.command_request_cancel(cancel_args)
        self.assertEqual(result.get("result"), "ALREADY_TERMINAL",
                         "the late cancellation of that terminal is recorded: %s" % result)
        # A later ticket really takes the authority and really replaces the
        # slot: the current slot is not the old target any more.
        later_path, later_digest, later_payload = self.book_and_run_a_later_ticket(
            "helper0", "chain-run-later", "chain-later-001")
        self.assertTrue(later_payload.get("admitted"),
                        "the later ticket really publishes: %s" % later_payload)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        self.assertEqual((state.get("slot") or {}).get("run_id"), "chain-run-later",
                         "the current slot is the one of the later run: %s" % state)
        self.assertNotEqual((state.get("slot") or {}).get("run_id"),
                            "chain-run-unqualified",
                            "the current slot is not the old target: %s" % state)
        # The release and the packet of the old packet are untouched by the
        # later ticket.
        self.assert_the_old_packet_is_unchanged(old)
        journal = self.authority_dir() / "journal.jsonl"
        original = journal.read_bytes()
        layout = self.chain_evidence_layout()
        try:
            # Only the resource of the old target changes: its metadata, its
            # exits, its identity and its anchor stay.
            records = [json.loads(line) for line in
                       original.decode("utf-8").splitlines() if line.strip()]
            touched = 0
            for record in records:
                if record.get("action") != "run-terminal":
                    continue
                detail = dict(record.get("detail") or {})
                if detail.get("run_id") != "chain-run-unqualified":
                    continue
                self.assertEqual(detail.get("resource_status"), "CLEAN",
                                 "the target really settled: %s" % detail)
                detail["resource_status"] = "DIRTY"
                record["detail"] = detail
                touched += 1
            self.assertEqual(touched, 1,
                             "exactly the terminal of the old target changed: %s" % records)
            journal.write_text("".join(
                json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                for record in records))
            problems, read_paths = self.check_with_read_probe(
                old["final_path"], old["final_sha"], old["packet_path"])
            self.assertTrue(problems,
                            "the history is refused: %s" % problems)
            self.assertTrue(any("REJECTED_JOURNAL_BROKEN: the terminal that a late "
                                "cancellation names cannot receive one" in problem
                                for problem in problems),
                            "the eligibility of the target is named: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no evidence is read below the refusal: %s" % read_paths)
            status = runner.command_status(argparse.Namespace(
                release=str(later_path), expected_release_sha256=later_digest,
                owner_task=self.owner_task))
            self.assertNotEqual(status.get("admission"), "READY",
                                "the authority is not proven: %s" % status)
            self.assertTrue(any("the terminal that a late cancellation names cannot "
                                "receive one" in problem
                                for problem in (status.get("history_problems") or [])),
                            "the eligibility of the target is named: %s" % status)
            state_before = (self.authority_dir() / "state.json").read_bytes()
            journal_before = journal.read_bytes()
            with self.assertRaises(runner.AdmissionError) as raised:
                runner.command_begin_write(argparse.Namespace(
                    release=str(later_path), expected_release_sha256=later_digest,
                    owner_task=self.owner_task))
            self.assertEqual(raised.exception.reason, "JOURNAL_HISTORY_UNRESOLVED",
                             "the broken history refuses the write entry: %s"
                             % raised.exception)
            self.assertEqual((self.authority_dir() / "state.json").read_bytes(),
                             state_before,
                             "the refused write entry wrote no state byte")
            self.assertEqual(journal.read_bytes(), journal_before,
                             "the refused write entry wrote no journal byte")
        finally:
            journal.write_bytes(original)
        problems = checker.check(old["final_path"], old["final_sha"], old["packet_path"])
        self.assertEqual(problems, [],
                         "the restored chain is admissible again: %s" % problems)
        self.assert_the_old_packet_is_unchanged(old)

    def test_a_kept_request_without_a_committed_cancellation_is_refused(self):
        """Every request that the authority kept is the one of an event.

        The premise is the complete two run chain with both publications
        real and **two** real late cancellations of the published run: the
        authority keeps the request of each of them and the two of them
        are proved.

        Only the list that the authority keeps is broken: a third entry
        names an event that was never committed, names the event of
        another request, names an event that is not a late cancellation
        or is not an object at all.  The relation between a late
        cancellation and the request that the authority keeps is one fact
        with two copies and it is proved in both directions: a request
        that no committed event backs is a broken authority, and it is
        never filtered away to make the relation hold.

        The history is refused by both ends before a single piece of
        evidence is read, a real write entry writes nothing and takes no
        lease, and the restored bytes make the chain admissible again.
        """
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass",
              "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        authority = self.authority_dir()
        journal = authority / "journal.jsonl"
        state_path = authority / "state.json"
        original_journal = journal.read_bytes()
        original_state = state_path.read_bytes()
        target_run = self.target_run()
        cancel_args = argparse.Namespace(
            release=str(stage_path), expected_release_sha256=stage_sha,
            owner_task=self.owner_task, run_id=target_run)
        for index in range(2):
            result = runner.command_request_cancel(cancel_args)
            self.assertEqual(result.get("result"), "ALREADY_TERMINAL",
                             "the late cancellation %d is recorded: %s" % (index, result))
        after_cancel_journal = journal.read_bytes()
        after_cancel_state = state_path.read_bytes()
        requests = json.loads(after_cancel_state.decode("utf-8")).get("late_cancel_requests") or []
        self.assertEqual(len(requests), 2,
                         "the authority keeps both requests: %s" % requests)
        self.assertEqual(len({item.get("request_id") for item in requests}), 2,
                         "the two requests have their own identity: %s" % requests)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain with its two late cancellations is admissible")
        records = [json.loads(line) for line in
                   after_cancel_journal.decode("utf-8").splitlines() if line.strip()]
        cancels = [record for record in records
                   if record.get("action") == "request-cancel-already-terminal"]
        self.assertEqual(len(cancels), 2,
                         "the chain holds two late cancellations: %s" % records)
        terminals = [record for record in records
                     if record.get("action") == "run-terminal"
                     and (record.get("detail") or {}).get("run_id") == target_run]
        self.assertEqual(len(terminals), 1,
                         "the chain holds one terminal of that run: %s" % records)
        last = requests[-1]
        variants = (
            ("a request that no committed event backs",
             {"request_id": "late-cancel-without-event",
              "owner_task": self.owner_task, "run_id": target_run,
              "event_id": "evt-never-committed", "sequence": len(records) + 1,
              "terminal_event_id": terminals[0].get("event_id"),
              "terminal_sequence": terminals[0].get("sequence"),
              "requested_at": "2026-01-01T00:00:09+00:00"},
             "the kept request names no committed late cancellation"),
            ("a request that names the event of another request",
             dict(last, request_id="late-cancel-of-another-request"),
             "two kept requests name the same event"),
            ("a request that names an event that is not a late cancellation",
             {"request_id": "late-cancel-of-a-terminal",
              "owner_task": self.owner_task, "run_id": target_run,
              "event_id": terminals[0].get("event_id"),
              "sequence": terminals[0].get("sequence"),
              "terminal_event_id": terminals[0].get("event_id"),
              "terminal_sequence": terminals[0].get("sequence"),
              "requested_at": "2026-01-01T00:00:09+00:00"},
             "the kept request names an event that is not a late cancellation"),
            ("an entry that is not an object", "not-a-request",
             "the kept request is not an object"),
        )
        layout = self.chain_evidence_layout()
        try:
            for label, extra, named in variants:
                with self.subTest(kept_request=label):
                    # Every round starts again from the two real requests.
                    state_path.write_bytes(after_cancel_state)
                    broken = json.loads(after_cancel_state.decode("utf-8"))
                    kept = list(broken.get("late_cancel_requests") or [])
                    self.assertEqual(len(kept), 2,
                                     "%s: the round starts from two kept requests" % label)
                    kept.append(extra)
                    broken["late_cancel_requests"] = kept
                    state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
                    # The mutation is proved: the list really holds the
                    # extra entry and the journal of the events is untouched.
                    written_state = json.loads(state_path.read_text())
                    self.assertEqual(len(written_state.get("late_cancel_requests") or []), 3,
                                     "%s: the extra entry is really there" % label)
                    self.assertEqual(journal.read_bytes(), after_cancel_journal,
                                     "%s: the journal of the events is untouched" % label)
                    # The checker refuses the history before any evidence.
                    problems, read_paths = self.check_with_read_probe(
                        final_path, final_sha, packet_path)
                    self.assertTrue(problems,
                                    "%s: the broken list is refused: %s" % (label, problems))
                    self.assertIn("REJECTED_JOURNAL_BROKEN: %s" % named, problems[0],
                                  "%s: the first refusal names the broken relation: %s"
                                  % (label, problems))
                    self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                                     "%s: no evidence is read below the refusal: %s"
                                     % (label, read_paths))
                    # The runner refuses the same history and a real write
                    # entry writes nothing and takes no lease.
                    status = runner.command_status(argparse.Namespace(
                        release=str(stage_path), expected_release_sha256=stage_sha,
                        owner_task=self.owner_task))
                    self.assertNotEqual(status.get("admission"), "READY",
                                        "%s: the authority is not proven: %s" % (label, status))
                    self.assertTrue(any(named in problem
                                        for problem in (status.get("history_problems") or [])),
                                    "%s: the broken relation is named by the runner: %s"
                                    % (label, status))
                    state_before = state_path.read_bytes()
                    journal_before = journal.read_bytes()
                    with self.assertRaises(runner.AdmissionError) as raised:
                        runner.command_begin_write(argparse.Namespace(
                            release=str(stage_path), expected_release_sha256=stage_sha,
                            owner_task=self.owner_task))
                    self.assertEqual(raised.exception.reason, "JOURNAL_HISTORY_UNRESOLVED",
                                     "%s: the broken history refuses the write entry: %s"
                                     % (label, raised.exception))
                    self.assertEqual(state_path.read_bytes(), state_before,
                                     "%s: the refused write entry wrote no state byte"
                                     % label)
                    self.assertEqual(journal.read_bytes(), journal_before,
                                     "%s: the refused write entry wrote no journal byte"
                                     % label)
                    refused_state = json.loads(state_path.read_bytes().decode("utf-8"))
                    self.assertFalse(refused_state.get("pending_audit"),
                                     "%s: no pending audit is left behind" % label)
                    self.assertIsNone(refused_state.get("write_lease"),
                                      "%s: no write lease is left behind" % label)
                    self.assertEqual(refused_state.get("committed_head"),
                                     json.loads(after_cancel_state.decode("utf-8")).get(
                                         "committed_head"),
                                     "%s: the committed head did not move" % label)
                    # The double request of the authority is restored and
                    # the positive control is usable again.
                    state_path.write_bytes(after_cancel_state)
                    self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                                     "%s: the restored double request is admissible again"
                                     % label)
        finally:
            journal.write_bytes(original_journal)
            state_path.write_bytes(original_state)
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the restored chain is admissible again: %s" % problems)

    def test_a_kept_request_that_names_another_owner_is_refused(self):
        """The owner of a request is the owner of the run that it names.

        The premise is the complete two run chain with both publications
        real and **one** real late cancellation of the published run: the
        detailed terminal of that run names its own owner and the request
        that the authority keeps names that very owner.

        Only the owner of that request changes: it names another legal
        owner while the prefix and the terminal keep the original one.
        The owner of a request is proved by the record that carries it,
        and a request of another owner is a broken authority.

        The history is refused by both ends before a single piece of
        evidence is read, a real write entry writes nothing and takes no
        lease, and the restored bytes make the chain admissible again.
        """
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass",
              "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        authority = self.authority_dir()
        journal = authority / "journal.jsonl"
        state_path = authority / "state.json"
        original_journal = journal.read_bytes()
        original_state = state_path.read_bytes()
        target_run = self.target_run()
        cancel_args = argparse.Namespace(
            release=str(stage_path), expected_release_sha256=stage_sha,
            owner_task=self.owner_task, run_id=target_run)
        result = runner.command_request_cancel(cancel_args)
        self.assertEqual(result.get("result"), "ALREADY_TERMINAL",
                         "the late cancellation is recorded: %s" % result)
        after_cancel_journal = journal.read_bytes()
        after_cancel_state = state_path.read_bytes()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain with its late cancellation is admissible")
        records = [json.loads(line) for line in
                   after_cancel_journal.decode("utf-8").splitlines() if line.strip()]
        terminals = [record for record in records
                     if record.get("action") == "run-terminal"
                     and (record.get("detail") or {}).get("run_id") == target_run]
        self.assertEqual(len(terminals), 1,
                         "the chain holds one terminal of that run: %s" % records)
        # The premise is real: the detailed terminal of that run names its
        # own owner and the kept request names that very owner.
        terminal_owner = (terminals[0].get("detail") or {}).get("owner_task")
        self.assertEqual(terminal_owner, self.owner_task,
                         "the detailed terminal names its own owner: %s" % terminals[0])
        requests = json.loads(after_cancel_state.decode("utf-8")).get("late_cancel_requests") or []
        self.assertEqual(len(requests), 1,
                         "the authority keeps the one request: %s" % requests)
        self.assertEqual(requests[0].get("owner_task"), terminal_owner,
                         "the kept request names the owner of its run: %s" % requests[0])
        layout = self.chain_evidence_layout()
        try:
            broken = json.loads(after_cancel_state.decode("utf-8"))
            kept = list(broken.get("late_cancel_requests") or [])
            item = dict(kept[0])
            item["owner_task"] = "chain-owner-of-another-run"
            broken["late_cancel_requests"] = [item]
            state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
            # The mutation is proved: only the owner of the request changed
            # and the journal of the events is untouched.
            written_item = (json.loads(state_path.read_text()).get(
                "late_cancel_requests") or [])[0]
            self.assertEqual(written_item.get("owner_task"), "chain-owner-of-another-run",
                             "the owner of the request really changed: %s" % written_item)
            self.assertEqual(written_item.get("event_id"), item["event_id"],
                             "the event of the request is untouched: %s" % written_item)
            self.assertEqual(written_item.get("sequence"), item["sequence"],
                             "the sequence of the request is untouched: %s" % written_item)
            self.assertEqual(journal.read_bytes(), after_cancel_journal,
                             "the journal of the events is untouched")
            # The checker refuses the history before any evidence.
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            self.assertTrue(problems, "the broken owner is refused: %s" % problems)
            self.assertIn("REJECTED_JOURNAL_BROKEN: the kept request names another owner "
                          "than its run", problems[0],
                          "the first refusal names the other owner: %s" % problems)
            self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                             "no evidence is read below the refusal: %s" % read_paths)
            # The runner refuses the same history and a real write entry
            # writes nothing and takes no lease.
            status = runner.command_status(argparse.Namespace(
                release=str(stage_path), expected_release_sha256=stage_sha,
                owner_task=self.owner_task))
            self.assertNotEqual(status.get("admission"), "READY",
                                "the authority is not proven: %s" % status)
            self.assertTrue(any("the kept request names another owner than its run"
                                in problem
                                for problem in (status.get("history_problems") or [])),
                            "the other owner is named by the runner: %s" % status)
            state_before = state_path.read_bytes()
            journal_before = journal.read_bytes()
            with self.assertRaises(runner.AdmissionError) as raised:
                runner.command_begin_write(argparse.Namespace(
                    release=str(stage_path), expected_release_sha256=stage_sha,
                    owner_task=self.owner_task))
            self.assertEqual(raised.exception.reason, "JOURNAL_HISTORY_UNRESOLVED",
                             "the broken history refuses the write entry: %s"
                             % raised.exception)
            self.assertEqual(state_path.read_bytes(), state_before,
                             "the refused write entry wrote no state byte")
            self.assertEqual(journal.read_bytes(), journal_before,
                             "the refused write entry wrote no journal byte")
            refused_state = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertFalse(refused_state.get("pending_audit"),
                             "no pending audit is left behind")
            self.assertIsNone(refused_state.get("write_lease"),
                              "no write lease is left behind")
        finally:
            journal.write_bytes(original_journal)
            state_path.write_bytes(original_state)
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the restored chain is admissible again: %s" % problems)

    def test_a_repeated_request_id_is_refused_before_the_commit(self):
        """A request that takes the id of another one is refused before it writes.

        The premise is the complete two run chain with both publications
        real and **one** real late cancellation of the published run: the
        authority keeps the request of that cancellation and it is proved.

        The second request takes the very same request id: only the six
        byte request id is fixed, and the eight byte event id of the
        journal is still generated on its own, so that no event is
        confused with another one.  The candidate of that transaction
        breaks the relation between a late cancellation and the request
        that the authority keeps, and it is refused **before** anything
        is written: the state and the journal are byte for byte the same
        before and after, no pending audit, no new head and no lease are
        left behind, the first legal request is still proved and the
        barrier of the refused transaction is really released.
        """
        stage_path, stage_sha, pass_payload = self.run_chain(
            "helper0", "chain-run-pass", 0, "ADMISSION_HELPER_PASS\n")
        _stage_path, _stage_sha, fail_payload = self.run_chain(
            "helper1", "chain-run-fail", 1, "TOOL_HELPER_EXPECTED_FAILURE\n")
        final_path, final_sha, packet_path = self.build_final(
            stage_path, stage_sha,
            [(pass_payload, "L3_SUCCESS", "helper0", "chain-run-pass",
              "chain-pass-001", False),
             (fail_payload, "L3_EXPECTED_FAILURE", "helper1", "chain-run-fail",
              "chain-fail-001", True)])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the complete chain is admissible before the change")
        authority = self.authority_dir()
        journal = authority / "journal.jsonl"
        state_path = authority / "state.json"
        original_journal = journal.read_bytes()
        original_state = state_path.read_bytes()
        target_run = self.target_run()
        cancel_args = argparse.Namespace(
            release=str(stage_path), expected_release_sha256=stage_sha,
            owner_task=self.owner_task, run_id=target_run)
        result = runner.command_request_cancel(cancel_args)
        self.assertEqual(result.get("result"), "ALREADY_TERMINAL",
                         "the first late cancellation is recorded: %s" % result)
        first_journal = journal.read_bytes()
        first_state = state_path.read_bytes()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the chain with its late cancellation is admissible")
        requests = json.loads(first_state.decode("utf-8")).get("late_cancel_requests") or []
        self.assertEqual(len(requests), 1,
                         "the authority keeps the one request: %s" % requests)
        first_request_id = requests[0].get("request_id")
        self.assertTrue(first_request_id.startswith("late-cancel-"),
                        "the request has its own id: %s" % requests[0])
        fixed_token = first_request_id[len("late-cancel-"):]
        real_token_hex = runner.secrets.token_hex

        def token_hex(nbytes=None):
            # Only the six byte request id is fixed: the eight byte event
            # id of the journal is still generated on its own.
            if nbytes == 6:
                return fixed_token
            return real_token_hex(nbytes)

        try:
            with mock.patch.object(runner.secrets, "token_hex", side_effect=token_hex):
                with self.assertRaises(runner.AdmissionError) as raised:
                    runner.command_request_cancel(cancel_args)
            self.assertEqual(raised.exception.reason, "LATE_CANCEL_CANDIDATE_NOT_PROVEN",
                             "the repeated request id is refused: %s" % raised.exception)
            problems = (raised.exception.detail or {}).get("problems") or []
            self.assertTrue(any("the late cancellation names more than one kept request"
                                in problem for problem in problems),
                            "the repeated request id is named: %s" % problems)
            self.assertTrue(any("the kept request is kept twice" in problem
                                for problem in problems),
                            "the kept request is named twice: %s" % problems)
            # Nothing was written: the state and the journal are the very
            # same bytes and the barrier of the refused transaction is gone.
            self.assertEqual(state_path.read_bytes(), first_state,
                             "the refused transaction wrote no state byte")
            self.assertEqual(journal.read_bytes(), first_journal,
                             "the refused transaction wrote no journal byte")
            refused_state = json.loads(state_path.read_bytes().decode("utf-8"))
            self.assertFalse(refused_state.get("pending_audit"),
                             "no pending audit is left behind")
            self.assertIsNone(refused_state.get("write_lease"),
                              "no write lease is left behind")
            self.assertEqual(refused_state.get("committed_head"),
                             json.loads(first_state.decode("utf-8")).get("committed_head"),
                             "the committed head did not move")
            self.assertEqual(len(refused_state.get("late_cancel_requests") or []), 1,
                             "the first legal request is the only one that is kept")
            self.assertFalse((authority / "lock").exists(),
                             "the barrier of the refused transaction is released")
            # The first legal request is still proved.
            self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                             "the first legal request is still proved: %s" % problems)
        finally:
            journal.write_bytes(original_journal)
            state_path.write_bytes(original_state)
        problems = checker.check(final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the restored chain is admissible again: %s" % problems)


    def run_with_a_published_slot_of_another_generation(self, generation):
        """The published slot of a two slot chain with another generation.

        The premise is the real two slot chain of this project: both runs
        really published themselves and the authority is READY.  Only the
        **generation** of the current slot takes the given value: the
        journal, the head, the receipt, the terminal and the whole package
        stay exactly as they were.

        The three entries are called on that same state: the status and the
        independent checker are read only and the real write entry either
        refuses or is granted its lease.  The facts are collected from the
        bytes that the entries really left on the disk, and the fixture is
        restored in the end.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        authority = self.authority_dir()
        state_path = authority / "state.json"
        journal_path = authority / "journal.jsonl"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        stage_root = Path(json.loads(
            (self.root / "L3_CHAIN.json").read_text())["state_root"])
        receipt_path = stage_root / "receipts" / (self.target_run() + ".json")
        original_receipt = receipt_path.read_bytes() if receipt_path.is_file() else None
        broken = json.loads(original_state.decode("utf-8"))
        slot = broken.get("slot") or {}
        slot["generation"] = generation
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        broken_state = state_path.read_bytes()
        stage_path = self.root / "L3_CHAIN.json"
        stage_sha = sha256_of(stage_path)
        observed = {"broken_state": broken_state,
                    "original_state": original_state,
                    "original_journal": original_journal,
                    "original_receipt": original_receipt,
                    "receipt_path": str(receipt_path)}
        try:
            status = runner.command_status(argparse.Namespace(
                release=str(stage_path), expected_release_sha256=stage_sha,
                owner_task=self.owner_task))
            observed["status"] = status
            observed["state_after_status"] = state_path.read_bytes()
            observed["journal_after_status"] = journal_path.read_bytes()
            observed["receipt_after_status"] = (
                receipt_path.read_bytes() if receipt_path.is_file() else None)
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            observed["problems"] = problems
            observed["reads"] = self.run_evidence_reads(read_paths, self.chain_evidence_layout())
            observed["state_after_check"] = state_path.read_bytes()
            observed["journal_after_check"] = journal_path.read_bytes()
            observed["receipt_after_check"] = (
                receipt_path.read_bytes() if receipt_path.is_file() else None)
            refused = None
            lease = None
            try:
                lease = runner.command_begin_write(argparse.Namespace(
                    release=str(stage_path), expected_release_sha256=stage_sha,
                    owner_task=self.owner_task))
            except runner.AdmissionError as error:
                refused = error
            observed["refused"] = refused
            observed["lease"] = lease
            observed["state_after_write"] = state_path.read_bytes()
            observed["journal_after_write"] = journal_path.read_bytes()
            observed["receipt_after_write"] = (
                receipt_path.read_bytes() if receipt_path.is_file() else None)
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        return observed

    def assert_the_published_slot_of_another_generation_is_refused(self, observed):
        """Every entry refuses the slot whose generation is of another type."""
        status = observed["status"]
        self.assertNotEqual(status.get("admission"), "READY",
                            "the authority is not executable: %s" % status)
        problems = status.get("history_problems") or []
        self.assertTrue(any("generation" in problem for problem in problems),
                        "the status names the generation: %s" % problems)
        # The independent checker refuses the package before it reads one
        # piece of the evidence of the run.
        self.assertTrue(observed["problems"],
                        "the package is refused: %s" % observed["problems"])
        self.assertTrue(any("generation" in problem for problem in observed["problems"]),
                        "the checker names the generation: %s" % observed["problems"])
        self.assertEqual(observed["reads"], [],
                         "no evidence of the run is read below the refusal: %s"
                         % observed["reads"])
        # The real write entry is refused and it writes nothing.
        self.assertIsNotNone(observed["refused"],
                             "the write entry is refused: %s" % observed["lease"])
        self.assertEqual(observed["refused"].reason, "SLOT_ANCHOR_UNRESOLVED",
                         "the broken slot is refused: %s" % observed["refused"])
        self.assertEqual(observed["state_after_write"], observed["broken_state"],
                         "the refused write entry wrote no state byte")
        self.assertEqual(observed["journal_after_write"], observed["original_journal"],
                         "the refused write entry wrote no journal byte")
        self.assertEqual(observed["state_after_status"], observed["broken_state"],
                         "the status wrote no state byte")
        self.assertEqual(observed["state_after_check"], observed["broken_state"],
                         "the checker wrote no state byte")
        self.assertEqual(observed["journal_after_status"], observed["original_journal"],
                         "the status wrote no journal byte")
        self.assertEqual(observed["journal_after_check"], observed["original_journal"],
                         "the checker wrote no journal byte")
        # The receipt of that run is the very same bytes after every entry.
        self.assertIsNotNone(observed["original_receipt"],
                              "the receipt of that run was written")
        self.assertEqual(observed["receipt_after_status"], observed["original_receipt"],
                         "the status did not touch the receipt of that run")
        self.assertEqual(observed["receipt_after_check"], observed["original_receipt"],
                         "the checker did not touch the receipt of that run")
        self.assertEqual(observed["receipt_after_write"], observed["original_receipt"],
                         "the refused write entry did not touch the receipt of that run")

    def test_a_published_slot_whose_generation_is_a_boolean_is_refused(self):
        """A boolean is not the integer generation of that terminal.

        The premise is the real two slot chain of this project with both
        publications real and the authority READY.  Only the generation of
        the **current slot** becomes a boolean: the journal, the head, the
        receipt and the whole package stay exactly as they were.

        The generation is one fact with one type: the status does not
        report that authority as executable any more, the independent
        checker refuses the package before it reads one piece of the
        evidence of the run, and the real write entry writes nothing.
        """
        observed = self.run_with_a_published_slot_of_another_generation(True)
        self.assert_the_published_slot_of_another_generation_is_refused(observed)

    def test_a_published_slot_whose_generation_is_a_float_is_refused(self):
        """A float is not the integer generation of that terminal.

        The premise is the real two slot chain of this project with both
        publications real and the authority READY.  Only the generation of
        the **current slot** becomes a float: the journal, the head, the
        receipt and the whole package stay exactly as they were.

        The generation is one fact with one type: the status does not
        report that authority as executable any more, the independent
        checker refuses the package before it reads one piece of the
        evidence of the run, and the real write entry writes nothing.
        """
        observed = self.run_with_a_published_slot_of_another_generation(1.0)
        self.assert_the_published_slot_of_another_generation_is_refused(observed)

    def test_a_published_slot_whose_generation_is_the_same_integer_is_accepted(self):
        """The same strict integer generation is the generation of that run.

        The premise is the real two slot chain of this project with both
        publications real and the authority READY.  The generation of the
        current slot takes the very integer that its terminal carries:
        nothing is broken.

        The healthy contract of the status is what it really is: the
        authority is READY and the status carries **no** list of history
        problems, because it only carries one when the history has
        problems.  The checker of that healthy package really reads the
        evidence of the run: the spy must see the six pieces, the sidecar,
        the credential and the receipt.  The write entry is granted and
        holds a real lease.
        """
        observed = self.run_with_a_published_slot_of_another_generation(1)
        status = observed["status"]
        self.assertEqual(status.get("admission"), "READY",
                         "the authority is executable: %s" % status)
        self.assertFalse(status.get("history_problems"),
                         "the healthy status carries no problem of the history: %s" % status)
        self.assertEqual(observed["problems"], [],
                         "the package is admissible: %s" % observed["problems"])
        # The healthy checker really reads the evidence of the run.
        state_root = Path(json.loads(
            (self.root / "L3_CHAIN.json").read_text())["state_root"])
        categories = {"piece": 0, "sidecar": 0, "credential": 0, "receipt": 0}
        for path in observed["reads"]:
            parent = os.path.dirname(path)
            if parent == str(self.recorder_dir):
                categories["piece"] += 1
            elif parent == str(state_root / "sidecars"):
                categories["sidecar"] += 1
            elif parent == str(state_root / "credentials"):
                categories["credential"] += 1
            elif parent == str(state_root / "receipts"):
                categories["receipt"] += 1
        for name in sorted(categories):
            self.assertGreater(categories[name], 0,
                               "the spy must see the %s of the run: %s"
                               % (name, observed["reads"]))
        self.assertIsNone(observed["refused"],
                          "the write entry is not refused: %s" % observed["lease"])
        self.assertIsNotNone(observed["lease"],
                              "the write entry is granted: %s" % observed["lease"])
        self.assertTrue(observed["lease"].get("write_lease"),
                        "the lease of the write entry is real: %s" % observed["lease"])


    def a_no_child_allocation(self):
        """The allocation of a run of this project that never creates a child.

        The run has a capture and a run id of its own, so that it never
        touches the pieces of the two runs of the chain.
        """
        return {"basename": "chain-nochild-001", "command_id": "helper0",
                "run_id": "chain-run-nochild", "phase": "TOOL_RUNTIME",
                "case_ids": ["PROC0-13"],
                "recorder_directory": str(self.recorder_dir)}

    def a_live_allocation(self):
        """The allocation of a run of this project that never starts a child.

        The run has a capture and a run id of its own, so that it never
        touches the pieces of the two runs of the chain.
        """
        return {"basename": "chain-live-001", "command_id": "helper0",
                "run_id": "chain-run-live", "phase": "TOOL_RUNTIME",
                "case_ids": ["PROC0-13"],
                "recorder_directory": str(self.recorder_dir)}

    def run_a_live_run_in_this_project(self):
        """A real run of this project that reserved its slot and never started a child.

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
        stage_path = self.root / "L3_CHAIN.json"
        stage_sha = sha256_of(stage_path)
        args = argparse.Namespace(
            release=str(stage_path), expected_release_sha256=stage_sha,
            owner_task=self.owner_task, command_id="helper0",
            run_id="chain-run-live")
        failure = None
        with mock.patch.object(runner.subprocess, "Popen",
                               side_effect=RuntimeError("the recorder could not be started")):
            try:
                runner.command_run(args)
            except Exception as error:
                failure = error
        self.assertIsNotNone(failure, "the run never started a child")
        state = json.loads((self.authority_dir() / "state.json").read_text())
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
        self.assertFalse((self.authority_dir() / "lock").exists(),
                         "the barrier of that transaction is released")
        records, _problems = checker.read_journal_events(self.project)
        actions = [record.get("action") for record in records
                   if (record.get("detail") or {}).get("run_id") == "chain-run-live"]
        self.assertEqual(actions, ["run-starting"],
                         "the journal holds the reservation of that run and no "
                         "terminal of it: %s" % actions)
        return state

    def run_a_no_child_run(self):
        """A real run of this project that never created a child.

        The release of that run is the file of the chain itself: the
        authority of this project is bound to that file and a run of another
        file is refused by the binding before it starts.

        The child is never created: the producer commits the slim no child
        terminal and the slot of that run becomes the current slot of the
        authority, while the two published runs of the chain keep their own
        slots, their receipts and their evidence.
        """
        stage_path = self.root / "L3_CHAIN.json"
        stage_sha = sha256_of(stage_path)
        args = argparse.Namespace(
            release=str(stage_path), expected_release_sha256=stage_sha,
            owner_task=self.owner_task, command_id="helper0",
            run_id="chain-run-nochild")
        failure = None
        with mock.patch.object(runner.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            try:
                runner.command_run(args)
            except runner.AdmissionError as error:
                failure = error
        self.assertIsNotNone(failure, "the run never had a child")
        self.assertEqual(failure.reason, "POPEN_FAILED_NO_CHILD",
                         "the reason of that run is named: %s" % failure.detail)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("run_id"), "chain-run-nochild",
                         "the current slot is the slot of that run: %s" % state)
        self.assertEqual(slot.get("resource_status"), "NO_CHILD",
                         "the current slot holds the resource of that run: %s" % state)
        self.assertTrue(slot.get("terminal"),
                        "the current slot holds the anchor of that event: %s" % state)
        return state

    def a_reused_allocation(self, basename):
        """The allocation of a run that reuses one run id in a later generation.

        The run has a capture and a run id of its own, so that no file ever
        books that run id twice and the file of the package is never
        written again.
        """
        return {"basename": basename, "command_id": "helper0",
                "run_id": "chain-run-reused", "phase": "TOOL_RUNTIME",
                "case_ids": ["PROC0-13"],
                "recorder_directory": str(self.recorder_dir)}

    def a_bridge_allocation(self):
        """The allocation of the run that really takes the slot over.

        The bridge is a run of **another** run id with a capture of its own.
        It is the run that replaces the slot between the two reservations
        of the reused run id: the reservation of the reused run id that
        comes after it is then a reservation of another run and not a
        second reservation of the same one.
        """
        return {"basename": "chain-bridge-001", "command_id": "helper0",
                "run_id": "chain-run-bridge", "phase": "TOOL_RUNTIME",
                "case_ids": ["PROC0-13"],
                "recorder_directory": str(self.recorder_dir)}

    def a_bridge_slot(self):
        """The authorised slot of the bridge run.

        The bridge really publishes, so its run must be qualified by a slot
        that names the same case, the same command, the same capture and
        the same run.  The expected failure of the chain is not reused
        here: the bridge is a run that succeeds.
        """
        return {"slot_id": "L3_BRIDGE", "approved_stage_release": "SELF",
                "command_id": "helper0", "capture_basename": "chain-bridge-001",
                "run_id": "chain-run-bridge", "level": "TOOL_RUNTIME",
                "expected_inner_exit": 0, "expected_failure_requirement": None}

    def a_reused_slot(self, basename):
        """The authorised slot of the run that reuses a run id.

        The reused run never has a child, so it is never published and it
        never writes a credential.  Its slot is registered anyway: it is
        the case binding of the run and it names the same command, the
        same capture and the same run.
        """
        return {"slot_id": "L3_REUSED", "approved_stage_release": "SELF",
                "command_id": "helper0", "capture_basename": basename,
                "run_id": "chain-run-reused", "level": "TOOL_RUNTIME",
                "expected_inner_exit": 0, "expected_failure_requirement": None}

    def a_ticket_file(self, release_id, generation, allocations, slots):
        """A release file of its own that books the given allocations.

        The file of the package is never written again: this file is a
        copy of it with its own release id, its own generation and its own
        allocations, and it is written once.
        """
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        release = dict(stage)
        release["release_id"] = release_id
        release["generation"] = generation
        release["capture_allocations"] = list(allocations)
        release["case_bindings"] = {
            "PROC0-13": {"required_evidence": list(slots), "alternatives": []}}
        path = self.root / (release_id + ".json")
        path.write_text(json.dumps(release, indent=2, sort_keys=True))
        return path, sha256_of(path)

    def rebind_the_authority_to(self, path, release_sha):
        """The authority takes the binding of that ticket with an explicit rebind."""
        rebind_args = argparse.Namespace(
            release=str(path), expected_release_sha256=release_sha,
            owner_task=self.owner_task)
        runner.command_rebind(rebind_args)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        self.assertEqual(state.get("bound_release_sha256"), release_sha,
                         "the authority is bound to that ticket: %s" % state)
        return state

    def run_a_no_child_run_of(self, path, release_sha, run_id, basename):
        """A real run of that ticket that never creates a child.

        The child is never created: the producer commits the slim no child
        terminal and the slot of that run holds the anchor of that event.
        The anchor is read back from the disk: the test never writes an
        anchor of its own.
        """
        args = argparse.Namespace(
            release=str(path), expected_release_sha256=release_sha,
            owner_task=self.owner_task, command_id="helper0", run_id=run_id)
        failure = None
        with mock.patch.object(runner.subprocess, "Popen",
                               side_effect=OSError(13, "cannot exec")):
            try:
                runner.command_run(args)
            except runner.AdmissionError as error:
                failure = error
        self.assertIsNotNone(failure, "the run never had a child")
        self.assertEqual(failure.reason, "POPEN_FAILED_NO_CHILD",
                         "the reason of that run is named: %s" % failure.detail)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("run_id"), run_id,
                         "the current slot is the slot of that run: %s" % state)
        self.assertEqual(slot.get("resource_status"), "NO_CHILD",
                         "the current slot holds the resource of that run: %s" % state)
        self.assertEqual(slot.get("capture_basename"), basename,
                         "the current slot holds the capture of that run: %s" % state)
        anchor = slot.get("terminal") or {}
        self.assertTrue(anchor.get("event_id"),
                        "the current slot holds the anchor of that event: %s" % state)
        return dict(anchor)

    def run_the_bridge_of(self, path, release_sha):
        """A real run of another run id that really publishes and takes the slot over.

        The bridge is the ordinary successful run of this project: the
        helper that passes, with its own inner exit and its own log.  The
        expected failure of the chain is not reused here: the bridge
        succeeds and it publishes.
        """
        self.fake.inner_exit = 0
        self.fake.log_text = "ADMISSION_HELPER_PASS\n"
        args = argparse.Namespace(
            release=str(path), expected_release_sha256=release_sha,
            owner_task=self.owner_task, command_id="helper0",
            run_id="chain-run-bridge")
        try:
            payload = runner.command_run(args)
        except runner.AdmissionError as error:
            self.fail("the bridge run was refused: %s" % error.detail)
        finally:
            self.fake.inner_exit = 0
            self.fake.log_text = "chain log\n"
        self.assertTrue(payload.get("admitted"),
                        "the bridge really publishes: %s" % payload)
        self.assertEqual(payload.get("admission"), "READY",
                         "the bridge really publishes: %s" % payload)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("run_id"), "chain-run-bridge",
                         "the bridge really took the slot over: %s" % state)
        self.assertEqual(slot.get("publication"), "COMMITTED",
                         "the bridge really published: %s" % state)
        self.assertEqual(slot.get("resource_status"), "CLEAN",
                         "the bridge really settled its resource: %s" % state)
        self.assertEqual(payload.get("inner_exit"), 0,
                         "the bridge really ran the passing helper: %s" % payload)
        return payload

    def the_reservations_of(self, run_id):
        """Every committed reservation of that run id, in the order of the journal."""
        records, _problems = checker.read_journal_events(self.project)
        return [record for record in records
                if record.get("action") == "run-starting"
                and (record.get("detail") or {}).get("run_id") == run_id]

    def the_receipt_path_of(self, run_id):
        """The path of the receipt of that run in the state root of this project."""
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        return Path(stage["state_root"]) / runner.RECEIPTS_DIRNAME / (run_id + ".json")

    def receipts_of_the_package(self):
        """The receipt of every run that the stage release of this project books.

        The existence of a receipt is a fact of its own: a run that never
        had a child has no receipt at all, and that absence is never
        written as the same value as a receipt that could not be read.
        """
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        state_root = Path(stage["state_root"])
        receipts = {}
        for allocation in stage.get("capture_allocations") or []:
            run_id = allocation["run_id"]
            receipts[run_id] = state_root / "receipts" / (run_id + ".json")
        return receipts

    def snapshot_of_the_receipts(self, receipts):
        """The existence and the bytes of every receipt of the package.

        The two facts are kept apart: a receipt that is not there and a
        receipt whose bytes could not be read are two different things and
        they never collapse into one value.
        """
        return {run_id: (path.is_file(),
                         path.read_bytes() if path.is_file() else None)
                for run_id, path in receipts.items()}

    def the_facts_of_the_authority(self):
        """The state, the journal and every receipt of the package as they are now.

        The three facts are read from the disk and they are kept apart: the
        state and the journal are bytes and every receipt carries its own
        existence beside its bytes.
        """
        receipts = self.receipts_of_the_package()
        return {
            "state": (self.authority_dir() / "state.json").read_bytes(),
            "journal": (self.authority_dir() / "journal.jsonl").read_bytes(),
            "receipts": self.snapshot_of_the_receipts(receipts),
        }

    def the_published_receipts_of_the_package(self):
        """The receipts of the two published runs of the package, as they are now.

        The existence of a receipt is a fact of its own: the receipt of a
        run that was really published is a file and its bytes can be read.
        It is never defaulted to an absence, and the two facts are kept
        apart: a receipt that is not there and a receipt whose bytes could
        not be read never collapse into one value.
        """
        receipts = self.receipts_of_the_package()
        published = {}
        for run_id in ("chain-run-pass", "chain-run-fail"):
            path = receipts.get(run_id)
            published[run_id] = (bool(path is not None and path.is_file()),
                                 path.read_bytes() if path is not None and path.is_file()
                                 else None)
        return published

    def assert_the_published_receipts_are_there(self, published, label):
        """Every published receipt of the package is a file with readable bytes.

        The bytes of a receipt that could not be read are never allowed to
        pass for the bytes of a receipt that is not there: the existence
        and the bytes are two facts and both of them are proved here.
        """
        self.assertEqual(sorted(published), ["chain-run-fail", "chain-run-pass"],
                         "the two published runs of the package are the ones that "
                         "are sampled: %s" % published)
        for run_id, (existed, blob) in sorted(published.items()):
            self.assertTrue(existed,
                            "the receipt of %s is there %s: %s" % (run_id, label, published))
            self.assertIsNotNone(blob,
                                 "the receipt of %s is readable %s: %s"
                                 % (run_id, label, published))

    def assert_the_refused_check_wrote_nothing(self, actual, broken_state,
                                                original_journal, original_receipts):
        """The tested path wrote nothing at all.

        The state is the broken baseline that the injection left behind and
        the journal and the receipts are the originals of the package.  The
        existence of a receipt is a fact of its own: a receipt that is not
        there and a receipt whose bytes could not be read never collapse
        into one value.
        """
        self.assertEqual(actual["state"], broken_state,
                         "the refused check wrote no state byte")
        self.assertEqual(actual["journal"], original_journal,
                         "the refused check wrote no journal byte")
        self.assertEqual(actual["receipts"], original_receipts,
                         "the refused check wrote no receipt byte")
        state = json.loads(actual["state"].decode("utf-8"))
        baseline = json.loads(broken_state.decode("utf-8"))
        self.assertIsNone(state.get("write_lease"),
                          "no write lease is left behind: %s" % state)
        self.assertFalse(state.get("pending_audit"),
                         "no pending write is left behind: %s" % state)
        self.assertEqual(state.get("committed_head"), baseline.get("committed_head"),
                         "the committed head did not move")
        self.assertEqual(state.get("sequence"), baseline.get("sequence"),
                         "the state did not advance")

    def check_with_a_broken_no_child_slot(self, mutate, named):
        """The checker against an authority whose current no child slot is broken.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted that
        package, then a real run of the same project never created a child
        and committed its slim no child terminal as the current slot of the
        authority.

        Only the field that the mutation touches is broken: the journal, the
        head, the receipts, the two published slots and the whole package
        keep their bytes.  The checker refuses the package through the
        global history gate of the authority, it names the broken field and
        it reads no piece of the evidence of the old package below that
        refusal.

        The facts of the tested path are collected **before** the cleanup
        restores the authority: the state, the journal and every receipt of
        the old package are read from the disk as the tested run really
        left them.  The collection is a read of the test and not a business
        read of the checker: it happens after the read probe is closed and
        it is never counted as one.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_no_child_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        # The receipts of the two published runs are sampled **before** the
        # append: their existence and their bytes are facts of their own
        # and they are never defaulted to an absence.
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        self.run_a_no_child_run()
        # The append is over and the injection is not made yet: the two
        # receipts of the old package are sampled again, on their own, and
        # they are compared with the bytes of before the append.
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original = self.the_facts_of_the_authority()
        original_state = original["state"]
        original_journal = original["journal"]
        original_receipts = original["receipts"]
        layout = self.chain_evidence_layout()
        problems = []
        read_paths = []
        broken_state = None
        actual = {}
        try:
            broken = json.loads(original_state.decode("utf-8"))
            slot = broken.get("slot") or {}
            mutate(slot)
            broken["slot"] = slot
            state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
            broken_state = state_path.read_bytes()
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, original_journal, original_receipts)
        # The baseline of the refused check is not a false proof: the two
        # receipts of the old package are the ones that were really there
        # before the append and their bytes are the bytes of that moment.
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        # A run that never had a child has no receipt at all and that
        # absence is a fact of its own.
        self.assertEqual(original_receipts.get("chain-run-nochild"), (False, None),
                         "the run that never had a child has no receipt: %s"
                         % original_receipts)
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any(named in problem for problem in problems),
                        "the broken field is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)

    def test_a_no_child_authority_keeps_the_old_package_verifiable(self):
        """A no child authority does not take the old package down.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted it, then a
        real run of the same project never created a child and committed
        its slim no child terminal as the current slot of the authority.

        The old package is still a package of two complete runs and the
        checker still admits it: the current slot of the authority is the
        slot of the run that never had a child and it is the slot of
        neither of them.  The healthy checker really reads the evidence of
        the old package: the spy must see the six pieces, the sidecar, the
        credential and the receipt.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_no_child_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable")
        self.run_a_no_child_run()
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))

    def test_the_checker_refuses_a_no_child_slot_whose_generation_is_a_boolean(self):
        """A boolean is not the integer generation of that slot.

        The premise is the real one: the old package of two complete runs
        is really verifiable and the current slot of the authority is the
        slot of a run that never had a child.  Only the generation of that
        slot becomes a boolean.

        The slim no child record carries no generation to compare the slot
        with: the shape of the slot is the only place where that fact can
        be proved.  The checker refuses the package through the global
        history gate, it names the field and it reads no piece of the
        evidence of the old package below that refusal.
        """
        self.check_with_a_broken_no_child_slot(
            lambda slot: slot.__setitem__("generation", True),
            "the generation of the current slot is not a strict integer")

    def test_the_checker_refuses_a_no_child_slot_whose_generation_is_a_float(self):
        """A float is not the integer generation of that slot.

        The premise is the real one and only the generation of the current
        no child slot becomes a float.  A float is not the integer one and
        the shape of the slot is refused before any piece of the evidence
        of the old package is read.
        """
        self.check_with_a_broken_no_child_slot(
            lambda slot: slot.__setitem__("generation", 1.0),
            "the generation of the current slot is not a strict integer")

    def test_the_checker_refuses_a_no_child_slot_whose_generation_is_negative(self):
        """A negative generation is not the generation of a release.

        The premise is the real one and only the generation of the current
        no child slot becomes a negative integer.  The generation of a
        release is a non negative integer and a negative one is refused
        with its own reason.
        """
        self.check_with_a_broken_no_child_slot(
            lambda slot: slot.__setitem__("generation", -1),
            "the generation of the current slot is negative")

    def test_the_checker_refuses_a_no_child_slot_whose_generation_is_a_string(self):
        """A string is not the integer generation of that slot.

        The premise is the real one and only the generation of the current
        no child slot becomes a string.  The generation is one fact with one
        type and the string is never read as the integer that it spells.
        """
        self.check_with_a_broken_no_child_slot(
            lambda slot: slot.__setitem__("generation", "1"),
            "the generation of the current slot is not a strict integer")

    def test_the_checker_refuses_a_no_child_slot_whose_run_id_is_null(self):
        """A null run is not the run of that slot.

        The premise is the real one and only the run of the current no
        child slot becomes null.  A null is a value of a fact and it is
        never read as the absence of that fact.
        """
        self.check_with_a_broken_no_child_slot(
            lambda slot: slot.__setitem__("run_id", None),
            "the run of the current slot is not an identifier of the approved syntax")

    def test_the_checker_refuses_a_no_child_slot_whose_run_id_is_empty(self):
        """An empty run is not the run of that slot.

        The premise is the real one and only the run of the current no
        child slot becomes empty.  An empty name is not an identifier of
        the approved syntax and it is never read as one.
        """
        self.check_with_a_broken_no_child_slot(
            lambda slot: slot.__setitem__("run_id", ""),
            "the run of the current slot is not an identifier of the approved syntax")

    def test_the_checker_refuses_a_no_child_slot_whose_run_id_is_not_an_identifier(self):
        """A run of another syntax is not the run of that slot.

        The premise is the real one and only the run of the current no
        child slot becomes a name that the approved syntax does not allow.
        The rule of that syntax is the one that the release already applies
        to every run that it books: no new syntax is invented here.
        """
        self.check_with_a_broken_no_child_slot(
            lambda slot: slot.__setitem__("run_id", "run id"),
            "the run of the current slot is not an identifier of the approved syntax")


    def test_the_checker_admits_the_old_package_of_a_live_authority(self):
        """A run in flight does not take the old package down.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted it, then a
        real run of the same project reserved its slot and never started a
        child, so the current slot of the authority is a live slot without
        a terminal anchor.

        The old package is still a package of two complete runs and the
        checker still admits it: the current slot of the authority is the
        slot of the run that is in flight and it is the slot of neither of
        them.  The healthy checker really reads the evidence of the old
        package: the spy must see the six pieces, the sidecar, the
        credential and the receipt.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_live_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable")
        self.run_a_live_run_in_this_project()
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))

    def test_the_checker_refuses_a_live_slot_whose_command_is_not_a_name(self):
        """A live slot carries the same identity as any other slot.

        The premise is the real one: a real run of this project reserved
        its slot and its recorder was never created, so the current slot
        of the authority is STARTING and it has **no terminal anchor**.

        Only the command of that slot becomes a value that is not a name.
        The absence of the anchor is not an excuse for the shape: the
        checker refuses the package through the global history gate, it
        names the broken field and it reads no piece of the evidence of
        the old package below that refusal.

        The facts of the tested path are collected **before** the cleanup
        restores the authority: the state, the journal and every receipt of
        the old package are read from the disk as the tested run really
        left them, and the collection is a read of the test and never a
        business read of the checker.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_live_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        # The receipts of the two published runs are sampled **before** the
        # append: their existence and their bytes are facts of their own
        # and they are never defaulted to an absence.
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        self.run_a_live_run_in_this_project()
        # The append is over and the injection is not made yet: the two
        # receipts of the old package are sampled again, on their own, and
        # they are compared with the bytes of before the append.
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original = self.the_facts_of_the_authority()
        original_state = original["state"]
        original_journal = original["journal"]
        original_receipts = original["receipts"]
        layout = self.chain_evidence_layout()
        problems = []
        read_paths = []
        broken_state = None
        actual = {}
        try:
            broken = json.loads(original_state.decode("utf-8"))
            slot = broken.get("slot") or {}
            slot["command_id"] = 42
            broken["slot"] = slot
            state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
            broken_state = state_path.read_bytes()
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, original_journal, original_receipts)
        # The baseline of the refused check is not a false proof: the two
        # receipts of the old package are the ones that were really there
        # before the append and their bytes are the bytes of that moment.
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        # A run that never had a child has no receipt at all and that
        # absence is a fact of its own.
        self.assertEqual(original_receipts.get("chain-run-live"), (False, None),
                         "the run that is in flight has no receipt: %s"
                         % original_receipts)
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any("the command of the current slot is not a name" in problem
                            for problem in problems),
                        "the broken field is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)


    def test_the_checker_refuses_an_anchor_of_an_older_generation(self):
        """The anchor of the current slot must be the terminal of this reservation.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted that
        package.  Then the reused run id is reserved twice in two later
        generations and a run of **another** run id takes the slot over
        between the two reservations.

        The bridge matters: the identity relation of the commit refuses a
        transaction that takes over the slot of the **same** run in
        another generation, so a second reservation of that run id could
        never be reached without a run of another run id in between.  The
        bridge is that run: it really publishes and it really replaces the
        slot.  The first reservation of the reused run id never created a
        child and the second one never created a child either, so the
        authority holds two real no child anchors of that one run id, and
        the current slot holds the terminal of the **second** reservation.

        Only the anchor object of the current slot is replaced by the
        anchor of the older generation: the event id and the sequence are
        the two real values of that older event and they are replaced as a
        pair.  The journal, the head, the two published slots and the
        whole package keep their bytes.

        The run id of a ticket may be used again by a later generation, so
        a terminal that carries that run id is not the terminal of the
        reservation that the current slot holds.  The checker refuses the
        package through the global history gate of the authority, it names
        the broken relation and it reads no piece of the evidence of the
        old package below that refusal.

        The facts of the tested path are collected **before** the cleanup
        restores the authority.  The receipts of the two published runs
        are sampled before the append, after the append and after the
        refused check: their existence and their bytes are three facts and
        none of them is ever defaulted to an absence.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain()
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        # The receipts of the two published runs are sampled **before** the
        # append: their existence and their bytes are facts of their own
        # and they are never defaulted to an absence.
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        # The first ticket of the reused run id: the run is really reserved
        # and its child is never created, so the authority holds a real no
        # child anchor of that run id.
        ticket_a_path, ticket_a_sha = self.a_ticket_file(
            "CHAIN_REUSED_A", 2, [self.a_reused_allocation("chain-reuse-001")],
            [self.a_reused_slot("chain-reuse-001")])
        self.rebind_the_authority_to(ticket_a_path, ticket_a_sha)
        older = self.run_a_no_child_run_of(ticket_a_path, ticket_a_sha,
                                           "chain-run-reused", "chain-reuse-001")
        # The second ticket books **two** allocations: the bridge and the
        # reused run id.  The bridge is a run of another run id that really
        # publishes and really takes the slot over; it is what makes the
        # reservation of the reused run id that follows it a reservation of
        # another run and not a second reservation of the same one.  The
        # ticket is written once and it is never written again.
        ticket_c_path, ticket_c_sha = self.a_ticket_file(
            "CHAIN_REUSED_C", 3,
            [self.a_bridge_allocation(), self.a_reused_allocation("chain-reuse-002")],
            [self.a_bridge_slot(), self.a_reused_slot("chain-reuse-002")])
        self.rebind_the_authority_to(ticket_c_path, ticket_c_sha)
        self.run_the_bridge_of(ticket_c_path, ticket_c_sha)
        # The receipt of the bridge is sampled right after that run and
        # before the injection: it is the proof that the bridge really
        # published and it is the baseline of the refused check.
        bridge_receipt = self.the_receipt_path_of("chain-run-bridge")
        self.assertTrue(bridge_receipt.is_file(),
                        "the bridge really published and wrote its receipt: %s"
                        % bridge_receipt)
        bridge_receipt_before = bridge_receipt.read_bytes()
        newer = self.run_a_no_child_run_of(ticket_c_path, ticket_c_sha,
                                           "chain-run-reused", "chain-reuse-002")
        # The premise is proved: the reused run id was really reserved
        # twice, by two different captures, the bridge really took the slot
        # over between them, and the current slot holds the terminal of the
        # **second** reservation of that run id.
        reservations = self.the_reservations_of("chain-run-reused")
        self.assertEqual(len(reservations), 2,
                         "the reused run id was really reserved twice: %s" % reservations)
        self.assertEqual((reservations[0].get("detail") or {}).get("basename"),
                         "chain-reuse-001",
                         "the first reservation has its own capture: %s" % reservations[0])
        self.assertEqual((reservations[1].get("detail") or {}).get("basename"),
                         "chain-reuse-002",
                         "the second reservation has its own capture: %s" % reservations[1])
        bridge_reservations = self.the_reservations_of("chain-run-bridge")
        self.assertEqual(len(bridge_reservations), 1,
                         "the bridge was really reserved once: %s" % bridge_reservations)
        self.assertGreater(reservations[1].get("sequence"),
                           bridge_reservations[0].get("sequence"),
                           "the second reservation of the reused run id comes after the "
                           "bridge: %s" % reservations)
        self.assertNotEqual(reservations[0].get("event_id"),
                            reservations[1].get("event_id"),
                            "the two reservations of that run id are two events: %s"
                            % reservations)
        records, _problems = checker.read_journal_events(self.project)
        no_child = [record for record in records
                    if record.get("action") == "run-no-child"
                    and (record.get("detail") or {}).get("run_id") == "chain-run-reused"]
        self.assertEqual(len(no_child), 2,
                         "the reused run id really closed twice without a child: %s"
                         % records)
        self.assertGreater(no_child[1].get("sequence"),
                           reservations[1].get("sequence"),
                           "the second terminal comes after the second reservation: %s"
                           % no_child)
        self.assertGreater(newer.get("sequence"), older.get("sequence"),
                           "the second anchor is the later one")
        self.assertNotEqual(newer.get("event_id"), older.get("event_id"),
                            "the two anchors are two different events")
        self.assertGreater(newer.get("sequence"), reservations[1].get("sequence"),
                           "the anchor of the current slot is the terminal of its own "
                           "reservation")
        self.assertLess(older.get("sequence"), reservations[1].get("sequence"),
                        "the anchor of the older generation is before the reservation "
                        "of the current slot: that is the defect under test")
        # The append is over and the injection is not made yet: the two
        # receipts of the old package are sampled again, on their own, and
        # they are compared with the bytes of before the append.
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        layout = self.chain_evidence_layout()
        # The healthy anchor of the current slot keeps the old package
        # verifiable and the checker really reads its evidence.
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable under the healthy anchor: %s"
                         % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))
        # Only the anchor object of the current slot is replaced by the
        # anchor of the older generation.
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = self.the_facts_of_the_authority()
        original_receipts = original["receipts"]
        broken = json.loads(original_state.decode("utf-8"))
        slot = dict(broken.get("slot") or {})
        slot["terminal"] = {"event_id": older.get("event_id"),
                            "sequence": older.get("sequence")}
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        broken_state = state_path.read_bytes()
        try:
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, original_journal, original_receipts)
        # The baseline of the refused check is not a false proof: the two
        # receipts of the old package are the ones that were really there
        # before the append and their bytes are the bytes of that moment.
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        # The run that reused the run id never had a child and it has no
        # receipt at all: that absence is a fact of its own.
        reused_receipt = self.the_receipt_path_of("chain-run-reused")
        self.assertFalse(reused_receipt.exists(),
                         "the run that never had a child has no receipt: %s"
                         % reused_receipt)
        # The bridge really published: it has a receipt of its own and the
        # refused check did not touch it.
        self.assertTrue(bridge_receipt.is_file(),
                        "the bridge really published and wrote its receipt: %s"
                        % bridge_receipt)
        self.assertEqual(bridge_receipt.read_bytes(), bridge_receipt_before,
                         "the refused check wrote no byte of the receipt of the bridge")
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any("the slot terminal anchor does not name a terminal "
                            "after the reservation of that run" in problem
                            for problem in problems),
                        "the broken relation is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)


    def test_the_checker_refuses_a_live_slot_whose_reservation_does_not_match(self):
        """A live slot must be the slot of the reservation that the history holds.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted that
        package.  Then a real run of the same project reserved its slot
        and its recorder was never created, so the current slot of the
        authority is STARTING and it has **no terminal anchor**.  The
        shape of that slot is legal and the run really has no terminal.

        Only the **command** of that live slot becomes another legal name.
        The slot is then not the slot of the reservation that the history
        holds for that run, and the absence of a terminal is not the
        reason: the checker refuses the package through the global history
        gate of the authority, it names the reservation and it reads no
        piece of the evidence of the old package below that refusal.

        The facts of the tested path are collected **before** the cleanup
        restores the authority, and the receipts of the two published runs
        are sampled before the append, after the append and after the
        refused check: their existence and their bytes are three facts and
        none of them is ever defaulted to an absence.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_live_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        # The receipts of the two published runs are sampled **before** the
        # append: their existence and their bytes are facts of their own
        # and they are never defaulted to an absence.
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        self.run_a_live_run_in_this_project()
        # The append is over and the injection is not made yet: the two
        # receipts of the old package are sampled again, on their own, and
        # they are compared with the bytes of before the append.
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        layout = self.chain_evidence_layout()
        # The healthy live slot keeps the old package verifiable and the
        # checker really reads the evidence of that package.
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable under the healthy slot: %s"
                         % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))
        # Only the command of the live slot becomes another legal name: the
        # shape of that field is legal and only the relation with the
        # reservation of the run is broken.
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = self.the_facts_of_the_authority()
        original_receipts = original["receipts"]
        broken = json.loads(original_state.decode("utf-8"))
        slot = dict(broken.get("slot") or {})
        slot["command_id"] = "helper-other"
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        broken_state = state_path.read_bytes()
        try:
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, original_journal, original_receipts)
        # The baseline of the refused check is not a false proof: the two
        # receipts of the old package are the ones that were really there
        # before the append and their bytes are the bytes of that moment.
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any("the reservation of the current slot cannot be proved"
                            in problem for problem in problems),
                        "the broken relation is named: %s" % problems)
        self.assertFalse(any("the command of the current slot is not a name"
                             in problem for problem in problems),
                         "the shape of that field is legal: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)


    def test_the_checker_refuses_a_no_child_slot_that_claims_to_be_in_flight(self):
        """A run that really closed cannot be declared to be in flight.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted that
        package.  Then a real run of the same project never created a
        child and committed its slim no child terminal as the current
        slot of the authority: that slot is TERMINAL, its resource is
        NO_CHILD, its publication is NONE and it holds the anchor of that
        very event.  Under that healthy terminal the old package is still
        verifiable and the checker really reads the four kinds of
        evidence of it.

        Only the lifecycle of that slot is changed: the authority phase
        and the slot phase are both STARTING now, because they express
        one and the same fact.  Every other fact keeps its value: the
        anchor of the committed terminal of that run is still the anchor
        of that slot.

        A run in flight has not committed a terminal, so that slot cannot
        hold the anchor of one: the checker refuses the package through
        the global history gate, it names the contradiction and it reads
        no piece of the evidence of the old package below that refusal.

        The facts of the tested path are collected **before** the cleanup
        restores the authority: the state, the journal and every receipt
        of the old package are read from the disk as the tested run
        really left them, and the collection is a read of the test and
        never a business read of the checker.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_no_child_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        # The receipts of the two published runs are sampled **before** the
        # append: their existence and their bytes are facts of their own
        # and they are never defaulted to an absence.
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        self.run_a_no_child_run()
        # The append is over and the injection is not made yet: the two
        # receipts of the old package are sampled again, on their own, and
        # they are compared with the bytes of before the append.
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        layout = self.chain_evidence_layout()
        # The healthy terminal of the current slot keeps the old package
        # verifiable and the checker really reads its evidence.
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable under the healthy "
                         "terminal: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original = self.the_facts_of_the_authority()
        original_state = original["state"]
        original_journal = original["journal"]
        original_receipts = original["receipts"]
        problems = []
        read_paths = []
        broken_state = None
        actual = {}
        try:
            broken = json.loads(original_state.decode("utf-8"))
            slot = dict(broken.get("slot") or {})
            # The lifecycle of the slot is one fact: the authority phase and
            # the slot phase are changed together, so that the case does
            # not fall into an earlier gate.  The anchor of the committed
            # terminal of that run stays the anchor of that slot.
            slot["phase"] = "STARTING"
            broken["slot"] = slot
            broken["phase"] = "STARTING"
            self.assertEqual((broken.get("slot") or {}).get("terminal"),
                             (json.loads(original_state.decode("utf-8"))
                              .get("slot") or {}).get("terminal"),
                             "the anchor of the committed terminal is untouched")
            state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
            broken_state = state_path.read_bytes()
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, original_journal, original_receipts)
        # The baseline of the refused check is not a false proof: the two
        # receipts of the old package are the ones that were really there
        # before the append and their bytes are the bytes of that moment.
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        # The run that never had a child has no receipt at all and that
        # absence is a fact of its own.
        self.assertEqual(original_receipts.get("chain-run-nochild"), (False, None),
                         "the run that never had a child has no receipt: %s"
                         % original_receipts)
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any("the slot of a run in flight cannot hold the anchor "
                            "of a committed terminal" in problem
                            for problem in problems),
                        "the contradiction is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)


    def a_never_qualified_allocation(self):
        """The allocation of a run of this project that never qualified.

        The run has a capture and a run id of its own, so that it never
        touches the pieces of the two runs of the chain.
        """
        return {"basename": "chain-unqualified-001", "command_id": "helper0",
                "run_id": "chain-run-unqualified", "phase": "TOOL_RUNTIME",
                "case_ids": ["PROC0-13"],
                "recorder_directory": str(self.recorder_dir)}

    def run_a_never_qualified_run(self):
        """A real run of this project that closed but never qualified.

        The premise is the real one: the child of the run really comes
        back with an exit that the ticket did not expect, so the producer
        commits the **detailed** terminal of that run: its resource settled
        (CLEAN) but its metadata was not certified, the run is never
        published and the authority holds no admission event for it.  The
        slot of that run is TERMINAL and it holds the anchor of that
        terminal.
        """
        stage_path = self.root / "L3_CHAIN.json"
        stage_sha = sha256_of(stage_path)
        args = argparse.Namespace(
            release=str(stage_path), expected_release_sha256=stage_sha,
            owner_task=self.owner_task, command_id="helper0",
            run_id="chain-run-unqualified")
        self.fake.inner_exit = 7
        try:
            payload = runner.command_run(args)
        finally:
            self.fake.inner_exit = 0
        self.assertFalse(payload.get("admitted"),
                         "the run never qualified: %s" % payload)
        self.assertEqual(payload.get("resource_status"), "CLEAN",
                         "the resource of that run settled: %s" % payload)
        self.assertIs(payload.get("metadata_ok"), False,
                      "the metadata of that run is not certified: %s" % payload)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("run_id"), "chain-run-unqualified",
                         "the current slot is the slot of that run: %s" % state)
        self.assertEqual(slot.get("phase"), "TERMINAL",
                         "the slot of that run is closed: %s" % state)
        self.assertEqual(slot.get("resource_status"), "CLEAN",
                         "the resource of that run settled: %s" % state)
        self.assertEqual(slot.get("publication"), "NONE",
                         "the run that never qualified is never published: %s" % state)
        anchor = slot.get("terminal") or {}
        self.assertTrue(anchor.get("event_id"),
                        "the current slot holds the anchor of that terminal: %s" % state)
        records, _problems = checker.read_journal_events(self.project)
        # The records of **this** run: the two published runs of the old
        # package have their own legitimate records in the same journal and
        # they are never counted as the records of this run.
        mine = [record for record in records
                if (record.get("detail") or {}).get("run_id") == "chain-run-unqualified"]
        admitted = [record for record in mine if record.get("action") == "run-admitted"]
        self.assertEqual(admitted, [],
                         "the run that never qualified is never admitted: %s" % mine)
        terminals = [record for record in mine if record.get("action") == "run-terminal"]
        self.assertEqual(len(terminals), 1,
                         "the run that never qualified committed exactly one terminal: %s"
                         % mine)
        detail = terminals[0].get("detail") or {}
        self.assertEqual(detail.get("run_id"), "chain-run-unqualified",
                         "the terminal is the one of that run: %s" % detail)
        self.assertEqual(detail.get("capture_basename"), "chain-unqualified-001",
                         "the terminal is the one of this allocation: %s" % detail)
        self.assertEqual(detail.get("command_id"), "helper0",
                         "the terminal is the one of this command: %s" % detail)
        self.assertEqual(terminals[0].get("event_id"), anchor.get("event_id"),
                         "the terminal of that run is the one the slot anchors: %s"
                         % terminals[0])
        self.assertEqual(terminals[0].get("sequence"), anchor.get("sequence"),
                         "the terminal of that run is the one the slot anchors: %s"
                         % terminals[0])
        # The two published runs of the old package keep their own records:
        # they are not deleted and they are not weakened to "at least one".
        for old_run in ("chain-run-pass", "chain-run-fail"):
            old_admitted = [record for record in records
                            if record.get("action") == "run-admitted"
                            and (record.get("detail") or {}).get("run_id") == old_run]
            self.assertEqual(len(old_admitted), 1,
                             "the old run %s really published: %s"
                             % (old_run, old_admitted))
            old_terminals = [record for record in records
                             if record.get("action") == "run-terminal"
                             and (record.get("detail") or {}).get("run_id") == old_run]
            self.assertEqual(len(old_terminals), 1,
                             "the old run %s really closed once: %s"
                             % (old_run, old_terminals))
        return dict(anchor)

    def the_current_slot_claims_the_phase_of(self, phase, remove_terminal=False):
        """Make the current slot claim that phase, and nothing else.

        The lifecycle of a slot is one fact that the authority phase and
        the slot phase both express: **both** are changed together, so
        that the relation of the two phases still holds.  The anchor of the
        slot, its resource, its identity and every other fact keep their
        value.

        ``remove_terminal`` is the **explicit** way of removing the anchor
        of the slot: it is a separate flag and not a value of the anchor,
        so that "no anchor was asked for" and "the anchor must be gone"
        can never be confused with one another.
        """
        state_path = self.authority_dir() / "state.json"
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        slot = dict(original.get("slot") or {})
        slot["phase"] = phase
        if remove_terminal:
            slot["terminal"] = None
        broken["slot"] = slot
        broken["phase"] = phase
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_terminal_of_the_run_claims_another_command(self, command_id, run_id=None):
        """Make the committed terminal of **that** run carry another command.

        The terminal that is changed is the terminal of the run under
        test: the run id of the **current slot** of the authority, or the
        one that is given.  It is selected by that run id, and it must be
        exactly one, it must be the terminal that the current slot
        anchors and it must sit after the reservation of that run.

        Only the command of its detail changes: every other record of the
        journal keeps its bytes, the sequence, the previous head, the event
        id and the head of the authority keep their values and the prefix
        stays continuous.
        """
        state = json.loads((self.authority_dir() / "state.json").read_text())
        slot = state.get("slot") or {}
        if run_id is None:
            run_id = slot.get("run_id")
        self.assertTrue(run_id, "the current slot names its run: %s" % state)
        anchor = slot.get("terminal") or {}
        journal_path = self.authority_dir() / "journal.jsonl"
        original = journal_path.read_bytes()
        records = [json.loads(line) for line in
                   original.decode("utf-8").splitlines() if line.strip()]
        reservations = [record for record in records
                        if record.get("action") == "run-starting"
                        and (record.get("detail") or {}).get("run_id") == run_id]
        self.assertEqual(len(reservations), 1,
                         "the run under test was really reserved once: %s" % reservations)
        terminals = [record for record in records
                     if record.get("action") == "run-terminal"
                     and (record.get("detail") or {}).get("run_id") == run_id]
        self.assertEqual(len(terminals), 1,
                         "the run under test committed exactly one terminal: %s" % terminals)
        target = terminals[0]
        self.assertEqual(target.get("event_id"), anchor.get("event_id"),
                         "the terminal of that run is the one the slot anchors: %s" % target)
        self.assertEqual(target.get("sequence"), anchor.get("sequence"),
                         "the terminal of that run is the one the slot anchors: %s" % target)
        self.assertGreater(target.get("sequence"), reservations[0].get("sequence"),
                           "the terminal of that run comes after its reservation: %s"
                           % target)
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
                detail["command_id"] = command_id
                record = dict(record)
                record["detail"] = detail
                line = json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n"
                changed += 1
            broken.append(line)
        self.assertEqual(changed, 1,
                         "exactly one record of that run changed: %s" % changed)
        journal_path.write_text("".join(broken))
        return journal_path.read_bytes(), original

    def test_the_checker_refuses_a_contradictory_terminal_of_the_current_run(self):
        """A terminal of this run that contradicts the slot is a broken history.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted that
        package.  Then a real run of the same project really closed with
        an exit that the ticket did not expect: the producer committed the
        detailed terminal of that run, its resource settled but its
        metadata was not certified and the run was never published.  Under
        that healthy terminal the old package is still verifiable and the
        checker really reads the four kinds of evidence of it.

        The current slot is then dressed as a run in flight: the authority
        phase and the slot phase are both RUNNING, because they express
        one and the same fact, the anchor of the slot is removed and the
        terminal of that run claims another command.

        That terminal is the candidate of **this** run: it sits after the
        reservation that is proved and it carries the run id of that run.
        It contradicts the slot, so the checker refuses the package
        through the global history gate, it names the contradiction and it
        reads no piece of the evidence of the old package below that
        refusal.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_never_qualified_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        self.run_a_never_qualified_run()
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable under the healthy "
                         "terminal: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = self.the_facts_of_the_authority()
        original_receipts = original["receipts"]
        problems = []
        read_paths = []
        broken_state = None
        actual = {}
        try:
            broken_journal, _journal = self.the_terminal_of_the_run_claims_another_command(
                "helper-other")
            broken_state, _original = self.the_current_slot_claims_the_phase_of(
                "RUNNING", remove_terminal=True)
            # The premise of this case is proved on the bytes that the
            # injection really left behind: the journal really changed and
            # the slot really lost its anchor and really claims to be in
            # flight.
            self.assertNotEqual(broken_journal, original_journal,
                                "the terminal of that run really changed: %s"
                                % broken_journal)
            injected = json.loads(broken_state.decode("utf-8"))
            self.assertIsNone((injected.get("slot") or {}).get("terminal"),
                              "the slot really lost its anchor: %s" % injected)
            self.assertEqual(injected.get("phase"), "RUNNING",
                             "the authority really claims to be in flight: %s" % injected)
            self.assertEqual((injected.get("slot") or {}).get("phase"), "RUNNING",
                             "the slot really claims to be in flight: %s" % injected)
            # The injection changed exactly the terminal of the run under
            # test: every other record of the journal is byte for byte the
            # one it was, every sequence, every previous head and every
            # event id keep their values, the prefix stays continuous and
            # the head of the authority does not move.
            before_records = [json.loads(line) for line in
                              original_journal.decode("utf-8").splitlines() if line.strip()]
            after_records = [json.loads(line) for line in
                             broken_journal.decode("utf-8").splitlines() if line.strip()]
            self.assertEqual(len(before_records), len(after_records),
                             "the injection added and removed no record: %s"
                             % len(after_records))
            changed = [index for index in range(len(before_records))
                       if before_records[index] != after_records[index]]
            self.assertEqual(len(changed), 1,
                             "exactly one record of the journal changed: %s" % changed)
            for index in range(len(before_records)):
                old = before_records[index]
                new = after_records[index]
                self.assertEqual(old.get("sequence"), new.get("sequence"),
                                 "the sequence of the record %d is unchanged" % index)
                self.assertEqual(old.get("event_id"), new.get("event_id"),
                                 "the event id of the record %d is unchanged" % index)
                self.assertEqual(old.get("previous_head"), new.get("previous_head"),
                                 "the previous head of the record %d is unchanged" % index)
                if index != changed[0]:
                    self.assertEqual(old, new,
                                     "the record %d is byte for byte the one it was"
                                     % index)
            target_old = before_records[changed[0]]
            target_new = after_records[changed[0]]
            self.assertEqual((target_old.get("detail") or {}).get("run_id"),
                             "chain-run-unqualified",
                             "the changed record is the terminal of the run under "
                             "test: %s" % target_old)
            self.assertEqual((target_new.get("detail") or {}).get("command_id"),
                             "helper-other",
                             "the terminal of that run really claims another command: %s"
                             % target_new)
            old_detail = dict(target_old.get("detail") or {})
            new_detail = dict(target_new.get("detail") or {})
            old_detail.pop("command_id", None)
            new_detail.pop("command_id", None)
            self.assertEqual(old_detail, new_detail,
                             "only the command of that detail changed: %s" % new_detail)
            self.assertEqual([record.get("sequence") for record in after_records],
                             list(range(1, len(after_records) + 1)),
                             "the prefix of the journal stays continuous: %s" % after_records)
            self.assertEqual(json.loads(original_state.decode("utf-8")).get("committed_head"),
                             injected.get("committed_head"),
                             "the head of the authority did not move: %s" % injected)
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        # The baseline of the journal is the journal that the injection
        # really left behind: the tested path must not write a byte of it,
        # and the cleanup restores the original file afterwards.
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, broken_journal, original_receipts)
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any("the command_id of the terminal of that run does not match "
                            "the run" in problem for problem in problems),
                        "the contradiction is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)

    def test_the_checker_refuses_an_unknown_slot_that_holds_a_settled_terminal(self):
        """A slot of an unknown resource cannot hold the anchor of a settled terminal.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted that
        package.  Then a real run of the same project never created a
        child and committed its slim no child terminal as the current slot
        of the authority: that slot is TERMINAL, its resource is NO_CHILD
        and it holds the anchor of that very event.  Under that healthy
        terminal the old package is still verifiable and the checker
        really reads the four kinds of evidence of it.

        Only the lifecycle of that slot is changed: the authority phase
        and the slot phase are both UNKNOWN, because they express one and
        the same fact.  The anchor, the resource, the reservation and
        every other fact keep their value.

        The resource of that run settled, so the slot is a closed run that
        is dressed as an open one: the checker refuses the package through
        the global history gate, it names the contradiction and it reads
        no piece of the evidence of the old package below that refusal.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_no_child_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        self.run_a_no_child_run()
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable under the healthy "
                         "terminal: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = self.the_facts_of_the_authority()
        original_receipts = original["receipts"]
        problems = []
        read_paths = []
        broken_state = None
        actual = {}
        try:
            broken_state, _original = self.the_current_slot_claims_the_phase_of("UNKNOWN")
            # The premise of this case is proved on the bytes that the
            # injection really left behind: the slot really keeps its
            # anchor and really claims to be unknown.
            injected = json.loads(broken_state.decode("utf-8"))
            self.assertTrue((injected.get("slot") or {}).get("terminal"),
                            "the slot really keeps its anchor: %s" % injected)
            self.assertEqual(injected.get("phase"), "UNKNOWN",
                             "the authority really claims to be unknown: %s" % injected)
            self.assertEqual((injected.get("slot") or {}).get("phase"), "UNKNOWN",
                             "the slot really claims to be unknown: %s" % injected)
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        # This case did not touch the journal: the baseline of the journal
        # is the original one.
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, original_journal, original_receipts)
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        # The run that never had a child has no receipt at all and that
        # absence is a fact of its own.
        self.assertEqual(original_receipts.get("chain-run-nochild"), (False, None),
                         "the run that never had a child has no receipt: %s"
                         % original_receipts)
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any("the slot of an unknown resource holds the anchor of a "
                            "terminal that settled its resource" in problem
                            for problem in problems),
                        "the contradiction is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)


    # ------------------------------------------------------------------
    # P077: the proved history and the current authority must agree
    # ------------------------------------------------------------------

    def a_receipt_allocation(self):
        """The allocation of a run whose receipt cannot be written.

        The run has a capture and a run id of its own, so that it never
        touches the pieces of the two runs of the chain.
        """
        return {"basename": "chain-receipt-001", "command_id": "helper0",
                "run_id": "chain-run-receipt", "phase": "TOOL_RUNTIME",
                "case_ids": ["PROC0-13"],
                "recorder_directory": str(self.recorder_dir)}

    def run_args_of_this_project(self, run_id):
        """The arguments of a real run of this project."""
        stage_path = self.root / "L3_CHAIN.json"
        return argparse.Namespace(
            release=str(stage_path), expected_release_sha256=sha256_of(stage_path),
            owner_task=self.owner_task, command_id="helper0", run_id=run_id)

    def a_never_settled_allocation(self):
        """The allocation of a run of this project whose resource never settled.

        The run has a capture and a run id of its own, so that it never
        touches the pieces of the two runs of the chain.
        """
        return {"basename": "chain-unsettled-001", "command_id": "helper0",
                "run_id": "chain-run-unsettled", "phase": "TOOL_RUNTIME",
                "case_ids": ["PROC0-13"],
                "recorder_directory": str(self.recorder_dir)}

    def run_a_never_settled_run(self):
        """A real run of this project whose resource never settled.

        The premise is the real one: the exit of the child cannot be read
        and the recorder of the run still holds a live group member, so
        the producer committed the terminal of that run with an unsettled
        resource (DIRTY).  The slot of that run is UNKNOWN, it holds the
        anchor of that terminal and its publication is NONE.
        """
        stage_path = self.root / "L3_CHAIN.json"
        stage_sha = sha256_of(stage_path)
        args = argparse.Namespace(
            release=str(stage_path), expected_release_sha256=stage_sha,
            owner_task=self.owner_task, command_id="helper0",
            run_id="chain-run-unsettled")
        self.fake.exit_text = "not-a-number"
        try:
            with mock.patch.object(runner, "scan_group_members",
                                   return_value=([{"pid": 555, "state": "S",
                                                   "start_ticks": 3}], 0, 0)):
                payload = runner.command_run(args)
        finally:
            self.fake.exit_text = None
        self.assertFalse(payload.get("admitted"),
                         "the run never qualified: %s" % payload)
        self.assertEqual(payload.get("resource_status"), "DIRTY",
                         "the resource of that run never settled: %s" % payload)
        state = json.loads((self.authority_dir() / "state.json").read_text())
        slot = state.get("slot") or {}
        self.assertEqual(slot.get("run_id"), "chain-run-unsettled",
                         "the current slot is the slot of that run: %s" % state)
        self.assertEqual(slot.get("phase"), "UNKNOWN",
                         "the slot of that run is unknown: %s" % state)
        self.assertEqual(slot.get("publication"), "NONE",
                         "that run never published: %s" % state)
        anchor = slot.get("terminal") or {}
        self.assertTrue(anchor.get("event_id"),
                        "the current slot holds the anchor of that terminal: %s" % state)
        return dict(anchor)

    def the_current_slot_is_dropped(self):
        """Drop the slot that keeps the responsibility of an unsettled run.

        The lifecycle of the authority and the slot that keeps its
        responsibility are two expressions of one fact, and this mutation
        changes **both**: the authority claims to be TERMINAL and it holds
        no slot at all.  Everything else keeps its value: the journal,
        the head, the binding, the reason of that responsibility and the
        evidence of the resource that never settled.
        """
        state_path = self.authority_dir() / "state.json"
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        broken["slot"] = None
        broken["phase"] = "TERMINAL"
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_current_admission_claims_to_be_ready(self):
        """Make the admission of the authority claim to be READY.

        Only that one field changes: the run of that ticket really failed
        and it was never published.
        """
        state_path = self.authority_dir() / "state.json"
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        broken["admission"] = "READY"
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_current_slot_claims_an_open_publication(self):
        """Make the unknown slot claim that a publication really started.

        Only that one field of the slot changes.
        """
        state_path = self.authority_dir() / "state.json"
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        slot = dict(original.get("slot") or {})
        slot["publication"] = "BLOCKED"
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_current_reason_is_cleared(self):
        """Clear the reason of the responsibility that is kept.

        Only that one field of the authority changes: the reason names
        the responsibility that the unknown resource keeps, and it is never
        cleared.
        """
        state_path = self.authority_dir() / "state.json"
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        broken["blocked_reason"] = None
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def test_the_checker_refuses_a_dropped_unsettled_slot(self):
        """The responsibility of a run that never settled cannot disappear.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted that
        package.  Then a real run of the same project really closed with
        a resource that never settled: the current slot of the authority
        is UNKNOWN and it holds the anchor of that terminal.  Under that
        healthy terminal the old package is still verifiable and the
        checker really reads the four kinds of evidence of it.

        The slot that keeps that responsibility is then dropped and the
        authority claims to be TERMINAL.  The journal, the head, the
        binding and the reason all stay.

        The checker refuses the package through the global history gate,
        it names the dropped responsibility and it reads no piece of the
        evidence of the old package below that refusal.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_never_settled_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        self.run_a_never_settled_run()
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable under the healthy "
                         "terminal: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = self.the_facts_of_the_authority()
        original_receipts = original["receipts"]
        problems = []
        read_paths = []
        broken_state = None
        actual = {}
        try:
            broken_state, _original = self.the_current_slot_is_dropped()
            injected = json.loads(broken_state.decode("utf-8"))
            self.assertIsNone(injected.get("slot"),
                              "the slot that kept the responsibility is dropped: %s"
                              % injected)
            self.assertEqual(injected.get("phase"), "TERMINAL",
                             "the authority claims to be closed: %s" % injected)
            self.assertEqual(injected.get("blocked_reason"),
                             "UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY",
                             "the reason of that responsibility is untouched: %s"
                             % injected)
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, original_journal, original_receipts)
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any("the run whose resource never settled must keep its slot"
                            in problem for problem in problems),
                        "the dropped responsibility is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)

    def test_the_checker_refuses_a_ready_admission_after_a_failed_run(self):
        """A ready admission must not stand on a run that never published.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted that
        package.  Then a real run of the same project never created a
        child and committed its slim no child terminal as the current slot
        of the authority: that slot is TERMINAL, its resource is NO_CHILD
        and it holds the anchor of that very event.  Under that healthy
        terminal the old package is still verifiable and the checker really
        reads the four kinds of evidence of it.

        Only the admission of the authority changes: it claims to be READY
        while the run of that ticket failed and was never published.

        The checker refuses the package through the global history gate,
        it names the unfinished run and it reads no piece of the evidence
        of the old package below that refusal.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_no_child_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        self.run_a_no_child_run()
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable under the healthy "
                         "terminal: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = self.the_facts_of_the_authority()
        original_receipts = original["receipts"]
        problems = []
        read_paths = []
        broken_state = None
        actual = {}
        try:
            broken_state, _original = self.the_current_admission_claims_to_be_ready()
            injected = json.loads(broken_state.decode("utf-8"))
            self.assertEqual(injected.get("admission"), "READY",
                             "the admission really claims to be ready: %s" % injected)
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, original_journal, original_receipts)
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        self.assertEqual(original_receipts.get("chain-run-nochild"), (False, None),
                         "the run that never had a child has no receipt: %s"
                         % original_receipts)
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any("a ready authority must not stand on an unfinished run "
                            "of its binding" in problem for problem in problems),
                        "the unfinished run is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)

    def test_the_checker_refuses_an_unknown_slot_that_claims_an_open_publication(self):
        """A run whose resource never settled never published.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted that
        package.  Then a real run of the same project really closed with
        a resource that never settled: the current slot of the authority
        is UNKNOWN, its publication is NONE and it holds the anchor of
        that terminal.  Under that healthy terminal the old package is
        still verifiable and the checker really reads the four kinds of
        evidence of it.

        Only the publication of that slot changes: it claims that a
        publication really started.

        The checker refuses the package through the global history gate,
        it names the contradiction and it reads no piece of the evidence
        of the old package below that refusal.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_never_settled_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        self.run_a_never_settled_run()
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable under the healthy "
                         "terminal: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = self.the_facts_of_the_authority()
        original_receipts = original["receipts"]
        problems = []
        read_paths = []
        broken_state = None
        actual = {}
        try:
            broken_state, _original = self.the_current_slot_claims_an_open_publication()
            injected = json.loads(broken_state.decode("utf-8"))
            self.assertEqual((injected.get("slot") or {}).get("publication"), "BLOCKED",
                             "the slot really claims an open publication: %s" % injected)
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, original_journal, original_receipts)
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any("an unknown slot cannot carry an open publication"
                            in problem for problem in problems),
                        "the contradiction is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)


    def test_the_checker_refuses_an_unknown_slot_without_a_reason(self):
        """The reason of an unresolved resource is never cleared.

        The premise is the real one: the two slot chain of this project
        really published itself and the checker really admitted that
        package.  Then a real run of the same project really closed with
        a resource that never settled: the current slot of the authority
        is UNKNOWN, it holds the anchor of that terminal and the authority
        is blocked with the reason of that responsibility.  Under that
        healthy terminal the old package is still verifiable and the
        checker really reads the four kinds of evidence of it.

        Only the reason of that responsibility changes: it is cleared.  An
        authority that holds an unknown resource without a reason has no
        responsibility left to name.

        The checker refuses the package through the global history gate,
        it names the missing reason and it reads no piece of the evidence
        of the old package below that refusal.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=[self.a_never_settled_allocation()])
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        self.run_a_never_settled_run()
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable under the healthy "
                         "terminal: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = self.the_facts_of_the_authority()
        original_receipts = original["receipts"]
        problems = []
        read_paths = []
        broken_state = None
        actual = {}
        try:
            broken_state, _original = self.the_current_reason_is_cleared()
            injected = json.loads(broken_state.decode("utf-8"))
            self.assertIsNone(injected.get("blocked_reason"),
                              "the reason of that responsibility is really cleared: %s"
                              % injected)
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, original_journal, original_receipts)
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any("an unknown resource must keep the reason of that "
                            "responsibility" in problem for problem in problems),
                        "the missing reason is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)


    # ------------------------------------------------------------------
    # P078: the proved events decide the responsibility, the source of a
    # ready admission and the publication of a run
    # ------------------------------------------------------------------

    def the_terminal_of_that_run_claims(self, run_id, resource_status):
        """Make the terminal of that run report another resource.

        The terminal is chosen by the run id **and** by the reservation
        interval of that run: the terminal of the reservation that the
        anchor of the slot follows, and never the first terminal of the
        journal.  Only the resource of its detail changes: the sequence,
        the previous head, the event id, the run id and every other field
        of that record keep their values and the prefix stays continuous.
        """
        journal_path = self.authority_dir() / "journal.jsonl"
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

    def a_higher_generation_ticket(self, release_id, generation, basename, run_id):
        """A release file of its own, of a higher generation than the chain.

        The file is a copy of the stage release of the chain with its own
        generation and its own allocation, so that the run of that ticket
        is really a run of another ticket and it never touches the pieces
        of the two runs of the chain.
        """
        stage = json.loads((self.root / "L3_CHAIN.json").read_text())
        release = dict(stage)
        release["release_id"] = release_id
        release["generation"] = generation
        release["capture_allocations"] = list(stage.get("capture_allocations") or []) + [
            {"basename": basename, "command_id": "helper0", "run_id": run_id,
             "phase": "TOOL_RUNTIME", "case_ids": ["PROC0-13"],
             "recorder_directory": str(self.recorder_dir)}]
        path = self.root / (release_id + ".json")
        path.write_text(json.dumps(release, ensure_ascii=False, indent=2, sort_keys=True))
        return path, sha256_of(path)

    def the_current_publication_claims_none(self):
        """Make the open publication of the run claim that it never started."""
        state_path = self.authority_dir() / "state.json"
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        slot = dict(original.get("slot") or {})
        slot["publication"] = "NONE"
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_current_reason_is_blank(self):
        """Make the reason of the responsibility blank."""
        state_path = self.authority_dir() / "state.json"
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        broken["blocked_reason"] = " "
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_current_slot_claims_another_release(self, digest):
        """Make the slot of the authority claim another legal release."""
        state_path = self.authority_dir() / "state.json"
        original = json.loads(state_path.read_bytes().decode("utf-8"))
        broken = dict(original)
        slot = dict(original.get("slot") or {})
        slot["release_sha256"] = digest
        broken["slot"] = slot
        state_path.write_text(json.dumps(broken, indent=2, sort_keys=True))
        return state_path.read_bytes(), original

    def the_checker_against_a_broken_authority(self, extra_allocations, premise,
                                                 mutate, named):
        """The old package, a real premise, one broken fact and the checker.

        The old package of this project is really published and the
        checker really admits it first.  Then the premise really commits
        what it commits and the mutation really changes one fact of the
        authority or of its history.  The checker refuses the package
        through the global history gate, it names the broken relation and
        it reads no piece of the evidence of the old package below that
        refusal.
        """
        final_path, final_sha, packet_path = self.build_two_run_chain(
            extra_allocations=extra_allocations)
        self.assertEqual(checker.check(final_path, final_sha, packet_path), [],
                         "the old package is really verifiable before it is broken")
        published_before = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_before,
                                                      "before the append")
        premise()
        published_after = self.the_published_receipts_of_the_package()
        self.assert_the_published_receipts_are_there(published_after,
                                                      "after the append")
        self.assertEqual(published_after, published_before,
                         "the append did not touch the receipts of the old package: %s"
                         % published_after)
        layout = self.chain_evidence_layout()
        problems, read_paths = self.check_with_read_probe(
            final_path, final_sha, packet_path)
        self.assertEqual(problems, [],
                         "the old package is still verifiable under the healthy "
                         "terminal: %s" % problems)
        categories = self.evidence_categories(read_paths, layout)
        for name in sorted(categories):
            self.assertGreater(len(categories[name]), 0,
                               "the spy must see the %s of the old package: %s"
                               % (name, categories))
        state_path = self.authority_dir() / "state.json"
        journal_path = self.authority_dir() / "journal.jsonl"
        original_state = state_path.read_bytes()
        original_journal = journal_path.read_bytes()
        original = self.the_facts_of_the_authority()
        original_receipts = original["receipts"]
        problems = []
        read_paths = []
        broken_state = None
        broken_journal = original_journal
        actual = {}
        try:
            broken_state, broken_journal = mutate()
            problems, read_paths = self.check_with_read_probe(
                final_path, final_sha, packet_path)
            # The probe is closed here: what follows is the collection of
            # the facts of the tested path and it is not a business read.
            actual = self.the_facts_of_the_authority()
        finally:
            state_path.write_bytes(original_state)
            journal_path.write_bytes(original_journal)
        self.assert_the_refused_check_wrote_nothing(
            actual, broken_state, broken_journal, original_receipts)
        for run_id, (existed, blob) in sorted(published_before.items()):
            self.assertEqual(original_receipts.get(run_id), (existed, blob),
                             "the receipt of %s is the one that was there before the "
                             "append: %s" % (run_id, original_receipts))
        self.assertTrue(problems, "the broken authority is refused")
        self.assertTrue(any(problem.startswith("REJECTED_UNSTABLE_AUTHORITY")
                            for problem in problems),
                        "the refusal is the global history gate: %s" % problems)
        self.assertTrue(any(named in problem for problem in problems),
                        "the broken relation is named: %s" % problems)
        self.assertEqual(self.run_evidence_reads(read_paths, layout), [],
                         "no evidence of the old package is read below the refusal: %s"
                         % read_paths)

    def test_the_checker_refuses_an_older_unsettled_run(self):
        """A later terminal never covers the responsibility of an older run.

        The premise is the real one: a real run of the ticket really
        closed without qualifying, then a **real** higher generation
        ticket really took the authority and its run really closed without
        a child.  The state, the head, the binding and the legitimate
        successor keep their values.

        Only one fact changes: the terminal of the **older** run reports a
        resource that never settled.  That responsibility is still open and
        the current slot is the slot of the **later** run, so the
        responsibility of the older run would disappear with it.

        The checker refuses the package through the global history gate
        and it reads no piece of the evidence of the old package below
        that refusal.
        """
        def premise():
            self.run_a_never_qualified_run()
            path, release_sha = self.a_higher_generation_ticket(
                "CHAIN_LATER", 2, "chain-later-001", "chain-run-later")
            rebind_args = argparse.Namespace(
                release=str(path), expected_release_sha256=release_sha,
                owner_task=self.owner_task)
            runner.command_rebind(rebind_args)
            self.run_a_no_child_run_of(path, release_sha, "chain-run-later",
                                       "chain-later-001")

        self.the_checker_against_a_broken_authority(
            [self.a_never_qualified_allocation()],
            premise,
            lambda: self.the_terminal_of_that_run_claims(
                "chain-run-unqualified", "DIRTY"),
            "the run whose resource never settled must keep its slot")

    def test_the_checker_refuses_a_ready_admission_with_an_unproved_release(self):
        """A ready admission needs a binding that the history installed.

        The premise is the real one: a real run of the ticket really
        closed without a child and it was never published, so the
        authority is blocked with the reason of that run.

        Two facts change: the admission claims to be READY and the slot
        claims another legal release.  **No** rebind really happened, so
        the history does not install that binding and the failed run of
        that ticket still holds it.

        The checker refuses the package through the global history gate
        and it reads no piece of the evidence of the old package below
        that refusal.
        """
        def premise():
            self.run_a_no_child_run()

        def mutate():
            broken_state, _original = self.the_current_admission_claims_to_be_ready()
            return self.the_current_slot_claims_another_release("b" * 64)

        self.the_checker_against_a_broken_authority(
            [self.a_no_child_allocation()],
            premise,
            mutate,
            "a ready authority must not stand on an unfinished run of its binding")

    def test_the_checker_refuses_a_publication_that_really_started(self):
        """A publication that really started never claims that it never did.

        The premise is the real one: the receipt of a real run could not
        be written, so the producer committed the terminal of that run,
        its metadata was certified, its publication really started and it
        never completed, and the authority is blocked with the reason of
        that open publication.

        Only one fact changes: the publication of the slot claims NONE.

        The checker refuses the package through the global history gate
        and it reads no piece of the evidence of the old package below
        that refusal.
        """
        def premise():
            with mock.patch.object(runner.os, "fdopen",
                                   side_effect=OSError(28, "no space left on device")):
                payload = runner.command_run(
                    self.run_args_of_this_project("chain-run-receipt"))
            self.assertFalse(payload.get("admitted"),
                             "the run was never admitted: %s" % payload)
            state = json.loads((self.authority_dir() / "state.json").read_text())
            self.assertEqual((state.get("slot") or {}).get("publication"), "PENDING",
                             "the publication of that run really started: %s" % state)
            self.assertEqual(state.get("blocked_reason"), "RECEIPT_PENDING",
                             "the reason of that open publication is named: %s" % state)

        self.the_checker_against_a_broken_authority(
            [self.a_receipt_allocation()],
            premise,
            self.the_current_publication_claims_none,
            "the publication of that run really started and it never completed")

    def test_the_checker_refuses_a_blank_reason(self):
        """The reason of an unresolved resource names that responsibility.

        The premise is the real one: the resource of a real run never
        settled, so the current slot of the authority is UNKNOWN and the
        authority is blocked with the reason of that responsibility.

        Only that reason changes: it becomes a single ASCII space and it
        names nothing.

        The checker refuses the package through the global history gate
        and it reads no piece of the evidence of the old package below
        that refusal.
        """
        self.the_checker_against_a_broken_authority(
            [self.a_never_settled_allocation()],
            self.run_a_never_settled_run,
            self.the_current_reason_is_blank,
            "an unknown resource must keep the reason of that responsibility")


if __name__ == "__main__":
    unittest.main(verbosity=2)
