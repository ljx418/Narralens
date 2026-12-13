#!/usr/bin/env python3
"""The attribution's own controls.

The harness decides whether a mutation went red. If that decision is wrong, every other
statement of the lane is wrong with it: a mutation that did not go red would be reported
as one that did, and a case that stayed green would be reported as one that went red.

So the attribution has its own controls, and they are about the two mistakes the old
harness made:

  - a case that PASSED is never counted as red, whatever its name says;
  - an unrelated failure does not satisfy a mutation that expected another case.

They run over synthetic reporter payloads, so they say nothing about the round itself —
they say that the instrument reads the reporter and not the console.

Since R12 they also say what the R11 review asked for: a mutation is not attributed to
a rule because the SET OF TITLES matched. Every failure has to carry its class, its
file and its assertion site, and a crash is never a refusal:

  - an `AssertionError` at the declared assertion is the only thing a rule has to
    produce, and it passes;
  - a `TypeError`, a failure of another class, a failure in another file, a failure at
    another assertion, a failure that was not expected at all, and a file that could not
    be collected are all REJECTED;
  - a fail-closed error — a refusal the lane throws on purpose, with its own stable
    code — passes ONLY when the class is an exception, the code is the declared one and
    the failure is at the declared assertion site.
"""
from __future__ import annotations

import importlib.util
import sys
import unittest
from pathlib import Path

# The lane names its files with dashes, so the module is loaded by its path rather than
# by an import name.
_SPEC = importlib.util.spec_from_file_location(
    "nl011_v2_mutation_attribution",
    Path(__file__).resolve().parent / "nl011-v2-mutation-attribution.py",
)
assert _SPEC is not None and _SPEC.loader is not None
_attribution = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _attribution
_SPEC.loader.exec_module(_attribution)

anchor_matches = _attribution.anchor_matches
attribute = _attribution.attribute
code_matches = _attribution.code_matches
collapse = _attribution.collapse
compare_red_sets = _attribution.compare_red_sets
compare_failure_classes = _attribution.compare_failure_classes
error_code = _attribution.error_code
extract_failures = _attribution.extract_failures
extract_failure_classes = _attribution.extract_failure_classes
extract_failure_sites = _attribution.extract_failure_sites
extract_failure_names = _attribution.extract_failure_names
extract_passes = _attribution.extract_passes
extract_suite_errors = _attribution.extract_suite_errors
extract_suite_files = _attribution.extract_suite_files
failure_class = _attribution.failure_class
failure_messages = _attribution.failure_messages
file_matches = _attribution.file_matches
judge_failure = _attribution.judge_failure
load_expectations = _attribution.load_expectations
Expectation = _attribution.Expectation
ASSERTION = _attribution.ASSERTION
EXCEPTION = _attribution.EXCEPTION
CATEGORY_ASSERTION = _attribution.CATEGORY_ASSERTION
CATEGORY_COLLECTION = _attribution.CATEGORY_COLLECTION
CATEGORY_FAIL_CLOSED = _attribution.CATEGORY_FAIL_CLOSED
CATEGORY_UNEXPECTED = _attribution.CATEGORY_UNEXPECTED
KIND_ASSERTION = _attribution.KIND_ASSERTION
KIND_FAIL_CLOSED = _attribution.KIND_FAIL_CLOSED


def assertion(title: str, status: str, message: str = "") -> dict:
    return {
        "title": title,
        "fullName": title,
        "ancestorTitles": [],
        "status": status,
        "failureMessages": [message] if message else [],
    }


def payload(*assertions: dict, suite_message: str = "", suite_name: str = "a.test.ts") -> dict:
    return {
        "testResults": [
            {
                "name": suite_name,
                "status": "failed" if suite_message else "passed",
                "message": suite_message,
                "assertionResults": list(assertions),
            },
        ],
    }


def at(message: str, file: str = "/repo/tests/agent-driven/integration/x.test.ts", line: int = 743) -> str:
    """A failure message with an assertion site in it."""
    return f"{message}\n    at {file}:{line}:37\n    at processTicksAndRejections (node:internal/process/task_queues:103:5)"


