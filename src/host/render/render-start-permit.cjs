"use strict";

/**
 * The start permit of a renderer process.
 *
 * This file is PRELOADED into the renderer worker (`node --require`), so it runs before
 * the worker's own module body — before any media tool, browser or upstream module of
 * the pinned renderer is even evaluated. It blocks the whole process on one blocking
 * read of the private permit pipe (file descriptor 3) that the Host owns.
 *
 * The Host writes `go\n` only after the process identity was durably bound to the exact
 * job, attempt and Host generation. Every other ending is a refusal and the worker body
 * never runs:
 *
 *  - `deny\n`, or any other decision: the Host refused the process.
 *  - end of file: the permit pipe was closed. That happens when the binding failed and
 *    when the Host died. A renderer that can no longer be proven bound may not start.
 *
 * Nothing here is configurable from the environment and nothing is read from a file: a
 * permit is a byte on a pipe the spawning Host holds, and nothing else can produce it.
 */

const fs = require("node:fs");
const { isMainThread } = require("node:worker_threads");

const PERMIT_FD = 3;
const MAX_DECISION_BYTES = 64;
/** The exit code of a renderer that was never permitted to start. */
const REFUSED_EXIT_CODE = 78;

/**
 * The permit belongs to the PROCESS the Host spawned, and to that process alone.
 *
 * A preloaded module is evaluated again in every worker thread the renderer starts, and
 * a worker thread shares the process: it has no permit pipe of its own, so its answer
 * would be "not permitted". Gating there would refuse a renderer the Host did permit,
 * so a worker thread is never gated.
 */
if (isMainThread) {
  applyPermit();
}

function readDecision() {
  const buffer = Buffer.alloc(MAX_DECISION_BYTES);
  let read = 0;
  try {
    while (read < MAX_DECISION_BYTES) {
      const count = fs.readSync(PERMIT_FD, buffer, read, MAX_DECISION_BYTES - read, null);
      if (count === 0) break; // The Host is gone, or it closed the permit.
      read += count;
      if (buffer.subarray(0, read).includes(0x0a)) break;
    }
  } catch {
    return "";
  }
  return buffer.subarray(0, read).toString("utf8").trim();
}

function applyPermit() {
  let decision = "";
  try {
    decision = readDecision();
  } finally {
    // The permit pipe is never inherited by ffmpeg, the browser, a worker thread or
    // anything else the worker starts: a descendant must not be able to hold the Host's
    // pipe open, and nothing else may read or forge a permit.
    try { fs.closeSync(PERMIT_FD); } catch { /* already closed */ }
  }
  if (decision !== "go") {
    try {
      process.stderr.write(
        decision === ""
          ? "the renderer was not permitted to start: the permit pipe closed\n"
          : `the renderer was not permitted to start: ${decision}\n`,
      );
    } catch { /* a closed stderr does not make a refusal a start */ }
    process.exit(REFUSED_EXIT_CODE);
  }
}
