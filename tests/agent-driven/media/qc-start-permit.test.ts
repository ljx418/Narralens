/**
 * NL-009 R3: a quality control tool exists only after it has been bound to its job.
 *
 * The media tools used to be started first and bound afterwards, which meant a tool
 * could already be reading and decoding before anything tied it to an exact job and
 * attempt. They now start through the same start-permit handshake the native worker
 * uses: the preloaded gate blocks on a private descriptor, and nothing runs until the
 * Host has durably bound this exact process.
 *
 * Everything here is real and short: real processes, the real permit, the real wrapper,
 * and - for the last cases - the real ffprobe and ffmpeg on a one second clip. The tool
 * and its arguments travel as one argv item each; nothing goes through a shell.
 */
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { realMediaToolRunner, mediaToolExecPath, type ToolResult } from "../../../src/host/delivery/qc.js";
import { renderStartPermitPath } from "../../../src/host/render/native-renderer.js";
import { observeCacheProcessIdentity } from "../../../src/adapters/openfilm/cache-process-supervisor.js";

/**
 * The production port names the two media tools. The marker cases need a binary that
 * leaves evidence behind when it really runs, so they call the SAME real entry with
 * another tool name: the wrapper still receives the name as one argv item, still
 * validates it, and still blocks on the same permit. The last case uses the real
 * ffprobe and ffmpeg through the port exactly as production does.
 */
const runTool = realMediaToolRunner.run.bind(realMediaToolRunner) as (
  tool: string,
  args: readonly string[],
  options: {
    readonly timeout_ms: number;
    readonly signal: AbortSignal | undefined;
    readonly on_process?: (pid: number) => void | Promise<void>;
    readonly start_permit_timeout_ms?: number;
  },
) => Promise<ToolResult>;

const roots: string[] = [];
const originalPath = process.env.PATH;

afterEach(() => {
  process.env.PATH = originalPath;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function sleep(ms: number): Promise<void> {
  return new Promise<void>((done) => { setTimeout(done, ms); });
}

/** A temporary directory holding a tool that leaves a marker behind when it really runs. */
function markerTool(): { readonly root: string; readonly tool: string; readonly marker: string } {
  const root = mkdtempSync(join(tmpdir(), "nl009-qc-"));
  roots.push(root);
  const tool = join(root, "nl009-marker");
  const marker = join(root, "marker");
  writeFileSync(tool, `#!/bin/sh\nprintf 'ran' > "$1"\n`, { mode: 0o700 });
  chmodSync(tool, 0o700);
  process.env.PATH = `${root}:${originalPath ?? "/usr/bin:/bin"}`;
  return { root, tool: "nl009-marker", marker };
}

it("starts no media tool before the process is bound, and runs it once it is", async () => {
  const { tool, marker } = markerTool();
  let seenWhileUnbound = false;

  const result = await runTool(tool, [marker], {
    timeout_ms: 30_000,
    signal: undefined,
    on_process: async () => {
      // The process exists and is held at the gate. Nothing of the tool may exist yet.
      expect(existsSync(marker)).toBe(false);
      await sleep(200);
      seenWhileUnbound = true;
      expect(existsSync(marker)).toBe(false);
    },
  });

  expect(seenWhileUnbound).toBe(true);
  expect(result.code).toBe(0);
  expect(result.group_settled).toBe(true);
  expect(existsSync(marker)).toBe(true);
}, 60_000);

it("refuses and never runs the tool when the binding fails", async () => {
  const { tool, marker } = markerTool();

  const result = await runTool(tool, [marker], {
    timeout_ms: 30_000,
    signal: undefined,
    on_process: async () => { throw new Error("the binding was refused"); },
  });

  expect(result.code).toBeNull();
  expect(result.signal).toBe("SIGKILL");
  expect(existsSync(marker)).toBe(false);
}, 60_000);

it("refuses and never runs the tool when the binding does not arrive in time", async () => {
  const { tool, marker } = markerTool();

  const result = await runTool(tool, [marker], {
    timeout_ms: 30_000,
    signal: undefined,
    start_permit_timeout_ms: 150,
    on_process: async () => { await sleep(5_000); },
  });

  expect(result.code).toBeNull();
  expect(result.stderr).toMatch(/could not be bound to its job in time/u);
  expect(existsSync(marker)).toBe(false);
}, 60_000);

it("never runs the tool when the process that holds the permit dies", async () => {
  const { tool, marker } = markerTool();
  const root = roots[roots.length - 1]!;
  const parent = join(root, "parent.cjs");
  const pidFile = join(root, "child.pid");
  writeFileSync(parent, `
"use strict";
const { spawn } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const child = spawn(process.execPath, [
  "--require", ${JSON.stringify(renderStartPermitPath())},
  ${JSON.stringify(mediaToolExecPath())},
  ${JSON.stringify(tool)}, ${JSON.stringify(marker)},
], { stdio: ["ignore", "ignore", "ignore", "pipe"] });
writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
// The holder of the permit goes away without ever answering it: the descriptor closes,
// which is exactly what a Host that died leaves behind.
setTimeout(() => process.exit(0), 100);
`, { mode: 0o600 });

  await new Promise<void>((done) => {
    const holder = spawn(process.execPath, [parent], { stdio: ["ignore", "ignore", "ignore"] });
    holder.on("close", () => done());
  });

  let childPid = -1;
  for (let attempt = 0; attempt < 300 && childPid < 1; attempt += 1) {
    if (existsSync(pidFile)) {
      const text = readFileSync(pidFile, "utf8").trim();
      if (/^\d+$/u.test(text)) childPid = Number(text);
    }
    if (childPid < 1) await sleep(10);
  }
  expect(childPid).toBeGreaterThan(0);

  // The gate ends the process before the wrapper's own body runs, so no tool ever exists.
  for (let attempt = 0; attempt < 300 && observeCacheProcessIdentity(childPid).presence === "known"; attempt += 1) {
    await sleep(10);
  }
  expect(observeCacheProcessIdentity(childPid).presence).toBe("gone");
  expect(existsSync(marker)).toBe(false);
}, 60_000);

it("still runs the real ffprobe and ffmpeg through the real entry", async () => {
  const root = mkdtempSync(join(tmpdir(), "nl009-qc-media-"));
  roots.push(root);
  const media = join(root, "clip.mp4");
  execFileSync("ffmpeg", [
    "-nostdin", "-hide_banner", "-v", "error",
    "-f", "lavfi", "-i", "testsrc=size=64x64:rate=5:duration=1",
    "-pix_fmt", "yuv420p", "-y", media,
  ], { timeout: 60_000, windowsHide: true });

  const probe = await realMediaToolRunner.run("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=nw=1:nk=1",
    media,
  ], { timeout_ms: 60_000, signal: undefined, on_process: async () => undefined });
  expect(probe.code).toBe(0);
  expect(probe.group_settled).toBe(true);
  expect(Number(probe.stdout.trim())).toBeGreaterThan(0);

  const decode = await realMediaToolRunner.run("ffmpeg", [
    "-v", "error", "-nostdin", "-xerror",
    "-threads", "1",
    "-i", media,
    "-map", "0",
    "-f", "null",
    "-",
  ], { timeout_ms: 60_000, signal: undefined, on_process: async () => undefined });
  expect(decode.code).toBe(0);
  expect(decode.group_settled).toBe(true);
  expect(decode.stderr.trim()).toBe("");
}, 120_000);
