#!/usr/bin/env python3
"""Is the prepared copy still the checkout it was prepared from?

The preparation copies the parts of the checkout the round runs into an isolated tree.
Afterwards the checkout may still move — a receipt is written, a test fixture is made
faithful. Then the question is decidable and must be answered with BYTES, not with
intent: "is the tree the round would run still the tree this checkout is?"

The comparison covers every file the preparation copies: the closure files the freeze
names and the whole `src/` tree of the Host.

THE LIST IS READ, NOT COPIED. `nl011-v2-freeze.ts` is the one place that says which
files the closure has to carry, and the preparation copies exactly that list. A second,
hand-kept copy of the list in this file was a second opinion about the same fact, and it
was already out of date: it named fewer files than the freeze, so the gate below said
nothing about the ones it did not name. So the list is read out of the freeze module here
— and if it cannot be read in the shape it is written in, this tool STOPS. A list that
cannot be read must not silently become a shorter list: that would turn the gate into a
tautology. Missing, malformed, duplicated or non-string entries are all ways of not
knowing, and all of them fail closed.

Usage: python3 nl011-v2-prep-coherence.py <prep root> [<checkout>]
"""
from __future__ import annotations

import hashlib
import re
import sys
from pathlib import Path

FREEZE_MODULE = "nl011-v2-freeze.ts"
REQUIRED_FILES_NAME = "REQUIRED_CLOSURE_FILES"


class RequiredListError(Exception):
    """The freeze module does not state the required file list in a readable way."""


_DECLARATION = re.compile(
    r"^[ \t]*(?:export[ \t]+)?const[ \t]+" + REQUIRED_FILES_NAME + r"\b",
    re.MULTILINE,
)


def _skip_blanks(text: str, index: int) -> int:
    """Skip whitespace and comments: a comment is not content."""
    while index < len(text):
        char = text[index]
        if char in " \t\r\n":
            index += 1
        elif text.startswith("//", index):
            end = text.find("\n", index)
            index = len(text) if end < 0 else end + 1
        elif text.startswith("/*", index):
            end = text.find("*/", index + 2)
            if end < 0:
                raise RequiredListError("the freeze module has an unterminated block comment")
            index = end + 2
        else:
            break
    return index


def _skip_literal(text: str, index: int) -> int:
    """Skip over a quoted literal; returns the index just after it."""
    quote = text[index]
    index += 1
    while index < len(text):
        char = text[index]
        if char == "\\":
            index += 2
            continue
        if char == quote:
            return index + 1
        index += 1
    raise RequiredListError("the freeze module has an unterminated string literal")


def _find_list_literal(text: str, start: int) -> tuple[int, int]:
    """Find the `[...]` of the required list; returns (open index, close index)."""
    index = start
    while index < len(text):
        char = text[index]
        if char in "\"'`":
            index = _skip_literal(text, index)
            continue
        if text.startswith("//", index) or text.startswith("/*", index):
            index = _skip_blanks(text, index)
            continue
        if char == "=":
            previous = text[index - 1] if index else ""
            following = text[index + 1] if index + 1 < len(text) else ""
            if following == "=" or following == ">" or previous in "<>!+-*/%&|^=":
                index += 1
                continue
            break
        index += 1
    else:
        raise RequiredListError(f"the freeze module does not assign {REQUIRED_FILES_NAME}")

    index = _skip_blanks(text, index + 1)
    if index >= len(text) or text[index] != "[":
        raise RequiredListError(f"{REQUIRED_FILES_NAME} is not an array literal")
    open_index = index

    depth = 0
    while index < len(text):
        char = text[index]
        if char in "\"'`":
            index = _skip_literal(text, index)
            continue
        if text.startswith("//", index) or text.startswith("/*", index):
            index = _skip_blanks(text, index)
            continue
        if char == "[":
            depth += 1
        elif char == "]":
            depth -= 1
            if depth == 0:
                return open_index, index
        index += 1
    raise RequiredListError(f"the array literal of {REQUIRED_FILES_NAME} is not closed")


