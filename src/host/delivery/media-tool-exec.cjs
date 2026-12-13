"use strict";

/**
 * The execution wrapper of a media tool.
 *
 * It is started as `node --require <start permit> media-tool-exec.cjs <tool> <arg>...`,
 * so the preloaded permit gate runs BEFORE this body: no tool is started until the Host
 * has durably bound this process to the exact job, attempt and Host generation, and a
 * permit pipe that closes - because the binding failed or because the Host died - ends
 * the process before a single byte of the tool exists.
 *
 * The tool itself is started with a plain argument vector and WITHOUT a shell: the name
 * and every argument travel as one argv item each, so nothing in a path or a filter can
 * become shell syntax. The tool is NOT detached, so it stays in the very process group
 * this wrapper leads - the group the Host verified - and a group signal reaches it.
 *
 * Nothing here reads the environment for its own decisions and nothing is configurable.
 */

const { spawn } = require("node:child_process");

/** The exit code of a wrapper that never started its tool. */
const NOT_RUN_EXIT_CODE = 79;

/** A tool name is a plain executable name, never a path and never a shell fragment. */
const TOOL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function refuse(reason) {
  try { process.stderr.write(`the media tool was not run: ${reason}\n`); }
  catch { /* a closed stderr does not turn a refusal into a run */ }
  process.exit(NOT_RUN_EXIT_CODE);
}

const argv = process.argv.slice(2);
const tool = argv[0];
const args = argv.slice(1);

if (typeof tool !== "string" || tool.length === 0) refuse("no tool was named");
if (!TOOL_NAME.test(tool)) refuse("the tool name is not a plain executable name");
for (const argument of args) {
  if (typeof argument !== "string") refuse("an argument is not a string");
  if (argument.includes("\u0000")) refuse("an argument carries a NUL byte");
}

const child = spawn(tool, args, {
  // No shell, ever: the argument vector is passed item by item.
  shell: false,
  // The tool stays in this wrapper's process group - the verified one.
  detached: false,
  stdio: ["ignore", "inherit", "inherit"],
  windowsHide: true,
  env: process.env,
});

child.on("error", (error) => {
  try { process.stderr.write(`the media tool could not be started: ${String(error && error.code ? error.code : error)}\n`); }
  catch { /* a closed stderr does not change the outcome */ }
  process.exit(NOT_RUN_EXIT_CODE);
});

child.on("exit", (code, signal) => {
  if (typeof signal === "string" && signal.length > 0) {
    // The tool was ended by a signal. The wrapper ends the same way, so the Host is told
    // a signal and never a fabricated exit code.
    try { process.kill(process.pid, signal); }
    catch { /* the fallback below ends the process */ }
    setTimeout(() => { process.exit(128); }, 250);
    return;
  }
  process.exit(typeof code === "number" ? code : 1);
});
