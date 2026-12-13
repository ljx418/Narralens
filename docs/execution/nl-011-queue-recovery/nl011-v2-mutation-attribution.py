#!/usr/bin/env python3
"""How a mutation is said to have gone red.

The harness used to decide that a mutation worked by looking for the NAME of an expected
case in the text of the Vitest output. That is not a red: Vitest prints the name of every
case it ran, the passing ones included, and it prints the name of a case that failed for
an entirely unrelated reason as well. A name in the output is not evidence that the case
failed — and an unrelated failure was enough to satisfy a mutation that expected
something else entirely.

So the evidence here is the REPORTER'S OWN VERDICT: the JSON reporter says, per
assertion, whether it passed or failed, and this module reads that and nothing else. A
case is red when the reporter says it failed; a case is green when the reporter says it
passed, whatever its name is in the output.

Two more things are read out of the same payload, because both of them are ways for a
mutation to look red without being red:

  - a file that could not even be COLLECTED (the mutation broke the file) produces no
    failing assertion at all — that is a broken build, not a red case;
  - the failure MESSAGES are kept, so the receipt can show why each case went red.

AND, since the independent R2 review of attempt 2, the NAME of the case is not enough
either. A case can fail by an ASSERTION — the rule did not hold — or by an EXCEPTION:
the case threw, and a case that threw says that the mutation broke the code, not that
the rule was load-bearing. The two are told apart by the reporter's own failure
message, and the mutation has to declare which one it expects:

  - `AssertionError: …` is an ASSERTION failure: the case ran and an expectation did
    not hold. This is what a rule that cannot fail has to produce;
  - `TypeError: …` (or any other `…Error`) is an EXCEPTION: the case threw. It proves
    that the guard was load-bearing for the CRASH, and it proves nothing about the
    rule itself.

So the instrument now reads, out of the same payload: the failing set, the failure
CLASS of every failure, the FILE the failure came from, and the ASSERTION SITE inside
that file. The collector compares the class and the file with what the mutation
declared, so a mutation can no longer be satisfied by a crash of the wrong kind in the
wrong file.

R12 — WHY A SET OF TITLES IS STILL NOT A SEMANTIC ATTRIBUTION
==============================================================

The independent R11 review (NL011_H5_R11_INDEPENDENT_REVIEW_R1.md) found that the
collector compared the SETS OF TITLES and nothing else, and that two of the mutations
were in fact red by a `TypeError` — a crash of the mutant, not a refusal of the rule.
The set of titles was exactly right, and the attribution was still wrong.

So from R12 on, a mutation is attributed to a rule only when every one of its failures
carries, in ONE record:

  - the FULL title of the failing case (the reporter's own `fullName`);
  - the CLASS of the failure (an assertion, or an exception);
  - the FILE the failure came from;
  - the ASSERTION SITE inside that file — the line of the test that failed, not just
    the file, so that "some other expectation of the same case failed" cannot pass;
  - the stable CODE of the failure, when the failure is an exception the lane refuses
    with on purpose (a fail-closed refusal), and the BOUNDARY it refuses.

And every failure is given exactly one CATEGORY, so that a receipt cannot hide a crash
behind the word "exact":

  - `assertion_refusal`             — the case ran and an expectation did not hold.
                                      This is the DEFAULT and the only category a rule
                                      has to produce;
  - `declared_fail_closed_error`    — the case failed by the lane's OWN refusal, with
                                      the stable code and the boundary the mutation
                                      declared, and the test asserted that code;
  - `unexpected_exception`          — the case threw, and the throw is not a refusal
                                      the mutation declared. This does NOT count;
  - `collection_or_setup_error`     — the file could not be collected, or the failure
                                      happened outside a case. This does NOT count.

Only the first two count towards a semantic attribution, and a mutation is exact only
when EVERY one of its failures is one of those two and matches what it declared.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable

FAILED = "failed"
PASSED = "passed"

# The two failure classes a mutation can produce.
ASSERTION = "assertion"
EXCEPTION = "exception"
UNKNOWN = "unknown"

# The four categories a failure is reported under.
CATEGORY_ASSERTION = "assertion_refusal"
CATEGORY_FAIL_CLOSED = "declared_fail_closed_error"
CATEGORY_UNEXPECTED = "unexpected_exception"
CATEGORY_COLLECTION = "collection_or_setup_error"

# The categories that count towards a semantic attribution.
COUNTING_CATEGORIES = (CATEGORY_ASSERTION, CATEGORY_FAIL_CLOSED)

# What a mutation declares about the failure it expects.
KIND_ASSERTION = "assertion"
KIND_FAIL_CLOSED = "fail_closed"
KIND_REFUSAL = "refusal"

# The site of the assertion that failed, inside the test file.
_SITE = re.compile(r"(/[^\s()]+?\.test\.ts):(\d+):(\d+)")

# The stable code of a refusal the lane throws on purpose: `PRECONDITION_MISSING: …`.
_CODE_TOKEN = re.compile(r"^([A-Z][A-Z0-9_]{2,}):")
_ERROR_TOKEN = re.compile(r"^([A-Za-z]*Error):")


def failure_class(message: str) -> str:
    """The CLASS of a failure: an assertion that did not hold, or a case that threw.

    The reporter's own message decides it. Vitest writes an expectation failure as
    `AssertionError: expected …` and a thrown error as `TypeError: …` (or any other
    `…Error`), so the first token of the first line is the class.
    """
    first = first_line(message)
    if not first:
        return UNKNOWN
    token = first.split(":", 1)[0].strip()
    if token == "AssertionError":
        return ASSERTION
    if token.endswith("Error"):
        return EXCEPTION
    if _CODE_TOKEN.match(first) is not None:
        # A refusal that names itself (`PRECONDITION_MISSING: …`) is a throw, not an
        # expectation, even when the reporter left the class name out.
        return EXCEPTION
    return ASSERTION


def first_line(message: str) -> str:
    """The first line of a failure message, without its surrounding space."""
    if not message or not message.strip():
        return ""
    return message.strip().splitlines()[0].strip()


def error_code(message: str) -> str:
    """The stable CODE of a thrown failure — the name a refusal is known by.

    A refusal of this lane says who it is: `PRECONDITION_MISSING: the root … is not
    private (mode 755)`, `IDEMPOTENCY_KEY_UNBOUNDED:81`. The code is the part BEFORE the
    first colon, and it is what a mutation declares when it says that the lane refuses
    on purpose.

    Vitest writes a thrown error as `Error: <the message>`, so the class name is
    stripped first: what is left is the refusal's own name, or — when the refusal has
    no name of its own — the whole sentence it said (`The proposal has 2 segment(s) and
    1 binding(s); they must correspond one to one`).
    """
    first = first_line(message)
    if not first:
        return ""
    rest = first
    match = _ERROR_TOKEN.match(first)
    if match is not None:
        rest = first[len(match.group(0)):].strip()
    match = _CODE_TOKEN.match(rest)
    if match is not None:
        return match.group(1)
    return rest


def code_matches(message: str, declared: str) -> bool:
    """Whether the failure carries exactly the code the mutation declared.

    The comparison is on the CODE, not on the text around it: a refusal that names
    itself `PRECONDITION_MISSING` is that refusal whatever else it says, and a refusal
    that says a whole sentence is that sentence and nothing else.
    """
    if not declared:
        return False
    return error_code(message) == declared


def mentions(message: str, code: str) -> bool:
    """Whether a message NAMES a code anywhere in it.

    A refusal that a case caught and reported is named INSIDE the assertion that
    reported it, so the code is looked for in the whole message and not only at its
    start.
    """
    if not code:
        return False
    if " " in code:
        return code in message
    return re.search(rf"\b{re.escape(code)}\b", message) is not None


def is_bare_error_class(code: str) -> bool:
    """Whether a declared code is only the name of an error class.

    `Error` is not a stable code: every refusal of the lane is an `Error` too, so a
    declaration that says only `Error` would let ANY exception through. A fail-closed
    declaration has to name the refusal.
    """
    return bool(re.fullmatch(r"[A-Za-z]*Error", code))


def _first_site(message: str) -> str:
    """The first assertion site of a failure message, inside the test file."""
    for line in message.splitlines():
        match = _SITE.search(line)
        if match is not None:
            return f"{match.group(1)}:{match.group(2)}:{match.group(3)}"
    return ""


def _leaf_title(entry: dict[str, Any]) -> str:
    title = entry.get("title")
    return title if isinstance(title, str) else ""


def _full_name(entry: dict[str, Any]) -> str:
    name = entry.get("fullName")
    if isinstance(name, str) and name:
        return name
    ancestors = [part for part in (entry.get("ancestorTitles") or []) if isinstance(part, str)]
    title = _leaf_title(entry)
    return " > ".join([*ancestors, title]) if ancestors else title


def _assertions(payload: dict[str, Any]) -> Iterable[dict[str, Any]]:
    for suite in payload.get("testResults") or []:
        if not isinstance(suite, dict):
            continue
        for assertion in suite.get("assertionResults") or []:
            if isinstance(assertion, dict):
                yield assertion


def extract_failures(payload: dict[str, Any]) -> list[str]:
    """The titles of the assertions the reporter says FAILED.

    A passing case is never in here, whatever its name is: the reporter's own status is
    the only thing that counts.
    """
    failed: list[str] = []
    for assertion in _assertions(payload):
        if assertion.get("status") == FAILED:
            title = _leaf_title(assertion)
            if title:
                failed.append(title)
    return failed


def extract_failure_names(payload: dict[str, Any]) -> list[str]:
    """The FULL names (the reporter's `fullName`) of the assertions that FAILED."""
    failed: list[str] = []
    for assertion in _assertions(payload):
        if assertion.get("status") == FAILED:
            name = _full_name(assertion)
            if name:
                failed.append(name)
    return failed


def extract_passes(payload: dict[str, Any]) -> list[str]:
    """The titles of the assertions the reporter says PASSED."""
    passed: list[str] = []
    for assertion in _assertions(payload):
        if assertion.get("status") == PASSED:
            title = _leaf_title(assertion)
            if title:
                passed.append(title)
    return passed


def extract_suite_errors(payload: dict[str, Any]) -> list[str]:
    """The files that could not be collected at all.

    A mutation that breaks the file it mutates produces a file-level error and no failing
    assertion. That is a broken build, and it is not a red case.
    """
    errors: list[str] = []
    for suite in payload.get("testResults") or []:
        if not isinstance(suite, dict):
            continue
        assertions = suite.get("assertionResults") or []
        message = suite.get("message")
        if isinstance(message, str) and message.strip() and not assertions:
            errors.append(f"{suite.get('name', 'a test file')}: {message.strip().splitlines()[0]}")
    return errors


def extract_suite_files(payload: dict[str, Any]) -> list[str]:
    """The files the reporter ran."""
    files: list[str] = []
    for suite in payload.get("testResults") or []:
        if not isinstance(suite, dict):
            continue
        name = suite.get("name")
        if isinstance(name, str) and name:
            files.append(name)
    return files


def extract_failure_classes(payload: dict[str, Any]) -> dict[str, str]:
    """The CLASS of every failure: the title of the case, and how it failed."""
    classes: dict[str, str] = {}
    for assertion in _assertions(payload):
        if assertion.get("status") != FAILED:
            continue
        title = _leaf_title(assertion)
        if not title:
            continue
        raw = assertion.get("failureMessages") or []
        message = raw[0] if raw and isinstance(raw[0], str) else ""
        classes[title] = failure_class(message)
    return classes


def extract_failure_sites(payload: dict[str, Any]) -> dict[str, str]:
    """The assertion SITE of every failure: the title of the case, and where it failed."""
    sites: dict[str, str] = {}
    for assertion in _assertions(payload):
        if assertion.get("status") != FAILED:
            continue
        title = _leaf_title(assertion)
        if not title:
            continue
        raw = assertion.get("failureMessages") or []
        message = raw[0] if raw and isinstance(raw[0], str) else ""
        sites[title] = _first_site(message)
    return sites


def _by_full_name(payload: dict[str, Any], getter: Any) -> dict[str, str]:
    """One value per FAILING case, keyed by the reporter's own FULL name.

    The full name says which block the case sits in, so two cases of two different
    files can never be confused with each other.
    """
    values: dict[str, str] = {}
    for assertion in _assertions(payload):
        if assertion.get("status") != FAILED:
            continue
        name = _full_name(assertion)
        if not name:
            continue
        raw = assertion.get("failureMessages") or []
        message = raw[0] if raw and isinstance(raw[0], str) else ""
        values[name] = getter(message)
    return values


def extract_failure_classes_by_name(payload: dict[str, Any]) -> dict[str, str]:
    """The CLASS of every failure, keyed by the FULL name of the case."""
    return _by_full_name(payload, failure_class)


def extract_failure_sites_by_name(payload: dict[str, Any]) -> dict[str, str]:
    """The assertion SITE of every failure, keyed by the FULL name of the case."""
    return _by_full_name(payload, _first_site)


def file_matches(expected: str, actual: str) -> bool:
    """Whether a file the reporter ran IS the file the mutation expected.

    The reporter prints an ABSOLUTE path, and the expectation is a repository-relative
    one, so the comparison is by SUFFIX: a failure in another file is not a failure of
    the expected file.
    """
    if not actual:
        return False
    return actual == expected or actual.endswith("/" + expected)


def failure_messages(payload: dict[str, Any]) -> list[str]:
    """The first line of every failure message, for the evidence."""
    messages: list[str] = []
    for assertion in _assertions(payload):
        if assertion.get("status") != FAILED:
            continue
        raw = assertion.get("failureMessages") or []
        first = ""
        if isinstance(raw, list) and raw and isinstance(raw[0], str):
            first = raw[0].strip().splitlines()[0] if raw[0].strip() else ""
        messages.append(f"{_full_name(assertion)}: {first}")
    return messages


def failure_messages_by_name(payload: dict[str, Any]) -> dict[str, str]:
    """The first line of every failure message, keyed by the FULL name of the case."""
    messages: dict[str, str] = {}
    for assertion in _assertions(payload):
        if assertion.get("status") != FAILED:
            continue
        name = _full_name(assertion)
        if not name:
            continue
        raw = assertion.get("failureMessages") or []
        first = ""
        if isinstance(raw, list) and raw and isinstance(raw[0], str):
            first = raw[0].strip().splitlines()[0] if raw[0].strip() else ""
        messages[name] = first
    return messages


def failure_texts_by_name(payload: dict[str, Any]) -> dict[str, str]:
    """The WHOLE failure message of every failure, keyed by the FULL name of the case."""
    texts: dict[str, str] = {}
    for assertion in _assertions(payload):
        if assertion.get("status") != FAILED:
            continue
        name = _full_name(assertion)
        if not name:
            continue
        raw = assertion.get("failureMessages") or []
        texts[name] = raw[0] if raw and isinstance(raw[0], str) else ""
    return texts


def collapse(line: str) -> str:
    """A line of source with its white space collapsed, so that an anchor survives a
    re-indent of the test file."""
    return " ".join(line.split())


def source_line(path: Path, line: int) -> str:
    """The source of ONE line of a file, or the empty string when there is none."""
    if line <= 0:
        return ""
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return ""
    if line > len(lines):
        return ""
    return lines[line - 1]


def anchor_matches(source: str, anchor: str) -> bool:
    """Whether a line of the test file IS the assertion the mutation declared."""
    if not anchor:
        return False
    return collapse(source).startswith(collapse(anchor))


@dataclass(frozen=True)
class Expectation:
    """What a mutation declares about ONE of the failures it expects.

    - `case`      the FULL title of the failing case (the reporter's `fullName`);
    - `title`     the title of the case WITHOUT the blocks it sits in (the reporter's
                   `title`), which is what the mutation list names;
    - `kind`      `assertion` (the default) or `fail_closed`;
    - `error_code` the stable code the failure must carry, for a fail-closed failure;
    - `boundary`   the boundary the refusal refuses, for a fail-closed failure;
    - `cause_code` the code of the refusal that CAUSED the failure, when the failure is
                   an assertion that NAMES the refusal (a refusal caught and reported);
    - `cause_boundary` the boundary that named refusal has to carry;
    - `file`      the test file the failure has to come from;
    - `anchor`    the source of the assertion site the failure has to be at.
    """
    case: str
    title: str = ""
    kind: str = KIND_ASSERTION
    error_code: str = ""
    boundary: str = ""
    cause_code: str = ""
    cause_boundary: str = ""
    file: str = ""
    anchor: str = ""


@dataclass
class FailureRecord:
    """What was seen of ONE failure, and what it was judged to be."""
    case: str
    category: str
    failure_class: str = UNKNOWN
    error_code: str = ""
    site: str = ""
    source: str = ""
    problems: list[str] = field(default_factory=list)

    @property
    def counted(self) -> bool:
        """Whether this failure counts towards a semantic attribution."""
        return self.category in COUNTING_CATEGORIES and not self.problems


def judge_failure(
    expectation: Expectation,
    observed_class: str,
    message: str,
    site: str = "",
    source: str = "",
) -> FailureRecord:
    """Judge ONE observed failure against what the mutation declared for it.

    The category is the NATURE of the observed failure, and the problems are the reasons
    it does not match the declaration. A failure with a problem never counts.
    """
    record = FailureRecord(
        case=expectation.case,
        category=CATEGORY_UNEXPECTED,
        failure_class=observed_class,
        error_code=error_code(message),
        site=site,
        source=source,
    )
    if observed_class == ASSERTION:
        record.category = CATEGORY_ASSERTION
    elif observed_class == EXCEPTION:
        record.category = CATEGORY_UNEXPECTED
    else:
        record.problems.append("the failure carries no message, so it cannot be judged")
        return record

    if expectation.kind == KIND_FAIL_CLOSED:
        if observed_class != EXCEPTION:
            record.category = CATEGORY_UNEXPECTED
            record.problems.append(
                "the mutation declared a fail-closed error, but the failure was an assertion"
            )
            return record
        if not expectation.error_code:
            record.problems.append("the mutation declared a fail-closed error without a code")
            return record
        if is_bare_error_class(expectation.error_code):
            record.problems.append(
                f"the declared code {expectation.error_code!r} is only an error class, not the name of a refusal"
            )
            return record
        if not code_matches(message, expectation.error_code):
            record.problems.append(
                f"the failure carries the code {record.error_code!r}, not the declared {expectation.error_code!r}"
            )
            return record
        if expectation.boundary and expectation.boundary not in message:
            record.problems.append(
                f"the refusal does not carry the declared boundary {expectation.boundary!r}"
            )
            return record
        record.category = CATEGORY_FAIL_CLOSED
        return record

    if expectation.kind == KIND_REFUSAL:
        # The lane refuses on purpose, and the mutation says so: the failure has to be
        # CAUSED by that refusal. The refusal can be seen two ways, and both count:
        # the case threw it, or the case caught it and reported it in an assertion.
        if not expectation.error_code:
            record.problems.append("the mutation declared a refusal without a code")
            return record
        if is_bare_error_class(expectation.error_code):
            record.problems.append(
                f"the declared code {expectation.error_code!r} is only an error class, not the name of a refusal"
            )
            return record
        if observed_class == EXCEPTION:
            if not code_matches(message, expectation.error_code):
                record.problems.append(
                    f"the failure carries the code {record.error_code!r}, not the declared {expectation.error_code!r}"
                )
                return record
            if expectation.boundary and expectation.boundary not in message:
                record.problems.append(
                    f"the refusal does not carry the declared boundary {expectation.boundary!r}"
                )
                return record
            record.category = CATEGORY_FAIL_CLOSED
            return record
        if not mentions(message, expectation.error_code):
            record.problems.append(
                f"the failure does not name the declared refusal {expectation.error_code!r}"
            )
            return record
        if expectation.boundary and expectation.boundary not in message:
            record.problems.append(
                f"the failure does not carry the declared boundary {expectation.boundary!r}"
            )
            return record
        return record

    # An assertion failure: the rule said NO and the expectation did not hold. That is
    # the default, and the only thing that can spoil it is a failure that is NOT an
    # assertion, or a refusal that the assertion was supposed to name and does not.
    if observed_class != ASSERTION:
        record.category = CATEGORY_UNEXPECTED
        record.problems.append(
            f"the failure was an exception ({record.error_code or 'no code'}), not an assertion"
        )
        return record
    if expectation.cause_code:
        if is_bare_error_class(expectation.cause_code):
            record.problems.append(
                f"the declared cause {expectation.cause_code!r} is only an error class, not the name of a refusal"
            )
            return record
        if not mentions(message, expectation.cause_code):
            record.problems.append(
                f"the failure does not name the declared refusal {expectation.cause_code!r}"
            )
            return record
        if expectation.cause_boundary and expectation.cause_boundary not in message:
            record.problems.append(
                f"the failure does not carry the declared boundary {expectation.cause_boundary!r}"
            )
            return record
    return record


def compare_red_sets(expected: Iterable[str], observed: Iterable[str]) -> list[str]:
    """The reasons the observed failures are not the expected ones.

    Empty means the two sets are EXACTLY equal — no expected failure is missing, and no
    failure that was not expected happened. An unrelated failure therefore does not
    satisfy a mutation, and a mutation whose own case stayed green does not pass either.
    """
    expected_set = set(expected)
    observed_set = set(observed)
    problems: list[str] = []
    missing = sorted(expected_set - observed_set)
    extra = sorted(observed_set - expected_set)
    if missing:
        problems.append("expected to fail but stayed green: " + "; ".join(missing))
    if extra:
        problems.append("failed but was not expected to: " + "; ".join(extra))
    return problems


def compare_failure_classes(expected: dict[str, str], observed: dict[str, str]) -> list[str]:
    """The reasons the observed failure CLASSES are not the expected ones.

    A mutation that expects an ASSERTION failure is not satisfied by an EXCEPTION: a
    case that threw says that the mutation broke the code, not that the rule it covers
    cannot fail. The comparison is per expected case, so a case that did not fail at all
    is reported here too.
    """
    problems: list[str] = []
    for title in sorted(expected):
        want = expected[title]
        got = observed.get(title)
        if got is None:
            problems.append(f"{title}: the expected failure did not happen at all")
            continue
        if got != want:
            problems.append(f"{title}: the failure was a {got}, not a {want}")
    return problems


def attribute(
    payload: dict[str, Any],
    expectations: Iterable[Expectation],
    source_of: Any = None,
) -> tuple[list[FailureRecord], list[str]]:
    """Judge EVERY observed failure against what the mutation declared.

    `source_of` is called with the file and the line of a failure site and returns the
    source of that line, so that the failure can be bound to the assertion it is
    supposed to be at. When it is not given, the site is recorded but not checked.
    """
    declared = {expectation.case: expectation for expectation in expectations}
    texts = failure_texts_by_name(payload)
    messages = failure_messages_by_name(payload)
    classes = extract_failure_classes_by_name(payload)
    sites = extract_failure_sites_by_name(payload)
    records: list[FailureRecord] = []
    problems: list[str] = []

    for name in sorted(texts):
        message = texts[name]
        observed_class = failure_class(message)
        site = sites.get(name, "")
        source = ""
        if source_of is not None and site:
            parts = site.rsplit(":", 2)
            if len(parts) == 3:
                source = source_of(parts[0], int(parts[1]))
        expectation = declared.get(name)
        if expectation is None:
            record = FailureRecord(
                case=name,
                category=CATEGORY_UNEXPECTED,
                failure_class=observed_class,
                error_code=error_code(message),
                site=site,
                source=source,
                problems=["this failure was not expected by the mutation"],
            )
            records.append(record)
            problems.append(f"{name}: this failure was not expected by the mutation")
            continue
        record = judge_failure(expectation, observed_class, message, site, source)
        if expectation.file:
            actual_file = site.rsplit(":", 2)[0] if site else ""
            if not file_matches(expectation.file, actual_file):
                record.problems.append(
                    f"the failure came from {actual_file or 'no file'}, not from {expectation.file}"
                )
        if expectation.anchor:
            if not source:
                record.problems.append("the failure has no assertion site to check the anchor against")
            elif not anchor_matches(source, expectation.anchor):
                record.problems.append(
                    f"the failure is at {source.strip()!r}, not at the declared assertion {expectation.anchor!r}"
                )
        records.append(record)
        for problem in record.problems:
            problems.append(f"{name}: {problem}")

    for name in sorted(declared):
        if name not in texts:
            problems.append(f"{name}: the expected failure did not happen at all")
    return records, problems


def read_payload(path: Path) -> dict[str, Any] | None:
    """The reporter's JSON, or None when it could not be read at all."""
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return payload if isinstance(payload, dict) else None


def load_expectations(
    document: dict[str, Any], anchor_field: str = "anchor"
) -> dict[str, list[Expectation]]:
    """The declaration table, as the harness reads it.

    The document is `{mutation: {case: {kind, error_code, boundary, cause_code,
    cause_boundary, file, anchor}}}`. A mutation that is not in the document has no
    expectations at all — which the collector treats as a failure of the instrument,
    not as a mutation without failures.

    `anchor_field` says which anchor is read: the one of the LIVE run (`anchor`), or the
    one of the ARCHIVE (`r11_anchor`). The archive is read against the bytes of R11 and
    the live run against the bytes of today, and the two are kept apart.
    """
    table: dict[str, list[Expectation]] = {}
    cases = document.get("cases") if isinstance(document, dict) else None
    if not isinstance(cases, dict):
        return table
    for mutation, declared in cases.items():
        if not isinstance(declared, dict):
            continue
        entries: list[Expectation] = []
        for case, fields in declared.items():
            if not isinstance(fields, dict):
                continue
            entries.append(Expectation(
                case=case,
                title=str(fields.get("title", "")),
                kind=str(fields.get("kind", KIND_ASSERTION)),
                error_code=str(fields.get("error_code", "")),
                boundary=str(fields.get("boundary", "")),
                cause_code=str(fields.get("cause_code", "")),
                cause_boundary=str(fields.get("cause_boundary", "")),
                file=str(fields.get("file", "")),
                anchor=str(fields.get(anchor_field, fields.get("anchor", ""))),
            ))
        table[str(mutation)] = entries
    return table
