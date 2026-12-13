# NL-011 claim observer · the attempt-1 evidence archive (a note)

The attempt-1 evidence directory is preserved **byte for byte** in

```
docs/execution/nl-011-queue-recovery/nl011-claim-observer-evidence/          <- untouched, attempt 1
docs/execution/nl-011-queue-recovery/nl011-claim-observer-evidence-attempt1-archive/   <- the byte-for-byte copy
```

The copy was made with `cp -a` and then compared file by file: `diff -r` reports the two
trees identical, and the 112 per-file sha256 digests are equal one for one.

## The manifest inside the archive

| file | what it is |
|---|---|
| `SHA256SUMS.txt` | **attempt 1's own manifest, copied byte for byte.** Its paths are repo-relative and point at the LIVE attempt-1 directory, so it still verifies the live tree: `sha256sum -c` from the repo root gives 120/121 OK and 1 FAILED — the one failure is `nl011-v2-claim-observer-mutations.py`, whose digest changed **by this task's single narrow edit** (see below). Every attempt-1 log and report is still OK. |
| `SHA256SUMS.archive.txt` | **the archive's own manifest**, written for this task: one sha256 line per file of the archive, archive-relative, 112 entries. `sha256sum -c SHA256SUMS.archive.txt` from inside the archive → **112/112 OK, exit 0**. |

## Why the digests differ between the two manifests

The attempt-1 manifest pins the mutations collector at
`636b78979b4f59c2fca855e59eb2bf77dac7c4ff87335c43c7ee6859f2fc3a6e`. The independent
Codex diagnosis of the two EXIT 1 mismatches concluded that both were incorrect
*expectations* and not production defects, and the task authorised exactly one narrow
edit to the two expected red sets in that file. The live file is now
`4788b912cb4dfb4252f0f9f2d742c778310f8a14222742ed026c0851ab7e29b9`:

* `observer-forgets-the-identity` — expected set `[REAL, TWO, RECONCILE]` → `[REAL, RECONCILE]`
* `claim-verdict-treats-a-background-poll-as-a-failure` — expected set `[BACKGROUND]` → `[GREEN, WINDOW, BACKGROUND]`

Nothing else was edited: no test file, no production observer / verdict / driver, no
attempt-1 log, no attempt-1 report. The archive holds the attempt-1 bytes, including
the attempt-1 `RECEIPT.md` with its **EXIT 1** and its two mismatches, unchanged.

## The attempt-2 evidence

Attempt 2 has its own directory and its own runner copy:

```
docs/execution/nl-011-queue-recovery/nl011-claim-observer-evidence-attempt2/
```

`run-focused.sh` there is a copy of the attempt-1 runner whose **only** difference is
the one line that names the evidence directory:

```
-EVIDENCE=".../nl011-claim-observer-evidence"
+EVIDENCE=".../nl011-claim-observer-evidence-attempt2"
```

`diff` between the two runners reports exactly that one line and nothing else. Every
log and every mutation report of attempt 2 therefore lands in the attempt-2 directory;
the attempt-1 directory is never written to by attempt 2.
