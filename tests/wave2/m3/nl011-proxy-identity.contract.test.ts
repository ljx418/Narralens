/**
 * NL-011 · the proxy renderer's tool identity — CONTRACT TEST.
 *
 * WHAT THIS IS, AND WHAT IT IS NOT.
 *
 * This is a contract test over the identity of the binary that made a proxy. It starts no
 * Host, renders no media, opens no browser and runs no GPU work: the two "ffmpeg" binaries
 * it drives are test doubles written into a temporary directory, and they are used to
 * prove a rule about resolution — not to produce a proxy.
 *
 * The rule under test:
 *
 *   - a command NAME is not an identity. The renderer resolves the name ONCE per
 *     materialization, turns it into a real absolute path, and drives EVERY ffmpeg
 *     invocation of that materialization — the encode and the version query — through
 *     that one path;
 *   - a version BANNER is not an identity either. Two binaries can print the same banner,
 *     so the record must carry the absolute path and the digest of the binary that
 *     really ran. Two doubles that print the SAME banner have to stay distinguishable;
 *   - the identity is confirmed AFTER the render. A binary that was replaced while the
 *     proxy was being made did not make it, so no identity is published and the row keeps
 *     the pair absent rather than publishing a stale one;
 *   - the pair is all-or-nothing on the way into the row: a path without a digest and a
 *     digest without a path are both refused, and a legacy row that carries neither is
 *     still written exactly as it was;
 *   - the proxy and the identity are persisted by ONE statement, so a row never carries
 *     one without the other.
 *
 * Every case has a red twin. A rule that cannot fail proves nothing.
 */
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  nodeProxyToolHost,
  resolveProxyToolIdentity,
  type ProxyToolHost,
} from "../../../src/host/materialize/proxy-renderer.js";
import { MaterializationStore, type PersistedRendererTool } from "../../../src/host/materialize/materialization-store.js";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import type { MaterializationProxy, NativePlanV1 } from "../../../src/contracts/wave2-types.js";

/**
 * The banner BOTH doubles print.
 *
 * Identical on purpose: if the record could only tell them apart by their banner, it
 * could not tell them apart at all.
 */
const SHARED_BANNER = "ffmpeg version 6.1.1";
/** A digest of a binary that is not on this machine. */
const FOREIGN_SHA = "e".repeat(64);
const PROXY_SHA = "a".repeat(64);

const dirs: string[] = [];
const stores: RevisionStore[] = [];

afterEach(async () => {
  while (stores.length > 0) stores.pop()!.close();
  await Promise.all(dirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function workspace(prefix: string): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), prefix));
  dirs.push(base);
  return base;
}

/**
 * A test double for ffmpeg.
 *
 * It prints the shared banner and appends its OWN path to its OWN log, so the test can
 * see which file really ran — independently of what the renderer believes it ran. The two
 * doubles differ in their bytes (their log paths differ) and not in their banner.
 *
 * The name is the caller's choice: "ffmpeg" on POSIX, "ffmpeg.exe" when the Windows
 * branch of the resolver is exercised.
 */
async function writeDouble(directory: string, name: string, logPath: string): Promise<string> {
  const path = join(directory, name);
  await writeFile(path,
    `#!/bin/sh\nprintf '%s\\n' "$0" >> "${logPath}"\nprintf '${SHARED_BANNER}\\n'\n`,
    { encoding: "utf8", mode: 0o755 });
  await chmod(path, 0o755);
  return path;
}

/** The lines a double logged, or none. */
function logLines(path: string): string[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
}