class AttributionTest(unittest.TestCase):
    def test_a_passing_case_is_never_counted_as_red(self) -> None:
        report = payload(
            assertion("the mutation makes this case fail", "passed"),
            assertion("the mutation makes that case fail", "failed", "expected 1 to be 2"),
        )
        self.assertEqual(extract_failures(report), ["the mutation makes that case fail"])
        self.assertIn("the mutation makes this case fail", extract_passes(report))
        # The old way of deciding: the name of the PASSING case was in the output, so it
        # was counted as red. It is not in the red set.
        self.assertNotIn("the mutation makes this case fail", extract_failures(report))

    def test_a_file_that_could_not_be_collected_is_not_a_red_case(self) -> None:
        report = payload(suite_message="SyntaxError: Unexpected token")
        self.assertEqual(extract_failures(report), [])
        self.assertEqual(len(extract_suite_errors(report)), 1)
        self.assertIn("SyntaxError", extract_suite_errors(report)[0])

    def test_an_unrelated_failure_does_not_satisfy_a_mutation(self) -> None:
        report = payload(assertion("some other case broke", "failed", "boom"))
        problems = compare_red_sets(["the case this mutation is about"], extract_failures(report))
        self.assertEqual(len(problems), 2)
        self.assertTrue(any("stayed green" in problem for problem in problems))
        self.assertTrue(any("not expected to" in problem for problem in problems))

    def test_a_missing_expected_failure_is_reported(self) -> None:
        report = payload(assertion("the case this mutation is about", "failed"))
        problems = compare_red_sets(
            ["the case this mutation is about", "a second case this mutation is about"],
            extract_failures(report),
        )
        self.assertEqual(len(problems), 1)
        self.assertIn("stayed green", problems[0])

    def test_an_exact_match_reports_nothing(self) -> None:
        report = payload(
            assertion("the case this mutation is about", "failed"),
            assertion("a case that must stay green", "passed"),
        )
        self.assertEqual(compare_red_sets(["the case this mutation is about"], extract_failures(report)), [])

    def test_the_failure_messages_are_kept_for_the_evidence(self) -> None:
        report = payload(assertion("the case this mutation is about", "failed", "expected 1 to be 2"))
        self.assertEqual(
            failure_messages(report),
            ["the case this mutation is about: expected 1 to be 2"],
        )

    def test_the_full_name_of_the_case_is_read_out_of_the_reporter(self) -> None:
        report = payload({
            "title": "the leaf",
            "fullName": "the suite > the leaf",
            "ancestorTitles": ["the suite"],
            "status": "failed",
            "failureMessages": ["AssertionError: expected 1 to be 2"],
        })
        self.assertEqual(extract_failure_names(report), ["the suite > the leaf"])