def _parse_entries(body: str) -> list[str]:
    """Read the entries of the array literal: plain double-quoted paths, one by one."""
    entries: list[str] = []
    index = _skip_blanks(body, 0)
    if index >= len(body):
        raise RequiredListError(f"{REQUIRED_FILES_NAME} is empty")
    while True:
        if body[index] != '"':
            raise RequiredListError(
                f"entry {len(entries) + 1} of {REQUIRED_FILES_NAME} is not a plain string literal"
            )
        end = _skip_literal(body, index)
        literal = body[index + 1:end - 1]
        if "\\" in literal:
            raise RequiredListError(
                f"entry {len(entries) + 1} of {REQUIRED_FILES_NAME} carries an escape"
            )
        entries.append(literal)
        index = _skip_blanks(body, end)
        if index >= len(body):
            break
        if body[index] != ",":
            break
        index = _skip_blanks(body, index + 1)
        if index >= len(body):
            break  # a trailing comma is allowed; nothing after it is not
    if _skip_blanks(body, index) != len(body):
        raise RequiredListError(f"{REQUIRED_FILES_NAME} has content after its last entry")
    if not entries:
        raise RequiredListError(f"{REQUIRED_FILES_NAME} is empty")
    return entries


def _check_entry(entry: str) -> None:
    """A required file is a path inside the checkout: say so, or fail closed."""
    if not entry or entry != entry.strip():
        raise RequiredListError(f"{REQUIRED_FILES_NAME} names an empty or padded path: {entry!r}")
    if entry.startswith("/") or "\\" in entry:
        raise RequiredListError(f"{REQUIRED_FILES_NAME} names a path that is not relative: {entry!r}")
    if any(part in ("", ".", "..") for part in entry.split("/")):
        raise RequiredListError(f"{REQUIRED_FILES_NAME} names a path that is not plain: {entry!r}")


def load_required_paths(freeze_path: Path) -> list[str]:
    """Read the required file list out of the freeze module.

    The freeze module is the one place that says which files the closure has to carry,
    and the preparation copies exactly that list. Reading it here means there is no second
    list to keep in step — and a list that cannot be read stops the tool instead of
    shrinking the gate.
    """
    try:
        text = freeze_path.read_text(encoding="utf-8")
    except OSError as error:
        raise RequiredListError(f"the freeze module cannot be read: {freeze_path}") from error

    declarations = list(_DECLARATION.finditer(text))
    if not declarations:
        raise RequiredListError(f"{freeze_path.name} does not declare {REQUIRED_FILES_NAME}")
    if len(declarations) > 1:
        raise RequiredListError(f"{freeze_path.name} declares {REQUIRED_FILES_NAME} more than once")

    open_index, close_index = _find_list_literal(text, declarations[0].end())
    entries = _parse_entries(text[open_index + 1:close_index])

    seen: set[str] = set()
    for entry in entries:
        _check_entry(entry)
        if entry in seen:
            raise RequiredListError(f"{REQUIRED_FILES_NAME} names {entry} twice")
        seen.add(entry)
    return entries


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def tree(root: Path) -> dict[str, str]:
    return {
        str(p.relative_to(root)): sha(p)
        for p in root.rglob("*")
        if p.is_file()
    }


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: nl011-v2-prep-coherence.py <prep root> [<checkout>]", file=sys.stderr)
        return 2
    prep = Path(sys.argv[1]).resolve()
    checkout = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else Path(__file__).resolve().parents[3]
    repo = prep / "repo"
    if not repo.is_dir():
        print(f"the prepared tree is not there: {repo}", file=sys.stderr)
        return 2

    freeze = Path(__file__).resolve().parent / FREEZE_MODULE
    try:
        required = load_required_paths(freeze)
    except RequiredListError as error:
        print(f"the required file list cannot be read: {error}", file=sys.stderr)
        return 2

    problems: list[str] = []
    compared = 0
    for rel in required:
        left, right = checkout / rel, repo / rel
        if not right.exists():
            problems.append(f"{rel}: the prepared tree does not carry it")
            continue
        compared += 1
        if sha(left) != sha(right):
            problems.append(f"{rel}: the bytes differ from the checkout")

    left_tree, right_tree = tree(checkout / "src"), tree(repo / "src")
    src_differences = sorted(
        key for key in set(left_tree) | set(right_tree)
        if left_tree.get(key) != right_tree.get(key)
    )
    compared += len(left_tree)

    print(f"checkout      : {checkout}")
    print(f"prepared tree : {repo}")
    print(f"required files: {len(required)} (read out of {FREEZE_MODULE})")
    print(f"files compared: {compared} (the closure files the freeze names + the whole src/ tree)")
    print(f"differences   : {len(src_differences)} {src_differences[:10]}")
    for problem in problems:
        print(f"PROBLEM: {problem}")
    print("VERDICT:", "the prepared tree IS the checkout" if not problems and not src_differences
          else "the prepared tree has DRIFTED from the checkout")
    return 0 if not problems and not src_differences else 1


if __name__ == "__main__":
    sys.exit(main())