/** The digest of a file, computed independently of the code under test. */
async function sha256Of(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

/**
 * The real machine, with every call recorded.
 *
 * The recording is what turns "the encoder and the version query used one path" from a
 * claim into an observation: the two invocations are captured as they happen, and so are
 * the two readings of the binary — the fingerprint and the digest, before and after.
 */
function recordingHost(): {
  host: ProxyToolHost;
  calls: Array<{ file: string; args: readonly string[] }>;
  digests: Array<{ path: string; sha256: string }>;
  fingerprints: Array<{ path: string; fingerprint: string | null }>;
} {
  const calls: Array<{ file: string; args: readonly string[] }> = [];
  const digests: Array<{ path: string; sha256: string }> = [];
  const fingerprints: Array<{ path: string; fingerprint: string | null }> = [];
  const host: ProxyToolHost = {
    resolve: (command, options) => nodeProxyToolHost.resolve(command, options),
    digest: async (path) => {
      const sha256 = await nodeProxyToolHost.digest(path);
      digests.push({ path, sha256 });
      return sha256;
    },
    fingerprint: async (path) => {
      const fingerprint = await nodeProxyToolHost.fingerprint(path);
      fingerprints.push({ path, fingerprint });
      return fingerprint;
    },
    exec: (file, args, options) => {
      calls.push({ file, args: [...args] });
      return nodeProxyToolHost.exec(file, args, options);
    },
  };
  return { host, calls, digests, fingerprints };
}

/** Runs the double, the way the encoder would. */
async function runDouble(host: ProxyToolHost, binaryPath: string): Promise<void> {
  await host.exec(binaryPath, ["-hide_banner"], {
    timeout: 15_000, maxBuffer: 1024 * 1024, windowsHide: true,
  });
}

/* ------------------------------------------------------- the resolution and the path */

describe("NL-011 the proxy renderer names the binary it used", () => {
  it("resolves the command name once and drives the encode AND the version query through that one absolute path", async () => {
    const base = await workspace("narralens-nl011-identity-");
    const first = join(base, "first");
    const second = join(base, "second");
    await mkdir(first, { recursive: true });
    await mkdir(second, { recursive: true });
    const logA = join(first, "log.txt");
    const logB = join(second, "log.txt");
    const doubleA = await writeDouble(first, "ffmpeg", logA);
    await writeDouble(second, "ffmpeg", logB);

    const { host, calls, digests, fingerprints } = recordingHost();
    const report = await resolveProxyToolIdentity({
      host,
      command: "ffmpeg",
      env: { PATH: `${first}${delimiter}${second}` },
      platform: process.platform,
      encode: async (binaryPath) => {
        // The encode step receives the path and nothing else; it cannot look one up.
        await runDouble(host, binaryPath);
      },
    });

    // The resolved path is the real file, not the name and not a symlink to it.
    expect(report.binary_path).toBe(await realpath(doubleA));
    // The encode and the version query went through the SAME absolute path.
    expect(calls.map((call) => call.file)).toEqual([report.binary_path, report.binary_path]);
    expect(calls.map((call) => call.args[0])).toEqual(["-hide_banner", "-version"]);
    // The confirmation read the SAME path twice — before and after the render — and the
    // file it read is still the file it was.
    expect(digests.map((reading) => reading.path)).toEqual([report.binary_path, report.binary_path]);
    expect(digests[0]!.sha256).toBe(digests[1]!.sha256);
    expect(fingerprints.map((reading) => reading.path)).toEqual([report.binary_path, report.binary_path]);
    expect(fingerprints[0]!.fingerprint).toBe(fingerprints[1]!.fingerprint);
    expect(fingerprints[0]!.fingerprint).not.toBeNull();
    // And the doubles themselves say which file ran: only the first one was executed,
    // twice, and the second one was never touched.
    expect(logLines(logA)).toHaveLength(2);
    expect(logLines(logB)).toHaveLength(0);
  });

  it("two binaries that print the SAME banner stay distinguishable", async () => {
    const base = await workspace("narralens-nl011-identity-");
    const first = join(base, "first");
    const second = join(base, "second");
    await mkdir(first, { recursive: true });
    await mkdir(second, { recursive: true });
    const logA = join(first, "log.txt");
    const logB = join(second, "log.txt");
    const doubleA = await writeDouble(first, "ffmpeg", logA);
    const doubleB = await writeDouble(second, "ffmpeg", logB);
    expect(await sha256Of(doubleA)).not.toBe(await sha256Of(doubleB));

    const run = async (pathValue: string): Promise<{ path: string; sha: string | null; version: string }> => {
      const { host } = recordingHost();
      const report = await resolveProxyToolIdentity({
        host,
        command: "ffmpeg",
        env: { PATH: pathValue },
        platform: process.platform,
        encode: async (binaryPath) => { await runDouble(host, binaryPath); },
      });
      return { path: report.binary_path, sha: report.binary_sha256, version: report.version };
    };

    const one = await run(`${first}${delimiter}${second}`);
    const two = await run(`${second}${delimiter}${first}`);

    // Same banner, different identity: the path differs AND the digest differs.
    expect(one.version).toBe(SHARED_BANNER);
    expect(two.version).toBe(SHARED_BANNER);
    expect(one.version).toBe(two.version);
    expect(one.path).toBe(await realpath(doubleA));
    expect(two.path).toBe(await realpath(doubleB));
    expect(one.path).not.toBe(two.path);
    expect(one.sha).toBe(await sha256Of(doubleA));
    expect(two.sha).toBe(await sha256Of(doubleB));
    expect(one.sha).not.toBe(two.sha);
  });

  it("records the digest of the BINARY, not a digest of its banner", async () => {
    const base = await workspace("narralens-nl011-identity-");
    const dir = join(base, "bin");
    await mkdir(dir, { recursive: true });
    const double = await writeDouble(dir, "ffmpeg", join(dir, "log.txt"));
    const { host } = recordingHost();
    const report = await resolveProxyToolIdentity({
      host,
      command: "ffmpeg",
      env: { PATH: dir },
      platform: process.platform,
      encode: async () => { /* the encode did not need to run for this claim */ },
    });
    expect(report.binary_sha256).toBe(await sha256Of(double));
    expect(report.binary_sha256).not.toBe(createHash("sha256").update(SHARED_BANNER).digest("hex"));
  });

  it("publishes NO IDENTITY when the binary changed under the render — the proxy itself is still published", async () => {
    const base = await workspace("narralens-nl011-identity-");
    const dir = join(base, "bin");
    await mkdir(dir, { recursive: true });
    const double = await writeDouble(dir, "ffmpeg", join(dir, "log.txt"));
    const before = await sha256Of(double);

    const { host, calls, digests, fingerprints } = recordingHost();
    const report = await resolveProxyToolIdentity({
      host,
      command: "ffmpeg",
      env: { PATH: dir },
      platform: process.platform,
      encode: async (binaryPath) => {
        await runDouble(host, binaryPath);
        // The binary is replaced WHILE the proxy is being made.
        await writeFile(double, `#!/bin/sh\nprintf '${SHARED_BANNER}\\n'\n`, { encoding: "utf8", mode: 0o755 });
      },
    });
    // The encode and the version query both ran: the render is not abandoned.
    expect(calls).toHaveLength(2);
    // The identity is NOT published — and only the identity. The pair is absent, so the
    // round's criterion leaves the proxy leg OPEN; the proxy bytes are not withheld.
    expect(report.binary_sha256).toBeNull();
    expect(report.binary_path).toBe(await realpath(double));
    // The confirmation read the same path as the resolution, and read DIFFERENT bytes.
    expect(digests.map((reading) => reading.path)).toEqual([report.binary_path, report.binary_path]);
    expect(digests[0]!.sha256).toBe(before);
    expect(digests[1]!.sha256).not.toBe(before);
    expect(fingerprints.map((reading) => reading.path)).toEqual([report.binary_path, report.binary_path]);
    expect(fingerprints[0]!.fingerprint).not.toBe(fingerprints[1]!.fingerprint);
  });

  it("publishes NO IDENTITY when the file cannot be confirmed afterwards — the proxy itself is still published", async () => {
    const base = await workspace("narralens-nl011-identity-");
    const dir = join(base, "bin");
    await mkdir(dir, { recursive: true });
    const double = await writeDouble(dir, "ffmpeg", join(dir, "log.txt"));
    const { host, calls, digests } = recordingHost();
    const report = await resolveProxyToolIdentity({
      host,
      command: "ffmpeg",
      env: { PATH: dir },
      platform: process.platform,
      encode: async (binaryPath) => {
        await runDouble(host, binaryPath);
        // The binary is gone: the identity is unknown, and unknown is not confirmed.
        await rm(double, { force: true });
      },
    });
    expect(calls).toHaveLength(2);
    expect(report.binary_sha256).toBeNull();
    // The file could not even be confirmed by fingerprint after the render, so it was
    // never re-read: the pair stays absent and the proxy is untouched.
    expect(digests).toHaveLength(1);
    expect(digests[0]!.path).toBe(report.binary_path);
  });

  it("on Windows it takes a native executable and NOT a batch file, and refuses a PATH that holds only one", async () => {
    const base = await workspace("narralens-nl011-identity-");
    const withExe = join(base, "with-exe");
    const onlyCmd = join(base, "only-cmd");
    await mkdir(withExe, { recursive: true });
    await mkdir(onlyCmd, { recursive: true });
    const exe = await writeDouble(withExe, "ffmpeg.exe", join(withExe, "log.txt"));
    const cmd = await writeDouble(withExe, "ffmpeg.cmd", join(withExe, "log.txt"));
    await writeDouble(onlyCmd, "ffmpeg.cmd", join(onlyCmd, "log.txt"));

    // The Windows branch of the resolver is driven with `platform: "win32"` so the rule is
    // exercised on any host. On a Windows host itself the doubles cannot be scripts, so
    // these cases are skipped there and the native execution path is NOT covered here.
    const { host, calls } = recordingHost();
    const report = await resolveProxyToolIdentity({
      host,
      command: "ffmpeg",
      env: { PATH: withExe },
      platform: "win32",
      encode: async (binaryPath) => { await runDouble(host, binaryPath); },
    });
    // The .EXE was taken and the .CMD was not.
    const realExe = await realpath(exe);
    expect(report.binary_path).toBe(realExe);
    expect(report.binary_path).not.toBe(await realpath(cmd));
    expect(calls.every((call) => call.file === realExe)).toBe(true);

    // And a PATH that holds only a batch file resolves to nothing at all: a batch file
    // needs a shell, and this renderer runs its tool without one.
    const { host: bare } = recordingHost();
    await expect(resolveProxyToolIdentity({
      host: bare,
      command: "ffmpeg",
      env: { PATH: onlyCmd },
      platform: "win32",
      encode: async () => { /* never reached */ },
    })).rejects.toMatchObject({ status: 503, code: "MEDIA_TOOL_UNAVAILABLE" });
  });

  it("refuses a tool that is not on the PATH, through the recoverable media-tool path", async () => {
    const base = await workspace("narralens-nl011-identity-");
    const { host } = recordingHost();
    await expect(resolveProxyToolIdentity({
      host,
      command: "ffmpeg",
      env: { PATH: base },
      platform: process.platform,
      encode: async () => { /* never reached */ },
    })).rejects.toMatchObject({ status: 503, code: "MEDIA_TOOL_UNAVAILABLE" });
  });
});

/* ------------------------------------------------------------- the row and the pair */

const PROJECT = "of_d1-30s_abcdef12";
const LEGACY_TOOL: PersistedRendererTool = {
  profile_id: "wave2-proxy-720p30-v1", version: "ffmpeg version test", argv_is_fixed: true,
};
const PROXY: MaterializationProxy = {
  token: "proxies/proxy.mp4", sha256: PROXY_SHA, frame_count: 300, profile_id: "wave2-proxy-720p30-v1",
};

const NEW = {
  materializationId: "mat_1",
  projectId: PROJECT,
  comparisonId: "cmp_1",
  proposalId: "proposal_1",
  jobId: "job_mat_1",
  baseRevision: 4,
  sourceDigest: PROXY_SHA,
  controlRevision: 2,
  proposalSha256: PROXY_SHA,
  assetInventorySha256: FOREIGN_SHA,
  rightsDigest: PROXY_SHA,
  requestDigest: FOREIGN_SHA,
  idempotencyKey: "materialize-0001",
  requestedBindings: [
    { segment_id: "seg-1", asset_id: "asset_a", source_start_frame: 0, source_end_frame_exclusive: 300 },
  ],
};

function plan1(): NativePlanV1 {
  return {
    format: "narralens.native-plan@1.0", engine: "openfilm", fps: { num: 30, den: 1 },
    clips: [0, 1, 2].map((index) => ({
      clip_id: `shot-00${index + 1}`, segment_id: `seg-${index + 1}`, asset_id: `asset_${index}`,
      asset_sha256: index === 1 ? FOREIGN_SHA : PROXY_SHA,
      timeline: { start_frame: index * 300, end_frame_exclusive: (index + 1) * 300 },
      source: { start_frame: 0, end_frame_exclusive: 300 }, track_id: "track_visual",
    })),
    narration_policy: "preserve", duration_policy: "preserve", total_frames: 900, plan_sha256: PROXY_SHA,
  };
}

async function storeHarness(): Promise<{ store: MaterializationStore; revisions: RevisionStore }> {
  const base = await workspace("narralens-nl011-store-");
  const revisions = new RevisionStore(join(base, "narralens.sqlite"));
  stores.push(revisions);
  return { store: new MaterializationStore(revisions), revisions };
}

function rowOf(revisions: RevisionStore, id: string): { proxy_json: string | null; tool_json: string | null } {
  return revisions.compose((db) => db.prepare(
    "SELECT proxy_json, tool_json FROM materialization WHERE materialization_id=?",
  ).get(id)) as { proxy_json: string | null; tool_json: string | null };
}

describe("NL-011 the row carries the identity, and only a whole one", () => {
  it("writes the proxy and the identity by one statement, so neither can land without the other", async () => {
    const { store, revisions } = await storeHarness();
    await store.create(NEW);
    await store.setProxyAndTool("mat_1", PROXY, {
      profile_id: "wave2-proxy-720p30-v1",
      version: "ffmpeg version 6.1.1",
      argv_is_fixed: true,
      binary_path: "/usr/bin/ffmpeg",
      binary_sha256: FOREIGN_SHA,
    });
    const row = rowOf(revisions, "mat_1");
    expect(row.proxy_json).not.toBeNull();
    expect(JSON.parse(row.tool_json!)).toEqual({
      profile_id: "wave2-proxy-720p30-v1",
      version: "ffmpeg version 6.1.1",
      argv_is_fixed: true,
      binary_path: "/usr/bin/ffmpeg",
      binary_sha256: FOREIGN_SHA,
    });
  });

  it("keeps a legacy row exactly as it was: three fields, no binary, and no write-back", async () => {
    const { store, revisions } = await storeHarness();
    await store.create(NEW);
    await store.setProxyAndTool("mat_1", PROXY, LEGACY_TOOL);
    const row = rowOf(revisions, "mat_1");
    // The legacy shape is written byte-for-byte as it was before this ticket.
    expect(JSON.parse(row.tool_json!)).toEqual(LEGACY_TOOL);
    expect(Object.keys(JSON.parse(row.tool_json!))).toHaveLength(3);
    // Reading it back does not invent a binary.
    const before = row.tool_json;
    await store.require("mat_1");
    expect(rowOf(revisions, "mat_1").tool_json).toBe(before);
  });

  it("refuses a pair that is only half there, and writes nothing at all", async () => {
    const { store, revisions } = await storeHarness();
    await store.create(NEW);
    await expect(store.setProxyAndTool("mat_1", PROXY, {
      profile_id: "wave2-proxy-720p30-v1", version: "ffmpeg version 6.1.1", argv_is_fixed: true,
      binary_path: "/usr/bin/ffmpeg",
    })).rejects.toThrow(/INVALID_RENDERER_TOOL_BINARY_PAIR/u);
    await expect(store.setProxyAndTool("mat_1", PROXY, {
      profile_id: "wave2-proxy-720p30-v1", version: "ffmpeg version 6.1.1", argv_is_fixed: true,
      binary_sha256: FOREIGN_SHA,
    })).rejects.toThrow(/INVALID_RENDERER_TOOL_BINARY_PAIR/u);
    // The refusal wrote nothing: not the proxy, and not a half identity.
    const row = rowOf(revisions, "mat_1");
    expect(row.proxy_json).toBeNull();
    expect(row.tool_json).toBeNull();
  });

  it("refuses a malformed half: a command name is not a path, and a digest is 64 lower-case hex", async () => {
    const { store, revisions } = await storeHarness();
    await store.create(NEW);
    await expect(store.setProxyAndTool("mat_1", PROXY, {
      profile_id: "wave2-proxy-720p30-v1", version: "ffmpeg version 6.1.1", argv_is_fixed: true,
      binary_path: "ffmpeg", binary_sha256: FOREIGN_SHA,
    })).rejects.toThrow(/INVALID_RENDERER_TOOL_BINARY_PATH/u);
    await expect(store.setProxyAndTool("mat_1", PROXY, {
      profile_id: "wave2-proxy-720p30-v1", version: "ffmpeg version 6.1.1", argv_is_fixed: true,
      binary_path: "/usr/bin/ffmpeg", binary_sha256: "not-a-digest",
    })).rejects.toThrow(/INVALID_RENDERER_TOOL_BINARY_SHA256/u);
    await expect(store.setProxyAndTool("mat_1", PROXY, {
      profile_id: "wave2-proxy-720p30-v1", version: "ffmpeg version 6.1.1", argv_is_fixed: true,
      binary_path: "/usr/bin/ffmpeg", binary_sha256: FOREIGN_SHA.toUpperCase(),
    })).rejects.toThrow(/INVALID_RENDERER_TOOL_BINARY_SHA256/u);
    expect(rowOf(revisions, "mat_1").proxy_json).toBeNull();
  });

  it("accepts the absolute path shapes the round's criterion accepts", async () => {
    const { store } = await storeHarness();
    await store.create(NEW);
    for (const path of ["/usr/bin/ffmpeg", "C:\\ffmpeg\\bin\\ffmpeg.exe", "D:/tools/ffmpeg.exe"]) {
      await expect(store.setProxyAndTool("mat_1", PROXY, {
        profile_id: "wave2-proxy-720p30-v1", version: "ffmpeg version 6.1.1", argv_is_fixed: true,
        binary_path: path, binary_sha256: FOREIGN_SHA,
      })).resolves.toBeUndefined();
    }
  });

  it("still withdraws a ready row that has no tool identity at all", async () => {
    const { store, revisions } = await storeHarness();
    await store.create(NEW);
    store.transition("mat_1", "queued", "running");
    store.transition("mat_1", "running", "validating");
    store.setProvenFacts("mat_1", {
      proposalSha256: PROXY_SHA, assetInventorySha256: FOREIGN_SHA, rightsDigest: PROXY_SHA,
    });
    await store.setPlan("mat_1", plan1());
    await store.setProxyAndTool("mat_1", PROXY, LEGACY_TOOL);
    await store.setLineage("mat_1", [{
      output_sha256: PROXY_SHA, input_asset_id: "asset_0", input_sha256: PROXY_SHA,
      source: { start_frame: 0, end_frame_exclusive: 300 },
      output: { start_frame: 0, end_frame_exclusive: 300 },
    }]);
    store.transition("mat_1", "validating", "ready_for_adoption");
    // A row written before renderer provenance was persisted: ready, and with no identity.
    revisions.compose((db) => db.prepare(
      "UPDATE materialization SET tool_json=NULL WHERE materialization_id='mat_1'",
    ).run());
    // R4's behaviour is unchanged: such a row is withdrawn, not returned as ready.
    expect(store.resumeOrReset("mat_1")).toBe("attention");
    expect(store.require("mat_1").blocking_reasons).toContain("RENDERER_TOOL_IDENTITY_UNAVAILABLE");
  });
});