class FailureClassTest(unittest.TestCase):
    """The class of a failure: an expectation that did not hold, or a case that threw."""

    def test_an_expectation_failure_is_an_assertion(self) -> None:
        self.assertEqual(failure_class("AssertionError: expected 1 to be 2"), ASSERTION)

    def test_a_thrown_error_is_an_exception(self) -> None:
        self.assertEqual(failure_class("TypeError: Cannot read properties of null"), EXCEPTION)
        self.assertEqual(failure_class("Error: boom"), EXCEPTION)

    def test_a_message_without_an_error_token_is_an_assertion(self) -> None:
        # Vitest writes a bare expectation as `expected … to be …` in some reporters.
        self.assertEqual(failure_class("expected 'a' to contain 'b'"), ASSERTION)

    def test_an_empty_message_is_unknown(self) -> None:
        self.assertEqual(failure_class(""), "unknown")
        self.assertEqual(failure_class("   \n  "), "unknown")

    def test_the_class_is_read_out_of_the_reporter(self) -> None:
        report = payload(
            assertion("the case that asserted", "failed", "AssertionError: expected true to be false"),
            assertion("the case that threw", "failed", "TypeError: x is not a function"),
            assertion("the case that passed", "passed", "AssertionError: never"),
        )
        classes = extract_failure_classes(report)
        self.assertEqual(classes["the case that asserted"], ASSERTION)
        self.assertEqual(classes["the case that threw"], EXCEPTION)
        self.assertNotIn("the case that passed", classes)

    def test_the_assertion_site_is_read_out_of_the_reporter(self) -> None:
        report = payload(
            assertion(
                "the case that asserted",
                "failed",
                "AssertionError: expected true to be false\n"
                "    at /repo/tests/agent-driven/integration/x.test.ts:743:37\n"
                "    at processTicksAndRejections (node:internal/process/task_queues:103:5)",
            ),
        )
        self.assertEqual(
            extract_failure_sites(report),
            {"the case that asserted": "/repo/tests/agent-driven/integration/x.test.ts:743:37"},
        )

    def test_a_message_without_a_site_has_no_site(self) -> None:
        report = payload(assertion("the case", "failed", "AssertionError: expected true to be false"))
        self.assertEqual(extract_failure_sites(report), {"the case": ""})


class ErrorCodeTest(unittest.TestCase):
    """The stable code of a refusal, and the code of a plain crash."""

    def test_a_refusal_of_the_lane_is_named_by_its_code(self) -> None:
        # Vitest writes a thrown error as `Error: <the message>`, and the refusal of
        # this lane names itself inside that message.
        self.assertEqual(
            error_code("Error: PRECONDITION_MISSING: the root /tmp/x is not private (mode 755)"),
            "PRECONDITION_MISSING",
        )
        self.assertEqual(error_code("Error: IDEMPOTENCY_KEY_UNBOUNDED:81"), "IDEMPOTENCY_KEY_UNBOUNDED")

    def test_a_crash_carries_its_own_text_and_not_the_name_of_a_refusal(self) -> None:
        # A crash has no name of its own: what it says is all there is, and the CLASS
        # is what tells it apart from a refusal the lane chose.
        self.assertEqual(
            error_code("TypeError: Cannot read properties of undefined"),
            "Cannot read properties of undefined",
        )
        self.assertEqual(error_code("Error: no such column: r.job_id"), "no such column: r.job_id")
        self.assertEqual(failure_class("TypeError: Cannot read properties of undefined"), EXCEPTION)

    def test_a_whole_refusal_sentence_is_the_code(self) -> None:
        sentence = "The proposal has 2 segment(s) and 1 binding(s); they must correspond one to one"
        self.assertEqual(error_code(sentence), sentence)

    def test_a_code_is_matched_by_the_name_of_the_refusal(self) -> None:
        self.assertTrue(code_matches("Error: PRECONDITION_MISSING: the root is not private", "PRECONDITION_MISSING"))
        self.assertFalse(code_matches("Error: PRECONDITION_MISSING: the root is not private", "RUNTIME_OWNERSHIP_UNVERIFIED"))
        self.assertFalse(code_matches("Error: boom", "PRECONDITION_MISSING"))

    def test_a_whole_sentence_is_matched_exactly(self) -> None:
        sentence = "The proposal has 2 segment(s) and 1 binding(s); they must correspond one to one"
        self.assertTrue(code_matches(sentence, sentence))
        self.assertFalse(code_matches(sentence + " (and more)", sentence))


class FileTest(unittest.TestCase):
    """The file the reporter ran, compared with the file the mutation expected."""

    def test_the_files_the_reporter_ran_are_listed(self) -> None:
        report = payload(assertion("a case", "passed"))
        self.assertEqual(extract_suite_files(report), ["a.test.ts"])

    def test_an_absolute_path_matches_a_relative_expectation(self) -> None:
        self.assertTrue(file_matches("tests/agent-driven/integration/x.test.ts", "/repo/tests/agent-driven/integration/x.test.ts"))

    def test_another_file_does_not_match(self) -> None:
        self.assertFalse(file_matches("tests/agent-driven/integration/x.test.ts", "/repo/tests/agent-driven/integration/y.test.ts"))
        self.assertFalse(file_matches("tests/agent-driven/integration/x.test.ts", ""))

    def test_a_file_with_the_same_suffix_elsewhere_still_matches_by_suffix(self) -> None:
        # The suffix comparison is what the receipt needs; a full relative path that is
        # not the suffix is not accepted.
        self.assertFalse(file_matches("other/x.test.ts", "/repo/tests/agent-driven/integration/x.test.ts"))


class CompareClassTest(unittest.TestCase):
    """The class a mutation declared against the class the reporter saw."""

    def test_a_matching_class_reports_nothing(self) -> None:
        self.assertEqual(
            compare_failure_classes({"the case": ASSERTION}, {"the case": ASSERTION}),
            [],
        )

    def test_a_crash_does_not_satisfy_a_mutation_that_expects_an_assertion(self) -> None:
        problems = compare_failure_classes({"the case": ASSERTION}, {"the case": EXCEPTION})
        self.assertEqual(len(problems), 1)
        self.assertIn("was a exception", problems[0])

    def test_a_case_that_did_not_fail_is_reported(self) -> None:
        problems = compare_failure_classes({"the case": ASSERTION}, {})
        self.assertEqual(len(problems), 1)
        self.assertIn("did not happen at all", problems[0])


class AnchorTest(unittest.TestCase):
    """The anchor: the assertion site a failure has to be at."""

    def test_an_anchor_survives_a_re_indent(self) -> None:
        self.assertTrue(anchor_matches("    expect(verdict.ok).toBe(false);", "expect(verdict.ok).toBe(false);"))
        self.assertTrue(anchor_matches("\texpect(verdict.ok).toBe(false);", "expect(verdict.ok).toBe(false);"))

    def test_another_assertion_is_not_the_anchor(self) -> None:
        self.assertFalse(anchor_matches("expect(verdict.reasons).toContain('x');", "expect(verdict.ok).toBe(false);"))

    def test_an_empty_anchor_never_matches(self) -> None:
        self.assertFalse(anchor_matches("expect(verdict.ok).toBe(false);", ""))

    def test_the_collapse_takes_the_white_space_out(self) -> None:
        self.assertEqual(collapse("  expect( a ,\n  b );"), "expect( a , b );")


class SemanticAttributionTest(unittest.TestCase):
    """The whole judgement: title, class, file, site and category together."""

    FILE = "tests/agent-driven/integration/x.test.ts"
    ANCHOR = "expect(verdict.ok).toBe(false);"

    def source_of(self, path: str, line: int) -> str:
        return f"    {self.ANCHOR}" if line == 743 else "    expect(other).toBe(true);"

    def expectation(self, **overrides) -> Expectation:
        fields = {
            "case": "the rule refuses",
            "kind": KIND_ASSERTION,
            "file": self.FILE,
            "anchor": self.ANCHOR,
        }
        fields.update(overrides)
        return Expectation(**fields)

    def test_an_assertion_at_the_declared_assertion_passes(self) -> None:
        report = payload(assertion("the rule refuses", "failed", at("AssertionError: expected true to be false")))
        records, problems = attribute(report, [self.expectation()], self.source_of)
        self.assertEqual(problems, [])
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0].category, CATEGORY_ASSERTION)
        self.assertTrue(records[0].counted)

    def test_a_crash_does_not_pass_a_mutation_that_expects_an_assertion(self) -> None:
        report = payload(assertion(
            "the rule refuses",
            "failed",
            at("TypeError: Cannot read properties of undefined (reading 'value')"),
        ))
        records, problems = attribute(report, [self.expectation()], self.source_of)
        self.assertTrue(problems)
        self.assertEqual(records[0].category, CATEGORY_UNEXPECTED)
        self.assertFalse(records[0].counted)

    def test_a_failure_in_another_file_is_rejected(self) -> None:
        report = payload(assertion(
            "the rule refuses",
            "failed",
            at("AssertionError: expected true to be false", file="/repo/tests/agent-driven/integration/y.test.ts"),
        ))
        records, problems = attribute(report, [self.expectation()], self.source_of)
        self.assertTrue(any("not from" in problem for problem in problems))
        self.assertFalse(records[0].counted)

    def test_a_failure_at_another_assertion_is_rejected(self) -> None:
        report = payload(assertion("the rule refuses", "failed", at("AssertionError: expected true to be false")))
        records, problems = attribute(report, [self.expectation()], lambda path, line: "    expect(other).toBe(true);")
        self.assertTrue(any("not at the declared assertion" in problem for problem in problems))
        self.assertFalse(records[0].counted)

    def test_a_failure_that_was_not_expected_is_rejected(self) -> None:
        report = payload(
            assertion("the rule refuses", "failed", at("AssertionError: expected true to be false")),
            assertion("another case broke", "failed", at("AssertionError: expected 1 to be 2", line=900)),
        )
        records, problems = attribute(report, [self.expectation()], self.source_of)
        self.assertTrue(any("not expected by the mutation" in problem for problem in problems))
        self.assertEqual(len(records), 2)

    def test_a_case_that_stayed_green_is_reported(self) -> None:
        report = payload(assertion("the rule refuses", "passed"))
        records, problems = attribute(report, [self.expectation()], self.source_of)
        self.assertTrue(any("did not happen at all" in problem for problem in problems))

    def test_a_declared_fail_closed_error_passes_with_its_code_and_its_site(self) -> None:
        report = payload(assertion(
            "the rule refuses",
            "failed",
            at("Error: PRECONDITION_MISSING: the root /tmp/x is not private (mode 755)"),
        ))
        expectation = self.expectation(
            kind=KIND_FAIL_CLOSED,
            error_code="PRECONDITION_MISSING",
            boundary="is not private (mode 755)",
        )
        records, problems = attribute(report, [expectation], self.source_of)
        self.assertEqual(problems, [])
        self.assertEqual(records[0].category, CATEGORY_FAIL_CLOSED)
        self.assertTrue(records[0].counted)

    def test_a_declared_fail_closed_error_with_the_wrong_code_is_rejected(self) -> None:
        report = payload(assertion(
            "the rule refuses",
            "failed",
            at("Error: PRECONDITION_MISSING: the root /tmp/x is not private (mode 755)"),
        ))
        expectation = self.expectation(kind=KIND_FAIL_CLOSED, error_code="RUNTIME_OWNERSHIP_UNVERIFIED")
        records, problems = attribute(report, [expectation], self.source_of)
        self.assertTrue(any("not the declared" in problem for problem in problems))
        self.assertEqual(records[0].category, CATEGORY_UNEXPECTED)
        self.assertFalse(records[0].counted)

    def test_a_declared_fail_closed_error_with_the_wrong_boundary_is_rejected(self) -> None:
        report = payload(assertion(
            "the rule refuses",
            "failed",
            at("Error: PRECONDITION_MISSING: the root /tmp/x is not private (mode 755)"),
        ))
        expectation = self.expectation(
            kind=KIND_FAIL_CLOSED,
            error_code="PRECONDITION_MISSING",
            boundary="is a link, not a directory",
        )
        records, problems = attribute(report, [expectation], self.source_of)
        self.assertTrue(any("boundary" in problem for problem in problems))
        self.assertFalse(records[0].counted)

    def test_a_declared_fail_closed_error_at_the_wrong_site_is_rejected(self) -> None:
        report = payload(assertion(
            "the rule refuses",
            "failed",
            at("Error: PRECONDITION_MISSING: the root /tmp/x is not private (mode 755)"),
        ))
        expectation = self.expectation(
            kind=KIND_FAIL_CLOSED,
            error_code="PRECONDITION_MISSING",
            boundary="is not private (mode 755)",
        )
        records, problems = attribute(report, [expectation], lambda path, line: "    expect(other).toBe(true);")
        self.assertTrue(any("not at the declared assertion" in problem for problem in problems))
        self.assertFalse(records[0].counted)

    def test_an_assertion_is_not_a_declared_fail_closed_error(self) -> None:
        report = payload(assertion("the rule refuses", "failed", at("AssertionError: expected true to be false")))
        expectation = self.expectation(kind=KIND_FAIL_CLOSED, error_code="AssertionError")
        records, problems = attribute(report, [expectation], self.source_of)
        self.assertTrue(any("but the failure was an assertion" in problem for problem in problems))
        self.assertEqual(records[0].category, CATEGORY_UNEXPECTED)

    def test_a_declared_fail_closed_error_that_is_only_an_error_class_is_rejected(self) -> None:
        report = payload(assertion(
            "the rule refuses",
            "failed",
            at("Error: PRECONDITION_MISSING: the root /tmp/x is not private (mode 755)"),
        ))
        expectation = self.expectation(kind=KIND_FAIL_CLOSED, error_code="Error")
        records, problems = attribute(report, [expectation], self.source_of)
        self.assertTrue(any("only an error class" in problem for problem in problems))
        self.assertFalse(records[0].counted)

    def test_an_assertion_that_names_the_declared_refusal_keeps_its_category(self) -> None:
        # The rule refused, the case caught the refusal and reported it, and the
        # expectation named it: the failure is an assertion AND it names the refusal.
        report = payload(assertion(
            "the rule refuses",
            "failed",
            at("AssertionError: expected 'PRECONDITION_MISSING: the root is not private' to be 'created'"),
        ))
        expectation = self.expectation(cause_code="PRECONDITION_MISSING", cause_boundary="is not private")
        records, problems = attribute(report, [expectation], self.source_of)
        self.assertEqual(problems, [])
        self.assertEqual(records[0].category, CATEGORY_ASSERTION)
        self.assertTrue(records[0].counted)

    def test_an_assertion_that_does_not_name_the_declared_refusal_is_rejected(self) -> None:
        report = payload(assertion(
            "the rule refuses",
            "failed",
            at("AssertionError: expected [] to have a length of 2 but got 0"),
        ))
        expectation = self.expectation(cause_code="PRECONDITION_MISSING")
        records, problems = attribute(report, [expectation], self.source_of)
        self.assertTrue(any("does not name the declared refusal" in problem for problem in problems))
        self.assertFalse(records[0].counted)

    def test_a_file_that_could_not_be_collected_is_not_a_failure_of_a_rule(self) -> None:
        report = payload(suite_message="SyntaxError: Unexpected token")
        records, problems = attribute(report, [self.expectation()], self.source_of)
        self.assertEqual(records, [])
        self.assertTrue(any("did not happen at all" in problem for problem in problems))


class ExpectationTableTest(unittest.TestCase):
    """The declaration table the collector reads."""

    def test_the_table_is_read_as_it_is_written(self) -> None:
        table = load_expectations({
            "cases": {
                "the mutation": {
                    "the rule refuses": {
                        "kind": "fail_closed",
                        "error_code": "PRECONDITION_MISSING",
                        "boundary": "is not private",
                        "file": "tests/x.test.ts",
                        "anchor": "expect(a).toBe(b);",
                    },
                },
            },
        })
        self.assertEqual(len(table["the mutation"]), 1)
        expectation = table["the mutation"][0]
        self.assertEqual(expectation.kind, KIND_FAIL_CLOSED)
        self.assertEqual(expectation.error_code, "PRECONDITION_MISSING")
        self.assertEqual(expectation.boundary, "is not private")
        self.assertEqual(expectation.file, "tests/x.test.ts")
        self.assertEqual(expectation.anchor, "expect(a).toBe(b);")

    def test_a_document_without_cases_is_an_empty_table(self) -> None:
        self.assertEqual(load_expectations({}), {})
        self.assertEqual(load_expectations({"cases": []}), {})


if __name__ == "__main__":
    unittest.main(verbosity=2)
